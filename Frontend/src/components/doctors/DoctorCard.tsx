"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Star, MapPin, BadgeCheck, Stethoscope, Eye, Calendar } from "lucide-react";
import type { DoctorProfile } from "@/lib/mockData";
import { getDoctorSlug } from "@/lib/doctor-slug";

interface DoctorCardProps {
  doctor: DoctorProfile;
}

export function DoctorCard({ doctor }: DoctorCardProps) {
  const [imageError, setImageError] = useState(false);
  const doctorSlug = getDoctorSlug(doctor);
  const initials = doctor.name
    .replace(/Prof\.|Dr\.|Professor/gi, "")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("") || "DR";

  return (
    <div className="w-full bg-white border border-slate-200/90 rounded-2xl p-5 shadow-xs hover:shadow-md hover:border-sky-300 transition-all duration-300 flex flex-col justify-between h-full group">
      <div>
        {/* Top: Avatar, BMDC & Rating */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="relative">
            <div className="w-14 h-14 rounded-full overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center relative shrink-0">
              {!imageError && doctor.image ? (
                <Image
                  src={doctor.image}
                  alt={doctor.name}
                  fill
                  sizes="56px"
                  className="object-cover"
                  onError={() => setImageError(true)}
                />
              ) : (
                <span className="font-bold text-slate-700 text-base tracking-wide">{initials}</span>
              )}
            </div>
            <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 border-2 border-white rounded-full" title="Active BMDC License" />
          </div>

          <div className="flex flex-col items-end gap-1">
            <div className="inline-flex items-center gap-1" aria-label={`Rated ${doctor.rating.toFixed(1)} out of 5 from ${doctor.reviews} reviews`}>
              <Star size={13} className="fill-amber-400 text-amber-400 shrink-0" />
              <span className="text-xs font-bold tabular-nums text-slate-900">
                {doctor.rating.toFixed(1)}
              </span>
              <span className="text-[11px] font-normal tabular-nums text-slate-400">
                ({doctor.reviews})
              </span>
            </div>
            <span className="text-[10px] font-mono font-medium text-slate-500 tracking-wide">
              {doctor.bmdc_reg}
            </span>
          </div>
        </div>

        {/* Doctor Name & Title */}
        <div className="mb-2">
          <div className="flex items-center gap-1.5">
            <Link
              href={`/doctors/${doctorSlug}`}
              className="font-bold text-base text-slate-900 group-hover:text-sky-600 transition-colors line-clamp-1"
            >
              {doctor.name}
            </Link>
            {doctor.verified && (
              <BadgeCheck size={18} className="text-sky-600 fill-sky-50 shrink-0" />
            )}
          </div>
          <p className="text-xs font-semibold text-sky-700 mt-0.5 line-clamp-1">{doctor.title}</p>
        </div>

        {/* Clinical Specs */}
        <div className="space-y-1.5 mt-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <Stethoscope size={14} className="text-sky-600 shrink-0" />
            <span className="font-semibold text-slate-800 truncate">{doctor.specialty}</span>
            <span className="text-slate-300">•</span>
            <span className="text-slate-500 shrink-0">{doctor.experienceYears}+ Yrs Exp</span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin size={14} className="text-rose-500 shrink-0" />
            <span className="truncate text-slate-600">{doctor.hospital}</span>
          </div>
        </div>
      </div>

      {/* Bottom: Fee & Actions */}
      <div className="mt-4 pt-3.5 border-t border-slate-100">
        <div className="flex items-baseline justify-between mb-3">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Consultation Fee</span>
            <span className="font-black text-slate-900 text-base">৳ {doctor.fee.toLocaleString()}</span>
          </div>
          <span className="text-[11px] font-medium text-slate-600 bg-slate-50/80 border border-slate-200/70 px-2 py-0.5 rounded-md inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80 shrink-0" />
            {doctor.availability}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Link
            href={`/doctors/${doctorSlug}`}
            className="h-9 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/90 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
          >
            <Eye size={14} />
            <span>Profile</span>
          </Link>
          <Link
            href={`/doctors/${doctorSlug}/book`}
            className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs hover:shadow"
          >
            <Calendar size={14} />
            <span>Book Now</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
