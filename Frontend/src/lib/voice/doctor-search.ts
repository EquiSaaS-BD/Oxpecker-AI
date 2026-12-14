/**
 * Voice doctor search — the ONLY source of doctor data for the voice flow.
 * Uses the same Prisma query as GET /api/doctors/search (active doctors from
 * the database). It deliberately does NOT use the search route's hard-coded
 * seed fallback or any mock JSON file: if the database has no matching
 * doctor, the assistant must say so honestly instead of inventing one.
 *
 * Ranking is deterministic code (Master Prompt), never the model's choice:
 *   specialty filter → preference filters (female doctor, budget ceiling)
 *   → distance (when the caller shared a location) → lowest fee
 *   → earliest available slot.
 */
import { prisma, withDbTimeout } from "@/lib/prisma";

export interface VoiceDoctor {
  id: string;
  name: string;
  degree: string;
  speciality: string;
  hospital: string;
  location: string;
  consultationFee: number;
  gender: string | null;
  rating: number;
  distanceKm: number | null;
  slots: VoiceSlot[];
}

export interface VoiceSlot {
  label: string;
  dateTimeISO: string | null;
  /** True when the slot came from the clinic's published availableSlots data. */
  published: boolean;
}

export interface DoctorSearchParams {
  speciality?: string | null;
  locationText?: string | null;
  maxFee?: number | null;
  femaleOnly?: boolean;
  userLat?: number | null;
  userLng?: number | null;
  limit?: number;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Interpret the free-form `availableSlots` Json as honestly as possible.
 * Supports: ["Sat 10:00 AM", ...], [{ label, dateTime }], [{ day, time }],
 * { slots: [...] }. Anything unrecognised yields no slots — never invented.
 */
export function extractSlots(raw: unknown): VoiceSlot[] {
  const out: VoiceSlot[] = [];
  const push = (label: string, dateTimeISO: string | null) => {
    if (label) out.push({ label, dateTimeISO, published: true });
  };
  const fromItem = (item: any) => {
    if (typeof item === "string") return push(item, null);
    if (item && typeof item === "object") {
      const iso =
        typeof item.dateTime === "string"
          ? item.dateTime
          : typeof item.datetime === "string"
            ? item.datetime
            : null;
      const label =
        typeof item.label === "string"
          ? item.label
          : iso
            ? new Date(iso).toLocaleString("bn-BD")
            : typeof item.day === "string" && typeof item.time === "string"
              ? `${item.day} ${item.time}`
              : typeof item.time === "string"
                ? item.time
                : "";
      push(label, iso && !Number.isNaN(Date.parse(iso)) ? iso : null);
    }
  };
  if (Array.isArray(raw)) raw.forEach(fromItem);
  else if (raw && typeof raw === "object" && Array.isArray((raw as any).slots)) {
    (raw as any).slots.forEach(fromItem);
  }
  return out.slice(0, 7);
}

export async function searchDoctorsForVoice(params: DoctorSearchParams): Promise<VoiceDoctor[]> {
  const rows = await withDbTimeout(
    prisma.doctor.findMany({
      where: { isActive: true },
      orderBy: { rating: "desc" },
      take: 100,
    }),
    2500
  );

  let results: VoiceDoctor[] = rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    degree: r.degree,
    speciality: r.speciality,
    hospital: r.hospital,
    location: r.location,
    consultationFee: r.consultationFee,
    gender: r.gender ?? null,
    rating: r.rating,
    distanceKm:
      params.userLat != null && params.userLng != null && r.lat != null && r.lng != null
        ? haversineKm(params.userLat, params.userLng, r.lat, r.lng)
        : null,
    slots: extractSlots(r.availableSlots),
  }));

  if (params.speciality) {
    const s = params.speciality.toLowerCase();
    const bySpeciality = results.filter((d) => d.speciality.toLowerCase().includes(s));
    // Only narrow when the specialty actually exists in the directory.
    if (bySpeciality.length > 0) results = bySpeciality;
  }
  if (params.locationText) {
    const loc = params.locationText.toLowerCase();
    const byLocation = results.filter(
      (d) => d.location.toLowerCase().includes(loc) || d.hospital.toLowerCase().includes(loc)
    );
    if (byLocation.length > 0) results = byLocation;
  }
  if (params.femaleOnly) {
    results = results.filter((d) => d.gender === "female");
  }
  if (params.maxFee != null) {
    results = results.filter((d) => d.consultationFee <= params.maxFee!);
  }

  const earliestSlot = (d: VoiceDoctor): number => {
    const times = d.slots
      .map((s) => (s.dateTimeISO ? Date.parse(s.dateTimeISO) : NaN))
      .filter((t) => Number.isFinite(t));
    return times.length > 0 ? Math.min(...times) : Number.POSITIVE_INFINITY;
  };

  results.sort((a, b) => {
    if (a.distanceKm != null && b.distanceKm != null && a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.consultationFee !== b.consultationFee) return a.consultationFee - b.consultationFee;
    return earliestSlot(a) - earliestSlot(b);
  });

  return results.slice(0, params.limit ?? 3);
}

export async function getDoctorById(id: string): Promise<VoiceDoctor | null> {
  const r = await withDbTimeout(prisma.doctor.findUnique({ where: { id } }), 2000).catch(() => null);
  if (!r || !r.isActive) return null;
  return {
    id: r.id,
    name: r.name,
    degree: r.degree,
    speciality: r.speciality,
    hospital: r.hospital,
    location: r.location,
    consultationFee: r.consultationFee,
    gender: r.gender ?? null,
    rating: r.rating,
    distanceKm: null,
    slots: extractSlots(r.availableSlots),
  };
}
