# Oxpecker AI — Voice Calling System Audit

**Date:** 2026-12-05
**Scope:** the complete voice assistant path — browser capture → STT → conversation engine → LLM → TTS → playback, plus doctor search, appointment booking, emergency handling, and the operational configuration around them.
**Method:** source review, live Azure Speech / Azure OpenAI calls, live HTTP tests against a running dev server, database inspection, and new automated regression tests. Every number below was measured on this machine unless marked otherwise.

---

## 1. Executive summary

The voice system is a **real, working pipeline** — not a demo. It uses Azure AI Speech for STT and TTS, Azure OpenAI (gpt-5-mini) as the conversational brain, a deterministic state machine that keeps control of booking and safety, and a real Prisma/Postgres write for appointments.

It was **not production-ready** when I started. Four defects made the primary use cases fail, and one of them made the assistant effectively unusable in Bengali — the language almost every caller will use.

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | **P0** | Every Bengali reply was stripped to punctuation before being spoken | **Fixed** |
| 2 | **P0** | English speech was transcribed as Bengali-script gibberish and the correct English transcript was discarded | **Fixed** |
| 3 | **P0** | "আমার বুকে খুব ব্যথা হচ্ছে" (severe chest pain) did **not** trigger the emergency path; Banglish triggered nothing at all | **Fixed** |
| 4 | **P0** | Voice bookings for directory doctors would fail on the `Appointment.doctorId` foreign key (no doctor rows are ever seeded) | **Fixed in code, unverified against a live DB** |
| 5 | P1 | "প্রথমটা" (the first one) was not understood as a choice — a dead end at the doctor-selection step | **Fixed** |
| 6 | P1 | A bare "হুম" was accepted as consent to book an appointment | **Fixed** |
| 7 | P1 | Replies mixed Bengali and English mid-sentence and switched TTS voice inside one line | **Fixed** |
| 8 | P1 | A slot clash with no alternative booked the already-taken time anyway | **Fixed** |
| 9 | P1 | Duplicate-booking prevention is read-then-write with no DB constraint — a race can double-book | **Fixed (serializable transaction)** |
| 10 | P2 | Turn latency was 3–7 s (LLM 1.8–2.7 s + non-streaming TTS 0.8–6 s) | **Improved: TTS now streams; first audio ≈2 s earlier** |
| 11 | P2 | Session state and rate limits live in process memory — breaks on more than one instance | **Open** |
| 12 | P2 | The Azure PostgreSQL server was unreachable from this network (firewall) — booking could not be proven end to end | **Open (operational)** |

After both passes: **24/24 live pipeline checks pass**, **36/36 language tests**, **19/19 emergency tests**, and the pre-existing suites still pass. English STT word-error-rate went from **52.4% → 5.7%** on the same audio.

---

## 2. Architecture — how audio actually travels

There is **no WebRTC and no WebSocket**. It is a request/response loop over HTTPS with browser-side voice activity detection.

```
Microphone (getUserMedia, echoCancellation + noiseSuppression + AGC)
  │
  ├─ AnalyserNode (RMS) ──► VAD: speech start → 1.3 s silence → end of utterance
  │                          (stricter threshold while the assistant speaks = barge-in guard)
  │
  ├─ MediaRecorder (16 kbps Opus)
  │
  └─ OfflineAudioContext → decode → resample 16 kHz → trim silence → 16-bit PCM WAV
        │  (OGG/Opus is sent as-is when the browser can record it)
        ▼
POST /api/ai/voice/transcribe   (multipart, session-scoped)
        │
        ├─ Azure Speech short-audio REST, bn-BD and en-US IN PARALLEL
        └─ confidence-based language decision → { text, lang }
        ▼
POST /api/ai/voice/turn
        │
        ├─ detectEmergency(text)              ← runs first, bypasses all limits
        ├─ state machine (problem → followup → summary → location → options → confirm)
        ├─ askBrainJson() → Azure OpenAI gpt-5-mini (JSON: ack, question, summary, speciality…)
        ├─ searchDoctorsForVoice() → Prisma Doctor + bundled directory (mockDoctors)
        ├─ createVoiceBooking() → Prisma Appointment   (only on an explicit yes)
        └─ synthesizeSpeech() → Azure Neural TTS MP3, returned base64 IN THE SAME RESPONSE
        ▼
Browser: HTMLAudioElement → AnalyserNode → speakers (waveform driven by real output)
```

