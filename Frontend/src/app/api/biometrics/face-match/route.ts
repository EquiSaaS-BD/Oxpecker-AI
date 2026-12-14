import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/server-auth";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const auth = await requireSessionUser(request, ["patient", "doctor", "hospital", "admin"]);
  if (auth.error) return auth.error;
  const rateErr = checkRateLimit(request, `biometrics-face-match:${auth.user.id}`, 10, 60_000);
  if (rateErr) return rateErr;

  // Byte histograms and image similarity are not biometric identity verification.
  // Do not return a fabricated match, score, or liveness result.
  return NextResponse.json({
    success: false,
    code: "BIOMETRIC_PROVIDER_UNAVAILABLE",
    error: "নির্ভরযোগ্য face verification provider সংযুক্ত নেই; কোনো match তৈরি করা হয়নি।",
  }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
