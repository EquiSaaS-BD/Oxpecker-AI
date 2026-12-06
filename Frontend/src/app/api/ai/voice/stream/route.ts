import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { isAzureSpeechConfigured } from "@/lib/voice/azure-speech";
import { isGeminiTtsConfigured } from "@/lib/voice/gemini-speech";
import { isAnyTtsConfigured, recordTtsFailure, synthesizeWithProvider, ttsProviderOrder } from "@/lib/voice/tts-provider";
import { recordTtsChars } from "@/lib/voice/limits";
import { getVoiceSession } from "@/lib/voice/session-store";
import { splitForSpeech } from "@/lib/voice/speech-chunks";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/ai/voice/stream?sid=<sessionId>&seq=<n> — the reply as audio.
 *
 * TWO DELIVERY SHAPES, because the two providers produce different bytes:
 *
 * 1) AZURE — the reply is split into sentences, synthesised one at a time and
 *    each MP3 is flushed to the browser as soon as it exists, so playback starts
 *    on sentence one while sentence two is still being generated. A plain
 *    `<audio src>` works because MP3 frames concatenate.
 *
 * 2) GEMINI — the whole reply is synthesised in ONE request and returned as a
 *    COMPLETE WAV file. Two reasons, both measured:
 *      - Gemini returns a full WAV container, and WAV files do NOT concatenate
 *        the way MP3 frames do — streaming several of them into one `<audio>`
 *        would produce garbage.
 *      - Gemini's latency is almost independent of the text length (3.0 s for a
 *        4.6 s sentence, 3.3 s for an 8.1 s reply), so one call for the whole
 *        reply beats one call per sentence, which would add a full synthesis
 *        per sentence and leave gaps between them.
 *
 * The session + sequence check stops a stale or replayed reply from being
 * spoken into a different turn.
 */
export async function GET(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  if (!isAnyTtsConfigured()) {
    recordTtsFailure("TTS_NO_PROVIDER_CONFIGURED", 503);
    return NextResponse.json({ error: "সার্ভার ভয়েস সেবা এখনো চালু হয়নি।", code: "TTS_NO_PROVIDER_CONFIGURED" }, { status: 503 });
  }

  const sid = req.nextUrl.searchParams.get("sid") || "";
  const seq = Number(req.nextUrl.searchParams.get("seq") || "0");
  const session = getVoiceSession(sid);
  if (!session || session.userId !== auth.user.id) {
    return NextResponse.json({ error: "কলটি শেষ হয়ে গেছে।", sessionEnded: true }, { status: 410 });
  }
  if (seq !== session.speechSeq || !session.speechText) {
    // The caller moved on: speaking an older reply now would talk over the new one.
    return NextResponse.json({ error: "stale_speech" }, { status: 409 });
  }

  const order = ttsProviderOrder();
  const geminiFirst = order[0] === "gemini";

  // ---- Gemini: one call, one complete WAV ---------------------------------
  if (geminiFirst) {
    try {
      const result = await synthesizeWithProvider("gemini", session.speechText);
      recordTtsChars(session.usage, "gemini", session.speechText.length);
      session.usage.dataBytes += result.audio.length;
      return new Response(new Uint8Array(result.audio), {
        status: 200,
        headers: {
          "Content-Type": result.contentType,
          "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
          "Content-Encoding": "identity",
          "X-Tts-Provider": "gemini",
          "X-Tts-Voice": result.voice,
          ...(result.model ? { "X-Tts-Model": result.model } : {}),
        },
      });
    } catch (err) {
      console.warn(
        `[Oxpecker Voice] stream: Gemini failed session=${session.id}: ${
          err instanceof Error ? err.message : err
        }`
      );
      // Fall through to Azure when configured.
    }
  }

  if (!isAzureSpeechConfigured()) {
    // Nothing is left to try. The client presents a clear voice error.
    recordTtsFailure("TTS_ALL_PROVIDERS_FAILED", 503);
    return NextResponse.json({ error: "tts_failed", code: "TTS_ALL_PROVIDERS_FAILED" }, { status: 503 });
  }

  const sentences = splitForSpeech(session.speechText);
  if (sentences.length === 0) {
    return NextResponse.json({ error: "No text provided" }, { status: 400 });
  }

  // The first sentence is awaited BEFORE the response is committed, so a TTS
  // outage returns a real error and the client falls back to /speak (and from
  // there to the honest on-screen message) instead of hearing silence.
  let firstChunk: Buffer;
  let firstVoice = "";
  try {
    const first = await synthesizeWithProvider("azure", sentences[0]);
    firstChunk = first.audio;
    firstVoice = first.voice;
  } catch (err) {
    console.warn(
      `[Oxpecker Voice] stream: first sentence failed session=${session.id}: ${
        err instanceof Error ? err.message : err
      }`
    );
    // Azure is down too. Gemini is the last resort, if it is configured and
    // was not already tried above.
    if (isGeminiTtsConfigured() && !geminiFirst) {
      try {
        const result = await synthesizeWithProvider("gemini", session.speechText);
        recordTtsChars(session.usage, "gemini", session.speechText.length);
        session.usage.dataBytes += result.audio.length;
        return new Response(new Uint8Array(result.audio), {
          status: 200,
          headers: {
            "Content-Type": result.contentType,
            "Cache-Control": "no-store, no-transform",
            "X-Accel-Buffering": "no",
            "Content-Encoding": "identity",
            "X-Tts-Provider": "gemini",
          "X-Tts-Voice": result.voice,
          ...(result.model ? { "X-Tts-Model": result.model } : {}),
          },
        });
      } catch (geminiErr) {
        console.warn(
          `[Oxpecker Voice] stream: Gemini fallback failed session=${session.id}: ${
            geminiErr instanceof Error ? geminiErr.message : geminiErr
          }`
        );
      }
    }
    recordTtsFailure("TTS_ALL_PROVIDERS_FAILED", 503);
    return NextResponse.json({ error: "tts_failed", code: "TTS_ALL_PROVIDERS_FAILED" }, { status: 503 });
  }

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        controller.enqueue(new Uint8Array(firstChunk));
        recordTtsChars(session.usage, "azure", sentences[0].length);
        session.usage.dataBytes += firstChunk.length;
        let pending: Promise<Buffer> | null =
          sentences.length > 1 ? synthesizeWithProvider("azure", sentences[1]).then((result) => result.audio) : null;
        for (let i = 1; i < sentences.length; i++) {
          const audio = await pending!;
          pending = i + 1 < sentences.length ? synthesizeWithProvider("azure", sentences[i + 1]).then((result) => result.audio) : null;
          controller.enqueue(new Uint8Array(audio));
          recordTtsChars(session.usage, "azure", sentences[i].length);
          session.usage.dataBytes += audio.length;
        }
      } catch (err) {
        console.warn(
          `[Oxpecker Voice] stream truncated session=${session.id} after ${sentences[0].length} chars: ${
            err instanceof Error ? err.message : err
          }`
        );
        session.speechTruncated = true;
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store, no-transform",
      // Proxies must not buffer the stream, or the whole point is lost.
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
      "X-Tts-Provider": "azure",
          "X-Tts-Voice": firstVoice,
    },
  });
}
