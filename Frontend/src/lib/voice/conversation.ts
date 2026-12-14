/**
 * Voice conversation state machine (Master Prompt — enforced in code, not
 * left to the model alone).
 *
 * Flow: greeting → problem → ≤3 follow-up questions → summary confirmation →
 * location/preferences → up to 3 real doctors (deterministic ranking) →
 * spoken booking confirmation (clear "yes" only) → booking + slip.
 *
 * Safety: the existing emergency detector runs on EVERY transcript before
 * anything else; a red flag stops the flow immediately and bypasses all
 * session limits. The assistant never diagnoses and never advises medicine
 * or dosage. Doctor data comes only from doctor-search.ts — never invented.
 */
import { detectEmergency } from "@/lib/ai/emergency-detector";
import { clampSpokenReply, fetchWithTimeout, VOICE_LIMITS } from "./limits";
import { searchDoctorsForVoice, type VoiceDoctor } from "./doctor-search";
import { createVoiceBooking, type VoiceSlip } from "./booking";
import { elapsedSeconds, endVoiceSession, type VoiceSession } from "./session-store";
import type { SessionUser } from "@/lib/server-auth";

export const VOICE_GREETING =
  "আসসালামু আলাইকুম, আমি Oxpecker-এর সহকারী। আমি ডাক্তার না, আমি আপনাকে সঠিক ডাক্তারের কাছে পৌঁছাতে সাহায্য করব। আপনার সমস্যাটা বলুন, আমি শুনছি।";

export const VOICE_CLOSING =
  "ধন্যবাদ। যত্ন নিন। আবার দরকার হলে কল করবেন। আল্লাহ হাফেজ।";

export const VOICE_SAFETY_LINE =
  "এই সহকারী ডাক্তার নয় — জরুরি অবস্থায় সরাসরি হাসপাতালে যান বা ৯৯৯-এ কল করুন।";

export interface VoiceTurnResult {
  reply: string;
  stage: string;
  emergency: { condition: string; message: string; callNumber: string } | null;
  options: VoiceDoctor[] | null;
  slip: VoiceSlip | null;
  sessionEnded: boolean;
  warn150: boolean;
}

// ---------------------------------------------------------------------------
// LLM extraction — reuses the EXISTING Azure OpenAI deployment (GPT-5-mini by
// default) with the same env config as /api/ai/chat. Used only to UNDERSTAND
// the caller (dialect → structured meaning), never to invent doctor data.
// ---------------------------------------------------------------------------

const SPECIALITIES = [
  "Cardiology", "Gynaecology & Obstetrics", "Orthopaedics", "Paediatrics",
  "Dermatology", "Neurology", "Gastroenterology", "ENT (Ear, Nose & Throat)",
  "General Medicine", "Medicine", "Surgery", "Ophthalmology", "Dentistry",
  "Psychiatry", "Nephrology", "Endocrinology", "Urology", "Pulmonology",
];

interface Extraction {
  symptomSummary: string;
  speciality: string | null;
  followUpQuestion: string | null;
  location: string | null;
  budget: number | null;
  wantsFemaleDoctor: boolean;
}

