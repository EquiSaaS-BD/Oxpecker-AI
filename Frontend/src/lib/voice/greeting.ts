/**
 * Context-aware greeting — a PURE function so it is unit-testable.
 *
 * There is NO single fixed greeting. What the caller hears depends on:
 *   1. A recent call's unfinished problem → offer to continue it (no greeting).
 *   2. Re-opened within the last few minutes → a minimal "yes, go ahead".
 *   3. Used voice before → one of several "welcome back" lines (rotated, so it
 *      is never the same sentence twice in a row).
 *   4. First time → a short welcome that says plainly what the assistant is.
 * Reconnects, audio recovery and network blips never trigger a greeting.
 */
import type { VoiceLang } from "./session-store";

export interface GreetingContext {
  /** Logged-in patient's display name (null when unknown). */
  patientName: string | null;
  /** Server memory: number of earlier calls by this caller. */
  serverSessionsBefore: number;
  /** Client memory: the browser has opened voice before (survives server restarts). */
  clientSeenBefore: boolean;
  /** Milliseconds since the previous call started (null when none). */
  sincePreviousMs: number | null;
  /** Language of the previous call. */
  previousLang: VoiceLang | null;
  /** Previous call's unfinished problem (null when none / none recent). */
  carryOverSummary: string | null;
  previousSpeciality: string | null;
  /** The previous call ended in a completed booking (nothing to continue). */
  previousBooked: boolean;
  /** Milliseconds that count as "re-opened recently". */
  reopenWindowMs: number;
}

export interface Greeting {
  text: string;
  lang: VoiceLang;
  /** True when the previous problem is offered for continuation. */
  carriesOver: boolean;
  kind: "first" | "returning" | "reopened" | "continue";
}

/** A plausible first name: one word, letters only, not too long. */
export function cleanFirstName(name: string | null): string | null {
  if (!name) return null;
  const first = name.trim().split(/\s+/)[0] || "";
  const ok = first.length <= 18 && /^[\u0980-\u09FF\p{L}.'-]+$/u.test(first) && /\p{L}/u.test(first);
  return ok ? first : null;
}

const RETURNING_BN = [
  (n: string) => `ওয়েলকাম ব্যাক${n}! আজ কী নিয়ে কথা বলতে চান?`,
  (n: string) => `আবার স্বাগতম${n}। আজ কী জানতে চান?`,
  (n: string) => `ওয়েলকাম ব্যাক${n}। বলুন, আজ কী সাহায্য লাগবে?`,
];
const RETURNING_EN = [
  (n: string) => `Welcome back${n}! What would you like help with today?`,
  (n: string) => `Good to hear from you${n}. What can I help with?`,
  (n: string) => `Welcome back${n}. What would you like to talk about today?`,
];
const REOPENED_BN = ["জি, বলুন।", "হ্যাঁ, শুনছি।", "বলুন, আমি শুনছি।"];
const REOPENED_EN = ["Yes, go ahead.", "I'm listening.", "Yes, I'm here."];

function nameSuffix(first: string | null, en: boolean): string {
  return first ? (en ? `, ${first}` : ` ${first}`) : "";
}

/** Shorten a carried-over summary so the greeting stays brief. */
function brief(summary: string, maxWords = 12): string {
  const s = summary.replace(/\s+/g, " ").trim();
  const words = s.split(" ");
  if (words.length <= maxWords) return s.replace(/[।.?!,]+$/, "");
  return words.slice(0, maxWords).join(" ") + "…";
}

/**
 * A carried-over summary must be in the language of the greeting, otherwise the
 * caller hears a Bengali sentence quoting an English fragment (and the TTS voice
 * picks the wrong language for half of it).
 */
function sameScript(text: string, lang: VoiceLang): boolean {
  const bn = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (bn === 0 && latin === 0) return false;
  return lang === "bn" ? bn >= latin : latin >= bn;
}

export function buildGreeting(ctx: GreetingContext): Greeting {
  const first = cleanFirstName(ctx.patientName);
  const lang: VoiceLang = ctx.previousLang === "en" ? "en" : "bn";
  const en = lang === "en";
  const recent = ctx.sincePreviousMs != null && ctx.sincePreviousMs <= ctx.reopenWindowMs;

  // 1) Continue an unfinished, recent conversation.
  if (recent && ctx.carryOverSummary && !ctx.previousBooked && sameScript(ctx.carryOverSummary, lang)) {
    const s = brief(ctx.carryOverSummary);
    return {
      lang,
      carriesOver: true,
      kind: "continue",
      text: en
        ? `Earlier you mentioned ${s}. Would you like to continue with that, or talk about something else?`
        : `আগে আপনি ${s} নিয়ে বলেছিলেন। সেটা নিয়েই কথা চালাবেন, নাকি অন্য কিছু?`,
    };
  }

  // 2) Re-opened quickly: no greeting at all.
  if (recent) {
    const i = ctx.serverSessionsBefore % REOPENED_BN.length;
    return { lang, carriesOver: false, kind: "reopened", text: en ? REOPENED_EN[i] : REOPENED_BN[i] };
  }

  // 3) Returning caller: rotated welcome-back line.
  const returning = ctx.serverSessionsBefore > 0 || ctx.clientSeenBefore;
  if (returning) {
    const i = Math.max(ctx.serverSessionsBefore, 1) % RETURNING_BN.length;
    const n = nameSuffix(first, en);
    return { lang, carriesOver: false, kind: "returning", text: en ? RETURNING_EN[i](n) : RETURNING_BN[i](n) };
  }

  // 4) First time.
  return {
    lang,
    carriesOver: false,
    kind: "first",
    text: en
      ? "Assalamu Alaikum! I'm the Oxpecker voice assistant. I'm not a doctor, but I can help you find the right one. How can I help you today?"
      : "আসসালামু আলাইকুম! আমি Oxpecker-এর ভয়েস সহকারী। আমি ডাক্তার নয়, তবে সঠিক ডাক্তারের কাছে পৌঁছাতে সাহায্য করতে পারি। বলুন, কী নিয়ে সাহায্য লাগবে?",
  };
}

/** All greeting variants (both languages) for TTS cache pre-warming. */
export function allGreetingVariants(): string[] {
  const base: GreetingContext = {
    patientName: null,
    serverSessionsBefore: 0,
    clientSeenBefore: false,
    sincePreviousMs: null,
    previousLang: null,
    carryOverSummary: null,
    previousSpeciality: null,
    previousBooked: false,
    reopenWindowMs: 600_000,
  };
  const out: string[] = [];
  for (const previousLang of ["bn", "en"] as const) {
    for (let k = 0; k < 3; k++) {
      out.push(
        buildGreeting({ ...base, previousLang, serverSessionsBefore: k + 1, clientSeenBefore: true }).text,
        buildGreeting({ ...base, previousLang, serverSessionsBefore: k + 1, sincePreviousMs: 1000 }).text
      );
    }
    out.push(buildGreeting({ ...base, previousLang }).text);
  }
  return Array.from(new Set(out));
}
