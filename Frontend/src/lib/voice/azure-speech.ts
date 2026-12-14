/**
 * Azure Speech (STT + Neural TTS, bn-BD) via the REST APIs — no SDK dependency.
 * Keys come ONLY from environment variables and are never sent to the client.
 * If the env vars are absent, `isAzureSpeechConfigured()` is false and the
 * voice session start fails gracefully with a clear Bengali message.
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

/**
 * Transcribe ONE short utterance (WebM/Opus from MediaRecorder, or WAV).
 * Returns the recognised Bengali text, or "" when nothing was understood.
 * Raw audio is processed in memory and discarded — never stored.
 */
export async function transcribeUtterance(
  audio: Buffer,
  contentType: string
): Promise<{ text: string; durationSeconds: number }> {
  const { key, region } = speechConfig();
  const url =
    `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
    `?language=bn-BD&format=detailed`;
  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": contentType,
        Accept: "application/json",
      },
      body: new Uint8Array(audio),
    },
    VOICE_LIMITS.sttTimeoutMs * 4 // short-audio REST call needs a little more than a chunk timeout
  );
  if (!res.ok) {
    throw new Error(`Azure Speech STT failed: ${res.status}`);
  }
  const data: any = await res.json();
  const best = Array.isArray(data?.NBest) && data.NBest.length > 0 ? data.NBest[0] : null;
  const text: string = best?.Display || data?.DisplayText || "";
  // Offset/Duration are in 100-nanosecond units.
  const durationSeconds = typeof data?.Duration === "number" ? data.Duration / 10_000_000 : 0;
  return { text: text.trim(), durationSeconds };
}

// Fixed lines (greeting / closing / emergency) are synthesised ONCE and cached
// in memory — never re-synthesised per session (Limits Prompt §2).
const ttsCache = new Map<string, Buffer>();

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Synthesise Bengali speech. Returns MP3 bytes. Throws on failure (caller degrades to text). */
export async function synthesizeSpeech(text: string): Promise<Buffer> {
  const cacheKey = text.trim();
  const cached = ttsCache.get(cacheKey);
  if (cached) return cached;

  const { key, region, voice } = speechConfig();
  const ssml =
    `<speak version="1.0" xml:lang="bn-BD">` +
    `<voice name="${voice}">${escapeXml(cacheKey)}</voice></speak>`;
  const res = await fetchWithTimeout(
    `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
    {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-16khz-32kbitrate-mono-mp3",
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
  if (ttsCache.size < 100) ttsCache.set(cacheKey, buf);
  return buf;
}
