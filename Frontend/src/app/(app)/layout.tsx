"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "@/components/chat/Sidebar";
import { ContextPanel } from "@/components/chat/ContextPanel";
import { Menu } from "lucide-react";
import { FaPhoneIcon } from "@/components/icons/FaPhoneIcon";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import Image from "next/image";
import Link from "next/link";
import { MobileBottomNav } from "@/components/shared/MobileBottomNav";
import { PatientMegaMenuNavbar } from "@/components/layout/PatientMegaMenuNavbar";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { ChatHistoryProvider } from "@/context/ChatHistoryContext";

import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { HealthPassActivationBanner } from "@/components/health-card/HealthPassActivationBanner";
import dynamic from "next/dynamic";
import { OPEN_VOICE_CALL_EVENT } from "@/lib/voice/call-events";
import type { VoiceSlipData } from "@/components/chat/voice/VoiceCallScreen";

const LazyVoiceCallScreen = dynamic(
  () => import("@/components/chat/voice/VoiceCallScreen").then((module) => module.VoiceCallScreen),
  { ssr: false }
);

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [contextPanelOpen, setContextPanelOpen] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [voiceSlip, setVoiceSlip] = useState<VoiceSlipData | null>(null);
  const pathname = usePathname();
  const { user } = useAuth();
  // Voice call entry point: chat page only, behind the feature flag (flag OFF = header unchanged).
  const showVoiceCall = pathname === "/chat" && isVoiceAssistantEnabled();

  useEffect(() => {
    const openVoiceCall = () => {
      setVoiceSlip(null);
      setVoiceCallOpen(true);
    };
    window.addEventListener(OPEN_VOICE_CALL_EVENT, openVoiceCall);
    return () => window.removeEventListener(OPEN_VOICE_CALL_EVENT, openVoiceCall);
  }, []);

  const onAppClickCapture = (event: React.MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>('a[href="/voice-call"]');
    if (!link || !showVoiceCall) return;
    event.preventDefault();
    setVoiceSlip(null);
    setVoiceCallOpen(true);
  };

  const isPublicDiscoveryRoute = 
    pathname === "/doctors" || pathname.startsWith("/doctors/") || 
    pathname === "/medicines" || pathname.startsWith("/medicines/") || 
    pathname === "/hospitals" || pathname.startsWith("/hospitals/") ||
    pathname === "/nutrition" || pathname.startsWith("/nutrition/");

  if (isPublicDiscoveryRoute) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col selection:bg-slate-200 selection:text-slate-900">
        <Navbar />
        <main className="flex-1 pt-[72px] pb-16 md:pb-0">
          {children}
        </main>
        <Footer showFeaturedHospitals={false} />
      </div>
    );
  }

  const isSpecialRoute =
    pathname === "/doctor" || pathname.startsWith("/doctor/") ||
    pathname === "/hospital" || pathname.startsWith("/hospital/") ||
    pathname === "/admin" || pathname.startsWith("/admin/") ||
    pathname === "/assistant" || pathname.startsWith("/assistant/") ||
    pathname === "/tv-monitor" || pathname.startsWith("/tv-monitor/") ||
    // The v3 voice call page is a full-screen experience — no sidebar/navbar.
    pathname === "/voice-call";

  return (
    <AuthGuard>
      <ChatHistoryProvider>
        <div className="flex h-screen overflow-hidden bg-[#F8FAFC]" onClickCapture={onAppClickCapture}>
          
          {/* 1. Left Sidebar (Hidden < 2xl, visible >= 2xl) */}
          {!isSpecialRoute && (
            <Sidebar 
              isOpen={mobileMenuOpen} 
              onClose={() => setMobileMenuOpen(false)} 
            />
          )}
          
          {/* 2. Center Main Content */}
          <div className="flex-1 flex flex-col h-full overflow-hidden relative">
            
            {/* Mobile & Tablet Header (Visible < lg) */}
            {!isSpecialRoute && (
              <header className="lg:hidden absolute top-0 left-0 right-0 h-14 bg-white/80 backdrop-blur-md border-b border-slate-200 flex items-center justify-between px-4 z-[60] shadow-sm">
                <button 
                  onClick={() => setMobileMenuOpen(true)}
                  className="p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  <Menu size={24} />
                </button>
                
                {/* Clickable Logo */}
                <Link href="/?view=home" className={`flex items-center gap-2 font-[900] text-slate-800 text-lg tracking-tight hover:opacity-90 transition-opacity${showVoiceCall ? " mr-auto ml-1" : ""}`}>
                  <div className="w-8 h-8 relative drop-shadow-sm">
                    <Image src="/images/Oxpecker_icon.png" alt="Oxpecker AI" fill sizes="32px" className="object-contain" />
                  </div>
                  Oxpecker AI
                </Link>
                
                {/* Profile Link — on the chat page with the voice flag ON, the mobile
                    header shows the green call pill instead (confirmed design, mobile only) */}
                {showVoiceCall ? (
                  <button
                    type="button"
                    onClick={() => { setVoiceSlip(null); setVoiceCallOpen(true); }}
                    aria-label="কল করুন"
                    className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#25D366] text-white text-sm font-bold hover:bg-[#1FB855] shrink-0"
                  >
                    <FaPhoneIcon size={14} />
                    কল
                  </button>
                ) : (
                <Link 
                  href="/settings"
                  className="w-8 h-8 rounded-full bg-sky-600 text-white flex items-center justify-center text-xs font-black overflow-hidden border border-slate-200 shadow-xs hover:scale-105 transition-transform relative shrink-0"
                  title={user?.name || "User Profile"}
                >
                  {user?.image ? (
                    <Image src={user.image} alt={user?.name || "User"} fill sizes="32px" className="object-cover" />
                  ) : (
                    user?.name ? user.name.charAt(0).toUpperCase() : 'U'
                  )}
                </Link>
                )}
              </header>
            )}

            {/* Laptop Horizontal Mega Menu Header (Visible lg to 2xl) */}
            {!isSpecialRoute && <PatientMegaMenuNavbar />}

            {/* Desktop Top-Right Profile (Visible >= 2xl) */}
            {!isSpecialRoute && (
              <div className="hidden 2xl:flex absolute top-4 right-6 z-[60] items-center gap-3">
                {showVoiceCall && (
                  <button
                    type="button"
                    onClick={() => { setVoiceSlip(null); setVoiceCallOpen(true); }}
                    aria-label="কল করুন"
                    className="flex items-center gap-1.5 h-10 px-5 rounded-full bg-[#25D366] text-white text-sm font-bold hover:bg-[#1FB855] shrink-0"
                  >
                    <FaPhoneIcon size={14} />
                    কল করুন
                  </button>
                )}
                <Link
                  href="/settings"
                  className="w-10 h-10 rounded-full bg-sky-600 text-white flex items-center justify-center text-sm font-black overflow-hidden border-2 border-white shadow-md hover:scale-105 transition-transform relative"
                  title={user?.name || "User Profile"}
                >
                  {user?.image ? (
                    <Image src={user.image} alt={user?.name || "User"} fill sizes="40px" className="object-cover" />
                  ) : (
                    user?.name ? user.name.charAt(0).toUpperCase() : 'U'
                  )}
                </Link>
              </div>
            )}

            {/* Dynamic Page Content */}
            <main className={`flex-1 flex flex-col relative ${
              pathname === "/chat"
                ? "overflow-hidden pt-14 lg:pt-0 2xl:pt-0 pb-0"
                : (!isSpecialRoute ? "overflow-y-auto custom-scrollbar pt-14 lg:pt-0 2xl:pt-0 pb-16 md:pb-0" : "")
            }`}>
              {!isSpecialRoute && pathname !== "/chat" && (!user?.role || user.role === "patient") && (
                <HealthPassActivationBanner />
              )}
              {children}
            </main>
          </div>

          {/* Right Context Panel (Conditional 360px) */}
          {pathname === "/chat" && contextPanelOpen && (
            <ContextPanel 
              isOpen={contextPanelOpen} 
              onClose={() => setContextPanelOpen(false)}
              title="Context Details"
            >
              <div className="text-sm text-slate-500 text-center mt-10">
                Contextual information (Doctor profiles, Medical Reports, etc.) will appear here.
              </div>
            </ContextPanel>
          )}
          
          {/* Mobile Bottom Navigation */}
          {!isSpecialRoute && <MobileBottomNav />}

          {showVoiceCall && voiceCallOpen && (
            <LazyVoiceCallScreen
              open
              variant="page"
              onClose={() => setVoiceCallOpen(false)}
              onBookingComplete={setVoiceSlip}
            />
          )}

          {showVoiceCall && !voiceCallOpen && voiceSlip && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/35 px-4" role="dialog" aria-modal="true" aria-labelledby="voice-booking-title">
              <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg">
                <h2 id="voice-booking-title" className="text-lg font-bold text-slate-900">বুকিং নিশ্চিত হয়েছে</h2>
                <p className="mt-3 text-sm text-slate-700">{voiceSlip.doctorName} · {voiceSlip.speciality}</p>
                <p className="mt-1 text-sm text-slate-600">{voiceSlip.hospital}, {voiceSlip.location}</p>
                <p className="mt-2 text-sm font-medium text-slate-700">রেফারেন্স: {voiceSlip.reference}</p>
                <div className="mt-5 flex gap-3">
                  <Link href={`/voice-slip/${encodeURIComponent(voiceSlip.appointmentId)}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800">
                    স্লিপ দেখুন
                  </Link>
                  <button type="button" onClick={() => setVoiceSlip(null)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700">
                    বন্ধ করুন
                  </button>
                </div>
              </div>
            </div>
          )}
          
        </div>
      </ChatHistoryProvider>
    </AuthGuard>
  );
}
