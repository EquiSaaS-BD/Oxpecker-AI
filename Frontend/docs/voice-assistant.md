# Voice Assistant (ভয়েস সহকারী) — how it works

A call-like, voice-first assistant for patients who cannot read or type:
tap the green call button, speak in any Bengali dialect, get matched to a
real doctor, confirm by voice, and receive a printable appointment slip.

**Status:** shipped behind a feature flag, **default OFF**. With the flag
off the site is pixel- and behaviour-identical to before.

## Enable / disable

Set BOTH variables and redeploy (see `Frontend/.env.example`):

- `VOICE_ASSISTANT_ENABLED=true` (server)
- `NEXT_PUBLIC_VOICE_ASSISTANT_ENABLED=true` (client UI)

Disable by setting either back to `false`.

## Pipeline

1. Client (`src/components/chat/voice/VoiceCallScreen.tsx`): MediaRecorder
   captures one utterance at a time (Opus/WebM, ≤16 kbps target).
2. `POST /api/ai/voice/transcribe` → Azure Speech STT (`bn-BD`). Raw audio
   is processed in memory and discarded — never stored.
3. `POST /api/ai/voice/turn` → state machine (`src/lib/voice/conversation.ts`):
   the existing emergency detector runs first on every transcript; then an
   LLM extraction (existing Azure OpenAI deployment, GPT-5-mini) turns the
   dialect speech into structured meaning; deterministic code asks ≤3
   follow-ups, confirms a summary, searches doctors, and books ONLY after a
   clear spoken "yes".
4. `POST /api/ai/voice/speak` → Azure Neural TTS (`bn-BD`). Greeting/closing
   lines are cached server-side.
5. Doctor data comes ONLY from the database via
   `src/lib/voice/doctor-search.ts` (same Prisma query as
   `GET /api/doctors/search`) with deterministic ranking: specialty →
   preferences (female doctor, budget) → distance → lowest fee → earliest
   slot. Nothing is ever invented; if no doctor matches, the assistant
   says so. Doctors are tagged for the female-doctor preference via the
   nullable `Doctor.gender` field ("female"/"male"/null = not tagged).
6. Booking: `src/lib/voice/booking.ts` writes to the existing `Appointment`
   model with `source: "voice"`. The slip renders at `/voice-slip/[id]`
   and immediately after the call on the chat screen.

## Cost controls (src/lib/voice/limits.ts)

- 180s max session (spoken warning at 150s), max 8 user turns, ~250 output
  tokens/reply, spoken replies ≤50 words.
- 1 active session per user; caps: 10 sessions/day per user, 30/day per IP,
  global daily cap and a daily estimated-cost ceiling (all env-configurable).
- Timeouts (STT/LLM/TTS) with at most 1 retry. Red-flag symptoms bypass all
  limits and immediately direct the caller to the nearest hospital / 999.
- Per-session usage (STT seconds, LLM tokens, TTS chars, estimated cost) is
  logged to `AuditLog` (`action: "VOICE_SESSION"`) when a session ends.
- Transcripts are stored ONLY when the caller consents AND
  `VOICE_STORE_TRANSCRIPTS=true`; retention target: delete after 30 days
  unless attached to a completed booking (operational task — review the
  AuditLog rows monthly).

## Required Azure setup

- An Azure Speech resource in a region offering `bn-BD` STT and a `bn-BD`
  neural TTS voice. Set `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`,
  `AZURE_TTS_VOICE_BN` (default `bn-BD-NabanitaNeural`).
- If the Speech keys are absent, session start fails gracefully with a
  Bengali message and the caller is directed to text chat. Nothing breaks.
- Run the Prisma migration `20261205120000_doctor_gender` and backfill
  `Doctor.gender` for the female-doctor preference to return matches.

Patients are always free — there is no payment step anywhere in this flow.
