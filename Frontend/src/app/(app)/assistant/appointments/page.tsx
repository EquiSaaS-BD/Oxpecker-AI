"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, MapPin, RefreshCw, Search, Video } from "lucide-react";

type Appointment = {
  id: string;
  patient: string;
  age: number | null;
  gender: string | null;
  doctor: string;
  dept: string;
  date: string;
  time: string;
  type: string;
  status: string;
  notes?: string;
};

const statusLabels: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  in_progress: "In consultation",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function AppointmentsPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAppointments = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/appointments", { cache: "no-store", credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Appointment data is temporarily unavailable.");
      if (!Array.isArray(body.appointments)) throw new Error("Appointment data returned an invalid response.");
      setAppointments(body.appointments);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Appointment data is temporarily unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAppointments(); }, [loadAppointments]);

  const filteredAppointments = useMemo(() => appointments.filter((appointment) => {
    const term = searchTerm.trim().toLowerCase();
    return !term || [appointment.patient, appointment.doctor, appointment.dept, appointment.id].some((value) => value?.toLowerCase().includes(term));
  }), [appointments, searchTerm]);

  const today = new Date().toLocaleDateString("en-CA");
  const todayCount = appointments.filter((appointment) => appointment.date === today && appointment.status !== "cancelled").length;
  const upcomingCount = appointments.filter((appointment) => appointment.date >= today && ["pending", "confirmed"].includes(appointment.status)).length;
  const completedCount = appointments.filter((appointment) => appointment.status === "completed").length;

  return (
    <div className="w-full flex flex-col font-sans pb-12">
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments</h1>
          <p className="text-sm text-slate-600 mt-1">Appointments saved for your organization.</p>
        </div>
        <div className="flex gap-2 w-full md:w-auto">
          <label className="relative flex-1 md:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
            <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search appointments" className="w-full min-h-11 pl-10 pr-3 rounded-lg border border-slate-300 text-slate-900" />
          </label>
          <button onClick={() => void loadAppointments()} disabled={loading} aria-label="Refresh appointments" className="min-h-11 min-w-11 px-3 border border-slate-300 rounded-lg text-slate-700 inline-flex items-center justify-center disabled:opacity-60"><RefreshCw size={17} /></button>
        </div>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { title: "Today", count: todayCount, Icon: CalendarDays },
          { title: "Upcoming", count: upcomingCount, Icon: Clock3 },
          { title: "Completed", count: completedCount, Icon: CheckCircle2 },
        ].map(({ title, count, Icon }) => <div key={title} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3"><Icon size={20} className="text-slate-600" /><div><p className="text-sm text-slate-600">{title}</p><p className="text-xl font-semibold text-slate-900">{count}</p></div></div>)}
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2"><AlertCircle size={18} />{error}</div>}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? <p className="p-6 text-slate-600">Loading appointments…</p> : error && appointments.length === 0 ? null : filteredAppointments.length === 0 ? (
          <p className="p-8 text-center text-slate-600">{appointments.length ? "No appointments match your search." : "No appointments are recorded for this organization."}</p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200"><tr className="text-sm text-slate-600"><th className="px-5 py-3">Patient</th><th className="px-5 py-3">Doctor</th><th className="px-5 py-3">Visit</th><th className="px-5 py-3">Date &amp; time</th><th className="px-5 py-3">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{filteredAppointments.map((appointment) => <tr key={appointment.id} className="text-sm"><td className="px-5 py-4"><p className="font-semibold text-slate-900">{appointment.patient}</p><p className="text-slate-600">{appointment.id} · {appointment.age == null ? "Age not recorded" : `${appointment.age} years`}{appointment.gender ? ` · ${appointment.gender}` : ""}</p></td><td className="px-5 py-4"><p className="font-medium text-slate-900">{appointment.doctor}</p><p className="text-slate-600">{appointment.dept || "Specialty not specified"}</p></td><td className="px-5 py-4 text-slate-700"><span className="inline-flex items-center gap-2">{appointment.type === "Telehealth Video" ? <Video size={15} /> : <MapPin size={15} />}{appointment.type}</span></td><td className="px-5 py-4 text-slate-700">{appointment.date}<br />{appointment.time}</td><td className="px-5 py-4"><span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{statusLabels[appointment.status] || appointment.status}</span></td></tr>)}</tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-slate-200">{filteredAppointments.map((appointment) => <li key={appointment.id} className="p-4"><div className="flex justify-between gap-3"><div><p className="font-semibold text-slate-900">{appointment.patient}</p><p className="text-xs text-slate-600">{appointment.id}</p></div><span className="h-fit rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">{statusLabels[appointment.status] || appointment.status}</span></div><p className="mt-3 text-sm text-slate-700">{appointment.doctor} · {appointment.dept || "Specialty not specified"}</p><p className="mt-1 text-sm text-slate-600">{appointment.date} · {appointment.time} · {appointment.type}</p></li>)}</ul>
          </>
        )}
      </section>
    </div>
  );
}
