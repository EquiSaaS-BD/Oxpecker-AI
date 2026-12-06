// Probe: ONE direct Gemini TTS request — did the free-tier quota reset?
import fs from "fs";
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { synthesizeSpeechGemini } = await import("./src/lib/voice/gemini-speech.ts");
const t0 = Date.now();
try {
  const r = await synthesizeSpeechGemini("কোটা পরীক্ষা।");
  console.log(`OK bytes=${r.audio.length} model=${r.model} ms=${Date.now() - t0}`);
} catch (e) {
  console.log(`FAIL status=${e.status} msg=${String(e.message).slice(0, 140)}`);
}
