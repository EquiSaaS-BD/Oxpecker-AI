import type { DoctorProfile } from "@/lib/mockData";

/**
 * Generates a deterministic, non-enumerable 6-character hex token from an internal doctor ID
 * so public profile URLs look professional and cannot be sequentially scraped (e.g. doc-17 -> doc-18).
 */
function opaqueDoctorToken(internalId: string): string {
  const salted = `oxpecker-doc-v1:${internalId}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const combined = ((h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0"));
  return combined.slice(0, 6);
}

/**
 * Builds a clean, SEO-friendly, non-sequential public slug for a doctor profile:
 * e.g. "dr-asm-julfekar-helal-a4f91c" instead of raw "doc-17".
 */
export function getDoctorSlug(doctor: Pick<DoctorProfile, "id" | "name">): string {
  const baseName = doctor.name
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const token = opaqueDoctorToken(doctor.id);
  return baseName ? `${baseName}-${token}` : `specialist-${token}`;
}

/**
 * Resolves a doctor profile from either the new professional opaque slug
 * OR legacy internal IDs (for backward compatibility with older bookmarks).
 */
export function findDoctorBySlugOrId(
  doctors: DoctorProfile[],
  rawParam: string
): DoctorProfile | undefined {
  const normalized = decodeURIComponent(rawParam || "").trim().toLowerCase();
  if (!normalized) return undefined;

  // 1. Primary: match canonical professional slug
  const bySlug = doctors.find((d) => getDoctorSlug(d) === normalized);
  if (bySlug) return bySlug;

  // 2. Fallback: match legacy IDs (doc-17, 17, exact id)
  return doctors.find(
    (d) =>
      d.id.toLowerCase() === normalized ||
      d.id.toLowerCase() === `doc-${normalized}` ||
      d.id.toLowerCase().replace(/^doc-/, "") === normalized
  );
}
