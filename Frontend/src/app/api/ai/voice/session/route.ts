import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAzureSpeechConfigured } from "@/lib/voice/azure-speech";
import { VOICE_GREETING, VOICE_SAFETY_LINE } from "@/lib/voice/conversation";
import { checkDailyCaps, createVoiceSession } from "@/lib/voice/session-store";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/session — start a voice call session.
 * Fails gracefully (in Bengali) when the feature is off, Azure Speech is not
 * configured, or a daily cap has been reached. No session is created in
 * those cases (limits fail closed for cost).
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ enabled: false, error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }

  // Max 3 call starts per minute per IP (Limits Prompt §5).
  const limited = checkRateLimit(req, "voice-session-start", 3, 60_000);
  if (limited) return limited;

  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;
  const { user } = auth;

  if (!isAzureSpeechConfigured()) {
    return NextResponse.json(
      {
        enabled: true,
        configured: false,
        error: "দুঃখিত, ভয়েস সেবা এখনো চালু হয়নি। নিচে লিখে কথা বলুন, আমি সাহায্য করছি।",
      },
      { status: 503 }
    );
  }

  const ip = getClientIp(req);
  const capMessage = checkDailyCaps(user.id || ip, ip);
  if (capMessage) {
    return NextResponse.json({ enabled: true, configured: true, error: capMessage }, { status: 429 });
  }

  const body = await req.json().catch(() => ({}));
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const session = createVoiceSession({
    userId: user.id,
    ip,
    organizationId: user.organizationId || "org-default",
    patientName: typeof body?.patientName === "string" ? body.patientName : user.name || "Patient",
    phone: typeof body?.phone === "string" ? body.phone : null,
    consentToStoreTranscript: body?.consentToStoreTranscript === true,
    userLat: num(body?.lat),
    userLng: num(body?.lng),
  });
  session.transcript.push({ role: "assistant", text: VOICE_GREETING });

  return NextResponse.json({
    enabled: true,
    configured: true,
    sessionId: session.id,
    greeting: VOICE_GREETING,
    safetyLine: VOICE_SAFETY_LINE,
  });
}
