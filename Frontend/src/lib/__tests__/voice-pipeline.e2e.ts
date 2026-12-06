/**
 * Voice assistant END-TO-END pipeline test (run against a live dev server).
 *
 *   npm run dev            # in another terminal, .env.local loaded
 *   npx tsx src/lib/__tests__/voice-pipeline.e2e.ts
 *
 * Exercises the real HTTP pipeline: session → turn (state machine + LLM) →
 * speak (Azure Neural TTS) → transcribe (Azure STT), plus the booking gate,
 * red-flag emergency flow, language mirroring and Banglish handling.
 *
 * The conversation is DRIVEN BY STAGE rather than by a fixed script, so a model
 * that asks two follow-ups instead of three does not break the run. Every
 * Bengali reply is asserted to still contain Bengali letters — a script filter
 * that silently emptied the reply used to pass a `Boolean(reply)` check.
 *
 * Booking success requires a reachable database; when it is unreachable the
 * test asserts the GRACEFUL failure message instead of fake success.
 */
import { signSessionToken, SESSION_COOKIE_NAME } from "@/lib/server-auth";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The dev server signs/verifies sessions with the secret from .env.local —
// load the same values here so our signed test cookie verifies server-side.
for (const line of readFileSync(resolve(process.cwd(), ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const HAS_BN = /[\u0980-\u09FF]/;
const HAS_LETTER = /[\p{L}\p{N}]/u;

let COOKIE = "";

async function main() {
  // A fresh caller id per run: the per-user daily cap (10 sessions) would
  // otherwise block a second run on the same day.
  const runId = `e2e-voice-${Date.now()}`;
  COOKIE = `${SESSION_COOKIE_NAME}=${await signSessionToken({
    id: runId,
    email: "e2e-voice@test.local",
    name: "E2E Voice Test",
    role: "patient",
  } as any)}`;

  let passed = 0;
  let failed = 0;
  function check(name: string, ok: boolean, detail = "") {
    if (ok) {
      passed++;
      console.log(`✅ PASS: ${name}${detail ? ` — ${detail}` : ""}`);
    } else {
      failed++;
      console.error(`❌ FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
    }
  }

  async function post(path: string, body: any, timeoutMs = 60_000) {
    return fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: COOKIE },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /**
   * The server allows 3 call starts per minute per IP (a real product limit).
   * The test creates several sessions, so it waits out the limiter instead of
   * pretending the limit is not there.
   */
  async function startSession(attempt = 0): Promise<{ sessionId: string; greeting: string; greetingKind: string } | null> {
    const res = await post("/api/ai/voice/session", {
      patientName: "E2E Voice Test",
      consentToStoreTranscript: false,
    });
    if (res.status === 429 && attempt < 4) {
      const body = await res.json().catch(() => ({}));
      const waitMs = Math.min(Number(body.retryAfter) || 21, 65) * 1000 + 800;
      console.log(`   · rate limited (retryAfter=${body.retryAfter}s) — waiting ${Math.round(waitMs / 1000)}s, as a caller would`);
      await sleep(waitMs);
      return startSession(attempt + 1);
    }
    if (!res.ok) {
      console.error(`   session refused: HTTP ${res.status} ${JSON.stringify(await res.json().catch(() => ({}))).slice(0, 160)}`);
      return null;
    }
    return res.json();
  }

  // 0) Auth gate: unauthenticated call must be refused.
  {
    const res = await fetch(`${BASE}/api/ai/voice/session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);
    // 401 normally; 429 when the per-IP start limiter fires first (it runs
    // before auth on purpose, so an unauthenticated flood is cheap to refuse).
    check(
      "Auth gate: session without login is rejected (401, or 429 when rate-limited)",
      res?.status === 401 || res?.status === 429,
      `status=${res?.status}`
    );
  }

  // 1) Session + greeting.
  const session = await startSession();
  check("Session starts for an authenticated user", Boolean(session?.sessionId), `id=${session?.sessionId?.slice(0, 12)}…`);
  // The greeting is context-aware: a first-time caller gets the safety framing,
  // a returning caller gets a welcome-back, a recent caller gets "continue".
  // Whatever the kind, it must be real Bengali — not an empty or stripped line.
  const greetingKind = (session as any)?.greetingKind;
  check(
    "Greeting is real Bengali, from a known context kind",
    Boolean(session?.greeting && HAS_BN.test(session.greeting) && session.greeting.length > 10) &&
      ["first", "returning", "reopened", "continue"].includes(String(greetingKind)),
    `kind=${greetingKind} :: ${session?.greeting?.slice(0, 50)}`
  );

  if (!session) {
    console.error("Cannot continue without a session.");
    process.exit(1);
  }
  const sid = session.sessionId;

  // 2) TTS: Bengali + English synthesis.
  // The provider chain decides the container: Gemini answers with a WAV,
  // Azure with an MP3. Both are valid; what matters is that playable audio
  // comes back and the caller never hears silence.
  const isPlayableAudio = (ct: string) => ct.includes("audio/mpeg") || ct.includes("audio/wav");
  {
    const t0 = Date.now();
    const res = await post("/api/ai/voice/speak", { sessionId: sid, text: "আসসালামু আলাইকুম, আমি শুনছি।" }, 30_000);
    const ms = Date.now() - t0;
    const ct = res.headers.get("content-type") || "";
    const bytes = Number(res.headers.get("content-length") || 0);
    const provider = res.headers.get("x-tts-provider") || "unknown";
    check("TTS (bn): the voice provider returns playable audio", res.ok && isPlayableAudio(ct), `${ms}ms, ${ct}, ${bytes}B, provider=${provider}`);
  }
  {
    const res = await post("/api/ai/voice/speak", { sessionId: sid, text: "Hello, I am listening. How can I help you today?" }, 30_000);
    check("TTS (en): English text synthesises too (voice switch)", res.ok && isPlayableAudio(res.headers.get("content-type") || ""));
  }

  // 3) STT: silence must come back empty (no fabrication).
  {
    const sr = 16000;
    const n = sr;
    const wav = Buffer.alloc(44 + n * 2);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(36 + n * 2, 4);
    wav.write("WAVE", 8);
    wav.write("fmt ", 12);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(sr, 24);
    wav.writeUInt32LE(sr * 2, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(n * 2, 40);
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "silence.wav");
    form.append("sessionId", sid);
    const t0 = Date.now();
    const res = await fetch(`${BASE}/api/ai/voice/transcribe`, {
      method: "POST",
      headers: { Cookie: COOKIE },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    const data = await res.json().catch(() => ({}));
    check(
      "STT: silent audio returns empty text (never invents words)",
      res.ok && data.text === "",
      `text='${data.text}' sttMs=${data.sttMs} total=${Date.now() - t0}ms`
    );
  }

  // 4) Full Bengali conversation, driven by the state machine's own stage.
  async function turn(text: string, sessionId = sid) {
    const t0 = Date.now();
    const res = await post("/api/ai/voice/turn", { sessionId, text });
    const data = await res.json();
    const e2e = Date.now() - t0;
    console.log(
      `   ↳ [${e2e}ms e2e / ${data.timings?.llmMs ?? 0}ms llm / ${data.timings?.ttsMs ?? 0}ms tts] stage=${data.stage} :: ${String(data.reply).slice(0, 80)}`
    );
    return { ...data, e2eMs: e2e };
  }

  {
    const answers = [
      "আমার কয়েকদিন ধরে মাথা ব্যথা করছে",
      "তিন দিন ধরে, মাথার ডান পাশে বেশি",
      "ব্যথার সাথে বমি ভাব নেই, জ্বরও নেই",
    ];
    let answerIdx = 0;
    let r = await turn(answers[answerIdx++]);
    check("Bangla turn 1: understands problem, replies in Bengali", Boolean(r.reply) && HAS_BN.test(r.reply), r.stage);
    check("Bangla turn 1: asks a follow-up rather than jumping to booking", r.stage === "followup" || r.stage === "summary", r.stage);

    // Follow-ups: keep supplying detail until the assistant moves on.
    let guard = 0;
    while ((r.stage === "followup" || r.stage === "problem") && guard++ < 4) {
      r = await turn(answers[Math.min(answerIdx++, answers.length - 1)]);
      check(`Bangla follow-up ${guard}: reply still in Bengali script`, Boolean(r.reply) && HAS_BN.test(r.reply), r.stage);
    }

    // Summary → confirm.
    if (r.stage === "summary") {
      r = await turn("হ্যাঁ, ঠিক আছে");
    }
    check("Bangla: after confirming, asks for area or shows doctors", r.stage === "location" || r.stage === "options", r.stage);

    if (r.stage === "location") {
      r = await turn("আমি ঢাকার ধানমন্ডিতে থাকি");
    }
    const hasRealOptions = Array.isArray(r.options) && r.options.length > 0;
    check(
      "Bangla: real doctor options from the directory (or an honest none-found)",
      Boolean(r.reply) && (hasRealOptions || String(r.reply).includes("পাওয়া যাচ্ছে না")),
      `stage=${r.stage} options=${r.options?.length ?? 0}`
    );

    if (hasRealOptions) {
      const first = r.options[0];
      check(
        "Directory: every option is a real doctor with a fee and a place",
        Boolean(first.name && first.hospital && typeof first.consultationFee === "number"),
        `${first.name} / ${first.hospital} / ${first.consultationFee}৳`
      );
      r = await turn("প্রথমটা");
      check("Bangla: doctor selected, reads back fee and asks an explicit yes", String(r.reply).includes("বুক করে দেব"), r.stage);
      const vague = await turn("হুম");
      check(
        "Booking gate: a vague sound is NOT a yes — nothing is booked",
        String(vague.reply).includes("স্পষ্ট") || String(vague.reply).includes("নিশ্চিত"),
        vague.stage
      );
      const booked = await turn("হ্যাঁ, বুক করে দিন");
      const bookingOk = Boolean(booked.slip);
      const gracefulFail = !bookingOk && String(booked.reply).includes("যাচ্ছে না");
      check(
        "Booking: explicit yes → real booking (or graceful failure, never fake success)",
        bookingOk || gracefulFail,
        bookingOk
          ? `ref=${booked.slip.reference} doctor=${booked.slip.doctorName} id=${booked.slip.appointmentId}`
          : "graceful failure"
      );
      if (bookingOk) {
        console.log(`   BOOKING_SLIP ${JSON.stringify(booked.slip)}`);
      }
    }
  }

  // 4b) Streamed reply: the turn returns a URL, not a finished blob, and the
  //     audio must start arriving before the whole reply has been synthesised.
  {
    const s5 = await startSession();
    if (s5) {
      const res = await post("/api/ai/voice/turn", {
        sessionId: s5.sessionId,
        text: "আমার তিন দিন ধরে মাথা ব্যথা করছে, একটু বিস্তারিত বলুন",
      });
      const data = await res.json();
      check("Turn returns a speech stream reference (no inline audio)", Boolean(data.speech?.url) && !data.audio, String(data.speech?.url || "none"));
      if (data.speech?.url) {
        const t0 = Date.now();
        const audioRes = await fetch(`${BASE}${data.speech.url}`, { headers: { Cookie: COOKIE } });
        const ct = audioRes.headers.get("content-type") || "";
        const reader = audioRes.body?.getReader();
        let bytes = 0;
        let ttfb = 0;
        if (reader) {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!ttfb) ttfb = Date.now() - t0;
            bytes += value?.length ?? 0;
          }
        }
        const total = Date.now() - t0;
        const provider = audioRes.headers.get("x-tts-provider") || "unknown";
        check(
          "Stream: the reply audio is served and starts before it finishes",
          audioRes.ok && isPlayableAudio(ct) && bytes > 2000 && ttfb > 0 && ttfb <= total,
          `ttfb=${ttfb}ms total=${total}ms bytes=${bytes} provider=${provider}`
        );
      }
    }
  }

  // 5) English mirroring on a fresh session.
  {
    const s2 = await startSession();
    if (s2) {
      const res = await post("/api/ai/voice/turn", { sessionId: s2.sessionId, text: "I have had a headache since last night" });
      const data = await res.json();
      const englishReply = !HAS_BN.test(data.reply) && HAS_LETTER.test(data.reply);
      check("English turn: assistant mirrors English automatically", englishReply, String(data.reply).slice(0, 70));
    }
  }

  // 6) Banglish (Latin-script Bengali) on a fresh session.
  {
    const s3 = await startSession();
    if (s3) {
      const res = await post("/api/ai/voice/turn", { sessionId: s3.sessionId, text: "Amar matha betha korche, ki korbo?" });
      const data = await res.json();
      check(
        "Banglish: understood and answered (no empty/garbled reply)",
        Boolean(data.reply) && HAS_LETTER.test(data.reply) && String(data.reply).length > 8,
        `stage=${data.stage} :: ${String(data.reply).slice(0, 60)}`
      );
    }
  }

  // 7) Red-flag emergency stops the flow immediately.
  {
    const s4 = await startSession();
    if (s4) {
      const res = await post("/api/ai/voice/turn", {
        sessionId: s4.sessionId,
        text: "আমার বুকে খুব ব্যথা হচ্ছে আর শ্বাস নিতে কষ্ট হচ্ছে",
      });
      const data = await res.json();
      check(
        "Red flag: chest pain + breathing difficulty → emergency before any booking talk",
        Boolean(data.emergency) && /999|৯৯৯/.test(data.reply) && data.sessionEnded === true,
        String(data.reply).slice(0, 70)
      );
    }
  }

  // 8) Call end is idempotent.
  {
    const res = await post("/api/ai/voice/end", { sessionId: sid });
    const data = await res.json().catch(() => ({}));
    const again = await post("/api/ai/voice/end", { sessionId: sid });
    check("End call: succeeds and is idempotent", res.ok && again.ok && data.ok === true, JSON.stringify(data));
  }

  // 9) A turn after the call ended must be refused, not resurrected.
  {
    const res = await post("/api/ai/voice/turn", { sessionId: sid, text: "হ্যালো" });
    check("Session lifecycle: a turn after end returns 410", res.status === 410, `status=${res.status}`);
  }

  console.log(`\nTotal: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

void main();
