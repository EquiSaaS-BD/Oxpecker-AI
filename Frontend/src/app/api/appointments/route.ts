import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function mapAppointment(appointment: any) {
  const dateTime = new Date(appointment.dateTime);
  const token = appointment.notes?.match(/(?:^|\s)Token:([^\s]+)/)?.[1] || `TK-${appointment.id.slice(0, 6).toUpperCase()}`;
  return {
    id: appointment.id,
    token,
    patient: appointment.patient.name,
    age: appointment.patient.age,
    gender: appointment.patient.gender,
    phone: appointment.patient.phone,
    doctor: appointment.doctor.name,
    dept: appointment.doctor.speciality,
    time: dateTime.toLocaleTimeString("en-BD", { hour: "2-digit", minute: "2-digit" }),
    date: dateTime.toISOString().slice(0, 10),
    type: appointment.type === "video" ? "Telehealth Video" : "In-Person Consultation",
    priority: "Normal",
    status: appointment.status,
    notes: appointment.notes || "",
    createdAt: appointment.createdAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;
  const { user } = auth;
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token")?.trim();
    const status = searchParams.get("status");
    const where: any = { organizationId: user.organizationId };
    if (user.role === "admin") delete where.organizationId;
    if (user.role === "patient") where.patient = { email: user.email };
    if (status && status !== "All") where.status = status.toLowerCase().replaceAll(" ", "_");
    if (token) where.notes = { contains: `Token:${token}` };

    const appointments = await withDbTimeout(
      prisma.appointment.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: { patient: true, doctor: true },
        take: 100,
      }),
      4000
    );
    const formatted = appointments.map(mapAppointment);
    if (token) {
      const appointment = formatted[0];
      return appointment
        ? NextResponse.json({ success: true, appointment, source: "database" })
        : NextResponse.json({ error: "Appointment not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true, appointments: formatted, source: "database" });
  } catch (error) {
    console.error("APPOINTMENTS_DATABASE_READ_FAILED", error);
    return NextResponse.json({ error: "Appointment data is temporarily unavailable." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await requireSessionUser(request, ["doctor", "hospital", "assistant", "admin"]);
  if (auth.error) return auth.error;
  const { user } = auth;

  try {
    const body = await request.json();
    const name = String(body.name || body.patient || "").trim();
    const doctorId = String(body.doctorId || body.doctor || "").trim();
    const phone = String(body.phone || "").trim();
    const age = body.age === undefined || body.age === "" ? null : Number(body.age);
    const dateTime = new Date(body.dateTime || body.scheduledAt || "");
    const token = String(body.tokenId || body.token || "").trim();
    if (!name || name.length > 120 || !doctorId || !phone || phone.length > 32 || !token || token.length > 32) {
      return NextResponse.json({ error: "Patient name, phone, doctor ID, and token are required." }, { status: 400 });
    }
    if (age !== null && (!Number.isInteger(age) || age < 0 || age > 125)) {
      return NextResponse.json({ error: "Patient age must be a whole number between 0 and 125." }, { status: 400 });
    }
    if (Number.isNaN(dateTime.getTime())) {
      return NextResponse.json({ error: "A valid appointment date and time are required." }, { status: 400 });
    }

    const created = await withDbTimeout(
      prisma.$transaction(async (tx) => {
        const doctor = await tx.doctor.findFirst({
          where: { id: doctorId, organizationId: user.organizationId, isActive: true },
        });
        if (!doctor) throw new Error("APPOINTMENT_DOCTOR_NOT_FOUND");

        const existingPatient = await tx.patient.findFirst({
          where: { organizationId: user.organizationId, phone },
        });
        const patient = existingPatient
          ? await tx.patient.update({
              where: { id: existingPatient.id },
              data: { name, age, gender: body.gender ? String(body.gender).slice(0, 32) : existingPatient.gender },
            })
          : await tx.patient.create({
              data: {
                mrn: `OX-${randomUUID()}`,
                organizationId: user.organizationId,
                name,
                age,
                gender: body.gender ? String(body.gender).slice(0, 32) : null,
                phone,
              },
            });
        return tx.appointment.create({
          data: {
            organizationId: user.organizationId,
            patientId: patient.id,
            doctorId: doctor.id,
            hospitalName: doctor.hospital,
            specialty: doctor.speciality,
            source: "hms_walkin",
            dateTime,
            type: body.type === "video" ? "video" : "in_person",
            status: "pending",
            notes: `Token:${token}${body.symptoms ? `; Reason:${String(body.symptoms).slice(0, 500)}` : ""}`,
          },
          include: { patient: true, doctor: true },
        });
      }),
      6000
    );

    const appointment = mapAppointment(created);
    return NextResponse.json({
      success: true,
      message: `Appointment ${appointment.token} was saved.`,
      appointment,
      source: "database",
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "APPOINTMENT_DOCTOR_NOT_FOUND") {
      return NextResponse.json({ error: "The selected doctor is not available in this organization." }, { status: 404 });
    }
    console.error("APPOINTMENT_DATABASE_WRITE_FAILED", error);
    return NextResponse.json({ error: "Appointment was not saved. Please retry." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const auth = await requireSessionUser(request, ["doctor", "hospital", "assistant", "admin"]);
  if (auth.error) return auth.error;
  try {
    const body = await request.json();
    const id = String(body.id || "").trim();
    const status = String(body.status || "").trim().toLowerCase();
    const allowed = new Set(["pending", "confirmed", "in_progress", "completed", "cancelled"]);
    if (!id || !allowed.has(status)) {
      return NextResponse.json({ error: "Appointment ID and a valid status are required." }, { status: 400 });
    }
    const appointment = await withDbTimeout(prisma.appointment.update({
      where: { id, organizationId: auth.user.organizationId },
      data: { status },
      include: { patient: true, doctor: true },
    }), 4000);
    return NextResponse.json({ success: true, appointment: mapAppointment(appointment) });
  } catch (error) {
    console.error("APPOINTMENT_DATABASE_UPDATE_FAILED", error);
    return NextResponse.json({ error: "Appointment status was not updated." }, { status: 503 });
  }
}
