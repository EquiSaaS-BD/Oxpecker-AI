/**
 * Voice conversation — a conversational brain on top of a deterministic spine.
 *
 * What the LLM does (ONE call per turn): understand the caller (any Bengali
 * dialect, English or mixed), acknowledge what they said warmly, give at most
 * one piece of SAFE general health information, and draft the next short
 * question. This is what makes it feel like a conversation.
 *
 * What code keeps control of (never the model):
 *   - the emergency detector runs FIRST on every transcript;
 *   - doctor names, hospitals, fees and times come ONLY from doctor-search.ts;
 *   - a booking is created ONLY after a clear spoken "yes" at the confirm step;
 *   - the assistant never diagnoses (the shared diagnosis-claim rules are applied
 *     to every spoken line, model-written or not).
 *
 * Flow: context-aware greeting → problem → follow-up questions (as many as the
 * conversation needs, max 3) → "shall I find a doctor?" → location → up to 3
 * real doctors (the caller may ask about fee / place / time / "other doctors")
 * → spoken booking confirmation → booking + slip.
 */
import { detectEmergency } from "@/lib/ai/emergency-detector";
import { applyDiagnosticClaimRules } from "@/lib/ai-safety-guard";
import { clampSpokenReply, VOICE_LIMITS } from "./limits";
import { searchDoctorsForVoice, type VoiceDoctor } from "./doctor-search";
import { createVoiceBooking, type VoiceSlip } from "./booking";
import { elapsedSeconds, endVoiceSession, type VoiceLang, type VoiceSession } from "./session-store";
import { askBrainJson, type BrainMessage } from "./brain";
import { detectDialect, dialectPrompt, regionFromPlace, type DialectRegion } from "./dialect";
import { VOICE_CLOSING, VOICE_LINES, VOICE_TIME_UP, VOICE_TIME_WARNING, type Line } from "./phrases";
import type { SessionUser } from "@/lib/server-auth";

// ---------------------------------------------------------------------------
// Language + text helpers (pure, unit-tested)
// ---------------------------------------------------------------------------

export function dominantEnglish(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const bengali = (text.match(/[\u0980-\u09FF]/g) || []).length;
  return latin > bengali * 2 && latin >= 6;
}

/**
 * Romanised Bengali ("amar matha betha korche") is written in Latin letters but
 * is not English. Recognising it matters: a Bangladeshi caller who types or says
 * Banglish should be answered in Bengali, not switched into English.
 */
const BANGLISH_WORDS =
  /^(amar|ami|apnar|apni|tumi|tui|ki|keno|kemon|kore|korche|korbo|korte|korben|koro|hobe|hoy|hoyeche|hoye|ache|achhe|nei|nai|betha|batha|byatha|matha|mathar|pet|pete|buke|buk|daktar|doktar|kalke|ajke|ekhon|onek|khub|bhalo|valo|lagche|lagbe|bolen|bolun|sunte|shunte|dorkar|chai|parchi|parbo|kotha|din|ghonta|bochor|mas|sokale|bikale|taratari)$/;

export function looksBanglish(text: string): boolean {
  const words = text.toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  return words.filter((w) => BANGLISH_WORDS.test(w)).length >= 2;
}

/** Reply language: from the recogniser when known, else from the script used. */
export function setLanguage(session: VoiceSession, text: string, detected?: "bn" | "en"): void {
  if (detected === "bn") {
    session.lang = "bn";
  } else if (looksBanglish(text)) {
    session.lang = "bn";
  } else if (detected === "en") {
    session.lang = "en";
  } else if (dominantEnglish(text)) {
    session.lang = "en";
  } else if (/[\u0980-\u09FF]/.test(text)) {
    session.lang = "bn";
  }
}

function L(session: VoiceSession, line: Line): string {
  return session.lang === "en" ? line.en : line.bn;
}

const BN_DIGITS: Record<string, string> = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
export function normalizeDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

/**
 * Scripts the bn-BD / en-US voices cannot pronounce (Devanagari, Arabic,
 * Tamil, Telugu, Kannada, Malayalam, Sinhala, Thai, CJK, Hangul).
 *
 * REGRESSION GUARD: Bengali is U+0980–U+09FF and MUST NOT be in this class.
 * An earlier range `\u0900-\u10FF` covered Bengali too, so every Bengali reply
 * was stripped down to bare punctuation before it was spoken.
 */
