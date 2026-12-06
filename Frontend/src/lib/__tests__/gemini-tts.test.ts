/**
 * Gemini TTS provider unit tests (pure, no network, no DOM).
 *
 * These lock down the parts that decide whether the caller hears a VOICE or
 * silence: the WAV container (Gemini answers with raw PCM on some models and
 * with a complete WAV on others — getting this wrong is silence), the
 * provider order, the fallback chain, and the free-tier quota behaviour.
 */
import assert from "node:assert/strict";
import {
  buildWavHeader,
  geminiTtsCooldownRemainingMs,
  geminiTtsInCooldown,
  isGeminiTtsConfigured,
  isWavContainer,
  sampleRateFromMime,
  synthesizeSpeechGemini,
  toPlayableWav,
  wavDurationSeconds,
  __resetGeminiTtsForTests,
} from "../voice/gemini-speech";
import {
  isAnyTtsConfigured,
  preferredTtsProvider,
  synthesizeWithFallback,
  ttsProviderOrder,
} from "../voice/tts-provider";
import { emptyUsage, estimateCostUsd, recordTtsChars } from "../voice/limits";

const SAVED_ENV = { ...process.env };
const realFetch = globalThis.fetch;

function fakeResponse(body: any, status = 200): any {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    arrayBuffer: async () => {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  };
}

/** A Gemini answer that carries a complete WAV (RIFF/fmt/data) plus a C2PA chunk. */
function fakeWavPayload(pcmBytes = 4800): { inlineData: { mimeType: string; data: string } } {
  const pcm = Buffer.alloc(pcmBytes);
  for (let i = 0; i < pcmBytes / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), i * 2);
  const wav = Buffer.concat([buildWavHeader(pcm.length, 24000), pcm]);
  const c2pa = Buffer.from("C2PAprovenancechunk", "ascii");
  const c2paChunk = Buffer.alloc(8 + c2pa.length);
  c2paChunk.write("C2PA", 0, "ascii");
  c2paChunk.writeUInt32LE(c2pa.length, 4);
  c2pa.copy(c2paChunk, 8);
  const full = Buffer.concat([wav, c2paChunk]);
  full.writeUInt32LE(full.length - 8, 4);
  return { inlineData: { mimeType: "audio/wav", data: full.toString("base64") } };
}

function restoreEnv(): void {
  for (const k of Object.keys(process.env)) {
    if (!(k in SAVED_ENV)) delete process.env[k];
  }
  Object.assign(process.env, SAVED_ENV);
  globalThis.fetch = realFetch;
  __resetGeminiTtsForTests();
}

