import { NextRequest, NextResponse } from "next/server";
import { prisma, withDbTimeout } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/server-auth";
import {
  SEEDED_DEMO_ACCOUNTS,
  getOrProvisionDbUserByEmail,
  hashPasswordScrypt,
  isValidEmailFormat,
  normalizeEmail,
} from "@/lib/auth-registry";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

const ALLOWED_ROLES = new Set(["patient", "doctor", "hospital", "assistant", "admin"]);
const ALLOWED_STATUSES = new Set(["active", "pending", "banned"]);

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

async function ensureSeededUsersInDb() {
  for (const seeded of Object.values(SEEDED_DEMO_ACCOUNTS)) {
    await getOrProvisionDbUserByEmail(seeded.email);
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireSessionUser(request, ["admin"]);
  if (auth.error) return auth.error;

  try {
    await ensureSeededUsersInDb();
    const rows = await withDbTimeout(
      prisma.user.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          phone: true,
          organizationId: true,
          doctorId: true,
          assistantId: true,
          createdAt: true,
        },
      }),
      5000
    );

    const users = rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      status: u.status,
      phone: u.phone || "",
      organizationId: u.organizationId,
      doctorId: u.doctorId || undefined,
      assistantId: u.assistantId || undefined,
      joinDate: u.createdAt.toISOString().split("T")[0],
      password: "••••••••",
    }));

    return noStoreJson({
      success: true,
      dbConnected: true,
      count: users.length,
      users,
    });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to fetch users from PostgreSQL.", dbConnected: false },
      500
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSessionUser(request, ["admin"]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return noStoreJson({ error: "Invalid request payload." }, 400);
  }

  const name = String(body.name || "").trim();
  const email = normalizeEmail(body.email || "");
  const password = String(body.password || "");
  const role = String(body.role || "patient").trim().toLowerCase();
  const status = String(body.status || "active").trim().toLowerCase();

  if (name.length < 2 || name.length > 120) {
    return noStoreJson({ error: "Name must be between 2 and 120 characters." }, 400);
  }
  if (!email || !isValidEmailFormat(email)) {
    return noStoreJson({ error: "Please provide a valid email address." }, 400);
  }
  if (password.length < 6) {
    return noStoreJson({ error: "Password must be at least 6 characters." }, 400);
  }
  if (!ALLOWED_ROLES.has(role)) {
    return noStoreJson({ error: "Invalid role specified." }, 400);
  }
  if (!ALLOWED_STATUSES.has(status)) {
    return noStoreJson({ error: "Invalid account status specified." }, 400);
  }

  try {
    const existing = await withDbTimeout(
      prisma.user.findUnique({ where: { email } }),
      4000
    );
    if (existing) {
      return noStoreJson({ error: "A user with this email already exists." }, 409);
    }

    const created = await withDbTimeout(
      prisma.user.create({
        data: {
          name,
          email,
          passwordHash: hashPasswordScrypt(password),
          role,
          status,
          phone: body.phone ? String(body.phone).trim() : null,
          organizationId: role === "hospital" ? `org-${Date.now()}` : "org-default",
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          phone: true,
          createdAt: true,
        },
      }),
      5000
    );

    return noStoreJson(
      {
        success: true,
        user: {
          ...created,
          joinDate: created.createdAt.toISOString().split("T")[0],
          password: "••••••••",
        },
      },
      201
    );
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to create user in PostgreSQL." },
      500
    );
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireSessionUser(request, ["admin"]);
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !body.id) {
    return noStoreJson({ error: "User id and update payload are required." }, 400);
  }

  const data: Record<string, any> = {};
  if (body.name !== undefined) {
    const name = String(body.name || "").trim();
    if (name.length < 2 || name.length > 120) {
      return noStoreJson({ error: "Name must be between 2 and 120 characters." }, 400);
    }
    data.name = name;
  }
  if (body.role !== undefined) {
    const role = String(body.role).trim().toLowerCase();
    if (!ALLOWED_ROLES.has(role)) {
      return noStoreJson({ error: "Invalid role specified." }, 400);
    }
    data.role = role;
  }
  if (body.status !== undefined) {
    const status = String(body.status).trim().toLowerCase();
    if (!ALLOWED_STATUSES.has(status)) {
      return noStoreJson({ error: "Invalid status specified." }, 400);
    }
    data.status = status;
  }
  if (body.phone !== undefined) {
    data.phone = String(body.phone || "").trim() || null;
  }
  if (body.password && String(body.password) !== "••••••••") {
    if (String(body.password).length < 6) {
      return noStoreJson({ error: "Password must be at least 6 characters." }, 400);
    }
    data.passwordHash = hashPasswordScrypt(String(body.password));
  }

  try {
    const updated = await withDbTimeout(
      prisma.user.update({
        where: { id: String(body.id) },
        data,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          phone: true,
          createdAt: true,
        },
      }),
      5000
    );

    return noStoreJson({
      success: true,
      user: {
        ...updated,
        joinDate: updated.createdAt.toISOString().split("T")[0],
        password: "••••••••",
      },
    });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to update user in PostgreSQL." },
      500
    );
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireSessionUser(request, ["admin"]);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return noStoreJson({ error: "User id is required." }, 400);
  }
  if (id === auth.user.id) {
    return noStoreJson({ error: "Cannot delete your own administrator account." }, 400);
  }

  try {
    await withDbTimeout(
      prisma.user.delete({ where: { id } }),
      5000
    );
    return noStoreJson({ success: true, id });
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Failed to delete user from PostgreSQL." },
      500
    );
  }
}
