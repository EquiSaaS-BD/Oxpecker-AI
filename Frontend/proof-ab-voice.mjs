/**
 * Defect-1 A/B proof (v4 debugging round):
 *   (a) Gemini TTS directly with the pinned voice "Kore"
 *   (b) the app's own /api/ai/voice/speak route (provider chain)
 * Writes both audio files to ./proof/ and prints which provider the app used.
 * Run:  node proof-ab-voice.mjs   (from Frontend/, dev server on :3000)
 */
import fs from "fs";
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { signSessionToken, SESSION_COOKIE_NAME } = await import("./src/lib/server-auth.ts");
const { synthesizeSpeechGemini, geminiTtsVoice, geminiTtsModel } = await import("./src/lib/voice/gemini-speech.ts");

const LINE = "আসসালামু আলাইকুম, আমি Oxpecker থেকে বলছি।";

// (a) direct provider call, voice as the running code resolves it
const voice = geminiTtsVoice();
const model = geminiTtsModel();
console.log(`resolved voice=${voice} model=${model} keySet=${Boolean(process.env.GEMINI_API_KEY)}`);
const t0 = Date.now();
try {
  const direct = await synthesizeSpeechGemini(LINE);
  console.log(`(a) direct Gemini: bytes=${direct.audio.length} type=${direct.contentType} model=${direct.model} ms=${Date.now() - t0}`);
  fs.writeFileSync("./proof/ab-direct-kore.wav", direct.audio);
} catch (e) {
  console.log(`(a) direct Gemini FAILED: status=${e.status} rateLimited=${e.rateLimited} msg=${String(e.message).slice(0, 120)}`);
}

// The free tier is rate-limited per minute; the direct call above consumes
// that minute's budget. Wait it out so (b) measures the app, not the quota.
console.log("waiting 65s for the free-tier per-minute quota to reset…");
await new Promise((r) => setTimeout(r, 65_000));

// (b) through the app route (needs an authenticated cookie)
const token = await signSessionToken({ id: "e2e-voice-test-user", email: "e2e-voice@test.local", name: "E2E", role: "patient" });
const session = await fetch("http://localhost:3000/api/ai/voice/session", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE_NAME}=${token}` },
  body: JSON.stringify({ patientName: "AB Test", consentToStoreTranscript: false }),
});
const sid = (await session.json()).sessionId;
console.log(`(b) session=${sid ? "ok" : "FAILED"}`);
const t1 = Date.now();
const res = await fetch("http://localhost:3000/api/ai/voice/speak", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE_NAME}=${token}` },
  body: JSON.stringify({ sessionId: sid, text: LINE }),
});
const buf = Buffer.from(await res.arrayBuffer());
console.log(`(b) app /speak: status=${res.status} type=${res.headers.get("content-type")} provider=${res.headers.get("X-Tts-Provider")} bytes=${buf.length} ms=${Date.now() - t1}`);
fs.writeFileSync("./proof/ab-app-speak.wav", buf);
console.log(res.status === 200 && res.headers.get("X-Tts-Provider") === "gemini" ? "RESULT: app speaks through Gemini (Kore) — no fallback fired" : "RESULT: MISMATCH — check provider chain");