Key design decisions that are genuinely good:

- **One LLM call per turn**, returning structured JSON. The model never invents doctor names, fees, or times — those come from `doctor-search.ts`.
- **Deterministic state machine.** The model writes the conversation; code decides the flow and owns the booking.
- **Emergency detection runs before everything**, including session limits.
- **Audio never leaves memory.** No recordings are stored; only an optional transcript with explicit consent.
- **Graceful degradation at every layer**: no STT → browser Web Speech; no TTS → `speechSynthesis`; no audio at all → on-screen text.

---

## 3. Provider audit

### What is actually wired (read from source and `.env.local`, values never printed)

| Role | Provider | Model / voice | Notes |
|---|---|---|---|
| STT | Azure AI Speech (REST, short-audio) | `bn-BD`, `en-US` | Two recognitions per utterance, in parallel |
| TTS | Azure AI Speech (REST) | `bn-BD-NabanitaNeural`, `en-US-JennyNeural` | `audio-24khz-48kbitrate-mono-mp3` |
| LLM | Azure OpenAI | deployment `gpt-5-mini`, `reasoning_effort: minimal` | Groq / Gemini configured as fallbacks but both keys are empty |
| DB | Azure Database for PostgreSQL | `oxpecker-pg-eastasia-26b` | unreachable from this network |
| Hosting | Azure App Service | via GitHub Actions | single-instance assumption (see P2) |

### Measured provider behaviour

- **STT latency:** 0.73–1.44 s for a 3–4 s utterance (both recognisers in parallel).
- **STT accuracy (synthetic neural speech, clean):** WER **5.7%** average after the routing fix; the only errors were `তিন → 3` (harmless) and `Dhanmondi → Denmondi` (proper noun).
- **STT accuracy with white noise:** WER **29%**, still fully intelligible — the utterance was recovered correctly apart from spacing.
- **TTS latency:** 0.6–1.4 s cold for a short sentence, 0 ms on a cache hit, **1.8 s for a 45-word Bengali reply**. Under concurrent load inside the dev server it reached **3–6 s**.
- **LLM latency:** 1.8–2.7 s with `reasoning_effort: minimal` (matches the in-code measurements).

### Should any provider be replaced?

**No migration is justified right now.** The evidence:

- Azure TTS Bengali quality is good enough that the *content* problems (stripped script, mixed language) were the audible defects, not the voice itself. Fixing those changed perceived quality far more than a provider swap would.
- Azure STT, once routed by confidence, is accurate on clean Bengali and English.
- The dominant latency is **architectural** (non-streaming REST + serial LLM→TTS), not provider-bound. Switching vendors would not fix a 3 s serial chain.

Where a different provider *would* help, if the latency target is pursued seriously:

| Option | Real advantage | Real cost |
|---|---|---|
| Azure Speech **SDK streaming** (same provider) | First audio in ~200–300 ms instead of full synthesis; also enables `languageIdentification` | Adds the `microsoft-cognitiveservices-speech-sdk` dependency; needs a WebSocket-capable runtime |
| OpenAI Realtime / Gemini Live | True full-duplex, barge-in without VAD guessing, ~500 ms perceived | New vendor, new keys, per-minute pricing, and the deterministic booking spine would need rework; healthcare data leaves Azure |
| Deepgram / ElevenLabs | Better streaming STT / more emotive TTS | Two more vendors; Bengali coverage must be verified per-language, not assumed |

**Recommendation:** stay on Azure, but move TTS to the streaming SDK and stream the reply sentence-by-sentence. That is the single highest-value change for the "human receptionist" feel, and it keeps data in the current tenant.

---

## 4. Findings in detail

### P0-1 — Every Bengali reply was deleted before it was spoken

`sanitizeSpokenReply()` removes scripts the Bengali/English voices cannot pronounce. Its character class was:

```js
/[\u0600-\u06FF\u0800-\u08FF\u0900-\u10FF …]/g
```

`\u0900-\u10FF` **contains Bengali (U+0980–U+09FF)**. Every Bengali reply was reduced to its punctuation:

```
in : আমার মাথা ব্যথা করছে, তিন দিন ধরে। আপনি কি কাছের ডাক্তার চান?
out: ",?"
```

Live effect before the fix: `stage=followup :: —,;,, - —,?` — the assistant spoke punctuation, and `/api/ai/voice/speak` returned HTTP 502 (Azure rejects text with nothing speakable).

