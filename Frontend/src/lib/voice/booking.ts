/**
 * Voice booking — creates a REAL doctor appointment in the existing
 * Appointment model. This is separate from POST /api/appointments, which is a
 * hospital walk-in queue and must not be reused (it attaches the first doctor
 * in the DB, unfiltered).
 *
 * A booking is only ever created after the caller has given a clear spoken
 * "yes" at the confirmation stage (enforced in conversation.ts).
 */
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

  // If this exact doctor+time is already taken, move to the doctor's next published slot.
  let finalDateTime = dateTime;
  let finalSlotLabel = slot?.label || dateTime.toLocaleString("bn-BD");
  const clash = await withDbTimeout(
    prisma.appointment.findFirst({
      where: { doctorId: doctor.id, dateTime, status: { not: "cancelled" } },
    }),
    2000
  ).catch(() => null);
  if (clash) {
    const next = doctor.slots.find(
      (s) => s.dateTimeISO && Date.parse(s.dateTimeISO) > dateTime.getTime()
    );
    if (next?.dateTimeISO) {
      finalDateTime = new Date(next.dateTimeISO);
      finalSlotLabel = next.label;
    }
  }

  const slotPublished = Boolean(slot?.published && slot?.dateTimeISO);
  const appointment = await withDbTimeout(
    prisma.appointment.create({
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
        paymentStatus: "unpaid", // patients pay nothing to Oxpecker; fee is paid at the chamber as usual
        notes: [
          "Voice assistant booking (source: voice).",
          args.symptomSummary ? `সমস্যা: ${args.symptomSummary}` : "",
          slotPublished ? "" : "Slot not published by clinic — clinic to confirm exact time by phone.",
        ]
          .filter(Boolean)
          .join(" "),
      },
    }),
    3000
  );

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

export async function getVoiceSlip(appointmentId: string): Promise<VoiceSlip | null> {
  const apt = await withDbTimeout(
    prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { patient: true, doctor: true },
    }),
    2500
  ).catch(() => null);
  if (!apt || apt.source !== "voice") return null;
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
