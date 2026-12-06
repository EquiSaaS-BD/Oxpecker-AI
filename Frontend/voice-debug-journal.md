# Oxpecker AI — Voice Debug Journal (v4 round)

Branch: `fix/voice-debug-v4` · All times local (Asia/Dhaka, approx.)

## Pre-existing state (from earlier in this round)

- **Live site serves an OLD build.** `https://oxpecker.equisaas-bd.com/api/ai/voice/health` → 404; voice flag OFF live. Defects 1–3 reported against the live site are therefore partly a deployment problem; this branch fixes the code regardless.
- **Defect 1 reproduced by direct API call:** `GEMINI_TTS_MODEL=gemini-3.8-flash-tts` → HTTP **429 quota exceeded** on the owner's key. Model availability probed: `gemini-2.5-flash-preview-tts` 200 OK (PCM audio), `gemini-2.5-pro-preview-tts` 429, `gemini-3.1-flash-tts-preview` present, `gemini-3.8-flash-tts` 429, `gemini-3.8-flash-lite-tts` present.
- **Voice name was never the bug:** running code resolved `GEMINI_TTS_VOICE_BN=Kore` correctly; the model call failed and the chain fell to Azure (observed `X-Tts-Provider: azure` on `/speak`).
- **Defects 2+3:** repo-wide search found **no `/voice-call` route and no popup component** — the v3 UI never existed in the codebase; all entry points linked `/chat?voice=1` (same-tab v2 modal). Not a stale-build ghost.
- **Earlier A/B proof (passed this round, before quota exhaustion):** `proof-ab-voice.mjs` → (a) direct Gemini via fallback model 200 PCM, (b) app `/speak` `status=200 provider=gemini` audio/wav. Files in `Frontend/proof/`.

## This session's entries

1. **Wrote `VoicePopup.tsx`** — glassmorphism popup, pointer-event drag (mouse+touch), corner resize, sessionStorage rect (`oxpecker_voice_popup_rect`), viewport clamp, text-free (waveform + shared timer + icons only).
2. **Added `variant="page"` to `VoiceCallScreen`** — full-page layout (identity + header timer / status / transcript zone / controls) reusing the existing state machine, timers and audio pipeline; modal variant untouched (flag-OFF and chat regressions impossible by construction).
3. **Created `/voice-call` route** (`src/app/(app)/voice-call/page.tsx`): flag-gated, auto-starts the call on mount, slip card after a voice booking, `window.close()` with friendly fallback end-state.
4. **Rewired entry points** — layout mobile pill + 2xl pill + mega-menu pill → plain `<a href="/voice-call" target="_blank" rel="noopener">`; chat smart button → `window.open("/voice-call", "_blank", "noopener")` synchronously inside `onClick` (user-activation safe, popup-blocker proof). `/chat?voice=1` effect → `window.location.replace("/voice-call")`.
5. **Removed obsolete v2 glue** — `VoiceCallScreen` modal mount, `voiceOpen`/`voiceSlip` state, slip banner from chat page; unused `onStartVoiceCall` prop from `ChatInput`; `isSpecialRoute` now includes `/voice-call`.
6. **Verification:** `tsc --noEmit` 0 errors; eslint 0 errors (3 pre-existing warnings in VoiceCallScreen); `npm test` → **69 + 23 passed** (one unit test updated: the 429 retry test now asserts the new retry+model-fallback call count of 3 — deliberate contract change, not a weakened assertion); `/voice-call` → 200; `/api/ai/voice/health` → 200 with the v4 JSON.
7. **A/B re-run attempt blocked:** Gemini key now 429 on ALL models (per-day quota exhausted by today's testing — e2e, proofs, unit-adjacent calls). Observed in dev-server logs: `rate limited (429) on all models (gemini-3.8-flash-tts, gemini-2.5-flash-preview-tts)`. The app degraded to Azure **loudly** (warn log + health `lastFallback:"gemini"`, `lastCallProvider:"azure"`) — this is the designed behaviour, not the silent browser-voice fallback.
8. **Test-order artifact found and fixed:** the A/B script's direct call consumed the per-minute quota, so the app call seconds later always 429'd → looked like a chain bug. Added a 65 s wait between (a) and (b) in `proof-ab-voice.mjs`.
9. **Azure Postgres unreachable from this machine** (raw TCP to `oxpecker-pg-eastasia-26b.postgres.database.azure.com:5432` fails; prisma: `Can't reach database server`). Health endpoint honestly reports `dbReachable:false, doctorCount:0`. Not caused by this branch — environment/firewall. Real-DB booking test therefore NOT RUN here.
10. **Committed `97b212e`, pushed `fix/voice-debug-v4` to Rafin010/Oxpecker-AI, opened PR #3** (base `main`, not merged).

## Open items for the owner

- Re-run `npx tsx proof-ab-voice.mjs` after the Gemini daily quota resets (probe first with `npx tsx proof-quota-probe.mjs`).
- Run the human acceptance scripts (one-click cold start, popup drag/resize, dual-timer recording) on desktop Chrome + 360px mobile.
- Deploy this branch live and set the Azure App Service env vars listed in the report — the live site still runs the old build.
