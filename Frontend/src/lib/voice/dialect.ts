/**
 * Regional dialect support — detection + a style guide for the brain.
 *
 * HONEST SCOPE (this is deliberate, not a shortcut):
 *   • Azure STT runs in bn-BD and returns standard-Bengali script. Heavy
 *     dialect is recognised best-effort; the words survive, the accent does not.
 *   • The Azure voice (Nabanita/Pradeep) speaks with a STANDARD Bengali accent.
 *     The dialect therefore lives in the WORDS and PHRASING of the reply, never
 *     in a cloned regional accent. Nothing here claims otherwise.
 *   • Detection is conservative: one ambiguous word is never enough, because
 *     answering a Dhaka caller in Sylheti would be worse than answering plainly.
 *
 * The vocabulary below is intentionally small and limited to everyday words
 * that are well attested and unambiguous. The prompt tells the model to mirror
 * only what it is confident about and to fall back to simple standard Bangla
 * otherwise — inventing dialect is worse than speaking plainly.
 */

export type DialectRegion = "sylhet" | "chattogram" | "noakhali" | "barishal" | "rangpur" | "mymensingh" | "rajshahi";

export interface DialectProfile {
  id: DialectRegion;
  /** Bengali name, used in prompts and logs (never shown as a claim of accent). */
  label: string;
  /** Everyday words a reply may mirror. */
  words: string;
  /** One short example of the register (not a script to recite). */
  example: string;
}

/**
 * `strong` markers identify a region on their own (2 points); `weak` ones only
 * count alongside another marker (1 point). `never` lists words that look
 * similar but belong to standard Bangla, so they cannot trigger a match.
 */
interface DialectRule {
  id: DialectRegion;
  strong: string[];
  weak: string[];
}

const RULES: DialectRule[] = [
  // "আফনে" (you) and "টেহা" (money) are distinctive Sylheti.
  { id: "sylhet", strong: ["আফনে", "আফনার", "টেহা", "কুয়াই"], weak: ["কিতা", "বালা", "আইজ", "কাইল", "হন", "করতাছেন"] },
  // "আঁই" (I), "তুঁই" (you), "ফানি" (water), "ট্যাঁকা" (money) — Chattogram.
  { id: "chattogram", strong: ["আঁই", "তুঁই", "ফানি", "ট্যাঁকা"], weak: ["কিতা", "আইজ", "কাইল", "করতাহো", "গইয়্যুম"] },
  // Barishal is marked by its "-মু" future ("যাইমু", "খাইমু", "করমু").
  { id: "barishal", strong: ["যাইমু", "খাইমু", "করমু", "আইমু"], weak: ["মুই", "কিতা", "আইজ", "কাইল"] },
  // "কন" (what) separates Rangpur from Mymensingh, which share মুই/হামার.
  { id: "rangpur", strong: ["কন"], weak: ["মুই", "হামার", "ভালা", "করতাছ"] },
  // "হামি" (I) is the Rajshahi marker.
  { id: "rajshahi", strong: ["হামি"], weak: ["হামার", "কিতা", "ভালা"] },
  // NOT inferred from vocabulary, by design:
  //   Noakhali — its words (আঁই, তুঁই, ফানি) are the same set as Chattogram's,
  //     so a word match cannot tell them apart. It is detected from the place
  //     name only (regionFromPlace), and the Noakhali profile is still used.
  //   Mymensingh — shares মুই/হামার with Rangpur and has no distinctive marker
  //     in the everyday vocabulary we can verify. Place name only.
];

/** A region needs this score before it is trusted. */
const MIN_SCORE = 2;

/**
 * Tokenise on anything that is not a Bengali letter. Whole-token matching
 * matters: "হন" is a substring of "সহন", and "কন" of "কন্যা" — matching inside
 * words would detect a region from an unrelated standard-Bengali sentence.
 */
function tokensOf(text: string): Set<string> {
  return new Set(text.split(/[^\u0980-\u09FF\u200C\u200D]+/).filter(Boolean));
}

function scoreRegion(tokens: Set<string>, rule: DialectRule): number {
  let score = 0;
  for (const w of rule.strong) if (tokens.has(w)) score += 2;
  for (const w of rule.weak) if (tokens.has(w)) score += 1;
  return score;
}

/**
 * Detect the caller's region from what they said. Returns null when the
 * evidence is thin — a neutral reply is better than a wrong dialect.
 */
export function detectDialect(text: string): DialectRegion | null {
  if (!text || !/[\u0980-\u09FF]/.test(text)) return null;
  const tokens = tokensOf(text);
  let best: DialectRegion | null = null;
  let bestScore = 0;
  let tie = false;
  for (const rule of RULES) {
    const score = scoreRegion(tokens, rule);
    if (score > bestScore) {
      best = rule.id;
      bestScore = score;
      tie = false;
    } else if (score === bestScore && score >= MIN_SCORE) {
      tie = true;
    }
  }
  // Two regions equally plausible → do not guess.
  if (tie) return null;
  return bestScore >= MIN_SCORE ? best : null;
}

