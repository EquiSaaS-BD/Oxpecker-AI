# Voice production v5 reproduction log

## Environment captured before implementation

- Workspace: `E:\Oxpecker-AI-main\Oxpecker-AI-main`.
- Local UI: Chrome, logged in as Md. IA, `http://localhost:3000/chat`, desktop viewport screenshot approximately 1536×816.
- Branch: `fix/voice-production-v5`, based on local `main` plus the existing v2/v4 voice baseline commits.
- Server state: voice health returned HTTP 200 earlier in the session, but a subsequent health request timed out. Health reported the Gemini and Azure feature flags configured, database unreachable, and build commit unknown. Public health path is 404 and public root is a not-found page. Environment secret values are intentionally omitted.
- Evidence: initial Chrome screenshot in the task tool trace shows the `/chat` UI, its header `কল করুন` pill, and smart-input call button. The accessibility tree reports the header pill as an anchor to `http://localhost:3000/voice-call`. No call click was made because browser automation could not refresh the Chrome state after capture.

## Reproduction scripts and initial observations

### 1. Call leaves the chat page

1. On desktop Chrome, sign in and open `/chat`; record the current URL and enter an unsent draft.
2. Click the header `কল করুন` pill, then repeat with the smart-input call button.
3. Record URL, tab count, chat draft, and call session request in the Network panel.
4. Repeat at a 360px mobile viewport and with the mobile header pill.

Observed before code changes: the header element is an `<a href="/voice-call" target="_blank">`, confirmed by the accessibility tree. The smart-input handler calls `window.open("/voice-call", "_blank", ...)`. Mobile click, draft preservation, and session behavior were not captured.

### 2. Call controls look 3D

1. At desktop and 360px mobile, open the call UI.
2. Capture default and hover states for call, mute, speaker, and end-call controls.
3. Inspect computed shadows, gradients, borders, radii, and touch-target dimensions.

Observed in source before code changes: popup controls include shadows and active scaling (`VoicePopup.tsx`); screenshot-level call-control state was not captured.

### 3. Popup glass, movement, and resizing

1. At desktop, open the call UI and inspect the popup for text and visual effects.
2. Drag its top area to three viewport positions with mouse, then touch emulation.
3. Resize via the bottom-right handle to minimum and maximum sizes; check waveform/control overlap.
4. Resize/reload and verify page-session persistence.

Observed in source before code changes: `VoicePopup.tsx` has pointer drag/resize and session storage, but its minimum is 190×120 (below the requested 260×180), its whole surface starts dragging, and its box shadow includes an inset highlight. Runtime movement/overflow was not captured.

### 4. Natural voice/provider path

1. Start a real call with Network and server logs open.
2. Capture `/speak` request/response status, content type, response provider header, and provider log code.
3. Compare health before and after speaking; check the exact configured voice and provider.
4. Generate the specified greeting directly with the selected provider and through `/speak`; save both audio files and compare.
5. Search all TTS call sites and cache keys, including the streaming endpoint.

Observed before code changes: `/speak` returns `fallback: "browser-tts"` when no server provider works, and the client has a browser `speechSynthesis` path. Prior branch journal records Gemini HTTP 429 and Azure fallback, but that is historical evidence; no provider request was captured in this v5 run. Current live health is unstable/timed out, so no current A/B audio claim is made.

### 5. Session and real booking

1. Open the call and verify session POST occurs without a second start tap and that greeting audio starts.
2. Interrupt speech, wait through a 1.5–2s silence, hang up, then inspect tracks, timers, and `/end` request.
3. Use synthetic test speech through doctor suggestion and explicit confirmation; inspect DB row and slip.
4. Test provider/network failure and session limit.

Observed before code changes: code starts on `open`; booking route requires `confirmed: true` and confirm stage. This run did not complete a call or booking. The local health endpoint reported DB unreachable; do not create production bookings as test data.

### 6. Bengali dialect mirroring

1. Make one standard Bengali call and one regional Bengali call with synthetic test utterances.
2. Save each user transcript, generated reply, and spoken audio; verify exact facts and gentle register matching.

Observed before code changes: `conversation.ts` passes detected dialect and history to the LLM; the dialect tests exist, but no two-call audio proof was captured in this run.

### 7. Production polish and UX

1. Open chat with voice flag ON and OFF; compare normal text chat and hidden voice controls.
2. At 360px, test mic denied, provider failure, network drop/reconnect, and end-call reachability.
3. Use throttled mid-range mobile/3G settings to record first audio latency and layout stability.

Observed before code changes: no throttled mobile run was captured. The public deployment is currently not serving the health route; mobile network, reconnect, and flag-OFF behavior remain unverified.

## Gate status

The reproduction procedures and the source/UI observations above exist before implementation. The requested desktop/mobile recordings, live provider A/B audio, real-DB booking, and full acceptance screenshots are blocked/unverified in this environment and must not be reported as passes.
