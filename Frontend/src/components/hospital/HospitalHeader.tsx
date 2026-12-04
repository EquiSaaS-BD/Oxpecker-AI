"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useAuth } from "@/context/AuthContext";
import {
  Search,
  Bell,
  BedDouble,
  UserPlus,
  Menu,
  ShieldCheck,
  ChevronDown,
  ShieldAlert,
  LogOut,
  Building2,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { EmergencyPatientLookupModal } from "@/components/doctor/EmergencyPatientLookupModal";

interface HospitalHeaderProps {
  onMenuClick: () => void;
}

export function HospitalHeader({ onMenuClick }: HospitalHeaderProps) {
  const { user, logout } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");
  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const notifications = [
    { id: 1, text: "New bed allocation request from Dr. Anisur", time: "5 min ago", unread: true },
    { id: 2, text: "ICU Unit 3 capacity reached 90%", time: "1 hour ago", unread: true },
    { id: 3, text: "Monthly billing report is ready", time: "3 hours ago", unread: false },
  ];

  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <header className="h-16 sticky top-0 z-30 flex items-center justify-between px-4 lg:px-6 bg-white/80 backdrop-blur-md border-b border-slate-200/60 shadow-[0_2px_15px_-3px_rgba(0,0,0,0.03)] supports-[backdrop-filter]:bg-white/75 transition-all">
      {/* Left: Mobile menu + Official Brand Logo + Search */}
      <div className="flex items-center gap-3 flex-1">
        <button
          onClick={onMenuClick}
          className="lg:hidden p-2 -ml-1 text-slate-500 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          aria-label="Toggle menu"
        >
          <Menu size={22} />
        </button>

        {/* Mobile Official Logo */}
        <Link href="/?view=home" className="flex items-center gap-2 lg:hidden" title="Back to Home">
          <Image src="/images/Oxpecker_icon.png" alt="Oxpecker AI" width={28} height={28} className="object-contain" priority />
          <span className="text-sm font-black text-slate-800 tracking-tight">Hospital Portal</span>
        </Link>

        {/* Search with subtle frosted styling */}
        <div className="relative max-w-md flex-1 hidden sm:block">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search doctors, beds, patients..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-10 pl-9 pr-4 bg-slate-100/60 hover:bg-slate-100/90 focus:bg-white border border-slate-200/80 rounded-xl text-sm text-slate-700 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500/40 backdrop-blur-xs transition-all shadow-2xs"
          />
        </div>
      </div>

      {/* Right: Actions + Notifications + Profile */}
      <div className="flex items-center gap-2">
        {/* Quick Actions */}
        <div className="hidden md:flex items-center gap-2 mr-2 border-r border-slate-200 pr-4">
          <Link
            href="/hospital/dashboard/health-pass"
            className="flex items-center gap-2 text-[13px] font-bold text-white bg-rose-600 hover:bg-rose-700 px-4 py-2 rounded-xl transition-all shadow-sm cursor-pointer"
            title="Hospital Emergency HealthPass & Triage Desk"
          >
            <ShieldAlert size={16} />
            Emergency HealthPass
          </Link>
          <Link
            href="/hospital/dashboard/beds/new"
            className="flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3.5 py-2 rounded-xl transition-all cursor-pointer"
            title="Create New Bed Suite (Full Page)"
          >
            <BedDouble size={14} className="text-emerald-600" />
            Add Bed
          </Link>
          <Link
            href="/hospital/dashboard/doctors?action=add"
            className="flex items-center gap-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 rounded-xl transition-all shadow-xs cursor-pointer"
            title="Register & Affiliated Consultant Doctor"
          >
            <UserPlus size={14} />
            Add Doctor
          </Link>
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            aria-label="Notifications"
            onClick={() => setShowNotifications(!showNotifications)}
            className="p-2 text-slate-500 hover:bg-slate-100 rounded-full transition-colors relative cursor-pointer"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-white" />
            )}
          </button>

          {/* Notification Dropdown */}
          {showNotifications && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowNotifications(false)}
              />
              <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-lg border border-slate-100 py-2 z-50 animate-in slide-in-from-top-2 duration-200">
                <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="font-semibold text-slate-800 text-sm">Notifications</h3>
                  <span className="text-xs bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded-full font-medium">
                    {unreadCount} New
                  </span>
                </div>
                <div className="max-h-[300px] overflow-y-auto">
                  {notifications.map((notif) => (
                    <div
                      key={notif.id}
                      className={`px-4 py-3 hover:bg-slate-50 cursor-pointer border-b border-slate-50 last:border-0 transition-colors ${
                        notif.unread ? "bg-slate-50/50" : ""
                      }`}
                    >
                      <p className={`text-sm ${notif.unread ? "text-slate-800 font-medium" : "text-slate-600"}`}>
                        {notif.text}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">{notif.time}</p>
                    </div>
                  ))}
                </div>
                <div className="px-4 py-2 border-t border-slate-100 text-center">
                  <button className="text-xs font-medium text-emerald-600 hover:text-emerald-700">
                    Mark all as read
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Profile Dropdown */}
        <div className="relative flex items-center gap-2 pl-2">
          <button 
            type="button"
            aria-label="Profile menu" 
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className="flex items-center gap-2 p-1.5 rounded-xl hover:bg-slate-100 transition-all cursor-pointer select-none"
          >
            <div className="hidden sm:block text-right">
              <p className="text-sm font-semibold text-slate-800 line-clamp-1 max-w-[130px]">
                {user?.hospital_name || user?.name || "Hospital Admin"}
              </p>
              <p className="text-xs text-emerald-600 font-medium flex items-center justify-end gap-1">
                <ShieldCheck size={12} />
                Verified
              </p>
            </div>
            <div className="w-9 h-9 rounded-full bg-emerald-100 border border-emerald-200 flex items-center justify-center text-emerald-700 font-bold text-sm overflow-hidden relative shrink-0">
              {user?.image ? (
                <Image src={user.image} alt={user?.hospital_name || user?.name || "Hospital"} fill sizes="36px" className="object-cover" />
              ) : (
                user?.name?.charAt(0) || user?.hospital_name?.charAt(0) || "H"
              )}
            </div>
            <ChevronDown size={14} className={`text-slate-500 hidden sm:block transition-transform duration-200 ${showProfileMenu ? "rotate-180" : ""}`} />
          </button>

          {/* Profile Dropdown Menu */}
          {showProfileMenu && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowProfileMenu(false)}
              />
              <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200/80 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                {/* User info banner */}
                <div className="px-4 py-3 border-b border-slate-100">
                  <p className="text-sm font-bold text-slate-800 truncate">
                    {user?.hospital_name || user?.name || "Hospital Admin"}
                  </p>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {user?.email || "hospital@oxpecker.ai"}
                  </p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full mt-2">
                    <ShieldCheck size={12} /> Verified Hospital
                  </span>
                </div>

                {/* Menu items */}
                <div className="py-1">
                  <Link
                    href="/hospital/dashboard/profile"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-emerald-600 transition-colors"
                  >
                    <Building2 size={15} className="text-slate-400" />
                    <span>Hospital Profile & Packages</span>
                  </Link>
                  <Link
                    href="/hospital/dashboard/beds"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-emerald-600 transition-colors"
                  >
                    <BedDouble size={15} className="text-slate-400" />
                    <span>Bed & ICU Allocation</span>
                  </Link>
                  <Link
                    href="/hospital/dashboard/settings"
                    onClick={() => setShowProfileMenu(false)}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-emerald-600 transition-colors"
                  >
                    <Settings size={15} className="text-slate-400" />
                    <span>Hospital Settings</span>
                  </Link>
                </div>

                {/* Sign Out Action */}
                <div className="pt-1 border-t border-slate-100 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      toast.success("Logged out successfully");
                      logout();
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors text-left cursor-pointer"
                  >
                    <LogOut size={15} />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <EmergencyPatientLookupModal
        isOpen={showEmergencyModal}
        onClose={() => setShowEmergencyModal(false)}
        hospitalName={user?.name || "Hospital Emergency Unit"}
      />
    </header>
  );
}
