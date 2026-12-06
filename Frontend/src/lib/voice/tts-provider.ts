/**
 * TTS provider chain — resolves WHICH engine speaks and what happens when it
 * fails.
 *
 * The order is chosen by `TTS_PROVIDER`:
 *   "gemini" (default) → Gemini first, then Azure if it is configured
 *   "azure"            → Azure only (the previous behaviour, unchanged)
 *
 * A provider that is not configured is simply not in the list, so an absent
 * key can never crash the voice flow: the chain shortens and the caller falls
 * through to the browser voice.
 *
 * Every failure is handled the same way — log the reason (never the key, never
 * the reply text) and try the next provider. The patient never sees a raw
 * provider error; they either hear a voice or the existing graceful Bengali
 * "browser-tts" fallback.
 */
import { isAzureSpeechConfigured, synthesizeSpeech } from "./azure-speech";
import { GeminiTtsError, isGeminiTtsConfigured, synthesizeSpeechGemini } from "./gemini-speech";

export type TtsProvider = "gemini" | "azure";

export interface TtsResult {
  /** Playable audio bytes. */
  audio: Buffer;
  /** The MIME type that matches the bytes. */
  contentType: string;
  /** Which engine produced it. */
  provider: TtsProvider;
  /** Measured synthesis time (0 when the answer came from the cache). */
  ms: number;
}

/** The configured preference. Unknown values fall back to "gemini". */
export function preferredTtsProvider(): TtsProvider {
  return (process.env.TTS_PROVIDER || "gemini").trim().toLowerCase() === "azure" ? "azure" : "gemini";
}

/**
 * The providers to try, in order. Only configured providers appear.
 */
export function ttsProviderOrder(): TtsProvider[] {
  const order: TtsProvider[] = [];
  const preferred = preferredTtsProvider();
  const primary: TtsProvider = preferred;
  const secondary: TtsProvider = preferred === "gemini" ? "azure" : "gemini";

  if (primary === "gemini" && isGeminiTtsConfigured()) order.push("gemini");
  if (primary === "azure" && isAzureSpeechConfigured()) order.push("azure");

  if (secondary === "azure" && isAzureSpeechConfigured()) order.push("azure");
  if (secondary === "gemini" && isGeminiTtsConfigured()) order.push("gemini");

  return order;
}

/** True when at least one TTS engine can run. */
export function isAnyTtsConfigured(): boolean {
  return ttsProviderOrder().length > 0;
}

/**
 * Synthesise with the first provider that works.
 *
 * Throws only when EVERY provider failed — the caller then returns the
 * existing `fallback: "browser-tts"` response.
 */
export async function synthesizeWithFallback(text: string): Promise<TtsResult> {
  const order = ttsProviderOrder();
  if (order.length === 0) throw new Error("No TTS provider is configured");

  let lastError: unknown = null;
  for (const provider of order) {
    try {
      if (provider === "gemini") {
        const r = await synthesizeSpeechGemini(text);
        return { audio: r.audio, contentType: r.contentType, provider, ms: r.ms };
      }
      const audio = await synthesizeSpeech(text);
      return { audio, contentType: "audio/mpeg", provider, ms: 0 };
    } catch (err) {
      lastError = err;
      const reason =
        err instanceof GeminiTtsError
          ? `${err.message}${err.rateLimited ? " (free-tier quota)" : ""}`
          : err instanceof Error
            ? err.message
            : String(err);
      // The reason never contains the API key or the spoken text.
      console.warn(`[Oxpecker Voice] TTS provider "${provider}" failed, trying the next one: ${reason}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Every TTS provider failed");
}
