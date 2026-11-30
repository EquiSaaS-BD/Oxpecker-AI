"use client";

import { use, useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Star,
  MapPin,
  Clock,
  Building,
  GraduationCap,
  FileText,
  CalendarDays,
  ShieldCheck,
  CheckCircle2,
  Stethoscope,
  Phone,
  Share2,
  HeartPulse,
  Award,
  Sparkles,
  Activity,
  ArrowRight,
  Check,
  Languages,
  ChevronDown,
} from "lucide-react";
import { mockDoctors, type DoctorProfile } from "@/lib/mockData";
import { findDoctorBySlugOrId, getDoctorSlug } from "@/lib/doctor-slug";
import { useAuth } from "@/context/AuthContext";
import { GoogleMap } from "@/components/shared/GoogleMap";
import { toast } from "sonner";

type ProfileLang = "en" | "bn" | "hi";

const PROFILE_COPY: Record<
  ProfileLang,
  {
    back: string;
    share: string;
    copied: string;
    copiedToast: string;
    bookAppointment: string;
    verifiedReviews: string;
    experience: string;
    years: string;
    clinicalOpd: string;
    patientsServed: string;
    treatedCases: string;
    bmdcVerified: string;
    degrees: string;
    postGradRegistered: string;
    satisfaction: string;
    patientRecommended: string;
    bioHeading: string;
    bioSub: string;
    bioSyncPara: (name: string) => string;
    bioLocalizedSummary: (doc: DoctorProfile) => string;
    clinicalFocus: string;
    chambersHeading: string;
    chambersSub: string;
    chambersAvailable: (n: number) => string;
    consultationFee: string;
    directHelpline: string;
    selectedChamber: string;
    selectChamber: string;
    bookChamber: string;
    eduHeading: string;
    eduSub: string;
    verified: string;
    zeroDupGuarantee: string;
    healthIdHeading: string;
    healthIdDesc: (name: string) => string;
    exploreHealthPass: string;
    opdVisit: string;
    newOpd: string;
    followUp: string;
    labReview: string;
    free: string;
    nextSlot: string;
    slotTime: string;
    bookOpdBtn: string;
    aiConsultBtn: string;
    freeCancel: string;
    hospitalLocation: string;
    emergencyHotline: string;
    qualityGuarantee: string;
    guarantee1: string;
    guarantee2: string;
    guarantee3: string;
    availableToday: string;
  }
