"use client";

import { useState, useRef, useEffect } from "react";
import { Plus, Mic, Camera, ArrowRight, FileText, Activity, Image as ImageIcon, Pill, Apple, FileOutput, X, Paperclip, Stethoscope, Building2, User, HeartPulse } from "lucide-react";
import { FaPhoneIcon } from "@/components/icons/FaPhoneIcon";
import { motion, AnimatePresence } from "framer-motion";
import { useSpeechToText, VoiceMicButton, VoiceWaveform } from "./VoiceInput";

export const chatModeSuggestions = [
  { icon: Stethoscope, title: "Analyze my symptoms", category: "symptoms", desc: "Symptom assessment & clinical triage", promptText: "I would like to analyze my current symptoms. Please help me assess them.", color: "text-blue-600", bg: "bg-blue-50" },
  { icon: Pill, title: "Compare medicines", category: "medicines", desc: "DGDA prices, dosage & generics", promptText: "I want to compare medicines and understand their uses and dosages.", color: "text-purple-600", bg: "bg-purple-50" },
  { icon: FileText, title: "Scan prescription", category: "prescriptions", desc: "Extract medicines & schedules", promptText: "Can you help me understand a doctor prescription?", color: "text-emerald-600", bg: "bg-emerald-50" },
  { icon: Activity, title: "Analyze blood report", category: "symptoms", desc: "Lab parameter flags & trends", promptText: "I want to analyze a blood test or medical lab report.", color: "text-rose-600", bg: "bg-rose-50" },
  { icon: Apple, title: "Calculate food calories", category: "nutrition", desc: "Nutrition, diet & calorie breakdown", promptText: "I want to calculate food calories and get dietary recommendations.", color: "text-orange-600", bg: "bg-orange-50" },
  { icon: Building2, title: "Find nearby hospitals", category: "hospitals", desc: "Hospitals, ICU beds & emergency", promptText: "Can you help me locate nearby hospitals with specialized facilities?", color: "text-indigo-600", bg: "bg-indigo-50" },
  { icon: User, title: "Find a specialist doctor", category: "hospitals", desc: "BMDC-verified specialist directory", promptText: "I need to find a specialist doctor for my health concern.", color: "text-teal-600", bg: "bg-teal-50" },
  { icon: HeartPulse, title: "Check health risks", category: "emergency", desc: "Red-flag signs & preventive risks", promptText: "I want to check potential health risk factors.", color: "text-pink-600", bg: "bg-pink-50" },
];

export type ChatMode = {
  id?: string;
  category?: string;
  title: string;
  icon?: any;
  color?: string;
  bg?: string;
  promptText?: string;
};

export const COMPOSER_CATEGORIES: ChatMode[] = [
  { id: 'symptoms', category: 'symptoms', title: 'লক্ষণ (Symptoms)', promptText: 'আমার শারীরিক লক্ষণ ও রোগ সম্পর্কে পরামর্শ দিন।', icon: Stethoscope, color: 'text-blue-600', bg: 'bg-blue-50 border-blue-200' },
  { id: 'prescriptions', category: 'prescriptions', title: 'প্রেসক্রিপশন (Prescription)', promptText: 'আমার প্রেসক্রিপশনের ওষুধ ও সেবনবিধি বুঝিয়ে দিন।', icon: FileText, color: 'text-emerald-600', bg: 'bg-emerald-50 border-emerald-200' },
  { id: 'medicines', category: 'medicines', title: 'ওষুধ (Medicines)', promptText: 'ওষুধের সঠিক ব্যবহার, ডোজ ও বিকল্প ব্র্যান্ডের তথ্য দিন।', icon: Pill, color: 'text-purple-600', bg: 'bg-purple-50 border-purple-200' },
  { id: 'nutrition', category: 'nutrition', title: 'পুষ্টি (Nutrition)', promptText: 'সুষম খাদ্য, ক্যালোরি ও পুষ্টি নির্দেশিকা দিন।', icon: Apple, color: 'text-amber-600', bg: 'bg-amber-50 border-amber-200' },
  { id: 'hospitals', category: 'hospitals', title: 'হাসপাতাল (Hospitals)', promptText: 'নিকটস্থ হাসপাতাল, আইসিইউ ও জরুরি চিকিৎসা তথ্য দিন।', icon: Building2, color: 'text-rose-600', bg: 'bg-rose-50 border-rose-200' },
];

