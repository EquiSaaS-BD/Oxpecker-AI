/**
 * Fixed call-control lines, shared by the server (pre-warmed Azure TTS cache)
 * and the client (browser-TTS fallback, on-screen captions).
 * Every line exists in Bengali and English so the spoken output matches the
 * caller's language.
 */
export type Line = { bn: string; en: string };

export const VOICE_LINES = {
  cantHear: {
    bn: "ঠিকমতো শুনতে পাইনি। একটু জোরে আবার বলবেন?",
    en: "I could not hear you clearly. Could you say that again a little louder?",
  },
  stillNothing: {
    bn: "আবার ঠিকমতো শুনতে পাইনি। মাইক্রোফোনের কাছে এসে ধীরে বলবেন, অথবা নিচে চ্যাটে লিখে জানাতে পারেন।",
    en: "I still could not hear you. Please speak slowly close to the microphone, or type in the chat below.",
  },
  connectionProblem: {
    bn: "সংযোগে একটু সমস্যা হয়েছে। আবার বলুন, আমি শুনছি।",
    en: "There was a connection problem. Please say that again — I am listening.",
  },
  stillHere: {
    bn: "আমি এখানে আছি। প্রস্তুত হলে বলুন।",
    en: "I am here whenever you are ready.",
  },
  offline: {
    bn: "ইন্টারনেট সংযোগ চলে গেছে। সংযোগ ফিরলে আমি আবার শুনছি।",
    en: "Your internet connection dropped. I will keep listening as soon as it is back.",
  },
  sessionEnded: {
    bn: "এই কলটি শেষ হয়ে গেছে। আবার কল করলে আমি এখানে থাকব।",
    en: "This call has ended. Call again whenever you need help.",
  },
  /** Shown on screen when NO audio path is available (never spoken). */
  audioUnavailable: {
    bn: "শব্দ এখন শোনানো যাচ্ছে না। নিচের লেখাটি পড়ুন, অথবা চ্যাটে লিখে কথা বলুন।",
    en: "Audio is not available right now. Please read the text below, or type in the chat.",
  },
  /** This browser's audio could not be converted on the device (415). */
  audioFormatUnsupported: {
    bn: "এই ব্রাউজারের অডিও রূপান্তর করা যায়নি।",
    en: "This browser's audio could not be converted on your device.",
  },
} satisfies Record<string, Line>;

export const VOICE_CLOSING: Line = {
  bn: "ধন্যবাদ। যত্ন নিন। আবার দরকার হলে কল করবেন।",
  en: "Thank you. Take care, and call again whenever you need help.",
};

export const VOICE_TIME_UP: Line = {
  bn: "আমাদের সময় শেষ হয়ে এসেছে, তাই আজ এখানেই শেষ করছি।",
  en: "We are out of time for this call, so let's wrap up here.",
};

export const VOICE_TIME_WARNING: Line = {
  bn: "আমাদের হাতে আর অল্প সময় আছে।",
  en: "We have just a little time left.",
};

export const VOICE_SAFETY_LINE: Line = {
  bn: "এই সহকারী ডাক্তার নয় — জরুরি অবস্থায় সরাসরি হাসপাতালে যান বা ৯৯৯-এ কল করুন।",
  en: "This assistant is not a doctor — in an emergency go straight to a hospital or call 999.",
};

/**
 * Spoken when a search or a booking is taking longer than ~2.5 s, so the line
 * is never silent while the system works. Short on purpose: it must not delay
 * or replace the real answer.
 */
export const VOICE_WORKING: Line = {
  bn: "একটু দেখছি…",
  en: "Let me check…",
};

/** On-screen status while the microphone is muted (never spoken). */
export const VOICE_MUTED: Line = {
  bn: "মিউট করা আছে",
  en: "muted",
};

/** Every fixed line, for cache pre-warming (both languages). */
export function allVoiceLines(): string[] {
  const out: string[] = [];
  for (const v of Object.values(VOICE_LINES)) out.push(v.bn, v.en);
  out.push(VOICE_CLOSING.bn, VOICE_CLOSING.en, VOICE_TIME_UP.bn, VOICE_TIME_UP.en);
  out.push(VOICE_WORKING.bn, VOICE_WORKING.en);
  return out;
}
