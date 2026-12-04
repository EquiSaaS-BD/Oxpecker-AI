import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import { getOrProvisionDbUserByEmail, normalizeEmail } from "@/lib/auth-registry";
import { INITIAL_HEALTH_CARDS, MOCK_MEDICAL_VISITS, generateCardNumber } from "@/lib/healthpass";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function formatDbCardToClient(row: any, dbUser: any, seedTemplate: any) {
  const meta = (row?.cardMeta && typeof row.cardMeta === "object" ? row.cardMeta : {}) as Record<string, any>;
  const name = row?.fullName || dbUser?.name || seedTemplate.patient_name;
  return {
    ...seedTemplate,
    id: row?.id || seedTemplate.id,
    patient_id: row?.patientId || dbUser?.id || seedTemplate.patient_id,
    card_number: row?.cardNumber || seedTemplate.card_number,
    patient_name: name,
    english_name: String(name || "").toUpperCase(),
    patient_image: row?.photoUrl || dbUser?.image || seedTemplate.patient_image || null,
    photo_url: row?.photoUrl || dbUser?.image || seedTemplate.patient_image || null,
    date_of_birth: row?.dateOfBirth || dbUser?.date_of_birth || seedTemplate.date_of_birth,
    gender: row?.gender || dbUser?.gender || seedTemplate.gender,
    blood_group: row?.bloodGroup || dbUser?.blood_group || seedTemplate.blood_group,
    nid_number: row?.nidNumber || dbUser?.nid || seedTemplate.nid_number,
    personal_phone: row?.phone || dbUser?.phone || seedTemplate.personal_phone,
    emergency_contact_name:
      row?.emergencyContact || dbUser?.emergency_contact || seedTemplate.emergency_contact_name,
    emergency_contact_phone:
      meta.emergency_contact_phone || seedTemplate.emergency_contact_phone,
    emergency_contact_relation:
      meta.emergency_contact_relation || seedTemplate.emergency_contact_relation,
    personal_has_whatsapp:
      meta.personal_has_whatsapp !== undefined
        ? meta.personal_has_whatsapp
        : seedTemplate.personal_has_whatsapp,
    emergency_has_whatsapp:
      meta.emergency_has_whatsapp !== undefined
        ? meta.emergency_has_whatsapp
        : seedTemplate.emergency_has_whatsapp,
    marital_status: meta.marital_status || seedTemplate.marital_status,
    address: meta.address || dbUser?.address || seedTemplate.address,
    zila: meta.zila || seedTemplate.zila,
    post_code: meta.post_code || seedTemplate.post_code,
    division: meta.division || seedTemplate.division,
    upazila: meta.upazila || seedTemplate.upazila,
    last_location_sync: meta.last_location_sync || seedTemplate.last_location_sync,
    is_activated: row?.isActivated !== undefined ? Boolean(row.isActivated) : true,
    qr_signature: row?.qrSignature || undefined,
    allergies: Array.isArray(row?.allergies) ? row.allergies : seedTemplate.allergies,
    chronic_conditions: Array.isArray(row?.chronicDiseases)
      ? row.chronicDiseases
      : seedTemplate.chronic_conditions,
    current_medications: Array.isArray(row?.medications)
      ? row.medications
      : seedTemplate.current_medications,
  };
}

async function getOrSeedPatientCard(sessionUser: any) {
  const email = normalizeEmail(sessionUser.email);
  const dbUser = await getOrProvisionDbUserByEmail(email, sessionUser);
  const patientId = dbUser?.id || sessionUser.id;
  const seedTemplate = INITIAL_HEALTH_CARDS[0];

  let row = await withDbTimeout(
    prisma.healthPassCard.findFirst({
      where: { patientId },
    }),
    4500
  );

  if (!row) {
    const uniqueNum =
      email === "patient@oxpecker.ai"
        ? seedTemplate.card_number
        : generateCardNumber();
    row = await withDbTimeout(
      prisma.healthPassCard.upsert({
        where: { cardNumber: uniqueNum },
        update: {},
        create: {
          cardNumber: uniqueNum,
          patientId,
          organizationId: dbUser?.organizationId || "org-default",
          fullName: dbUser?.name || seedTemplate.patient_name,
          nidNumber: dbUser?.nid || seedTemplate.nid_number,
          phone: dbUser?.phone || seedTemplate.personal_phone,
          bloodGroup: dbUser?.blood_group || seedTemplate.blood_group,
          dateOfBirth: dbUser?.date_of_birth || seedTemplate.date_of_birth,
          gender: dbUser?.gender || seedTemplate.gender,
          emergencyContact: dbUser?.emergency_contact || seedTemplate.emergency_contact_name,
          photoUrl: dbUser?.image || null,
          allergies: seedTemplate.allergies as any,
          chronicDiseases: seedTemplate.chronic_conditions as any,
          medications: seedTemplate.current_medications as any,
          isActivated: true,
          cardMeta: {
            address: dbUser?.address || seedTemplate.address,
            zila: seedTemplate.zila,
            post_code: seedTemplate.post_code,
            division: seedTemplate.division,
            upazila: seedTemplate.upazila,
            marital_status: seedTemplate.marital_status,
            personal_has_whatsapp: seedTemplate.personal_has_whatsapp,
            emergency_contact_phone: seedTemplate.emergency_contact_phone,
            emergency_contact_relation: seedTemplate.emergency_contact_relation,
            emergency_has_whatsapp: seedTemplate.emergency_has_whatsapp,
            last_location_sync: seedTemplate.last_location_sync,
          } as any,
        },
      }),
      4500
    );
  }

  return { row, dbUser, seedTemplate };
}

