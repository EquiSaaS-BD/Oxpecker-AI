import type { DoctorProfile } from "@/lib/mockData";

/** Maps an active DB doctor row to the existing profile view without inventing credentials or outcomes. */
export function mapDirectoryDoctor(row: any): DoctorProfile {
  const degree = typeof row?.degree === "string" ? row.degree : "";
  const speciality = typeof row?.speciality === "string" ? row.speciality : "";
  const slots = Array.isArray(row?.slots) ? row.slots : [];
  const hospital = typeof row?.hospital === "string" ? row.hospital : "";
  const location = typeof row?.location === "string" ? row.location : "";
  return {
    id: String(row?.id || ""),
    name: String(row?.name || ""),
    title: degree,
    qualifications: degree ? [{ degree, institute: "", year: "", verified: false }] : [],
    specialty: speciality,
    department: speciality,
    bmdc_reg: "",
    experienceYears: Number(row?.experience) || 0,
    hospital,
    location,
    rating: Number(row?.rating) || 0,
    reviews: Number(row?.reviewCount) || 0,
    fee: Number(row?.consultationFee) || 0,
    followUpFee: 0,
    availability: slots.length ? "Schedule listed" : "Schedule not listed",
    image: typeof row?.photoUrl === "string" ? row.photoUrl : "",
    about: "",
    specialtiesList: speciality ? [speciality] : [],
    mapLocation: { lat: Number(row?.lat) || 0, lng: Number(row?.lng) || 0 },
    timeSlots: slots.map((slot: any) => String(slot?.label || "")).filter(Boolean),
    chambers: hospital || location ? [{ name: hospital, address: location, days: "", time: "" }] : [],
    verified: false,
  };
}
