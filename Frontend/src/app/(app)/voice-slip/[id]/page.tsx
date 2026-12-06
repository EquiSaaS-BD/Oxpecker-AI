"use client";

/**
 * Printable appointment slip for a voice booking (Master Prompt, flow step 8).
 * Large fonts, plain black-and-white friendly layout, one Print button.
 * Data comes from GET /api/ai/voice/booking?id=… — real booking data only.
 */
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer, Loader2 } from "lucide-react";

interface Slip {
  appointmentId: string;
  reference: string;
  patientName: string;
  healthId: string | null;
  phone: string | null;
  doctorName: string;
  speciality: string;
  hospital: string;
  location: string;
  fee: number;
  slotLabel: string;
  slotPublished: boolean;
}

export default function VoiceSlipPage() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";
  const [slip, setSlip] = useState<Slip | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const res = await fetch(`/api/ai/voice/booking?id=${encodeURIComponent(id)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.slip) {
          // The server's own explanation (e.g. "this pass is not yours") is
          // more useful than a generic failure line.
          setError(typeof data?.error === "string" && data.error ? data.error : "স্লিপটি পাওয়া যাচ্ছে না।");
          return;
        }
        setSlip(data.slip);
      } catch {
        setError("স্লিপটি পাওয়া যাচ্ছে না।");
      }
    })();
  }, [id]);

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <p className="text-lg font-bold text-slate-600">{error}</p>
      </div>
    );
  }
  if (!slip) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <Loader2 className="animate-spin text-slate-400" size={28} />
      </div>
    );
  }

  const rows: [string, string][] = [
    ["রোগীর নাম", slip.patientName],
    ...(slip.healthId ? [["হেলথ আইডি", slip.healthId] as [string, string]] : []),
    ...(slip.phone ? [["ফোন", slip.phone] as [string, string]] : []),
    ["ডাক্তার", slip.doctorName],
    ["বিশেষজ্ঞ", slip.speciality],
    ["চেম্বার / হাসপাতাল", `${slip.hospital}${slip.location ? `, ${slip.location}` : ""}`],
    ["সময়", slip.slotPublished ? slip.slotLabel : "ক্লিনিক থেকে ফোনে নিশ্চিত করা হবে"],
    ["ফি", `${slip.fee} টাকা (চেম্বারে পরিশোধযোগ্য)`],
    ["বুকিং নম্বর", slip.reference],
  ];

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-white">
      <div className="max-w-[640px] mx-auto border-2 border-slate-800 rounded-2xl p-6 sm:p-8 print:border-black">
        <h1 className="text-3xl font-black text-slate-900 text-center">Oxpecker AI</h1>
        <p className="text-center text-lg font-bold text-slate-600 mt-1">ডাক্তারের অ্যাপয়েন্টমেন্ট স্লিপ</p>
        <div className="border-t-2 border-dashed border-slate-300 my-5" />
        <dl className="space-y-3">
          {rows.map(([k, v]) => (
            <div key={k} className="flex gap-3 text-xl">
              <dt className="font-bold text-slate-500 shrink-0 w-40">{k}:</dt>
              <dd className="font-black text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t-2 border-dashed border-slate-300 my-5" />
        <p className="text-lg font-semibold text-slate-700">
          নির্দেশনা: আগের প্রেসক্রিপশন ও রিপোর্ট থাকলে সঙ্গে নিয়ে যাবেন। সময়ের অন্তত ১৫ মিনিট আগে পৌঁছাবেন।
        </p>
        <button
          type="button"
          onClick={() => window.print()}
          className="mt-6 w-full flex items-center justify-center gap-2 bg-slate-900 text-white text-lg font-bold py-3.5 rounded-xl hover:bg-slate-700 transition-colors print:hidden"
        >
          <Printer size={20} /> প্রিন্ট করুন
        </button>
      </div>
    </div>
  );
}
