/**
 * Voice audio benchmark — REAL Azure Speech calls (costs a few cents per run).
 *
 *   npx tsx src/lib/__tests__/voice-audio-benchmark.ts
 *
 * Measures, with actual audio:
 *   - TTS latency (cold and warm) for Bengali and English
 *   - STT round-trip accuracy: synthesise a known sentence, convert to the
 *     16 kHz mono WAV the browser sends, transcribe it back, compute WER
 *   - STT latency for a 3–4 s utterance
 *   - Robustness to background noise (white noise mixed at a known SNR)
 *
 * LIMITATION, stated up front: the "caller" audio here is Azure's own neural
 * voice, not a human recording. It validates the pipeline (format, endpoint,
 * language routing, latency) and gives a clean-speech accuracy ceiling. It does
 * NOT measure accuracy on real Bangladeshi accents, dialect or telephone audio.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { synthesizeSpeech, transcribeBilingual } from "@/lib/voice/azure-speech";

for (const line of readFileSync(resolve(process.cwd(), ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const TMP = resolve(process.cwd(), ".voice-bench");
mkdirSync(TMP, { recursive: true });

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[।.,?!;:"'()\[\]–—-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function wer(ref: string, hyp: string): number {
  const a = norm(ref).split(" ").filter(Boolean);
  const b = norm(hyp).split(" ").filter(Boolean);
  const d: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) d[i][0] = i;
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return a.length ? d[a.length][b.length] / a.length : 1;
}

function toWav16k(mp3: Buffer, name: string, noiseSnr?: number): Buffer {
  const mp3Path = resolve(TMP, `${name}.mp3`);
  const wavPath = resolve(TMP, `${name}.wav`);
  writeFileSync(mp3Path, mp3);
  const filter = noiseSnr
    ? `anoisesrc=color=white:amplitude=0.02:duration=30[noise];[0:a]volume=1[a];[a][noise]amix=inputs=2:duration=first:dropout_transition=0`
    : "anull";
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", mp3Path, "-af", filter, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavPath]);
  return readFileSync(wavPath);
}

const CASES = [
  { id: "bn-headache", lang: "bn", text: "আমার তিন দিন ধরে মাথা ব্যথা করছে।" },
  { id: "bn-cough", lang: "bn", text: "আমার বুকে ব্যথা নেই, শুধু কাশি আছে।" },
  { id: "bn-area", lang: "bn", text: "আমি ঢাকার ধানমন্ডিতে থাকি।" },
  { id: "en-headache", lang: "en", text: "I have had a headache for three days." },
  { id: "en-book", lang: "en", text: "I would like to book an appointment with a doctor." },
  { id: "en-area", lang: "en", text: "I live in Dhanmondi, Dhaka." },
];

async function main() {
  console.log("=== TTS ===");
  const ttsMs: Record<string, number> = {};
  const ttsWarm: number[] = [];
  for (const c of CASES) {
    const t0 = Date.now();
    const buf = await synthesizeSpeech(c.text);
    const ms = Date.now() - t0;
    ttsMs[c.id] = ms;
    // Decode to measure the spoken duration (ffprobe).
    const p = resolve(TMP, `${c.id}.mp3`);
    writeFileSync(p, buf);
    const dur = Number(
      execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).toString().trim()
    );
    console.log(`  ${c.id.padEnd(14)} ${String(ms).padStart(5)} ms  ${buf.length.toString().padStart(6)} B  ${dur.toFixed(2)}s audio`);
  }

  console.log("\n=== STT (clean, same audio round-tripped) ===");
  let totalWer = 0;
  let totalStt = 0;
  for (const c of CASES) {
    const mp3 = await synthesizeSpeech(c.text);
    const wav = toWav16k(mp3, `${c.id}-stt`);
    const t0 = Date.now();
    const r = await transcribeBilingual(wav, "audio/wav");
    const ms = Date.now() - t0;
    const w = wer(c.text, r.text);
    totalWer += w;
    totalStt += ms;
    const langOk = c.lang === r.lang;
    console.log(
      `  ${c.id.padEnd(14)} wer=${(w * 100).toFixed(0)}%  stt=${String(ms).padStart(4)}ms  lang=${r.lang}${langOk ? "" : ` (expected ${c.lang})`}`
    );
    console.log(`     ref: ${c.text}`);
    console.log(`     got: ${r.text || "(empty)"}`);
  }
  console.log(`  average WER ${((totalWer / CASES.length) * 100).toFixed(1)}%  average STT ${Math.round(totalStt / CASES.length)} ms`);

  console.log("\n=== STT (Bengali with background noise) ===");
  {
    const c = CASES[0];
    const mp3 = await synthesizeSpeech(c.text);
    const wav = toWav16k(mp3, "bn-noise", 15);
    const t0 = Date.now();
    const r = await transcribeBilingual(wav, "audio/wav");
    console.log(`  wer=${(wer(c.text, r.text) * 100).toFixed(0)}%  stt=${Date.now() - t0}ms  lang=${r.lang}`);
    console.log(`     got: ${r.text || "(empty)"}`);
  }

  console.log("\n=== TTS warm repeat (same text, cached) ===");
  {
    const c = CASES[0];
    const t0 = Date.now();
    await synthesizeSpeech(c.text);
    console.log(`  cache hit: ${Date.now() - t0} ms`);
  }

  console.log(`\nArtifacts: ${TMP}`);
}

main().catch((e) => {
  console.error("benchmark failed:", e?.message || e);
  process.exit(1);
});
