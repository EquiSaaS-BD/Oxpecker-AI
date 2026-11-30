"use client";

import React, { useState, useEffect } from "react";
import { AppointmentPass } from "@/components/appointments/AppointmentPass";
import { CalendarRange, Stethoscope, Calendar, Clock, MapPin, Video, Activity, History, CheckCircle2, ArrowRight, Users, AlertTriangle, FileText } from "lucide-react";
import Image from 'next/image';
import { toast } from 'sonner';
import ReportsPage from "../reports/page";
import { TelemedicineRoomModal } from "@/components/appointments/TelemedicineRoomModal";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { mockDoctors } from "@/lib/mockData";

// SAFETY: resolve the real profile of the doctor actually stored on the
// appointment record. Never substitutes another doctor's photo or identity.
const resolveDoctorProfile = (name?: string | null) => {
  if (!name) return null;
  const clean = String(name).toLowerCase().replace(/,.*$/, "").replace(/^prof\./, "").trim();
  return (
    mockDoctors.find((d) => {
      const dn = d.name.toLowerCase().replace(/^prof\./, "").trim();
      return clean === dn || dn.includes(clean) || clean.includes(dn.replace("dr. ", ""));
    }) || null
  );
};

const doctorAvatar = (name?: string | null) => resolveDoctorProfile(name)?.image || "/images/Oxpecker_icon.png";

