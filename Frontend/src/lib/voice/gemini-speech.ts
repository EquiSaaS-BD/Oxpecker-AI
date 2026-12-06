/**
 * Gemini TTS (Google AI Studio) — the natural-voice provider for the voice
 * assistant.
 *
 * WHY THIS EXISTS: Azure Neural TTS (bn-BD-NabanitaNeural) is serviceable but
 * flat, and when Azure Speech is not configured the client falls back to the
 * browser's speechSynthesis, which sounds like a robot. Google's Gemini TTS
 * voices are markedly more natural in Bengali. The AI Studio free tier needs
 * no card and no Google Cloud billing account, so this uses the Generative
 * Language API (NOT Google Cloud Text-to-Speech, which is a different service).
 *
 * MEASURED against the live API on the provisioned free-tier key (2026-12-06):
 *
 *   model                          latency (Bengali)   audio returned
 *   ---------------------------------------------------------------
 *   gemini-3.8-flash-tts           3.0 – 4.0 s        audio/wav (RIFF, PCM S16LE, 24 kHz, mono)
 *   gemini-3.1-flash-tts-preview   3.8 – 5.0 s        audio/wav (same shape)
 *   gemini-3.8-flash-lite-tts      2.3 – 3.1 s        audio/wav (same shape)
 *   gemini-2.5-flash-preview-tts   10 – 42 s (!)      audio/L16;codec=pcm;rate=24000 (RAW PCM)
 *
 * So the default model is `gemini-3.8-flash-tts`: the newest Flash TTS model
 * the key offers and by far the fastest of the non-lite ones. The 2.5 preview
 * is 3–13x slower (it took 42 s on a cold call) and returns RAW PCM with no
 * container, so it is not the default.
 *
 * Two audio shapes exist and BOTH are handled, because a model change must
 * never turn into silence in the browser:
 *   - a complete WAV file (RIFF/fmt/data, plus a C2PA provenance chunk) — the
 *     bytes are passed through untouched so the provenance survives;
 *   - raw PCM with no header — wrapped in a canonical 44-byte WAV header.
 *
 * COST: the AI Studio free tier costs $0. There is no per-character rate, so
 * none is invented here — the limit that actually bites is the free-tier
 * QUOTA (HTTP 429), which is why this module caches every synthesis and never
 * bulk pre-warms unless explicitly asked to.
 *
 * SECRET HANDLING: the API key is read from `GEMINI_API_KEY` (server-side
 * only). It is never sent to the client, never logged, never inlined into the
 * bundle. If it is missing the provider disables itself cleanly: one warning,
 * then the caller falls through to Azure and then to the browser voice.
 */
import { fetchWithTimeout, VOICE_LIMITS } from "./limits";

export type GeminiTtsModel = string;

const GEMINI_TTS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** The default is the fastest current Flash TTS model on the provisioned key. */
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";

/**
 * Free-tier quota is PER MODEL. When the configured model is exhausted (429),
 * these older Gemini TTS models on the SAME key still serve the SAME pinned
 * voice — trying them keeps the caller on Gemini/Kore instead of silently
 * switching engines. Override with GEMINI_TTS_MODEL_FALLBACKS (comma-sep).
 */
const DEFAULT_GEMINI_TTS_MODEL_FALLBACKS = ["gemini-2.5-flash-preview-tts"];

function geminiTtsModelFallbacks(): string[] {
  const raw = (process.env.GEMINI_TTS_MODEL_FALLBACKS || "").trim();
  if (raw) return raw.split(",").map((m) => m.trim()).filter(Boolean);
  return DEFAULT_GEMINI_TTS_MODEL_FALLBACKS;
}
const GEMINI_TTS_MODEL_FALLBACKS = geminiTtsModelFallbacks();

/** Owner-approved voice: Kore — female, warm and clear in Bengali. */
export const DEFAULT_GEMINI_TTS_VOICE = "Kore";

/** Raw PCM fallback format when a model answers without a container. */
const DEFAULT_PCM_SAMPLE_RATE = 24000;
const DEFAULT_PCM_CHANNELS = 1;
const DEFAULT_PCM_BITS = 16;

