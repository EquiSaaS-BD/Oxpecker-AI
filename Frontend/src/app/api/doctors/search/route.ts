import { NextRequest, NextResponse } from 'next/server';
import { prisma, withDbTimeout } from '@/lib/prisma';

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
  videoConsult: boolean;
  gender: string | null;
}

// ============================================
// GET /api/doctors/search
// ============================================

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const speciality = searchParams.get('speciality')?.toLowerCase();
  const name = searchParams.get('name')?.toLowerCase();
  const location = searchParams.get('location')?.toLowerCase();
  const q = searchParams.get('q')?.toLowerCase();

  let dbDoctors: Doctor[] = [];
  try {
    const rows = await withDbTimeout(
      prisma.doctor.findMany({
        where: { isActive: true },
        orderBy: { rating: 'desc' },
        take: 50,
      }),
      1500
    );
    dbDoctors = rows.map((r) => ({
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
      photoUrl: r.photoUrl || 'https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?w=300&h=300&fit=crop',
      videoConsult: r.videoConsult,
      gender: (r as any).gender ?? null,
    }));
  } catch (err) {
    // NEVER substitute sample doctors. A failed query is reported as a failure,
    // with the real Prisma error in the server log, so the UI can say so honestly.
    console.error('[doctors/search] database query failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'ডাক্তারের তালিকা এখন লোড করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন।' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let results = dbDoctors;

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
    headers: {
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
}
