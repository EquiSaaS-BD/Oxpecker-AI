export const OPEN_VOICE_CALL_EVENT = "oxpecker:open-voice-call";

export function requestVoiceCallOpen(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OPEN_VOICE_CALL_EVENT));
  }
}
