/**
 * Azure Speech (STT + Neural TTS, bn-BD) via the REST APIs — no SDK dependency.
 * Keys come ONLY from environment variables and are never sent to the client.
 * If the env vars are absent, `isAzureSpeechConfigured()` is false and the
 * voice session start fails gracefully with a clear Bengali message.
 *
 * MEASURED against the provisioned resource (short-audio REST endpoint):
 *   audio/wav (16 kHz PCM) ................ decoded correctly
 *   audio/ogg; codecs=opus ................ decoded correctly
 *   audio/webm; codecs=opus .............. HTTP 200 "Success" but EMPTY text
 *   audio/mpeg, audio/mp4 ................ HTTP 200 "Success" but EMPTY text
 * So the only containers sent here are WAV and OGG/Opus. Anything else is
 * rejected up-front (415) instead of being reported as "I did not hear you".
 */
import { fetchWithTimeout, VOICE_LIMITS } from "./limits";

export function isAzureSpeechConfigured(): boolean {
  return Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
}

function speechConfig() {
  return {
    key: process.env.AZURE_SPEECH_KEY as string,
    region: process.env.AZURE_SPEECH_REGION as string,
    voice: process.env.AZURE_TTS_VOICE_BN || "bn-BD-NabanitaNeural",
  };
}

/** Audio containers the short-audio endpoint decodes correctly (see header). */
export function acceptedAudioContainer(contentType: string): "wav" | "ogg" | null {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("wav")) return "wav";
  if (ct.includes("ogg") && ct.includes("opus")) return "ogg";
  return null;
}

export type SttLang = "bn-BD" | "en-US";

/**
 * Transcribe ONE short utterance (WAV 16 kHz PCM, or OGG/Opus).
 * Returns the recognised text, or "" when nothing was understood.
 * Raw audio is processed in memory and discarded — never stored.
 */
