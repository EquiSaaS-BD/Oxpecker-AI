/**
 * Voice Assistant — session, network and cost limits (Limits Prompt).
 * Every limit for the voice feature lives in this one module and is
 * configurable via environment variables. Limits fail CLOSED for cost
 * (no session starts without a working limiter) and fail OPEN for safety
 * (the emergency flow in conversation.ts bypasses these limits).
 */

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function floatEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? parseFloat(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * One clock for the whole call: the browser counts against these two numbers
 * and the server enforces the same ones, so the header, the popup and the
 * server can never disagree about how long the caller has left.
 *   150 s — show + speak "সময় প্রায় শেষ" exactly once.
 *   180 s — speak the closing line and end the call cleanly.
 */
const MAX_SESSION_SECONDS = intEnv("VOICE_MAX_SESSION_SECONDS", 180);

export const VOICE_LIMITS = {
  maxSessionSeconds: MAX_SESSION_SECONDS,
  warnAtSeconds: Math.min(
    intEnv("VOICE_WARN_SECONDS", 150),
    Math.max(30, MAX_SESSION_SECONDS - 15)
  ),
  /** Max user turns per session. */
  maxTurns: intEnv("VOICE_MAX_TURNS", 12),
  /** Max LLM output tokens per reply. */
  maxReplyTokens: intEnv("VOICE_MAX_REPLY_TOKENS", 250),
  /** Spoken replies are truncated to at most this many words. */
  maxReplyWords: 50,
  /** Daily caps. */
  dailySessionCap: intEnv("VOICE_DAILY_SESSION_CAP", 200),
  perUserDailyCap: intEnv("VOICE_PER_USER_DAILY_CAP", 10),
  perIpDailyCap: intEnv("VOICE_PER_IP_DAILY_CAP", 30),
  /** Call starts per IP per minute. */
  callStartsPerMinute: 3,
  /** When the estimated daily cost crosses this, new sessions are refused. */
  dailyCostAlertUsd: floatEnv("VOICE_DAILY_COST_ALERT_USD", 5),
  /**
   * Network timeouts (ms) — each call gets at most ONE retry.
   * MEASURED: short-audio STT takes ~1.2–1.5 s for a 3–4 s utterance and
   * ~3.3 s for 10 s, plus upload time on a slow link, so 5 s aborted long
   * utterances and forced a second full attempt.
   */
  sttTimeoutMs: 12_000,
  llmTimeoutMs: 7_000,
  ttsTimeoutMs: 8_000,
  /** Audio budget: Opus/WebM target bitrate and per-session data budget. */
  audioBitsPerSecond: 16000,
  sessionDataBudgetBytes: 1_500_000,
  /** Transcripts are only persisted with consent AND this flag on. */
  storeTranscripts: process.env.VOICE_STORE_TRANSCRIPTS === "true",
};

/**
 * Indicative Azure list prices used ONLY for the per-session cost estimate log
 * (estimates, not billing). Verify against current Azure pricing.
 */
export const VOICE_COST_RATES = {
  sttPerHourUsd: 1.0, // Azure Speech STT standard
  ttsPerMillionCharsUsd: 16.0, // Azure Neural TTS
  llmInputPerMillionTokensUsd: 0.25, // GPT-5-mini (existing Azure OpenAI deployment)
  llmOutputPerMillionTokensUsd: 2.0,
};

/**
 * Gemini TTS runs on the Google AI Studio free tier: $0 per character.
 *
 * There is NO dollar rate for it and none is invented here — the real limit
 * is the free-tier QUOTA (HTTP 429), which the Gemini provider handles with
 * its own cooldown. The characters are still counted, per provider, so the
 * per-session limits and the audit log stay honest about how much was spoken.
 */
export const GEMINI_TTS_COST_PER_MILLION_CHARS_USD = 0;

export interface VoiceUsage {
  sttSeconds: number;
  llmInputTokens: number;
  llmOutputTokens: number;
  /** Total characters spoken, across every TTS provider. */
  ttsChars: number;
  /** Characters spoken per provider, so each can be costed on its own rate. */
  ttsCharsByProvider: { azure: number; gemini: number };
  dataBytes: number;
}

export function emptyUsage(): VoiceUsage {
  return {
    sttSeconds: 0,
    llmInputTokens: 0,
    llmOutputTokens: 0,
    ttsChars: 0,
    ttsCharsByProvider: { azure: 0, gemini: 0 },
    dataBytes: 0,
  };
}

/** Record spoken characters against the provider that actually spoke them. */
export function recordTtsChars(usage: VoiceUsage, provider: "gemini" | "azure", chars: number): void {
  if (!Number.isFinite(chars) || chars <= 0) return;
  usage.ttsChars += chars;
  // Tolerate a usage object created before this field existed.
  if (!usage.ttsCharsByProvider) usage.ttsCharsByProvider = { azure: 0, gemini: 0 };
  usage.ttsCharsByProvider[provider] = (usage.ttsCharsByProvider[provider] || 0) + chars;
}

export function estimateCostUsd(u: VoiceUsage): number {
  // Older sessions may not have the per-provider breakdown; those characters
  // were all Azure, so they keep the Azure rate.
  const byProvider = u.ttsCharsByProvider || { azure: 0, gemini: 0 };
  const azureChars = byProvider.azure || (byProvider.gemini ? 0 : u.ttsChars);
  const geminiChars = byProvider.gemini || 0;
  return (
    (u.sttSeconds / 3600) * VOICE_COST_RATES.sttPerHourUsd +
    (azureChars / 1_000_000) * VOICE_COST_RATES.ttsPerMillionCharsUsd +
    (geminiChars / 1_000_000) * GEMINI_TTS_COST_PER_MILLION_CHARS_USD +
    (u.llmInputTokens / 1_000_000) * VOICE_COST_RATES.llmInputPerMillionTokensUsd +
    (u.llmOutputTokens / 1_000_000) * VOICE_COST_RATES.llmOutputPerMillionTokensUsd
  );
}

/** Truncate a spoken reply to the configured word cap, ending on a sentence boundary when possible. */
export function clampSpokenReply(text: string): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= VOICE_LIMITS.maxReplyWords) return text.trim();
  const cut = words.slice(0, VOICE_LIMITS.maxReplyWords).join(" ");
  const lastStop = Math.max(cut.lastIndexOf("।"), cut.lastIndexOf("."), cut.lastIndexOf("?"));
  return (lastStop > 20 ? cut.slice(0, lastStop + 1) : cut).trim();
}

/** fetch with a hard timeout and at most one retry (Limits Prompt §2). */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      lastError = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Network request failed");
}
