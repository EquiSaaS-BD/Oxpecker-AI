import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Building2,
  Check,
  Globe2,
  Megaphone,
  Percent,
  ShieldAlert,
  Stethoscope,
} from "lucide-react";

const PAGE_URL = "https://oxpecker.equisaas-bd.com/business-model";

export const metadata: Metadata = {
  title: "Business Model & Pricing | Oxpecker AI",
  description:
    "100% free for patients forever (BDT 0). Partner-funded healthcare ecosystem powered by 10% referral commission, BMDC-verified Blue Badge subscriptions, and visit/click-based ads.",
  keywords: [
    "Oxpecker AI business model",
    "healthcare SaaS pricing Bangladesh",
    "hospital management software pricing",
    "BMDC verified doctor subscription",
    "digital health ecosystem business model",
    "patient free healthcare platform",
  ],
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: "Business Model & Worldwide Readiness | Oxpecker AI",
    description:
      "Patients pay BDT 0 forever. Verified hospitals, diagnostic labs, and doctors fund the platform through 10% referral commission, Blue Badge subscriptions, and CPC/CPV ads.",
    url: PAGE_URL,
    siteName: "Oxpecker AI",
    type: "article",
  },
  twitter: {
    card: "summary_large_image",
    title: "Business Model & Pricing | Oxpecker AI",
    description:
      "Partner-funded digital health infrastructure: 100% free for patients, built for Bangladesh and worldwide scalability.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

const STAKEHOLDERS = [
  {
    party: "Patients (রোগী)",
    role: "Digital Health ID, Bengali AI Assistant, Prescription Scanner, Doctor Directory",
    pays: "No, Always ৳0 Free",
    isFree: true,
  },
  {
    party: "Doctors (ডাক্তার)",
    role: "Consultations, verified directory listing, assistive AI Report Analyzer",
    pays: "Commission / Blue Badge / Ads",
    isFree: false,
  },
  {
    party: "Hospitals (হাসপাতাল)",
    role: "Patient admissions, live bed/ICU & clinical care + management software",
    pays: "Commission / Subscription / Ads",
    isFree: false,
  },
  {
    party: "Diagnostic Centers (ল্যাব)",
    role: "Diagnostic test execution, structured report delivery & lab workflow",
    pays: "Commission / Subscription / Ads",
    isFree: false,
  },
  {
    party: "Roadmap: Pharmacies, NRB & NGOs",
    role: "Prescription-to-order fulfillment, remote NRB family care, public health programs",
    pays: "Dedicated expansion models",
    isFree: false,
  },
];

const PRICING_SUMMARY = [
  {
    item: "All Patient Services (রোগীর সব সেবা)",
    value: "৳0 Forever",
    note: "Zero surcharge added to patient bills",
  },
  {
    item: "New Partner Free Pilot (৯০-দিনের পাইলট)",
    value: "First 90 Days ৳0",
    note: "Rollout plan targeting 20 clinics and 100 professionals (plan, not traction)",
  },
  {
    item: "Primary Partner Commission",
    value: "10% per payment",
    note: "Includes patient flow, HMS software, AI tools, and white-label license",
  },
  {
    item: "Verified Blue Badge Subscription (Optional)",
    value: "৳499-999 / mo*",
    note: "Requires subscription + BMDC verification; custom tier for clinics & hospitals",
  },
  {
    item: "Visit & Click Ads System (Optional)",
    value: "৳500-1,000 / wk*",
    note: "CPC/CPV boost with District/Upazila + specialty targeting; mandatory Sponsored label",
  },
];

const ROLLOUT_STAGES = [
  {
    step: "01",
    title: "Free Listing & Trust First",
    desc: "Onboard doctors, clinics, and diagnostic labs via zero-cost verified listings to build directory trust.",
  },
  {
    step: "02",
    title: "90-Day Free Pilot",
    desc: "Target 20 clinics & 100 professionals for 90 days at ৳0 to measure patient flow and clinician time saved.",
  },
  {
    step: "03",
    title: "10% Commission + Blue Badge",
    desc: "Activate 10% partner commission and BMDC-verified Blue Badge subscriptions with value-proven partners.",
  },
  {
    step: "04",
    title: "Visit & Click Ads System",
    desc: "Launch geo- and specialty-targeted CPC/CPV ads once organic patient search traffic matures.",
  },
  {
    step: "05",
    title: "Worldwide Expansion",
    desc: "Replicate the country-agnostic core into new countries via language localization & local partner onboarding.",
  },
];

const RISKS_VALIDATION = [
  {
    risk: "Partner willingness to pay 10% commission",
    test: "Measure pilot conversion by proving combined value of patient flow, HMS software, AI tools, and white-label licensing.",
  },
  {
    risk: "Patient repeat retention",
    test: "Track Digital Health ID reuse rate across follow-up visits, scanned prescriptions, and lab reports.",
  },
  {
    risk: "Variable AI API cost at scale",
    test: "Monitor per-user/per-partner AI inference cost using deterministic-first processing and 6-tier model routing.",
  },
  {
    risk: "Clinical & marketplace trust",
    test: "Zero badges without BMDC verification, mandatory Sponsored ad labels, and explicit patient consent for all health data.",
  },
];

const FAQS = [
  {
    question: "Do patients pay anything to use Oxpecker AI?",
    answer:
      "No. All patient services including Digital Health ID, AI symptom triage, prescription scanner, medicine lookup, and doctor booking are permanently free (BDT 0) with zero surcharge on bills.",
  },
  {
    question: "How does the 10% partner commission work?",
    answer:
      "Verified hospitals, diagnostic centers, and doctors pay a 10% commission on payments from Oxpecker-referred patients. Partners receive patient discovery flow, HMS management software, assistive AI tools, and white-label portal access.",
  },
  {
    question: "Can a doctor or hospital buy the Blue Badge without verification?",
    answer:
      "No. Earning the Verified Blue Badge strictly requires both an active paid subscription and verified BMDC registration or facility licensing. Badges are never sold without credential verification.",
  },
  {
    question: "Is Oxpecker AI built only for Bangladesh?",
    answer:
      "Initial operations launch in Bangladesh, while the underlying architecture (HL7 FHIR R4, WHO ATC, HMS SaaS, and partner billing) is country-agnostic and designed to scale worldwide through language localization and local partner onboarding.",
  },
  {
    question: "What is the current revenue and pilot stage?",
    answer:
      "All listed subscription and ad figures are proposed prices subject to validation. Current realized revenue is BDT 0, and the 90-day pilot (20 clinics, 100 professionals) is an execution plan rather than claimed traction.",
  },
];

const BUSINESS_MODEL_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      "@id": PAGE_URL,
      url: PAGE_URL,
      name: "Business Model & Pricing | Oxpecker AI",
      description:
        "Partner-funded healthcare ecosystem: 100% free for patients, 10% partner referral commission, BMDC-verified Blue Badge subscriptions, and targeted CPC/CPV ads.",
      isPartOf: {
        "@type": "WebSite",
        name: "Oxpecker AI",
        url: "https://oxpecker.equisaas-bd.com",
      },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: "https://oxpecker.equisaas-bd.com/",
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Business Model",
          item: PAGE_URL,
        },
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQS.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    },
  ],
};

