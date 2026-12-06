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
4. `POST /api/ai/voice/speak` and `GET /api/ai/voice/stream` → the TTS
   provider chain (`src/lib/voice/tts-provider.ts`): **Gemini TTS first**
   (natural Bengali voice, Google AI Studio free tier), then **Azure Neural
   TTS** (`bn-BD`) if it is configured, then the browser's own voice as the
   last resort. Greeting/closing lines are cached server-side per provider.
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
  logged to `AuditLog` (`action: "VOICE_SESSION"`) when a session ends. TTS
  characters are counted per provider, because the two engines are priced
  differently: Azure at its list rate, Gemini at **$0** on the free tier (no
  rate is invented for it — the real limit there is the quota).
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

## TTS providers

`TTS_PROVIDER` chooses the order. `gemini` (default) → Gemini first, then
Azure; `azure` → Azure only, exactly as before.

**Gemini TTS** (`src/lib/voice/gemini-speech.ts`) uses the Google AI Studio
free tier — no card and no Google Cloud billing account. It is **TTS only**;
speech-to-text stays on Azure Speech with the browser Web Speech fallback.

- `GEMINI_API_KEY` — **server-side only.** Never a `NEXT_PUBLIC_` variable,
  never in client code, never committed, never logged.
- `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-tts`) — measured 3.0–4.0 s
  per reply, against 10–42 s for `gemini-2.5-flash-preview-tts`.
- `GEMINI_TTS_VOICE_BN` (default `Kore`) — the approved voice.
- `GEMINI_TTS_STYLE` — optional style directive, **off by default**: the
  reply text must be spoken exactly, with nothing extra read aloud.
- `GEMINI_TTS_PREWARM` — off by default. Gemini costs nothing but enforces a
  quota, so a bulk pre-warm would burn a large share of it before the first
  real call.

**Behaviour under the free tier.** The quota is real and bursty (measured:
429 → 200 → 429 across calls 1.5 s apart). A 429 is retried **once** after a
short wait, because the next request usually succeeds; if it fails again the
provider cools down for 10 s and the reply is spoken by **Azure** instead.
The caller always hears a voice — never silence, never a raw provider error.
If no key is set the provider disables itself (one warning) and the chain
shortens to Azure, then to the browser voice.

**Audio format.** Gemini answers with a complete WAV file (PCM S16LE, 24 kHz,
mono, with a C2PA provenance chunk); some models answer with raw PCM, which
is wrapped in a WAV header. The reply is delivered as ONE WAV per reply
rather than chunked like Azure's MP3, because WAV files do not concatenate
the way MP3 frames do — and because Gemini's latency barely depends on the
text length, so one call beats one call per sentence.

Patients are always free — there is no payment step anywhere in this flow.
