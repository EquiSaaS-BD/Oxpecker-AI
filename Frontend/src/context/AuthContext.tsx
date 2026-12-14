"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getRoleHomePath, getAuthorizedRedirectUrl } from "@/lib/rbac";
import { derive12DigitAssistantCode, isValid12DigitCode } from "@/lib/doctor-assistant-link";
import { PROFILE_AVATAR_EVENT } from "@/lib/profile-media";

export type UserRole = "patient" | "doctor" | "hospital" | "admin" | "assistant" | null;

function isSameAppUser(a?: AppUser | null, b?: AppUser | null): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  const emailA = (a.email || "").trim().toLowerCase();
  const emailB = (b.email || "").trim().toLowerCase();
  return Boolean(emailA && emailB && emailA === emailB);
}

function normalizeAppUser(u: AppUser): AppUser {
  if (u.role === "assistant" && !isValid12DigitCode(u.assistantId)) {
    return {
      ...u,
      assistantId: derive12DigitAssistantCode(u.id || u.email || u.name || "assistant"),
    };
  }
  return u;
}

function mergePersistedProfile(serverUser: AppUser, localFallback?: AppUser | null): AppUser {
  const normalized = normalizeAppUser(serverUser);
  const sameUser = isSameAppUser(normalized, localFallback);

  if (!sameUser || !localFallback) {
    return normalized;
  }

  // Server/DB fields ALWAYS take precedence over cached fallback.
  return {
    ...localFallback,
    ...normalized,
    name: normalized.name ?? localFallback.name,
    image: normalized.image !== undefined ? normalized.image : localFallback.image,
    phone: normalized.phone !== undefined ? normalized.phone : localFallback.phone,
    date_of_birth:
      normalized.date_of_birth !== undefined
        ? normalized.date_of_birth
        : localFallback.date_of_birth,
    gender: normalized.gender !== undefined ? normalized.gender : localFallback.gender,
    blood_group:
      normalized.blood_group !== undefined ? normalized.blood_group : localFallback.blood_group,
    address: normalized.address !== undefined ? normalized.address : localFallback.address,
    hospital_name:
      normalized.hospital_name !== undefined
        ? normalized.hospital_name
        : localFallback.hospital_name,
    specialty:
      normalized.specialty !== undefined ? normalized.specialty : localFallback.specialty,
    profileMeta:
      normalized.profileMeta !== undefined
        ? normalized.profileMeta
        : localFallback.profileMeta,
  };
}

export interface AppUser {
  id: string;
  name: string;
  role: UserRole;
  email: string;
  phone?: string;
  date_of_birth?: string;
  gender?: string;
  blood_group?: string;
  address?: string;
  nid?: string;
  emergency_contact?: string;
  hospital_name?: string;
  specialty?: string;
  bio?: string;
  qualification?: string;
  experience_years?: number;
  consultation_fee?: number;
  bmdcRegNo?: string;
  bmdcStatus?: string;
  image?: string | null;
  assistantId?: string;
  doctorId?: string;
  organizationId?: string;
  profileMeta?: Record<string, any>;
  status?: "active" | "pending" | "banned";
}

interface AuthContextType {
  user: AppUser | null;
  role: UserRole;
  isAuthenticated: boolean;
  login: (userData: AppUser, options?: { cookieAlreadySet?: boolean; accessToken?: string }) => Promise<void>;
  logout: () => void;
  clearStaleSession: () => void;
  updateUser: (userData: AppUser) => void;
  refreshUser: () => Promise<AppUser | null>;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isValidCachedUser(value: unknown): value is AppUser {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.trim().length > 0 &&
    typeof candidate.email === "string" &&
    candidate.email.trim().length > 0 &&
    typeof candidate.role === "string" &&
    ["patient", "doctor", "hospital", "admin", "assistant"].includes(candidate.role)
  );
}

function clearCachedSessionKeys() {
  if (typeof localStorage === "undefined") return;
  localStorage.removeItem("oxpecker_mock_user");
  localStorage.removeItem("oxpecker_user");
  localStorage.removeItem("oxpecker_last_activity");
  localStorage.removeItem("oxpecker_session_expiry");
  localStorage.removeItem("oxpecker_token");
}

