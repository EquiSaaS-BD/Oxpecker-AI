/**
 * TTS provider chain — resolves WHICH engine speaks and what happens when it
 * fails.
 *
 * The order is chosen by `TTS_PROVIDER`:
 *   "gemini" (default) → Gemini first, then Azure if it is configured
 *   "azure"            → Azure first, then Gemini when configured
 *
 * A provider that is not configured is simply not in the list, so an absent
 * key can never crash the voice flow: the chain shortens and the caller
 * returns a visible, logged TTS error.
 *
 * Every failure is logged without the key or reply text; configured providers
 * are tried in order. When all fail, the client receives a coded error.
 */
import { azureTtsVoiceFor, isAzureSpeechConfigured, synthesizeSpeech } from "./azure-speech";
import { GeminiTtsError, geminiTtsVoice, isGeminiTtsConfigured, synthesizeSpeechGemini } from "./gemini-speech";

export type TtsProvider = "gemini" | "azure";

export interface TtsResult {
  /** Playable audio bytes. */
  audio: Buffer;
  /** The MIME type that matches the bytes. */
  contentType: string;
  /** Which engine produced it. */
  provider: TtsProvider;
  voice: string;
  model: string | null;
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
 * Last real TTS outcome, surfaced by /api/ai/voice/health so "the voice
 * changed / didn't change" is diagnosable in seconds: which engine ACTUALLY
 * spoke on the last call, and whether a fallback had to fire.
 */
export interface LastTtsCall {
  at: number;
  provider: TtsProvider | null;
  status: number;
  fallbackFrom: TtsProvider | null;
  voice: string | null;
  model: string | null;
  logCode: string;
}

export interface LastTtsFallbackEvent {
  at: number;
  logCode: string;
  from: TtsProvider;
  to: TtsProvider | null;
}

const globalForTts = globalThis as unknown as {
  oxpeckerLastTtsCall?: LastTtsCall;
  oxpeckerLastTtsFallbackEvent?: LastTtsFallbackEvent;
};

export function recordTtsCall(call: LastTtsCall): void {
  globalForTts.oxpeckerLastTtsCall = call;
}

export function lastTtsCall(): LastTtsCall | null {
  return globalForTts.oxpeckerLastTtsCall ?? null;
}

export function lastTtsFallbackEvent(): LastTtsFallbackEvent | null {
  return globalForTts.oxpeckerLastTtsFallbackEvent ?? null;
}

export function recordTtsFailure(logCode: string, status: number): void {
  const now = Date.now();
  const from = preferredTtsProvider();
  recordTtsCall({ at: now, provider: null, status, fallbackFrom: from, voice: null, model: null, logCode });
  globalForTts.oxpeckerLastTtsFallbackEvent = { at: now, logCode, from, to: null };
}

/** One provider request, used by both /speak and the streaming route. */
export async function synthesizeWithProvider(provider: TtsProvider, text: string): Promise<TtsResult> {
  const preferred = preferredTtsProvider();
  const fallbackFrom = provider !== preferred ? preferred : null;
  try {
    if (provider === "gemini") {
      const result = await synthesizeSpeechGemini(text);
      const logCode = fallbackFrom ? `TTS_PROVIDER_FALLBACK_${fallbackFrom.toUpperCase()}_TO_GEMINI` : "TTS_PROVIDER_SUCCESS";
      recordTtsCall({ at: Date.now(), provider, status: 200, fallbackFrom, voice: result.voice, model: result.model, logCode });
      console.info(`[Oxpecker Voice] code=${logCode} provider=gemini voice=${result.voice} model=${result.model} status=200`);
      if (fallbackFrom) globalForTts.oxpeckerLastTtsFallbackEvent = { at: Date.now(), logCode, from: fallbackFrom, to: provider };
      return { audio: result.audio, contentType: result.contentType, provider, voice: result.voice, model: result.model, ms: result.ms };
    }
    const voice = azureTtsVoiceFor(text).voice;
    const audio = await synthesizeSpeech(text);
    const logCode = fallbackFrom ? `TTS_PROVIDER_FALLBACK_${fallbackFrom.toUpperCase()}_TO_AZURE` : "TTS_PROVIDER_SUCCESS";
    recordTtsCall({ at: Date.now(), provider, status: 200, fallbackFrom, voice, model: null, logCode });
    console.info(`[Oxpecker Voice] code=${logCode} provider=azure voice=${voice} status=200`);
    if (fallbackFrom) globalForTts.oxpeckerLastTtsFallbackEvent = { at: Date.now(), logCode, from: fallbackFrom, to: provider };
    return { audio, contentType: "audio/mpeg", provider, voice, model: null, ms: 0 };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(`[Oxpecker Voice] code=TTS_PROVIDER_FAILED provider=${provider} voice=${provider === "gemini" ? geminiTtsVoice() : azureTtsVoiceFor(text).voice} reason=${reason}`);
    throw err;
  }
}

/**
 * Synthesise with the first provider that works.
 *
 * Throws only when every configured server provider failed.
 */
export async function synthesizeWithFallback(text: string): Promise<TtsResult> {
  const order = ttsProviderOrder();
  if (order.length === 0) {
    const logCode = "TTS_NO_PROVIDER_CONFIGURED";
    recordTtsFailure(logCode, 503);
    console.error(`[Oxpecker Voice] code=${logCode}`);
    throw new Error(logCode);
  }

  let lastError: unknown = null;
  for (const provider of order) {
    try {
      return await synthesizeWithProvider(provider, text);
    } catch (err) {
      lastError = err;
      const reason =
        err instanceof GeminiTtsError
          ? `${err.message}${err.rateLimited ? " (free-tier quota)" : ""}`
          : err instanceof Error
            ? err.message
            : String(err);
      // The reason never contains the API key or the spoken text.
      console.warn(`[Oxpecker Voice] code=TTS_PROVIDER_RETRY provider=${provider} reason=${reason}`);
    }
  }
  const preferred = preferredTtsProvider();
  recordTtsFailure("TTS_ALL_PROVIDERS_FAILED", 502);
  console.error(`[Oxpecker Voice] code=TTS_ALL_PROVIDERS_FAILED preferred=${preferred}`);
  throw lastError instanceof Error ? lastError : new Error("Every TTS provider failed");
}
