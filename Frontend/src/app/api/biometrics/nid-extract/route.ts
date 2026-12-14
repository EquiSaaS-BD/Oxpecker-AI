import { NextRequest, NextResponse } from "next/server";
import { callMultimodalVision } from "@/lib/vision-engine";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireSessionUser } from "@/lib/server-auth";

const NID_EXTRACTION_PROMPT = `Read only clearly visible text from this identity-card image. Return strict JSON with optional fields nid, name_en, name_bn, dob, gender, blood_group, father_name, mother_name, address, zila, upazila, post_code. Use an empty string for unreadable or absent fields. This is OCR only: do not infer, invent, or claim identity verification. Return JSON only.`;

export async function POST(request: NextRequest) {
  const auth = await requireSessionUser(request, ["patient", "doctor", "hospital", "admin"]);
  if (auth.error) return auth.error;
  const rateErr = checkRateLimit(request, `biometrics-nid-extract:${auth.user.id}`, 10, 60_000);
  if (rateErr) return rateErr;

  try {
    const body = await request.json();
    if (typeof body?.image !== "string") {
      return NextResponse.json({ success: false, error: "NID image is required." }, { status: 400 });
    }
    if (body.image.length > 7_000_000) {
      return NextResponse.json({ success: false, error: "NID image exceeds the 5 MB limit." }, { status: 413 });
    }
    const mime = body.image.match(/^data:(image\/(?:jpeg|png|webp));base64,/i)?.[1];
    if (!mime) return NextResponse.json({ success: false, error: "Upload a JPEG, PNG, or WebP image." }, { status: 400 });
    const bytes = Buffer.from(body.image.split(",", 2)[1] || "", "base64");
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
      return NextResponse.json({ success: false, error: "NID image is empty or exceeds the 5 MB limit." }, { status: 400 });
    }

    const result = await callMultimodalVision(bytes, mime, NID_EXTRACTION_PROMPT, "Extract only visible text; do not verify identity.");
    const match = result.rawText.match(/\{[\s\S]*\}/);
    if (!match) return NextResponse.json({ success: false, error: "OCR provider returned no readable fields." }, { status: 502 });
    const parsed = JSON.parse(match[0]);
    const fields = ["nid", "name_en", "name_bn", "dob", "gender", "blood_group", "father_name", "mother_name", "address", "zila", "upazila", "post_code"] as const;
    const data = Object.fromEntries(fields.map((key) => [key, typeof parsed[key] === "string" ? parsed[key].trim().slice(0, 300) : ""]));
    return NextResponse.json({
      success: true,
      data: { ...data, photo: body.image },
      extracted_from: result.provider || "vision_ocr",
      verified: false,
      message: "OCR output is unverified. Check all fields against the original card.",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("NID_OCR_PROVIDER_FAILED", error);
    return NextResponse.json({
      success: false,
      code: "NID_OCR_PROVIDER_UNAVAILABLE",
      error: "NID image could not be read. No identity data was returned.",
    }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