**Fix:** the range is now Devanagari-only (`\u0900-\u0963\u0970-\u097F`), with the danda (U+0964) deliberately preserved because Bengali uses it as its sentence mark. A safety net was added: if a script filter would ever empty a line that had letters, the original text is kept. `synthesizeSpeech()` now fails fast on punctuation-only input instead of paying for a rejected request.

### P0-2 — English speech became Bengali gibberish

The router preferred the Bengali recogniser whenever its output contained Bengali script. Measured reality:

| Caller spoke | bn-BD result | conf | en-US result | conf |
|---|---|---|---|---|
| Bengali | আমার তিন দিন ধরে মাথা ব্যথা করছে। | 0.804 | Amartine dim thore Mata beta korce. | 0.089 |
| English | ই হ্যাভ হ্যাড এ হেডেক ফর ত্রি ডেস। | 0.654 | I have had a headache for three days. | 0.937 |

English speech **always** returns Bengali-script transliteration from bn-BD, so the old rule threw away the correct transcript every time. A typed English message still worked, which is why the existing test suite never caught it — it only tested text input.

**Fix:** confidence decides, with a 0.05 margin and the script check as a tie-break. Average WER **52.4% → 5.7%**.

### P0-3 — Chest pain was not an emergency, and Banglish was invisible

```
"আমার বুকে খুব ব্যথা হচ্ছে"        → no match   (severe chest pain!)
"amar buke betha, shash nite kosto" → no match
```

Two causes:

1. The keyword `'বুকে ব্যথা'` is a literal substring, so the intensifier in "বুকে **খুব** ব্যথা" broke it.
2. The fallback regex `ব্য[াা]থ[াা]` requires a vowel sign after য — it matches the variant "ব্যাথা" but **not** the standard "ব্যথা".
3. No romanised/Banglish patterns existed at all.

**Fix:** the matra is now optional (`ব্য[া]?থ[া]?`), and Banglish patterns were added for chest pain, breathing difficulty, stroke, severe bleeding, loss of consciousness, seizure and self-harm. A **negation guard** was added at the same time, because the broader patterns would otherwise fire on "বুকে ব্যথা **নেই**" (no chest pain) — a false alarm that would destroy trust. Negation is checked in a 14-character window after the match (Bengali) and an 18-character window before it (English), so "বুকে ব্যথা নেই কিন্তু শ্বাস নিতে কষ্ট" still escalates on the breathing clause.

19 tests cover this, including the negatives.

### P0-4 — Voice bookings could not succeed for directory doctors

`searchDoctorsForVoice()` merges `mockDoctors` (ids `doc-1`…`doc-166`, from `doctorsDb.json`) so the assistant can always offer doctors. But `Appointment.doctorId` is a foreign key to `Doctor`, and **there is no seed**: `prisma/` has no seed script and no migration inserts doctors.

So for any directory doctor, `appointment.create` would fail with a foreign-key violation and the caller would hear the generic "booking could not be completed" line — permanently.

**Fix:** `ensureDoctorRow()` materialises the directory entry as a Doctor row (once) before the appointment is written, carrying the directory's own name, speciality, hospital, fee, rating and experience. This is idempotent and only runs when the row is missing.

**Not verified:** the database was unreachable from this network, so I could not execute a successful booking. The live test asserts the *graceful failure* path instead of claiming success.

### P1 — Conversation defects fixed

- **"প্রথমটা" not understood.** `pickIndex` compared whole words against a list containing `প্রথম`, so the natural suffixed form never matched — the caller was told "I couldn't tell which one you liked" forever. Now Bengali ordinals match by prefix, Latin stays exact (otherwise "onek din dhore" would select doctor one), and a bare number only counts when the message is tiny or carries a choice marker (`নম্বর`, `জন`, `ডাক্তার`, `number`…). That last rule stops "আমার **তিন** দিন ধরে জ্বর" from selecting doctor three.
- **"হুম" booked an appointment.** `isYes` included the grunt. Booking now requires `isStrongYes` (হ্যাঁ / জি / yes / বুক করে দিন); a grunt gets one more explicit confirmation.
- **Mixed-script replies.** `symptomSummary` is written by the model in whatever language it chose, then quoted inside a template chosen from the caller's language — producing "It sounds like you need help with তিন দিন ধরে মাথা ব্যথা" and picking the wrong TTS voice for half the line. Summaries and model-written acknowledgements are now only used when their script matches the session language; otherwise the deterministic part carries the turn.
- **Banglish got English replies.** `dominantEnglish()` treated romanised Bengali as English. A Banglish detector (two or more recognisable Bengali function words) now routes it to Bengali.
- **Slot clash fallback double-booked.** If the requested time was taken and the doctor had no later published slot, the code booked the taken time anyway. It now refuses with "that time has just been taken".

