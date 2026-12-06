import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { acceptedAudioContainer, isAzureSpeechConfigured, transcribeBilingual } from "@/lib/voice/azure-speech";
import { getVoiceSession } from "@/lib/voice/session-store";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/transcribe — one utterance (multipart form field "file").
 *
 * MEASURED: this Azure endpoint returns HTTP 200 "Success" with EMPTY text for
 * WebM/Opus, MP3 and MP4 — which is why the assistant used to "not hear" every
 * caller. So only the containers it really decodes (WAV, OGG/Opus) are accepted;
 * anything else is rejected with 415 and an explicit reason instead of being
 * mistaken for silence.
 *
 * Recognition runs Bengali-first with English in parallel; the reply language is
 * chosen from the result. Raw audio is processed in memory and never stored.
 * If Azure Speech is not configured, returns 503 so the client falls back to
 * the browser Web Speech API already used by the text chat.
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const limited = checkRateLimit(req, "voice-transcribe", 30, 60_000);
  if (limited) return limited;

  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  if (!isAzureSpeechConfigured()) {
    return NextResponse.json(
      { error: "সার্ভার ভয়েস সেবা এখনো চালু হয়নি।", fallback: "web-speech" },
      { status: 503 }
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file") as Blob | null;
  const sessionId = formData?.get("sessionId");
  if (!file) {
    return NextResponse.json({ error: "No audio file provided" }, { status: 400 });
  }
  const session = typeof sessionId === "string" ? getVoiceSession(sessionId) : null;
  if (!session || session.userId !== auth.user.id || session.ended) {
    return NextResponse.json({ error: "কলটি শেষ হয়ে গেছে।", sessionEnded: true }, { status: 410 });
  }

  // Only send what this endpoint can actually decode.
  if (!acceptedAudioContainer(file.type)) {
    console.warn(`[Oxpecker Voice] transcribe rejected unsupported container: ${file.type || "unknown"}`);
    return NextResponse.json(
      {
        error: "এই অডিও ফরম্যাটটি এখন সমর্থিত নয়।",
        code: "unsupported_audio_format",
        contentType: file.type || "",
      },
      { status: 415 }
    );
  }

  const audio = Buffer.from(await file.arrayBuffer());
  const contentType = file.type;
  const t0 = Date.now();
  try {
    const { text, lang, durationSeconds, ms } = await transcribeBilingual(audio, contentType);
    session.usage.sttSeconds += durationSeconds;
    session.usage.dataBytes += audio.length;
    // Latency instrumentation — visible to the client via header + body.
    return NextResponse.json(
      { text, lang, sttMs: ms, bytes: audio.length },
      { headers: { "X-STT-Ms": String(ms), "Server-Timing": `stt;dur=${ms}`, "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "শুনতে সমস্যা হয়েছে। আরেকবার বলুন, অথবা লিখে কথা বলুন।", fallback: "web-speech" },
      { status: 502, headers: { "Server-Timing": `stt;dur=${Date.now() - t0}` } }
    );
  }
}