function writeCachedSession(u: AppUser) {
  if (typeof localStorage === "undefined") return;
  try {
    // Store compact user metadata in cache (avoid bloating quota if large avatar)
    const compact = { ...u };
    if (compact.image && compact.image.length > 200_000) {
      compact.image = undefined;
    }
    localStorage.setItem("oxpecker_mock_user", JSON.stringify(compact));
    localStorage.setItem("oxpecker_user", JSON.stringify(compact));
    localStorage.setItem("oxpecker_last_activity", Date.now().toString());
  } catch {}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshUser = useCallback(async (): Promise<AppUser | null> => {
    try {
      const res = await fetch("/api/auth/session", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (data?.authenticated && isValidCachedUser(data?.user)) {
        const fresh = normalizeAppUser(data.user);
        setUser(fresh);
        writeCachedSession(fresh);
        return fresh;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const THIRTY_DAYS_IN_MS = 30 * 24 * 60 * 60 * 1000;

    async function verifyServerSession() {
      let cachedParsed: AppUser | null = null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);

      try {
        if (typeof localStorage !== "undefined") {
          const savedUser = localStorage.getItem("oxpecker_mock_user");
          const lastActivity = localStorage.getItem("oxpecker_last_activity");
          const sessionExpiry = localStorage.getItem("oxpecker_session_expiry");

          const isExpiredByActivity =
            !!lastActivity &&
            Number.isFinite(parseInt(lastActivity, 10)) &&
            Date.now() - parseInt(lastActivity, 10) > THIRTY_DAYS_IN_MS;
          const isExpiredByTimestamp =
            !!sessionExpiry &&
            Number.isFinite(parseInt(sessionExpiry, 10)) &&
            Date.now() > parseInt(sessionExpiry, 10);

          if (isExpiredByActivity || isExpiredByTimestamp) {
            clearCachedSessionKeys();
          } else if (savedUser) {
            try {
              const raw = JSON.parse(savedUser);
              if (isValidCachedUser(raw)) {
                cachedParsed = normalizeAppUser(raw);
              } else {
                clearCachedSessionKeys();
              }
            } catch {
              clearCachedSessionKeys();
            }
          }
        }

        // Authoritative server check FIRST so stale local cache never wins over PostgreSQL
        const res = await fetch("/api/auth/session", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });

        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (active && data?.authenticated && isValidCachedUser(data?.user)) {
            const hydratedUser = normalizeAppUser(data.user);
            setUser(hydratedUser);
            writeCachedSession(hydratedUser);
            return;
          }
        }

        // Fallback cookie sync only if no active server cookie yet and cached user exists
        if (cachedParsed) {
          if (cachedParsed.role === "admin") {
            clearCachedSessionKeys();
            if (active) setUser(null);
            return;
          }

          const { data: { session: providerSession } } = await supabase.auth.getSession();
          if (!providerSession?.access_token) {
            clearCachedSessionKeys();
            if (active) setUser(null);
            return;
          }

          const syncRes = await fetch("/api/auth/session", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${providerSession.access_token}`,
            },
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({ sessionSync: true, user: cachedParsed }),
          });

          if (syncRes.ok) {
            const syncData = await syncRes.json().catch(() => null);
            const authoritative = isValidCachedUser(syncData?.user)
              ? normalizeAppUser(syncData.user)
              : cachedParsed;
            if (active) setUser(authoritative);
            writeCachedSession(authoritative);
          } else {
            clearCachedSessionKeys();
            if (active) setUser(null);
          }
          return;
        }

        if (active) setUser(null);
      } catch {
        if (
          active &&
          typeof navigator !== "undefined" &&
          navigator.onLine === false &&
          cachedParsed &&
          cachedParsed.role !== "admin"
        ) {
          setUser(cachedParsed);
        } else if (active) {
          setUser(null);
        }
      } finally {
        clearTimeout(timer);
        if (active) setIsLoading(false);
      }
    }

    verifyServerSession();
    return () => {
      active = false;
    };
  }, []);

  // Cross-Tab & Avatar Event Synchronization
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "oxpecker_mock_user") {
        if (e.newValue === null) {
          setUser(null);
        } else {
          try {
            const updated = JSON.parse(e.newValue) as AppUser;
            if (user && updated.role !== user.role) {
              window.location.href = getRoleHomePath(updated.role);
              return;
            }
            setUser(updated);
          } catch {
            setUser(null);
          }
        }
      }
    };

    window.addEventListener("storage", handleStorageChange);
    const handleAvatarUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id?: string | null; email?: string | null; image?: string | null }>).detail;
      if (!detail) return;
      setUser((prev) => {
        if (!prev) return prev;
        const emailMatch =
          detail.email && prev.email && prev.email.trim().toLowerCase() === detail.email.trim().toLowerCase();
        const idMatch = detail.id && prev.id === detail.id;
        if (idMatch || emailMatch) {
          return { ...prev, image: detail.image ?? null };
        }
        return prev;
      });
    };
    window.addEventListener(PROFILE_AVATAR_EVENT, handleAvatarUpdated);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener(PROFILE_AVATAR_EVENT, handleAvatarUpdated);
    };
  }, [user]);

  const router = useRouter();

  const login = async (userData: AppUser, options?: { cookieAlreadySet?: boolean; accessToken?: string }) => {
    if (typeof window !== "undefined") {
      (window as any).__OXPECKER_LOGGING_OUT__ = false;
    }

    const switchingUser = Boolean(user && !isSameAppUser(userData, user));
    let normalized = normalizeAppUser(userData);

    if (!options?.cookieAlreadySet) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch("/api/auth/session", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(options?.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
          },
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({ sessionSync: true, user: normalized }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.user || !data?.success) {
          throw new Error("Verified server session could not be created.");
        }
        normalized = normalizeAppUser(data.user);
      } catch (error) {
        setUser(null);
        clearCachedSessionKeys();
        throw error;
      } finally {
        clearTimeout(timer);
      }
    }

    setUser(normalized);
    writeCachedSession(normalized);

    const storedRedirect =
      typeof window !== "undefined" ? sessionStorage.getItem("redirect_after_login") : null;
    const queryRedirect =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("redirect") : null;

    if (storedRedirect) {
      sessionStorage.removeItem("redirect_after_login");
    }

    const safeTarget = getAuthorizedRedirectUrl(
      switchingUser ? null : storedRedirect || queryRedirect,
      normalized.role
    );
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("oxpecker:nav-start"));
      window.location.replace(safeTarget);
    } else {
      router.replace(safeTarget);
    }
  };

  const clearAllClientAuthStorage = () => {
    clearCachedSessionKeys();
    if (typeof localStorage === "undefined") return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && (key.startsWith("sb-") || key.includes("token") || key.includes("oxpecker_auth"))) {
        localStorage.removeItem(key);
      }
    }
  };

  const clearStaleSession = () => {
    try {
      fetch("/api/auth/session", { method: "DELETE", credentials: "include", keepalive: true }).catch(() => {});
      supabase.auth.signOut().catch(() => {});
    } catch {}
    setUser(null);
    clearAllClientAuthStorage();
  };

  const logout = async () => {
    if (typeof window !== "undefined") {
      (window as any).__OXPECKER_LOGGING_OUT__ = true;
      window.dispatchEvent(new CustomEvent("oxpecker:nav-start"));
    }
    setUser(null);
    clearAllClientAuthStorage();
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.clear();
    }
    try {
      await Promise.allSettled([
        fetch("/api/auth/session", {
          method: "DELETE",
          credentials: "include",
          keepalive: true,
          signal: AbortSignal.timeout(1200),
        }).catch(() => {}),
        supabase.auth.signOut().catch(() => {}),
      ]);
    } catch {}
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.clear();
    }
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    } else {
      router.push("/login");
    }
  };

  const updateUser = (userData: AppUser) => {
    const normalized = mergePersistedProfile(userData, user);
    setUser(normalized);
    writeCachedSession(normalized);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        isAuthenticated: !!user,
        login,
        logout,
        clearStaleSession,
        updateUser,
        refreshUser,
        isLoading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}
