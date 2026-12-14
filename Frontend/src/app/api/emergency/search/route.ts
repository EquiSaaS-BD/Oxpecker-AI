import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireSessionUser(request, ["doctor", "hospital", "admin", "assistant"]);
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const query = (url.searchParams.get("query") || "").trim().slice(0, 100);
  if (!query) return NextResponse.json({ success: true, count: 0, source: "database", results: [] });

  const digits = query.replace(/\D/g, "");
  const where: any = {
    organizationId: auth.user.organizationId,
    OR: [
      { fullName: { contains: query, mode: "insensitive" } },
      { cardNumber: { contains: query, mode: "insensitive" } },
    ],
  };
  if (digits.length >= 4) {
    where.OR.push({ phone: { contains: digits } }, { nidNumber: { contains: digits } });
  }

  try {
    const rows = await withDbTimeout(prisma.healthPassCard.findMany({
      where,
      take: 20,
      orderBy: { updatedAt: "desc" },
    }), 5000);
    const activeRows = rows.filter((row) => row.isActivated && Boolean(row.qrSignature));

    if (activeRows.length) {
      await withDbTimeout(prisma.auditLog.createMany({
        data: activeRows.map((row) => ({
          actorId: auth.user.id,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          organizationId: auth.user.organizationId,
          action: "EMERGENCY_LOOKUP",
          targetType: "HealthPassCard",
          targetId: row.id,
          reason: "Authenticated emergency patient lookup",
        })),
      }), 4000);
    }

    const results = activeRows.map((row) => {
      const meta = row.cardMeta && typeof row.cardMeta === "object" ? row.cardMeta as Record<string, unknown> : {};
      return {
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
        division: meta.division || "",
        zila: meta.zila || "",
        upazila: meta.upazila || "",
        address: meta.address || "",
        personal_phone: row.phone,
        emergency_contact_name: row.emergencyContact,
        emergency_contact_phone: meta.emergency_contact_phone || "",
        emergency_contact_relation: meta.emergency_contact_relation || "",
        allergies: Array.isArray(row.allergies) ? row.allergies : [],
        chronic_conditions: Array.isArray(row.chronicDiseases) ? row.chronicDiseases : [],
        current_medications: Array.isArray(row.medications) ? row.medications : [],
        face_verified: false,
        fingerprint_registered: false,
        issued_at: row.createdAt.toISOString(),
        expires_at: null,
        is_active: true,
      };
    });

    return NextResponse.json({ success: true, count: results.length, source: "database", results }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("EMERGENCY_HEALTHPASS_LOOKUP_FAILED", error);
    return NextResponse.json({ success: false, error: "Emergency records are temporarily unavailable." }, { status: 503 });
  }
}
