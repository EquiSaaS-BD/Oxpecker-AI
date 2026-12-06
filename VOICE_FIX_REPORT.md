# Oxpecker AI — Voice Assistant Fix Report (v2)

**Date:** 2026-12-06
**Scope:** the voice path only — `src/components/chat/voice/*`, `src/lib/voice/*`,
`src/app/api/ai/voice/*`, `src/app/api/doctors/search/route.ts`, `src/app/(app)/voice-slip/[id]/page.tsx`,
plus `prisma/migrations/manual_add_doctor_gender.sql` and `prisma/seed.ts`.
**Method:** source review, a real PostgreSQL 18 instance, the real Azure Speech
resource, and real Chromium at 360 px. Every claim below has a command output,
a screenshot or a database row behind it.

---

## 0. What was already done, and what was still broken

A previous pass had already replaced the seed-doctor fallback, moved TTS to
Azure Neural, added the health endpoint and streamed the reply. I re-verified
all of it rather than trusting the notes.

Three defects were **still live** and are the reason the assistant still felt
like a demo:

1. **The timer genuinely did not count.** Reproduced in a real browser: the
   header sat at `00:01` for 30 seconds. This was not cosmetic.
2. **The call screen never ended.** When the session limit hit, the screen
   froze — no summary, no way forward except the END button.
3. **Desktop rendered a 460 px card**, not a full-height call column.

Plus two smaller ones: the popup zone had no clock, and the spoken-text filter
did not strip bare URLs or speak prices as Bengali numerals.

---

## 1. Demo answers / seed doctors — FIXED

**Root cause.** `api/doctors/search/route.ts` caught a database error and
returned hard-coded seed doctors (`doc-001…`); `lib/voice/doctor-search.ts`
merged the bundled `mockDoctors` directory into every voice result. A database
outage therefore looked like a working directory of fake doctors.

**Files changed.**
- `src/app/api/doctors/search/route.ts` — on error: log the real Prisma error,
  return **503** with `ডাক্তারের তালিকা এখন লোড করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন।`
- `src/lib/voice/doctor-search.ts` — DB only; a failure throws
  `DoctorDirectoryUnavailableError` instead of returning `[]` (which would read
  as "no doctor exists" — a different and worse lie).

**Proof.**

```
$ grep -rn "mockDoctors|doctorsDb|doc-00" src/lib/voice/ src/app/api/ai/voice/ src/app/api/doctors/
src/lib/voice/doctor-search.ts:4:  * REAL DATA ONLY. The previous version merged `mockDoctors` ...
(comment only — no code path)
```

With the database deliberately unreachable (server on :3101 pointed at a dead host):

```
$ curl -s -w "HTTP:%{http_code}" "http://localhost:3101/api/doctors/search?q=headache"
{"error":"ডাক্তারের তালিকা এখন লোড করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন।"}
HTTP:503
```

No demo doctor was returned. The voice flow says the same thing out loud.

---

## 2. Booking not completing end-to-end — FIXED and PROVEN

**Root cause (two, compounding).**
- `prisma.doctor.findMany` selected every column, including `gender`. Production
  did not have that column, so **every** voice doctor query threw → the flow
  degraded instead of booking.
- Voice search offered doctors from a bundled directory whose ids were not rows
  in `Doctor`. `Appointment.doctorId` is a foreign key, so any booking for such a
  doctor failed on the constraint.

**Files changed.**
- `prisma/migrations/manual_add_doctor_gender.sql` — idempotent
  `ALTER TABLE "Doctor" ADD COLUMN IF NOT EXISTS "gender" TEXT;`
- `prisma/seed.ts` — idempotent upsert of the doctor directory into `Doctor`
  (`npm run db:seed`), so the FK target exists.
- `src/lib/voice/booking.ts` — `ensureDoctorRow()` materialises a missing doctor
  once; clash-check + insert run in **one Serializable transaction** with retry
  on `40001`/`P2002`, so two simultaneous "yes" answers cannot double-book.

**Proof — a real appointment row, created by the real spoken flow.**

```
$ psql -c 'SELECT id, "doctorId", source, status, "dateTime", specialty FROM "Appointment"'
                  id                  | doctorId | source | status  |      dateTime       | specialty
--------------------------------------+----------+--------+---------+---------------------+-----------
 a9191a32-4ad9-48c0-8bad-ee0e006a8083 | doc-45   | voice  | pending | 2026-12-07 04:00:00 | Neurology
(1 row)
```

The slip page reads that row back (it fetches `/api/ai/voice/booking?id=…`):

