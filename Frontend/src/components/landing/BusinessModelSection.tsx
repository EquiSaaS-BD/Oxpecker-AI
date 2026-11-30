"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Globe2, Megaphone, Percent, ShieldCheck } from "lucide-react";

export function BusinessModelSection() {
  return (
    <section className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8 bg-[#FAFAFA] border-t border-slate-200/80">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Business Model &amp; Worldwide Readiness
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              100% Free for Patients. Partner-Funded, Globally Scalable Ecosystem.
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Patients never pay extra (<strong className="font-semibold text-slate-900">৳0 forever</strong>). Verified hospitals, diagnostic centers, and doctors fund the platform while receiving patient flow, management software, AI, and white-label licensing.
            </p>
          </div>
          <Link
            href="/business-model"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium w-fit shrink-0 transition-colors"
          >
            Full Business Model &amp; Validation <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2">
            <ShieldCheck className="w-5 h-5 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Patients: Always ৳0 Free</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Digital Health ID, Bengali AI assistant, prescription scanner, and doctor directory with zero hidden patient charges.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2">
            <Percent className="w-5 h-5 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">10% Partner Commission</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Primary revenue on Oxpecker-referred partner payments, bundled with management software, AI, and white-label license.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2">
            <BadgeCheck className="w-5 h-5 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">Verified Blue Badge</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Optional subscription (proposed ৳499-999/mo for doctors) + mandatory BMDC verification for full profile &amp; analytics.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-2">
            <div className="flex items-center gap-2">
              <Megaphone className="w-5 h-5 text-slate-700" />
              <Globe2 className="w-4 h-4 text-slate-400" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">Visit/Click Ads &amp; Worldwide</h3>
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
