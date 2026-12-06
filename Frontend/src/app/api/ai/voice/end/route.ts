import { NextRequest, NextResponse } from "next/server";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { logVoiceSessionUsage } from "@/lib/voice/usage-log";
import { getVoiceSession } from "@/lib/voice/session-store";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ai/voice/end — the caller pressed Cancel (or closed the tab).
 * Body: { sessionId }.
 *
 * Ends the session and writes its usage log exactly once. Idempotent: an
 * unknown, expired or already-ended session still returns 200, because the
 * goal (the call is over and accounted for) is already true.
 */
export async function POST(req: NextRequest) {
  if (!isVoiceAssistantEnabled()) {
    return NextResponse.json({ enabled: false }, { status: 404 });
  }
  const limited = checkRateLimit(req, "voice-end", 30, 60_000);
  if (limited) return limited;

  const auth = await requireSessionUser(req);
  if (auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const session = typeof body?.sessionId === "string" ? getVoiceSession(body.sessionId) : null;
  if (!session) return NextResponse.json({ ok: true, alreadyEnded: true });
  if (session.userId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  if (session.ended) {
    // Already ended by the last turn; make sure the log is flushed.
    void logVoiceSessionUsage(session);
    return NextResponse.json({ ok: true, alreadyEnded: true });
  }
  await logVoiceSessionUsage(session);
  return NextResponse.json({ ok: true, alreadyEnded: false });
}