async function extractMeaning(session: VoiceSession, text: string): Promise<Extraction | null> {
  if (!process.env.AZURE_OPENAI_API_KEY || !process.env.AZURE_OPENAI_ENDPOINT) return null;
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT.replace(/\/+$/, "");
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || "gpt-5-mini";
  const apiVersion = process.env.AZURE_OPENAI_API_VERSION || "2024-08-01-preview";
  const url = `${endpoint}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;

  const system = [
    "You extract structured meaning from a Bangladeshi patient's spoken Bengali (any regional dialect: Sylheti, Chittagonian, Barisal, Rangpur, Noakhali, or standard). Never mock or 'correct' the dialect. Understand it.",
    "Return ONLY a JSON object with keys: symptomSummary (short standard-Bengali summary of the problem), speciality (one of the allowed list or null), followUpQuestion (ONE short simple Bengali question still needed — since when / how severe / fever — or null if enough is known), location (area/district the patient mentioned, or null), budget (max fee in taka as a number, or null), wantsFemaleDoctor (true only if the patient asked for a female doctor).",
    `Allowed specialities: ${SPECIALITIES.join(", ")}.`,
    "Never diagnose. Never mention medicine or dosage.",
    `So far we know: সমস্যা: ${session.symptomSummary || "—"}; বিশেষজ্ঞ: ${session.speciality || "—"}; এলাকা: ${session.locationText || "—"}. Follow-up questions already asked: ${session.followUpsAsked} (max 3 — if 3, followUpQuestion must be null).`,
  ].join("\n");

  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "api-key": process.env.AZURE_OPENAI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "system", content: system },
            { role: "user", content: text },
          ],
          max_completion_tokens: VOICE_LIMITS.maxReplyTokens,
          ...(deployment.includes("gpt-5") ? { reasoning_effort: "low" } : { temperature: 0.2 }),
        }),
      },
      VOICE_LIMITS.llmTimeoutMs
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    const usage = data?.usage || {};
    session.usage.llmInputTokens += usage.prompt_tokens || 0;
    session.usage.llmOutputTokens += usage.completion_tokens || 0;
    const content: string = data?.choices?.[0]?.message?.content || "";
    const jsonStart = content.indexOf("{");
    const jsonEnd = content.lastIndexOf("}");
    if (jsonStart < 0 || jsonEnd < 0) return null;
    const parsed = JSON.parse(content.slice(jsonStart, jsonEnd + 1));
    return {
      symptomSummary: typeof parsed.symptomSummary === "string" ? parsed.symptomSummary : "",
      speciality: SPECIALITIES.includes(parsed.speciality) ? parsed.speciality : null,
      followUpQuestion: typeof parsed.followUpQuestion === "string" ? parsed.followUpQuestion : null,
      location: typeof parsed.location === "string" ? parsed.location : null,
      budget: typeof parsed.budget === "number" ? parsed.budget : null,
      wantsFemaleDoctor: parsed.wantsFemaleDoctor === true,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Small deterministic helpers (Bengali + English + Bengali digits)
// ---------------------------------------------------------------------------

const BN_DIGITS: Record<string, string> = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
export function normalizeDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

function isYes(text: string): boolean {
  const t = normalizeDigits(text).toLowerCase().trim();
  return /^(হ্যাঁ|হুম|হুঁ|হে|জি|জ্বি|yes|yeah|yep|ok|okay|আচ্ছা ঠিক আছে|ঠিক আছে|করুন|করো|দিন|দাও|বুক করুন|বুক করে দিন|বুক করে দাও|হ্যাঁ করুন|হ্যাঁ দিন)/.test(t);
}
function isNo(text: string): boolean {
  const t = text.toLowerCase().trim();
  return /^(না|নাহ|no|nope|থাক|লাগবে না|বুক করব না|করতে চাই না)/.test(t);
}
function pickIndex(text: string): number | null {
  const t = normalizeDigits(text).toLowerCase();
  if (/(প্রথম|first|1)/.test(t)) return 0;
  if (/(দ্বিতীয়|দ্বিতীয়|second|2)/.test(t)) return 1;
  if (/(তৃতীয়|তৃতীয়|third|3)/.test(t)) return 2;
  return null;
}
function extractBudget(text: string): number | null {
  const t = normalizeDigits(text);
  const m = t.match(/(\d{2,6})\s*(টাকা|taka|tk)?/);
  if (m && /(টাকা|বাজেট|budget|taka)/.test(t)) return parseInt(m[1], 10);
  return null;
}
function wantsBudgetIncrease(text: string): boolean {
  return /(বাজেট বাড়|বাজেট বাড়|বেশি টাকা|budget (increase|baraw)|আরেকটু বাড়|আরেকটু বাড়)/.test(text);
}
function wantsFemale(text: string): boolean {
  return /(মহিলা ডাক্তার|মেয়ে ডাক্তার|মেয়ে ডাক্তার|নারী ডাক্তার|female doctor|lady doctor)/.test(text);
}

function doctorSpeech(d: VoiceDoctor, idx: number): string {
  const slot = d.slots[0]?.label ? `, সময় ${d.slots[0].label}` : "";
  return `${idx + 1} নম্বর: ${d.name}, ${d.speciality} বিশেষজ্ঞ, ${d.hospital}, ${d.location}, ফি ${d.consultationFee} টাকা${slot}।`;
}

async function runSearch(session: VoiceSession): Promise<VoiceDoctor[]> {
  return searchDoctorsForVoice({
    speciality: session.speciality,
    locationText: session.locationText,
    maxFee: session.budget,
    femaleOnly: session.femaleOnly,
    userLat: session.userLat,
    userLng: session.userLng,
    limit: 3,
  }).catch(() => []);
}

async function presentOptions(session: VoiceSession): Promise<VoiceTurnResult> {
  let results = await runSearch(session);
  let honesty = "";
  if (results.length === 0 && session.femaleOnly) {
    // Honest handling: no doctor in the directory is tagged female yet.
    // Say so plainly, then offer the untagged matches instead of inventing.
    session.femaleOnly = false;
    session.femaleHonestyNote = true;
    results = await runSearch(session);
    honesty =
      "দুঃখিত, আমাদের তালিকায় এখনো কোনো মহিলা ডাক্তার আলাদাভাবে চেনা যায়নি, তাই নিশ্চিত করে বলতে পারছি না। ";
  }
  if (results.length === 0) {
    session.stage = "location";
    return reply(session, {
      reply:
        honesty +
        "এই মুহূর্তে আপনার বলা এলাকা আর বাজেটে কোনো ডাক্তার পাওয়া যাচ্ছে না। চাইলে বাজেট একটু বাড়িয়ে বা পাশের এলাকায় খুঁজে দেখতে পারি — কোনটা করব?",
      options: null,
    });
  }
  session.options = results;
  session.stage = "options";
  const lines = results.map((d, i) => doctorSpeech(d, i)).join(" ");
  return reply(session, {
    reply: clampSpokenReply(`${honesty}আপনার জন্য ${results.length}জন ডাক্তার পেয়েছি। ${lines} কোনটা পছন্দ — প্রথম, দ্বিতীয়, নাকি তৃতীয়?`),
    options: results,
  });
}

function reply(
  session: VoiceSession,
  partial: Omit<VoiceTurnResult, "stage" | "emergency" | "slip" | "sessionEnded" | "warn150">
): VoiceTurnResult {
  return {
    reply: partial.reply,
    stage: session.stage,
    emergency: null,
    options: partial.options ?? null,
    slip: null,
    sessionEnded: false,
    warn150: false,
  };
}

function endWith(session: VoiceSession, text: string): VoiceTurnResult {
  endVoiceSession(session);
  return {
    reply: text,
    stage: session.stage,
    emergency: null,
    options: null,
    slip: null,
    sessionEnded: true,
    warn150: session.warned150,
  };
}

// ---------------------------------------------------------------------------
// Main turn handler
// ---------------------------------------------------------------------------

export async function handleVoiceTurn(
  session: VoiceSession,
  user: SessionUser,
  rawText: string
): Promise<VoiceTurnResult> {
  const text = rawText.trim();
  session.turns += 1;
  if (text) session.transcript.push({ role: "user", text });

  // 1) RED FLAG FIRST — bypasses every limit, at any stage.
  const emergency = text ? detectEmergency(text) : null;
  if (emergency) {
    const msg = `এটা জরুরি হতে পারে। ${emergency.condition}। এখনই কাছের হাসপাতালে যান, অথবা ৯৯৯ নম্বরে কল করুন।`;
    session.transcript.push({ role: "assistant", text: msg });
    endVoiceSession(session);
    return {
      reply: msg,
      stage: session.stage,
      emergency: { condition: emergency.condition, message: emergency.message, callNumber: emergency.callNumber },
      options: null,
      slip: null,
      sessionEnded: true,
      warn150: false,
    };
  }

  // 2) Session limits (checked after safety).
  const elapsed = elapsedSeconds(session);
  if (elapsed >= VOICE_LIMITS.maxSessionSeconds || session.turns > VOICE_LIMITS.maxTurns) {
    return endWith(session, `সময় শেষ হয়ে এসেছে, তাই আজ এখানেই শেষ করছি। ${VOICE_CLOSING}`);
  }
  const warn150 = elapsed >= VOICE_LIMITS.warnAtSeconds && !session.warned150;
  if (warn150) session.warned150 = true;

  if (!text) {
    return { ...reply(session, { reply: "ঠিকমতো শুনতে পাইনি। আরেকবার একটু আস্তে বলবেন?", options: null }), warn150 };
  }

  // Preference signals can arrive at any stage.
  if (wantsFemale(text)) session.femaleOnly = true;
  const budgetInText = extractBudget(text);
  if (budgetInText) session.budget = budgetInText;

  let result: VoiceTurnResult;

  switch (session.stage) {
    case "problem":
    case "followup": {
      const ex = await extractMeaning(session, text);
      if (ex) {
        if (ex.symptomSummary) {
          session.symptomSummary = session.symptomSummary
            ? `${session.symptomSummary}; ${ex.symptomSummary}`
            : ex.symptomSummary;
        }
        if (ex.speciality) session.speciality = ex.speciality;
        if (ex.location) session.locationText = ex.location;
        if (ex.budget) session.budget = ex.budget;
        if (ex.wantsFemaleDoctor) session.femaleOnly = true;
      }
      const canAskMore = session.followUpsAsked < 3;
      if (ex?.followUpQuestion && canAskMore) {
        session.followUpsAsked += 1;
        session.stage = "followup";
        result = reply(session, { reply: clampSpokenReply(ex.followUpQuestion), options: null });
      } else {
        session.stage = "summary";
        const summary = session.symptomSummary || text;
        result = reply(session, {
          reply: clampSpokenReply(`আমি যা বুঝলাম: ${summary}। ঠিক বলেছি তো?`),
          options: null,
        });
      }
      break;
    }

    case "summary": {
      if (isNo(text)) {
        session.stage = "problem";
        session.symptomSummary = "";
        result = reply(session, { reply: "দুঃখিত, ভুল বুঝেছি। আপনার সমস্যাটা আবার বলুন, আমি মন দিয়ে শুনছি।", options: null });
      } else if (isYes(text)) {
        if (!session.locationText) {
          session.stage = "location";
          result = reply(session, { reply: "আপনি কোন এলাকায় থাকেন? গ্রাম বা এলাকার নামটা বলুন, কাছের ডাক্তার খুঁজে দিচ্ছি।", options: null });
        } else {
          result = await presentOptions(session);
        }
      } else {
        result = reply(session, { reply: "ঠিক বুঝলাম কিনা নিশ্চিত হতে চাই — আমি যা বললাম তা ঠিক আছে তো? হ্যাঁ বা না বলুন।", options: null });
      }
      break;
    }

    case "location": {
      const ex = await extractMeaning(session, text);
      if (ex?.location) session.locationText = ex.location;
      else if (!session.locationText) session.locationText = text.slice(0, 60);
      if (ex?.budget) session.budget = ex.budget;
      if (ex?.wantsFemaleDoctor) session.femaleOnly = true;
      if (wantsBudgetIncrease(text)) {
        session.budget = session.budget ? Math.round(session.budget * 1.5) : null;
        const note = session.budget
          ? `ঠিক আছে, বাজেট বাড়িয়ে ${session.budget} টাকা পর্যন্ত খুঁজছি। `
          : "ঠিক আছে, বাজেটের বাঁধন ছাড়াই খুঁজছি। ";
        const presented = await presentOptions(session);
        result = { ...presented, reply: clampSpokenReply(note + presented.reply) };
      } else {
        result = await presentOptions(session);
      }
      break;
    }

    case "options": {
      if (wantsBudgetIncrease(text) || (budgetInText && budgetInText !== session.budget)) {
        if (wantsBudgetIncrease(text)) {
          session.budget = session.budget ? Math.round(session.budget * 1.5) : null;
        }
        const note = session.budget
          ? `ঠিক আছে, বাজেট এখন ${session.budget} টাকা পর্যন্ত। `
          : "ঠিক আছে, বাজেট ছাড়াই আবার খুঁজছি। ";
        const presented = await presentOptions(session);
        result = { ...presented, reply: clampSpokenReply(note + presented.reply) };
        break;
      }
      let idx = pickIndex(text);
      if (idx === null) {
        const byName = session.options.findIndex((d) =>
          text.toLowerCase().includes(d.name.toLowerCase().replace(/^(dr\.|prof\.)\s*/i, "").split(" ")[0])
        );
        if (byName >= 0) idx = byName;
      }
      if (idx === null || !session.options[idx]) {
        result = reply(session, {
          reply: "কোনটা পছন্দ হলো বুঝতে পারিনি। প্রথম, দ্বিতীয়, নাকি তৃতীয় — নম্বরটা বলুন।",
          options: session.options,
        });
        break;
      }
      const doctor = session.options[idx];
      session.selectedDoctor = doctor;
      const slot = doctor.slots[0] || null;
      session.selectedSlot = slot;
      session.slotPublished = Boolean(slot?.published && slot?.dateTimeISO);
      session.stage = "confirm";
      const timeText = slot
        ? `সময় ${slot.label}`
        : "সময় ক্লিনিক থেকে ফোনে নিশ্চিত করা হবে";
      result = reply(session, {
        reply: clampSpokenReply(
          `${doctor.name}, ${doctor.hospital}, ${doctor.location}। ${timeText}। ফি ${doctor.consultationFee} টাকা। বুক করে দেব?`
        ),
        options: null,
      });
      break;
    }

    case "confirm": {
      if (isYes(text)) {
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
          const done = endWith(
            session,
            clampSpokenReply(
              `হয়ে গেছে। ${slip.doctorName}-এর কাছে আপনার নাম লেখা হয়েছে। ${slip.slotPublished ? `সময় ${slip.slotLabel}` : "সময় নিশ্চিত করতে ক্লিনিক থেকে ফোন করা হবে"}। আপনার স্লিপটা স্ক্রিনে দেখাচ্ছি। আগের প্রেসক্রিপশন থাকলে সঙ্গে নিয়ে যাবেন।`
            )
          );
          result = { ...done, slip };
        } catch {
          result = reply(session, {
            reply: "দুঃখিত, বুকিংটা এখন সম্পন্ন করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন, অথবা হাসপাতালে সরাসরি যোগাযোগ করুন।",
            options: null,
          });
        }
      } else if (isNo(text)) {
        session.stage = "options";
        result = reply(session, {
          reply: "ঠিক আছে, বুক করিনি। অন্য ডাক্তার দেখতে চাইলে নম্বরটা বলুন।",
          options: session.options,
        });
      } else {
        // A vague sound is NOT a yes — ask again, never book.
        result = reply(session, {
          reply: "নিশ্চিত হতে চাই — বুক করে দেব? স্পষ্ট করে হ্যাঁ বা না বলুন।",
          options: null,
        });
      }
      break;
    }

    default: {
      result = endWith(session, VOICE_CLOSING);
    }
  }

  if (warn150 && !result.sessionEnded) {
    result = { ...result, warn150: true, reply: clampSpokenReply(`আমাদের হাতে আর অল্প সময় আছে। ${result.reply}`) };
  }
  session.transcript.push({ role: "assistant", text: result.reply });
  return result;
}