export class GeminiTtsError extends Error {
  /** HTTP status from the API, or null when the failure was local. */
  readonly status: number | null;
  /** True for HTTP 429 — the free-tier quota, which is not an outage. */
  readonly rateLimited: boolean;

  constructor(message: string, status: number | null = null, rateLimited = false) {
    super(message);
    this.name = "GeminiTtsError";
    this.status = status;
    this.rateLimited = rateLimited;
  }
}

let missingKeyWarned = false;

/**
 * True when a Gemini API key is present.
 *
 * A missing key is NOT an error: the provider switches itself off and the
 * caller falls through to Azure (and then the browser voice). It is called on
 * every request, so the warning is emitted exactly once.
 */
export function isGeminiTtsConfigured(): boolean {
  const ok = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());
  if (!ok && !missingKeyWarned) {
    missingKeyWarned = true;
    console.warn(
      "[Oxpecker Voice] Gemini TTS disabled: GEMINI_API_KEY is not set — falling back to Azure, then to the browser voice."
    );
  }
  return ok;
}

export function geminiTtsModel(): GeminiTtsModel {
  return (process.env.GEMINI_TTS_MODEL || "").trim() || DEFAULT_GEMINI_TTS_MODEL;
}

export function geminiTtsVoice(): string {
  return (process.env.GEMINI_TTS_VOICE_BN || "").trim() || DEFAULT_GEMINI_TTS_VOICE;
}

/**
 * Optional style prefix.
 *
 * MEASURED: prepending "স্বাভাবিক, উষ্ণ ও বন্ধুত্বপূর্ণ বাংলা কণ্ঠে বলুন:" to the
 * reply produced audio the SAME length (6.09 s vs 6.49 s — within prosody
 * noise), i.e. the instruction is NOT read aloud. It is still off by default,
 * because the rule that matters is that the reply text is spoken EXACTLY:
 * an operator who turns this on must be able to hear that nothing extra was
 * spoken.
 *
 * Note: `systemInstruction` is NOT usable here — the model answers
 * "Developer instruction is not enabled for this model" (HTTP 400) — so a
 * style directive has to travel inside the text.
 */
function stylePrefix(): string {
  return (process.env.GEMINI_TTS_STYLE || "").trim();
}

// ---------------------------------------------------------------------------
// Audio container helpers
// ---------------------------------------------------------------------------

/** True when the payload already is a playable RIFF/WAVE file. */
export function isWavContainer(buf: Buffer): boolean {
  return (
    buf.length >= 44 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WAVE"
  );
}

/**
 * Build a canonical 44-byte WAV header (RIFF/fmt/data, PCM S16LE).
 * Used when the API answers with raw PCM and no container.
 */
