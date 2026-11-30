import Link from "next/link";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Globe2,
  HeartHandshake,
  Layers,
  Megaphone,
  Percent,
  ShieldAlert,
  Sparkles,
  Stethoscope,
} from "lucide-react";

export const metadata = {
  title: "Business Model & Worldwide Readiness | Oxpecker AI",
  description:
    "100% free for patients forever. Partner-funded healthcare ecosystem powered by 10% referral commission, BMDC-verified Blue Badge subscriptions, and visit/click-based ads.",
};

const STAKEHOLDERS = [
  {
    party: "Patients (রোগী)",
    role: "Digital Health ID, Bengali AI Assistant, Prescription Scanner, Doctor Directory",
    pays: "No — Always ৳0 Free",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  {
    party: "Doctors (ডাক্তার)",
    role: "Consultations, verified directory listing, AI Report Analyzer (assistive)",
    pays: "Yes — Commission / Blue Badge / Ads",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  {
    party: "Hospitals (হাসপাতাল)",
    role: "Patient admissions, live bed/ICU & clinical care + management software",
    pays: "Yes — Commission / Subscription / Ads",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  {
    party: "Diagnostic Centers (ল্যাব)",
    role: "Diagnostic test execution, structured report delivery & lab workflow",
    pays: "Yes — Commission / Subscription / Ads",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
  },
  {
    party: "Roadmap: Pharmacies, NRB Families & NGOs",
    role: "Prescription-to-order fulfillment, remote NRB family care, public health programs",
    pays: "Yes — Dedicated expansion models",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
];

const PRICING_SUMMARY = [
  { item: "All Patient Services (রোগীর সব সেবা)", value: "৳0 — Always Free Forever", note: "Zero surcharge added to patient bills" },
  { item: "New Partner Free Pilot (৯০-দিনের ফ্রি পাইলট)", value: "First 90 Days ৳0", note: "Rollout plan: 20 clinics, 100 professionals (plan, not traction)" },
  { item: "Primary Partner Commission", value: "10% per referred payment", note: "Includes patient flow + management software + AI + white-label license" },
  { item: "Verified Blue Badge Subscription (Optional)", value: "৳499–999 / month (proposed)", note: "Requires Subscription + BMDC verification; higher custom tier for clinics/hospitals" },
  { item: "Visit & Click-Based Ads System (Optional)", value: "CPC / CPV (Boost ৳500–1,000/wk proposed)", note: "District/Upazila + specialty targeting; mandatory Sponsored label; verified partners only" },
];

const ROLLOUT_STAGES = [
  { step: "01", title: "Free Listing & Trust First", desc: "Onboard doctors, clinics, and diagnostic labs via zero-cost verified listings to build directory trust." },
  { step: "02", title: "90-Day Free Pilot", desc: "Target 20 clinics & 100 professionals for 90 days at ৳0 to measure patient flow and clinician time saved." },
  { step: "03", title: "10% Commission + Blue Badge", desc: "Activate 10% partner commission and BMDC-verified Blue Badge subscriptions with value-proven partners." },
  { step: "04", title: "Visit & Click Ads System", desc: "Launch geo- and specialty-targeted PPC/CPV ads once organic patient search traffic matures." },
  { step: "05", title: "Worldwide Expansion", desc: "Replicate the country-agnostic core into new countries by localizing language & onboarding local partners." },
];

const RISKS_VALIDATION = [
  { risk: "Partner willingness to pay 10% commission", test: "Measure pilot conversion by proving combined value of patient flow + software + AI + white-label." },
  { risk: "Patient repeat retention", test: "Track Digital Health ID reuse rate across follow-up visits, prescriptions, and lab reports." },
  { risk: "Variable AI API cost at scale", test: "Monitor per-user/per-partner AI inference cost using deterministic-first processing + 6-tier model routing." },
  { risk: "Clinical & marketplace trust", test: "Zero badges without BMDC verification; mandatory Sponsored ad labels; explicit consent for all health data." },
];

export default function BusinessModelPage() {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Navbar />

      <main className="flex-1 pt-24 sm:pt-28 pb-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto space-y-10">
          {/* Header & Honesty Banner */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-black uppercase tracking-wider">
                Unified Business Model &amp; Worldwide Readiness
              </span>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold">
                Patients Always ৳0 Free
              </span>
              <span className="px-3 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-xs font-bold">
                10% Partner Commission Core
              </span>
            </div>

            <div className="space-y-3 max-w-4xl">
              <h1 className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
                Free Healthcare Access for Patients. Complete AI Operating System for Partners.
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Oxpecker AI never charges patients. Revenue comes strictly from verified healthcare partners through{" "}
                <strong className="text-slate-900">10% referral commission</strong>, optional{" "}
                <strong className="text-slate-900">BMDC-verified Blue Badge subscriptions</strong>, and optional{" "}
                <strong className="text-slate-900">visit &amp; click-based targeted ads</strong>. In return, partners receive{" "}
                <strong className="text-slate-900">patient flow + management software + AI + white-label license</strong>—designed to operate in Bangladesh today and scale worldwide.
              </p>
            </div>

            <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4 flex items-start gap-3 text-xs sm:text-sm text-amber-950">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Transparency &amp; Stage Notice (সততা ও বর্তমান অবস্থা)</p>
                <p className="text-amber-900 mt-0.5">
                  All listed prices are <strong>proposed</strong> and subject to market validation.{" "}
                  <strong>Current revenue = ৳0</strong>; the 90-day pilot (20 clinics, 100 professionals) is an execution plan, not claimed traction.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/demo"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold transition-colors"
              >
                60-Second Live Judge Demo <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/hospital/dashboard/integrations"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs sm:text-sm font-bold transition-colors"
              >
                <Building2 className="w-4 h-4 text-sky-600" /> Partner Workspace
              </Link>
            </div>
          </section>

          {/* 3 Primary Revenue Streams + Roadmap */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900">Partner Revenue Streams &amp; Value Exchange</h2>
              <span className="text-xs font-bold text-slate-500">Zero extra cost to patients</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Stream 1 */}
              <div className="bg-white rounded-2xl border-2 border-slate-900 p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <Percent className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-slate-900 text-white">
                    Primary Stream
                  </span>
                </div>
                <h3 className="text-lg font-black text-slate-900">1. 10% Partner Commission</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Hospitals, Diagnostic Centers, and Doctors pay <strong>10% per payment</strong> from Oxpecker-referred patients. Zero surcharge is added to the patient&apos;s bill.
                </p>
                <ul className="space-y-1.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> Verified patient flow from Oxpecker directory &amp; AI triage</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> Full HMS / chamber management software</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> Platform AI + Doctor Report Analyzer (assistive)</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> <strong>White-Label License</strong> under partner&apos;s own brand</li>
                </ul>
              </div>

              {/* Stream 2 */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
                    <BadgeCheck className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                    Optional • ৳499–999/mo*
                  </span>
                </div>
                <h3 className="text-lg font-black text-slate-900">2. Subscription + Blue Badge</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Basic listing is free. Paid subscribers unlock verified trust credentials, rich profiles, and analytics. Higher custom tier for clinics &amp; hospitals.
                </p>
                <ul className="space-y-1.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" /> <strong>Strict Rule:</strong> Subscription + BMDC verification = Blue Badge</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" /> Never sold without verification — preserves patient trust</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" /> Full profile (photo, schedule, services) + view/call analytics</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" /> Eligibility to run targeted platform ads</li>
                </ul>
              </div>

              {/* Stream 3 */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                    <Megaphone className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                    Optional • Visit &amp; Click (CPC/CPV)
                  </span>
                </div>
                <h3 className="text-lg font-black text-slate-900">3. Visit &amp; Click Ads System</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Google Ads-style placement at the top of search results, charged on <strong>visits and clicks (CPC/CPV)</strong> with optional starter Boost budgets (proposed ৳500–1,000/wk).
                </p>
                <ul className="space-y-1.5 text-xs text-slate-700 pt-2 border-t border-slate-100">
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" /> Geo targeting (District / Upazila) + Specialty / Service</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" /> Mandatory <strong>&ldquo;Sponsored / বিজ্ঞাপন&rdquo;</strong> transparency label</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" /> Restricted strictly to BMDC/facility-verified partners</li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" /> Activated after organic traffic builds in Stage 4</li>
                </ul>
              </div>
            </div>

            {/* Roadmap Strip */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Sparkles className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-black text-slate-900">Stream 4 — Future Expansion Roadmap</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <strong>Pharmacy Order Commission</strong> (prescription scan → medicine order) &bull;{" "}
                    <strong>NRB Family Package</strong> (overseas children subscription for parents&apos; care in Bangladesh) &bull;{" "}
                    <strong>Diagnostic Lab Report Analyzer Revenue Share</strong> (in development).
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Stakeholders & Pricing Summary */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <HeartHandshake className="w-5 h-5 text-emerald-600" />
                Who Participates &amp; Who Pays
              </h2>
              <div className="space-y-2.5">
                {STAKEHOLDERS.map((s) => (
                  <div key={s.party} className="p-3 rounded-xl border border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black text-slate-900">{s.party}</p>
                      <p className="text-[11px] text-slate-600">{s.role}</p>
                    </div>
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 w-fit ${s.badgeClass}`}>
                      {s.pays}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <Layers className="w-5 h-5 text-sky-600" />
                Proposed Pricing Summary
              </h2>
              <div className="divide-y divide-slate-100">
                {PRICING_SUMMARY.map((row) => (
                  <div key={row.item} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">{row.item}</span>
                      <span className="text-xs font-mono font-black text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-md">
                        {row.value}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">{row.note}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 5-Stage Rollout & Worldwide Design */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
                <Globe2 className="w-5 h-5 text-sky-600" />
                5-Stage Rollout Sequence &amp; Worldwide Architecture
              </h2>
              <span className="text-xs font-bold text-slate-500">Current operations: Bangladesh • Core: Worldwide-ready</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {ROLLOUT_STAGES.map((st) => (
                <div key={st.step} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
                  <span className="text-xs font-mono font-black text-sky-700">STAGE {st.step}</span>
                  <h3 className="text-sm font-black text-slate-900">{st.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{st.desc}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <h3 className="font-black text-slate-900 flex items-center gap-1.5">
                  <Globe2 className="w-4 h-4 text-sky-600" /> Worldwide Country-Agnostic Design
                </h3>
                <p className="text-slate-600 leading-relaxed">
                  Commission + Management Software + White-Label + Verified Subscription + Visit/Click Ads have zero single-country lock-in. Entering a new country only requires <strong>local language localization + local partner onboarding</strong>, backed by HL7 FHIR R4 &amp; WHO ATC standards.
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <h3 className="font-black text-slate-900 flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-teal-600" /> Lean Cost Structure
                </h3>
                <p className="text-slate-600 leading-relaxed">
                  Core costs are cloud hosting, domain, variable AI API usage (primary scaling cost), and lean pilot outreach—keeping fixed payroll low while deterministic-first processing minimizes LLM token burn.
                </p>
              </div>
            </div>
          </section>

          {/* Risks & Validation */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h2 className="text-lg font-black text-slate-900">Key Risks &amp; Pilot Validation Plan</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {RISKS_VALIDATION.map((rv) => (
                <div key={rv.risk} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                  <p className="text-xs font-black text-slate-900">{rv.risk}</p>
                  <p className="text-xs text-slate-600 mt-1">{rv.test}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      <Footer showFeaturedHospitals={false} />
    </div>
  );
}
