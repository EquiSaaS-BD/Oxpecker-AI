"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, Play, RefreshCw, Users } from "lucide-react";

type Appointment = {
  id: string;
  token: string;
  patient: string;
  age: number | null;
  gender: string | null;
  doctor: string;
  dept: string;
  date: string;
  time: string;
  type: string;
  status: string;
};

const statusLabel: Record<string, string> = {
  pending: "Pending",
  confirmed: "Waiting",
  in_progress: "In consultation",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function TodaysQueuePage() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updatingId, setUpdatingId] = useState("");

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/appointments", { cache: "no-store", credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load the live queue.");
      setAppointments(Array.isArray(body.appointments) ? body.appointments : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the live queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadQueue(); }, [loadQueue]);

  const today = new Date().toLocaleDateString("en-CA");
  const todaysAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.date === today && appointment.status !== "cancelled"),
    [appointments, today]
  );
  const waiting = todaysAppointments.filter((appointment) => ["pending", "confirmed"].includes(appointment.status));
  const inConsultation = todaysAppointments.filter((appointment) => appointment.status === "in_progress");
  const completed = todaysAppointments.filter((appointment) => appointment.status === "completed");

  const callNext = async (appointment: Appointment) => {
    setUpdatingId(appointment.id);
    setError("");
    try {
      const response = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: appointment.id, status: "in_progress" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Appointment status was not updated.");
      await loadQueue();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Appointment status was not updated.");
    } finally {
      setUpdatingId("");
    }
  };

  return (
    <div className="w-full flex flex-col font-sans">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Today&apos;s Queue</h1>
          <p className="text-sm text-slate-600 mt-1">Appointments recorded for {new Date().toLocaleDateString("en-BD")}.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void loadQueue()} disabled={loading} className="min-h-11 px-4 border border-slate-300 rounded-lg text-slate-700 inline-flex items-center gap-2 disabled:opacity-60" aria-label="Refresh queue">
            <RefreshCw size={16} /> Refresh
          </button>
          <Link href="/assistant/walk-in" className="min-h-11 px-4 bg-sky-700 text-white rounded-lg inline-flex items-center justify-center">Walk-in</Link>
        </div>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: "Today's appointments", value: todaysAppointments.length, Icon: Users },
          { label: "Waiting", value: waiting.length, Icon: Clock3 },
          { label: "In consultation", value: inConsultation.length, Icon: CheckCircle2 },
        ].map(({ label, value, Icon }) => (
          <div key={label} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
            <Icon size={20} className="text-slate-600" />
            <div><p className="text-sm text-slate-600">{label}</p><p className="text-xl font-semibold text-slate-900">{value}</p></div>
          </div>
        ))}
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2"><AlertCircle size={18} />{error}</div>}

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 font-semibold text-slate-900"><CalendarDays size={18} /> Live appointment queue</div>
        {loading ? <p className="p-6 text-slate-600">Loading appointments…</p> : error && appointments.length === 0 ? null : todaysAppointments.length === 0 ? (
          <p className="p-6 text-slate-600">No appointments are recorded for today.</p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {todaysAppointments.map((appointment) => (
              <li key={appointment.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{appointment.token} · {appointment.patient}</p>
                  <p className="text-sm text-slate-600">{appointment.time} · {appointment.doctor} · {appointment.dept || "Specialty not specified"}</p>
                  <p className="text-xs text-slate-500">{appointment.age == null ? "Age not recorded" : `${appointment.age} years`} · {appointment.type}</p>
                </div>
                <span className="text-sm text-slate-700">{statusLabel[appointment.status] || appointment.status}</span>
                {["pending", "confirmed"].includes(appointment.status) && (
                  <button onClick={() => void callNext(appointment)} disabled={Boolean(updatingId)} className="min-h-11 px-4 rounded-lg bg-sky-700 text-white inline-flex items-center justify-center gap-2 disabled:opacity-60">
                    <Play size={16} fill="currentColor" />{updatingId === appointment.id ? "Updating…" : "Call next"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!loading && todaysAppointments.length > 0 && completed.length > 0 && <p className="px-4 py-3 border-t border-slate-200 text-sm text-slate-600">Completed today: {completed.length}</p>}
      </section>
    </div>
  );
}