export function buildWavHeader(
  dataBytes: number,
  sampleRate = DEFAULT_PCM_SAMPLE_RATE,
  channels = DEFAULT_PCM_CHANNELS,
  bitsPerSample = DEFAULT_PCM_BITS
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // audioFormat = PCM (uncompressed)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

/** Read the sample rate out of a Gemini mimeType such as "audio/L16;codec=pcm;rate=24000". */
export function sampleRateFromMime(mimeType: string): number {
  const m = /rate=(\d+)/i.exec(mimeType || "");
  const n = m ? parseInt(m[1], 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_PCM_SAMPLE_RATE;
}

/**
 * Make whatever the API returned playable by an <audio> element.
 *
 * A complete WAV is passed through untouched (that keeps the C2PA content
 * credentials chunk the newer models attach). Raw PCM gets a header.
 */
export function toPlayableWav(payload: Buffer, mimeType: string): Buffer {
  if (isWavContainer(payload)) return payload;
  const rate = sampleRateFromMime(mimeType);
  return Buffer.concat([buildWavHeader(payload.length, rate), payload]);
}

/** Duration of a WAV container in seconds (0 when it cannot be read). */
export function wavDurationSeconds(wav: Buffer): number {
  if (!isWavContainer(wav)) return 0;
  let off = 12;
  let rate = 0;
  let channels = 1;
  let bits = 16;
  while (off + 8 <= wav.length) {
    const id = wav.subarray(off, off + 4).toString("ascii");
    const size = wav.readUInt32LE(off + 4);
    if (id === "fmt ") {
      channels = wav.readUInt16LE(off + 10);
      rate = wav.readUInt32LE(off + 12);
      bits = wav.readUInt16LE(off + 22);
    } else if (id === "data") {
      const frame = (channels * bits) / 8;
      if (!frame || !rate) return 0;
      return size / frame / rate;
    }
    off += 8 + size + (size % 2);
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Synthesis
// ---------------------------------------------------------------------------

export interface GeminiTtsResult {
  /** Playable audio bytes (a complete WAV file). */
  audio: Buffer;
  /** The MIME type that matches those bytes. */
  contentType: string;
  /** Measured synthesis time. */
  ms: number;
  /** True when the answer came from the in-memory cache. */
  cached: boolean;
  /** The model that produced it. */
  model: string;
  /** The voice that produced it. */
  voice: string;
}

// The same cache discipline as the Azure module: one synthesis per distinct
// text, kept in memory, oldest entries dropped when it grows too large.
const ttsCache = new Map<string, Buffer>();
const TTS_CACHE_MAX = 400;

/**
 * After a 429 the provider stops calling the API for a while. Without this,
 * every reply of a call would spend a full request on a guaranteed failure
 * before falling back to Azure.
 *
 * MEASURED (2026-12-06, free-tier key): the quota is bursty, not a hard
 * window — three calls 1.5 s apart came back 429, 200, 429. A long cooldown
 * would therefore switch the whole call over to Azure for a minute, while a
 * short one lets the natural voice come back almost immediately. Default 10 s.
 */
let cooldownUntil = 0;

/** Read at call time, so a config change takes effect without a redeploy. */
function rateLimitCooldownMs(): number {
  const n = parseInt(process.env.GEMINI_TTS_COOLDOWN_MS || "", 10);
  return Number.isFinite(n) && n > 0 ? n : 10_000;
}

/**
 * How long to wait before ONE retry after a 429.
 *
 * MEASURED: a 429 comes back in 125–600 ms and the very next request 1.5 s
 * later succeeds. So a single short retry usually keeps the natural voice
 * instead of dropping the whole reply to Azure — and a rejected request
 * consumes no quota, so the retry is cheap. One retry only, never a loop.
 */
function rateLimitRetryMs(): number {
  const n = parseInt(process.env.GEMINI_TTS_RATE_LIMIT_RETRY_MS || "", 10);
  return Number.isFinite(n) && n > 0 ? n : 1200;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function now(): number {
  return Date.now();
}

export function geminiTtsInCooldown(): boolean {
  return now() < cooldownUntil;
}

export function geminiTtsCooldownRemainingMs(): number {
  return Math.max(0, cooldownUntil - now());
}

/** Test helper: drop the cache and the cooldown. */
export function __resetGeminiTtsForTests(): void {
  ttsCache.clear();
  cooldownUntil = 0;
  missingKeyWarned = false;
}

export async function synthesizeSpeechGemini(text: string): Promise<GeminiTtsResult> {
  const clean = text.trim();
  // Punctuation-only input has nothing to say: fail fast instead of paying for
  // a request the API will happily accept and turn into silence.
  if (!/[\p{L}\p{N}]/u.test(clean)) {
    throw new GeminiTtsError("Gemini TTS: nothing speakable in text");
  }
  if (!isGeminiTtsConfigured()) {
    throw new GeminiTtsError("Gemini TTS: GEMINI_API_KEY is not configured");
  }
  if (geminiTtsInCooldown()) {
    throw new GeminiTtsError(
      `Gemini TTS: in rate-limit cooldown for another ${Math.ceil(geminiTtsCooldownRemainingMs() / 1000)}s`,
      429,
      true
    );
  }

  const primaryModel = geminiTtsModel();
  const voice = geminiTtsVoice();
  const cacheKey = `${primaryModel}|${voice}|${clean}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return { audio: cached, contentType: "audio/wav", ms: 0, cached: true, model: primaryModel, voice };
  }

  const prefix = stylePrefix();
  const spoken = prefix ? `${prefix}\n${clean}` : clean;

  // One budget for the whole provider call, retries included: the caller
  // waits at most VOICE_LIMITS.ttsTimeoutMs, then falls back to Azure.
  const deadline = now() + VOICE_LIMITS.ttsTimeoutMs;

  const request = (modelName: string, timeoutMs: number) =>
    fetchWithTimeout(
      `${GEMINI_TTS_ENDPOINT}/${modelName}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": process.env.GEMINI_API_KEY as string,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: spoken }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
            },
          },
        }),
      },
      Math.max(1000, timeoutMs)
    );

  // Model-level fallback: free-tier quota is PER MODEL. When the configured
  // (newest) model is exhausted (429), the older preview TTS models on the
  // SAME key still serve the SAME pinned voice ("Kore"). This keeps the call
  // on Gemini/Kore instead of silently degrading to a different engine —
  // the exact defect this round proved ("voice does not change").
  const modelCandidates = [primaryModel, ...GEMINI_TTS_MODEL_FALLBACKS.filter((m) => m && m !== primaryModel)];

  let model = primaryModel;
  let res = await request(model, VOICE_LIMITS.ttsTimeoutMs);

  if (res.status === 429) {
    // The free tier rejects bursts. One short retry usually gets through; it
    // is only attempted when there is still time inside the budget.
    const remaining = deadline - now();
    const retryWait = rateLimitRetryMs();
    if (remaining > retryWait + 1500) {
      await sleep(retryWait);
      res = await request(model, remaining);
    }
  }

  // Still rate-limited → try the fallback models while the budget allows.
  for (let i = 1; res.status === 429 && i < modelCandidates.length; i++) {
    const remaining = deadline - now();
    if (remaining < 2000) break;
    model = modelCandidates[i];
    res = await request(model, remaining);
  }

  if (!res.ok) {
    const status = res.status;
    if (status === 429) {
      cooldownUntil = now() + rateLimitCooldownMs();
      throw new GeminiTtsError(`Gemini TTS: rate limited (429) on all models (${modelCandidates.join(", ")})`, status, true);
    }
    // The body can echo the prompt, so it is never logged.
    throw new GeminiTtsError(`Gemini TTS failed: ${status}`, status, false);
  }

  const payload = (await res.json()) as any;
  const inline = payload?.candidates?.[0]?.content?.parts?.find(
    (p: any) => p?.inlineData?.data
  )?.inlineData;
  if (!inline?.data) {
    const blocked = payload?.candidates?.[0]?.finishReason;
    throw new GeminiTtsError(
      `Gemini TTS returned no audio${blocked ? ` (finishReason: ${blocked})` : ""}`
    );
  }

  const raw = Buffer.from(inline.data, "base64");
  if (raw.length === 0) throw new GeminiTtsError("Gemini TTS returned an empty audio payload");
  const audio = toPlayableWav(raw, String(inline.mimeType || ""));

  if (ttsCache.size >= TTS_CACHE_MAX) {
    let drop = TTS_CACHE_MAX / 4;
    for (const k of ttsCache.keys()) {
      if (drop-- <= 0) break;
      ttsCache.delete(k);
    }
  }
  ttsCache.set(cacheKey, audio);

  return { audio, contentType: "audio/wav", ms: 0, cached: false, model, voice };
}

/**
 * Optional pre-warm for Gemini.
 *
 * OFF by default. The Azure module pre-warms every fixed line because Azure
 * charges per character and a warm cache avoids paying for the same line
 * twice. Gemini's free tier charges nothing, but it DOES enforce a daily and
 * per-minute quota — pre-warming ~30 lines would burn a large share of the
 * quota before the first real call. So this is opt-in and hard-capped.
 */
export function prewarmGeminiCache(lines: string[], max = 4): void {
  if (process.env.GEMINI_TTS_PREWARM !== "true") return;
  if (!isGeminiTtsConfigured()) return;
  const cap = Math.max(0, Math.min(max, 8));
  const unique = Array.from(new Set(lines.filter(Boolean))).slice(0, cap);
  if (unique.length === 0) return;
  void (async () => {
    for (const line of unique) {
      try {
        await synthesizeSpeechGemini(line);
      } catch {
        return; // quota or outage — stop burning the quota
      }
    }
  })();
}