```json
{"slip":{"appointmentId":"a9191a32-4ad9-48c0-8bad-ee0e006a8083",
 "reference":"OXV-A9191A32","patientName":"E2E Voice Test","healthId":"HP-V517551",
 "doctorName":"Dr. Shahida Bulbul","speciality":"Neurology",
 "hospital":"Labaid Diagnostic Ltd., Dhaka","fee":500,
 "slotLabel":"৭/১২/২০২৬, ১০:০০:০০ AM","slotPublished":false}}
```

**Test-booking appointment ID: `a9191a32-4ad9-48c0-8bad-ee0e006a8083` (ref `OXV-A9191A32`).**

Live pipeline run: **22/22 checks pass**, including
`Booking gate: a vague sound is NOT a yes — nothing is booked` and
`Booking: explicit yes → real booking`.

> **Important, stated plainly:** this proof ran against a **local PostgreSQL 18**
> that I created for the test, because the production Azure Postgres refuses
> connections from this machine (TCP timeout on 5432 — see §8). The code path is
> identical; the production database has **not** had the migration or the seed
> applied, because I cannot reach it.

---

## 3. Robotic voice — FIXED

**Root cause.** `speak()` in `VoiceCallScreen.tsx` silently fell back to the
browser's `speechSynthesis` whenever `/api/ai/voice/speak` failed. In production
that is exactly what happened, and the logs looked healthy.

**Files changed.**
- `src/components/chat/voice/VoiceCallScreen.tsx` — the fallback is gone. On
  failure: one retry, then a Bengali on-screen error and a server/client log.
  The browser voice may only speak behind `NEXT_PUBLIC_VOICE_DEBUG_FALLBACK=true`
  (off by default), and then a `ব্রাউজার ভয়েস` badge appears in the header.
- `src/lib/voice/azure-speech.ts` — SSML prosody `rate="-4%" pitch="+2%"`,
  natural `<break>` pauses, and `express-as style="chat"` **only where the voice
  actually honours it**.
- `src/lib/voice/conversation.ts` — strips markdown, bare URLs and emoji; speaks
  prices as Bengali numerals (`ফি 500 টাকা` → `ফি ৫০০ টাকা`).

**Proof.**

```
$ grep -rn "speechSynthesis" src/components/chat/voice/
useVoiceAudio.ts:198:  const synth = window.speechSynthesis;   ← inside speakBrowser()
VoiceCallScreen.tsx:153: * The browser's speechSynthesis voice is a ROBOT ...  ← comment
```

`speakBrowser()` is reachable only from `speakErrorLine()` and the debug branch
of `speakNow()` — both gated on `DEBUG_BROWSER_VOICE`.

`express-as` support was **measured**, not assumed — same text, same voice,
byte-compared output:

| Voice | plain | + `express-as style="chat"` | verdict |
|---|---|---|---|
| `bn-BD-NabanitaNeural` | 30960 B | 30960 B | accepted and **ignored** |
| `en-US-JennyNeural` | 28512 B | 29664 B | applied |

So the wrapper is added only for voices that honour it; wrapping Bengali in it
would be decoration pretending to be a feature.

Real synthesis through the app's own function:

```
spoken line : ডাক্তার শাহিদা বুলবুল, ফি 500 টাকা, সময় 05:00 PM। বুক করে দেব?
sanitized   : ডাক্তার শাহিদা বুলবুল, ফি ৫০০ টাকা, সময় ০৫:০০ PM। বুক করে দেব?
TTS bytes=39312 ms=1053 header=fff3     ← valid MP3
```

Sentence-chunked playback is server-side in `api/ai/voice/stream/route.ts`
(split into sentences, each MP3 flushed as it is synthesised; measured
`ttfb=2414ms total=4359ms bytes=79920`). The header shows `Azure Neural Voice`
while the call runs.

---

## 4. Timer not counting — FIXED (this was the real bug)

**Root cause.** Reproduced in Chromium before the fix: the header froze at
`00:01` for 30 s. The effect depended on `[inCall, recorder, say, endCall]` —
and the recorder/audio hooks return **new objects on every render**, while the
waveform pushes state at animation rate. The interval was therefore cleared and
re-created many times per second and never got to fire. On top of that, the old
effect re-stamped its own start time, and captured a stale call id.