function run() {
  let passed = 0;
  let failed = 0;
  function test(name: string, fn: () => void | Promise<void>) {
    return Promise.resolve()
      .then(fn)
      .then(
        () => {
          passed++;
          console.log(`✅ PASS: ${name}`);
        },
        (err: any) => {
          failed++;
          console.error(`❌ FAIL: ${name} -> ${err?.message || err}`);
        }
      )
      .finally(() => restoreEnv());
  }

  (async () => {
    // --- WAV container -------------------------------------------------------
    await test("wav: the header builder produces a valid RIFF/WAVE", () => {
      const h = buildWavHeader(4800, 24000, 1, 16);
      assert.equal(h.length, 44);
      assert.equal(h.subarray(0, 4).toString("ascii"), "RIFF");
      assert.equal(h.subarray(8, 12).toString("ascii"), "WAVE");
      assert.equal(h.subarray(12, 16).toString("ascii"), "fmt ");
      assert.equal(h.subarray(36, 40).toString("ascii"), "data");
      assert.equal(h.readUInt32LE(4), 36 + 4800);
      assert.equal(h.readUInt32LE(40), 4800);
      assert.equal(h.readUInt16LE(20), 1); // PCM
      assert.equal(h.readUInt32LE(24), 24000); // sample rate
      assert.equal(h.readUInt16LE(22), 1); // channels
      assert.equal(h.readUInt16LE(34), 16); // bits
    });

    await test("wav: raw PCM from the API is wrapped, not played raw", () => {
      const pcm = Buffer.alloc(9600, 7);
      const out = toPlayableWav(pcm, "audio/L16;codec=pcm;rate=24000");
      assert.equal(isWavContainer(out), true);
      assert.equal(out.length, 44 + 9600);
      assert.equal(out.readUInt32LE(24), 24000);
      assert.deepEqual(out.subarray(44), pcm);
    });

    await test("wav: a complete WAV is passed through untouched (C2PA survives)", () => {
      const payload = fakeWavPayload(4800);
      const bytes = Buffer.from(payload.inlineData.data, "base64");
      const out = toPlayableWav(bytes, payload.inlineData.mimeType);
      assert.equal(out.length, bytes.length, "bytes must not be rewritten");
      assert.equal(out.subarray(0, 4).toString("ascii"), "RIFF");
      assert.ok(out.includes(Buffer.from("C2PA", "ascii")), "the C2PA chunk is preserved");
    });

    await test("wav: the sample rate comes from the mimeType, with a safe default", () => {
      assert.equal(sampleRateFromMime("audio/L16;codec=pcm;rate=24000"), 24000);
      assert.equal(sampleRateFromMime("audio/wav"), 24000);
      assert.equal(sampleRateFromMime(""), 24000);
      assert.equal(sampleRateFromMime("audio/L16;codec=pcm;rate=16000"), 16000);
    });

    await test("wav: the duration is read from the container", () => {
      const bytes = Buffer.from(fakeWavPayload(48000).inlineData.data, "base64");
      // 48 000 bytes of 16-bit mono at 24 kHz = 1.0 s
      assert.equal(Math.round(wavDurationSeconds(bytes) * 100) / 100, 1);
      assert.equal(wavDurationSeconds(Buffer.alloc(10)), 0);
    });

    await test("wav: a non-WAV payload is not mistaken for a container", () => {
      assert.equal(isWavContainer(Buffer.from("not audio at all")), false);
      assert.equal(isWavContainer(Buffer.alloc(0)), false);
    });

    // --- provider order -----------------------------------------------------
    await test("provider: Gemini comes first by default, Azure is the fallback", () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      assert.equal(preferredTtsProvider(), "gemini");
      assert.deepEqual(ttsProviderOrder(), ["gemini", "azure"]);
      assert.equal(isAnyTtsConfigured(), true);
    });

    await test("provider: TTS_PROVIDER=azure keeps the previous behaviour", () => {
      process.env.TTS_PROVIDER = "azure";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      assert.deepEqual(ttsProviderOrder(), ["azure", "gemini"]);
    });

    await test("provider: an unconfigured engine is simply not in the chain", () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      assert.deepEqual(ttsProviderOrder(), ["azure"]);
    });

    await test("provider: no key at all disables Gemini cleanly (no crash)", () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "";
      delete process.env.AZURE_SPEECH_KEY;
      delete process.env.AZURE_SPEECH_REGION;
      assert.equal(isGeminiTtsConfigured(), false);
      assert.deepEqual(ttsProviderOrder(), []);
      assert.equal(isAnyTtsConfigured(), false);
    });

    // --- the fallback chain -------------------------------------------------
    await test("fallback: a Gemini failure hands over to Azure", async () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes("generativelanguage")) return fakeResponse({ error: "boom" }, 500);
        if (String(url).includes("speech.microsoft.com")) return fakeResponse(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
        throw new Error(`unexpected url ${url}`);
      }) as any;
      const out = await synthesizeWithFallback("হ্যালো");
      assert.equal(out.provider, "azure");
      assert.equal(out.contentType, "audio/mpeg");
    });

    await test("fallback: a Gemini 429 hands over to Azure too", async () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes("generativelanguage")) return fakeResponse({ error: "quota" }, 429);
        return fakeResponse(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
      }) as any;
      const out = await synthesizeWithFallback("হ্যালো");
      assert.equal(out.provider, "azure");
      assert.equal(geminiTtsInCooldown(), true, "a 429 starts the quota cooldown");
      assert.ok(geminiTtsCooldownRemainingMs() > 0);
    });

    await test("fallback: a 429 is retried ONCE, then the cooldown spares further calls", async () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      process.env.GEMINI_TTS_RATE_LIMIT_RETRY_MS = "10";
      let geminiCalls = 0;
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes("generativelanguage")) {
          geminiCalls++;
          return fakeResponse({ error: "quota" }, 429);
        }
        return fakeResponse(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
      }) as any;
      const first = await synthesizeWithFallback("হ্যালো");
      assert.equal(first.provider, "azure", "the caller still gets a voice");
      // v4 model-fallback chain: the primary model is retried once after the
      // 429 (call 2), then each fallback model is tried (call 3 with the one
      // default fallback), and only then the quota cooldown starts.
      assert.equal(geminiCalls, 3, "one retry + one fallback-model attempt, nothing more");
      assert.equal(geminiTtsInCooldown(), true);

      const second = await synthesizeWithFallback("হ্যালো");
      assert.equal(second.provider, "azure");
      assert.equal(geminiCalls, 3, "the cooldown spares the quota: no further calls");
    });

    await test("fallback: the retry after a 429 usually keeps the Gemini voice", async () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      process.env.GEMINI_TTS_RATE_LIMIT_RETRY_MS = "10";
      let geminiCalls = 0;
      globalThis.fetch = (async (url: any) => {
        if (String(url).includes("generativelanguage")) {
          geminiCalls++;
          // The measured pattern: 429 first, then the very next request works.
          if (geminiCalls === 1) return fakeResponse({ error: "quota" }, 429);
          return fakeResponse({ candidates: [{ content: { parts: [fakeWavPayload()] } }] });
        }
        return fakeResponse(Buffer.from([0xff, 0xfb, 0x90, 0x00]));
      }) as any;
      const out = await synthesizeWithFallback("একটা নতুন বাক্য");
      assert.equal(out.provider, "gemini", "the retry succeeded, so the natural voice stays");
      assert.equal(out.contentType, "audio/wav");
      assert.equal(geminiCalls, 2);
      assert.equal(geminiTtsInCooldown(), false, "a successful retry must not start the cooldown");
    });

    await test("fallback: every provider failing raises, so the caller can degrade", async () => {
      process.env.TTS_PROVIDER = "gemini";
      process.env.GEMINI_API_KEY = "test-key";
      process.env.AZURE_SPEECH_KEY = "test-key";
      process.env.AZURE_SPEECH_REGION = "eastasia";
      globalThis.fetch = (async () => fakeResponse({ error: "down" }, 500)) as any;
      // A text that no other test used: the Azure module caches by text, so a
      // reused sentence would be answered from the cache and never fail.
      await assert.rejects(() => synthesizeWithFallback("সব প্রকাশ ব্যর্থ হলো"));
    });

    // --- Gemini answers -----------------------------------------------------
    await test("gemini: a complete WAV answer is returned as playable audio/wav", async () => {
      process.env.GEMINI_API_KEY = "test-key";
      process.env.GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";
      process.env.GEMINI_TTS_VOICE_BN = "Kore";
      let sentBody: any = null;
      globalThis.fetch = (async (_url: any, init: any) => {
        sentBody = JSON.parse(init.body);
        return fakeResponse({ candidates: [{ content: { parts: [fakeWavPayload()] } }] });
      }) as any;
      const out = await synthesizeSpeechGemini("হ্যালো, আমি অক্সপেকার।");
      assert.equal(out.contentType, "audio/wav");
      assert.equal(isWavContainer(out.audio), true);
      assert.ok(out.audio.length > 44);
      assert.ok(wavDurationSeconds(out.audio) > 0);
      // The request must ask for audio with the approved voice.
      assert.deepEqual(sentBody.generationConfig.responseModalities, ["AUDIO"]);
      assert.equal(
        sentBody.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
        "Kore"
      );
    });

    await test("gemini: the key is sent in the header, never in the body", async () => {
      process.env.GEMINI_API_KEY = "super-secret-key";
      let headers: any = null;
      let body = "";
      globalThis.fetch = (async (_url: any, init: any) => {
        headers = init.headers;
        body = init.body;
        return fakeResponse({ candidates: [{ content: { parts: [fakeWavPayload()] } }] });
      }) as any;
      await synthesizeSpeechGemini("পরীক্ষা");
      assert.equal(headers["x-goog-api-key"], "super-secret-key");
      assert.ok(!String(body).includes("super-secret-key"), "the key must never be in the body");
    });

    await test("gemini: the same text is synthesised once (cache)", async () => {
      process.env.GEMINI_API_KEY = "test-key";
      let calls = 0;
      globalThis.fetch = (async () => {
        calls++;
        return fakeResponse({ candidates: [{ content: { parts: [fakeWavPayload()] } }] });
      }) as any;
      await synthesizeSpeechGemini("একই বাক্য");
      const second = await synthesizeSpeechGemini("একই বাক্য");
      assert.equal(calls, 1);
      assert.equal(second.cached, true);
    });

    await test("gemini: punctuation-only text never reaches the API", async () => {
      process.env.GEMINI_API_KEY = "test-key";
      let calls = 0;
      globalThis.fetch = (async () => {
        calls++;
        return fakeResponse({});
      }) as any;
      await assert.rejects(() => synthesizeSpeechGemini("... !!!"));
      assert.equal(calls, 0);
    });

    await test("gemini: an answer with no audio is an error, not an empty file", async () => {
      process.env.GEMINI_API_KEY = "test-key";
      globalThis.fetch = (async () => fakeResponse({ candidates: [{ content: { parts: [] } }] })) as any;
      await assert.rejects(() => synthesizeSpeechGemini("পরীক্ষা"));
    });

    // --- usage accounting ---------------------------------------------------
    await test("usage: characters are counted per provider and in the total", () => {
      const u = emptyUsage();
      recordTtsChars(u, "gemini", 100);
      recordTtsChars(u, "azure", 50);
      assert.equal(u.ttsChars, 150);
      assert.equal(u.ttsCharsByProvider.gemini, 100);
      assert.equal(u.ttsCharsByProvider.azure, 50);
    });

    await test("usage: Gemini is priced at $0 and Azure at its own rate", () => {
      const u = emptyUsage();
      recordTtsChars(u, "gemini", 1_000_000);
      const geminiOnly = estimateCostUsd(u);
      recordTtsChars(u, "azure", 1_000_000);
      const both = estimateCostUsd(u);
      assert.equal(geminiOnly, 0, "the free tier costs nothing — no rate is invented");
      assert.ok(both > 15.9 && both < 16.1, `expected ~16 USD, got ${both}`);
    });

    await test("usage: a session without the per-provider breakdown still prices correctly", () => {
      const u: any = { sttSeconds: 0, llmInputTokens: 0, llmOutputTokens: 0, ttsChars: 1_000_000, dataBytes: 0 };
      const cost = estimateCostUsd(u);
      assert.ok(cost > 15.9 && cost < 16.1, `expected ~16 USD, got ${cost}`);
    });

    console.log(`\nGemini TTS tests: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
  })();
}

run();
