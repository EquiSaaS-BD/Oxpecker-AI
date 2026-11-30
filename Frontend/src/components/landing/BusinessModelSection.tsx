"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Globe2, Megaphone, Percent, ShieldCheck } from "lucide-react";

export function BusinessModelSection() {
  return (
    <section className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 bg-slate-50/80 border-t border-slate-200/80">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
              Business Model &amp; Worldwide Readiness
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              100% Free for Patients. Partner-Funded, Globally Scalable Ecosystem.
            </h2>
            <p className="text-sm text-slate-600">
              Patients never pay extra (<strong className="text-slate-900">৳0 forever</strong>). Verified hospitals, diagnostic centers, and doctors fund the platform while receiving patient flow, management software, AI, and white-label licensing.
            </p>
          </div>
          <Link
            href="/business-model"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold w-fit shrink-0 transition-colors"
          >
            Full Business Model &amp; Validation <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-2xs">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            <h3 className="text-sm font-black text-slate-900">Patients: Always ৳0 Free</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Digital Health ID, Bengali AI assistant, prescription scanner, and doctor directory with zero hidden patient charges.
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-2xs">
            <Percent className="w-5 h-5 text-slate-900" />
            <h3 className="text-sm font-black text-slate-900">10% Partner Commission</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Primary revenue on Oxpecker-referred partner payments—bundled with management software, AI, and white-label license.
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-2xs">
            <BadgeCheck className="w-5 h-5 text-sky-600" />
            <h3 className="text-sm font-black text-slate-900">Verified Blue Badge</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Optional subscription (proposed ৳499–999/mo for doctors) + mandatory BMDC verification for full profile &amp; analytics.
            </p>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-2xs">
            <div className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-teal-600" />
              <Globe2 className="w-4 h-4 text-slate-400" />
            </div>
            <h3 className="text-sm font-black text-slate-900">Visit/Click Ads &amp; Worldwide</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Geo + specialty CPC/CPV ads (mandatory Sponsored label, verified partners only) built on a country-agnostic worldwide core.
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          *All prices are proposed subject to market validation. Current revenue = ৳0; 90-day free pilot (20 clinics, 100 professionals) is a rollout plan, not claimed traction.
        </p>
      </div>
    </section>
  );
}
