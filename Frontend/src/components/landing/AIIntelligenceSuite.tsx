"use client";

import { Stethoscope, FileText, Bot, Activity, ArrowRight, HeartPulse, Check } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import Link from "next/link";

export function AIIntelligenceSuite() {
  const { t } = useLanguage();

  return (
    <section id="services" className="relative py-16 lg:py-24 bg-white border-t border-slate-200/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20 lg:space-y-24">

        {/* 1. Emergency Health Profile */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <div className="space-y-5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <HeartPulse size={14} className="text-slate-500" />
              <span>{t("Emergency Health Profile", "জরুরি চিকিৎসা প্রোফাইল")}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
              {t("A Planned Emergency Profile for Faster Decisions", "দ্রুত সিদ্ধান্তের জন্য পরিকল্পিত জরুরি প্রোফাইল")}
            </h2>
            <p className="text-slate-600 text-sm sm:text-[15px] leading-relaxed">
              {t(
                "The planned emergency profile is designed to help authorized doctors check a patient's blood group, serious allergies, and key medical history when the patient cannot respond.",
                "পরিকল্পিত জরুরি প্রোফাইলের মাধ্যমে রোগী কথা বলতে না পারলে অনুমোদিত ডাক্তার তার রক্তের গ্রুপ, গুরুতর অ্যালার্জি এবং প্রয়োজনীয় চিকিৎসার তথ্য দেখতে পারবেন।"
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {[
                t("Blood Group & Basic Details", "রক্তের গ্রুপ ও সাধারণ তথ্য"),
                t("Serious Medicine Allergies", "গুরুতর ওষুধের অ্যালার্জি"),
                t("Major Diseases & Surgeries", "বড় রোগ ও অপারেশনের তথ্য"),
                t("Planned Access Controls", "পরিকল্পিত প্রবেশাধিকার নিয়ন্ত্রণ")
              ].map((feature, i) => (
                <div key={i} className="flex items-center gap-2 text-slate-700 text-sm font-medium">
                  <Check size={15} className="text-slate-500 shrink-0" />
                  <span>{feature}</span>
                </div>
              ))}
            </div>
            <div className="pt-2">
              <Link
                href="/doctor/dashboard"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors"
              >
                <span>{t("Preview Emergency Profile", "জরুরি প্রোফাইলের নমুনা দেখুন")}</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div>
            <div className="rounded-xl bg-[#FAFAFA] border border-slate-200/80 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200/70 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-[8px] bg-white border border-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                    <HeartPulse size={18} />
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                      Emergency Profile Preview
                    </span>
                    <h4 className="font-semibold text-slate-900 text-sm sm:text-base">
                      Rafin Hossain (ID: BD-H-10928374)
                    </h4>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-[6px] bg-rose-50 text-rose-700 text-xs font-semibold shrink-0">
                  O+ Positive
                </span>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="p-3.5 bg-white rounded-[10px] border border-slate-200/80 flex items-start gap-2.5">
                  <HeartPulse size={15} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-slate-900 font-semibold block">Medicine Allergy</strong>
                    <span className="text-slate-600">
                      Penicillin: sample record of a previous severe reaction. Confirm details before treatment.
                    </span>
                  </div>
                </div>

                <div className="p-3.5 bg-white rounded-[10px] border border-slate-200/80 flex items-start gap-2.5">
                  <Activity size={15} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-slate-900 font-semibold block">Existing Conditions</strong>
                    <span className="text-slate-600">
                      Type 2 diabetes, mild high blood pressure, daily metformin 500 mg
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-1 flex items-center justify-between text-xs text-slate-500">
                <span>
                  Attending Hospital: <strong className="font-medium text-slate-800">Square Hospital ER</strong>
                </span>
                <span className="text-emerald-700 font-medium">Sample Access Log</span>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Bengali & English Symptom Guide */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <div className="order-2 lg:order-1">
            <div className="rounded-xl bg-[#FAFAFA] border border-slate-200/80 p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[8px] bg-white border border-slate-200/80 text-slate-700 flex items-center justify-center shrink-0">
                  <HeartPulse size={18} />
                </div>
                <div>
                  <h4 className="font-semibold text-slate-900 text-sm sm:text-base">Example Symptom Summary</h4>
                  <p className="text-xs text-slate-500">Sample result for interface preview only</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs font-medium text-slate-600">
                  <span>Suggested urgency</span>
                  <span className="text-slate-900 font-semibold">Moderate</span>
                </div>
                <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-500 rounded-full w-[60%]" />
                </div>
              </div>

              <div className="bg-white p-3.5 rounded-[10px] border border-slate-200/80 flex justify-between items-center gap-3">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
                    Suggested Next Step
                  </p>
                  <p className="font-medium text-slate-900 text-sm">
                    Rest, hydrate, and talk to a doctor if it continues
                  </p>
                </div>
                <ArrowRight size={16} className="text-slate-400 shrink-0" />
              </div>
            </div>
          </div>

          <div className="space-y-5 order-1 lg:order-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Stethoscope size={14} className="text-slate-500" />
              <span>{t("Bengali & English Symptom Guide", "বাংলা ও ইংরেজি লক্ষণ সহায়িকা")}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
              {t("Describe Symptoms in Everyday Bengali", "সহজ বাংলায় আপনার লক্ষণ লিখুন")}
            </h2>
            <p className="text-slate-600 text-sm sm:text-[15px] leading-relaxed">
              {t(
                "Describe how you feel in everyday Bengali. The assistant shares general guidance and helps you choose which type of doctor to see. It does not replace a doctor's diagnosis.",
                "আপনার শারীরিক সমস্যা সহজ বাংলায় লিখুন। সহকারী সাধারণ স্বাস্থ্য তথ্য দেবে এবং কোন ধরনের ডাক্তার দেখানো দরকার তা বুঝতে সাহায্য করবে। এটি ডাক্তারের রোগ নির্ণয়ের বিকল্প নয়।"
              )}
            </p>
            <div className="pt-1">
              <Link
                href="/chat?category=symptoms"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 hover:text-slate-600 transition-colors"
              >
                <span>{t("Start AI Health Chat", "এআই স্বাস্থ্য চ্যাট শুরু করুন")}</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>

        {/* 3. Prescription & Report Scanner */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <div className="space-y-5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <FileText size={14} className="text-slate-500" />
              <span>{t("Prescription & Report Scanner", "প্রেসক্রিপশন ও রিপোর্ট স্ক্যানার")}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
              {t("Understand Prescriptions in Simple Language", "সহজ ভাষায় প্রেসক্রিপশন বুঝুন")}
            </h2>
            <p className="text-slate-600 text-sm sm:text-[15px] leading-relaxed">
              {t(
                "Upload a prescription or test report. The scanner reads medicine names, doses, schedules, and important instructions, then explains them in simple language.",
                "প্রেসক্রিপশন বা টেস্ট রিপোর্টের ছবি আপলোড করুন। স্ক্যানার ওষুধের নাম, ডোজ, সময় এবং জরুরি নির্দেশনা পড়ে সহজ ভাষায় বুঝিয়ে দেবে।"
              )}
            </p>
            <div className="pt-1">
              <Link
                href="/chat?category=prescriptions"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900 hover:text-slate-600 transition-colors"
              >
                <span>{t("Upload Prescription Now", "প্রেসক্রিপশন স্ক্যান করুন")}</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>

          <div className="flex justify-center lg:justify-end">
            <div className="w-full max-w-md rounded-xl bg-[#FAFAFA] border border-slate-200/80 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200/70 pb-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Bot size={15} className="text-slate-600" /> Prescription Reader
                </div>
                <span className="text-[11px] bg-slate-200/70 text-slate-700 font-medium px-2 py-0.5 rounded-[6px]">
                  Text Scan
                </span>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="p-3.5 bg-white rounded-[10px] border border-slate-200/80 space-y-1">
                  <div className="flex justify-between items-center gap-2">
                    <strong className="text-slate-900 text-[13px] font-semibold">Napa Extra 500mg+65mg</strong>
                    <span className="text-[11px] text-slate-700 font-mono font-medium shrink-0">1 + 0 + 1 (3 Days)</span>
                  </div>
                  <p className="text-slate-600">Instruction: Take after meal for acute headache or fever.</p>
                </div>
                <div className="p-3.5 bg-white rounded-[10px] border border-slate-200/80 space-y-1">
                  <div className="flex justify-between items-center gap-2">
                    <strong className="text-slate-900 text-[13px] font-semibold">Seclo 20mg (Omeprazole)</strong>
                    <span className="text-[11px] text-slate-700 font-mono font-medium shrink-0">1 + 0 + 1 (14 Days)</span>
                  </div>
                  <p className="text-slate-600">Instruction: Take 30 minutes before breakfast and dinner.</p>
                </div>
              </div>
              <div className="pt-1 text-center text-[11px] text-slate-500">
                Example only. Follow the prescription instructions.
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}

export default AIIntelligenceSuite;
