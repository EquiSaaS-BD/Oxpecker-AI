"use client";

import { AlertTriangle, X } from "lucide-react";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onVerified: (verifiedData: {
    nid: string;
    name_bn: string;
    name_en: string;
    dob: string;
    gender: string;
    blood_group: string;
    photo: string;
    faceMatchScore: number;
    fingerprintVerified: boolean;
  }) => void;
  initialPhoto?: string | null;
  userName?: string;
}

/** No trusted NID/biometric verification provider is configured in this deployment. */
export function BiometricVerificationModal({ isOpen, onClose }: Props) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-labelledby="biometric-unavailable-title">
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-amber-600" aria-hidden="true" />
            <h2 id="biometric-unavailable-title" className="font-semibold text-slate-900">পরিচয় যাচাই সেবা চালু নেই</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="বন্ধ করুন" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>
        <p className="text-sm leading-6 text-slate-600">
          সংযুক্ত সরকারি NID বা নির্ভরযোগ্য biometric যাচাই provider পাওয়া যায়নি। তাই কোনো পরিচয়, মুখ বা fingerprint যাচাই হয়েছে বলে দেখানো হবে না।
        </p>
      </div>
    </div>
  );
}

export default BiometricVerificationModal;
