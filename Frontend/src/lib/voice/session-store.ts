/**
 * Voice session store — in-memory (per process), mirroring the existing
 * rate-limit helper's approach. Sessions are short (≤180s) and single-flow,
 * so an in-memory store is acceptable for the MVP; caps are best-effort on a
 * multi-instance deployment (same caveat as src/lib/rate-limit.ts).
 * No raw audio is ever stored here — only state and (optionally) transcripts.
 */
import { emptyUsage, estimateCostUsd, VOICE_LIMITS, type VoiceUsage } from "./limits";
import type { VoiceDoctor, VoiceSlot } from "./doctor-search";

export type VoiceStage =
  | "problem"
  | "followup"
  | "summary"
  | "location"
  | "options"
  | "confirm"
  | "done";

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
  turns: number;
  followUpsAsked: number;
  startedAt: number;
  warned150: boolean;
  ended: boolean;
  // Collected conversation data
  symptomSummary: string;
  speciality: string | null;
  locationText: string | null;
  budget: number | null;
  femaleOnly: boolean;
  femaleHonestyNote: boolean; // we told the caller no female doctor is tagged nearby
  options: VoiceDoctor[];
  selectedDoctor: VoiceDoctor | null;
  selectedSlot: VoiceSlot | null;
  slotPublished: boolean;
  appointmentId: string | null;
  bookingReference: string | null;
  transcript: { role: "user" | "assistant"; text: string }[];
  usage: VoiceUsage;
}

const globalForVoice = globalThis as unknown as {
  voiceSessions?: Map<string, VoiceSession>;
  voiceDaily?: { day: string; total: number; byUser: Map<string, number>; byIp: Map<string, number>; estCostUsd: number };
};
const sessions: Map<string, VoiceSession> =
  globalForVoice.voiceSessions ?? (globalForVoice.voiceSessions = new Map());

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
  // One active session per user: starting a new call ends the previous one.
  for (const s of sessions.values()) {
    if (s.userId === init.userId && !s.ended) s.ended = true;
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
    turns: 0,
    followUpsAsked: 0,
    startedAt: Date.now(),
    warned150: false,
    ended: false,
    symptomSummary: "",
    speciality: null,
    locationText: null,
    budget: null,
    femaleOnly: false,
    femaleHonestyNote: false,
    options: [],
    selectedDoctor: null,
    selectedSlot: null,
    slotPublished: false,
    appointmentId: null,
    bookingReference: null,
    transcript: [],
    usage: emptyUsage(),
  };
  sessions.set(session.id, session);
  return session;
}

export function getVoiceSession(id: string): VoiceSession | null {
  const s = sessions.get(id);
  if (!s) return null;
  // Expire stale sessions (10 minutes) so state cannot linger.
  if (Date.now() - s.startedAt > 10 * 60 * 1000) {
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
  // Keep the record briefly for the slip/GET calls, then it expires via getVoiceSession TTL.
}

export function elapsedSeconds(session: VoiceSession): number {
  return Math.floor((Date.now() - session.startedAt) / 1000);
}
