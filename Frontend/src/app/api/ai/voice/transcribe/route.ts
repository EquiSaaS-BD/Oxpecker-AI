import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAzureSpeechConfigured, transcribeUtterance } from "@/lib/voice/azure-speech";
import { getVoiceSession } from "@/lib/voice/session-store";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/transcribe — one utterance (multipart form field
 * "file", WebM/Opus from MediaRecorder) → Azure Speech STT (bn-BD).
 * Raw audio is processed in memory and discarded; nothing is stored.
 * If Azure Speech is not configured, returns 503 so the client falls back
 * to the browser Web Speech API already used by the text chat.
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

  const audio = Buffer.from(await file.arrayBuffer());
  const contentType = file.type?.includes("wav")
    ? "audio/wav"
    : "audio/webm; codecs=opus";
  try {
    const { text, durationSeconds } = await transcribeUtterance(audio, contentType);
    session.usage.sttSeconds += durationSeconds;
    session.usage.dataBytes += audio.length;
    return NextResponse.json({ text });
  } catch {
    return NextResponse.json(
      { error: "শুনতে সমস্যা হয়েছে। আরেকবার বলুন, অথবা লিখে কথা বলুন।", fallback: "web-speech" },
      { status: 502 }
    );
  }
}