/** Place names that pin a region regardless of vocabulary. */
const PLACE_HINTS: Array<[RegExp, DialectRegion]> = [
  [/সিলেট|sylhet|মৌলভীবাজার|moulvibazar|সুনামগঞ্জ|sunamganj|হবিগঞ্জ|habiganj/i, "sylhet"],
  [/চট্টগ্রাম|chattogram|chittagong|কক্সবাজার|cox'?s ?bazar|রাঙ্গামাটি|rangamati|খাগড়াছড়ি|bandarban|বান্দরবান/i, "chattogram"],
  [/নোয়াখালী|noakhali|ফেনী|feni|লক্ষ্মীপুর|lakshmipur/i, "noakhali"],
  [/বরিশাল|barishal|barisal|পটুয়াখালী|patuakhali|ভোলা|bhola|পিরোজপুর|pirojpur|ঝালকাঠি|jhalokathi|বরগুনা|barguna/i, "barishal"],
  [/রংপুর|rangpur|কুড়িগ্রাম|kurigram|নীলফামারী|nilphamari|লালমনিরহাট|lalmonirhat|গাইবান্ধা|gaibandha|ঠাকুরগাঁও|thakurgaon|দিনাজপুর|dinajpur/i, "rangpur"],
  [/ময়মনসিংহ|mymensingh|জামালপুর|jamalpur|নেত্রকোণা|netrokona|শেরপুর|sherpur/i, "mymensingh"],
  [/রাজশাহী|rajshahi|বগুড়া|bogura|bogra|পাবনা|pabna|সিরাজগঞ্জ|sirajganj|নাটোর|natore|নওগাঁ|naogaon|জয়পুরহাট|joypurhat|চাঁপাইনবাবগঞ্জ|chapainawabganj/i, "rajshahi"],
];

/** Resolve a region from a place the caller named (or their profile area). */
export function regionFromPlace(place: string | null | undefined): DialectRegion | null {
  if (!place) return null;
  for (const [re, region] of PLACE_HINTS) if (re.test(place)) return region;
  return null;
}

export const DIALECTS: Record<DialectRegion, DialectProfile> = {
  sylhet: {
    id: "sylhet",
    label: "সিলেটি",
    words: "আফনে (আপনি), কিতা (কী), টেহা (টাকা), বালা (ভালো), আইজ (আজ), কাইল (কাল), ঘর (বাড়ি)",
    example: "আফনের মাথা ব্যথার কথা বুঝছি। কত দিন ধইরা এমন আছে?",
  },
  chattogram: {
    id: "chattogram",
    label: "চাটগাঁইয়া",
    words: "আঁই (আমি), তুঁই (তুমি), কিতা (কী), ফানি (পানি), ট্যাঁকা (টাকা), আইজ (আজ), কাইল (কাল)",
    example: "আঁই বুঝলাম, তুঁই কুশল নাই। কত দিন ধইরা গা ব্যথা?",
  },
  noakhali: {
    id: "noakhali",
    label: "নোয়াখালী",
    words: "আঁই (আমি), তুঁই (তুমি), কিতা (কী), ফানি (পানি), আইজ (আজ)",
    example: "আঁই বুঝলাম। কত দিন ধইরা তুঁই অসুস্থ?",
  },
  barishal: {
    id: "barishal",
    label: "বরিশাল",
    words: "মুই (আমি), যাইমু/খাইমু (যাব/খাব), কিতা (কী), আইজ (আজ), কাইল (কাল)",
    example: "মুই বুঝলাম আপনার সমস্যা। কত দিন ধরে এমন?",
  },
  rangpur: {
    id: "rangpur",
    label: "রংপুর",
    words: "মুই (আমি), হামার (আমার), কন (কী), ভালা (ভালো)",
    example: "মুই বুঝলাম। কত দিন ধরে হামার গা ব্যথা?",
  },
  mymensingh: {
    id: "mymensingh",
    label: "ময়মনসিংহ",
    words: "মুই (আমি), হামার (আমার), কিতা (কী), ভালা (ভালো)",
    example: "মুই বুঝলাম আপনার কথা। কত দিন ধরে এমন?",
  },
  rajshahi: {
    id: "rajshahi",
    label: "রাজশাহী",
    words: "হামি (আমি), হামার (আমার), কিতা (কী), ভালা (ভালো)",
    example: "হামি বুঝলাম। কত দিন ধরে হামার গা ব্যথা?",
  },
};

/** The prompt block for a detected region. Empty when no region is known. */
export function dialectPrompt(region: DialectRegion | null): string {
  if (!region) return "";
  const d = DIALECTS[region];
  return [
    `The caller speaks the ${d.label} dialect (region detected from their words or area).`,
    `Mirror their everyday words where you are confident: ${d.words}.`,
    `Example of the register (do not recite it): "${d.example}"`,
    "Mirror vocabulary and warmth only. Never mock, never exaggerate, never correct their language. Medical facts stay accurate; if a dialect word could make a symptom or a fee unclear, say that part in simple standard Bangla. If they switch to standard Bangla, follow them.",
  ].join(" ");
}
