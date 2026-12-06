/**
 * Seed the Doctor table from the bundled directory (`src/lib/doctorsDb.json`,
 * exposed as `mockDoctors`).
 *
 *   npx prisma db seed          # or: npm run db:seed
 *
 * Why this exists: the voice assistant offers doctors from the bundled
 * directory, but `Appointment.doctorId` is a foreign key to `Doctor`. With an
 * empty table, every voice booking fails on the constraint. `booking.ts` can
 * materialise a doctor on demand as a fallback; seeding is the intended path.
 *
 * Idempotent: safe to run repeatedly. Existing rows are updated, not duplicated.
 * Never deletes doctors that are not in the directory.
 */
import { PrismaClient } from "@prisma/client";
import { mockDoctors } from "../src/lib/mockData";

const prisma = new PrismaClient();

/** "12" | 12 | "12 Years" -> 12 */
function years(value: unknown): number {
  const n = Number(String(value ?? "").replace(/[^0-9]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

async function main() {
  const organizationId = process.env.SEED_ORGANIZATION_ID || "org-default";
  let created = 0;
  let updated = 0;

  for (const d of mockDoctors) {
    const data = {
      organizationId,
      name: d.name,
      degree: d.title || d.specialty,
      speciality: d.specialty,
      experience: years(d.experienceYears),
      hospital: d.hospital,
      consultationFee: Number(d.fee) || 0,
      languages: ["Bangla", "English"],
      availableSlots: d.timeSlots ?? [],
      location: d.location,
      lat: d.mapLocation?.lat ?? null,
      lng: d.mapLocation?.lng ?? null,
      rating: Number(d.rating) || 0,
      reviewCount: Number(d.reviews) || 0,
      photoUrl: d.image || null,
      gender: null as string | null,
      isActive: true,
    };

    const existing = await prisma.doctor.findUnique({ where: { id: d.id }, select: { id: true } });
    await prisma.doctor.upsert({
      where: { id: d.id },
      create: { id: d.id, ...data },
      update: data,
    });
    if (existing) updated++;
    else created++;
  }

  const total = await prisma.doctor.count();
  console.log(`[seed] doctors: ${created} created, ${updated} updated, ${total} in table`);
}

main()
  .catch((err) => {
    console.error("[seed] failed:", err?.message || err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