export async function transcribeUtterance(
  audio: Buffer,
  contentType: string,
  lang: SttLang = "bn-BD"
): Promise<{ text: string; durationSeconds: number; ms: number; confidence: number }> {
  const { key, region } = speechConfig();
  const t0 = Date.now();
  const container = acceptedAudioContainer(contentType);
  const url =
    `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
    `?language=${lang}&format=detailed`;
  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type":
          container === "ogg" ? "audio/ogg; codecs=opus" : "audio/wav; codecs=audio/pcm; samplerate=16000",
        Accept: "application/json",
      },
      body: new Uint8Array(audio),
    },
    VOICE_LIMITS.sttTimeoutMs
  );
  if (!res.ok) {
    throw new Error(`Azure Speech STT failed: ${res.status}`);
  }
  const data: any = await res.json();
  const best = Array.isArray(data?.NBest) && data.NBest.length > 0 ? data.NBest[0] : null;
  const text: string = best?.Display || data?.DisplayText || "";
  // Offset/Duration are in 100-nanosecond units.
  const durationSeconds = typeof data?.Duration === "number" ? data.Duration / 10_000_000 : 0;
  const confidence = typeof best?.Confidence === "number" ? best.Confidence : 0;
  return { text: text.trim(), durationSeconds, ms: Date.now() - t0, confidence };
}

export interface SttCandidate {
  text: string;
  confidence: number;
}

export function hasBengaliScript(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text);
}

/**
 * Choose between the two recognisers run in parallel.
 *
 * MEASURED on the provisioned resource (2026-12-05, neural TTS audio):
 *
 *   Bengali speech   bn conf 0.77–0.80, Bengali script   | en conf 0.07–0.09
 *   English speech   bn conf 0.45–0.65, BENGALI-SCRIPT   | en conf 0.67–0.94
 *                    phonetic gibberish ("ই হ্যাভ হ্যাড এ হেডেক…")
 *
 * So script alone is the wrong signal: English speech ALWAYS comes back from
 * bn-BD as Bengali script, and the old "any Bengali script wins" rule threw the
 * correct English transcript away. Confidence separates the two cleanly, with a
 * small margin so a near-tie still falls back to the script check.
 */
export const LANG_DECISION_MARGIN = 0.05;

export function pickTranscript(bn: SttCandidate, en: SttCandidate): { text: string; lang: "bn" | "en" } {
  if (en.text && en.confidence >= bn.confidence + LANG_DECISION_MARGIN) {
    return { text: en.text, lang: "en" };
  }
  if (hasBengaliScript(bn.text)) return { text: bn.text, lang: "bn" };
  if (en.text) return { text: en.text, lang: "en" };
  return { text: bn.text, lang: "bn" };
}

/**
 * Bengali-first recognition with English fallback, both in parallel so an
 * English speaker pays no extra round trip. Cost is ~2x STT seconds per
 * utterance (fraction of a cent) for correct English handling.
 */
export async function transcribeBilingual(
  audio: Buffer,
  contentType: string
): Promise<{ text: string; lang: "bn" | "en"; durationSeconds: number; ms: number }> {
  const t0 = Date.now();
  const [bn, en] = await Promise.allSettled([
    transcribeUtterance(audio, contentType, "bn-BD"),
    transcribeUtterance(audio, contentType, "en-US"),
  ]);
  if (bn.status === "rejected" && en.status === "rejected") {
    throw bn.reason instanceof Error ? bn.reason : new Error("STT failed");
  }
  const failed = { text: "", durationSeconds: 0, confidence: 0 };
  const bnOk = bn.status === "fulfilled" ? bn.value : failed;
  const enOk = en.status === "fulfilled" ? en.value : failed;
  const chosen = pickTranscript(bnOk, enOk);
  // Billing is per recognition, so count both successful recognitions.
  const durationSeconds = bnOk.durationSeconds + enOk.durationSeconds;
  return { ...chosen, durationSeconds, ms: Date.now() - t0 };
}

// ---------------------------------------------------------------------------
// Text-to-speech
// ---------------------------------------------------------------------------

// Fixed lines are synthesised ONCE and cached in memory; common call-control
// lines are pre-warmed so they play without a cold synthesis.
const ttsCache = new Map<string, Buffer>();
const TTS_CACHE_MAX = 400;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** "Dr." / "No." etc. must not be treated as the end of a sentence. */
const ABBREVIATION = /\b(?:Dr|Mr|Mrs|Ms|Prof|No|vs|etc|approx|St)\.$/i;

/**
 * Split into sentences. Bengali danda/question/exclamation are unambiguous; a
 * Latin full stop only ends a sentence when a capital follows and the word
 * before it is not an abbreviation, so "Dr. Rahman" stays one sentence.
 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.split(/(?<=[।?!])\s+/u)) {
    let buf = "";
    for (const part of chunk.split(/(?<=\.)\s+(?=[A-Z\u0980-\u09FF])/u)) {
      if (buf && ABBREVIATION.test(buf)) {
        buf += ` ${part}`;
        continue;
      }
      if (buf) out.push(buf);
      buf = part;
    }
    if (buf) out.push(buf);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Natural phrasing: a person pauses at a full stop and draws breath after a
 * comma in a long clause. Azure's default prosody runs the whole reply
 * together, which is a large part of why it sounded recited.
 * MEASURED: <break> elements do not change synthesis latency.
 */
export function withNaturalPauses(text: string): string {
  const sentences = splitSentences(text.replace(/[\u200B-\u200D\uFEFF]/g, ""));
  return sentences
    .map((sentence) => {
      const escaped = escapeXml(sentence);
      // Short lines need no internal pause; a long clause reads better with one.
      if (sentence.split(/\s+/).length < 12) return escaped;
      return escaped.replace(/,\s*/g, ',<break time="90ms"/>');
    })
    .join('<break time="180ms"/>');
}

/** Mostly-Latin text is an English (or mixed English-dominant) utterance. */
export function isEnglishText(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const bengali = (text.match(/[\u0980-\u09FF]/g) || []).length;
  return latin > bengali * 2 && latin > 8;
}

export function azureTtsVoiceFor(text: string): { voice: string; lang: string } {
  return isEnglishText(text)
    ? { voice: process.env.AZURE_TTS_VOICE_EN || "en-US-JennyNeural", lang: "en-US" }
    : { voice: speechConfig().voice, lang: "bn-BD" };
}

/**
 * Voices that honour `<mstts:express-as>` (measured by byte-comparing styled
 * and unstyled output). The Bengali neural voices are NOT on the list: Azure
 * accepts the element and ignores it, so wrapping Bengali text in it would be
 * a comment pretending to be a feature.
 */
export function supportsExpressAs(voice: string): boolean {
  const v = voice.toLowerCase();
  // bn-BD-*: measured as unsupported (see synthesizeSpeech).
  if (v.startsWith("bn-")) return false;
  return /-jenny|-aria|-guy|-davis|-jane|-jason|-nancy|-tony|-sara|-libby|-sonia|-ryan|neural$/.test(v);
}

/**
 * MEASURED: synthesis latency is ~350–500 ms warm / ~900 ms cold and does NOT
 * depend on text length or output format, so the higher-fidelity format below
 * costs nothing extra.
 *   AZURE_TTS_VOICE_BN  default bn-BD-NabanitaNeural (bn-BD-PradeepNeural is male)
 *   AZURE_TTS_VOICE_EN  default en-US-JennyNeural
 *   AZURE_TTS_RATE      default -4%   AZURE_TTS_PITCH  default +2%
 *   AZURE_TTS_FORMAT    default audio-24khz-48kbitrate-mono-mp3
 * Returns MP3 bytes. Throws on failure (caller degrades to text).
 */
export async function synthesizeSpeech(text: string): Promise<Buffer> {
  const clean = text.trim();
  // Punctuation-only input has nothing to say: fail fast instead of paying for
  // a request Azure will reject (this is what a stripped reply used to become).
  if (!/[\p{L}\p{N}]/u.test(clean)) throw new Error("Azure Speech TTS: nothing speakable in text");
  const { voice, lang } = azureTtsVoiceFor(clean);
  const rate = process.env.AZURE_TTS_RATE || "-4%";
  const pitch = process.env.AZURE_TTS_PITCH || "+2%";
  const cacheKey = `${voice}|${rate}|${pitch}|${clean}`;
  const cached = ttsCache.get(cacheKey);
  if (cached) return cached;

  const { key, region } = speechConfig();
  const spoken = `<prosody rate="${rate}" pitch="${pitch}">${withNaturalPauses(clean)}</prosody>`;
  // MEASURED (same text, same voice, byte-compared output):
  //   bn-BD-NabanitaNeural + <mstts:express-as style="chat"> → identical bytes
  //     to the plain version, i.e. the style is accepted and silently IGNORED.
  //   en-US-JennyNeural     + the same wrapper → different bytes, i.e. applied.
  // So the wrapper is added only for voices that honour it: adding it blindly
  // would be decoration that pretends to do something.
  const styled = supportsExpressAs(voice)
    ? `<mstts:express-as style="chat">${spoken}</mstts:express-as>`
    : spoken;
  const ssml =
    `<speak version="1.0" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${lang}">` +
    `<voice name="${voice}">${styled}</voice></speak>`;
  const res = await fetchWithTimeout(
    `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat":
          process.env.AZURE_TTS_FORMAT || "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "OxpeckerVoiceAssistant",
      },
      body: ssml,
    },
    VOICE_LIMITS.ttsTimeoutMs
  );
  if (!res.ok) {
    throw new Error(`Azure Speech TTS failed: ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error("Azure Speech TTS returned no audio");
  if (ttsCache.size >= TTS_CACHE_MAX) {
    // Drop the oldest entries; fixed lines are re-added on next use.
    let drop = TTS_CACHE_MAX / 4;
    for (const k of ttsCache.keys()) {
      if (drop-- <= 0) break;
      ttsCache.delete(k);
    }
  }
  ttsCache.set(cacheKey, buf);
  return buf;
}

let prewarmed = false;
/** Warm the cache for common call-control lines (best effort, never throws). */
export function prewarmVoiceCache(lines: string[]): void {
  if (prewarmed || !isAzureSpeechConfigured()) return;
  prewarmed = true;
  const unique = Array.from(new Set(lines.filter(Boolean)));
  // A couple at a time so the first real request is not queued behind them.
  void (async () => {
    for (let i = 0; i < unique.length; i += 2) {
      await Promise.allSettled(unique.slice(i, i + 2).map((l) => synthesizeSpeech(l)));
    }
  })();
}
