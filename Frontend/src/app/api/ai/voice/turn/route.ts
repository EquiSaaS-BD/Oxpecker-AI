import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { handleVoiceTurn } from "@/lib/voice/conversation";
import { logVoiceSessionUsage } from "@/lib/voice/usage-log";
import { getVoiceSession } from "@/lib/voice/session-store";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/turn — one conversation turn.
 * Body: { sessionId, text, lang?, lat?, lng? } where text is the transcript of
 * the caller's utterance (from /api/ai/voice/transcribe, or the browser Web
 * Speech fallback). conversation.ts decides the reply.
 *
 * The reply's audio is returned in the SAME response (base64 MP3) — one round
 * trip for "brain + voice" instead of two. `timings` carries the measured
 * latency of each stage; nothing here claims a speed it did not measure.
 *
 * Per-session usage is logged to AuditLog when the session ends, WITHOUT
 * blocking the response (the caller used to wait on a DB write before hearing
 * the last sentence).
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  if (!session || session.userId !== auth.user.id || session.ended) {
    return NextResponse.json(
      { error: "কলটি শেষ হয়ে গেছে। আবার কল করুন, অথবা নিচে লিখে কথা বলুন।", sessionEnded: true },
      { status: 410 }
    );
  }

  // Location arrives when the browser finishes locating (it is not awaited at
  // session start, so the greeting is not delayed by the permission prompt).
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = num(body?.lat);
  const lng = num(body?.lng);
  if (lat != null && lng != null) {
    session.userLat = lat;
    session.userLng = lng;
  }

  const text = typeof body?.text === "string" ? body.text.slice(0, 1000) : "";
  const lang = body?.lang === "en" ? "en" : body?.lang === "bn" ? "bn" : undefined;
  // The browser speaks the 150-second warning at the moment it becomes true.
  // When it has, the server must not prepend the same warning to this reply.
  if (body?.clientWarned150 === true) session.warned150 = true;

  const t0 = Date.now();
  const result = await handleVoiceTurn(session, auth.user, text, { lang });
  const brainMs = Date.now() - t0;

  // Hand back a stream URL instead of a finished audio blob: the caller hears
  // the first sentence while the rest is still being synthesised. This removes
  // TTS from the response entirely, so the turn returns as soon as the reply
  // text exists.
  if (result.reply) {
    session.speechSeq += 1;
    session.speechText = result.reply;
    session.speechTruncated = false; // a new reply starts a new (complete) stream
  }
  const speech = result.reply
    ? {
        seq: session.speechSeq,
        url: `/api/ai/voice/stream?sid=${encodeURIComponent(session.id)}&seq=${session.speechSeq}`,
      }
    : null;
  const ttsMs = 0; // synthesis now happens in /api/ai/voice/stream
  console.info(
    `[Oxpecker Voice] turn session=${session.id} stage=${result.stage} source=${result.source} brainMs=${brainMs} llmMs=${result.brainMs} turns=${session.turns}`
  );

  if (result.sessionEnded) {
    // Fire-and-forget: the caller must not wait on the audit write.
    void logVoiceSessionUsage(session);
  }

  return NextResponse.json(
    { ...result, audio: null, speech, timings: { brainMs, llmMs: result.brainMs, ttsMs, totalMs: Date.now() - t0 } },
    {
      headers: {
        "X-Brain-Ms": String(brainMs),
        "Server-Timing": `brain;dur=${brainMs}`,
        "Cache-Control": "no-store",
      },
    }
  );
}
