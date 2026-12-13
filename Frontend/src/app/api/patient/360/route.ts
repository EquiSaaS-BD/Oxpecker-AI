import { NextRequest, NextResponse } from "next/server";
import { attachSessionCookie, getSessionUser, requireSessionUser, signSessionToken } from "@/lib/server-auth";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { getOrProvisionDbUserByEmail } from "@/lib/auth-registry";
import {
  computeBmiAndCategory,
  getPatient360Timeline,
  resolveOrUpsertUnifiedPatient,
} from "@/lib/patient-hub";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

export async function GET(request: NextRequest) {
  const session = await getSessionUser(request);
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: NO_STORE_HEADERS });
  }
  const { searchParams } = new URL(request.url);

  const requestedPatientId = searchParams.get("patientId");
  const requestedMrn = searchParams.get("mrn");
  const requestedPhone = searchParams.get("phone");

  const isPrivileged = ["doctor", "hospital", "assistant", "admin"].includes(String(session.role));
  const isLookingUpAnotherPatient = Boolean(requestedPatientId || requestedMrn || requestedPhone);
  if (!isPrivileged && isLookingUpAnotherPatient) {
    return NextResponse.json({ error: "You may only access your own patient record." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  let resolvedEmail = session?.email || undefined;
  let resolvedName = session?.name || undefined;
  let dbUser: any = null;
  if (session?.email && (!isPrivileged || !requestedPatientId)) {
    dbUser = await getOrProvisionDbUserByEmail(session.email, session);
    if (dbUser) {
      resolvedName = dbUser.name;
      resolvedEmail = dbUser.email;
    }
  }

  let timeline;
  try {
    timeline = await getPatient360Timeline({
      patientId: isPrivileged ? requestedPatientId : session.role === "patient" ? session.id : undefined,
      mrn: isPrivileged ? requestedMrn : undefined,
      phone: isPrivileged ? requestedPhone : undefined,
      email: resolvedEmail,
      name: resolvedName,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "PATIENT_360_NOT_FOUND") {
      return NextResponse.json({ error: "Patient record not found." }, { status: 404, headers: NO_STORE_HEADERS });
    }
    console.error("PATIENT_360_READ_FAILED", error);
    return NextResponse.json({ error: "Patient records are temporarily unavailable." }, { status: 503, headers: NO_STORE_HEADERS });
  }

  if (dbUser && timeline.patient) {
    timeline.patient = {
      ...timeline.patient,
      name: dbUser.name || timeline.patient.name,
      phone: dbUser.phone || timeline.patient.phone,
      gender: dbUser.gender || timeline.patient.gender,
      bloodGroup: dbUser.blood_group || timeline.patient.bloodGroup,
      dateOfBirth: dbUser.date_of_birth || timeline.patient.dateOfBirth,
      nidNumber: dbUser.nid || timeline.patient.nidNumber,
      photoUrl: dbUser.image || timeline.patient.photoUrl,
    };
  }

  return NextResponse.json(
    {
      success: true,
      authenticated: true,
      ...timeline,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;
  const { user } = auth;

  try {
    const body = await request.json();

    const cleanName = body.name !== undefined ? String(body.name || "").trim() : undefined;
    if (cleanName !== undefined && (cleanName.length < 2 || cleanName.length > 120)) {
      return NextResponse.json(
        { error: "Patient name must be between 2 and 120 characters." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const heightCm = body.heightCm !== undefined && body.heightCm !== "" ? Number(body.heightCm) : undefined;
    const weightKg = body.weightKg !== undefined && body.weightKg !== "" ? Number(body.weightKg) : undefined;
    if (heightCm !== undefined && (!Number.isFinite(heightCm) || heightCm < 30 || heightCm > 300)) {
      return NextResponse.json(
        { error: "Height must be between 30 and 300 cm." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (weightKg !== undefined && (!Number.isFinite(weightKg) || weightKg < 2 || weightKg > 500)) {
      return NextResponse.json(
        { error: "Weight must be between 2 and 500 kg." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { bmi, category } = computeBmiAndCategory(heightCm, weightKg);

    const updated = await resolveOrUpsertUnifiedPatient(
      {
        mrn: body.mrn || undefined,
        name: cleanName || user.name || "Patient",
        email: body.email || user.email,
        phone: body.phone || undefined,
        nidNumber: body.nidNumber || undefined,
        age: body.age ? Number(body.age) : undefined,
        gender: body.gender || undefined,
        bloodGroup: body.bloodGroup || undefined,
        dateOfBirth: body.dateOfBirth || undefined,
        photoUrl: body.photoUrl || undefined,
        heightCm,
        weightKg,
        allergies: Array.isArray(body.allergies) ? body.allergies : undefined,
        chronicConditions: Array.isArray(body.chronicConditions) ? body.chronicConditions : undefined,
        vitalsSnapshot: body.vitalsSnapshot || undefined,
      },
      user.organizationId || "org-default"
    );

    // Sync canonical User table so /settings, header, and refresh agree with Patient 360
    const dbUser = await getOrProvisionDbUserByEmail(user.email, user);
    if (dbUser) {
      await withDbTimeout(
        prisma.user.update({
          where: { email: dbUser.email },
          data: {
            ...(cleanName ? { name: cleanName } : {}),
            ...(body.phone !== undefined ? { phone: body.phone ? String(body.phone).trim() : null } : {}),
            ...(body.gender !== undefined ? { gender: body.gender || null } : {}),
            ...(body.bloodGroup !== undefined ? { bloodGroup: body.bloodGroup || null } : {}),
            ...(body.nidNumber !== undefined ? { nidNumber: body.nidNumber || null } : {}),
            ...(body.photoUrl ? { avatarUrl: String(body.photoUrl) } : {}),
          },
        }),
        4500
      );
      await withDbTimeout(
        prisma.healthPassCard.updateMany({
          where: { patientId: dbUser.id },
          data: {
            ...(cleanName ? { fullName: cleanName } : {}),
            ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
            ...(body.gender !== undefined ? { gender: body.gender || null } : {}),
            ...(body.bloodGroup !== undefined ? { bloodGroup: body.bloodGroup || null } : {}),
            ...(body.nidNumber !== undefined ? { nidNumber: body.nidNumber || null } : {}),
            ...(body.photoUrl ? { photoUrl: String(body.photoUrl) } : {}),
          },
        }),
        3000
      ).catch(() => {});
    }

    const timeline = await getPatient360Timeline({
      patientId: updated.patient.id,
      mrn: updated.patient.mrn,
      email: updated.patient.email,
      phone: updated.patient.phone,
    });

    const res = NextResponse.json(
      {
        success: true,
        bmi,
        bmiCategory: category,
        ...timeline,
      },
      { headers: NO_STORE_HEADERS }
    );

    if (cleanName && dbUser) {
      const token = await signSessionToken({
        id: dbUser.id,
        email: dbUser.email,
        name: cleanName,
        role: dbUser.role,
        organizationId: dbUser.organizationId,
      });
      attachSessionCookie(res, token);
    }

    return res;
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Failed to update patient 360 profile." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