export function ChatInput({ 
  onSend, 
  onFileUpload,
  selectedMode, 
  onSelectMode,
  voiceCallEnabled
}: { 
  onSend: (text: string) => void;
  onFileUpload?: (file: File, analysisType: string, userText?: string, previewUrl?: string) => void;
  selectedMode?: ChatMode | null;
  onSelectMode?: (mode: ChatMode | null) => void;
  // Voice assistant (feature-flagged): when enabled and the input is empty,
  // the send-button slot becomes the green call button (confirmed design).
  voiceCallEnabled?: boolean;
}) {
  const [text, setText] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [pendingAnalysisType, setPendingAnalysisType] = useState<string | null>(null);
  const [attachedFile, setAttachedFile] = useState<{
    file: File;
    previewUrl: string;
    analysisType: string;
    fileName: string;
    fileSize: string;
  } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voice input
  const { isListening, transcript, isSupported: voiceSupported, toggleListening, setTranscript } = useSpeechToText();

  // Sync voice transcript to textarea
  useEffect(() => {
    if (transcript) {
      setText(prev => prev + transcript);
      setTranscript("");
    }
  }, [transcript, setTranscript]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 220)}px`;
    }
    if (selectedMode && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [text, selectedMode]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setText(value);
    
    // Check for @mention
    const cursorPosition = e.target.selectionStart;
    const textBeforeCursor = value.slice(0, cursorPosition);
    const match = textBeforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_ -]*)$/);
    
    if (match) {
      setShowMentionMenu(true);
      setMentionQuery(match[1] || "");
      setMentionIndex(0);
    } else {
      setShowMentionMenu(false);
    }
  };

  const filteredSuggestions = chatModeSuggestions.filter(s => 
    s.title.toLowerCase().includes(mentionQuery.toLowerCase())
  );

  const handleMentionSelect = (mode: ChatMode) => {
    if (onSelectMode) {
      onSelectMode(mode);
    }
    // Remove the @query from text
    const cursorPosition = textareaRef.current?.selectionStart || 0;
    const textBeforeCursor = text.slice(0, cursorPosition);
    const textAfterCursor = text.slice(cursorPosition);
    
    const match = textBeforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_ -]*)$/);
    if (match) {
      const matchLength = match[0].length;
      const hasLeadingSpace = match[0].startsWith(' ') || match[0].startsWith('\n');
      const newTextBefore = textBeforeCursor.slice(0, cursorPosition - matchLength) + (hasLeadingSpace ? ' ' : '');
      setText(newTextBefore + textAfterCursor);
    }
    
    setShowMentionMenu(false);
  };

  const handleSend = () => {
    if (attachedFile) {
      if (onFileUpload) {
        onFileUpload(
          attachedFile.file,
          attachedFile.analysisType,
          text.trim() || undefined,
          attachedFile.previewUrl
        );
      }
      setAttachedFile(null);
      setText("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      setShowMentionMenu(false);
      return;
    }

    if (text.trim() || selectedMode) {
      onSend(text);
      setText("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      setShowMentionMenu(false);
    }
  };

  const menuItems = [
    { icon: FileText, title: "Scan Prescription", desc: "Extract medicine & instructions", color: "text-blue-600", bg: "bg-blue-100", analysisType: "prescription" },
    { icon: FileOutput, title: "Upload Medical Report", desc: "Analyze blood test, MRI, etc.", color: "text-purple-600", bg: "bg-purple-100", analysisType: "report" },
    { icon: Activity, title: "Upload Lab Result", desc: "Check parameters against normal", color: "text-rose-600", bg: "bg-rose-100", analysisType: "report" },
    { icon: ImageIcon, title: "Upload X-Ray / Image", desc: "Visual AI analysis", color: "text-amber-600", bg: "bg-amber-100", analysisType: "image" },
    { icon: Pill, title: "Compare Medicines", desc: "Check alternatives & side-effects", color: "text-teal-600", bg: "bg-teal-100" },
    { icon: Apple, title: "Food Calorie Scanner", desc: "Upload food image for nutrition", color: "text-green-600", bg: "bg-green-100", analysisType: "food" },
    { icon: Paperclip, title: "Upload from Device", desc: "Select photo, report or document", color: "text-slate-700", bg: "bg-slate-100", isAction: true },
  ];

  const getDynamicPlaceholder = () => {
    const catId = (selectedMode?.category || selectedMode?.id || '').toLowerCase();
    const title = (selectedMode?.title || '').toLowerCase();
    if (catId === 'symptoms' || title.includes('symptom') || title.includes('লক্ষণ')) {
      return 'আপনার শারীরিক লক্ষণ বা রোগ সম্পর্কে বিস্তারিত লিখুন...';
    }
    if (catId === 'prescriptions' || title.includes('prescription') || title.includes('প্রেসক্রিপশন')) {
      return 'প্রেসক্রিপশন বুঝতে চান বা সেবনবিধি জানতে চান? এখানে লিখুন...';
    }
    if (catId === 'medicines' || title.includes('medicine') || title.includes('ওষুধ')) {
      return 'ওষুধের নাম, সঠিক ডোজ বা বিকল্প ব্র্যান্ড খুঁজুন...';
    }
    if (catId === 'nutrition' || title.includes('nutrition') || title.includes('calorie') || title.includes('পুষ্টি') || title.includes('খাবার')) {
      return 'খাবারের পুষ্টিমান, ক্যালোরি বা পথ্য সম্পর্কে লিখুন...';
    }
    if (catId === 'hospitals' || title.includes('hospital') || title.includes('doctor') || title.includes('হাসপাতাল')) {
      return 'হাসপাতাল, আইসিইউ বেড বা বিশেষজ্ঞ ডাক্তার খুঁজুন...';
    }
    if (catId === 'emergency' || title.includes('emergency') || title.includes('risk') || title.includes('জরুরি')) {
      return 'জরুরি শারীরিক সমস্যা বা প্রাথমিক চিকিৎসার প্রশ্ন লিখুন...';
    }
    if (selectedMode) {
      return `"${selectedMode.title}" বিষয়ে আপনার প্রশ্ন লিখুন...`;
    }
    return 'Ask a health question...';
  };

  return (
    <div className="shrink-0 w-full pb-2 sm:pb-3.5 pt-1 px-3 sm:px-4 md:px-6 bg-gradient-to-t from-white via-white/95 to-transparent z-30">
      <div className="max-w-[780px] mx-auto relative flex flex-col items-center">
        
        {/* Floating Plus Menu */}
        <AnimatePresence>
          {menuOpen && (
            <motion.div
              ref={menuRef}
              initial={{ opacity: 0, y: 15, scale: 0.95, filter: "blur(8px)" }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: 10, scale: 0.95, filter: "blur(4px)" }}
              transition={{ type: "spring", stiffness: 400, damping: 25 }}
              className="absolute bottom-full mb-3 left-0 w-[240px] glass-panel rounded-[20px] p-1.5 z-50 overflow-hidden"
            >
              <div className="relative z-10 flex flex-col">
                {menuItems.map((item, idx) => (
                  <div key={idx} className="w-full">
                    {item.isAction && (
                      <div className="my-1 mx-2 border-t border-slate-200"></div>
                    )}
                    <button
                      className="group flex items-center gap-3 w-full p-2 rounded-2xl hover:bg-slate-100/50 transition-all text-left"
                      onClick={() => {
                        if (item.title === "Upload from Device") {
                          setPendingAnalysisType('image');
                          fileInputRef.current?.click();
                        } else if (item.analysisType) {
                          setPendingAnalysisType(item.analysisType);
                          fileInputRef.current?.click();
                        } else {
                          if (onSelectMode) onSelectMode(item);
                        }
                        setMenuOpen(false);
                      }}
                    >
                      <div className={`w-8 h-8 rounded-xl ${item.bg} flex items-center justify-center ${item.color} shrink-0 shadow-sm border border-black/5 group-hover:scale-105 transition-transform`}>
                        <item.icon size={16} strokeWidth={2.5} />
                      </div>
                      <div className="font-[800] text-[13px] text-slate-700 group-hover:text-slate-900 transition-colors">
                        {item.title}
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating @ Mention Agent Menu */}
        <AnimatePresence>
          {showMentionMenu && filteredSuggestions.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.14 }}
              className="absolute bottom-full mb-2.5 left-2 sm:left-10 w-[310px] sm:w-[340px] bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-50 overflow-hidden"
            >
              <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between text-[11px] font-medium text-slate-400">
                <span>Mention a health tool</span>
                <span className="font-mono text-[10px]">↑↓ · Enter</span>
              </div>
              <div className="flex flex-col max-h-[300px] overflow-y-auto">
                {filteredSuggestions.map((item, idx) => (
                  <button
                    key={item.title}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleMentionSelect(item);
                    }}
                    className={`flex items-center gap-2.5 w-full px-2.5 py-2 rounded-[9px] transition-colors text-left cursor-pointer ${
                      idx === mentionIndex ? "bg-[#ececec]" : "hover:bg-[#f2f2f2]"
                    }`}
                    onMouseEnter={() => setMentionIndex(idx)}
                  >
                    <div className={`w-7 h-7 rounded-[8px] ${item.bg} flex items-center justify-center ${item.color} shrink-0`}>
                      <item.icon size={14} strokeWidth={2} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="block font-semibold text-[13px] text-sky-700 truncate">
                        @{item.title}
                      </span>
                      <span className="block text-[11px] text-slate-500 truncate">
                        {item.desc}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        
        {/* Hidden File Input */}
        <input 
          type="file" 
          ref={fileInputRef} 
          className="hidden" 
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;

            let effectiveType = pendingAnalysisType;
            if (!effectiveType) {
              const cat = selectedMode?.category || selectedMode?.id;
              if (cat === 'prescriptions') effectiveType = 'prescription';
              else if (cat === 'nutrition') effectiveType = 'food';
              else if (cat === 'symptoms') effectiveType = 'report';
              else effectiveType = 'image';
            }

            const isImg = file.type.startsWith("image/");
            const previewUrl = isImg ? URL.createObjectURL(file) : "";
            const sizeStr = file.size > 1024 * 1024 
              ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` 
              : `${Math.round(file.size / 1024)} KB`;

            setAttachedFile({
              file,
              previewUrl,
              analysisType: effectiveType || 'image',
              fileName: file.name,
              fileSize: sizeStr,
            });

            setPendingAnalysisType(null);
            e.target.value = '';
            textareaRef.current?.focus();
          }} 
          accept="image/*,.pdf,.doc,.docx"
        />

        {/* Input Container - Claude AI style: subtle, calm, and feather-light */}
        <div 
          onClick={() => textareaRef.current?.focus()}
          className={`w-full flex items-center gap-1 sm:gap-1.5 rounded-2xl py-1 px-1.5 sm:py-1.5 sm:px-2 min-h-[42px] sm:min-h-[46px] border transition-colors duration-150 cursor-text ${
            isFocused
              ? "bg-white border-slate-400 ring-1 ring-slate-400/20 shadow-[0_2px_6px_rgba(0,0,0,0.04)]"
              : "bg-white border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.02)] hover:border-slate-300"
          }`}
        >
          
          {/* Left Action (Plus Button) */}
          <button 
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(!menuOpen);
            }}
            className="w-[32px] h-[32px] sm:w-[35px] sm:h-[35px] shrink-0 rounded-full bg-slate-100/80 flex items-center justify-center text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-transparent transition-all duration-300 active:scale-95"
          >
            <Plus size={18} className={`transition-transform duration-300 ease-out ${menuOpen ? 'rotate-[135deg] text-[#2797de]' : ''}`} />
          </button>

          {/* Textarea Wrapper */}
          <div className="flex-1 flex flex-col justify-center mb-[2px] mt-[2px]">
            {/* ChatGPT-Style Attached Image Preview Chip */}
            <AnimatePresence>
              {attachedFile && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  className="mb-2 p-1.5 pr-3 rounded-2xl bg-slate-50 border border-slate-200/90 shadow-2xs flex items-center gap-2.5 w-fit"
                >
                  {attachedFile.previewUrl ? (
                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 shrink-0 relative">
                      <img
                        src={attachedFile.previewUrl}
                        alt={attachedFile.fileName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                      <FileText size={20} />
                    </div>
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-800 truncate max-w-[170px] sm:max-w-[240px]">
                      {attachedFile.fileName}
                    </span>
                    <span className="text-[10px] text-slate-500 font-semibold">
                      {attachedFile.fileSize} • {attachedFile.analysisType === "prescription" ? "প্রেসক্রিপশন" : attachedFile.analysisType === "food" ? "খাবারের পুষ্টি" : attachedFile.analysisType === "report" ? "মেডিকেল রিপোর্ট" : "ইমেজ অ্যানালাইসিস"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (attachedFile.previewUrl) URL.revokeObjectURL(attachedFile.previewUrl);
                      setAttachedFile(null);
                    }}
                    className="ml-1 w-6 h-6 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                    title="Remove attachment"
                  >
                    <X size={13} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            {/* Selected AI-Agent @Mention Chip */}
            <AnimatePresence>
              {selectedMode && (
                <motion.div
                  initial={{ opacity: 0, y: 4, height: 0, marginBottom: 0 }}
                  animate={{ opacity: 1, y: 0, height: 'auto', marginBottom: 4 }}
                  exit={{ opacity: 0, y: 4, height: 0, marginBottom: 0 }}
                  transition={{ duration: 0.14 }}
                  className="overflow-hidden px-1.5"
                >
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-sky-50 hover:bg-sky-100/70 rounded-[8px] transition-colors">
                    {selectedMode.icon && (
                      <selectedMode.icon size={13} strokeWidth={2.2} className="text-sky-600 shrink-0" />
                    )}
                    <span className="text-[12.5px] font-semibold text-sky-700 tracking-tight">
                      @{selectedMode.title}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMode?.(null);
                      }}
                      aria-label={`Remove ${selectedMode.title}`}
                      className="text-sky-500 hover:text-sky-800 hover:bg-sky-200/60 p-0.5 rounded-md transition-colors ml-0.5 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              value={text}
              onChange={handleTextChange}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onKeyDown={(e) => {
                if (showMentionMenu && filteredSuggestions.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setMentionIndex((prev) => (prev + 1) % filteredSuggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setMentionIndex((prev) => (prev - 1 + filteredSuggestions.length) % filteredSuggestions.length);
                    return;
                  }
                  if (e.key === 'Enter' || e.key === 'Tab') {
                    e.preventDefault();
                    handleMentionSelect(filteredSuggestions[mentionIndex]);
                    return;
                  }
                  if (e.key === 'Escape') {
                    setShowMentionMenu(false);
                    return;
                  }
                }
                
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={getDynamicPlaceholder()}
              className="w-full max-h-[160px] bg-transparent resize-none outline-none text-[13.5px] sm:text-[14.5px] md:text-[15px] text-slate-800 placeholder:text-slate-400 placeholder:truncate placeholder:whitespace-nowrap py-1.5 px-2 sm:px-2.5 scrollbar-hide overflow-hidden self-center leading-normal font-bengali"
              style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
              rows={1}
            />
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            {/* Voice Waveform (visible when listening) */}
            <VoiceWaveform isActive={isListening} />
            
            {/* Mic Button */}
            <div className="hidden sm:flex">
              <VoiceMicButton isListening={isListening} onToggle={toggleListening} isSupported={voiceSupported} />
            </div>
            <button 
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPendingAnalysisType('image');
                fileInputRef.current?.click();
              }}
              className="hidden sm:flex w-[32px] h-[32px] sm:w-[35px] sm:h-[35px] rounded-full items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            >
              <Camera size={17} />
            </button>
            {voiceCallEnabled && !text.trim() && !selectedMode && !attachedFile ? (
              <button
                type="button"
                aria-label="কল করুন"
                onClick={(e) => {
                  e.stopPropagation();
                  // v3: ONE click opens the voice call in a NEW TAB. The open
                  // happens synchronously inside the click handler — BEFORE
                  // any await — so the browser's user-activation is intact
                  // and the popup blocker can never swallow it. The session
                  // is created inside the new tab on mount.
                  window.open("/voice-call", "_blank", "noopener");
                }}
                className="w-[32px] h-[32px] sm:w-[35px] sm:h-[35px] rounded-full flex items-center justify-center bg-[#25D366] text-white shadow-xs hover:bg-[#1FB855] active:scale-95 transition-all duration-200"
              >
                <FaPhoneIcon size={15} />
              </button>
            ) : (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  handleSend();
                }}
                disabled={!text.trim() && !selectedMode}
                className={`w-[32px] h-[32px] sm:w-[35px] sm:h-[35px] rounded-full flex items-center justify-center transition-all duration-200 ${
                  (text.trim() || selectedMode) 
                    ? "bg-[#2797de] text-white shadow-xs hover:bg-[#1f84c4] active:scale-95" 
                    : "bg-slate-100 text-slate-400"
                }`}
              >
                <ArrowRight size={17} className={(text.trim() || selectedMode) ? "ml-0.5" : ""} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>

        {/* Disclaimer */}
        <div className="text-center mt-1.5 pb-0.5 w-full">
          <p className="text-[11px] sm:text-[12px] text-slate-500 font-medium">
            AI can make mistakes. Verify important medical information.
          </p>
        </div>
      </div>
    </div>
  );
}
