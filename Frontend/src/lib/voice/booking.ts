/**
 * Voice booking — creates a REAL doctor appointment in the existing
 * Appointment model. This is separate from POST /api/appointments, which is a
 * hospital walk-in queue and must not be reused (it attaches the first doctor
 * in the DB, unfiltered).
 *
 * A booking is only ever created after the caller has given a clear spoken
 * "yes" at the confirmation stage (enforced in conversation.ts).
 */
import { Prisma } from "@prisma/client";
import { prisma, withDbTimeout } from "@/lib/prisma";
import type { SessionUser } from "@/lib/server-auth";
import type { VoiceDoctor, VoiceSlot } from "./doctor-search";

export interface VoiceSlip {
  appointmentId: string;
  reference: string;
  patientName: string;
  healthId: string | null;
  phone: string | null;
  doctorName: string;
  speciality: string;
  hospital: string;
  location: string;
  fee: number;
  slotLabel: string;
  /** False when the clinic has not published this slot — the slip says the clinic will confirm the exact time by phone. */
  slotPublished: boolean;
  dateTimeISO: string;
}

async function resolvePatient(
  user: SessionUser,
  phone: string | null,
  name: string
): Promise<{ id: string; mrn: string; name: string; phone: string | null }> {
  const orgId = user.organizationId || "org-default";
  const byEmailOrPhone = await withDbTimeout(
    prisma.patient.findFirst({
      where: {
        organizationId: orgId,
        OR: [
          ...(user.email ? [{ email: user.email }] : []),
          ...(phone ? [{ phone }] : []),
        ],
      },
    }),
    2500
  ).catch(() => null);
  if (byEmailOrPhone) return byEmailOrPhone;

  // Create a minimal patient record so the booking is attached to a Health ID (mrn).
  for (let attempt = 0; attempt < 3; attempt++) {
    const mrn = `HP-V${Math.floor(100000 + Math.random() * 900000)}`;
    try {
      const created = await withDbTimeout(
        prisma.patient.create({
          data: {
            mrn,
            name: name || user.name || "Patient",
            email: user.email || null,
            phone: phone || null,
            organizationId: orgId,
          },
        }),
        2500
      );
      return created;
    } catch {
      // mrn collision — retry with a new one
    }
  }
  throw new Error("Could not resolve patient record for booking");
}

function slotDateTime(slot: VoiceSlot | null): Date {
  if (slot?.dateTimeISO) {
    const d = new Date(slot.dateTimeISO);
    if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now() - 60_000) return d;
  }
  // The clinic has not published a machine-readable time: book for tomorrow
  // 10:00 local and mark the slip "clinic will confirm exact time by phone".
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return d;
}

/**
 * The voice flow may offer a doctor from the bundled directory, which is a real
 * directory entry but not necessarily a row in the Doctor table. Appointment
 * has a foreign key to Doctor, so the row is materialised here (once) before
 * the appointment is written. Without this, every booking for a directory-only
 * doctor fails on the foreign key.
 */
async function ensureDoctorRow(doctor: VoiceDoctor): Promise<void> {
  const existing = await withDbTimeout(
    prisma.doctor.findUnique({ where: { id: doctor.id }, select: { id: true } }),
    2000
  ).catch(() => null);
  if (existing) return;
  await withDbTimeout(
    prisma.doctor.create({
      data: {
        id: doctor.id,
        organizationId: "org-default",
        name: doctor.name,
        degree: doctor.degree || doctor.speciality,
        speciality: doctor.speciality,
        experience: doctor.experience || 0,
        hospital: doctor.hospital,
        consultationFee: doctor.consultationFee,
        languages: ["Bangla", "English"],
        location: doctor.location,
        rating: doctor.rating,
        gender: doctor.gender,
        isActive: true,
      },
    }),
    3000
  );
}

