"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarDays, Clock3, MapPin, RefreshCw } from "lucide-react";

type DoctorSlot = { label: string; dateTimeISO: string | null; published: boolean };
type Doctor = {
  id: string;
  name: string;
  speciality: string;
  hospital: string;
  location: string;
  slots: DoctorSlot[];
};

export default function DoctorSchedulePage() {
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDoctors = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/doctors/search", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Doctor availability is temporarily unavailable.");
      if (!Array.isArray(body)) throw new Error("Doctor availability returned an invalid response.");
      setDoctors(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Doctor availability is temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadDoctors(); }, [loadDoctors]);

  return (
    <div className="w-full flex flex-col font-sans pb-12">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Doctor availability</h1>
          <p className="text-sm text-slate-600 mt-1">Published appointments and locations from the doctor directory.</p>
        </div>
        <button onClick={() => void loadDoctors()} disabled={loading} className="min-h-11 px-4 border border-slate-300 rounded-lg text-slate-700 inline-flex items-center justify-center gap-2 disabled:opacity-60">
          <RefreshCw size={16} /> Refresh
        </button>
      </header>

      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2"><AlertCircle size={18} />{error}</div>}
      {loading ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">Loading published availability…</p> : error && doctors.length === 0 ? null : doctors.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">No active doctors are listed in the database.</p>
      ) : (
        <ul className="space-y-3">
          {doctors.map((doctor) => (
            <li key={doctor.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900">{doctor.name}</h2>
                  <p className="text-sm text-slate-600">{doctor.speciality}</p>
                  <p className="mt-1 text-sm text-slate-600 inline-flex items-center gap-1.5"><MapPin size={15} />{doctor.hospital}{doctor.location ? ` · ${doctor.location}` : ""}</p>
                </div>
                <div className="text-sm text-slate-700">
                  <span className="inline-flex items-center gap-1.5 font-medium"><CalendarDays size={15} /> Published slots</span>
                  {doctor.slots.length === 0 ? <p className="mt-1 text-slate-500">No availability has been published.</p> : (
                    <ul className="mt-2 space-y-1">
                      {doctor.slots.map((slot, index) => (
                        <li key={`${doctor.id}-${index}`} className="inline-flex items-center gap-1.5"><Clock3 size={14} />{slot.label}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