export default function BusinessModelPage() {
  return (
    <div className="min-h-screen bg-[#FAFAFA] flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(BUSINESS_MODEL_JSON_LD) }}
      />
      <Navbar />

      <main className="flex-1 pt-24 sm:pt-28 pb-20 px-4 sm:px-6 lg:px-8">
        <article className="max-w-5xl mx-auto space-y-10">
          {/* Header Section */}
          <header className="bg-white rounded-xl border border-slate-200/80 p-6 sm:p-9 space-y-6">
            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500">
              <Link href="/" className="hover:text-slate-900 transition-colors">
                Home
              </Link>
              <span>/</span>
              <Link href="/docs/1-getting-started/2-business-model" className="hover:text-slate-900 transition-colors">
                Docs
              </Link>
              <span>/</span>
              <span className="text-slate-900 font-medium">Business Model</span>
            </nav>

            <div className="space-y-3 max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Revenue Architecture &amp; Global Readiness
              </p>
              <h1 className="text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight">
                Free Healthcare Access for Patients. Complete Operating System for Partners.
              </h1>
              <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
                Oxpecker AI never charges patients. Revenue comes strictly from verified healthcare partners through{" "}
                <strong className="font-semibold text-slate-900">10% referral commission</strong>, optional{" "}
                <strong className="font-semibold text-slate-900">BMDC-verified Blue Badge subscriptions</strong>, and optional{" "}
                <strong className="font-semibold text-slate-900">visit and click-based ads</strong>. In return, partners receive qualified patient flow, management software, clinical AI, and white-label licensing.
              </p>
            </div>

            <div className="rounded-[10px] bg-slate-50 border border-slate-200/80 px-4 py-3.5 flex items-start gap-3 text-xs sm:text-[13px] text-slate-700">
              <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900">Transparency &amp; Current Stage (সততা ও বর্তমান অবস্থা)</p>
                <p className="text-slate-600 mt-0.5 leading-relaxed">
                  All listed prices marked with * are <strong className="font-semibold text-slate-800">proposed</strong> and subject to market validation.{" "}
                  <strong className="font-semibold text-slate-800">Current revenue is ৳0</strong>; the 90-day pilot (20 clinics, 100 professionals) is an execution plan, not claimed traction.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/docs/1-getting-started/2-business-model"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium transition-colors"
              >
                <BookOpen className="w-4 h-4" /> Read Canonical Docs
              </Link>
              <Link
                href="/demo"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs sm:text-sm font-medium transition-colors"
              >
                Live Judge Demo <ArrowRight className="w-4 h-4 text-slate-400" />
              </Link>
              <Link
                href="/hospital/dashboard/integrations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs sm:text-sm font-medium transition-colors"
              >
                <Building2 className="w-4 h-4 text-slate-500" /> Partner Workspace
              </Link>
            </div>
          </header>

          {/* 3 Primary Revenue Streams + Future Roadmap */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                Partner Revenue Streams &amp; Value Exchange
              </h2>
              <span className="text-xs font-medium text-slate-500">৳0 cost to patients</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Stream 1 */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-[8px] bg-slate-100 text-slate-800 flex items-center justify-center">
                      <Percent className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-[6px] bg-slate-900 text-white">
                      Primary Stream
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900">1. 10% Partner Commission</h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                    Hospitals, diagnostic centers, and doctors pay <strong className="font-semibold text-slate-900">10% per payment</strong> from Oxpecker-referred patients. Zero surcharge is added to the patient&apos;s bill.
                  </p>
                </div>
                <ul className="space-y-2 text-xs text-slate-700 pt-3 border-t border-slate-100">
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Qualified patient flow from directory &amp; AI triage</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Full HMS &amp; chamber management software</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Platform AI + assistive Report Analyzer</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> White-label portal under partner&apos;s own brand</li>
                </ul>
              </div>

              {/* Stream 2 */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-[8px] bg-slate-100 text-slate-800 flex items-center justify-center">
                      <BadgeCheck className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-[6px] bg-slate-100 text-slate-700">
                      Optional · ৳499-999/mo*
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900">2. Subscription + Blue Badge</h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                    Basic listing is free. Paid subscribers unlock verified credentials, rich profiles, and analytics. Custom tier for clinics &amp; hospitals.
                  </p>
                </div>
                <ul className="space-y-2 text-xs text-slate-700 pt-3 border-t border-slate-100">
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Strict rule: Subscription + BMDC check = Blue Badge</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Never sold without credential verification</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Full profile (schedule, fees) + call analytics</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Eligibility to run targeted platform ads</li>
                </ul>
              </div>

              {/* Stream 3 */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-[8px] bg-slate-100 text-slate-800 flex items-center justify-center">
                      <Megaphone className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-[6px] bg-slate-100 text-slate-700">
                      Optional · CPC / CPV
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900">3. Visit &amp; Click Ads System</h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                    Search placement charged on <strong className="font-semibold text-slate-900">visits and clicks (CPC/CPV)</strong> with optional starter Boost budgets (proposed ৳500-1,000/wk*).
                  </p>
                </div>
                <ul className="space-y-2 text-xs text-slate-700 pt-3 border-t border-slate-100">
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Geo targeting (District / Upazila) + Specialty</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Mandatory Sponsored / বিজ্ঞাপন transparency label</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Restricted to BMDC/facility-verified partners</li>
                  <li className="flex items-start gap-2"><Check className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" /> Activated after organic traffic matures in Stage 4</li>
                </ul>
              </div>
            </div>

            {/* Stream 4 Strip */}
            <div className="bg-white rounded-xl border border-slate-200/80 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Stream 4: Future Expansion Roadmap
                </h3>
                <p className="text-xs sm:text-[13px] text-slate-700">
                  <strong className="font-semibold text-slate-900">Pharmacy Order Commission</strong> (prescription scan to order) ·{" "}
                  <strong className="font-semibold text-slate-900">NRB Family Care Package</strong> (overseas children managing parents&apos; care) ·{" "}
                  <strong className="font-semibold text-slate-900">Diagnostic Lab Report Revenue Share</strong>.
                </p>
              </div>
            </div>
          </section>

          {/* Stakeholders & Pricing Summary Tables */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900">Who Participates &amp; Who Pays</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-5">Stakeholder</th>
                      <th className="py-2.5 px-5 text-right">Pays</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {STAKEHOLDERS.map((s) => (
                      <tr key={s.party}>
                        <td className="py-3 px-5">
                          <p className="font-semibold text-slate-900">{s.party}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{s.role}</p>
                        </td>
                        <td className="py-3 px-5 text-right align-top">
                          <span
                            className={`inline-block text-[11px] font-medium px-2.5 py-1 rounded-[6px] whitespace-nowrap ${
                              s.isFree ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {s.pays}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900">Proposed Pricing Summary</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-5">Plan / Item</th>
                      <th className="py-2.5 px-5 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {PRICING_SUMMARY.map((row) => (
                      <tr key={row.item}>
                        <td className="py-3 px-5">
                          <p className="font-semibold text-slate-900">{row.item}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{row.note}</p>
                        </td>
                        <td className="py-3 px-5 text-right align-top">
                          <span className="inline-block font-mono text-[11px] font-semibold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-[6px] whitespace-nowrap tabular-nums">
                            {row.value}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* 5-Stage Rollout & Worldwide Design */}
          <section className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-7 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                5-Stage Rollout Sequence &amp; Worldwide Architecture
              </h2>
              <span className="text-xs font-medium text-slate-500">
                Launch focus: Bangladesh · Architecture: Worldwide-ready
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {ROLLOUT_STAGES.map((st) => (
                <div key={st.step} className="rounded-[10px] border border-slate-200/80 bg-slate-50/60 p-4 space-y-1.5">
                  <span className="text-[11px] font-mono font-semibold text-slate-500">STAGE {st.step}</span>
                  <h3 className="text-[13px] font-bold text-slate-900">{st.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{st.desc}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
              <div className="p-4 rounded-[10px] bg-slate-50/60 border border-slate-200/80 space-y-1.5">
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Globe2 className="w-4 h-4 text-slate-600" /> Worldwide Country-Agnostic Design
                </h3>
                <p className="text-slate-600 leading-relaxed">
                  Commission, HMS software, white-label licensing, verified subscriptions, and CPC/CPV ads have zero single-country lock-in. Entering a new country only requires local language localization and local partner onboarding, backed by HL7 FHIR R4 and WHO ATC standards.
                </p>
              </div>
              <div className="p-4 rounded-[10px] bg-slate-50/60 border border-slate-200/80 space-y-1.5">
                <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-slate-600" /> Lean Cost Structure
                </h3>
                <p className="text-slate-600 leading-relaxed">
                  Core costs are cloud hosting, domain infrastructure, variable AI API inference (primary scaling cost), and lean pilot outreach. Deterministic-first parsing keeps LLM token spend predictable as partner volume grows.
                </p>
              </div>
            </div>
          </section>

          {/* Key Risks & Validation */}
          <section className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Key Risks &amp; Pilot Validation Plan</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {RISKS_VALIDATION.map((rv) => (
                <div key={rv.risk} className="p-4 rounded-[10px] border border-slate-200/80 bg-slate-50/50">
                  <p className="text-xs font-bold text-slate-900">{rv.risk}</p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{rv.test}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Frequently Asked Questions (AEO / GEO Structured Section) */}
          <section className="bg-white rounded-xl border border-slate-200/80 p-5 sm:p-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Frequently Asked Questions</h2>
            <div className="divide-y divide-slate-100">
              {FAQS.map((faq) => (
                <div key={faq.question} className="py-3.5 first:pt-0 last:pb-0">
                  <h3 className="text-sm font-semibold text-slate-900">{faq.question}</h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 mt-1 leading-relaxed">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        </article>
      </main>

      <Footer showFeaturedHospitals={false} />
    </div>
  );
}