export async function createVoiceBooking(args: {
  user: SessionUser;
  doctor: VoiceDoctor;
  slot: VoiceSlot | null;
  phone: string | null;
  patientName: string;
  symptomSummary: string;
}): Promise<VoiceSlip> {
  const { user, doctor, slot } = args;
  const patient = await resolvePatient(user, args.phone, args.patientName);
  const dateTime = slotDateTime(slot);

  // The clash check and the insert must be ONE atomic step. Previously they were
  // two statements, so two callers confirming at the same moment could both read
  // "free" and both write — a double booking. Serializable isolation makes the
  // second transaction fail and retry, where it then sees the clash.
  await ensureDoctorRow(doctor);

  const slotPublished = Boolean(slot?.published && slot?.dateTimeISO);

  const bookOnce = async (): Promise<{ appointment: any; finalDateTime: Date; finalSlotLabel: string }> =>
    prisma.$transaction(
      async (tx) => {
        const clash = await tx.appointment.findFirst({
          where: { doctorId: doctor.id, dateTime, status: { not: "cancelled" } },
        });

        // If this exact doctor+time is already taken, move to the doctor's next
        // published slot; if there is none, refuse rather than double-book.
        let finalDateTime = dateTime;
        let finalSlotLabel = slot?.label || dateTime.toLocaleString("bn-BD");
        if (clash) {
          const next = doctor.slots.find(
            (s) => s.dateTimeISO && Date.parse(s.dateTimeISO) > dateTime.getTime()
          );
          if (!next?.dateTimeISO) throw new Error("slot_taken");
          finalDateTime = new Date(next.dateTimeISO);
          finalSlotLabel = next.label;
        }

        const appointment = await tx.appointment.create({
          data: {
            organizationId: user.organizationId || "org-default",
            patientId: patient.id,
            doctorId: doctor.id,
            hospitalName: doctor.hospital,
            specialty: doctor.speciality,
            source: "voice",
            dateTime: finalDateTime,
            type: "in_person",
            status: "pending",
            paymentStatus: "unpaid", // patients pay nothing to Oxpecker; the fee is paid at the chamber
            notes: [
            "Voice assistant booking (source: voice).",
            args.symptomSummary ? `সমস্যা: ${args.symptomSummary}` : "",
            slotPublished ? "" : "Slot not published by clinic — clinic to confirm exact time by phone.",
          ]
            .filter(Boolean)
            .join(" "),
          },
        });
        return { appointment, finalDateTime, finalSlotLabel };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

  let booked: { appointment: any; finalDateTime: Date; finalSlotLabel: string } | null = null;
  for (let attempt = 0; attempt < 3 && !booked; attempt++) {
    try {
      booked = await withDbTimeout(bookOnce(), 4000);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // 40001 = serialization failure (retryable), P2002 = the unique index on
      // (doctorId, dateTime) fired (also retryable: the retry re-reads the clash).
      if (attempt < 2 && (code === "40001" || code === "P2002")) continue;
      throw err;
    }
  }
  if (!booked) throw new Error("booking_conflict");

  const { appointment, finalDateTime, finalSlotLabel } = booked;

  return {
    appointmentId: appointment.id,
    reference: `OXV-${appointment.id.slice(0, 8).toUpperCase()}`,
    patientName: patient.name,
    healthId: patient.mrn,
    phone: patient.phone,
    doctorName: doctor.name,
    speciality: doctor.speciality,
    hospital: doctor.hospital,
    location: doctor.location,
    fee: doctor.consultationFee,
    slotLabel: finalSlotLabel,
    slotPublished,
    dateTimeISO: finalDateTime.toISOString(),
  };
}

/**
 * Slip data for an appointment — used by the printable page behind the
 * "Download Memo" button on every appointment pass, not only voice bookings
 * (the voice flow extends this page rather than duplicating it).
 */
/**
 * Contact details of the patient an appointment belongs to — used to decide
 * who may read that appointment's slip. Deliberately returns only the two
 * fields needed for the check, never the whole patient record.
 */
export async function getAppointmentPatientContact(
  appointmentId: string
): Promise<{ email: string | null; phone: string | null } | null> {
  const apt = await withDbTimeout(
    prisma.appointment.findUnique({
      where: { id: appointmentId },
      select: { patient: { select: { email: true, phone: true } } },
    }),
    2500
  ).catch(() => null);
  if (!apt) return null;
  return { email: apt.patient?.email ?? null, phone: apt.patient?.phone ?? null };
}

export async function getVoiceSlip(appointmentId: string): Promise<VoiceSlip | null> {
  const apt = await withDbTimeout(
    prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { patient: true, doctor: true },
    }),
    2500
  ).catch(() => null);
  if (!apt) return null;
  return {
    appointmentId: apt.id,
    reference: `OXV-${apt.id.slice(0, 8).toUpperCase()}`,
    patientName: apt.patient?.name || "Patient",
    healthId: apt.patient?.mrn || null,
    phone: apt.patient?.phone || null,
    doctorName: apt.doctor?.name || "",
    speciality: apt.doctor?.speciality || apt.specialty || "",
    hospital: apt.doctor?.hospital || apt.hospitalName || "",
    location: apt.doctor?.location || "",
    fee: apt.doctor?.consultationFee ?? 0,
    slotLabel: new Date(apt.dateTime).toLocaleString("bn-BD"),
    slotPublished: !(apt.notes || "").includes("Slot not published"),
    dateTimeISO: new Date(apt.dateTime).toISOString(),
  };
}