> = {
  en: {
    back: "Back to Directory",
    share: "Share",
    copied: "Copied",
    copiedToast: "Doctor profile link copied to clipboard!",
    bookAppointment: "Book Appointment",
    verifiedReviews: "verified patient reviews",
    experience: "Experience",
    years: "Years",
    clinicalOpd: "Clinical & OPD",
    patientsServed: "Patients Served",
    treatedCases: "Treated Cases",
    bmdcVerified: "BMDC Verified",
    degrees: "Degrees",
    postGradRegistered: "Post-Grad Registered",
    satisfaction: "Satisfaction",
    patientRecommended: "Patient Recommended",
    bioHeading: "Clinical Biography & Profile",
    bioSub: "Overview of specialist expertise, qualifications, and patient care approach",
    bioSyncPara: (name) =>
      `As an accredited specialist, ${name} provides comprehensive diagnostic evaluation, rational pharmaceutical prescription management, pre-admission workup, and outpatient follow-ups. All consultations synchronize automatically with the patient's Universal Health Pass, ensuring full emergency continuity.`,
    bioLocalizedSummary: (doc) => doc.about,
    clinicalFocus: "Clinical Focus & Treated Procedures",
    chambersHeading: "OPD Chambers & Visiting Hours",
    chambersSub: "Consultation suites and outpatient schedule",
    chambersAvailable: (n) => `${n} Chambers Available`,
    consultationFee: "Consultation Fee",
    directHelpline: "Direct Helpline",
    selectedChamber: "Selected Chamber",
    selectChamber: "Select This Chamber",
    bookChamber: "Book This Chamber",
    eduHeading: "Education & Board Qualifications",
    eduSub: "BMDC registered medical degrees and specialist diplomas",
    verified: "Verified",
    zeroDupGuarantee: "Zero Duplicate Tests Guarantee",
    healthIdHeading: "Universal Health ID & 1-Second Emergency Continuity",
    healthIdDesc: (name) =>
      `When you consult ${name}, your digital prescription, vitals, allergy profile, and lab results are automatically archived to your Oxpecker Universal Health Pass. If admission or ICU is needed, hospital wards receive your verified history instantaneously.`,
    exploreHealthPass: "Explore Universal Health Pass",
    opdVisit: "/ OPD Visit",
    newOpd: "New OPD Consultation",
    followUp: "Follow-up (within 14 days)",
    labReview: "Lab Report Review (7 days)",
    free: "FREE",
    nextSlot: "Next Available Slot",
    slotTime: "Today at 05:30 PM (Chamber Suite 201)",
    bookOpdBtn: "Book OPD Appointment",
    aiConsultBtn: "AI Clinical Consultation First",
    freeCancel: "100% Free Cancellation up to 2 hours before appointment",
    hospitalLocation: "Hospital Location",
    emergencyHotline: "Emergency Hotline",
    qualityGuarantee: "Oxpecker Medical Quality Guarantee",
    guarantee1: "BMDC License strictly verified & attested",
    guarantee2: "Auto-synced to Universal Health Pass",
    guarantee3: "No duplicate diagnostic charges",
    availableToday: "Available Today",
  },
  bn: {
    back: "ডাক্তার তালিকা",
    share: "শেয়ার",
    copied: "কপি হয়েছে",
    copiedToast: "ডাক্তারের প্রোফাইল লিংক কপি করা হয়েছে!",
    bookAppointment: "অ্যাপয়েন্টমেন্ট নিন",
    verifiedReviews: "যাচাইকৃত রোগীর রিভিউ",
    experience: "অভিজ্ঞতা",
    years: "বছর",
    clinicalOpd: "ক্লিনিক্যাল ও ওপিডি",
    patientsServed: "চিকিৎসাপ্রাপ্ত রোগী",
    treatedCases: "মোট কেস",
    bmdcVerified: "বিএমডিসি যাচাইকৃত",
    degrees: "ডিগ্রি",
    postGradRegistered: "নিবন্ধিত বিশেষজ্ঞ",
    satisfaction: "রোগীর সন্তুষ্টি",
    patientRecommended: "সুপারিশকৃত",
    bioHeading: "ক্লিনিক্যাল পরিচিতি ও প্রোফাইল",
    bioSub: "বিশেষজ্ঞের অভিজ্ঞতা, যোগ্যতা ও চিকিৎসাসেবার সংক্ষিপ্ত বিবরণ",
    bioSyncPara: (name) =>
      `নিবন্ধিত বিশেষজ্ঞ হিসেবে ${name} পূর্ণাঙ্গ রোগ নির্ণয়, যুক্তিসঙ্গত প্রেসক্রিপশন ব্যবস্থাপনা এবং নিয়মিত ফলো-আপ সেবা প্রদান করেন। প্রতিটি পরামর্শ স্বয়ংক্রিয়ভাবে রোগীর Universal Health Pass-এ সংরক্ষিত হয়, যা জরুরি মুহূর্তে দ্রুত চিকিৎসায় সহায়তা করে।`,
    bioLocalizedSummary: (doc) =>
      `${doc.name} একজন অভিজ্ঞ ${doc.title} (${doc.specialty})। তিনি ${doc.experienceYears}+ বছরের বেশি সময় ধরে ${doc.hospital}-এ আধুনিক ও প্রমাণ-ভিত্তিক চিকিৎসাসেবা প্রদান করছেন।`,
    clinicalFocus: "বিশেষ চিকিৎসা ক্ষেত্রসমূহ",
    chambersHeading: "চেম্বার ও দেখার সময়সূচি",
    chambersSub: "আউটডোর চেম্বার ও পরামর্শের সময়",
    chambersAvailable: (n) => `${n}টি চেম্বার উপলব্ধ`,
    consultationFee: "পরামর্শ ফি",
    directHelpline: "সরাসরি হেল্পলাইন",
    selectedChamber: "নির্বাচিত চেম্বার",
    selectChamber: "এই চেম্বার বেছে নিন",
    bookChamber: "এই চেম্বারে বুক করুন",
    eduHeading: "শিক্ষাগত যোগ্যতা ও ডিগ্রি",
    eduSub: "বিএমডিসি নিবন্ধিত মেডিকেল ডিগ্রি ও বিশেষজ্ঞ ডিপ্লোমা",
    verified: "যাচাইকৃত",
    zeroDupGuarantee: "অপ্রয়োজনীয় পুনরায় টেস্ট রোধ",
    healthIdHeading: "Universal Health ID ও তাৎক্ষণিক ইমার্জেন্সি রেকর্ড",
    healthIdDesc: (name) =>
      `${name}-এর কাছে চিকিৎসা নিলে আপনার ডিজিটাল প্রেসক্রিপশন, ভাইটালস, অ্যালার্জি ও ল্যাব রিপোর্ট স্বয়ংক্রিয়ভাবে আপনার Oxpecker Health Pass-এ সংরক্ষিত থাকবে। জরুরি ভর্তির সময় হাসপাতাল তাৎক্ষণিক ইতিহাস দেখতে পারবে।`,
    exploreHealthPass: "Health Pass দেখুন",
    opdVisit: "/ ওপিডি ভিজিট",
    newOpd: "নতুন রোগীর পরামর্শ ফি",
    followUp: "ফলো-আপ (১৪ দিনের মধ্যে)",
    labReview: "রিপোর্ট দেখানো (৭ দিন)",
    free: "ফ্রি",
    nextSlot: "পরবর্তী খালি স্লট",
    slotTime: "আজ বিকাল ০৫:৩০ (চেম্বার স্যুট ২০১)",
    bookOpdBtn: "ওপিডি অ্যাপয়েন্টমেন্ট বুক করুন",
    aiConsultBtn: "আগে AI প্রাথমিক পরামর্শ নিন",
    freeCancel: "অ্যাপয়েন্টমেন্টের ২ ঘণ্টা আগে পর্যন্ত ১০০% ফ্রি বাতিল সুবিধা",
    hospitalLocation: "হাসপাতালের অবস্থান",
    emergencyHotline: "জরুরি হটলাইন",
    qualityGuarantee: "Oxpecker মেডিকেল কোয়ালিটি নিশ্চয়তা",
    guarantee1: "বিএমডিসি লাইসেন্স কঠোরভাবে যাচাইকৃত",
    guarantee2: "Universal Health Pass-এ স্বয়ংক্রিয় সিঙ্ক",
    guarantee3: "কোনো অতিরিক্ত বা ডুপ্লিকেট টেস্ট খরচ নেই",
    availableToday: "আজ উপলব্ধ",
  },
  hi: {
    back: "डॉक्टर सूची",
    share: "शेयर करें",
    copied: "कॉपी हुआ",
    copiedToast: "डॉक्टर प्रोफ़ाइल लिंक कॉपी हो गया!",
    bookAppointment: "अपॉइंटमेंट बुक करें",
    verifiedReviews: "सत्यापित रोगी समीक्षाएँ",
    experience: "अनुभव",
    years: "वर्ष",
    clinicalOpd: "क्लिनिकल और ओपीडी",
    patientsServed: "उपचारित रोगी",
    treatedCases: "कुल मामले",
    bmdcVerified: "BMDC सत्यापित",
    degrees: "डिग्री",
    postGradRegistered: "पंजीकृत विशेषज्ञ",
    satisfaction: "संतुष्टि",
    patientRecommended: "रोगी अनुशंसित",
    bioHeading: "क्लिनिकल परिचय और प्रोफ़ाइल",
    bioSub: "विशेषज्ञ अनुभव, योग्यता और रोगी देखभाल दृष्टिकोण का विवरण",
    bioSyncPara: (name) =>
      `एक मान्यता प्राप्त विशेषज्ञ के रूप में, ${name} संपूर्ण निदान, सुरक्षित प्रिस्क्रिप्शन प्रबंधन और नियमित फॉलो-अप सेवाएँ प्रदान करते हैं। सभी परामर्श स्वतः रोगी के Universal Health Pass में सुरक्षित हो जाते हैं।`,
    bioLocalizedSummary: (doc) =>
      `${doc.name} एक अनुभवी ${doc.title} (${doc.specialty}) हैं, जो ${doc.experienceYears}+ वर्षों के क्लिनिकल अनुभव के साथ ${doc.hospital} में साक्ष्य-आधारित चिकित्सा सेवा प्रदान कर रहे हैं।`,
    clinicalFocus: "प्रमुख चिकित्सा क्षेत्र और प्रक्रियाएँ",
    chambersHeading: "ओपीडी चैंबर और मिलने का समय",
    chambersSub: "परामर्श कक्ष और समय-सारणी",
    chambersAvailable: (n) => `${n} चैंबर उपलब्ध`,
    consultationFee: "परामर्श शुल्क",
    directHelpline: "सीधी हेल्पलाइन",
    selectedChamber: "चयनित चैंबर",
    selectChamber: "यह चैंबर चुनें",
    bookChamber: "यह चैंबर बुक करें",
    eduHeading: "शिक्षा और मेडिकल योग्यताएँ",
    eduSub: "BMDC पंजीकृत मेडिकल डिग्री और विशेषज्ञ डिप्लोमा",
    verified: "सत्यापित",
    zeroDupGuarantee: "अनावश्यक दोबारा जांच से बचाव",
    healthIdHeading: "Universal Health ID और त्वरित आपातकालीन रिकॉर्ड",
    healthIdDesc: (name) =>
      `${name} से परामर्श लेने पर आपका डिजिटल प्रिस्क्रिप्शन, एलर्जी और लैब रिपोर्ट स्वतः आपके Oxpecker Health Pass में जुड़ जाते हैं, जिससे आपातकाल में अस्पताल तुरंत इतिहास देख सकता है।`,
    exploreHealthPass: "Health Pass देखें",
    opdVisit: "/ ओपीडी विज़िट",
    newOpd: "नया ओपीडी परामर्श",
    followUp: "फॉलो-अप (14 दिनों के भीतर)",
    labReview: "लैब रिपोर्ट समीक्षा (7 दिन)",
    free: "निःशुल्क",
    nextSlot: "अगला उपलब्ध स्लॉट",
    slotTime: "आज शाम 05:30 बजे (चैंबर सूट 201)",
    bookOpdBtn: "ओपीडी अपॉइंटमेंट बुक करें",
    aiConsultBtn: "पहले AI क्लिनिकल सलाह लें",
    freeCancel: "अपॉइंटमेंट से 2 घंटे पहले तक 100% निःशुल्क रद्दीकरण",
    hospitalLocation: "अस्पताल का स्थान",
    emergencyHotline: "आपातकालीन हेल्पलाइन",
    qualityGuarantee: "Oxpecker मेडिकल गुणवत्ता आश्वासन",
    guarantee1: "BMDC लाइसेंस पूर्णतः सत्यापित",
    guarantee2: "Universal Health Pass में स्वतः सिंक",
    guarantee3: "कोई अतिरिक्त या दोहरा जांच शुल्क नहीं",
    availableToday: "आज उपलब्ध",
  },
};

