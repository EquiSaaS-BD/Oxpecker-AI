import { supabase, isSupabaseConfigured } from "./supabase";
import { getPersistedUserAvatar, saveUserAvatarEverywhere } from "./profile-media";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "https://oxpecker-backend.onrender.com/api/v1";

export interface ProfileUpdateInput {
  id?: string;
  email?: string;
  full_name?: string;
  name?: string;
  phone?: string | null;
  date_of_birth?: string;
  dob?: string;
  gender?: string | null;
  blood_group?: string;
  bloodGroup?: string;
  address?: string | null;
  nid?: string | null;
  emergency_contact?: string | null;
  emergencyContact?: string | null;
  image?: string | null;
  avatar_url?: string | null;
  removeAvatar?: boolean;
  specialty?: string;
  hospital_name?: string;
  bio?: string;
  qualification?: string;
  experience_years?: number | string;
  consultation_fee?: number | string;
  city?: string;
  bed_count?: number | string;
  currentPassword?: string;
  newPassword?: string;
  profileMeta?: Record<string, any>;
}

type ProfileUpdatePayload = Partial<{
  name: string;
  phone: string;
  date_of_birth: string;
  gender: string | null;
  blood_group: string;
  address: string;
  image: string;
  specialty: string;
  hospital_name: string;
  updated_at: string;
}>;

export async function fetchDoctors() {
  try {
    const { data } = await supabase.from("doctors").select("*");
    if (data && data.length > 0) return data;
  } catch {}

  return [
    {
      id: "1",
      name: "Dr. Sarah Rahman",
      specialty: "Cardiologist",
      degree: "MBBS, MD (Cardiology)",
      hospital: "National Heart Foundation",
      rating: 4.9,
      image: "https://i.pravatar.cc/150?u=sarah",
      fees: 1000
    },
    {
      id: "2",
      name: "Dr. Kamrul Hasan",
      specialty: "Medicine Specialist",
      degree: "MBBS, FCPS (Medicine)",
      hospital: "Dhaka Medical College",
      rating: 4.8,
      image: "https://i.pravatar.cc/150?u=kamrul",
      fees: 800
    }
  ];
}

export async function fetchMedicines() {
  try {
    const res = await fetch(`${API_BASE_URL}/medicines`);
    if (!res.ok) throw new Error("Failed to fetch medicines");
    return await res.json();
  } catch {
    return [
      {
        id: 1,
        name: "Napa Extra",
        generic: "Paracetamol + Caffeine",
        company: "Beximco Pharmaceuticals Ltd.",
        price: 2.50,
        type: "Tablet"
      },
      {
        id: 2,
        name: "Sergel 20",
        generic: "Esomeprazole",
        company: "Healthcare Pharmaceuticals Ltd.",
        price: 7.00,
        type: "Capsule"
      }
    ];
  }
}

export async function fetchDashboardStats() {
  try {
    const { count: profileCount } = await supabase.from("profiles").select("*", { count: "exact", head: true });
    const { count: bookingCount } = await supabase.from("bookings").select("*", { count: "exact", head: true });
    return {
      profiles: profileCount || 0,
      bookings: bookingCount || 0,
      activeStatus: "Operational"
    };
  } catch {
    return null;
  }
}

export async function analyzeChatSymptoms(text: string, language: string = "bn") {
  try {
    const res = await fetch(`${API_BASE_URL}/chat/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language }),
    });
    if (!res.ok) throw new Error("Failed to analyze symptoms");
    return await res.json();
  } catch {
    return null;
  }
}

const isValidUuid = (val?: string): boolean => {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
};

const getStoredUser = () => {
  if (typeof window !== "undefined") {
    try {
      const mock = localStorage.getItem("oxpecker_mock_user");
      if (mock) return JSON.parse(mock);
      const stored = localStorage.getItem("oxpecker_user");
      if (stored) return JSON.parse(stored);
    } catch {
      return null;
    }
  }
  return null;
};

// Authoritative PostgreSQL Profile Helpers (/api/profile & /api/profile/avatar)
export const apiGetProfile = async (_userId?: string) => {
  const res = await fetch("/api/profile", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.profile) {
    throw new Error(json?.error || "Failed to load profile from server.");
  }
  return { data: { profile: json.profile } };
};

export const apiUpdateProfile = async (data: ProfileUpdateInput) => {
  const res = await fetch("/api/profile", {
    method: "PUT",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.profile) {
    throw new Error(json?.error || "Failed to save profile to database.");
  }
  return { data: { profile: json.profile, user: json.user } };
};

export const apiUploadAvatar = async (image: string) => {
  const res = await fetch("/api/profile/avatar", {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "Failed to upload profile photo.");
  }
  return {
    avatarUrl: json.avatarUrl as string,
    profile: json.profile,
  };
};

export const apiDeleteAvatar = async () => {
  const res = await fetch("/api/profile/avatar", {
    method: "DELETE",
    credentials: "include",
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || "Failed to remove profile photo.");
  }
  return {
    avatarUrl: null,
    profile: json.profile,
  };
};

// Image to Data URL Helper for zero-configuration persistent image storage
export async function convertFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
    reader.readAsDataURL(file);
  });
}


/**
 * Ultra-Lightweight Client-Side Image Optimizer
 * Resizes large images (e.g. 10MB-20MB DSLR/Phone photos) down to 400x400 or 800x800,
 * converts to WebP/JPEG format at 75% quality, reducing file size by 98%-99% (~15KB-30KB).
 */
export async function compressAndResizeImage(
  file: File,
  maxWidth: number = 400,
  maxHeight: number = 400,
  quality: number = 0.75
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Calculate aspect ratio scaling
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }

        // Draw and compress onto canvas
        ctx.drawImage(img, 0, 0, width, height);

        // Try WebP first for max compression, fall back to JPEG
        let dataUrl = canvas.toDataURL("image/webp", quality);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", quality);
        }

        resolve(dataUrl);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
}
