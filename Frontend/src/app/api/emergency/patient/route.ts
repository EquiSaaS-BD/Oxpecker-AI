import { NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import { checkRateLimit } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const rateErr = checkRateLimit(request, "emergency-patient", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireSessionUser(request, ["doctor", "hospital", "admin"]);
  if (auth.error) return auth.error;
  const sessionUser = auth.user;

  try {
    const { searchParams } = new URL(request.url);
    const rawQuery = (
      searchParams.get("query") ||
      searchParams.get("cardId") ||
      searchParams.get("uhid") ||
      searchParams.get("id")
    )?.trim();
    const doctorName = sessionUser.name;
    const reason = searchParams.get("reason")?.trim();
    if (!reason || reason.length < 10 || reason.length > 500) {
      return NextResponse.json({ error: "A specific emergency access reason (10–500 characters) is required." }, { status: 400 });
    }

    if (!rawQuery) {
      return NextResponse.json({ error: "UHID, NID, or Phone query parameter is required" }, { status: 400 });
    }

    // Strict input sanitization to prevent PostgREST .or() filter injection
    const query = rawQuery.replace(/[^a-zA-Z0-9\-\+\s@.]/g, "").trim().slice(0, 64);
    if (!query) {
      return NextResponse.json({ error: "Invalid emergency query format" }, { status: 400 });
    }

    await withDbTimeout(
      prisma.auditLog.create({
        data: {
          actorId: sessionUser.id,
          actorName: doctorName,
          actorRole: sessionUser.role,
          organizationId: sessionUser.organizationId || "org-default",
          action: "EMERGENCY_LOOKUP",
          targetType: "HealthPassCard",
          targetId: query,
          reason,
        },
      }),
      3000
    );

    const card = await withDbTimeout(
      prisma.healthPassCard.findFirst({
        where: {
          organizationId: sessionUser.organizationId,
          OR: [{ cardNumber: query }, { nidNumber: query }, { phone: query }],
        },
      }),
      3000
    );
    if (!card) return NextResponse.json({ error: "No patient record found for the provided identifier" }, { status: 404 });

    return NextResponse.json({
      success: true,
      source: "database",
      patient: {
        uhid: card.cardNumber,
        nid: card.nidNumber,
        fullName: card.fullName,
        phone: card.phone,
        dateOfBirth: card.dateOfBirth,
        gender: card.gender,
        bloodGroup: card.bloodGroup,
        severeAllergies: card.allergies || [],
        chronicConditions: card.chronicDiseases || [],
        activeMedications: card.medications || [],
        emergencyContactPhone: card.emergencyContact,
      },
    });
  } catch (err: any) {
    console.error("Emergency patient API error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
