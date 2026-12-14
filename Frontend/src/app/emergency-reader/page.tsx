"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { 
  ShieldAlert, 
  Phone, 
  AlertTriangle, 
  ArrowLeft,
  QrCode,
  Heart,
  Pill,
  User,
  Calendar
} from "lucide-react";
import type { OfflineEmergencyProfile } from "@/lib/healthpass-offline-qr";
import { Button } from "@/components/ui/button";

export default function EmergencyReaderPage() {
  const [profile, setProfile] = useState<OfflineEmergencyProfile | null>(null);
  const [manualInput, setManualInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const verifySignedQr = async (qrData: string) => {
    setIsLookingUp(true);
    setError(null);
    try {
      const response = await fetch("/api/healthpass/sign", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", qrData }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.profile) throw new Error(data.error || "Signed HealthPass could not be verified.");
      setProfile(data.profile);
    } catch (err) {
      console.error("HEALTHPASS_QR_SCAN_FAILED", err);
      setProfile(null);
      setError(err instanceof Error ? err.message : "QR যাচাই করা যায়নি।");
    } finally {
      setIsLookingUp(false);
    }
  };

  const mapServerPatientToProfile = (patient: any): OfflineEmergencyProfile => ({
    version: 1,
    healthId: String(patient.card_number || patient.health_id || patient.id || ""),
    fullName: String(patient.full_name_bn || patient.full_name || ""),
    bloodGroup: String(patient.blood_group || ""),
    dateOfBirth: String(patient.date_of_birth || ""),
    emergencyContact: String(patient.emergency_contact_phone || ""),
    emergencyContactName: String(patient.emergency_contact_name || ""),
    knownAllergies: Array.isArray(patient.allergies) ? patient.allergies : [],
    chronicDiseases: Array.isArray(patient.chronic_conditions) ? patient.chronic_conditions : [],
    currentMedications: Array.isArray(patient.active_medications)
      ? patient.active_medications
      : Array.isArray(patient.current_medications)
      ? patient.current_medications
      : [],
    organDonor: Boolean(patient.organ_donor),
  });

  const lookupByHealthId = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setIsLookingUp(true);
    try {
      const res = await fetch(`/api/emergency/patient?query=${encodeURIComponent(trimmed)}`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403) {
        setError(
          "রোগী (Patient) অ্যাকাউন্ট থেকে অন্য কারো ইমার্জেন্সি রেকর্ড অনুসন্ধান করা অনুমোদিত নয়। জরুরি ব্রেক-গ্লাস লুকআপের জন্য ডাক্তার/হাসপাতাল হিসেবে প্রবেশ করুন অথবা লগআউট করুন।"
        );
        return;
      }
      if (res.ok && data?.patient) {
        setProfile(mapServerPatientToProfile(data.patient));
        setError(null);
        return;
      }
      setError(data?.error || "সঠিক QR কোড ডাটা বা HealthPass ID পাওয়া যায়নি।");
    } catch {
      setError("জরুরি রেকর্ড অনুসন্ধানে নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    } finally {
      setIsLookingUp(false);
    }
  };

  // Check URL fragment hash or query param (?cardId= / ?query=) on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const hash = window.location.hash;
      const params = new URLSearchParams(window.location.search);
      const queryCard = params.get("cardId") || params.get("query");

      if (hash && hash.includes("data=")) {
        void verifySignedQr(hash);
      } else if (queryCard && queryCard.trim()) {
        setManualInput(queryCard.trim());
        lookupByHealthId(queryCard.trim());
      } else {
        setProfile(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleManualDecode = async () => {
    if (isLookingUp) return;
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    if (trimmed.includes("YUNET1:") || trimmed.includes("data=")) return verifySignedQr(trimmed);
    await lookupByHealthId(trimmed);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        
        {/* Simple Top Navigation */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <Link 
            href="/health-card" 
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            পূর্বের পেজে ফিরুন
          </Link>
          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded border border-slate-200">
            Authorized Emergency Scan
          </span>
        </div>

        {/* Clean Professional Header */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                জরুরি চিকিৎসা তথ্য (Emergency Medical Record)
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                জরুরি পরিস্থিতিতে ইন্টারনেট ছাড়াই কিউআর কার্ড থেকে সংগৃহীত সরাসরি তথ্য।
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10px] font-semibold text-slate-400 block uppercase">জরুরি সেবা</span>
              <span className="text-xs font-bold text-rose-600">999 • 16263</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg p-3">
            {error}
          </div>
        )}

        {/* Patient Profile Card (Minimal & High Contrast) */}
        {profile && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
            
            {/* Primary Details Row */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className="text-[11px] uppercase font-bold text-slate-400 tracking-wider">রোগীর নাম</span>
                <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                  {profile.fullName}
                </h2>
                <div className="flex items-center gap-2 text-xs text-slate-500 mt-1 font-mono">
                  <span>ID: {profile.healthId}</span>
                  {profile.dateOfBirth && <span>• জন্ম: {profile.dateOfBirth}</span>}
                </div>
              </div>

              {/* Clean Blood Group Pill */}
              {profile.bloodGroup && <div className="text-center bg-rose-50 border border-rose-200 rounded-lg px-4 py-2 shrink-0">
                <span className="text-[10px] uppercase font-bold text-rose-600 block">রক্তের গ্রুপ</span>
                <span className="text-2xl font-black text-rose-700 leading-tight">
                  {profile.bloodGroup}
                </span>
              </div>}
            </div>

            {/* Critical Allergies Section */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5">
              <span className="text-xs font-bold text-rose-700 uppercase tracking-wide flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                ড্রাগ অ্যালার্জি (Known Drug Allergies)
              </span>
              <p className="text-xs font-medium text-slate-800">
                {profile.knownAllergies.length > 0 
                  ? profile.knownAllergies.join(", ") 
                  : "এই কার্ডে অ্যালার্জির তথ্য নেই"}
              </p>
            </div>

            {/* Chronic Conditions & Active Meds Table */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Heart className="h-3.5 w-3.5 text-slate-500" />
                  দীর্ঘস্থায়ী রোগ (Chronic Conditions)
                </span>
                <p className="text-xs text-slate-600">
                  {profile.chronicDiseases.length > 0 
                    ? profile.chronicDiseases.join(", ") 
                    : "এই কার্ডে রোগের তথ্য নেই"}
                </p>
              </div>

              <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Pill className="h-3.5 w-3.5 text-slate-500" />
                  নিয়মিত ওষুধ (Current Medications)
                </span>
                <p className="text-xs text-slate-600">
                  {profile.currentMedications.length > 0 
                    ? profile.currentMedications.join(", ") 
                    : "এই কার্ডে ওষুধের তথ্য নেই"}
                </p>
              </div>
            </div>

            {/* Emergency Contact & Calling Action */}
            <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block">জরুরি অভিভাবকের নম্বর</span>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {profile.emergencyContactName ? `${profile.emergencyContactName}: ` : ""}
                  {profile.emergencyContact || "নম্বর নথিভুক্ত নেই"}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {profile.emergencyContact && (
                  <a href={`tel:${profile.emergencyContact}`}>
                    <Button size="sm" className="bg-slate-900 hover:bg-slate-800 text-white text-xs h-8">
                      <Phone className="h-3 w-3 mr-1" />
                      কল করুন
                    </Button>
                  </a>
                )}
                <a href="tel:999">
                  <Button size="sm" variant="outline" className="text-xs h-8 text-rose-600 border-rose-200 hover:bg-rose-50">
                    ৯৯৯ ইমার্জেন্সি
                  </Button>
                </a>
              </div>
            </div>

          </div>
        )}

        {/* Minimal Manual Decoder Input */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <span className="text-xs font-medium text-slate-500">
            ম্যানুয়ালি QR কোড লিংক বা HealthPass ID (যেমন HP-2026-8841) লিখুন:
          </span>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleManualDecode();
                }
              }}
              placeholder="HP-2026-8841 বা https://...#data=..."
              className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-slate-400"
            />
            <Button size="sm" onClick={handleManualDecode} disabled={isLookingUp} variant="outline" className="text-xs h-8">
              {isLookingUp ? "খোঁজা হচ্ছে..." : "ডিকোড / খুঁজুন"}
            </Button>
          </div>
        </div>

      </div>
    </div>
  );
}