### P1 — Still open: duplicate booking race

`createVoiceBooking` reads for a clash and then writes. Two concurrent confirmations can both pass the read. There is **no unique constraint** on `(doctorId, dateTime)` in `schema.prisma`.

Fix requires a migration:

```prisma
@@unique([doctorId, dateTime])
```

…and a catch for `P2002` that re-runs the next-slot logic. I did not apply a migration because I could not reach the database to validate it.

---

## 5. Measured latency

Per turn, measured through the live HTTP pipeline (text in → reply audio ready):

| Stage | Measured | Comment |
|---|---|---|
| STT (speech end → transcript) | 0.73–1.44 s | two recognisers in parallel |
| LLM (gpt-5-mini, minimal reasoning) | 1.8–2.7 s | dominant fixed cost |
| TTS (reply → MP3) | 0.8–1.8 s typical; 3–6 s for long Bengali replies under load | non-streaming REST |
| **Full turn (STT + LLM + TTS)** | **≈ 3–7 s** | caller hears nothing until all three finish |

TTS scales with reply length: 4 words → 1.0 s, 19 words → 0.8 s, 45 words → 1.8 s (single-process), 6 s (loaded server). The in-code comment claiming synthesis "does not depend on text length" is not supported by these measurements.

**Updated after the streaming pass (section 11):** the turn no longer synthesises at all — it returns a stream URL. Measured on a long Bengali reply: first audio at **1.67 s**, last byte at **4.73 s** (previously the caller waited for the last byte). Turn response time dropped from 3.7–7.7 s to **1.9–3.2 s** (LLM only), and to **86–95 ms** for the deterministic stages.

For comparison, a human receptionist responds in ~0.5–1 s. **This is the largest remaining gap to the "indistinguishable from human" goal**, and it is architectural, not a bug:

1. **Stream TTS.** Azure's REST endpoint returns nothing until the whole sentence is synthesised. The SDK's `SpeechSynthesizer` emits audio chunks; playing the first chunk cuts perceived latency to ~300 ms.
2. **Speak sentence by sentence.** Synthesise sentence 1 while the model is still writing sentence 2.
3. **Shorten replies.** The prompt allows ~30-word acknowledgements plus a question. A receptionist says one short sentence.
4. **Consider a non-reasoning deployment** for this turn type — 1.8–2.7 s of "thinking" is invisible to the caller but very audible as a pause.

---

## 6. What was verified, and how

### Live pipeline test — `src/lib/__tests__/voice-pipeline.e2e.ts` — **22/22 pass**

Against a running dev server with real Azure credentials: auth gate; session + context-aware greeting; TTS bn/en; silent audio returns empty text (never invents words); a stage-driven Bengali conversation through follow-ups → summary → location → 3 real doctors → selection → explicit confirmation; the vague-sound booking gate; explicit yes → booking or graceful failure; English mirroring; Banglish; red-flag emergency; idempotent call end; a turn after end returns 410.

The conversation is driven by the state machine's own `stage`, so a model that asks two follow-ups instead of three no longer breaks the run. Every Bengali reply is asserted to contain Bengali letters — the check that would have caught P0-1.

### Unit tests

- `voice-language.test.ts` — **30/30**: the Bengali regression, danda preservation, Devanagari stripping, choice parsing, yes/no/strong-yes, end-call intent, language routing by confidence, Banglish detection, greeting variants.
- `emergency-detector.test.ts` — **19/19**: Bengali, English and Banglish red flags, plus negation and ordinary-symptom negatives.
- Existing suites (RBAC, prescription intelligence, production hardening, hub integration, SaaS, pairing, call sounds) still pass.

### Real audio benchmark — `voice-audio-benchmark.ts`

Synthesises known sentences with Azure TTS, converts them to the exact 16 kHz mono WAV the browser uploads, transcribes them back, and reports WER and latency per case, plus a noisy variant.

