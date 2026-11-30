"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Stethoscope, Pill, FileText, Activity, Apple, Building2, User, HeartPulse, Clock } from "lucide-react";
import { ChatMode } from "./ChatInput";

export function WelcomeScreen({ onSelect }: { onSelect: (mode: ChatMode & { promptText?: string }) => void }) {
  const [mounted, setMounted] = useState(false);
  const [formattedTime, setFormattedTime] = useState<string>("");
  const [greeting, setGreeting] = useState<string>("Hello");

  useEffect(() => {
    setMounted(true);
    const updateClock = () => {
      const now = new Date();
      const hour = now.getHours();
      
      if (hour >= 5 && hour < 12) {
        setGreeting("Good Morning");
      } else if (hour >= 12 && hour < 17) {
        setGreeting("Good Afternoon");
      } else {
        setGreeting("Good Evening");
      }

      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      setFormattedTime(timeStr);
    };

    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  const suggestions = [
    { icon: Stethoscope, title: "Analyze my symptoms", category: "symptoms", promptText: "I would like to analyze my current symptoms. Please help me assess them.", color: "text-blue-500", bg: "bg-blue-50" },
    { icon: Pill, title: "Compare medicines", category: "medicines", promptText: "I want to compare medicines and understand their uses and dosages.", color: "text-purple-500", bg: "bg-purple-50" },
    { icon: FileText, title: "Scan prescription", category: "prescriptions", promptText: "Can you help me understand a doctor prescription?", color: "text-green-500", bg: "bg-green-50" },
    { icon: Activity, title: "Analyze blood report", category: "symptoms", promptText: "I want to analyze a blood test or medical lab report.", color: "text-rose-500", bg: "bg-rose-50" },
    { icon: Apple, title: "Calculate food calories", category: "nutrition", promptText: "I want to calculate food calories and get dietary recommendations.", color: "text-orange-500", bg: "bg-orange-50" },
    { icon: Building2, title: "Find nearby hospitals", category: "hospitals", promptText: "Can you help me locate nearby hospitals with specialized facilities?", color: "text-indigo-500", bg: "bg-indigo-50" },
    { icon: User, title: "Find a specialist doctor", category: "hospitals", promptText: "I need to find a specialist doctor for my health concern.", color: "text-teal-500", bg: "bg-teal-50" },
    { icon: HeartPulse, title: "Check health risks", category: "emergency", promptText: "I want to check potential health risk factors.", color: "text-pink-500", bg: "bg-pink-50" },
  ];

  return (
    <div className="flex flex-col items-center justify-center w-full max-w-4xl mx-auto mt-8 md:mt-20 px-4 relative z-10">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
        className="text-center mb-10"
      >
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-[10px] bg-slate-100 text-slate-600 text-xs font-medium mb-4">
          <Clock size={13} className="text-slate-500" />
          <span className="tracking-wide tabular-nums" suppressHydrationWarning>
            {mounted ? (formattedTime || "Local Time") : "Local Time"}
          </span>
        </div>

        <h1 className="text-3xl md:text-5xl font-bold text-slate-900 tracking-tight mb-3" suppressHydrationWarning>
          {mounted ? greeting : "Hello"},
        </h1>
        <h2 className="text-lg md:text-2xl text-slate-500 font-medium">
          How can I help with your health today?
        </h2>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.06 }}
        className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 w-full"
      >
        {suggestions.map((item, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onSelect(item)}
            className="flex flex-col items-start justify-between w-full h-[96px] sm:h-[104px] md:h-[112px] p-3.5 md:p-4 bg-white border border-slate-200/75 rounded-[14px] hover:bg-[#fafafa] hover:border-slate-300/90 hover:shadow-[0_4px_14px_rgba(15,23,42,0.05)] text-left group cursor-pointer transition-all duration-200"
          >
            <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[9px] flex items-center justify-center shrink-0 ${item.bg} ${item.color}`}>
              <item.icon className="w-4 h-4" strokeWidth={2} />
            </div>
            <span className="text-[12.5px] sm:text-[13.5px] font-semibold text-slate-800 leading-snug group-hover:text-slate-950 transition-colors line-clamp-2">
              {item.title}
            </span>
          </button>
        ))}
      </motion.div>
    </div>
  );
}
