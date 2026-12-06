import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { createVoiceBooking, getAppointmentPatientContact, getVoiceSlip } from "@/lib/voice/booking";
import { DoctorDirectoryUnavailableError, getDoctorById } from "@/lib/voice/doctor-search";
import { getVoiceSession } from "@/lib/voice/session-store";
import { requireSessionUser } from "@/lib/server-auth";
import { sanitizeSpokenReply } from "@/lib/voice/conversation";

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
  if (session.appointmentId && session.bookingReference) {
    const existing = await getVoiceSlip(session.appointmentId);
    if (existing) {
      const reply = bookingConfirmation(session.lang, existing.doctorName, existing.slotLabel, existing.slotPublished);
      return NextResponse.json({ success: true, slip: existing, reply, alreadyBooked: true });
    }
    console.error(`[Oxpecker Voice] code=VOICE_BOOKING_SLIP_LOOKUP_FAILED session=${session.id} appointment=${session.appointmentId}`);
    return NextResponse.json({ error: "বুকিংয়ের অবস্থা এখন নিশ্চিত করা যাচ্ছে না।", code: "VOICE_BOOKING_STATUS_UNKNOWN" }, { status: 503 });
  }
  if (session.bookingInProgress) {
    return NextResponse.json({ error: "বুকিংটি নিশ্চিত করা হচ্ছে। একটু অপেক্ষা করুন।", code: "VOICE_BOOKING_IN_PROGRESS" }, { status: 409 });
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

  let doctor: Awaited<ReturnType<typeof getDoctorById>>;
  session.bookingInProgress = true;
  try {
    doctor = await getDoctorById(body.doctorId);
  } catch (error) {
    session.bookingInProgress = false;
    if (!(error instanceof DoctorDirectoryUnavailableError)) throw error;
    console.error(`[Oxpecker Voice] code=VOICE_DOCTOR_LOOKUP_FAILED session=${session.id}`);
    return NextResponse.json({ error: "ডাক্তারদের তালিকা এখন পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।", code: "VOICE_DOCTOR_LOOKUP_FAILED" }, { status: 503 });
  }
  if (!doctor) {
    session.bookingInProgress = false;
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
    session.bookingInProgress = false;
    session.stage = "done";
    const reply = bookingConfirmation(session.lang, slip.doctorName, slip.slotLabel, slip.slotPublished);
    session.transcript.push({ role: "assistant", text: reply });
    return NextResponse.json({ success: true, slip, reply });
  } catch (error) {
    session.bookingInProgress = false;
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[Oxpecker Voice] code=VOICE_BOOKING_WRITE_FAILED session=${session.id} reason=${reason}`);
    if (reason === "doctor_unavailable") {
      session.stage = "options";
      session.selectedDoctor = null;
      session.selectedSlot = null;
      return NextResponse.json({ error: "এই ডাক্তার এখন আর বুকিংয়ের জন্য নেই। নতুন করে ডাক্তার বেছে নিন।", code: "VOICE_DOCTOR_UNAVAILABLE" }, { status: 409 });
    }
    if (reason === "slot_taken" || reason === "booking_conflict") {
      session.stage = "options";
      session.selectedDoctor = null;
      session.selectedSlot = null;
      return NextResponse.json({ error: "এই সময়টি আর খালি নেই। অন্য সময় বেছে আবার নিশ্চিত করুন।", code: "VOICE_SLOT_TAKEN" }, { status: 409 });
    }
    if (error instanceof DoctorDirectoryUnavailableError) {
      return NextResponse.json({ error: "ডাক্তারদের তালিকা এখন পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।", code: "VOICE_DOCTOR_LOOKUP_FAILED" }, { status: 503 });
    }
    return NextResponse.json(
      { error: "দুঃখিত, বুকিংটি হয়নি। একটু পরে আবার চেষ্টা করুন।" },
      { status: 500 }
    );
  }
}

function bookingConfirmation(lang: "bn" | "en", doctorName: string, slotLabel: string, slotPublished: boolean): string {
  return sanitizeSpokenReply(lang === "en"
    ? `Your booking with ${doctorName} is confirmed. ${slotPublished ? `The time is ${slotLabel}.` : "The clinic will call to confirm the time."} Your appointment slip is ready.`
    : `${doctorName}-এর সঙ্গে আপনার বুকিং নিশ্চিত হয়েছে। ${slotPublished ? `সময় ${slotLabel}।` : "সময় নিশ্চিত করতে ক্লিনিক থেকে ফোন করা হবে।"} আপনার অ্যাপয়েন্টমেন্ট স্লিপ তৈরি হয়েছে।`);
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
