"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { LogOut, User, Camera, Save, Shield, Bell, ChevronDown, ChevronUp, Droplet, Pencil, X, Check, Calendar } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Image from "next/image";
import { ImageUploadCropper } from "@/components/shared/ImageUploadCropper";
import { apiGetProfile, apiUpdateProfile, compressAndResizeImage } from "@/lib/api";
import { HealthPassSettingsSection } from "@/components/health-card/HealthPassSettingsSection";
import { LocationAutocompleteInput } from "@/components/shared/LocationAutocompleteInput";
import { getPersistedUserAvatar, saveUserAvatarEverywhere } from "@/lib/profile-media";

export default function SettingsPage() {
  const { user, logout, updateUser } = useAuth();
  const router = useRouter();

  // Profile State (initialized immediately from AuthContext for zero-delay render)
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [address, setAddress] = useState(user?.address || "");
  const [dob, setDob] = useState(user?.date_of_birth || "");
  const [gender, setGender] = useState(user?.gender || "");
  const [bloodGroup, setBloodGroup] = useState(user?.blood_group || "");
  const [nid, setNid] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  
  const [profileImage, setProfileImage] = useState<string | null>(
    () => user?.image || getPersistedUserAvatar(user?.id, user?.email)
  );
  const [isSaving, setIsSaving] = useState(false);

  // Edit Mode & Custom Dropdowns State
  const [isEditing, setIsEditing] = useState(false);
  const [isGenderOpen, setIsGenderOpen] = useState(false);
  const [isBloodGroupOpen, setIsBloodGroupOpen] = useState(false);
  const genderDropdownRef = useRef<HTMLDivElement>(null);
  const bloodDropdownRef = useRef<HTMLDivElement>(null);

  // Expandable sections state (Security, Notifications only)
  const [expandedSection, setExpandedSection] = useState<'security' | 'notifications' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadProfileData = useCallback(async () => {
    // Hydrate immediately from current user so there is never a blocking loader
    if (user) {
      setName((prev) => prev || user.name || "");
      setEmail((prev) => prev || user.email || "");
      setPhone((prev) => prev || user.phone || "");
      setDob((prev) => prev || user.date_of_birth || "");
      setGender((prev) => prev || user.gender || "");
      setBloodGroup((prev) => prev || user.blood_group || "");
      setAddress((prev) => prev || user.address || "");
      const localImg = user.image || getPersistedUserAvatar(user.id, user.email);
      if (localImg) setProfileImage((prev) => prev || localImg);
    }
    try {
      const res = await apiGetProfile();
      const prof = res?.data?.profile || {};
      if (prof.name) setName(prof.name);
      if (prof.email) setEmail(prof.email);
      if (prof.phone) setPhone(prof.phone);
      if (prof.date_of_birth || prof.dob) setDob(prof.date_of_birth || prof.dob);
      if (prof.gender) setGender(prof.gender);
      if (prof.blood_group || prof.bloodGroup) setBloodGroup(prof.blood_group || prof.bloodGroup);
      if (prof.address) setAddress(prof.address);
      if (prof.nid) setNid(prof.nid);
      if (prof.emergency_contact || prof.emergencyContact) {
        setEmergencyContact(prof.emergency_contact || prof.emergencyContact);
      }
      const resolvedImage = prof.image || user?.image || getPersistedUserAvatar(user?.id, user?.email);
      if (resolvedImage) setProfileImage(resolvedImage);
    } catch {
      // Keep AuthContext-hydrated fields silently without blocking UI
    }
  }, [user]);

  // Silent background sync with profile API
  useEffect(() => {
    if (user) {
      void loadProfileData();
    }
  }, [user, loadProfileData]);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (genderDropdownRef.current && !genderDropdownRef.current.contains(event.target as Node)) {
        setIsGenderOpen(false);
      }
      if (bloodDropdownRef.current && !bloodDropdownRef.current.contains(event.target as Node)) {
        setIsBloodGroupOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Profile Completion Logic
  const calculateCompletion = () => {
    let score = 0;
    if (name?.trim()) score += 20;
    if (email?.trim()) score += 20;
    if (phone?.trim()) score += 15;
    if (dob) score += 15;
    if (gender) score += 10;
    if (bloodGroup) score += 10;
    if (address?.trim()) score += 10;
    return score;
  };
  const completionPercentage = calculateCompletion();

  // Handle Profile Picture Upload with 99% WebP Canvas Compressor
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const compressedUrl = await compressAndResizeImage(file, 400, 400, 0.75);
        setProfileImage(compressedUrl);

        // Instantly sync with HealthPass Card in localStorage so it appears on card immediately!
        const targetUserId = user?.id || "current";
        const savedCard = localStorage.getItem(`hp_card_${targetUserId}`);
        const currentCard = savedCard ? JSON.parse(savedCard) : {};
        currentCard.patient_image = compressedUrl;
        localStorage.setItem(`hp_card_${targetUserId}`, JSON.stringify(currentCard));

        // Also update AuthContext & mock user state
        if (user) {
          updateUser({ ...user, image: compressedUrl });
        } else {
          const stored = localStorage.getItem("oxpecker_mock_user");
          if (stored) {
            try {
              const u = JSON.parse(stored);
              u.image = compressedUrl;
              localStorage.setItem("oxpecker_mock_user", JSON.stringify(u));
              localStorage.setItem("oxpecker_user", JSON.stringify(u));
            } catch {}
          }
        }

        toast.success("Profile photo uploaded & synced with your HealthPass card!", { icon: "📸" });
      } catch (err) {
        toast.error("Failed to process image.");
      }
    }
  };

  // Handle Form Save directly to Supabase profiles table
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const res = await apiUpdateProfile({
        id: user?.id,
        email: user?.email || email,
        name,
        phone,
        date_of_birth: dob,
        dob,
        gender,
        blood_group: bloodGroup,
        bloodGroup,
        address,
        image: profileImage || undefined
      });

      toast.success("Profile updated successfully in database!");
      setIsEditing(false);
      setIsGenderOpen(false);
      setIsBloodGroupOpen(false);

      const targetUserId = user?.id || "current";
      const savedCard = localStorage.getItem(`hp_card_${targetUserId}`);
      const currentCard = savedCard ? JSON.parse(savedCard) : {};
      if (profileImage) {
        currentCard.patient_image = profileImage;
        saveUserAvatarEverywhere({
          id: user?.id,
          email: user?.email || email,
          image: profileImage,
        });
      }
      currentCard.patient_name = name;
      currentCard.english_name = name.toUpperCase();
      currentCard.blood_group = bloodGroup;
      currentCard.gender = gender;
      currentCard.date_of_birth = dob;
      currentCard.address = address;
      if (phone) currentCard.personal_phone = phone;
      localStorage.setItem(`hp_card_${targetUserId}`, JSON.stringify(currentCard));

      if (user) {
        const p = res?.data?.profile;
        updateUser({
          ...user,
          id: p?.id || user.id,
          name: p?.name || name,
          phone: p?.phone || phone,
          date_of_birth: p?.date_of_birth || dob,
          gender: p?.gender || gender,
          blood_group: p?.blood_group || bloodGroup,
          address: p?.address || address,
          image: p?.image || profileImage || user.image
        });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save profile.");
    } finally {
      setIsSaving(false);
    }
  };

  const toggleSection = (section: 'security' | 'notifications') => {
    setExpandedSection(prev => prev === section ? null : section);
  };

  if (!user) {
    return (
      <div className="h-full flex items-center justify-center bg-white p-6">
        <p className="text-slate-500 font-medium">Please log in to view settings.</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#FAFAFA] p-4 md:p-8">
      <div className="max-w-[720px] mx-auto space-y-5 pb-16">
        <div className="pb-1">
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">Settings</h1>
          <p className="text-xs text-slate-500 mt-0.5">Manage your profile, health card details, and account preferences.</p>
        </div>

        {/* PROFILE SUMMARY CARD — Flat Minimalist */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-5 flex flex-col sm:flex-row items-center gap-5">
          <div className="relative group shrink-0">
            <div className="relative w-16 h-16 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center text-lg font-semibold overflow-hidden border border-slate-200">
              {profileImage ? (
                <Image src={profileImage} alt="Profile" fill sizes="64px" className="object-cover" />
              ) : (
                <span>{(name || "U").charAt(0).toUpperCase()}</span>
              )}
            </div>
            <ImageUploadCropper
              onUpload={async (base64) => {
                setProfileImage(base64);
                saveUserAvatarEverywhere({
                  id: user?.id,
                  email: user?.email || email,
                  image: base64,
                });
                if (user) {
                  updateUser({ ...user, image: base64 });
                }
                apiUpdateProfile({
                  id: user?.id,
                  email: user?.email || email,
                  name: name || user?.name,
                  image: base64,
                }).catch(() => {});
                toast.success("Profile photo updated.");
              }}
              buttonText=""
              icon={<Camera size={18} />}
              className="absolute inset-0 bg-black/45 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-white cursor-pointer"
            />
          </div>

          <div className="flex-1 w-full text-center sm:text-left">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{name || "User Profile"}</h2>
                <p className="text-xs text-slate-500">{email} · <span className="capitalize">{user.role}</span></p>
              </div>
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {completionPercentage}% complete
              </span>
            </div>
            <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-slate-900 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.max(completionPercentage, 5)}%` }}
              />
            </div>
          </div>
        </div>

        {/* PERSONAL DETAILS FORM */}
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200/80 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <User size={16} className="text-slate-500" /> Personal Information
            </h2>
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs font-medium transition-colors cursor-pointer"
              >
                <Pencil size={12} />
                Edit
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setIsGenderOpen(false);
                  setIsBloodGroupOpen(false);
                  loadProfileData();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-xs font-medium transition-colors cursor-pointer"
              >
                <X size={12} />
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                disabled={!isEditing}
                value={name}
                onChange={e => setName(e.target.value)}
                className={`w-full h-10 px-3.5 border rounded-[10px] text-sm transition-colors ${
                  !isEditing
                    ? "bg-slate-50 border-slate-200/80 text-slate-700 cursor-not-allowed select-none"
                    : "bg-white border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900"
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Email Address</label>
              <input
                type="email"
                disabled
                value={email}
                className="w-full h-10 px-3.5 border border-slate-200/70 rounded-[10px] text-sm bg-slate-50 text-slate-500 cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Phone Number</label>
              <input
                type="tel"
                disabled={!isEditing}
                value={phone}
                onChange={e => setPhone(e.target.value)}
                className={`w-full h-10 px-3.5 border rounded-[10px] text-sm transition-colors ${
                  !isEditing
                    ? "bg-slate-50 border-slate-200/80 text-slate-700 cursor-not-allowed select-none"
                    : "bg-white border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900"
                }`}
                placeholder="+880 1700-000000"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Date of Birth</label>
              <div className="relative flex items-center">
                <input
                  type="text"
                  disabled={!isEditing}
                  value={dob}
                  onChange={e => setDob(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className={`w-full h-10 pl-3.5 pr-10 border rounded-[10px] text-sm transition-colors ${
                    !isEditing
                      ? "bg-slate-50 border-slate-200/80 text-slate-700 cursor-not-allowed select-none"
                      : "bg-white border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900 placeholder:text-slate-400"
                  }`}
                />
                {isEditing && (
                  <label
                    className="absolute right-2 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer rounded-md hover:bg-slate-100 transition-colors"
                    title="Pick date"
                  >
                    <Calendar size={15} />
                    <input
                      type="date"
                      className="sr-only"
                      onChange={e => {
                        if (e.target.value) setDob(e.target.value);
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Minimalist Gender Dropdown */}
            <div className="relative" ref={genderDropdownRef}>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Gender</label>
              <button
                type="button"
                disabled={!isEditing}
                onClick={() => isEditing && setIsGenderOpen(!isGenderOpen)}
                className={`w-full h-10 px-3.5 border rounded-[10px] text-sm flex items-center justify-between transition-colors ${
                  !isEditing
                    ? "bg-slate-50 border-slate-200/80 text-slate-700 cursor-not-allowed select-none"
                    : isGenderOpen
                    ? "bg-white border-slate-900 cursor-pointer text-slate-900"
                    : "bg-white border-slate-300 hover:border-slate-400 cursor-pointer text-slate-900"
                }`}
              >
                <span className={gender ? "text-slate-900" : "text-slate-400"}>
                  {gender || "Select gender"}
                </span>
                <ChevronDown
                  size={15}
                  className={`text-slate-400 transition-transform ${isGenderOpen ? "rotate-180 text-slate-700" : ""}`}
                />
              </button>

              <AnimatePresence>
                {isEditing && isGenderOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.12 }}
                    className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-[10px] p-1 shadow-md z-50"
                  >
                    {["Male", "Female", "Other"].map((item) => {
                      const isSelected = gender === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => {
                            setGender(item);
                            setIsGenderOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-sm transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-[#ececec] text-slate-900 font-medium"
                              : "hover:bg-[#f2f2f2] text-slate-700"
                          }`}
                        >
                          <span>{item}</span>
                          {isSelected && <Check size={14} className="text-slate-900" />}
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Minimalist Blood Group Dropdown */}
            <div className="relative" ref={bloodDropdownRef}>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Blood Group</label>
              <button
                type="button"
                disabled={!isEditing}
                onClick={() => isEditing && setIsBloodGroupOpen(!isBloodGroupOpen)}
                className={`w-full h-10 px-3.5 border rounded-[10px] text-sm flex items-center justify-between transition-colors ${
                  !isEditing
                    ? "bg-slate-50 border-slate-200/80 text-slate-700 cursor-not-allowed select-none"
                    : isBloodGroupOpen
                    ? "bg-white border-slate-900 cursor-pointer text-slate-900"
                    : "bg-white border-slate-300 hover:border-slate-400 cursor-pointer text-slate-900"
                }`}
              >
                <span className={bloodGroup ? "text-slate-900 font-medium inline-flex items-center gap-1.5" : "text-slate-400"}>
                  {bloodGroup ? (
                    <>
                      <Droplet size={13} className="text-rose-500" />
                      <span>{bloodGroup}</span>
                    </>
                  ) : (
                    "Select blood group"
                  )}
                </span>
                <ChevronDown
                  size={15}
                  className={`text-slate-400 transition-transform ${isBloodGroupOpen ? "rotate-180 text-slate-700" : ""}`}
                />
              </button>

              <AnimatePresence>
                {isEditing && isBloodGroupOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.12 }}
                    className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-[10px] p-2 shadow-md z-50"
                  >
                    <div className="grid grid-cols-4 gap-1">
                      {["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"].map((bg) => {
                        const isSelected = bloodGroup === bg;
                        return (
                          <button
                            key={bg}
                            type="button"
                            onClick={() => {
                              setBloodGroup(bg);
                              setIsBloodGroupOpen(false);
                            }}
                            className={`py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-slate-900 text-white"
                                : "bg-slate-50 hover:bg-[#ececec] text-slate-700"
                            }`}
                          >
                            {bg}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Residential Address
              </label>
              <LocationAutocompleteInput
                value={address}
                onChange={setAddress}
                disabled={!isEditing}
                onLocationSelect={(loc) => {
                  setAddress(loc.address);
                  if (user && loc.zila) {
                    const nowStr = new Date().toLocaleDateString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    });
                    const updatedLoc = {
                      address: loc.address,
                      zila: loc.zila,
                      post_code: loc.postcode || "1205",
                      division: loc.division || "Dhaka",
                      upazila: loc.upazila || "",
                      last_location_sync: nowStr,
                    };
                    localStorage.setItem(`hp_location_${user.id}`, JSON.stringify(updatedLoc));
                  }
                }}
                placeholder="House, road, area, district..."
              />
            </div>
          </div>

          {isEditing && (
            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  setIsGenderOpen(false);
                  setIsBloodGroupOpen(false);
                  loadProfileData();
                }}
                className="px-4 h-9 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-[10px] transition-colors text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-1.5 px-4 h-9 bg-slate-900 hover:bg-slate-800 text-white font-medium rounded-[10px] transition-colors text-xs disabled:opacity-60 cursor-pointer"
              >
                {isSaving ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <Save size={14} />
                )}
                Save Changes
              </button>
            </div>
          )}
        </form>

        {/* HealthPass Medical ID Card Activation & Verification Section (Patient-only) */}
        {(!user?.role || user.role === "patient") && (
          <HealthPassSettingsSection
            userData={{
              id: user?.id,
              name,
              bloodGroup,
              blood_group: bloodGroup,
              dob,
              gender,
              phone,
              image: profileImage || undefined,
              nid,
              emergency_contact: emergencyContact,
              address,
            }}
            onProfileUpdated={loadProfileData}
          />
        )}

        {/* ACCOUNT & PREFERENCES — Grouped Flat Card */}
        <div className="bg-white border border-slate-200/80 rounded-xl divide-y divide-slate-100 overflow-hidden">
          <div>
            <button
              type="button"
              onClick={() => toggleSection('security')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Shield size={16} className="text-slate-500" />
                <div>
                  <span className="font-medium text-sm text-slate-900 block">Account Security</span>
                  <span className="text-xs text-slate-500">Password management and account protection</span>
                </div>
              </div>
              {expandedSection === 'security' ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
            </button>

            {expandedSection === 'security' && (
              <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-4">
                <p className="text-xs text-slate-600">Update your password or manage sign-in security.</p>
                <button
                  type="button"
                  onClick={() => router.push('/reset-password')}
                  className="px-3.5 py-2 bg-white border border-slate-200 text-slate-800 hover:bg-slate-100 text-xs font-medium rounded-[10px] transition-colors shrink-0 cursor-pointer"
                >
                  Change Password
                </button>
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => toggleSection('notifications')}
              className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-50/80 transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Bell size={16} className="text-slate-500" />
                <div>
                  <span className="font-medium text-sm text-slate-900 block">Notifications</span>
                  <span className="text-xs text-slate-500">SMS, email, and appointment alerts</span>
                </div>
              </div>
              {expandedSection === 'notifications' ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
            </button>

            {expandedSection === 'notifications' && (
              <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/50 space-y-3">
                <label className="flex items-center justify-between text-xs font-medium text-slate-700 cursor-pointer">
                  <span>SMS Appointment Reminders</span>
                  <input type="checkbox" defaultChecked className="w-4 h-4 rounded accent-slate-900" />
                </label>
                <label className="flex items-center justify-between text-xs font-medium text-slate-700 cursor-pointer">
                  <span>Email Medical Report Alerts</span>
                  <input type="checkbox" defaultChecked className="w-4 h-4 rounded accent-slate-900" />
                </label>
              </div>
            )}
          </div>
        </div>

        {/* Minimal Sign Out Action */}
        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-2 px-4 h-9 bg-white hover:bg-rose-50 text-rose-600 border border-slate-200 hover:border-rose-200 font-medium rounded-[10px] transition-colors text-xs cursor-pointer"
          >
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