export default function AppointmentsPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"tracker" | "passes" | "history" | "reports">("tracker");
  const [timer, setTimer] = useState(1543);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState(false);
  const [liveAppointments, setLiveAppointments] = useState<any[]>([]);

  useEffect(() => {
    async function loadBookings() {
      const combined: any[] = [];
      try {
        const hubRes = await fetch("/api/patient/360", { credentials: "include" });
        if (hubRes.ok) {
          const hubData = await hubRes.json();
          const hubApts = Array.isArray(hubData?.appointments) ? hubData.appointments : [];
          for (const a of hubApts) {
            combined.push({
              type: "doctor" as const,
              id: `HUB-${String(a.id).slice(0, 8).toUpperCase()}`,
              doctorName: a.doctorName || "Specialist Doctor",
              doctorImage: doctorAvatar(a.doctorName),
              specialty: `${a.specialty || "Specialist"}${a.source && a.source !== "oxpecker" ? ` (${a.source})` : ""}`,
              hospitalName: a.hospitalName || "Oxpecker Partner Hospital",
              hospitalLogo: "/images/Oxpecker_icon.png",
              address: a.notes || "Partner Hospital Chamber",
              date: a.date || (a.dateTime ? String(a.dateTime).slice(0, 10) : "Scheduled"),
              time: a.time || "10:30 AM",
              patientName: hubData?.patient?.name || user?.name || "Patient",
              age: hubData?.patient?.age != null && hubData.patient.age !== "" ? String(hubData.patient.age) : "N/A",
              guardianName: "Self",
              phone: hubData?.patient?.phone || "N/A",
              fee: Number(a.fee) || 1000,
              advancePaid: 0,
              status: "Confirmed" as const,
            });
          }
        }
      } catch {}

      try {
        if (user?.email || user?.id) {
          let query = supabase.from("bookings").select("*");
          const isValidUuid = (str?: string) => str ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str) : false;

          if (isValidUuid(user?.id) && user?.email) {
            query = query.or(`patient_id.eq.${user.id},patient_email.ilike.${user.email}`);
          } else if (user?.email) {
            query = query.ilike("patient_email", user.email);
          } else if (isValidUuid(user?.id)) {
            query = query.eq("patient_id", user.id);
          }
          const { data, error } = await query.order("created_at", { ascending: false });
          if (!error && data && data.length > 0) {
            for (const b of data) {
              combined.push({
                type: "doctor" as const,
                id: `BK-${b.id.slice(0, 8).toUpperCase()}`,
                doctorName: b.doctor_name || "Specialist Doctor",
                doctorImage: doctorAvatar(b.doctor_name),
                specialty: b.doctor_specialty || "Specialist",
                hospitalName: "Oxpecker Partner Hospital",
                hospitalLogo: "/images/Oxpecker_icon.png",
                address: b.notes || "Dhanmondi, Dhaka",
                date: b.booking_date,
                time: b.booking_time,
                patientName: b.patient_name,
                age: "N/A",
                guardianName: "Self",
                phone: b.patient_phone || "N/A",
                fee: Number(b.total_fee) || 1050,
                advancePaid: 0,
                status: "Confirmed" as const,
              });
            }
          }
        }
      } catch (err) {
        console.error("Failed to load live appointments:", err);
      }

      setLiveAppointments(combined);
    }
    loadBookings();
  }, [user]);

  // SAFETY: only real, live appointment records — no mock fallback. If there
  // are none, the tabs show honest empty states instead of another doctor's data.
  const allDoctorAppointments = liveAppointments;
  const currentAppointment = allDoctorAppointments[0];

  // Dynamic Queue Simulation
  const [peopleAhead, setPeopleAhead] = useState(3);

  useEffect(() => {
    const interval = setInterval(() => {
      setTimer(prev => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Simulate queue moving every 10 seconds for demo
  useEffect(() => {
    if (peopleAhead > 0) {
      const sim = setTimeout(() => setPeopleAhead(prev => prev - 1), 10000);
      return () => clearTimeout(sim);
    }
  }, [peopleAhead]);

  const formatDuration = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
  };

  const isNext = peopleAhead === 1;
  const isNow = peopleAhead === 0;

  // Minimalist status tokens
  let tokenTheme = "bg-slate-50/70 border-slate-200/80";
  let tokenText = "text-slate-900";
  let mainText = "text-slate-900";
  let subText = "text-slate-500";
  let iconTheme = "text-slate-500";
  let message = "Doctor is seeing other patients";
  let badgeTheme = "bg-slate-200/70 text-slate-700";

  if (isNext) {
    tokenTheme = "bg-amber-50/60 border-amber-200/90";
    tokenText = "text-amber-700";
    mainText = "text-amber-900";
    subText = "text-amber-700/80";
    iconTheme = "text-amber-600";
    message = "You are next — please get ready.";
    badgeTheme = "bg-amber-100 text-amber-800";
  } else if (isNow) {
    tokenTheme = "bg-emerald-50/60 border-emerald-200/90";
    tokenText = "text-emerald-700";
    mainText = "text-emerald-900";
    subText = "text-emerald-700/80";
    iconTheme = "text-emerald-600";
    message = "It's your turn — please enter the chamber.";
    badgeTheme = "bg-emerald-600 text-white";
  }

  const handleVideoCall = () => {
    setIsVideoModalOpen(true);
    toast.success(`${currentAppointment?.doctorName || "Doctor"} এর লাইভ টেলিমেডিসিন কক্ষে যুক্ত হওয়া হয়েছে।`);
  };

  const handleViewDetails = (doctorName: string) => {
    setActiveTab("passes");
    toast.info(`${doctorName} এর অ্যাপয়েন্টমেন্ট মেমো প্রদর্শিত হচ্ছে।`);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAFAFA] font-sans pb-28">
      
      {/* Header & Navigation */}
      <div className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-4 md:px-8 py-3.5 print:hidden">
        <div className="w-full max-w-[1120px] mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <h1 className="font-semibold text-[18px] md:text-[20px] text-slate-900 flex items-center gap-2 tracking-tight">
            <CalendarRange size={20} className="text-slate-700" />
            Appointments
          </h1>
          
          {/* Minimalist Segmented Control */}
          <div className="w-full md:w-auto bg-slate-100 p-1 rounded-[10px] grid grid-cols-4 gap-1">
            {(["tracker", "passes", "history", "reports"] as const).map((tab) => {
              const Icon = tab === 'tracker' ? Activity : tab === 'passes' ? Stethoscope : tab === 'history' ? History : FileText;
              const label = tab === 'tracker' ? 'Tracker' : tab === 'passes' ? 'Passes' : tab === 'history' ? 'History' : 'Reports';
              const isActive = activeTab === tab;
              
              return (
                <button 
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`flex items-center justify-center gap-1.5 px-3 md:px-4 h-[36px] rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer ${
                    isActive
                      ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Icon size={15} className={isActive ? "text-slate-900" : "text-slate-400"} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className={`max-w-[1120px] mx-auto ${activeTab !== "reports" ? "px-4 py-6 md:px-8 md:py-8" : ""}`}>
        
        {/* LIVE TRACKER TAB */}
        {activeTab === "tracker" && (
          <div className="w-full flex flex-col gap-5">

            {!currentAppointment && (
              <div className="w-full bg-white rounded-xl border border-slate-200/80 px-6 py-12 flex flex-col items-center justify-center gap-3 text-center">
                <div className="w-11 h-11 rounded-[10px] bg-slate-100 text-slate-600 flex items-center justify-center">
                  <CalendarRange size={20} />
                </div>
                <div>
                  <h3 className="text-[16px] font-semibold text-slate-900">No active appointment</h3>
                  <p className="text-[13.5px] text-slate-500 mt-1 max-w-sm">
                    You have no upcoming appointments yet. Book a doctor to track your live queue here.
                  </p>
                  <p className="text-[12.5px] text-slate-400 mt-1">
                    আপনার কোনো আসন্ন অ্যাপয়েন্টমেন্ট নেই। ডাক্তার বুক করলে এখানে লাইভ ট্র্যাকার দেখা যাবে।
                  </p>
                </div>
                <button
                  onClick={() => (window.location.href = "/doctors")}
                  className="mt-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-[13.5px] font-medium rounded-[10px] transition-colors cursor-pointer"
                >
                  Book a Doctor
                </button>
              </div>
            )}

            {currentAppointment && (
              <div className="w-full bg-white rounded-xl border border-slate-200/80 p-5 md:p-6 flex flex-col gap-6">
                
                {/* Doctor & Video Action */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                  <div className="flex items-center gap-3.5">
                    <div className="w-14 h-14 rounded-full overflow-hidden border border-slate-200/80 bg-slate-50 relative shrink-0">
                      <Image src={currentAppointment.doctorImage} alt={currentAppointment.doctorName} fill className="object-cover" />
                    </div>
                    <div>
                      <h2 className="text-[18px] md:text-[20px] font-semibold text-slate-900 leading-snug tracking-tight">
                        {currentAppointment.doctorName}
                      </h2>
                      <p className="text-[13.5px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <MapPin size={14} className="text-slate-400 shrink-0" />
                        <span>{currentAppointment.hospitalName}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 sm:justify-end">
                    <button 
                      onClick={handleVideoCall}
                      className="h-[38px] px-4 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white font-medium text-[13.5px] transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Video size={15} /> Video Call
                    </button>
                  </div>
                </div>
                
                {/* Timing & Status Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="rounded-[10px] border border-slate-200/80 bg-slate-50/70 px-5 py-4 flex flex-col justify-center">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      Live Status
                    </span>
                    <span className="text-[16px] font-semibold text-slate-900">Consultation Running</span>
                  </div>
                  
                  <div className="rounded-[10px] border border-slate-200/80 bg-slate-50/70 px-5 py-4 flex flex-col justify-center">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                      <Clock size={12} className="text-slate-400" /> Elapsed Time
                    </span>
                    <span className="text-[24px] font-mono font-semibold text-slate-900 leading-none tabular-nums tracking-tight">
                      {formatDuration(timer)}
                    </span>
                  </div>
                </div>

                {/* Serial Token Card */}
                <div className={`flex flex-col md:flex-row rounded-xl border transition-colors ${tokenTheme}`}>
                  
                  {/* Left: Token & Queue */}
                  <div className="flex-[2] p-5 md:p-6 flex flex-col justify-between gap-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-200/70">
                      <div className={`flex items-center gap-4 text-[13px] font-medium ${mainText}`}>
                        <span className="flex items-center gap-1.5"><Calendar size={14} className="text-slate-400" /> {currentAppointment.date}</span>
                        <span className="flex items-center gap-1.5"><Clock size={14} className="text-slate-400" /> {currentAppointment.time}</span>
                      </div>
                      <span className={`text-[11px] font-semibold uppercase tracking-wider ${subText}`}>
                        Appointment Schedule
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
                      <div>
                        <span className={`inline-block text-[11px] font-semibold uppercase tracking-wider mb-2 px-2.5 py-0.5 rounded-[6px] ${badgeTheme}`}>
                          Your Token
                        </span>
                        <div className={`text-[48px] md:text-[56px] font-bold leading-none tracking-tight tabular-nums ${tokenText}`}>
                          {currentAppointment.id.replace(/[^A-Z0-9]/g, "").slice(-4)}
                        </div>
                      </div>
                    
                      <div className="sm:text-right flex flex-col gap-1">
                        <div className={`flex items-center sm:justify-end gap-1.5 font-semibold text-[18px] ${isNow ? "text-emerald-700" : isNext ? "text-amber-700" : "text-slate-900"}`}>
                          {isNow ? (
                            <><CheckCircle2 size={18} /> Your Turn</>
                          ) : isNext ? (
                            <><AlertTriangle size={18} /> 1 Ahead</>
                          ) : (
                            <><Users size={18} className="text-slate-500" /> {peopleAhead} Ahead</>
                          )}
                        </div>
                        <span className={`text-[13.5px] ${subText}`}>{message}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Estimated Wait */}
                  <div className="flex-1 border-t md:border-t-0 md:border-l border-slate-200/70 p-5 md:p-6 flex flex-col items-center justify-center text-center bg-white/60 rounded-b-xl md:rounded-b-none md:rounded-r-xl">
                    <Clock size={20} className={`mb-2 ${iconTheme}`} />
                    <span className={`text-[24px] font-bold leading-none mb-1.5 tracking-tight tabular-nums ${mainText}`}>
                      {isNow ? "0 Min" : isNext ? "~5 Min" : `~${peopleAhead * 15} Min`}
                    </span>
                    <span className={`text-[11px] font-semibold uppercase tracking-wider ${subText}`}>
                      Est. Wait Time
                    </span>
                  </div>
                </div>

              </div>
            )}

          </div>
        )}

        {/* PASSES & MEMOS TAB */}
        {activeTab === "passes" && (
          <div className="max-w-[720px] mx-auto">
            <div className="mb-6 bg-white px-4 py-3 rounded-[10px] border border-slate-200/80 flex items-center gap-2.5 print:hidden">
              <Activity className="text-slate-500 shrink-0" size={16} />
              <p className="text-slate-600 text-[13.5px] font-medium">
                Show this Digital Memo at the hospital reception to confirm your arrival.
              </p>
            </div>
            {allDoctorAppointments.length === 0 ? (
              <div className="bg-white border border-slate-200/80 rounded-xl px-6 py-12 flex flex-col items-center justify-center gap-2 text-center">
                <div className="w-11 h-11 rounded-[10px] bg-slate-100 text-slate-600 flex items-center justify-center mb-1">
                  <Stethoscope size={20} />
                </div>
                <h3 className="text-[16px] font-semibold text-slate-900">No appointment passes</h3>
                <p className="text-[13.5px] text-slate-500 max-w-sm">
                  Confirmed appointment memos will appear here automatically.
                </p>
              </div>
            ) : (
              allDoctorAppointments.map((appointment) => (
                <AppointmentPass key={appointment.id} data={appointment} />
              ))
            )}
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === "history" && (
          <div className="w-full max-w-[820px] mx-auto">
            <h2 className="text-[17px] font-semibold text-slate-900 mb-4 flex items-center gap-2">
              <History size={18} className="text-slate-500" /> Past Appointments
            </h2>
            
            <div className="flex flex-col gap-3">
              {liveAppointments.length === 0 ? (
                <div className="bg-white border border-slate-200/80 rounded-xl px-6 py-12 flex flex-col items-center justify-center gap-2.5 text-center">
                  <div className="w-11 h-11 rounded-[10px] bg-slate-100 text-slate-600 flex items-center justify-center">
                    <History size={20} />
                  </div>
                  <h3 className="text-[16px] font-semibold text-slate-900">No past appointments</h3>
                  <p className="text-[13.5px] text-slate-500 max-w-sm">
                    Your completed and past appointments will appear here once you have consultation history.
                  </p>
                  <p className="text-[12.5px] text-slate-400">আপনার অতীত অ্যাপয়েন্টমেন্টের হিস্ট্রি এখানে দেখা যাবে।</p>
                </div>
              ) : liveAppointments.map((apt) => (
                <div
                  key={apt.id}
                  onClick={() => handleViewDetails(apt.doctorName)}
                  className="bg-white border border-slate-200/80 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:bg-[#fafafa] hover:border-slate-300/90 transition-colors cursor-pointer"
                >

                  <div className="flex items-center gap-4">
                    {/* Date Badge */}
                    <div className="w-14 h-14 rounded-[10px] bg-slate-50 border border-slate-200/80 flex flex-col items-center justify-center shrink-0">
                      <Calendar size={16} className="text-slate-500" />
                      <span className="text-[11px] font-medium text-slate-600 mt-1">{apt.time}</span>
                    </div>

                    {/* Info */}
                    <div>
                      <h3 className="text-[15.5px] font-semibold text-slate-900 tracking-tight">{apt.doctorName}</h3>
                      <p className="text-[13px] text-slate-500">{apt.specialty}</p>
                      <p className="text-[12.5px] text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                        <MapPin size={13} className="text-slate-400" /> {apt.hospitalName} · {apt.date}
                        <span className="text-slate-300">·</span>
                        <span className="font-medium text-slate-700">
                          {apt.fee && Number(apt.fee) > 0 ? `৳${apt.fee}` : "Fee: N/A"}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Status & Action */}
                  <div className="flex items-center justify-between w-full sm:w-auto sm:flex-col sm:items-end gap-2 pt-3 sm:pt-0 border-t sm:border-0 border-slate-100">
                    {apt.status === "Completed" ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[12px] font-medium rounded-[8px]">
                        <CheckCircle2 size={13} /> Completed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 text-sky-700 text-[12px] font-medium rounded-[8px]">
                        <CheckCircle2 size={13} /> {apt.status || "Confirmed"}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewDetails(apt.doctorName);
                      }}
                      className="text-[13px] font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      View Memo <ArrowRight size={14} />
                    </button>
                  </div>

                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* REPORTS TAB (Edge to Edge) */}
      {activeTab === "reports" && (
        <div className="w-full">
           <ReportsPage isEmbedded={true} />
        </div>
      )}

      {/* Telemedicine Consultation Room Modal */}
      <TelemedicineRoomModal
        isOpen={isVideoModalOpen}
        onClose={() => setIsVideoModalOpen(false)}
        doctorName={currentAppointment?.doctorName || "Doctor"}
        specialty={currentAppointment?.specialty || ""}
        doctorImage={currentAppointment?.doctorImage || "/images/Oxpecker_icon.png"}
        hospitalName={currentAppointment?.hospitalName || "Oxpecker"}
        patientName={currentAppointment?.patientName || user?.name || "Patient"}
        serialNumber={currentAppointment?.id.replace(/[^A-Z0-9]/g, "").slice(-4) || "S-00"}
      />

    </div>
  );
}
