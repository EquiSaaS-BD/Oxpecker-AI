import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAzureSpeechConfigured, synthesizeSpeech } from "@/lib/voice/azure-speech";
import { clampSpokenReply } from "@/lib/voice/limits";
import { getVoiceSession } from "@/lib/voice/session-store";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/speak — text → Azure Neural TTS (bn-BD) MP3.
 * Fixed greeting/closing lines are cached server-side (see azure-speech.ts),
 * so they are not re-synthesised per session. If Azure Speech is not
 * configured, returns 503 and the client uses the browser's speechSynthesis
 * fallback (the same one the text chat's SpeakButton uses).
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  if (!isAzureSpeechConfigured()) {
    return NextResponse.json(
      { error: "সার্ভার ভয়েস সেবা এখনো চালু হয়নি।", fallback: "browser-tts" },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === "string" ? clampSpokenReply(body.text) : "";
  if (!text) return NextResponse.json({ error: "No text provided" }, { status: 400 });

  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  try {
    const audio = await synthesizeSpeech(text);
    if (session && session.userId === auth.user.id) {
      session.usage.ttsChars += text.length;
      session.usage.dataBytes += audio.length;
    }
    return new NextResponse(new Uint8Array(audio), {
      status: 200,
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "শোনাতে সমস্যা হয়েছে।", fallback: "browser-tts" },
      { status: 502 }
    );
  }
}
