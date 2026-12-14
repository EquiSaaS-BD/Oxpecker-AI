import { prisma, withDbTimeout } from "@/lib/prisma";
import { getOrProvisionDbUserByEmail } from "@/lib/auth-registry";

export function isValidAvatarValue(val: string): boolean {
  const s = val.trim();
  if (!s || s.length > 2_800_000) return false;
  return (
    s.startsWith("data:image/") ||
    s.startsWith("https://") ||
    s.startsWith("http://") ||
    s.startsWith("/")
  );
}

export async function buildAuthoritativeProfile(email: string, sessionFallback?: any) {
  const dbUser = await getOrProvisionDbUserByEmail(email, sessionFallback);
  if (!dbUser) return null;

  let patientExtra: any = null;
  let cardExtra: any = null;
  if (dbUser.role === "patient") {
    try {
      [patientExtra, cardExtra] = await withDbTimeout(
        Promise.all([
          prisma.patient.findFirst({
            where: { OR: [{ email: dbUser.email }, { id: dbUser.id }] },
            select: {
              phone: true,
              gender: true,
              bloodGroup: true,
              dateOfBirth: true,
              nidNumber: true,
              photoUrl: true,
            },
          }),
          prisma.healthPassCard.findFirst({
            where: { patientId: dbUser.id },
            select: {
              phone: true,
              gender: true,
              bloodGroup: true,
              dateOfBirth: true,
              nidNumber: true,
              emergencyContact: true,
              photoUrl: true,
            },
          }),
        ]),
        3000
      );
    } catch {}
  }

  const dob = dbUser.date_of_birth ?? cardExtra?.dateOfBirth ?? patientExtra?.dateOfBirth ?? "";
  const gender = dbUser.gender ?? cardExtra?.gender ?? patientExtra?.gender ?? "";
  const bloodGroup = dbUser.blood_group ?? cardExtra?.bloodGroup ?? patientExtra?.bloodGroup ?? "";
  const phone = dbUser.phone ?? cardExtra?.phone ?? patientExtra?.phone ?? "";
  const nid = dbUser.nid ?? cardExtra?.nidNumber ?? patientExtra?.nidNumber ?? "";
  const emergencyContact = dbUser.emergency_contact ?? cardExtra?.emergencyContact ?? "";
  const image = dbUser.image ?? cardExtra?.photoUrl ?? patientExtra?.photoUrl ?? null;
  const meta = dbUser.profileMeta || {};

  return {
    id: dbUser.id,
    name: dbUser.name,
    full_name: dbUser.name,
    email: dbUser.email,
    role: dbUser.role,
    status: dbUser.status,
    organizationId: dbUser.organizationId,
    phone,
    date_of_birth: dob,
    dob,
    gender,
    blood_group: bloodGroup,
    bloodGroup,
    address: dbUser.address ?? "",
    image,
    avatar_url: image,
    nid,
    emergency_contact: emergencyContact,
    emergencyContact,
    specialty: dbUser.specialty ?? "",
    hospital_name: dbUser.hospital_name ?? "",
    bio: dbUser.bio ?? "",
    qualification: dbUser.qualification ?? "",
    experience_years: dbUser.experience_years ?? undefined,
    consultation_fee: dbUser.consultation_fee ?? undefined,
    bmdcRegNo: dbUser.bmdcRegNo ?? "",
    bmdcStatus: dbUser.bmdcStatus ?? "none",
    doctorId: dbUser.doctorId,
    assistantId: dbUser.assistantId,
    profileMeta: meta,
    city: meta?.city ?? "",
    bed_count: meta?.bed_count ?? undefined,
  };
}
