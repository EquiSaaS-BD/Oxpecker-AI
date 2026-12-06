import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAnyTtsConfigured, synthesizeWithFallback } from "@/lib/voice/tts-provider";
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
 * Gemini first, then Azure if it is configured, and finally the browser's own
 * speechSynthesis — which the client only uses as a last resort, and only
 * after its own explicit fallback path.
 *
 * If NO provider is configured the route answers 503 with
 * `fallback: "browser-tts"` — exactly what it did before Gemini existed, so
 * the client keeps degrading the same way. A provider error is never shown to
 * the patient: it becomes the same graceful Bengali fallback.
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  if (!isAnyTtsConfigured()) {
    return NextResponse.json(
      { error: "সার্ভার ভয়েস সেবা এখনো চালু হয়নি।", fallback: "browser-tts" },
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
      },
    });
  } catch {
    return NextResponse.json(
      { error: "শোনাতে সমস্যা হয়েছে।", fallback: "browser-tts" },
      { status: 502 }
    );
  }
}
