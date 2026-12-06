"use client";

/**
 * /voice-call — the v3 one-click voice call page.
 *
 * Opened in a NEW TAB by the header call pills and the chat smart button
 * (window.open happens synchronously inside the click handler, so the
 * browser's user-activation is intact and the popup blocker never fires).
 *
 * On mount this page mounts <VoiceCallScreen variant="page"> with open=true,
 * which starts the call automatically: mic permission, session creation, the
 * spoken greeting and listening — no second click. All transcript text lives
 * on the page; the glassy draggable popup (inside the screen) holds only the
 * waveform, the shared timer and the call icons.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";
import {
  VoiceCallScreen,
  type VoiceSlipData,
} from "@/components/chat/voice/VoiceCallScreen";

export default function VoiceCallPage() {
  const voiceEnabled = isVoiceAssistantEnabled();
  const [slip, setSlip] = useState<VoiceSlipData | null>(null);
  const [closed, setClosed] = useState(false);

  // Backward compat: the old entry points still link to /chat?voice=1, which
  // now forwards here, and anyone landing directly without the flag goes back
  // to the ordinary chat.
  useEffect(() => {
    if (!voiceEnabled) {
      window.location.replace("/chat");
    }
  }, [voiceEnabled]);

  if (!voiceEnabled) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-6 text-center">
        <div>
          <p className="text-lg font-bold text-slate-700">ভয়েস কল এখন চালু নেই।</p>
          <Link href="/chat" className="mt-4 inline-block rounded-full bg-[#25D366] px-6 py-2.5 font-bold text-white">
            চ্যাটে ফিরে যান
          </Link>
        </div>
      </div>
    );
  }

  if (closed) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-6 text-center">
        <div>
          <p className="text-lg font-bold text-slate-700">কল শেষ হয়েছে। এই ট্যাবটি বন্ধ করে নিতে পারেন।</p>
          <Link href="/chat" className="mt-4 inline-block rounded-full bg-[#25D366] px-6 py-2.5 font-bold text-white">
            চ্যাটে ফিরে যান
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <VoiceCallScreen
        variant="page"
        open
        onClose={() => {
          // The call is over; try to close this tab (it was opened by a
          // script, so window.close() is allowed). If the browser refuses,
          // show a friendly end state instead of a dead screen.
          window.close();
          setClosed(true);
        }}
        onBookingComplete={(s) => setSlip(s)}
      />

      {/* Appointment slip shown on the call page after a voice booking */}
      {slip && (
        <div className="fixed bottom-4 left-4 right-4 z-[140] sm:left-auto sm:right-6 sm:w-[380px] rounded-2xl border-2 border-green-600 bg-white p-5 shadow-2xl">
          <p className="text-lg font-black text-green-700">বুকিং হয়ে গেছে ✓</p>
          <div className="mt-2 space-y-1 text-[16px] font-semibold text-slate-800">
            <p>ডাক্তার: {slip.doctorName} ({slip.speciality})</p>
            <p>{slip.hospital}, {slip.location}</p>
            <p>সময়: {slip.slotPublished ? slip.slotLabel : "ক্লিনিক থেকে ফোনে নিশ্চিত করা হবে"}</p>
            <p>ফি: {slip.fee} টাকা · বুকিং নম্বর: {slip.reference}</p>
          </div>
          <div className="mt-4 flex gap-2">
            <Link
              href={`/voice-slip/${slip.appointmentId}`}
              target="_blank"
              className="flex-1 text-center bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 rounded-xl transition-colors"
            >
              স্লিপ প্রিন্ট করুন
            </Link>
            <button
              type="button"
              onClick={() => setSlip(null)}
              className="rounded-xl border border-slate-200 px-4 font-bold text-slate-500 hover:bg-slate-50"
            >
              ঠিক আছে
            </button>
          </div>
        </div>
      )}
    </>
  );
}