export default function DoctorProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const resolvedParams = use(params);
  const { user } = useAuth();
  const isGuest = !user;

  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [isLoading] = useState(false);
  const [doctorNotFound, setDoctorNotFound] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [selectedChamberIndex, setSelectedChamberIndex] = useState(0);
  const [lang, setLang] = useState<ProfileLang>("en");
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);
  const t = PROFILE_COPY[lang];

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const rawId = resolvedParams.id;
    const doc = findDoctorBySlugOrId(mockDoctors, rawId);

    // SAFETY: never substitute another doctor's profile for an unknown ID.
    if (doc) {
      setDoctor(doc);
      const canonicalSlug = getDoctorSlug(doc);
      if (rawId !== canonicalSlug && typeof window !== "undefined") {
        window.history.replaceState(null, "", `/doctors/${canonicalSlug}`);
      }
    } else {
      setDoctorNotFound(true);
    }
  }, [resolvedParams.id]);

  const handleBookingClick = () => {
    if (isGuest) {
      router.push("/login");
    } else if (doctor) {
      router.push(`/doctors/${getDoctorSlug(doctor)}/book`);
    }
  };

  const handleShare = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success(t.copiedToast);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (doctorNotFound) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4 bg-white rounded-3xl border border-slate-100 shadow-sm p-10 max-w-md text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center">
            <Stethoscope size={28} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Doctor Not Found</h2>
            <p className="text-sm text-slate-500 mt-1">
              The doctor profile you requested could not be found.
            </p>
            <p className="text-[13px] text-slate-400 mt-1">অনুগ্রহ করে ডাক্তারের তালিকা থেকে আবার নির্বাচন করুন।</p>
          </div>
          <button
            onClick={() => router.push("/doctors")}
            className="mt-2 px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold rounded-xl transition-colors"
          >
            Browse Doctors
          </button>
        </div>
      </div>
    );
  }

  if (isLoading || !doctor) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center animate-pulse">
            <Stethoscope size={28} />
          </div>
          <p className="text-sm font-bold text-slate-500">Loading Doctor Profile...</p>
        </div>
      </div>
    );
  }

  const initials = doctor.name
    .replace(/Prof\.|Dr\.|Professor/gi, "")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("") || "DR";

  return (
    <div
      lang={lang}
      className={`min-h-screen bg-slate-50/70 pb-24 text-slate-900 ${lang === "bn" ? "font-hind" : "font-sans"}`}
    >
      {/* Top Glass Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200/80 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push("/doctors")}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft size={16} />
              <span>{t.back}</span>
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400 font-medium">
              <span>/</span>
              <span className="text-slate-600 truncate max-w-[200px]">{doctor.name}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Minimalist Language Popup Selector (Default: EN | বাংলা | हिन्दी) */}
            <div className="relative" ref={langMenuRef}>
              <button
                type="button"
                onClick={() => setLangMenuOpen((prev) => !prev)}
                aria-expanded={langMenuOpen}
                aria-haspopup="listbox"
                className="h-9 px-3 rounded-[10px] border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Languages size={14} className="text-slate-500 shrink-0" />
                <span>{lang === "en" ? "English" : lang === "bn" ? "বাংলা" : "हिन्दी"}</span>
                <ChevronDown size={13} className={`text-slate-400 transition-transform ${langMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {langMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Select profile language"
                  className="absolute right-0 mt-1.5 w-44 rounded-[10px] bg-white border border-slate-200 shadow-lg py-1.5 z-50"
                >
                  {(
                    [
                      { code: "en", label: "English", sub: "Default" },
                      { code: "bn", label: "বাংলা", sub: "Bengali" },
                      { code: "hi", label: "हिन्दी", sub: "Hindi" },
                    ] as const
                  ).map((item) => {
                    const active = lang === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setLang(item.code);
                          setLangMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                          active ? "bg-slate-100 text-slate-900 font-semibold" : "text-slate-600 hover:bg-slate-50"
                        } ${item.code === "bn" ? "font-hind" : ""}`}
                      >
                        <span className="flex flex-col">
                          <span>{item.label}</span>
                          <span className="text-[10px] text-slate-400 font-normal">{item.sub}</span>
                        </span>
                        {active && <Check size={14} className="text-sky-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={handleShare}
              className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copied ? <Check size={14} className="text-emerald-600" /> : <Share2 size={14} />}
              <span className="hidden sm:inline">{copied ? t.copied : t.share}</span>
            </button>

            <button
              onClick={handleBookingClick}
              className="h-9 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer"
            >
              <CalendarDays size={15} />
              <span className="hidden sm:inline">{t.bookAppointment}</span>
              <span className="bg-sky-500/80 px-2 py-0.5 rounded-lg text-[11px] font-bold text-white">
                ৳ {doctor.fee.toLocaleString()}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Doctor Profile Banner Card */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8">
        <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-8 shadow-xs">
          <div className="flex flex-col md:flex-row items-center md:items-start gap-6 sm:gap-8">
            
            {/* Flat Minimalist Doctor Avatar (No 3D shadow) */}
            <div className="relative shrink-0">
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center relative">
                {!imageError && doctor.image ? (
                  <Image
                    src={doctor.image}
                    alt={doctor.name}
                    fill
                    sizes="128px"
                    className="object-cover"
                    onError={() => setImageError(true)}
                  />
                ) : (
                  <span className="font-bold text-slate-700 text-2xl tracking-wider">{initials}</span>
                )}
              </div>
              <div className="absolute bottom-1 right-1 bg-white rounded-full p-0.5 border border-slate-200">
                <CheckCircle2 size={20} className="text-emerald-600 fill-emerald-50" />
              </div>
            </div>

            {/* Header Details */}
            <div className="flex-1 text-center md:text-left">
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-2.5">
                <span className="px-3 py-1 rounded-[10px] bg-slate-100 text-slate-700 text-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Stethoscope size={13} className="text-sky-600" />
                  {doctor.specialty}
                </span>
                <span className="px-3 py-1 rounded-[10px] bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 font-mono">
                  <ShieldCheck size={13} className="text-emerald-600" />
                  {doctor.bmdc_reg}
                </span>
                <span className="px-3 py-1 rounded-[10px] bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80" />
                  {lang === "en" ? doctor.availability : t.availableToday}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-900 tracking-tight">
                {doctor.name}
              </h1>

              <p className="text-sm sm:text-base font-bold text-sky-700 mt-1">
                {doctor.title}
              </p>
              <p className="text-xs sm:text-sm text-slate-500 font-medium mt-0.5">
                {doctor.department}
              </p>

              <div className="flex flex-wrap items-center justify-center md:justify-start gap-4 mt-3 text-xs sm:text-sm text-slate-600">
                <div className="flex items-center gap-1.5">
                  <Building size={15} className="text-slate-400 shrink-0" />
                  <span className="font-semibold text-slate-800">{doctor.hospital}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 text-slate-800 font-semibold">
                  <Star size={14} className="fill-amber-400 text-amber-400 shrink-0" />
                  <span className="tabular-nums">{doctor.rating.toFixed(1)}</span>
                  <span className="text-slate-400 font-normal">({doctor.reviews} {t.verifiedReviews})</span>
                </div>
              </div>
            </div>
          </div>

          {/* Clinical Performance Metric Badges Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mt-6 pt-6 border-t border-slate-100">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">{t.experience}</span>
              <strong className="text-lg sm:text-xl font-black text-slate-900">{doctor.experienceYears}+ {t.years}</strong>
              <span className="text-[10px] text-slate-500 block">{t.clinicalOpd}</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">{t.patientsServed}</span>
              <strong className="text-lg sm:text-xl font-black text-sky-700">12,000+</strong>
              <span className="text-[10px] text-slate-500 block">{t.treatedCases}</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">{t.bmdcVerified}</span>
              <strong className="text-lg sm:text-xl font-black text-emerald-700">{doctor.qualifications.length} {t.degrees}</strong>
              <span className="text-[10px] text-slate-500 block">{t.postGradRegistered}</span>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">{t.satisfaction}</span>
              <strong className="text-lg sm:text-xl font-black text-amber-600">99.4%</strong>
              <span className="text-[10px] text-slate-500 block">{t.patientRecommended}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Two-Column Content Layout */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Column (8 cols): Bio, Chambers, Qualifications, Procedures */}
        <div className="lg:col-span-8 space-y-6">

          {/* Section 1: About Doctor */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-7 shadow-xs">
            <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                <FileText size={18} />
              </div>
              <div>
                <h2 className="text-lg font-black text-slate-900 tracking-tight">{t.bioHeading}</h2>
                <p className="text-xs text-slate-500">{t.bioSub}</p>
              </div>
            </div>

            <div className="mt-4 text-sm leading-relaxed text-slate-700 space-y-3 font-normal">
              <p>{t.bioLocalizedSummary(doctor)}</p>
              <p>{t.bioSyncPara(doctor.name)}</p>
            </div>

            {/* Special Clinical Interests */}
            <div className="mt-5 pt-4 border-t border-slate-100">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-2.5">
                {t.clinicalFocus}:
              </span>
              <div className="flex flex-wrap gap-2">
                {doctor.specialtiesList.map((proc, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1 rounded-xl bg-slate-100 hover:bg-sky-50 text-slate-800 hover:text-sky-800 border border-slate-200/80 text-xs font-semibold transition-colors"
                  >
                    {proc}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Section 2: OPD Chambers & Visiting Schedule */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 sm:p-7 shadow-xs">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CalendarDays size={18} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 tracking-tight">{t.chambersHeading}</h2>
                  <p className="text-xs text-slate-500">{t.chambersSub}</p>
                </div>
              </div>
              <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-3 py-1 rounded-xl">
                {t.chambersAvailable(doctor.chambers.length)}
              </span>
            </div>

            <div className="mt-5 space-y-4">
              {doctor.chambers.map((chamber, idx) => {
                const isSelected = selectedChamberIndex === idx;
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-5 transition-all ${
                      isSelected
                        ? "border-sky-500 bg-sky-50/30 ring-1 ring-sky-500/20"
                        : "border-slate-200/90 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-base text-slate-900">{chamber.name}</h3>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                            {chamber.room || "Room 201"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-1">
                          <MapPin size={13} className="text-rose-500 shrink-0" />
                          <span>{chamber.address}</span>
                        </p>
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{t.consultationFee}</span>
                        <strong className="text-base font-black text-slate-900">৳ {doctor.fee.toLocaleString()}</strong>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-3.5 border-t border-slate-100 text-xs">
                      <div className="flex items-center gap-2 text-slate-700">
                        <Clock size={14} className="text-sky-600 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-900">{chamber.days}</span>
                          <span className="block text-slate-500">{chamber.time}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-slate-700">
                        <Phone size={14} className="text-emerald-600 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-900">{t.directHelpline}:</span>
                          <span className="block text-slate-500">{chamber.phone || "+880 1711-000000"}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setSelectedChamberIndex(idx)}
                        className={`text-xs font-bold cursor-pointer transition-colors ${
                          isSelected ? "text-sky-700 underline" : "text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        {isSelected ? `✓ ${t.selectedChamber}` : t.selectChamber}
                      </button>

                      <Link
                        href={`/doctors/${getDoctorSlug(doctor)}/book?chamber=${encodeURIComponent(chamber.name)}`}
                        className="h-8 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5 transition-colors"
                      >
                        <span>{t.bookChamber}</span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Verified Medical Education & Degrees */}
          <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-[8px] bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <GraduationCap size={17} />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900 tracking-tight">{t.eduHeading}</h2>
                  <p className="text-xs text-slate-500">{t.eduSub}</p>
                </div>
              </div>
              <span className="hidden sm:inline-block font-mono text-[11px] text-slate-400">
                {doctor.bmdc_reg}
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {doctor.qualifications.map((qual, idx) => (
                <div
                  key={idx}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FAFAFA] transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-4">
                    <span className="w-12 shrink-0 text-xs font-mono font-semibold text-slate-500 tabular-nums pt-0.5 sm:pt-0">
                      {qual.year}
                    </span>
                    <div className="hidden sm:block w-px h-7 bg-slate-200/80 shrink-0" />
                    <div>
                      <h4 className="font-semibold text-sm text-slate-900">{qual.degree}</h4>
                      <p className="text-xs text-slate-500 mt-0.5">{qual.institute}</p>
                    </div>
                  </div>

                  {qual.verified && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 pl-16 sm:pl-0 shrink-0">
                      <CheckCircle2 size={13} className="text-emerald-600" />
                      {t.verified}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section 4: Universal Health ID & Admission Continuity */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                <Activity size={14} className="text-slate-500" />
                <span>{t.zeroDupGuarantee}</span>
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
                {t.healthIdHeading}
              </h3>
              <p className="text-xs sm:text-[13.5px] text-slate-600 mt-1.5 max-w-xl leading-relaxed">
                {t.healthIdDesc(doctor.name)}
              </p>
            </div>
            <Link
              href={
                user?.role === "hospital"
                  ? "/hospital/dashboard/health-pass"
                  : user?.role === "doctor"
                    ? "/doctor/dashboard/health-pass"
                    : "/health-card"
              }
              className="h-9 px-4 rounded-[10px] bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              <span>{t.exploreHealthPass}</span>
              <ArrowRight size={13} />
            </Link>
          </div>

        </div>

        {/* Right Column (4 cols): Sticky Sidebar (Booking Card, Map & Hospital Info) */}
        <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-20">

          {/* Card 1: Fast Appointment Booking */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                  {t.consultationFee}
                </span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-2xl font-black text-slate-900">৳ {doctor.fee.toLocaleString()}</span>
                  <span className="text-xs text-slate-400 font-medium">{t.opdVisit}</span>
                </div>
              </div>
              <span className="text-xs font-medium text-slate-700 bg-slate-100 px-3 py-1 rounded-[10px] inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80" />
                {lang === "en" ? doctor.availability : t.availableToday}
              </span>
            </div>

            {/* Fee Policy Details */}
            <div className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-slate-50 text-slate-600">
                <span>{t.newOpd}:</span>
                <strong className="text-slate-900 font-bold">৳ {doctor.fee.toLocaleString()}</strong>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-50 text-slate-600">
                <span>{t.followUp}:</span>
                <strong className="text-slate-900 font-bold">৳ {doctor.followUpFee.toLocaleString()}</strong>
              </div>
              <div className="flex justify-between items-center py-1 text-slate-600">
                <span>{t.labReview}:</span>
                <strong className="text-emerald-600 font-bold">{t.free}</strong>
              </div>
            </div>

            {/* Next Available Slot */}
            <div className="mt-5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs">
              <div className="flex items-center gap-2 text-slate-800 font-semibold mb-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>{t.nextSlot}:</span>
              </div>
              <p className="text-slate-600 font-medium pl-3.5">
                {t.slotTime}
              </p>
            </div>

            {/* CTA Buttons */}
            <div className="mt-5 space-y-2.5">
              <button
                onClick={handleBookingClick}
                className="w-full h-12 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-2xl transition-colors flex items-center justify-center gap-2 text-sm cursor-pointer"
              >
                <CalendarDays size={18} />
                <span>{t.bookOpdBtn}</span>
              </button>

              <button
                onClick={() => router.push("/chat")}
                className="w-full h-10 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 text-xs cursor-pointer"
              >
                <Stethoscope size={15} className="text-sky-600" />
                <span>{t.aiConsultBtn}</span>
              </button>
            </div>

            <p className="text-[11px] text-slate-400 text-center mt-3">
              {t.freeCancel}
            </p>
          </div>

          {/* Card 2: Hospital Location & Interactive Map */}
          <div className="bg-white rounded-3xl border border-slate-200/90 p-6 shadow-xs">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <MapPin size={18} className="text-rose-500" />
              <div>
                <h3 className="font-bold text-sm text-slate-900">{t.hospitalLocation}</h3>
                <p className="text-[11px] text-slate-500">{doctor.hospital}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 mt-3 font-medium">
              {doctor.chambers[0]?.address || doctor.location}
            </p>

            <div className="mt-3.5 h-[220px] w-full rounded-2xl overflow-hidden border border-slate-200 shadow-inner relative z-0 isolate">
              <GoogleMap
                lat={doctor.mapLocation.lat}
                lng={doctor.mapLocation.lng}
                title={`${doctor.name} - ${doctor.hospital}`}
                className="h-full w-full"
              />
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">{t.emergencyHotline}:</span>
              <strong className="text-slate-900 font-bold">+880 1711-098765</strong>
            </div>
          </div>

          {/* Card 3: Oxpecker Safety & Quality Guarantee */}
          <div className="bg-slate-50 rounded-3xl border border-slate-200/90 p-5 space-y-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-2 text-slate-900 font-bold">
              <ShieldCheck size={16} className="text-emerald-600" />
              <span>{t.qualityGuarantee}</span>
            </div>
            <ul className="space-y-1.5 pl-6 list-disc text-slate-500 text-[11px]">
              <li>{t.guarantee1}</li>
              <li>{t.guarantee2}</li>
              <li>{t.guarantee3}</li>
            </ul>
          </div>

        </div>
      </div>
    </div>
  );
}