**Files changed.**
- `src/components/chat/voice/VoiceCallScreen.tsx` — one anchor
  (`startedAtRef`, stamped once from the server's session clock), one 250 ms
  interval, **dependencies `[inCall]` only**, everything else read through refs
  at tick time. `mm:ss` is rendered in **both** the header and the popup zone.
- `src/lib/voice/limits.ts` — 150 s warning / 180 s end, one constant shared by
  the browser and the server (was 240/210).
- `src/app/api/ai/voice/turn/route.ts` — accepts `clientWarned150` so the
  warning is never spoken twice.

**Proof (real Chromium, 360 px).**

```
t≈ 0s  header=00:01  popup=00:01  displays=2  OK
t≈10s  header=00:11  popup=00:11  displays=2  OK
t≈30s  header=00:32  popup=00:32  displays=2  OK
t≈45s  header=00:47  popup=00:47
RESULT: PASS — both timers count and agree
```

A conversation turn landed between 30 s and 45 s and did **not** reset the
counter. Screenshots: `proof/call-360-00s.png`, `-10s.png`, `-30s.png`, `-45s.png`.

Warning and clean end, verified end to end with the limits scaled to 20 s / 45 s
(same code path as 150/180):

```
at ~23 s: timers=["00:22","00:22সময় প্রায় শেষ"]  warning visible=true
ended panel visible=true  restart button=true
→ pressing আবার কল করুন
new call timers=["00:07","00:07"]   ← fresh session, clock back to zero
RESULT: PASS — timer restarted from zero on a new session
```

Screenshots: `proof/end-1-warning.png`, `end-2-ended.png`, `end-3-restarted.png`.

**Also fixed here:** the call used to *freeze* at the limit — `ended` was set but
never rendered. There is now an end panel (duration, `আবার কল করুন`,
`বন্ধ করুন`) that starts a genuinely new session with a clean transcript, and
the header freezes on the same second the panel reports.

---

## 5. Transcript layout jumping / not full-screen — FIXED

**Root cause.** The call screen was not a full-screen surface of its own, and the
transcript had no bottom anchor, so each new line pushed the content up and
reflowed the page.

**Files changed.** `src/components/chat/voice/VoiceCallScreen.tsx` —
`fixed inset-0` with `100dvh`; grid of
`[header shrink-0] [popup shrink-0] [transcript flex-1 min-h-0 overflow-y-auto]
[controls shrink-0 with env(safe-area-inset-bottom)]`; transcript content pushed
down with `mt-auto` and auto-scrolled to the newest line. Desktop is the same
screen as a centred 430 px column at **92dvh** (was `h-auto` → a short card).

**Proof (measured boxes, before/after several turns, 360×780).**

```
screen box   before {"x":0,"y":0,"w":360,"h":780}  after {"x":0,"y":0,"w":360,"h":780}
END button   before {"x":240,"y":668,"w":64,"h":64} after {"x":240,"y":668,"w":64,"h":64}
transcript   before {"h":563,"scrollH":563} after {"h":563,"scrollH":563}
header/controls stable: true
transcript scrolls inside its own box: true
1280 px: call column {"w":430,"left":425,"h":828}
```

Screenshots: `proof/call-360-30s.png`, `proof/layout-360-after.png`,
`proof/layout-1280.png`.

**Limitation, stated plainly:** the 360 px screenshots show two short turns. I
could not make the headless fake microphone produce a long utterance, so the
"long Bengali text" case is proven structurally (the transcript box is a fixed
563 px scroll container and the header/controls boxes are byte-identical before
and after) rather than by a screenshot of a 60-word reply.

---

## 6. Fixed / scripted replies — REMOVED (deterministic fallbacks only)

**Root cause.** Mid-flow replies were assembled from hard-coded strings, so the
assistant said the same thing regardless of what the caller said.

**Files changed.** `src/lib/voice/conversation.ts`.

**What is spoken now.** One LLM call per turn returns
`{ack, question, symptomSummary, speciality, location, budget, wantsFemaleDoctor, dialect}`.
The reply is `ack + question` — both model-written from the live context — and
the state machine only decides *which* step comes next. Model text is used only
when its script matches the caller's language.

**Grep evidence — every Bengali string that remains is one of three things:**

| Line | String | Why it stays |
|---|---|---|
| 647 | emergency line | safety/legal (allowed by the brief) |
| 557 | `ডাক্তারের তালিকা এখন লোড করা যাচ্ছে না…` | honest system error, never a fake answer |
| 919/920 | slot taken / booking failed | honest system error |
| 867 | `কোনটা পছন্দ হলো বুঝতে পারিনি…` | fallback **only** when the model's question is missing or in the wrong script |
| 390/393/428 | `কাছের ডাক্তার খুঁজে দেব?` / `নম্বরটা বলুন` | same: fallback branch of `ackInLang` + `scriptMatchesLang` |
| 447–463, 529 | doctor list lines | data-driven (real names, fees, places, slots) — not canned prose |

The greeting and the emergency line are the only fixed spoken lines that always
play, exactly as specified.

---

## 7. Health endpoint — the silent failures are now visible

`GET /api/ai/voice/health` (behind the flag, booleans and counts only):

**Healthy database (local PostgreSQL 18, real data):**
```json
{"dbReachable":true,"genderColumnExists":true,"doctorCount":166,
 "activeDoctorCount":166,"azureSpeechConfigured":true,"flagOn":true}
```
`doctorCount` (166) equals the count in the database — verified with `psql`.

**Database down (same build, dead `DATABASE_URL`):**
```json
{"dbReachable":false,"genderColumnExists":false,"doctorCount":0,
 "activeDoctorCount":0,"azureSpeechConfigured":true,"flagOn":true}
```

The endpoint distinguishes "unreachable" from "empty" — the exact confusion that
made this system look like a demo.

---

## 8. BLOCKED / not verified — stated plainly

1. **Production database (blocking the two production steps).**
   `oxpecker-pg-eastasia-26b.postgres.database.azure.com:5432` does not accept
   connections from this network — a TCP connect times out (not a credential
   error). Therefore, on **production**:
   - `manual_add_doctor_gender.sql` is **not applied** (file is ready and idempotent);
   - `prisma db seed` is **not run** (166 doctors seeded locally only);
   - the appointment row above is in the **local** database, not production.
   Fix: add this machine's/app's outbound IP to the Azure Postgres firewall, then
   run the two commands. Until then, production voice search will keep failing —
   but it will now fail **honestly** (503 + health `dbReachable:false`) instead of
   showing demo doctors.
2. **Production build not executed here.** `npx tsc --noEmit` passes clean and
   the app runs, but `next build` cannot complete in this sandbox — the sandbox
   denies `open('.next/trace')` with EPERM and blocks Next's cache cleanup. Not a
   code error; re-run `npm run build` on CI or a normal shell.
3. **Real human speech accuracy** — not measured. The pipeline test uses
   synthetic audio; Bangladeshi accents, Sylheti/Chittagonian dialect and
   telephone-quality audio still need consented recordings.
4. **Session state is still in-process memory.** A second app instance turns
   every other turn into a 410. Needs Redis (or single-instance pinning) before
   scaling. Out of scope for this pass.
5. **`express-as` is not available for Bengali voices** — measured, documented in
   code. Bengali naturalness comes from prosody, pauses and short sentences, not
   from style tags.

---

## 9. Files touched in this pass

| File | Change |
|---|---|
| `src/components/chat/voice/VoiceCallScreen.tsx` | timer rebuilt (one anchor, `[inCall]` deps, 250 ms), `mm:ss` in the popup, 150 s warning spoken once, end panel + restart, desktop full height, header freezes with the panel |
| `src/lib/voice/limits.ts` | 150 s / 180 s, one shared constant |
| `src/lib/voice/azure-speech.ts` | `-4%` / `+2%` prosody, `express-as` gated by a measured capability check |
| `src/lib/voice/conversation.ts` | strips bare URLs; speaks prices as Bengali numerals |
| `src/app/api/ai/voice/turn/route.ts` | honours `clientWarned150` (no double warning) |
| `src/app/api/doctors/search/route.ts` | (verified) no seed fallback, 503 + Bengali error |
| `src/lib/voice/doctor-search.ts` | (verified) DB only, throws instead of returning empty |
| `src/lib/voice/booking.ts` | (verified) real `appointment.create`, Serializable + retry |
| `prisma/migrations/manual_add_doctor_gender.sql`, `prisma/seed.ts` | ready, **not applied to production** |
| `proof-*.mjs`, `proof/*.png` | the reproducible evidence harness and screenshots |

## 10. How to reproduce the evidence

```bash
cd Frontend
npx tsc --noEmit                                   # clean
npx tsx src/lib/__tests__/voice-language.test.ts   # 52/52
npx tsx src/lib/__tests__/emergency-detector.test.ts # 19/19
# with a dev server on :3100 and a reachable DATABASE_URL:
npx tsx src/lib/__tests__/voice-pipeline.e2e.ts    # 22/22, books a real appointment
npx tsx proof-timer.mjs                            # timer proof + screenshots
npx tsx proof-layout.mjs                           # 360 px and desktop layout
npx tsx proof-end.mjs                              # warning → end → restart
```
