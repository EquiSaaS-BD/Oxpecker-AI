import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import { getOrProvisionDbUserByEmail, normalizeEmail } from "@/lib/auth-registry";
import { buildAuthoritativeProfile, isValidAvatarValue } from "@/lib/profile-server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  const { user: sessionUser } = auth;
  const email = normalizeEmail(sessionUser.email);

  let imageValue = "";
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (file && file instanceof File) {
      if (!file.type.startsWith("image/")) {
        return noStoreJson({ error: "Uploaded file must be a valid image." }, 400);
      }
      if (file.size > 2 * 1024 * 1024) {
        return noStoreJson({ error: "Image file size must be under 2MB." }, 400);
      }
      const buf = Buffer.from(await file.arrayBuffer());
      imageValue = `data:${file.type};base64,${buf.toString("base64")}`;
    } else if (typeof formData?.get("image") === "string") {
      imageValue = String(formData.get("image") || "");
    }
  } else {
    const body = await request.json().catch(() => null);
    imageValue = String(body?.image || body?.avatarUrl || "");
  }

  if (!isValidAvatarValue(imageValue)) {
    return noStoreJson(
      { error: "Please provide a valid image (PNG/JPEG/WebP under 2MB)." },
      400
    );
  }

  try {
    const dbUser = await getOrProvisionDbUserByEmail(email, sessionUser);
    if (!dbUser) {
      return noStoreJson({ error: "User account not found." }, 404);
    }

    const updated = await withDbTimeout(
      prisma.user.update({
        where: { email },
        data: { avatarUrl: imageValue.trim() },
      }),
      5000
    );

    if (updated.role === "patient") {
      try {
        await withDbTimeout(
          prisma.patient.updateMany({
            where: { OR: [{ email }, { id: updated.id }] },
            data: { photoUrl: updated.avatarUrl },
          }),
          3000
        );
        await withDbTimeout(
          prisma.healthPassCard.updateMany({
            where: { patientId: updated.id },
            data: { photoUrl: updated.avatarUrl },
          }),
          3000
        );
      } catch {}
    }

    // Re-read the database record directly to confirm persistence
    const verifiedRow = await withDbTimeout(
      prisma.user.findUnique({
        where: { email },
        select: { avatarUrl: true },
      }),
      3000
    );

    const profile = await buildAuthoritativeProfile(email, sessionUser);
    return noStoreJson({
      success: true,
      avatarUrl: verifiedRow?.avatarUrl || updated.avatarUrl,
      profile,
    });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to save profile photo to database." },
      500
    );
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireSessionUser(request);
  if (auth.error) return auth.error;

  const email = normalizeEmail(auth.user.email);
  try {
    const dbUser = await getOrProvisionDbUserByEmail(email, auth.user);
    if (!dbUser) {
      return noStoreJson({ error: "User account not found." }, 404);
    }

    await withDbTimeout(
      prisma.user.update({
        where: { email },
        data: { avatarUrl: null },
      }),
      5000
    );

    if (dbUser.role === "patient") {
      try {
        await withDbTimeout(
          prisma.healthPassCard.updateMany({
            where: { patientId: dbUser.id },
            data: { photoUrl: null },
          }),
          3000
        );
      } catch {}
    }

    const profile = await buildAuthoritativeProfile(email, auth.user);
    return noStoreJson({ success: true, avatarUrl: null, profile });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to remove profile photo from database." },
      500
    );
  }
}
