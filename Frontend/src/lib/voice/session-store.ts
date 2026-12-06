/**
 * Voice session store — in-memory (per process), mirroring the existing
 * rate-limit helper's approach. Sessions are short (≤ a few minutes) and
 * single-flow, so an in-memory store is acceptable for the MVP; caps are
 * best-effort on a multi-instance deployment (same caveat as
 * src/lib/rate-limit.ts).
 * No raw audio is ever stored here — only state and (optionally) transcripts.
 *
 * Also keeps a tiny per-user memory (sessions count, last language, last
 * problem) so the greeting can be context-aware instead of a fixed line.
 * The memory is NOT health data beyond a short caller-provided summary and
 * expires after VOICE_MEMORY_TTL_MS.
 */
import { emptyUsage, estimateCostUsd, VOICE_LIMITS, type VoiceUsage } from "./limits";
import type { VoiceDoctor, VoiceSlot } from "./doctor-search";
import type { DialectRegion } from "./dialect";

export type VoiceStage =
  | "problem"
  | "followup"
  | "summary"
  | "location"
  | "options"
  | "confirm"
  | "done";

/** Reply language, auto-detected from the caller's speech (bn/en/mixed → bn). */
export type VoiceLang = "bn" | "en";

export interface VoiceSession {
  id: string;
  userId: string;
  userKey: string; // user id or IP — for caps
  ip: string;
  organizationId: string;
  patientId: string | null;
  healthId: string | null; // Patient.mrn when resolved
  patientName: string;
  phone: string | null;
  consentToStoreTranscript: boolean;
  userLat: number | null;
  userLng: number | null;
  stage: VoiceStage;
  lang: VoiceLang;
  /**
   * Regional dialect detected from the caller's words or their area. Drives
   * vocabulary mirroring in the spoken reply (the voice accent stays standard).
   */
  dialect: DialectRegion | null;
  dialectUnconfirmedTurns: number;
  turns: number;
  followUpsAsked: number;
  /** How many times extra information was absorbed while re-confirming the summary. */
  summaryReasks: number;
  /** Consecutive utterances with no recognisable speech (drives the 2nd prompt). */
  misses: number;
  /** Consecutive brain (LLM) failures, for honest degradation logging. */
  brainFailures: number;
  /** Usage has been written to AuditLog exactly once. */
  logged: boolean;
  startedAt: number;
  warned150: boolean;
  ended: boolean;
  /** True when the previous call's problem was carried into this call. */
  carriedOver: boolean;
  // Collected conversation data
  symptomSummary: string;
  speciality: string | null;
  locationText: string | null;
  budget: number | null;
  femaleOnly: boolean;
  femaleHonestyNote: boolean; // we told the caller no female doctor is tagged nearby
  options: VoiceDoctor[];
  /** Broader result set so the caller can ask for "other doctors". */
  moreOptions: VoiceDoctor[];
  selectedDoctor: VoiceDoctor | null;
  selectedSlot: VoiceSlot | null;
  slotPublished: boolean;
  appointmentId: string | null;
  bookingReference: string | null;
  bookingInProgress: boolean;
  /** Monotonic id of the latest reply, so a stale stream request can be refused. */
  speechSeq: number;
  /** Text of the latest reply, streamed by /api/ai/voice/stream. */
  speechText: string;
  /**
   * True when synthesis failed part-way through the latest reply, so the caller
   * heard only the first part of it. Recorded rather than swallowed: a stream
   * that stops early is otherwise indistinguishable from a finished answer.
   */
  speechTruncated: boolean;
  transcript: { role: "user" | "assistant"; text: string }[];
  usage: VoiceUsage;
}

/** What is remembered about a caller between calls (expires; no audio, no transcript). */
export interface VoiceMemory {
  sessions: number;
  lastStartedAt: number;
  lastLang: VoiceLang;
  lastSummary: string;
  lastSpeciality: string | null;
  lastBooked: boolean;
}

const globalForVoice = globalThis as unknown as {
  voiceSessions?: Map<string, VoiceSession>;
  voiceDaily?: { day: string; total: number; byUser: Map<string, number>; byIp: Map<string, number>; estCostUsd: number };
  voiceMemory?: Map<string, VoiceMemory>;
};
const sessions: Map<string, VoiceSession> =
  globalForVoice.voiceSessions ?? (globalForVoice.voiceSessions = new Map());
const memory: Map<string, VoiceMemory> =
  globalForVoice.voiceMemory ?? (globalForVoice.voiceMemory = new Map());

/** Memory is kept this long after a call (default 10 minutes). */
export const VOICE_MEMORY_TTL_MS = (() => {
  const n = parseInt(process.env.VOICE_MEMORY_TTL_MINUTES || "10", 10);
  return (Number.isFinite(n) && n > 0 ? n : 10) * 60_000;
})();

/** A call opened again within this window counts as "re-opened recently". */
export const VOICE_REOPEN_WINDOW_MS = VOICE_MEMORY_TTL_MS;