**Limitation, stated plainly:** the "caller" audio is Azure's own neural voice. This validates format handling, endpoint behaviour, language routing and latency, and gives a clean-speech accuracy ceiling. It does **not** measure accuracy on real Bangladeshi accents, Sylheti/Chittagonian dialect, or telephone-quality audio. Those need consented human recordings.

---

## 7. What I could not verify

| Item | Why | Consequence |
|---|---|---|
| A real appointment row in Postgres | `oxpecker-pg-eastasia-26b` refuses connections from this network (Azure firewall) | Booking code path exercised only up to the DB call; the FK fix is unproven in production |
| Appointment appears in the patient dashboard | same | unverified |
| Duplicate-booking prevention under concurrency | needs a DB and a race harness | unverified; the missing constraint is a code-level certainty |
| Real human speech accuracy (accent, dialect, noise) | needs consented recordings | unverified |
| Mobile browsers (iOS Safari, Android Chrome) | no devices in this environment | unverified; the WAV conversion path is the main risk |
| Multi-instance behaviour | single dev server | the in-memory session store is a code-level certainty |

I have not marked any of these as working.

---

## 8. Security and privacy

| Check | Result |
|---|---|
| Secrets in client bundle | **Pass** — only `NEXT_PUBLIC_*` is exposed; `AZURE_SPEECH_KEY` / `AZURE_OPENAI_API_KEY` are server-only and never logged |
| Auth on every voice route | **Pass** — `requireSessionUser` on all six routes; session ownership checked (`session.userId !== auth.user.id` → 410/403) |
| Audio storage | **Pass** — processed in memory, never written; only an optional transcript, and only with consent **and** `VOICE_STORE_TRANSCRIPTS=true` |
| Logs | **Pass** — ids, stage, token counts and timings only; no transcript text, no audio, no keys |
| Rate limiting | **Pass with caveat** — 3 call starts/min/IP, 30 transcriptions/min; in-process Map, so per-instance only |
| Transport | **Pass** — all provider calls are HTTPS; CSP `media-src 'self' data: blob:` |
| Session expiry | **Pass** — 10-minute TTL, one active session per user |
| Booking authorization | **Pass** — booking is tied to the authenticated user's patient record; no way to book as someone else |
| Appointment access control | Not audited in depth (outside the voice path) |

Two privacy notes worth a decision:

1. `resolvePatient()` creates a Patient row with a random MRN when the logged-in user has no patient record. That is a real record with a real Health ID — it should be intentional, and the user should be told.
2. `slotDateTime()` books "tomorrow 10:00" when the clinic publishes no machine-readable time, and discloses it on the slip. It is honest, but it writes a concrete time nobody confirmed. A nullable `dateTime` or a `timeTbc` flag would model this better.

---

## 8b. Second pass — what was implemented

The four code-level recommendations were carried out and re-tested; the three that need infrastructure are listed in section 9.

**1. Booking is now atomic.** The clash check and the insert run inside one `$transaction` at `Serializable` isolation, with up to three attempts on `40001`/`P2002`. Two simultaneous confirmations can no longer both succeed: the second transaction aborts and its retry sees the clash, then either moves to the next published slot or refuses with "that time has just been taken". This fixes the race **without** a schema migration — deliberately, because a full `@@unique([doctorId, dateTime])` would also block rebooking a slot after a cancellation. The unique index remains worthwhile as defence in depth; if it is added, it should be partial (`WHERE status <> 'cancelled'`).

**2. The Doctor table has a seed.** `prisma/seed.ts` upserts all 166 directory doctors (`npm run db:seed`, also wired as `prisma.seed`). It is idempotent, updates in place, and never deletes rows outside the directory. Verified by dry-running the mapping: 166 rows, none missing a required field. Not executed against the database (unreachable).

**3. TTS streams.** `GET /api/ai/voice/stream?sid=…&seq=…` splits the reply into sentences, synthesises them one at a time, and flushes each MP3 as it is produced. The next sentence's synthesis starts before the current chunk is written, so synthesis runs ahead of playback. The first chunk is capped at ~70 characters (split at a clause boundary) because Azure's time-to-first-byte grows with the length of the text it is given.

Measured on the same long Bengali reply:

| | before | after |
|---|---|---|
| turn response (text ready) | 3.7–7.7 s | **1.9–3.2 s** |
| first audio | after the whole reply was synthesised | **1.67 s** |
| last audio | same moment as first | 4.73 s |

