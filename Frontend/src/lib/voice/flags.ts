/**
 * Voice Assistant feature flag.
 *
 * The whole voice feature ships behind this flag. With it OFF the site must be
 * pixel- and behaviour-identical to before the feature existed:
 *  - Server code checks `VOICE_ASSISTANT_ENABLED`.
 *  - Client components check `NEXT_PUBLIC_VOICE_ASSISTANT_ENABLED`
 *    (Next.js only inlines NEXT_PUBLIC_* variables into the browser bundle).
 * Set BOTH to "true" to enable the feature. Default is OFF.
 */
export function isVoiceAssistantEnabled(): boolean {
  return (
    process.env.VOICE_ASSISTANT_ENABLED === "true" ||
    process.env.NEXT_PUBLIC_VOICE_ASSISTANT_ENABLED === "true"
  );
}
