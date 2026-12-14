import { NextRequest, NextResponse } from 'next/server';
import { prisma, withDbTimeout } from '@/lib/prisma';
import { extractSlots } from '@/lib/voice/doctor-search';

// ============================================
// Types
// ============================================

interface Doctor {
  id: string;
  name: string;
  degree: string;
  speciality: string;
  experience: number;
  hospital: string;
  consultationFee: number;
  languages: string[];
  location: string;
  rating: number;
  reviewCount: number;
  photoUrl: string;
  lat: number | null;
  lng: number | null;
  videoConsult: boolean;
  gender: string | null;
  slots: ReturnType<typeof extractSlots>;
}

// GET /api/doctors/search
// ============================================

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const speciality = searchParams.get('speciality')?.toLowerCase();
  const name = searchParams.get('name')?.toLowerCase();
  const location = searchParams.get('location')?.toLowerCase();
  const q = searchParams.get('q')?.toLowerCase();

  let results: Doctor[];
  try {
    const rows = await withDbTimeout(
      prisma.doctor.findMany({
        where: { isActive: true, ...(speciality ? { speciality: { contains: speciality, mode: "insensitive" } } : {}), ...(name ? { name: { contains: name, mode: "insensitive" } } : {}) },
        orderBy: { rating: 'desc' },
        take: 50,
      }),
      4000
    );
    results = rows.map((r) => ({
      id: r.id,
      name: r.name,
      degree: r.degree,
      speciality: r.speciality,
      experience: r.experience,
      hospital: r.hospital,
      consultationFee: r.consultationFee,
      languages: Array.isArray(r.languages) ? (r.languages as string[]) : ['Bangla', 'English'],
      location: r.location,
      rating: r.rating,
      reviewCount: r.reviewCount,
      photoUrl: r.photoUrl || '',
      lat: r.lat,
      lng: r.lng,
      videoConsult: r.videoConsult,
      gender: r.gender ?? null,
      slots: extractSlots(r.availableSlots),
    }));
  } catch (error) {
    console.error("DOCTOR_SEARCH_DATABASE_READ_FAILED", error);
    return NextResponse.json({ error: "Doctor directory is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  // Filter by speciality
  if (speciality) {
    results = results.filter((doc) =>
      doc.speciality.toLowerCase().includes(speciality)
    );
  }

  // Filter by name
  if (name) {
    results = results.filter((doc) =>
      doc.name.toLowerCase().includes(name)
    );
  }

  // Filter by location
  if (location) {
    results = results.filter((doc) =>
      doc.location.toLowerCase().includes(location)
    );
  }

  // General search - matches name, speciality, hospital, or location
  if (q) {
    results = results.filter((doc) => {
      const searchable = [
        doc.name,
        doc.speciality,
        doc.hospital,
        doc.location,
        doc.degree,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }

  return NextResponse.json(results, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