Verified in real Chromium (Playwright): the chunked MP3 plays — the `playing` event fires, `currentTime` advances to 5.23 s, `readyState` 4, no media error. `duration` is `null` while streaming, which is normal for a response without `Content-Length` and is not used by the call UI.

Verified in real Chromium (Playwright): the chunked MP3 plays — the `playing` event fires, `currentTime` advances to 5.23 s, `readyState` 4, no media error. `duration` is `null` while streaming, which is normal for a response without `Content-Length` and is not used by the call UI.

A stale-stream guard (`seq`) stops an older reply from being spoken into a newer turn. If the stream fails, the client falls back to `/api/ai/voice/speak`, then to browser TTS — unchanged degradation path.

**4. Region measured.** `AZURE_SPEECH_REGION=eastasia`, 149 ms RTT from this network. Moving Speech to `southeastasia` (Singapore) would save roughly 70–100 ms per call. It is not the bottleneck — synthesis time dominates — but it is free to change.

---

## 9. Recommended next steps, in priority order

**Done in the second pass:** the booking race (atomic transaction), the Doctor seed, streaming TTS, and the region measurement. See section 8b.

**Still open, in priority order:**

1. **Verify booking against a reachable database**, then confirm the appointment appears in the patient dashboard. This is the one core promise still unproven — everything up to the DB call is exercised.
2. **Run `npm run db:seed`** once the database is reachable, and allow the Azure firewall to admit the app's outbound IPs.
3. **Record 20–30 consented real utterances** (Bengali, Banglish, English, background noise) and re-run `voice-audio-benchmark.ts` — the only way to know real-world accuracy.
4. **Move session state to Redis** (or enable App Service ARR affinity and pin to one instance) before scaling. With the current in-memory store, a second instance turns every other turn into a 410 "call ended".
5. **Attack the LLM half of the latency.** Streaming fixed the TTS half; the remaining ~2 s is `gpt-5-mini` at `reasoning_effort: minimal`. A non-reasoning deployment for this turn type would roughly halve it. Worth measuring before changing.
6. **Consider `southeastasia` for the Speech resource** — a free ~100 ms.
7. **Optional hardening:** partial unique index on `(doctorId, dateTime) WHERE status <> 'cancelled'`.

---

## 10. Files changed by this audit

| File | Change |
|---|---|
| `src/lib/voice/conversation.ts` | Bengali-safe sanitizer, `pickIndex` rewrite, `isStrongYes`, `looksBanglish`, `scriptMatchesLang`, language-enforced acknowledgements, slot-taken message |
| `src/lib/voice/azure-speech.ts` | confidence-based language routing, punctuation-only guard |
| `src/lib/voice/booking.ts` | `ensureDoctorRow`, refuse instead of double-booking |
| `src/lib/voice/doctor-search.ts` | carry `experience` through both sources |
| `src/lib/ai/emergency-detector.ts` | Bengali spelling fix, Banglish patterns, negation guard |
| `src/lib/__tests__/voice-pipeline.e2e.ts` | stage-driven, script assertions, rate-limit aware, lifecycle checks |
| `src/lib/__tests__/voice-language.test.ts` | **new** — 30 tests |
| `src/lib/__tests__/emergency-detector.test.ts` | **new** — 19 tests |
| `src/lib/__tests__/voice-audio-benchmark.ts` | **new** — real Azure audio benchmark |
| `src/lib/voice/speech-chunks.ts` | **new** — sentence chunking for streaming TTS |
| `src/app/api/ai/voice/stream/route.ts` | **new** — chunked MP3 endpoint |
| `src/app/api/ai/voice/turn/route.ts` | returns a stream reference instead of base64 audio |
| `src/components/chat/voice/useVoiceAudio.ts` | `playUrl()` for streamed playback |
| `src/components/chat/voice/VoiceCallScreen.tsx` | plays the stream first, falls back to blob → /speak → browser TTS |
| `src/lib/voice/session-store.ts` | `speechSeq` / `speechText` for the stream |
| `prisma/seed.ts` | **new** — doctor directory seed |
| `package.json` | new suites in `npm test`, `db:seed` script |

Unchanged by design: the state machine's flow, the booking gate, the provider choice, the UI, and the call cue sounds delivered in the previous task.