export async function GET(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  try {
    const { row, dbUser, seedTemplate } = await getOrSeedPatientCard(auth.user);
    const card = formatDbCardToClient(row, dbUser, seedTemplate);
    return noStoreJson({
      success: true,
      card,
      visits: MOCK_MEDICAL_VISITS,
    });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to load HealthPass card from database." },
      500
    );
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return noStoreJson({ error: "Invalid HealthPass update payload." }, 400);
  }

  if (body.personal_phone !== undefined) {
    const ph = String(body.personal_phone || "").trim();
    if (ph && !/^[+\d][\d\s\-()]{5,24}$/.test(ph)) {
      return noStoreJson(
        { error: "Personal mobile number format is invalid." },
        400
      );
    }
  }

  if (body.nid_number !== undefined) {
    const cleanNid = String(body.nid_number || "").replace(/\s+/g, "");
    if (cleanNid && !/^[\d]{8,20}$/.test(cleanNid)) {
      return noStoreJson(
        { error: "NID number must contain 8 to 20 digits." },
        400
      );
    }
  }

  try {
    const { row, dbUser, seedTemplate } = await getOrSeedPatientCard(auth.user);
    const existingMeta =
      row.cardMeta && typeof row.cardMeta === "object"
        ? (row.cardMeta as Record<string, any>)
        : {};

    const nowStr = new Date().toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const nextMeta = {
      ...existingMeta,
      ...(body.address !== undefined ? { address: String(body.address || "").trim() } : {}),
      ...(body.zila !== undefined ? { zila: String(body.zila || "").trim() } : {}),
      ...(body.post_code !== undefined ? { post_code: String(body.post_code || "").trim() } : {}),
      ...(body.division !== undefined ? { division: String(body.division || "").trim() } : {}),
      ...(body.upazila !== undefined ? { upazila: String(body.upazila || "").trim() } : {}),
      ...(body.marital_status !== undefined ? { marital_status: String(body.marital_status || "").trim() } : {}),
      ...(body.personal_has_whatsapp !== undefined ? { personal_has_whatsapp: Boolean(body.personal_has_whatsapp) } : {}),
      ...(body.emergency_contact_phone !== undefined ? { emergency_contact_phone: String(body.emergency_contact_phone || "").trim() } : {}),
      ...(body.emergency_contact_relation !== undefined ? { emergency_contact_relation: String(body.emergency_contact_relation || "").trim() } : {}),
      ...(body.emergency_has_whatsapp !== undefined ? { emergency_has_whatsapp: Boolean(body.emergency_has_whatsapp) } : {}),
      last_location_sync:
        body.last_location_sync ||
        `${nowStr}, ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`,
    };

    const nextFullName =
      body.patient_name !== undefined && String(body.patient_name).trim().length >= 2
        ? String(body.patient_name).trim()
        : row.fullName;

    const updatedRow = await withDbTimeout(
      prisma.healthPassCard.update({
        where: { id: row.id },
        data: {
          fullName: nextFullName,
          ...(body.nid_number !== undefined ? { nidNumber: String(body.nid_number || "").trim() || null } : {}),
          ...(body.personal_phone !== undefined ? { phone: String(body.personal_phone || "").trim() || null } : {}),
          ...(body.emergency_contact_name !== undefined
            ? { emergencyContact: String(body.emergency_contact_name || "").trim() || null }
            : {}),
          ...(body.is_activated !== undefined ? { isActivated: Boolean(body.is_activated) } : {}),
          ...(body.patient_image !== undefined ? { photoUrl: body.patient_image || null } : {}),
          ...(body.card_number ? { cardNumber: String(body.card_number).trim() } : {}),
          cardMeta: nextMeta as any,
        },
      }),
      5000
    );

    // Sync overlapping User fields to PostgreSQL User table too
    if (dbUser) {
      await withDbTimeout(
        prisma.user.update({
          where: { email: dbUser.email },
          data: {
            ...(body.address !== undefined ? { address: String(body.address || "").trim() || null } : {}),
            ...(body.personal_phone !== undefined ? { phone: String(body.personal_phone || "").trim() || null } : {}),
            ...(body.nid_number !== undefined ? { nidNumber: String(body.nid_number || "").trim() || null } : {}),
            ...(body.emergency_contact_name !== undefined
              ? { emergencyContact: String(body.emergency_contact_name || "").trim() || null }
              : {}),
          },
        }),
        4000
      );
    }

    const card = formatDbCardToClient(updatedRow, dbUser, seedTemplate);
    return noStoreJson({
      success: true,
      card,
      visits: MOCK_MEDICAL_VISITS,
    });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to persist HealthPass card changes." },
      500
    );
  }
}
