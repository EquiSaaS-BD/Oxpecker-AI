"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import { motion } from "framer-motion";
import {
  LayoutDashboard,
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileText,
  ShoppingBag,
  Settings,
  LogOut,
  X,
  ChevronRight,
} from "lucide-react";
import { MessageMedicalIcon } from "@/components/icons/MessageMedicalIcon";

interface PatientSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const navItems = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "AI Chat", href: "/chat", icon: MessageMedicalIcon },
  { label: "Appointments", href: "/appointments", icon: CalendarDays },
  { label: "Reports", href: "/reports", icon: FileText },
  { label: "Medicines", href: "/medicines", icon: ShoppingBag },
  { label: "HealthPass", href: "/health-card", icon: CreditCard },
  { label: "Profile", href: "/profile", icon: ClipboardList },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function PatientSidebar({ isOpen, onClose }: PatientSidebarProps) {
  const pathname = usePathname();
  const { logout, user } = useAuth();
  
  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === href;
    if (href === "/settings") {
      return (
        pathname === "/settings" ||
        pathname.startsWith("/settings/") ||
        pathname === "/profile" ||
        pathname.startsWith("/patient/profile")
      );
    }
    return pathname.startsWith(href);
  };

  return (
    <>
      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-white/40 backdrop-blur-sm z-40 lg:hidden" 
          onClick={onClose}
        />
      )}
      
      {/* Sidebar */}
      <aside
        className={`
          fixed lg:static inset-y-0 left-0 z-50
          w-[280px] bg-slate-50 border-r border-slate-200
          flex flex-col h-full
          transform transition-transform duration-300 ease-in-out
          ${isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
        `}
      >
        {/* Logo Section */}
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200 shrink-0 bg-white">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <Image
              src="/images/Oxpecker_Full.png"  
              alt="Oxpecker AI"  
              width={140}
              height={36}
              className="object-contain"  
            />
          </Link>
          <button
            onClick={onClose}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"  
          >
            <X size={18} />
          </button>
        </div>
        
        {/* Patient Quick Profile */}
        <div className="p-6 border-b border-slate-200 shrink-0 bg-white">
          <div className="flex items-center gap-4 mb-2">
            <div className="w-12 h-12 rounded-2xl bg-sky-100 border border-sky-200 flex items-center justify-center text-sky-700 font-bold text-xl shadow-sm overflow-hidden relative shrink-0">
              {user?.image ? (
                <Image src={user.image} alt={user?.name || "Patient"} fill sizes="48px" className="object-cover" />
              ) : (
                user?.name?.charAt(0) || "P"
              )}
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 line-clamp-1 tracking-tight">
                {user?.name || "Patient User"}
              </h3>
              <p className="text-xs font-semibold text-slate-500 mt-0.5">ID: OX-P-8429</p>
            </div>
          </div>
        </div>
        
        {/* Navigation */}
        <div className="flex-1 overflow-y-auto py-6 px-4 space-y-1 scrollbar-hide bg-slate-50">
          <div className="px-2 pb-2 text-xs font-bold text-slate-500 uppercase tracking-wider">
            Patient Portal
          </div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => onClose()}
                className={`
                  relative flex items-center justify-between px-3 py-2.5 rounded-[10px] text-sm transition-colors duration-150 group
                  ${active ? "bg-[#ececec] text-[#0d0d0d] font-semibold" : "text-[#0d0d0d]/80 hover:bg-[#f2f2f2] hover:text-[#0d0d0d] font-medium"}
                `}
              >
                <div className="flex items-center gap-3 relative z-10">
                  <Icon
                    size={18}
                    className={`transition-colors ${
                      active ? "text-[#0d0d0d]" : "text-[#0d0d0d]/70 group-hover:text-[#0d0d0d]"
                    }`}
                  />
                  {item.label}
                </div>
                {active && <ChevronRight size={16} className="text-[#0d0d0d]/50 relative z-10" />}
              </Link>
            );
          })}
        </div>
      </aside>
    </>
  );
}
