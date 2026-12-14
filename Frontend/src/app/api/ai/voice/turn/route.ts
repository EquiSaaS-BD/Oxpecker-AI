import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { handleVoiceTurn } from "@/lib/voice/conversation";
import { estimateCostUsd, VOICE_LIMITS } from "@/lib/voice/limits";
import { getVoiceSession } from "@/lib/voice/session-store";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/turn — one conversation turn.
 * Body: { sessionId, text } where text is the transcript of the caller's
 * utterance (from /api/ai/voice/transcribe, or the browser Web Speech
 * fallback). The state machine in conversation.ts decides the reply.
 * Per-session usage (tokens etc.) is logged to AuditLog when the session ends.
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ error: "ভয়েস সেবা এখন বন্ধ আছে।" }, { status: 404 });
  }
  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  if (!session || session.userId !== auth.user.id) {
    return NextResponse.json(
      { error: "কলটি শেষ হয়ে গেছে। আবার কল করুন, অথবা নিচে লিখে কথা বলুন।", sessionEnded: true },
      { status: 410 }
    );
  }
  if (session.ended) {
    return NextResponse.json({ error: "কলটি শেষ হয়ে গেছে।", sessionEnded: true }, { status: 410 });
  }

  const text = typeof body?.text === "string" ? body.text.slice(0, 1000) : "";
  const result = await handleVoiceTurn(session, auth.user, text);

  if (result.sessionEnded) {
    // Per-session cost/usage log (Limits Prompt §3). Transcript is stored
    // ONLY with consent AND VOICE_STORE_TRANSCRIPTS=true (Limits Prompt §4);
    // retention: delete after 30 days unless attached to a booking (ops task).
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
              appointmentId: session.appointmentId,
              usage: {
                sttSeconds: session.usage.sttSeconds,
                llmInputTokens: session.usage.llmInputTokens,
                llmOutputTokens: session.usage.llmOutputTokens,
                ttsChars: session.usage.ttsChars,
                dataBytes: session.usage.dataBytes,
              },
              estimatedCostUsd: Number(estimateCostUsd(session.usage).toFixed(5)),
              ...(session.consentToStoreTranscript && VOICE_LIMITS.storeTranscripts
                ? { transcript: session.transcript }
                : {}),
            } satisfies Prisma.InputJsonObject,
          },
        }),
        2000
      );
    } catch {
      // Logging must never break the call flow.
      console.warn("[Oxpecker Voice] session usage log failed", session.id);
    }
  }

  return NextResponse.json(result);
}
