import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { prewarmVoiceCache } from "@/lib/voice/azure-speech";
import { prewarmGeminiCache } from "@/lib/voice/gemini-speech";
import { isAnyTtsConfigured, synthesizeWithFallback } from "@/lib/voice/tts-provider";
import {
  checkDailyCaps,
  createVoiceSession,
  getVoiceMemory,
  VOICE_REOPEN_WINDOW_MS,
} from "@/lib/voice/session-store";
import { allGreetingVariants, buildGreeting } from "@/lib/voice/greeting";
import { recordTtsChars, VOICE_LIMITS } from "@/lib/voice/limits";
import { allVoiceLines, VOICE_SAFETY_LINE } from "@/lib/voice/phrases";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/session — start a voice call.
 *
 * There is NO fixed greeting. It is built from context (see greeting.ts):
 * a recent unfinished problem is offered for continuation, a quick re-open
 * gets a minimal "yes, go ahead", a returning caller gets a rotated
 * welcome-back, and only a first-time caller hears the full welcome.
 *
 * The greeting's audio is returned in the SAME response (base64 MP3) so the
 * assistant starts speaking without a second round trip.
 * Fails gracefully (in Bengali) when the feature is off, Azure Speech is not
 * configured, or a daily cap has been reached. No session is created in
 * those cases (limits fail closed for cost).
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ enabled: false, error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }

  // Max 3 call starts per minute per IP (Limits Prompt §5).
  const limited = checkRateLimit(req, "voice-session-start", VOICE_LIMITS.callStartsPerMinute, 60_000);
  if (limited) return limited;

  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;
  const { user } = auth;

  if (!isAnyTtsConfigured()) {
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

  // Read the caller's history BEFORE creating the session (creation updates it).
  const now = Date.now();
  const memory = getVoiceMemory(user.id);
  const clientLastAt = num(body?.lastVoiceOpenedAt);
  const serverSince = memory ? now - memory.lastStartedAt : null;
  const clientSince = clientLastAt != null && clientLastAt <= now ? now - clientLastAt : null;
  // Prefer server memory for "how long ago"; fall back to the client's clock.
  const sincePreviousMs = serverSince ?? clientSince;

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

  const greeting = buildGreeting({
    patientName: session.patientName === "Patient" ? null : session.patientName,
    serverSessionsBefore: memory ? memory.sessions : 0,
    clientSeenBefore: body?.voiceSeenBefore === true,
    sincePreviousMs,
    previousLang: memory?.lastLang || null,
    carryOverSummary: memory?.lastSummary || null,
    previousSpeciality: memory?.lastSpeciality || null,
    previousBooked: Boolean(memory?.lastBooked),
    reopenWindowMs: VOICE_REOPEN_WINDOW_MS,
  });
  session.lang = greeting.lang;
  session.transcript.push({ role: "assistant", text: greeting.text });

  // Continue an unfinished conversation: carry its context into this call.
  if (greeting.carriesOver && memory) {
    session.symptomSummary = memory.lastSummary;
    session.speciality = memory.lastSpeciality;
    session.carriedOver = true;
  }

  // Fixed call-control lines are pre-warmed once so they never pay a cold synthesis.
  // Azure pre-warms every line (it charges per character). Gemini does NOT:
  // its free tier charges nothing but enforces a quota, so a bulk pre-warm
  // would burn a large share of it before the first real call. Gemini's
  // pre-warm is opt-in (GEMINI_TTS_PREWARM=true) and hard-capped.
  prewarmVoiceCache([...allVoiceLines(), ...allGreetingVariants()]);
  prewarmGeminiCache([...allGreetingVariants()]);

  // Synthesize the greeting now and ship it with the session (saves a round trip).
  const t0 = Date.now();
  let audio: string | null = null;
  let audioType: string | null = null;
  let ttsProvider: string | null = null;
  try {
    const spoken = await synthesizeWithFallback(greeting.text);
    audio = spoken.audio.toString("base64");
    audioType = spoken.contentType;
    ttsProvider = spoken.provider;
    recordTtsChars(session.usage, spoken.provider, greeting.text.length);
    session.usage.dataBytes += spoken.audio.length;
  } catch (error) {
    audio = null;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Oxpecker Voice] code=SESSION_GREETING_TTS_FAILED session=${session.id} reason=${message}`);
  }
  const ttsMs = Date.now() - t0;
  console.info(
    `[Oxpecker Voice] session session=${session.id} greeting=${greeting.kind} ttsMs=${ttsMs} audio=${audio ? "ok" : "none"} provider=${ttsProvider || "none"}`
  );

  return NextResponse.json(
    {
      enabled: true,
      configured: true,
      sessionId: session.id,
      // The authoritative clock: the client counts from THIS instant, so the
      // header timer and the server's own limit can never disagree.
      startedAt: session.startedAt,
      greeting: greeting.text,
      greetingKind: greeting.kind,
      safetyLine: VOICE_SAFETY_LINE,
      limits: { maxSessionSeconds: VOICE_LIMITS.maxSessionSeconds, warnAtSeconds: VOICE_LIMITS.warnAtSeconds },
      audio,
      // The MIME type that matches the bytes above. Gemini returns a WAV and
      // Azure an MP3, and the client must label the blob correctly or the
      // browser refuses to play it.
      audioType,
      ttsProvider,
    },
    { headers: { "Server-Timing": `tts;dur=${ttsMs}`, "Cache-Control": "no-store" } }
  );
}
