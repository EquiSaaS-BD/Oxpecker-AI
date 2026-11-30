"use client";

import React from "react";
import {
  MessageSquare,
  Building2,
  HeartPulse,
  Network,
  Database,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/context/LanguageContext";
import Link from "next/link";

export interface WhyUsBentoProps {
  className?: string;
}

export function WhyUsBento({ className }: WhyUsBentoProps) {
  const { t } = useLanguage();

  return (
    <section
      id="features"
      className={cn(
        "py-16 sm:py-20 bg-[#FAFAFA] border-t border-slate-200/80 relative z-10 w-full",
        className
      )}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center mb-12">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {t("One Platform For All", "সবার জন্য এক স্বাস্থ্য প্ল্যাটফর্ম")}
          </h2>
          <p className="text-slate-600 text-sm sm:text-[15px] max-w-2xl mx-auto mt-2.5 leading-relaxed">
            {t(
              "The platform brings doctor, hospital, emergency triage, and digital health-record tools together in one place.",
              "ডাক্তার, হাসপাতাল এবং স্বাস্থ্য রেকর্ডের আধুনিক সব সুবিধা এখন একটি মাত্র প্ল্যাটফর্মে।"
            )}
          </p>
        </div>

        {/* Minimalist Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Centralized Healthcare Cloud (Spans 2 cols) */}
          <div className="md:col-span-2 rounded-xl bg-white border border-slate-200/80 hover:border-slate-300/90 p-6 sm:p-7 flex flex-col justify-between transition-colors">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-[8px] bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
                <Network size={18} />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                {t("Centralized Healthcare Cloud", "এক জায়গায় সব রেকর্ড")}
              </span>
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                {t("Keep Health Records Together", "স্বাস্থ্য রেকর্ড এক জায়গায় রাখুন")}
              </h3>
              <p className="text-slate-600 text-sm leading-relaxed max-w-xl">
                {t(
                  "Keep reports, past prescriptions, and important health history together so they can be shared securely with any authorized doctor across Bangladesh.",
                  "রিপোর্ট, আগের প্রেসক্রিপশন ও গুরুত্বপূর্ণ স্বাস্থ্য তথ্য ক্লাউডে এনক্রিপ্টেড রাখুন, যাতে জরুরি মুহূর্তে যে কোনো রেজিস্টার্ড চিকিৎসকের সাথে শেয়ার করা যায়।"
                )}
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-slate-500 font-medium">
                <Database size={14} className="text-slate-400" />
                {t("Fast & Interoperable Storage", "আন্তর্জাতিক মানের সুরক্ষিত সংরক্ষণ")}
              </span>
              <Link
                href="/about"
                className="text-slate-900 hover:text-slate-600 font-medium inline-flex items-center gap-1 transition-colors"
              >
                <span>{t("Learn About Our Architecture", "সিস্টেম আর্কিটেকচার জানুন")}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>

          {/* Card 2: Emergency Health Summary */}
          <div className="rounded-xl bg-white border border-slate-200/80 hover:border-slate-300/90 p-6 sm:p-7 flex flex-col justify-between transition-colors">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-[8px] bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
                <HeartPulse size={18} />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                {t("Life-Saving Triage", "জরুরি মুহূর্তে")}
              </span>
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                {t("Emergency Health Summary", "জরুরি স্বাস্থ্য তথ্য")}
              </h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                {t(
                  "Instant emergency QR profile helping authorized doctors access patient blood group, pacemaker status, critical allergies, and emergency contacts in under 5 seconds.",
                  "জরুরি পরিস্থিতিতে কথা বলতে না পারলেও QR কোড স্ক্যান করে ডাক্তার রোগীর রক্তের গ্রুপ, ড্রাগ অ্যালার্জি এবং জরুরি অভিভাবকের ফোন নম্বর পেয়ে যাবেন।"
                )}
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 font-medium">
                {t("Instant 5-Sec Retrieval", "তাৎক্ষণিক ৫ সেকেন্ডে উদ্ধার")}
              </span>
              <span className="px-2 py-0.5 rounded-[6px] bg-slate-100 text-slate-700 font-mono text-[11px]">
                999 Ready
              </span>
            </div>
          </div>

          {/* Card 3: Hospital Bed Information */}
          <div className="rounded-xl bg-white border border-slate-200/80 hover:border-slate-300/90 p-6 sm:p-7 flex flex-col justify-between transition-colors">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-[8px] bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
                <Building2 size={18} />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                {t("Live Capacity", "হাসপাতাল পর্যবেক্ষণ")}
              </span>
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                {t("Hospital Bed Information", "হাসপাতালের বেডের তথ্য")}
              </h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                {t(
                  "Live network telemetry enabling real-time ICU, general bed, and emergency facility availability across leading hospitals in Bangladesh.",
                  "হাসপাতালগুলোর আইসিইউ ও সাধারণ বেডের তথ্য হালনাগাদ দেখে সময় নষ্ট না করে সঠিক হাসপাতালে দ্রুত পৌঁছানোর সুবিধা।"
                )}
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 font-medium">
                {t("Verified Telemetry", "যাচাইকৃত নেটওয়ার্ক")}
              </span>
              <Link
                href="/hospitals"
                className="text-slate-900 hover:text-slate-600 font-medium inline-flex items-center gap-1 transition-colors"
              >
                <span>{t("View Hospitals", "হাসপাতাল দেখুন")}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>

          {/* Card 4: Multilingual Clinical Assistant (Spans 2 cols) */}
          <div className="md:col-span-2 rounded-xl bg-white border border-slate-200/80 hover:border-slate-300/90 p-6 sm:p-7 flex flex-col justify-between transition-colors">
            <div className="space-y-3">
              <div className="w-9 h-9 rounded-[8px] bg-slate-100 text-slate-700 flex items-center justify-center mb-4">
                <MessageSquare size={18} />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                {t("Multilingual Clinical Assistant", "বাংলা ও ইংরেজি এআই ডাক্তার")}
              </span>
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                {t(
                  "Ask Health Questions & Scan Prescriptions",
                  "স্বাস্থ্য প্রশ্ন করুন ও প্রেসক্রিপশন স্ক্যান করুন"
                )}
              </h3>
              <p className="text-slate-600 text-sm leading-relaxed max-w-2xl">
                {t(
                  "Powered by Microsoft Azure OpenAI and Computer Vision Read OCR. Decodes doctor handwriting, checks generic medicine alternatives, and triages symptoms under DGHS & WHO medical protocols.",
                  "মাইক্রোসফট Azure ও কম্পিউটার ভিশন প্রযুক্তির সমন্বয়ে ডাক্তারের হাতের লেখা ডিকোড, সাশ্রয়ী জেনেরিক বিকল্প ওষুধ এবং স্বাস্থ্য অধিদপ্তরের প্রটোকল অনুযায়ী প্রাথমিক পরামর্শ নিন।"
                )}
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 font-medium">
                {t("Trained on 9,600+ DGHS/WHO Clinical Cases", "১৫০টি রোগের ৯,৬০০+ ক্লিনিক্যাল কেস")}
              </span>
              <Link
                href="/chat?category=symptoms"
                className="text-slate-900 hover:text-slate-600 font-medium inline-flex items-center gap-1 transition-colors"
              >
                <span>{t("Start AI Health Chat", "এআই স্বাস্থ্য চ্যাট শুরু করুন")}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default WhyUsBento;
