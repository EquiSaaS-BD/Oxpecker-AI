import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/server-auth";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const auth = await requireSessionUser(request, ["doctor", "hospital", "admin"]);
  if (auth.error) return auth.error;
  const rateErr = checkRateLimit(request, `emergency-visual-search:${auth.user.id}`, 5, 60_000);
  if (rateErr) return rateErr;

  // Pixel histograms are not identity verification. Never expose candidate patient records
  // or report a face match until a trusted biometric provider is configured.
  return NextResponse.json({
    success: false,
    code: "BIOMETRIC_PROVIDER_UNAVAILABLE",
    error: "নির্ভরযোগ্য face verification provider সংযুক্ত নেই; visual identity search বন্ধ আছে।",
  }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
