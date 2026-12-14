import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import { normalizeEmail } from "@/lib/auth-registry";
import { generateCardNumber } from "@/lib/healthpass";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function cleanString(value: unknown, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asStringArray(value: unknown, maxCount = 50): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, maxCount);
}

function asConditionArray(value: unknown): Array<{ name: string; since: string; status: "active" }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object" && typeof item.name === "string")
    .map((item: any) => ({
      name: String(item.name).trim().slice(0, 120),
      since: typeof item.since === "string" ? item.since.trim().slice(0, 12) : "",
      status: "active" as const,
    }))
    .filter((item) => item.name)
    .slice(0, 50);
}

async function getOwner(sessionUser: { id: string; email: string }) {
  const normalized = normalizeEmail(sessionUser.email);
  const dbUser = normalized
    ? await withDbTimeout(prisma.user.findUnique({ where: { email: normalized } }), 3000)
    : null;
  return { patientId: dbUser?.id || sessionUser.id, dbUser };
}

function formatDbCardToClient(row: any, dbUser: any) {
  const meta = row?.cardMeta && typeof row.cardMeta === "object" ? row.cardMeta as Record<string, unknown> : {};
  const name = row.fullName || dbUser?.name || "";
  const conditions = Array.isArray(row.chronicDiseases) ? row.chronicDiseases : [];
  const medications = Array.isArray(row.medications) ? row.medications : [];
  const allergies = Array.isArray(row.allergies) ? row.allergies : [];

  return {
    id: row.id,
    patient_id: row.patientId,
    card_number: row.cardNumber,
    patient_name: name,
    english_name: name.toUpperCase(),
    patient_image: row.photoUrl || dbUser?.avatarUrl || null,
    photo_url: row.photoUrl || dbUser?.avatarUrl || null,
    date_of_birth: row.dateOfBirth || dbUser?.dateOfBirth || "",
    gender: row.gender || dbUser?.gender || "",
    blood_group: row.bloodGroup || dbUser?.bloodGroup || "",
    nid_number: row.nidNumber || dbUser?.nidNumber || null,
    birth_cert_number: typeof meta.birth_cert_number === "string" ? meta.birth_cert_number : null,
    verification_status: row.qrSignature ? "verified" : "pending",
    verified_at: null,
    is_activated: Boolean(row.isActivated),
    division: typeof meta.division === "string" ? meta.division : "",
    zila: typeof meta.zila === "string" ? meta.zila : "",
    upazila: typeof meta.upazila === "string" ? meta.upazila : "",
    post_code: typeof meta.post_code === "string" ? meta.post_code : "",
    address: typeof meta.address === "string" ? meta.address : dbUser?.address || "",
    last_location_sync: typeof meta.last_location_sync === "string" ? meta.last_location_sync : "",
    personal_phone: row.phone || dbUser?.phone || "",
    personal_has_whatsapp: Boolean(meta.personal_has_whatsapp),
    emergency_contact_name: row.emergencyContact || "",
    emergency_contact_phone: typeof meta.emergency_contact_phone === "string" ? meta.emergency_contact_phone : "",
    emergency_contact_relation: typeof meta.emergency_contact_relation === "string" ? meta.emergency_contact_relation : "",
    emergency_has_whatsapp: Boolean(meta.emergency_has_whatsapp),
    marital_status: typeof meta.marital_status === "string" ? meta.marital_status : "",
    allergies,
    chronic_conditions: conditions,
    current_medications: medications,
    face_verified: false,
    fingerprint_registered: false,
    issued_at: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    expires_at: null,
    is_active: Boolean(row.isActivated),
  };
}

async function findOwnCard(sessionUser: { id: string; email: string }) {
  const { patientId, dbUser } = await getOwner(sessionUser);
  const row = await withDbTimeout(
    prisma.healthPassCard.findFirst({ where: { patientId } }),
    4500
  );
  return { row, dbUser, patientId };
}