export function getVoiceMemory(userId: string): VoiceMemory | null {
  const m = memory.get(userId);
  if (!m) return null;
  if (Date.now() - m.lastStartedAt > VOICE_MEMORY_TTL_MS) {
    memory.delete(userId);
    return null;
  }
  return m;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function daily() {
  const key = todayKey();
  if (!globalForVoice.voiceDaily || globalForVoice.voiceDaily.day !== key) {
    globalForVoice.voiceDaily = { day: key, total: 0, byUser: new Map(), byIp: new Map(), estCostUsd: 0 };
  }
  return globalForVoice.voiceDaily;
}

export function getDailySummary() {
  const d = daily();
  return { day: d.day, sessions: d.total, estCostUsd: Number(d.estCostUsd.toFixed(4)) };
}

/** Sessions become unreachable after this long without a request. */
export const SESSION_TTL_MS = 10 * 60 * 1000;

/**
 * Check daily caps BEFORE a session starts. Returns a Bengali refusal message
 * or null when the session may start. Fail-closed for cost (Limits Prompt §5).
 */
export function checkDailyCaps(userKey: string, ip: string): string | null {
  const d = daily();
  if (d.total >= VOICE_LIMITS.dailySessionCap) {
    return "দুঃখিত, আজকের জন্য ভয়েস সেবা বন্ধ আছে। কাল আবার চেষ্টা করুন, অথবা নিচে লিখে কথা বলুন।";
  }
  if ((d.byUser.get(userKey) || 0) >= VOICE_LIMITS.perUserDailyCap) {
    return "আপনি আজ অনেকবার কল করেছেন। কাল আবার চেষ্টা করুন, অথবা নিচে লিখে কথা বলুন।";
  }
  if ((d.byIp.get(ip) || 0) >= VOICE_LIMITS.perIpDailyCap) {
    return "দুঃখিত, আজকের জন্য ভয়েস সেবা বন্ধ আছে। কাল আবার চেষ্টা করুন, অথবা নিচে লিখে কথা বলুন।";
  }
  if (d.estCostUsd >= VOICE_LIMITS.dailyCostAlertUsd) {
    return "দুঃখিত, আজকের জন্য ভয়েস সেবা বন্ধ আছে। কাল আবার চেষ্টা করুন, অথবা নিচে লিখে কথা বলুন।";
  }
  return null;
}

export function createVoiceSession(init: {
  userId: string;
  ip: string;
  organizationId: string;
  patientName: string;
  phone: string | null;
  consentToStoreTranscript: boolean;
  userLat: number | null;
  userLng: number | null;
}): VoiceSession {
  // Drop long-expired records so neither map grows without bound. A session
  // that was abandoned (caller closed the tab) is counted for cost here.
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.startedAt > SESSION_TTL_MS) {
      if (!s.ended) endVoiceSession(s);
      sessions.delete(id);
    }
  }
  // One active session per user: starting a new call ends the previous one.
  // (Through endVoiceSession so its cost is counted exactly once.)
  for (const s of sessions.values()) {
    if (s.userId === init.userId && !s.ended) endVoiceSession(s);
  }
  const d = daily();
  d.total += 1;
  const userKey = init.userId || init.ip;
  d.byUser.set(userKey, (d.byUser.get(userKey) || 0) + 1);
  d.byIp.set(init.ip, (d.byIp.get(init.ip) || 0) + 1);

  const session: VoiceSession = {
    id: `vs_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    userId: init.userId,
    userKey,
    ip: init.ip,
    organizationId: init.organizationId,
    patientId: null,
    healthId: null,
    patientName: init.patientName,
    phone: init.phone,
    consentToStoreTranscript: init.consentToStoreTranscript,
    userLat: init.userLat,
    userLng: init.userLng,
    stage: "problem",
    lang: "bn",
    dialect: null,
    dialectUnconfirmedTurns: 0,
    turns: 0,
    followUpsAsked: 0,
    summaryReasks: 0,
    misses: 0,
    brainFailures: 0,
    logged: false,
    startedAt: now,
    warned150: false,
    ended: false,
    carriedOver: false,
    symptomSummary: "",
    speciality: null,
    locationText: null,
    budget: null,
    femaleOnly: false,
    femaleHonestyNote: false,
    options: [],
    moreOptions: [],
    selectedDoctor: null,
    selectedSlot: null,
    slotPublished: false,
    appointmentId: null,
    bookingReference: null,
    bookingInProgress: false,
    speechSeq: 0,
    speechText: "",
    speechTruncated: false,
    transcript: [],
    usage: emptyUsage(),
  };
  sessions.set(session.id, session);

  const prev = memory.get(init.userId);  memory.set(init.userId, {
    sessions: (prev?.sessions || 0) + 1,
    lastStartedAt: now,
    lastLang: prev?.lastLang || "bn",
    lastSummary: prev?.lastSummary || "",
    lastSpeciality: prev?.lastSpeciality || null,
    lastBooked: Boolean(prev?.lastBooked),
  });
  return session;
}

export function getVoiceSession(id: string): VoiceSession | null {
  const s = sessions.get(id);
  if (!s) return null;
  // Expire stale sessions so state cannot linger.
  if (Date.now() - s.startedAt > SESSION_TTL_MS) {
    sessions.delete(id);
    return null;
  }
  return s;
}

export function endVoiceSession(session: VoiceSession): void {
  if (session.ended) return; // count the estimated cost exactly once
  session.ended = true;
  const d = daily();
  d.estCostUsd += estimateCostUsd(session.usage);
  const prev = memory.get(session.userId);
  memory.set(session.userId, {
    sessions: prev?.sessions || 1,
    lastStartedAt: prev?.lastStartedAt || session.startedAt,
    lastLang: session.lang,
    lastSummary: session.symptomSummary || prev?.lastSummary || "",
    lastSpeciality: session.speciality || prev?.lastSpeciality || null,
    lastBooked: Boolean(session.appointmentId) || Boolean(prev?.lastBooked),
  });
  // Keep the record briefly for the slip/GET calls, then it expires via getVoiceSession TTL.
}

/** Remove a finished session record once its usage has been logged. */
export function deleteVoiceSession(id: string): void {
  sessions.delete(id);
}

export function elapsedSeconds(session: VoiceSession): number {
  return Math.floor((Date.now() - session.startedAt) / 1000);
}

/** Test helper: clear all in-memory voice state. */
export function __resetVoiceStoreForTests(): void {
  sessions.clear();
  memory.clear();
  globalForVoice.voiceDaily = undefined;
}
