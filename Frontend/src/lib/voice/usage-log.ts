/**
 * Voice session usage log — written ONCE when a call ends, by whichever route
 * observes the end (the last turn, or POST /api/ai/voice/end when the caller
 * presses Cancel).
 *
 * Transcripts are stored ONLY with consent AND VOICE_STORE_TRANSCRIPTS=true.
 * Retention target: delete after 30 days unless attached to a completed
 * booking (operational task — review the AuditLog rows monthly).
 */
import { prisma, withDbTimeout } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { estimateCostUsd, VOICE_LIMITS } from "./limits";
import { deleteVoiceSession, endVoiceSession, type VoiceSession } from "./session-store";

/** Ends the session (if still active) and logs its usage. Never throws. */
export async function logVoiceSessionUsage(session: VoiceSession): Promise<void> {
  endVoiceSession(session);
  if (session.logged) return;
  session.logged = true;
  try {
    await withDbTimeout(
      prisma.auditLog.create({
        data: {
          actorId: session.userId,
          actorName: session.patientName,
          actorRole: "patient",
          organizationId: session.organizationId,
          action: "VOICE_SESSION",
          targetType: "VoiceSession",
          targetId: session.id,
          metadata: {
            turns: session.turns,
            stage: session.stage,
            lang: session.lang,
            appointmentId: session.appointmentId,
            usage: JSON.parse(JSON.stringify(session.usage)) as Prisma.InputJsonValue,
            estimatedCostUsd: Number(estimateCostUsd(session.usage).toFixed(5)),
            ...(session.consentToStoreTranscript && VOICE_LIMITS.storeTranscripts
              ? { transcript: session.transcript }
              : {}),
          },
        },
      }),
      2000
    );
  } catch {
    // Logging must never break the call flow.
    console.warn("[Oxpecker Voice] session usage log failed", session.id);
  }
  deleteVoiceSession(session.id);
}
