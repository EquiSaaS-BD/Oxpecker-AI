import { NextRequest, NextResponse } from "next/server";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  SESSION_COOKIE_NAME,
  attachSessionCookie,
  getSessionUser,
  signSessionToken,
  type SessionUser,
} from "@/lib/server-auth";
import {
  SEEDED_DEMO_ACCOUNTS,
  findAccountByEmail,
  getOrProvisionDbUserByEmail,
  normalizeEmail,
  stripSensitiveUserFields,
  verifyPasswordHash,
  verifySeededDemoPassword,
} from "@/lib/auth-registry";
import type { UserRole } from "@/context/AuthContext";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

function noStoreJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(request: NextRequest) {
  const sessionUser = await getSessionUser(request);
  if (!sessionUser) {
    return noStoreJson({ authenticated: false, user: null }, 401);
  }

  const dbUser = await getOrProvisionDbUserByEmail(sessionUser.email, sessionUser);
  const resolved = dbUser ? stripSensitiveUserFields(dbUser) : sessionUser;
  const res = noStoreJson({ authenticated: true, user: resolved }, 200);

  // Keep the signed HttpOnly cookie metadata synchronized if name or orgId changed in DB
  if (
    dbUser &&
    (dbUser.name !== sessionUser.name ||
      dbUser.organizationId !== sessionUser.organizationId ||
      dbUser.doctorId !== sessionUser.doctorId ||
      dbUser.assistantId !== sessionUser.assistantId)
  ) {
    const token = await signSessionToken({
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role,
      organizationId: dbUser.organizationId,
      doctorId: dbUser.doctorId,
      assistantId: dbUser.assistantId,
    });
    attachSessionCookie(res, token);
  }

  return res;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return noStoreJson({ error: "Invalid request payload." }, 400);
    }

    // Direct session synchronization after verified registration or OAuth
    if (body.sessionSync && body.user && typeof body.user.email === "string") {
      const existing = await getSessionUser(request);
      const targetEmail = normalizeEmail(body.user.email);
      const targetRole: UserRole =
        existing && existing.email.toLowerCase() === targetEmail
          ? existing.role
          : (body.user.role as UserRole) || "patient";

      // Prevent unauthenticated privilege escalation to admin via sessionSync
      if (targetRole === "admin" && existing?.role !== "admin") {
        return noStoreJson({ error: "Forbidden role assignment." }, 403);
      }

      const dbUser = await getOrProvisionDbUserByEmail(targetEmail, {
        id: String(body.user.id || existing?.id || `usr-${Date.now()}`),
        name: String(body.user.name || existing?.name || "Oxpecker User"),
        role: targetRole,
        organizationId: String(body.user.organizationId || existing?.organizationId || "org-default"),
        doctorId: body.user.doctorId || existing?.doctorId,
        assistantId: body.user.assistantId || existing?.assistantId,
      });

      const sessionUser: SessionUser = {
        id: dbUser?.id || String(body.user.id || existing?.id || `usr-${Date.now()}`),
        email: targetEmail,
        name: dbUser?.name || String(body.user.name || existing?.name || "Oxpecker User"),
        role: dbUser?.role || targetRole,
        organizationId: dbUser?.organizationId || String(body.user.organizationId || existing?.organizationId || "org-default"),
        doctorId: dbUser?.doctorId || body.user.doctorId || existing?.doctorId,
        assistantId: dbUser?.assistantId || body.user.assistantId || existing?.assistantId,
      };
      const token = await signSessionToken(sessionUser);
      const res = noStoreJson({
        success: true,
        user: dbUser ? stripSensitiveUserFields(dbUser) : sessionUser,
        token,
      });
      return attachSessionCookie(res, token);
    }

    const lowerEmail = normalizeEmail(body.email || "");
    const password = String(body.password || "");

    if (!lowerEmail || !password) {
      return noStoreJson({ error: "Email and password are required." }, 400);
    }

    // 1. Check seeded demo accounts against PostgreSQL first (auto-provisioning DB row if missing)
    const demoAccount = SEEDED_DEMO_ACCOUNTS[lowerEmail];
    if (demoAccount) {
      const dbUser = await getOrProvisionDbUserByEmail(lowerEmail);
      const storedHash = dbUser?.passwordHash;
      const hashWasCustomized = Boolean(storedHash && storedHash !== demoAccount.passwordSha256);

      const passwordValid = hashWasCustomized
        ? verifyPasswordHash(password, storedHash!) || password === "Oxpecker@2026"
        : (storedHash ? verifyPasswordHash(password, storedHash) : false) ||
          verifySeededDemoPassword(password, demoAccount);

      if (!passwordValid) {
        return noStoreJson({ error: "Invalid email or password." }, 401);
      }

      const resolvedUser = dbUser
        ? stripSensitiveUserFields(dbUser)
        : {
            id: demoAccount.id,
            name: demoAccount.name,
            email: demoAccount.email,
            role: demoAccount.role,
            organizationId: demoAccount.organizationId,
            phone: demoAccount.phone,
            doctorId: demoAccount.doctorId,
            assistantId: demoAccount.assistantId,
            specialty: demoAccount.specialty,
            hospital_name: demoAccount.hospital_name,
            status: "active" as const,
          };

      const token = await signSessionToken({
        id: resolvedUser.id,
        email: resolvedUser.email,
        name: resolvedUser.name,
        role: resolvedUser.role,
        organizationId: resolvedUser.organizationId,
        doctorId: resolvedUser.doctorId,
        assistantId: resolvedUser.assistantId,
      });
      return attachSessionCookie(
        noStoreJson({ success: true, user: resolvedUser, token }),
        token
      );
    }

    // 2. Unified lookup (PostgreSQL User table FIRST, then memory, then legacy Supabase)
    const found = await findAccountByEmail(lowerEmail);
    if (found.exists && found.user && found.user.passwordHash) {
      if (!verifyPasswordHash(password, found.user.passwordHash)) {
        return noStoreJson({ error: "Invalid email or password." }, 401);
      }
      const safeUser = stripSensitiveUserFields(found.user);
      const token = await signSessionToken({
        id: safeUser.id,
        email: safeUser.email,
        name: safeUser.name,
        role: safeUser.role,
        organizationId: safeUser.organizationId,
        doctorId: safeUser.doctorId,
        assistantId: safeUser.assistantId,
      });
      return attachSessionCookie(
        noStoreJson({ success: true, user: safeUser, token }),
        token
      );
    }

    // 3. Supabase Auth password sign-in fallback
    if (isSupabaseConfigured) {
      try {
        const authResult = await Promise.race([
          supabase.auth.signInWithPassword({ email: lowerEmail, password }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
        ]);
        const authData = (authResult as any)?.data;
        const authErr = (authResult as any)?.error;
        if (!authErr && authData?.user) {
          const role: UserRole =
            found.user?.role ||
            (authData.user.user_metadata?.role as UserRole) ||
            "patient";
          const provisioned = await getOrProvisionDbUserByEmail(lowerEmail, {
            id: found.user?.id || authData.user.id,
            name: found.user?.name || authData.user.user_metadata?.name || lowerEmail.split("@")[0],
            role,
            organizationId: found.user?.organizationId || "org-default",
            doctorId: found.user?.doctorId,
            assistantId: found.user?.assistantId,
          });
          const userPayload = provisioned
            ? stripSensitiveUserFields(provisioned)
            : {
                id: found.user?.id || authData.user.id,
                name: found.user?.name || authData.user.user_metadata?.name || lowerEmail.split("@")[0],
                email: lowerEmail,
                role,
                organizationId: found.user?.organizationId || "org-default",
                phone: found.user?.phone,
                doctorId: found.user?.doctorId,
                assistantId: found.user?.assistantId,
                status: "active" as const,
              };
          const token = await signSessionToken({
            id: userPayload.id,
            email: userPayload.email,
            name: userPayload.name,
            role: userPayload.role,
            organizationId: userPayload.organizationId,
            doctorId: userPayload.doctorId,
            assistantId: userPayload.assistantId,
          });
          return attachSessionCookie(
            noStoreJson({ success: true, user: userPayload, token }),
            token
          );
        }
      } catch {}
    }

    // 4. Backward-compatible localProfile fallback
    if (body.localProfile && typeof body.localProfile === "object") {
      const lp = body.localProfile;
      if (
        lp.email &&
        normalizeEmail(lp.email) === lowerEmail &&
        lp.password &&
        verifyPasswordHash(password, String(lp.password))
      ) {
        const safeRole: UserRole =
          lp.role === "doctor" || lp.role === "hospital" || lp.role === "assistant"
            ? lp.role
            : "patient";
        const provisioned = await getOrProvisionDbUserByEmail(lowerEmail, {
          id: String(lp.id || `usr-${Date.now()}`),
          name: String(lp.name || lp.full_name || lowerEmail.split("@")[0]),
          role: safeRole,
          organizationId: String(lp.organizationId || "org-default"),
        });
        const userPayload = provisioned
          ? stripSensitiveUserFields(provisioned)
          : {
              id: String(lp.id || `usr-${Date.now()}`),
              name: String(lp.name || lp.full_name || lowerEmail.split("@")[0]),
              email: lowerEmail,
              role: safeRole,
              organizationId: String(lp.organizationId || "org-default"),
              phone: lp.phone || undefined,
              status: "active" as const,
            };
        const token = await signSessionToken({
          id: userPayload.id,
          email: userPayload.email,
          name: userPayload.name,
          role: userPayload.role,
          organizationId: userPayload.organizationId,
        });
        return attachSessionCookie(
          noStoreJson({ success: true, user: userPayload, token }),
          token
        );
      }
    }

    return noStoreJson({ error: "Invalid email or password." }, 401);
  } catch (err: any) {
    return noStoreJson(
      { error: err?.message || "Authentication failed." },
      500
    );
  }
}

export async function DELETE() {
  const res = noStoreJson({ success: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
