import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { attachSessionCookie, requireSessionUser, signSessionToken } from "@/lib/server-auth";
import {
  SEEDED_DEMO_ACCOUNTS,
  getOrProvisionDbUserByEmail,
  hashPasswordScrypt,
  normalizeEmail,
  verifyPasswordHash,
  verifySeededDemoPassword,
} from "@/lib/auth-registry";
import { resolveOrUpsertUnifiedPatient } from "@/lib/patient-hub";
import { buildAuthoritativeProfile, isValidAvatarValue } from "@/lib/profile-server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

const VALID_BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
const VALID_GENDERS = new Map([
  ["male", "Male"],
  ["female", "Female"],
  ["other", "Other"],
]);

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  try {
    const profile = await buildAuthoritativeProfile(auth.user.email, auth.user);
    if (!profile) {
      return noStoreJson({ error: "User record not found." }, 404);
    }
    return noStoreJson({ success: true, profile });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to load profile from database." },
      500
    );
  }
}

async function handleProfileUpdate(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  const { user: sessionUser } = auth;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return noStoreJson({ error: "Invalid request payload." }, 400);
  }

  const targetEmail = normalizeEmail(sessionUser.email);
  const existingUser = await getOrProvisionDbUserByEmail(targetEmail, sessionUser);
  if (!existingUser) {
    return noStoreJson({ error: "Authenticated user account does not exist." }, 404);
  }

  const updateData: Record<string, any> = {};

  // 1. Name validation
  const rawName = body.name !== undefined ? body.name : body.full_name;
  if (rawName !== undefined) {
    const cleanName = String(rawName ?? "").trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      return noStoreJson(
        { error: "Full name must be between 2 and 120 characters." },
        400
      );
    }
    updateData.name = cleanName;
  }

  // 2. Phone validation
  if (body.phone !== undefined) {
    const cleanPhone = String(body.phone ?? "").trim();
    if (cleanPhone.length > 0 && !/^[+\d][\d\s\-()]{5,24}$/.test(cleanPhone)) {
      return noStoreJson(
        { error: "Please enter a valid phone number (6-25 digits/symbols)." },
        400
      );
    }
    updateData.phone = cleanPhone || null;
  }

  // 3. Date of Birth
  const rawDob = body.date_of_birth !== undefined ? body.date_of_birth : body.dob;
  if (rawDob !== undefined) {
    const cleanDob = String(rawDob ?? "").trim();
    if (cleanDob.length > 0 && Number.isNaN(Date.parse(cleanDob))) {
      return noStoreJson({ error: "Please enter a valid date of birth." }, 400);
    }
    updateData.dateOfBirth = cleanDob || null;
  }

  // 4. Gender
  if (body.gender !== undefined) {
    const rawGender = String(body.gender ?? "").trim();
    if (rawGender.length > 0) {
      const normalizedGender = VALID_GENDERS.get(rawGender.toLowerCase());
      if (!normalizedGender) {
        return noStoreJson(
          { error: "Gender must be Male, Female, or Other." },
          400
        );
      }
      updateData.gender = normalizedGender;
    } else {
      updateData.gender = null;
    }
  }

  // 5. Blood Group
  const rawBlood = body.blood_group !== undefined ? body.blood_group : body.bloodGroup;
  if (rawBlood !== undefined) {
    const cleanBlood = String(rawBlood ?? "").trim().toUpperCase();
    if (cleanBlood.length > 0 && !VALID_BLOOD_GROUPS.has(cleanBlood)) {
      return noStoreJson(
        { error: "Blood group must be one of A+, A-, B+, B-, AB+, AB-, O+, O-." },
        400
      );
    }
    updateData.bloodGroup = cleanBlood || null;
  }

  // 6. Text fields
  if (body.address !== undefined) {
    const cleanAddr = String(body.address ?? "").trim();
    if (cleanAddr.length > 500) {
      return noStoreJson({ error: "Address must be 500 characters or fewer." }, 400);
    }
    updateData.address = cleanAddr || null;
  }
  if (body.nid !== undefined) {
    const cleanNid = String(body.nid ?? "").trim();
    updateData.nidNumber = cleanNid || null;
  }
  const rawEmergency =
    body.emergency_contact !== undefined ? body.emergency_contact : body.emergencyContact;
  if (rawEmergency !== undefined) {
    updateData.emergencyContact = String(rawEmergency ?? "").trim() || null;
  }
  if (body.specialty !== undefined) {
    updateData.specialty = String(body.specialty ?? "").trim() || null;
  }
  if (body.hospital_name !== undefined) {
    const cleanHosp = String(body.hospital_name ?? "").trim();
    if (cleanHosp.length > 150) {
      return noStoreJson({ error: "Hospital name is too long." }, 400);
    }
    updateData.hospitalName = cleanHosp || null;
  }
  if (body.bio !== undefined) {
    updateData.bio = String(body.bio ?? "").trim() || null;
  }
  if (body.qualification !== undefined) {
    updateData.qualification = String(body.qualification ?? "").trim() || null;
  }
  if (body.experience_years !== undefined && body.experience_years !== "") {
    const exp = Number(body.experience_years);
    if (!Number.isFinite(exp) || exp < 0 || exp > 80) {
      return noStoreJson(
        { error: "Experience years must be a number between 0 and 80." },
        400
      );
    }
    updateData.experienceYears = Math.round(exp);
  }
  if (body.consultation_fee !== undefined && body.consultation_fee !== "") {
    const cleanFeeStr = String(body.consultation_fee).replace(/[^\d.-]/g, "");
    const fee = Number(cleanFeeStr);
    if (!cleanFeeStr || !Number.isFinite(fee) || fee < 0 || fee > 1_000_000) {
      return noStoreJson(
        { error: "Consultation fee must be a valid non-negative amount." },
        400
      );
    }
    updateData.consultationFee = fee;
  }

  // 7. Avatar image URL / Data URL
  if (body.removeAvatar === true || body.image === null) {
    updateData.avatarUrl = null;
  } else {
    const rawImg = body.image !== undefined ? body.image : body.avatar_url;
    if (typeof rawImg === "string" && rawImg.trim().length > 0) {
      if (!isValidAvatarValue(rawImg)) {
        return noStoreJson(
          { error: "Invalid profile image format or image exceeds size limit." },
          400
        );
      }
      updateData.avatarUrl = rawImg.trim();
    }
  }

  // 8. Password change
  if (body.newPassword !== undefined && String(body.newPassword).length > 0) {
    const newPassword = String(body.newPassword);
    if (newPassword.length < 6) {
      return noStoreJson(
        { error: "New password must be at least 6 characters." },
        400
      );
    }
    const isAdminDirect =
      sessionUser.role === "admin" && body.currentPassword === undefined;
    if (!isAdminDirect) {
      const curr = String(body.currentPassword || "");
      if (!curr) {
        return noStoreJson(
          { error: "Current password is required to change password." },
          400
        );
      }
      const seeded = SEEDED_DEMO_ACCOUNTS[targetEmail];
      const matchesStored = existingUser.passwordHash
        ? verifyPasswordHash(curr, existingUser.passwordHash)
        : false;
      const matchesSeeded =
        seeded && existingUser.passwordHash === seeded.passwordSha256
          ? verifySeededDemoPassword(curr, seeded)
          : false;
      if (!matchesStored && !matchesSeeded) {
        return noStoreJson({ error: "Current password is incorrect." }, 400);
      }
    }
    updateData.passwordHash = hashPasswordScrypt(newPassword);
  }

  // 9. Merge profileMeta cleanly (plus convenience role fields city / bed_count)
  const metaPatch: Record<string, any> =
    body.profileMeta && typeof body.profileMeta === "object" ? { ...body.profileMeta } : {};
  if (body.city !== undefined) metaPatch.city = String(body.city || "").trim();
  if (body.bed_count !== undefined && body.bed_count !== "") {
    const beds = Number(body.bed_count);
    if (!Number.isFinite(beds) || beds < 0) {
      return noStoreJson({ error: "Bed count must be a non-negative number." }, 400);
    }
    metaPatch.bed_count = Math.round(beds);
  }
  if (Object.keys(metaPatch).length > 0) {
    updateData.profileMeta = {
      ...(existingUser.profileMeta || {}),
      ...metaPatch,
    };
  }

  try {
    const savedDbUser = await withDbTimeout(
      prisma.user.update({
        where: { email: targetEmail },
        data: updateData,
      }),
      5000
    );

    // Synchronize dependent tables in PostgreSQL so /health-card, /patient/profile, etc. read consistent DB truth
    if (savedDbUser.role === "patient") {
      try {
        await resolveOrUpsertUnifiedPatient(
          {
            name: savedDbUser.name,
            email: savedDbUser.email,
            phone: savedDbUser.phone,
            gender: savedDbUser.gender,
            bloodGroup: savedDbUser.bloodGroup,
            dateOfBirth: savedDbUser.dateOfBirth,
            nidNumber: savedDbUser.nidNumber,
            photoUrl: savedDbUser.avatarUrl,
          },
          savedDbUser.organizationId || "org-default"
        );
      } catch {}

      try {
        await withDbTimeout(
          prisma.healthPassCard.updateMany({
            where: { patientId: savedDbUser.id },
            data: {
              fullName: savedDbUser.name,
              ...(savedDbUser.phone !== undefined ? { phone: savedDbUser.phone } : {}),
              ...(savedDbUser.bloodGroup !== undefined ? { bloodGroup: savedDbUser.bloodGroup } : {}),
              ...(savedDbUser.dateOfBirth !== undefined ? { dateOfBirth: savedDbUser.dateOfBirth } : {}),
              ...(savedDbUser.gender !== undefined ? { gender: savedDbUser.gender } : {}),
              ...(savedDbUser.nidNumber !== undefined ? { nidNumber: savedDbUser.nidNumber } : {}),
              ...(savedDbUser.emergencyContact !== undefined ? { emergencyContact: savedDbUser.emergencyContact } : {}),
              ...(updateData.avatarUrl !== undefined ? { photoUrl: savedDbUser.avatarUrl } : {}),
            },
          }),
          3000
        );
      } catch {}
    }

    const freshProfile = await buildAuthoritativeProfile(targetEmail, sessionUser);
    const res = noStoreJson({
      success: true,
      profile: freshProfile,
      user: freshProfile,
    });

    const refreshedToken = await signSessionToken({
      id: savedDbUser.id,
      email: savedDbUser.email,
      name: savedDbUser.name,
      role: (savedDbUser.role as any) || sessionUser.role,
      organizationId: savedDbUser.organizationId || sessionUser.organizationId,
      doctorId: savedDbUser.doctorId || sessionUser.doctorId,
      assistantId: savedDbUser.assistantId || sessionUser.assistantId,
    });
    return attachSessionCookie(res, refreshedToken);
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Database error while saving profile." },
      500
    );
  }
}

export async function PUT(request: NextRequest) {
  return handleProfileUpdate(request);
}

export async function PATCH(request: NextRequest) {
  return handleProfileUpdate(request);
}
