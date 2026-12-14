import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ cardNumber: string }> }) {
  const auth = await requireSessionUser(request, ["doctor", "hospital", "admin", "assistant"]);
  if (auth.error) return auth.error;

  try {
    const { cardNumber } = await context.params;
    const row = await withDbTimeout(prisma.healthPassCard.findFirst({
      where: { cardNumber: decodeURIComponent(cardNumber).slice(0, 80), organizationId: auth.user.organizationId },
    }), 4500);
    if (!row || !row.isActivated || !row.qrSignature) {
      return NextResponse.json({ error: "HealthPass is unavailable or not verified." }, { status: 404 });
    }

    await withDbTimeout(prisma.auditLog.create({
      data: {
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        organizationId: auth.user.organizationId,
        action: "QR_SCAN",
        targetType: "HealthPassCard",
        targetId: row.id,
        reason: "Authenticated HealthPass QR scan",
      },
    }), 3500);

    const meta = row.cardMeta && typeof row.cardMeta === "object" ? row.cardMeta as Record<string, unknown> : {};
    return NextResponse.json({
      card: {
        id: row.id,
        patient_id: row.patientId,
        card_number: row.cardNumber,
        patient_name: row.fullName,
        english_name: row.fullName,
        patient_image: row.photoUrl,
        date_of_birth: row.dateOfBirth,
        gender: row.gender,
        blood_group: row.bloodGroup,
        nid_number: row.nidNumber,
        verification_status: "verified",
        is_activated: true,
        allergies: Array.isArray(row.allergies) ? row.allergies : [],
        chronic_conditions: Array.isArray(row.chronicDiseases) ? row.chronicDiseases : [],
        current_medications: Array.isArray(row.medications) ? row.medications : [],
        emergency_contact_name: row.emergencyContact,
        emergency_contact_phone: meta.emergency_contact_phone || "",
        emergency_contact_relation: meta.emergency_contact_relation || "",
        personal_phone: row.phone || "",
        issued_at: row.createdAt.toISOString(),
        is_active: true,
      },
      // No visit history is connected to HealthPass in the current database schema.
      visits: [],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("HEALTHPASS_QR_SCAN_FAILED", error);
    return NextResponse.json({ error: "HealthPass could not be loaded." }, { status: 503 });
  }
}
