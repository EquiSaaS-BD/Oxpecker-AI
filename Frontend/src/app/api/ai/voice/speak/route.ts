import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAnyTtsConfigured, recordTtsFailure, synthesizeWithFallback } from "@/lib/voice/tts-provider";
import { recordTtsChars } from "@/lib/voice/limits";
import { sanitizeSpokenReply } from "@/lib/voice/conversation";
import { getVoiceSession } from "@/lib/voice/session-store";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/speak — text → speech audio.
 *
 * Replies normally arrive WITH the turn response, so this route is used for
 * the few lines the client needs on its own (a retry when the embedded audio
 * is missing, browser-side status lines). Fixed lines are cached server-side.
 *
 * The provider order is resolved by `TTS_PROVIDER` (default "gemini"):
 * Gemini first, then Azure if configured. Browser speech synthesis is never
 * used as a fallback.
 *
 * If NO provider is configured the route answers 503 with
 * a coded 503/502 response so the client can explain the failure honestly.
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  if (!isAnyTtsConfigured()) {
    recordTtsFailure("TTS_NO_PROVIDER_CONFIGURED", 503);
    return NextResponse.json(
      { error: "সার্ভার ভয়েস সেবা এখনো চালু হয়নি।", code: "TTS_NO_PROVIDER_CONFIGURED" },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const text = typeof body?.text === "string" ? sanitizeSpokenReply(body.text) : "";
  if (!text) return NextResponse.json({ error: "No text provided" }, { status: 400 });

  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  try {
    const result = await synthesizeWithFallback(text);
    if (session && session.userId === auth.user.id) {
      recordTtsChars(session.usage, result.provider, text.length);
      session.usage.dataBytes += result.audio.length;
    }
    return new NextResponse(new Uint8Array(result.audio), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Cache-Control": "no-store",
        "X-Tts-Provider": result.provider,
        "X-Tts-Voice": result.voice,
        ...(result.model ? { "X-Tts-Model": result.model } : {}),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Oxpecker Voice] code=TTS_SPEAK_FAILED status=502 reason=${message}`);
    recordTtsFailure("TTS_ALL_PROVIDERS_FAILED", 502);
    return NextResponse.json(
      { error: "শোনাতে সমস্যা হয়েছে।", code: "TTS_ALL_PROVIDERS_FAILED" },
      { status: 502 }
    );
  }
}
