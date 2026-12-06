import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { createVoiceBooking, getAppointmentPatientContact, getVoiceSlip } from "@/lib/voice/booking";
import { getDoctorById } from "@/lib/voice/doctor-search";
import { getVoiceSession } from "@/lib/voice/session-store";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/booking — create a doctor appointment from the voice flow.
 *
 * This is a NEW endpoint: the existing POST /api/appointments is a hospital
 * walk-in queue and books the first doctor in the DB, so it must not be used.
 * Booking through this endpoint requires a live voice session that has
 * reached the confirmation stage with a selected doctor, and an explicit
 * `confirmed: true` — the spoken "yes" gate lives in conversation.ts; this
 * endpoint re-checks it server-side so a booking can never be created
 * without the confirmation step.
 *
 * Body: { sessionId, doctorId, slotLabel?, slotDateTimeISO?, confirmed: true }
 * Returns the appointment slip data (see GET for the printable slip page).
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  if (!session || session.userId !== auth.user.id) {
    return NextResponse.json({ error: "কলটি শেষ হয়ে গেছে।", sessionEnded: true }, { status: 410 });
  }
  if (body?.confirmed !== true || session.stage !== "confirm" || !session.selectedDoctor) {
    return NextResponse.json(
      { error: "বুকিংয়ের আগে মুখে স্পষ্ট সম্মতি দরকার। আগে ডাক্তার বেছে নিয়ে 'হ্যাঁ' বলুন।" },
      { status: 400 }
    );
  }
  if (typeof body?.doctorId !== "string" || body.doctorId !== session.selectedDoctor.id) {
    return NextResponse.json({ error: "নির্বাচিত ডাক্তারের সাথে মিলছে না।" }, { status: 400 });
  }

  const doctor = await getDoctorById(body.doctorId);
  if (!doctor) {
    return NextResponse.json({ error: "দুঃখিত, এই ডাক্তার এখন আর তালিকায় নেই।" }, { status: 404 });
  }

  try {
    const slip = await createVoiceBooking({
      user: auth.user,
      doctor,
      slot: session.selectedSlot,
      phone: session.phone,
      patientName: session.patientName,
      symptomSummary: session.symptomSummary,
    });
    session.appointmentId = slip.appointmentId;
    session.bookingReference = slip.reference;
    session.stage = "done";
    return NextResponse.json({ success: true, slip });
  } catch {
    return NextResponse.json(
      { error: "দুঃখিত, বুকিংটা এখন সম্পন্ন করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/ai/voice/booking?id=<appointmentId> — slip data for the printable
 * pass page. Deliberately NOT gated by the voice feature flag: a booking that
 * already exists must stay printable even if the voice service is turned off.
 * Access is limited to the appointment's own patient (by email) or staff.
 */
export async function GET(req: NextRequest) {
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing appointment id" }, { status: 400 });

  const staff = ["doctor", "hospital", "assistant", "admin"].includes(String(auth.user.role));
  if (!staff) {
    const contact = await getAppointmentPatientContact(id);
    if (!contact) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
    const mine = Boolean(contact.email) && contact.email === auth.user.email;
    if (!mine) {
      return NextResponse.json(
        { error: "এই অ্যাপয়েন্টমেন্টের পাসটি আপনার নয়। নিজের অ্যাপয়েন্টমেন্ট তালিকা থেকে খুলুন।" },
        { status: 403 }
      );
    }
  }

  const slip = await getVoiceSlip(id);
  if (!slip) return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  return NextResponse.json({ slip });
}