export async function GET(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  try {
    const { row, dbUser } = await findOwnCard(auth.user);
    return noStoreJson({
      success: true,
      card: row ? formatDbCardToClient(row, dbUser) : null,
      // No visit model is connected to HealthPass yet. Do not substitute demo history.
      visits: [],
    });
  } catch (error) {
    console.error("HEALTHPASS_DATABASE_READ_FAILED", error);
    return noStoreJson({ error: "HealthPass data is temporarily unavailable." }, 503);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSessionUser(request, ["patient"]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return noStoreJson({ error: "Invalid HealthPass creation payload." }, 400);

  const idType = body.idType === "nid" || body.idType === "birth_cert" ? body.idType : null;
  const idNumber = cleanString(body.idNumber, 24).replace(/\s/g, "");
  const emergencyName = cleanString(body.emergencyName, 120);
  const emergencyPhone = cleanString(body.emergencyPhone, 32);
  const emergencyRelation = cleanString(body.emergencyRelation, 64);
  if (!idType || !/^\d{10,20}$/.test(idNumber) || emergencyName.length < 2 || emergencyPhone.length < 7 || emergencyRelation.length < 2) {
    return noStoreJson({ error: "A valid identity number and complete emergency contact are required." }, 400);
  }

  try {
    const { patientId, dbUser } = await getOwner(auth.user);
    const existing = await withDbTimeout(prisma.healthPassCard.findFirst({ where: { patientId } }), 3000);
    if (existing) return noStoreJson({ error: "A HealthPass already exists for this account." }, 409);

    const number = generateCardNumber();
    const meta = {
      ...(idType === "birth_cert" ? { birth_cert_number: idNumber } : {}),
      emergency_contact_phone: emergencyPhone,
      emergency_contact_relation: emergencyRelation,
      personal_has_whatsapp: false,
      emergency_has_whatsapp: false,
      address: dbUser?.address || "",
    };
    const row = await withDbTimeout(
      prisma.healthPassCard.create({
        data: {
          cardNumber: number,
          patientId,
          organizationId: dbUser?.organizationId || auth.user.organizationId || "org-default",
          fullName: dbUser?.name || auth.user.name,
          nidNumber: idType === "nid" ? idNumber : null,
          phone: dbUser?.phone || null,
          bloodGroup: dbUser?.bloodGroup || null,
          dateOfBirth: dbUser?.dateOfBirth || null,
          gender: dbUser?.gender || null,
          allergies: asStringArray(body.allergies) as any,
          chronicDiseases: asConditionArray(body.conditions) as any,
          medications: [] as any,
          emergencyContact: emergencyName,
          photoUrl: dbUser?.avatarUrl || null,
          cardMeta: meta as any,
          // The current UI flow does not provide trusted identity/biometric verification.
          isActivated: false,
        },
      }),
      5000
    );
    return noStoreJson({ success: true, card: formatDbCardToClient(row, dbUser), visits: [] }, 201);
  } catch (error) {
    console.error("HEALTHPASS_DATABASE_CREATE_FAILED", error);
    return noStoreJson({ error: "HealthPass was not saved. Please retry." }, 503);
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return noStoreJson({ error: "Invalid HealthPass update payload." }, 400);

  if (body.personal_phone !== undefined) {
    const phone = cleanString(body.personal_phone, 32);
    if (phone && !/^[+\d][\d\s\-()]{5,24}$/.test(phone)) {
      return noStoreJson({ error: "Personal mobile number format is invalid." }, 400);
    }
  }
  if (body.nid_number !== undefined) {
    const nid = cleanString(body.nid_number, 24).replace(/\s+/g, "");
    if (nid && !/^\d{8,20}$/.test(nid)) return noStoreJson({ error: "NID number must contain 8 to 20 digits." }, 400);
  }

  try {
    const { row, dbUser } = await findOwnCard(auth.user);
    if (!row) return noStoreJson({ error: "No HealthPass exists for this account." }, 404);
    const existingMeta = row.cardMeta && typeof row.cardMeta === "object" ? row.cardMeta as Record<string, unknown> : {};
    const updatedMeta = {
      ...existingMeta,
      ...(body.address !== undefined ? { address: cleanString(body.address, 500) } : {}),
      ...(body.zila !== undefined ? { zila: cleanString(body.zila, 100) } : {}),
      ...(body.post_code !== undefined ? { post_code: cleanString(body.post_code, 16) } : {}),
      ...(body.division !== undefined ? { division: cleanString(body.division, 100) } : {}),
      ...(body.upazila !== undefined ? { upazila: cleanString(body.upazila, 100) } : {}),
      ...(body.marital_status !== undefined ? { marital_status: cleanString(body.marital_status, 32) } : {}),
      ...(body.personal_has_whatsapp !== undefined ? { personal_has_whatsapp: Boolean(body.personal_has_whatsapp) } : {}),
      ...(body.emergency_contact_phone !== undefined ? { emergency_contact_phone: cleanString(body.emergency_contact_phone, 32) } : {}),
      ...(body.emergency_contact_relation !== undefined ? { emergency_contact_relation: cleanString(body.emergency_contact_relation, 64) } : {}),
      ...(body.emergency_has_whatsapp !== undefined ? { emergency_has_whatsapp: Boolean(body.emergency_has_whatsapp) } : {}),
      last_location_sync: body.last_location_sync ? cleanString(body.last_location_sync, 80) : new Date().toISOString(),
    };
    const updated = await withDbTimeout(prisma.healthPassCard.update({
      where: { id: row.id },
      data: {
        ...(body.patient_name !== undefined ? { fullName: cleanString(body.patient_name, 120) || row.fullName } : {}),
        ...(body.nid_number !== undefined ? { nidNumber: cleanString(body.nid_number, 24).replace(/\s/g, "") || null } : {}),
        ...(body.personal_phone !== undefined ? { phone: cleanString(body.personal_phone, 32) || null } : {}),
        ...(body.emergency_contact_name !== undefined ? { emergencyContact: cleanString(body.emergency_contact_name, 120) || null } : {}),
        ...(body.patient_image !== undefined ? { photoUrl: cleanString(body.patient_image, 1000000) || null } : {}),
        cardMeta: updatedMeta as any,
      },
    }), 5000);

    if (dbUser) {
      await withDbTimeout(prisma.user.update({
        where: { id: dbUser.id },
        data: {
          ...(body.address !== undefined ? { address: cleanString(body.address, 500) || null } : {}),
          ...(body.personal_phone !== undefined ? { phone: cleanString(body.personal_phone, 32) || null } : {}),
          ...(body.nid_number !== undefined ? { nidNumber: cleanString(body.nid_number, 24).replace(/\s/g, "") || null } : {}),
          ...(body.emergency_contact_name !== undefined ? { emergencyContact: cleanString(body.emergency_contact_name, 120) || null } : {}),
        },
      }), 4000);
    }
    return noStoreJson({ success: true, card: formatDbCardToClient(updated, dbUser), visits: [] });
  } catch (error) {
    console.error("HEALTHPASS_DATABASE_UPDATE_FAILED", error);
    return noStoreJson({ error: "HealthPass changes could not be saved." }, 503);
  }
}