const UNSPEAKABLE_SCRIPT =
  /[\u0600-\u06FF\u0750-\u077F\u0800-\u08FF\u0900-\u0963\u0970-\u097F\u0A00-\u0DFF\u0E00-\u0E7F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

/** Text that can actually be spoken: at least one letter or digit. */
const SPEAKABLE_CONTENT = /[\p{L}\p{N}]/u;

/**
 * Make any line safe and speakable: drop markdown / emoji, drop unpronounceable
 * scripts, apply the platform's diagnosis-claim rules, keep it short.
 * Pure — used on model-written text AND on deterministic lines alike.
 * Pass `clamp: false` when the caller controls length itself (see fitSpoken).
 */
export function sanitizeSpokenReply(text: string, opts: { clamp?: boolean } = {}): string {
  let t = String(text || "");
  t = t.replace(/```[a-z]*/gi, " ").replace(/`([^`]*)`/g, "$1");
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  // A URL read aloud is unusable ("h-t-t-p-s colon slash slash…") and is never
  // something the caller needs spoken — the slip carries it on screen.
  t = t.replace(/\bhttps?:\/\/\S+/gi, " ").replace(/\bwww\.\S+/gi, " ");
  t = t.replace(/^ {0,3}#{1,6}\s+/gm, "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1$2");
  t = t.replace(/^\s*(?:[-*•·–—]+|\d{1,2}[.)])\s+/gm, "");
  t = t.replace(/\p{Extended_Pictographic}|[\uFE0E\uFE0F\u2600-\u27BF]/gu, "");
  // ZWJ (U+200D) is left alone: Bengali conjuncts such as র্য need it.
  const beforeScriptFilter = t;
  t = t.replace(UNSPEAKABLE_SCRIPT, "");
  // Safety net: a script filter must never turn a spoken line into silence.
  if (!SPEAKABLE_CONTENT.test(t) && SPEAKABLE_CONTENT.test(beforeScriptFilter)) {
    t = beforeScriptFilter;
  }
  t = applyDiagnosticClaimRules(t).text;
  t = t.replace(/\s+/g, " ").replace(/\s+([,।?%!;:])/g, "$1").trim();
  // A Bengali sentence with ASCII digits ("ফি 500 টাকা") is read out with the
  // wrong number words. Bengali numerals are what the voice pronounces
  // naturally, so convert only when the line is Bengali-dominant.
  if (isBengaliDominant(t)) t = t.replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[Number(d)]);
  return opts.clamp === false ? t : clampSpokenReply(t);
}

/** More Bengali letters than Latin ones — i.e. the line is being spoken in Bengali. */
function isBengaliDominant(s: string): boolean {
  const bn = (s.match(/[\u0980-\u09FF]/g) || []).length;
  const en = (s.match(/[A-Za-z]/g) || []).length;
  return bn > en;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/**
 * Build a spoken line under the word cap WITHOUT ever losing the essential
 * part. Optional parts are included only while the budget allows; `required`
 * (e.g. the doctor's name and "shall I book it?") is always spoken in full.
 * The old code clamped the whole line, so a long hospital name could cut off
 * the closing question and the caller never heard what they were asked.
 */
export function fitSpoken(optional: string[], required: string, maxWords = VOICE_LIMITS.maxReplyWords): string {
  const out: string[] = [];
  let used = wordCount(required);
  for (const part of optional) {
    const n = wordCount(part);
    // Stop at the first part that does not fit, to keep sentences in order.
    if (used + n > maxWords) break;
    out.push(part);
    used += n;
  }
  return sanitizeSpokenReply(`${out.join(" ")} ${required}`.trim(), { clamp: false });
}

/** First sentence only, capped — keeps a brain acknowledgement to one line. */
export function firstSentence(text: string, maxWords = 24): string {
  const clean = sanitizeSpokenReply(text);
  const m = clean.match(/^.*?[।.?!](?=\s|$)/);
  const s = (m ? m[0] : clean).trim();
  const words = s.split(" ").filter(Boolean);
  return words.length > maxWords ? words.slice(0, maxWords).join(" ") : s;
}

export function isYes(text: string): boolean {
  const t = normalizeDigits(text).toLowerCase().trim();
  return /^(হ্যাঁ|হুম|হুঁ|হে|জি|জ্বি|yes|yeah|yep|sure|ok|okay|আচ্ছা ঠিক আছে|ঠিক আছে|করুন|করো|দিন|দাও|বুক করুন|বুক করে দিন|বুক করে দাও|হ্যাঁ করুন|হ্যাঁ দিন)/.test(t);
}
export function isNo(text: string): boolean {
  const t = text.toLowerCase().trim();
  return /^(না|নাহ|no|nope|থাক|লাগবে না|বুক করব না|করতে চাই না)/.test(t);
}

/**
 * A booking is irreversible, so a bare grunt ("হুম", "আচ্ছা", "ok") is NOT
 * enough — it must carry an explicit word. "হ্যাঁ", "জি", "yes", "বুক করে দিন"
 * all qualify; "হুম" alone asks once more.
 */
const STRONG_YES = /(হ্যাঁ|জি|জ্বি|yes|yeah|yep|বুক কর|করে দিন|করুন|দিন|দাও)/;
export function isStrongYes(text: string): boolean {
  return isYes(text) && STRONG_YES.test(normalizeDigits(text).toLowerCase());
}

/**
 * "End the call" intent. Strong phrases count at any length; a bare
 * "thanks"/"থাক" only counts in a very short message, so
 * "ধন্যবাদ, আমার মাথা ব্যথা করছে" does NOT hang up on the caller.
 */
export function wantsEndCall(text: string): boolean {
  const t = normalizeDigits(text).toLowerCase().replace(/[।.!?,]/g, " ").replace(/\s+/g, " ").trim();
  if (/(বন্ধ কর|কল শেষ|শেষ কর|আর দরকার নেই|কিছুই লাগবে না|কিছু লাগবে না|goodbye|\bbye\b|cancel|end (the )?call|stop (the )?call|that'?s all|no need|থাক (ভালো|অনেক|হয়েছে|তাহলে))/.test(t)) {
    return true;
  }
  const words = t.split(" ");
  return words.length <= 3 && /^(ধন্যবাদ|thanks|thank you|থাক|দরকার নেই)/.test(t);
}

const RE_REPEAT = /(আবার বল|আরেকবার বল|repeat|say that again|come again|কী বললে|কি বললে)/i;
export function wantsRepeat(text: string): boolean {
  return RE_REPEAT.test(text.normalize("NFC"));
}

const CHOICE_WORDS: string[][] = [
  ["প্রথম", "first", "1", "এক", "one", "১ম", "1st", "একনম্বর", "1no"],
  ["দ্বিতীয়", "দ্বিতীয়", "second", "2", "দুই", "two", "২য়", "2nd", "দুইনম্বর", "2no"],
  ["তৃতীয়", "তৃতীয়", "third", "3", "তিন", "three", "৩য়", "3rd", "তিননম্বর", "3no"],
];
/** Words that mark a genuine choice ("number", "doctor", "option"…). */
const CHOICE_MARKER = /^(নম্বর|জন|ডাক্তার|doctor|doctors|number|option|no)/;

/**
 * A spoken choice. Only in a SHORT message, so "2 days" cannot pick doctor 2.
 *
 * Bengali callers say "প্রথমটা", "দ্বিতীয়টা", "তিন নম্বরটা" — the bare ordinal
 * plus a suffix — so Bengali entries also match as a prefix. Latin entries stay
 * exact-match only, otherwise "onek din dhore" would select doctor one.
 *
 * A number inside a symptom sentence is NOT a choice: "আমার তিন দিন ধরে জ্বর"
 * (fever for three days) must never select doctor three, so a bare ordinal only
 * counts when the message is tiny or carries a choice marker.
 */
export function pickIndex(text: string): number | null {
  const words = normalizeDigits(text).toLowerCase().replace(/[।.,!?()]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length > 5) return null;
  const isBengali = (s: string) => /[\u0980-\u09FF]/.test(s);
  const marker = words.length <= 2 || words.slice(0, 3).some((w) => CHOICE_MARKER.test(w));
  if (!marker) return null;
  for (let i = 0; i < CHOICE_WORDS.length; i++) {
    const hit = words.slice(0, 2).some((w) =>
      CHOICE_WORDS[i].some((c) => w === c || (isBengali(c) && c.length >= 3 && w.startsWith(c)))
    );
    if (hit) return i;
  }
  return null;
}
function extractBudget(text: string): number | null {
  const t = normalizeDigits(text);
  const m = t.match(/(\d{2,6})\s*(টাকা|taka|tk)?/);
  if (m && /(টাকা|বাজেট|budget|taka|ফি|fee)/.test(t)) return parseInt(m[1], 10);
  return null;
}
function wantsBudgetIncrease(text: string): boolean {
  return /(বাজেট বাড়|বাজেট বাড়|বেশি টাকা|budget (increase|baraw)|আরেকটু বাড়|আরেকটু বাড়|একটু দামি)/i.test(text);
}
function wantsFemale(text: string): boolean {
  return /(মহিলা ডাক্তার|মেয়ে ডাক্তার|মেয়ে ডাক্তার|নারী ডাক্তার|female doctor|lady doctor)/i.test(text);
}
function wantsOtherDoctors(text: string): boolean {
  return /(অন্য ডাক্তার|অন্যদের|অন্য কেউ|আরো? কয়েক|কম দামের|কাছের কেউ)/i.test(text) || /(other|another|more) (doctor|option|one)s?|cheaper|anyone else/i.test(text);
}

export type DirectoryQuestion = "fee" | "place" | "when" | "qualification" | null;

/** What the caller wants to know about the listed doctors (answered from data). */
export function detectDirectoryQuestion(text: string): DirectoryQuestion {
  const t = normalizeDigits(text).toLowerCase();
  if (/(কত টাকা|কত ফি|খরচ|ফি|টাকা|দাম|fee|charge|cost|how much|price)/.test(t)) return "fee";
  if (/(ডিগ্রি|যোগ্যতা|qualification|degree)/.test(t)) return "qualification";
  if (/(কখন|কি সময়|সময়টা|কোন দিন|when|what time|which day|available)/.test(t)) return "when";
  if (/(কোথায়|কোথা|ঠিকানা|কার হাসপাতাল|where|address|location|which hospital)/.test(t)) return "place";
  return null;
}

// ---------------------------------------------------------------------------
// Result shape
// ---------------------------------------------------------------------------

export interface VoiceTurnResult {
  reply: string;
  stage: string;
  lang: VoiceLang;
  emergency: { condition: string; message: string; callNumber: string } | null;
  options: VoiceDoctor[] | null;
  slip: VoiceSlip | null;
  sessionEnded: boolean;
  warn150: boolean;
  /** Where the reply text came from (diagnostics / honest degradation). */
  source: "brain" | "deterministic" | "directory";
  brainMs: number;
}

// ---------------------------------------------------------------------------
// Brain — understand + converse
// ---------------------------------------------------------------------------

const SPECIALITIES = [
  "Cardiology", "Gynaecology & Obstetrics", "Orthopaedics", "Paediatrics",
  "Dermatology", "Neurology", "Gastroenterology", "ENT (Ear, Nose & Throat)",
  "General Medicine", "Medicine", "Surgery", "Ophthalmology", "Dentistry",
  "Psychiatry", "Nephrology", "Endocrinology", "Urology", "Pulmonology",
];

const MAX_FOLLOW_UPS = 3;
const HISTORY_TURNS = 8;

interface Discussion {
  ack: string;
  question: string | null;
  symptomSummary: string;
  speciality: string | null;
  location: string | null;
  budget: number | null;
  wantsFemaleDoctor: boolean;
  dialect: DialectRegion | null;
}

function brainSystem(session: VoiceSession, note: string): string {
  const bengali = session.lang !== "en";
  const languageRule = bengali
    ? "Write in simple, everyday Bangla in BENGALI script only. Never write Devanagari, Hindi or any other script. Keep an English brand or medicine name in Latin letters only if the caller wrote it that way."
    : "Write in simple, plain English.";
  const asked = session.transcript
    .filter((m) => m.role === "assistant")
    .slice(-HISTORY_TURNS)
    .map((m) => m.text);
  return [
    "You are the voice of Oxpecker, a health assistant on a phone call with a patient in Bangladesh. The caller may speak Bengali in any regional dialect (Sylheti, Chittagonian, Barisal, Rangpur, Noakhali, standard), or Banglish, or English, or a mix. Understand the meaning; never mock or correct the dialect.",
    "DIALECT: infer regional words, phonetic spellings and local terms for body, pain, illness, time and money from context and map them to the correct medical intent. Never answer \"বুঝতে পারিনি\" to clear dialect speech — infer first. Only if the meaning is genuinely unclear, ask ONE very short question in simple words.",
    "This turn: (1) understand what they said; (2) write `ack`: ONE short warm spoken line — acknowledge what they said, and optionally add ONE piece of safe general health information (rest, fluids, when to seek care). 1 to 2 sentences, at most 30 words. (3) write `question`: ONE short follow-up question ONLY if something essential is still unknown (since when, how severe, where exactly, fever?); otherwise null.",
    "HARD RULES: Never state or imply a diagnosis. Never name a disease as the cause of their symptoms. Never name a medicine or a dose, and never suggest changing a medicine. No percentages. If they mention a red-flag symptom (chest pain, trouble breathing, one-sided weakness, fainting, heavy bleeding), tell them to go to a hospital right away.",
    "Conversation rules: Do not repeat an answer you already gave. Do not re-ask something they already answered. If their words are unclear, ask one short clarifying question instead of guessing. If they go off topic, answer kindly in one line and bring it back to their health concern.",
    languageRule,
    dialectPrompt(session.dialect),
    'Return ONLY a JSON object: {"ack": string, "question": string|null, "symptomSummary": string (short summary of the problem so far), "speciality": string|null, "location": string|null, "budget": number|null, "wantsFemaleDoctor": boolean, "dialect": "sylhet"|"chattogram"|"noakhali"|"barishal"|"rangpur"|"mymensingh"|"rajshahi"|null (only when their wording clearly shows it)}.',
    `Allowed specialities: ${SPECIALITIES.join(", ")}.`,
    `Known so far — problem: ${session.symptomSummary || "—"}; speciality: ${session.speciality || "—"}; area: ${session.locationText || "—"}. Follow-up questions already asked: ${session.followUpsAsked} (max ${MAX_FOLLOW_UPS}${session.followUpsAsked >= MAX_FOLLOW_UPS ? " — so question must be null" : ""}).`,
    `Questions you already asked (do not repeat them): ${asked.length ? asked.join(" | ") : "—"}.`,
    note,
  ].join("\n");
}

/** The transcript already ends with the caller's latest words. */
function brainMessages(session: VoiceSession, note: string): BrainMessage[] {
  const history = session.transcript.slice(-HISTORY_TURNS);
  const messages: BrainMessage[] = [{ role: "system", content: brainSystem(session, note) }];
  for (const m of history) {
    const last = messages[messages.length - 1];
    // Providers require alternating roles.
    if (m.role === last.role) last.content += `\n${m.text}`;
    else messages.push({ role: m.role, content: m.text });
  }
  return messages;
}

const DIALECT_IDS: readonly DialectRegion[] = [
  "sylhet",
  "chattogram",
  "noakhali",
  "barishal",
  "rangpur",
  "mymensingh",
  "rajshahi",
];

function applyExtraction(session: VoiceSession, d: Discussion): void {
  if (d.symptomSummary.trim()) {
    const next = d.symptomSummary.trim();
    session.symptomSummary = next.length >= session.symptomSummary.length ? next : session.symptomSummary;
  }
  if (d.speciality && SPECIALITIES.includes(d.speciality)) session.speciality = d.speciality;
  if (d.location && d.location.trim()) {
    session.locationText = d.location.trim().slice(0, 60);
    // A named area is stronger evidence than vocabulary: use it when nothing
    // has been detected yet, so the whole call mirrors the right region.
    if (!session.dialect) session.dialect = regionFromPlace(session.locationText);
  }
  if (typeof d.budget === "number" && Number.isFinite(d.budget) && d.budget > 0) session.budget = Math.round(d.budget);
  if (d.wantsFemaleDoctor === true) session.femaleOnly = true;
  // The model may name the region from wording; only accept a known id, and
  // never let it overwrite a region the caller's own area already pinned.
  if (!session.dialect && d.dialect && DIALECT_IDS.includes(d.dialect)) session.dialect = d.dialect;
}

/** Run the brain; returns null (and counts the failure) when every provider fails. */
async function discuss(session: VoiceSession, note: string): Promise<{ d: Discussion; ms: number } | null> {
  const res = await askBrainJson<Partial<Discussion>>(brainMessages(session, note), { maxTokens: 220 });
  if (!res) {
    session.brainFailures += 1;
    console.warn(`[Oxpecker Voice] brain unavailable (consecutive failures: ${session.brainFailures})`);
    return null;
  }
  session.usage.llmInputTokens += res.usage.inputTokens;
  session.usage.llmOutputTokens += res.usage.outputTokens;
  session.brainFailures = 0;
  const j = res.json;
  return {
    ms: res.ms,
    d: {
      ack: typeof j.ack === "string" ? j.ack : "",
      question: typeof j.question === "string" && j.question.trim() ? j.question : null,
      symptomSummary: typeof j.symptomSummary === "string" ? j.symptomSummary : "",
      speciality: typeof j.speciality === "string" ? j.speciality : null,
      location: typeof j.location === "string" ? j.location : null,
      budget: typeof j.budget === "number" ? j.budget : null,
      wantsFemaleDoctor: j.wantsFemaleDoctor === true,
      dialect: typeof j.dialect === "string" ? (j.dialect as DialectRegion) : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Deterministic lines + directory facts
// ---------------------------------------------------------------------------

const SUMMARY_REASK: Line = {
  bn: "আমি কি তাহলে কাছের একজন ডাক্তার খুঁজে দেব? হ্যাঁ বা না বলুন।",
  en: "Shall I find a doctor near you? Please say yes or no.",
};
const CHOOSE: Line = { bn: "কোনটা পছন্দ? নম্বরটা বলুন।", en: "Which one would you like? Say the number." };
const BOOK_Q: Line = { bn: "বুক করে দেব?", en: "Shall I book it?" };

function briefSummary(session: VoiceSession, maxWords = 14): string {
  const words = session.symptomSummary.replace(/\s+/g, " ").trim().split(" ");
  return (words.length > maxWords ? words.slice(0, maxWords).join(" ") : words.join(" ")).replace(/[।.?!;,]+$/, "");
}

/**
 * True when a fragment is written in the language we are about to speak.
 * The model writes `symptomSummary` in whatever language it chose, and the
 * template that quotes it is chosen from the caller's language — mixing the two
 * produced lines like "It sounds like you need help with তিন দিন ধরে মাথা ব্যথা",
 * which then picked the wrong TTS voice for half the sentence.
 */
export function scriptMatchesLang(text: string, lang: VoiceLang): boolean {
  const bn = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  if (bn === 0 && latin === 0) return false;
  return lang === "bn" ? bn >= latin : latin >= bn;
}

/**
 * The model is instructed to answer in the caller's language but drifts when the
 * history carries the other language. Anything it writes in the wrong script is
 * dropped rather than spoken, and the deterministic part of the line (which is
 * always in the right language) carries the turn.
 */
function ackInLang(session: VoiceSession, ack: string, maxWords = 24): string {
  const line = firstSentence(ack || "", maxWords);
  return line && scriptMatchesLang(line, session.lang) ? line : "";
}

/** Generic follow-up when the model's question arrived in the wrong language. */
const FOLLOWUP_FALLBACK: Line = {
  bn: "একটু বিস্তারিত বলবেন? সমস্যাটা কতদিন ধরে হচ্ছে?",
  en: "Could you tell me a little more? How long has this been going on?",
};

function summaryQuestion(session: VoiceSession): string {
  const s = briefSummary(session);
  if (!s || !scriptMatchesLang(s, session.lang)) {
    return session.lang === "en"
      ? "Shall I find a doctor near you?"
      : "আপনার জন্য কাছের একজন ডাক্তার খুঁজে দেব?";
  }
  return session.lang === "en"
    ? `It sounds like you need help with ${s}. Shall I find a doctor near you?`
    : `মনে হচ্ছে আপনি ${s} নিয়ে সাহায্য চাইছেন। কাছের একজন ডাক্তার খুঁজে দেব?`;
}

/** Short per-doctor line so a list of three AND the closing question is always spoken. */
function doctorSpeech(d: VoiceDoctor, idx: number, lang: VoiceLang): string {
  return lang === "en"
    ? `Number ${idx + 1}: ${d.name}, ${d.hospital}, ${d.location}, fee ${d.consultationFee} taka.`
    : `${idx + 1} নম্বর: ${d.name}, ${d.hospital}, ${d.location}, ফি ${d.consultationFee} টাকা।`;
}

/** Answer a question about listed doctors from DIRECTORY DATA only — never the model. */
function answerFromDirectory(session: VoiceSession, q: Exclude<DirectoryQuestion, null>, docs: VoiceDoctor[]): string {
  const en = session.lang === "en";
  const sep = en ? ". " : "। ";
  const parts = docs.map((d) => {
    if (q === "fee") return en ? `${d.name}: ${d.consultationFee} taka` : `${d.name}: ${d.consultationFee} টাকা`;
    if (q === "place") return `${d.name}: ${d.hospital}, ${d.location}`;
    if (q === "when") {
      return d.slots[0]?.label
        ? `${d.name}: ${d.slots[0].label}`
        : en
          ? `${d.name}: the clinic will confirm the time`
          : `${d.name}: সময়টা ক্লিনিক থেকে ফোনে জানানো হবে`;
    }
    return `${d.name}: ${d.degree || d.speciality}`;
  });
  return parts.join(sep) + (en ? "." : "।");
}

async function runSearch(session: VoiceSession, limit: number): Promise<VoiceDoctor[]> {
  // Throws DoctorDirectoryUnavailableError on a database failure; presentOptions
  // turns that into an honest spoken error. It must never become "[]", because
  // an empty list means "no such doctor exists" — a different, false claim.
  return searchDoctorsForVoice({
    speciality: session.speciality,
    locationText: session.locationText,
    maxFee: session.budget,
    femaleOnly: session.femaleOnly,
    userLat: session.userLat,
    userLng: session.userLng,
    limit,
  });
}

type ReplyPartial = Omit<VoiceTurnResult, "stage" | "lang" | "emergency" | "slip" | "sessionEnded" | "warn150">;

function reply(session: VoiceSession, partial: ReplyPartial): VoiceTurnResult {
  return {
    reply: partial.reply,
    stage: session.stage,
    lang: session.lang,
    emergency: null,
    options: partial.options ?? null,
    slip: null,
    sessionEnded: false,
    warn150: false,
    source: partial.source,
    brainMs: partial.brainMs ?? 0,
  };
}

function fixed(session: VoiceSession, line: string, options: VoiceDoctor[] | null = null): VoiceTurnResult {
  return reply(session, { reply: line, options, source: "deterministic", brainMs: 0 });
}

function endWith(session: VoiceSession, text: string, source: VoiceTurnResult["source"] = "deterministic", brainMs = 0): VoiceTurnResult {
  endVoiceSession(session);
  return {
    reply: text,
    stage: session.stage,
    lang: session.lang,
    emergency: null,
    options: null,
    slip: null,
    sessionEnded: true,
    warn150: session.warned150,
    source,
    brainMs,
  };
}

/** Short list so the whole thing — and the question — is always spoken. */
function optionsReply(session: VoiceSession, note = ""): VoiceTurnResult {
  const n = session.options.length;
  const lines = session.options.map((d, i) => doctorSpeech(d, i, session.lang)).join(" ");
  const tail = L(session, CHOOSE);
  const head =
    note ||
    (session.lang === "en" ? `I found ${n} doctor${n > 1 ? "s" : ""} for you.` : `আপনার জন্য ${n}জন ডাক্তার পেয়েছি।`);
  // Notes are optional; every doctor line and the question are required.
  const optional = sanitizeSpokenReply(head, { clamp: false })
    .split(/(?<=[।.!?])\s+/)
    .filter(Boolean);
  return reply(session, {
    reply: fitSpoken(optional, `${lines} ${tail}`),
    options: session.options,
    source: "directory",
    brainMs: 0,
  });
}

async function presentOptions(session: VoiceSession, note = ""): Promise<VoiceTurnResult> {
  let results: VoiceDoctor[];
  try {
    results = await runSearch(session, 6);
  } catch (err) {
    // The directory itself could not be read. Say that — never "no doctor
    // found", and never fall back to sample data.
    console.error(
      `[Oxpecker Voice] doctor directory unavailable session=${session.id}: ${
        err instanceof Error ? err.message : String(err)
      }`
    );
    return reply(session, {
      reply: sanitizeSpokenReply(
        L(session, {
          bn: "ডাক্তারের তালিকা এখন লোড করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
          en: "I cannot load the doctor list right now. Please try again in a moment.",
        })
      ),
      options: null,
      source: "directory",
      brainMs: 0,
    });
  }
  let lead = "";
  if (results.length === 0 && session.femaleOnly) {
    // Honest handling: no doctor in the directory is tagged female yet.
    // Say so plainly, then offer the untagged matches instead of inventing.
    session.femaleOnly = false;
    session.femaleHonestyNote = true;
    results = await runSearch(session, 6);
    lead += L(
      session,
      {
        bn: "দুঃখিত, আমাদের তালিকায় এখনো কোনো মহিলা ডাক্তার আলাদাভাবে চেনা যায়নি, তাই নিশ্চিত করে বলতে পারছি না। ",
        en: "I am sorry — our directory does not yet tag any female doctor, so I cannot confirm that honestly. ",
      }
    );
  }
  if (results.length === 0 && session.locationText) {
    // Nothing in that area: widen to any area and SAY so, rather than dead-end.
    session.locationText = null;
    results = await runSearch(session, 6);
    if (results.length) {
      lead += L(
        session,
        {
          bn: "আপনার এলাকায় কেউ পাওয়া যায়নি, তাই একটু দূরের ডাক্তার দেখাচ্ছি। ",
          en: "I found no one right in your area, so I am showing doctors a bit further away. ",
        }
      );
    }
  }
  if (results.length === 0) {
    session.stage = "location";
    // The question is required; the explanatory lead only if it fits.
    return reply(session, {
      reply: fitSpoken(
        sanitizeSpokenReply(lead, { clamp: false }).split(/(?<=[।.!?])\s+/).filter(Boolean),
        L(
          session,
          {
            bn: "এই মুহূর্তে আপনার বলা এলাকা আর বাজেটে কোনো ডাক্তার পাওয়া যাচ্ছে না। চাইলে বাজেট একটু বাড়িয়ে দেখতে পারি — বাড়াব?",
            en: "Right now I could not find a doctor within that budget. I can search with a higher budget — shall I?",
          }
        )
      ),
      options: null,
      source: "deterministic",
      brainMs: 0,
    });
  }
  session.options = results.slice(0, 3);
  session.moreOptions = results.slice(3, 6);
  session.stage = "options";
  return optionsReply(session, lead + note);
}

// ---------------------------------------------------------------------------
// Main turn handler
// ---------------------------------------------------------------------------

export async function handleVoiceTurn(
  session: VoiceSession,
  user: SessionUser,
  rawText: string,
  opts: { lang?: "bn" | "en" } = {}
): Promise<VoiceTurnResult> {
  const text = rawText.trim();
  session.turns += 1;
  session.transcript.push({ role: "user", text });

  // Language first so even the emergency line is spoken in the caller's language.
  setLanguage(session, text, opts.lang);

  // Regional dialect, once per call: their words first, then the area they
  // named. Set before any reply so even the first answer can mirror them.
  if (!session.dialect) session.dialect = detectDialect(text) ?? regionFromPlace(session.locationText);

  // 1) RED FLAG FIRST — bypasses every limit, at any stage.
  const emergency = text ? detectEmergency(text) : null;
  if (emergency) {
    const msg = L(
      session,
      {
        bn: `এটা জরুরি হতে পারে। ${emergency.condition}। এখনই কাছের হাসপাতালে যান, অথবা ৯৯৯ নম্বরে কল করুন।`,
        en: `This may be an emergency. ${emergency.condition}. Go to the nearest hospital now, or call 999.`,
      }
    );
    session.transcript.push({ role: "assistant", text: msg });
    endVoiceSession(session);
    return {
      reply: msg,
      stage: session.stage,
      lang: session.lang,
      emergency: { condition: emergency.condition, message: emergency.message, callNumber: emergency.callNumber },
      options: null,
      slip: null,
      sessionEnded: true,
      warn150: false,
      source: "deterministic",
      brainMs: 0,
    };
  }

  // 2) Session limits (checked after safety).
  const elapsed = elapsedSeconds(session);
  if (elapsed >= VOICE_LIMITS.maxSessionSeconds || session.turns > VOICE_LIMITS.maxTurns) {
    return endWith(session, `${L(session, VOICE_TIME_UP)} ${L(session, VOICE_CLOSING)}`);
  }
  const warn150 = elapsed >= VOICE_LIMITS.warnAtSeconds && !session.warned150;
  if (warn150) session.warned150 = true;

  const optionsOrNull = () => (session.stage === "options" ? session.options : null);

  // 3) Nothing recognisable was heard — and this line is SPOKEN, not only shown.
  if (!text) {
    session.misses += 1;
    const line = L(session, session.misses >= 2 ? VOICE_LINES.stillNothing : VOICE_LINES.cantHear);
    session.transcript.push({ role: "assistant", text: line });
    return { ...fixed(session, line, optionsOrNull()), warn150 };
  }
  session.misses = 0;

  // 4) "Say that again" — replay the last line instantly (no brain call, cached audio).
  if (wantsRepeat(text)) {
    const last = [...session.transcript].reverse().find((m) => m.role === "assistant")?.text;
    if (last) {
      session.transcript.push({ role: "assistant", text: last });
      return { ...fixed(session, last, optionsOrNull()), warn150 };
    }
  }

  // 5) Ending the call by voice — from any step except the booking confirm,
  //    where a clear "no" means "do not book", not "hang up".
  if (session.stage !== "confirm" && wantsEndCall(text)) {
    const result = endWith(session, L(session, VOICE_CLOSING));
    session.transcript.push({ role: "assistant", text: result.reply });
    return result;
  }

  // Preference signals can arrive at any stage.
  if (wantsFemale(text)) session.femaleOnly = true;
  const budgetInText = extractBudget(text);
  if (budgetInText) session.budget = budgetInText;

  let result: VoiceTurnResult;

  switch (session.stage) {
    case "problem":
    case "followup": {
      const r = await discuss(session, "");
      if (r) applyExtraction(session, r.d);
      else session.symptomSummary = session.symptomSummary || text.slice(0, 120);
      if (r?.d.question && session.followUpsAsked < MAX_FOLLOW_UPS) {
        session.followUpsAsked += 1;
        session.stage = "followup";
        result = reply(session, {
          reply: sanitizeSpokenReply(
            `${ackInLang(session, r.d.ack)} ${scriptMatchesLang(r.d.question, session.lang) ? r.d.question : L(session, FOLLOWUP_FALLBACK)}`.trim()
          ),
          options: null,
          source: "brain",
          brainMs: r.ms,
        });
      } else {
        session.stage = "summary";
        result = reply(session, {
          reply: sanitizeSpokenReply(`${firstSentence(r?.d.ack ?? "", 20)} ${summaryQuestion(session)}`.trim()),
          options: null,
          source: r ? "brain" : "deterministic",
          brainMs: r?.ms ?? 0,
        });
      }
      break;
    }

    case "summary": {
      if (isYes(text)) {
        if (!session.locationText) {
          session.stage = "location";
          result = fixed(
            session,
            L(session, { bn: "আপনি কোন এলাকায় থাকেন? গ্রাম বা এলাকার নামটা বলুন।", en: "Which area do you live in? Tell me your village or area name." })
          );
        } else {
          result = await presentOptions(session);
        }
      } else {
        // Not a clear yes: they added information, corrected us, or asked
        // something. Absorb it conversationally instead of barking "yes or no".
        const r = session.summaryReasks < 2 ? await discuss(session, SUMMARY_NOTE) : null;
        if (r) {
          session.summaryReasks += 1;
          applyExtraction(session, r.d);
        }
        result = r
          ? reply(session, {
              reply: sanitizeSpokenReply(`${ackInLang(session, r.d.ack, 20)} ${summaryQuestion(session)}`.trim()),
              options: null,
              source: "brain",
              brainMs: r.ms,
            })
          : fixed(session, L(session, SUMMARY_REASK));
      }
      break;
    }

    case "location": {
      const r = await discuss(
        session,
        "You just asked which area they live in. Take the place name from their answer into `location`. In `question` return null."
      );
      if (r) applyExtraction(session, r.d);
      if (!session.locationText) session.locationText = text.slice(0, 60);
      if (wantsBudgetIncrease(text) && !session.budget) {
        session.budget = null;
        result = await presentOptions(session, L(session, { bn: "ঠিক আছে, বাজেট ছাড়াই খুঁজছি। ", en: "Okay, searching without any budget limit. " }));
      } else if (wantsBudgetIncrease(text)) {
        session.budget = Math.round(session.budget! * 1.5);
        result = await presentOptions(
          session,
          L(session, { bn: `ঠিক আছে, বাজেট বাড়িয়ে ${session.budget} টাকা পর্যন্ত খুঁজছি। `, en: `Okay, searching up to ${session.budget} taka. ` })
        );
      } else {
        result = await presentOptions(session);
      }
      break;
    }

    case "options": {
      const budgetChanged = wantsBudgetIncrease(text) || (budgetInText && budgetInText !== session.budget);
      if (budgetChanged) {
        if (wantsBudgetIncrease(text)) session.budget = session.budget ? Math.round(session.budget * 1.5) : null;
        const note = session.budget
          ? L(session, { bn: `ঠিক আছে, বাজেট এখন ${session.budget} টাকা পর্যন্ত। `, en: `Okay, the budget is now up to ${session.budget} taka. ` })
          : L(session, { bn: "ঠিক আছে, বাজেট ছাড়াই আবার খুঁজছি। ", en: "Okay, searching again without a budget limit. " });
        result = await presentOptions(session, note);
        break;
      }
      // Questions about the listed doctors are answered from directory data.
      const q = detectDirectoryQuestion(text);
      if (q) {
        const idx = pickIndex(text);
        const docs = idx !== null && session.options[idx] ? [session.options[idx]] : session.options;
        result = reply(session, {
          reply: sanitizeSpokenReply(`${answerFromDirectory(session, q, docs)} ${L(session, CHOOSE)}`),
          options: session.options,
          source: "directory",
          brainMs: 0,
        });
        break;
      }
      if (wantsOtherDoctors(text) && session.moreOptions.length) {
        const next = session.moreOptions.slice(0, 3);
        session.moreOptions = session.options;
        session.options = next;
        result = optionsReply(session, L(session, { bn: "ঠিক আছে, আরেক কয়েকজন ডাক্তার পেলাম। ", en: "Okay, here are some other doctors. " }));
        break;
      }
      const idx = pickIndex(text);
      if (idx !== null && session.options[idx]) {
        const doctor = session.options[idx];
        const slot = doctor.slots[0] || null;
        session.selectedDoctor = doctor;
        session.selectedSlot = slot;
        session.slotPublished = Boolean(slot?.published && slot?.dateTimeISO);
        session.stage = "confirm";
        const timeText = slot
          ? L(session, { bn: `সময় ${slot.label}`, en: `available at ${slot.label}` })
          : L(session, { bn: "সময়টা ক্লিনিক থেকে ফোনে জানানো হবে", en: "the clinic will confirm the time by phone" });
        result = reply(session, {
          reply: fitSpoken(
            [`${doctor.hospital}, ${doctor.location}`, timeText],
            session.lang === "en"
              ? `${doctor.name}. Fee ${doctor.consultationFee} taka. ${BOOK_Q.en}`
              : `${doctor.name}। ফি ${doctor.consultationFee} টাকা। ${BOOK_Q.bn}`
          ),
          options: null,
          source: "directory",
          brainMs: 0,
        });
        break;
      }
      // Not a choice: they may have said something unrelated or a new problem.
      // Respond conversationally, and re-match if the speciality changed.
      const specialityBefore = session.speciality;
      const r = await discuss(session, CHOICE_NOTE);
      if (r) applyExtraction(session, r.d);
      if (r && session.speciality && session.speciality !== specialityBefore) {
        result = await presentOptions(session);
      } else if (r) {
        result = reply(session, {
          reply: sanitizeSpokenReply(
            `${ackInLang(session, r.d.ack)} ${r.d.question && scriptMatchesLang(r.d.question, session.lang) ? r.d.question : L(session, CHOOSE)}`.trim()
          ),
          options: session.options,
          source: "brain",
          brainMs: r.ms,
        });
      } else {
        result = fixed(
          session,
          L(
            session,
            { bn: "কোনটা পছন্দ হলো বুঝতে পারিনি। প্রথম, দ্বিতীয়, নাকি তৃতীয় — নম্বরটা বলুন।", en: "I could not tell which one you liked. Please say first, second, or third." }
          ),
          session.options
        );
      }
      break;
    }

    case "confirm": {
      const q = detectDirectoryQuestion(text);
      if (q && session.selectedDoctor && !pickIndex(text)) {
        result = reply(session, {
          reply: `${answerFromDirectory(session, q, [session.selectedDoctor])} ${L(session, BOOK_Q)}`,
          options: null,
          source: "directory",
          brainMs: 0,
        });
        break;
      }
      if (isStrongYes(text)) {
        try {
          const slip = await createVoiceBooking({
            user,
            doctor: session.selectedDoctor!,
            slot: session.selectedSlot,
            phone: session.phone,
            patientName: session.patientName,
            symptomSummary: session.symptomSummary,
          });
          session.appointmentId = slip.appointmentId;
          session.bookingReference = slip.reference;
          session.stage = "done";
          result = {
            ...endWith(
              session,
              sanitizeSpokenReply(
                session.lang === "en"
                  ? `Done. You are booked with ${slip.doctorName}. ${slip.slotPublished ? `Time: ${slip.slotLabel}` : "The clinic will call to confirm the time"}. Your slip is on the screen. Please take any previous prescriptions with you.`
                  : `হয়ে গেছে। ${slip.doctorName}-এর কাছে আপনার নাম লেখা হয়েছে। ${slip.slotPublished ? `সময় ${slip.slotLabel}` : "সময় নিশ্চিত করতে ক্লিনিক থেকে ফোন করা হবে"}। স্লিপটা স্ক্রিনে দেখাচ্ছি। আগের প্রেসক্রিপশন থাকলে সঙ্গে নিয়ে যাবেন।`
              ),
              "directory"
            ),
            slip,
          };
        } catch (err) {
          const slotTaken =
            err instanceof Error && (err.message === "slot_taken" || err.message === "booking_conflict");
          result = fixed(
            session,
            L(
              session,
              slotTaken
                ? { bn: "এই সময়টা ইতিমধ্যে নেওয়া হয়ে গেছে। অন্য কোনো ডাক্তার দেখতে চাইলে নম্বরটা বলুন।", en: "That time has just been taken. Tell me the number if you would like a different doctor." }
                : { bn: "দুঃখিত, বুকিংটা এখন সম্পন্ন করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন, অথবা হাসপাতালে সরাসরি যোগাযোগ করুন।", en: "Sorry, the booking could not be completed just now. Please try again in a moment, or contact the hospital directly." }
            ),
            session.options
          );
        }
      } else if (isNo(text)) {
        session.stage = "options";
        result = fixed(
          session,
          L(
            session,
            { bn: "ঠিক আছে, বুক করিনি। অন্য ডাক্তার দেখতে চাইলে নম্বরটা বলুন।", en: "Okay, I have not booked anything. Tell me the number if you want a different doctor." }
          ),
          session.options
        );
      } else {
        // A vague sound is NOT a yes — ask again, never book.
        result = fixed(
          session,
          L(
            session,
            { bn: "নিশ্চিত হতে চাই — বুক করে দেব? স্পষ্ট করে হ্যাঁ বা না বলুন।", en: "I want to be sure — shall I book it? Please say yes or no clearly." }
          )
        );
      }
      break;
    }

    default: {
      result = endWith(session, L(session, VOICE_CLOSING));
    }
  }

  if (warn150 && !result.sessionEnded) {
    result = {
      ...result,
      warn150: true,
      reply: clampSpokenReply(`${L(session, VOICE_TIME_WARNING)} ${result.reply}`),
    };
  }
  session.transcript.push({ role: "assistant", text: result.reply });
  return result;
}

const SUMMARY_NOTE =
  "You just asked whether they want you to find a doctor. They replied with something other than a clear yes. In `ack`, respond to what they actually said (a correction, more details, or a question). In `question`, return null.";
const CHOICE_NOTE =
  "You are in the doctor-choice step: they have been offered doctors and asked to pick a number. Their reply is not a choice. In `ack`, respond helpfully to what they said, in one line. In `question`, return ONE very short question that brings them back to choosing a doctor (or null).";
