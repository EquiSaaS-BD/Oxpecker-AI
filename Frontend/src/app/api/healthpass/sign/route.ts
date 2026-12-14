import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import { encodeOfflineQRPayload, decodeOfflineQRPayload } from "@/lib/healthpass-offline-qr";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (!process.env.HEALTHPASS_QR_SECRET?.trim()) {
    return NextResponse.json({ error: "HealthPass QR signing is not configured." }, { status: 503 });
  }

  if (body.action === "issue") {
    const auth = await requireSessionUser(request, ["patient"]);
    if (auth.error) return auth.error;
    try {
      const card = await withDbTimeout(prisma.healthPassCard.findFirst({ where: { patientId: auth.user.id } }), 4000);
      if (!card || !card.isActivated || !card.qrSignature) {
        return NextResponse.json({ error: "HealthPass must be verified and activated before QR issuance." }, { status: 409 });
      }
      const meta = card.cardMeta && typeof card.cardMeta === "object" ? card.cardMeta as Record<string, unknown> : {};
      const qrUrl = encodeOfflineQRPayload({
        version: 1,
        healthId: card.cardNumber,
        fullName: card.fullName,
        bloodGroup: card.bloodGroup || "",
        dateOfBirth: card.dateOfBirth || "",
        emergencyContact: typeof meta.emergency_contact_phone === "string" ? meta.emergency_contact_phone : "",
        emergencyContactName: card.emergencyContact || "",
        knownAllergies: Array.isArray(card.allergies) ? card.allergies as string[] : [],
        chronicDiseases: Array.isArray(card.chronicDiseases) ? card.chronicDiseases.map((item: any) => typeof item === "string" ? item : item?.name).filter(Boolean) : [],
        currentMedications: Array.isArray(card.medications) ? card.medications.map((item: any) => typeof item === "string" ? item : item?.name).filter(Boolean) : [],
      }, new URL(request.url).origin);
      return NextResponse.json({ success: true, qrUrl }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error("HEALTHPASS_QR_ISSUE_FAILED", error);
      return NextResponse.json({ error: "HealthPass QR could not be issued." }, { status: 503 });
    }
  }

  if (body.action !== "verify" || typeof body.qrData !== "string") {
    return NextResponse.json({ error: "Only verified QR scan requests are supported." }, { status: 400 });
  }
  const auth = await requireSessionUser(request, ["doctor", "hospital", "admin", "assistant"]);
  if (auth.error) return auth.error;

  try {
    const decoded = decodeOfflineQRPayload(body.qrData);
    if (!decoded?.signatureVerified || !decoded.healthId) {
      return NextResponse.json({ error: "QR signature is invalid or expired." }, { status: 400 });
    }
    const card = await withDbTimeout(prisma.healthPassCard.findFirst({
      where: { cardNumber: decoded.healthId, organizationId: auth.user.organizationId, isActivated: true },
    }), 4000);
    if (!card || !card.qrSignature) return NextResponse.json({ error: "HealthPass is not active or verified." }, { status: 404 });

    await withDbTimeout(prisma.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        organizationId: auth.user.organizationId,
        action: "QR_SCAN",
        targetType: "HealthPassCard",
        targetId: card.id,
        reason: "Authenticated signed HealthPass QR scan",
      },
    }), 3500);

    const meta = card.cardMeta && typeof card.cardMeta === "object" ? card.cardMeta as Record<string, unknown> : {};
    return NextResponse.json({
      success: true,
      profile: {
        version: 1,
        healthId: card.cardNumber,
        fullName: card.fullName,
        bloodGroup: card.bloodGroup || "",
        dateOfBirth: card.dateOfBirth || "",
        emergencyContact: typeof meta.emergency_contact_phone === "string" ? meta.emergency_contact_phone : "",
        emergencyContactName: card.emergencyContact || "",
        knownAllergies: Array.isArray(card.allergies) ? card.allergies : [],
        chronicDiseases: Array.isArray(card.chronicDiseases) ? card.chronicDiseases : [],
        currentMedications: Array.isArray(card.medications) ? card.medications : [],
        signatureVerified: true,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("HEALTHPASS_QR_VERIFY_FAILED", error);
    return NextResponse.json({ error: "HealthPass could not be verified or access could not be audited." }, { status: 503 });
  }
}
