"use client";

import { useState, useRef, useEffect, useCallback, useMemo, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { WelcomeScreen } from "@/components/chat/WelcomeScreen";
import { ChatInput, ChatMode, COMPOSER_CATEGORIES } from "@/components/chat/ChatInput";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { ArrowRight, AlertTriangle, Phone, Stethoscope, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import { detectEmergency } from "@/lib/ai/emergency-detector";
import { useChatHistory, Message } from "@/context/ChatHistoryContext";
import { MedicalLoader } from "@/components/shared/MedicalLoader";
import { useAuth } from "@/context/AuthContext";
import { apiGetProfile } from "@/lib/api";
import { requestMedicalDocumentConsent } from "@/lib/medical-document-client";
import { VoiceCallScreen, VoiceSlipData } from "@/components/chat/voice/VoiceCallScreen";
import { isVoiceAssistantEnabled } from "@/lib/voice/flags";

type EmergencyAlert = {
  type: string;
  condition: string;
  severity: string;
  message: string;
  callNumber: string;
};

function ChatContent() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams?.get("q");
  const rawCategoryParam = searchParams?.get("category") || searchParams?.get("mode");
  const autoSentRef = useRef(false);

  const { activeThreadId, getActiveThread, addMessageToThread, createNewThread, updateMessageInThread, updateThreadTitle, isLoaded } = useChatHistory();
  const { user } = useAuth();
  const [patientProfile, setPatientProfile] = useState<any>(null);

  // Live Patient Profile Sync for AI Grounding
  useEffect(() => {
    let isMounted = true;
    async function loadLiveProfile() {
      try {
        const res = await apiGetProfile();
        if (isMounted && res?.data?.profile) {
          setPatientProfile(res.data.profile);
        }
      } catch {}
    }
    loadLiveProfile();
    return () => { isMounted = false; };
  }, []);
  
  // Create a thread if none exists on mount, but ONLY after localStorage is loaded
  useEffect(() => {
    if (isLoaded && !activeThreadId) {
      createNewThread("New Chat");
    }
  }, [isLoaded, activeThreadId, createNewThread]);

  const activeThread = getActiveThread();
  const messages = useMemo(() => activeThread?.messages || [], [activeThread?.messages]);

  const [isTyping, setIsTyping] = useState(false);
  const [selectedMode, setSelectedMode] = useState<ChatMode | null>(null);
  const [emergencyAlert, setEmergencyAlert] = useState<EmergencyAlert | null>(null);
  // Voice assistant (feature-flagged; flag OFF = nothing below renders or runs)
  const voiceEnabled = isVoiceAssistantEnabled();
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceSlip, setVoiceSlip] = useState<VoiceSlipData | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  // Parse emergency alerts from AI response
  const parseStructuredBlocks = useCallback((content: string) => {
    const emergencyMatch = content.match(/```json:emergency_alert\s*\n?([\s\S]*?)```/);
    if (emergencyMatch) {
      try {
        const alert = JSON.parse(emergencyMatch[1]);
        setEmergencyAlert(alert);
      } catch { /* ignore parse errors */ }
    }
  }, []);

  const handleSend = async (text?: string, customMode?: ChatMode | null) => {
    const activeMode = customMode || selectedMode;
    const userMsgContent = (text || "").trim();
    if (!userMsgContent && !activeMode) return;

    let apiContent = userMsgContent;
    let displayContent = userMsgContent;

    if (activeMode) {
      if (userMsgContent) {
        apiContent = userMsgContent;
        displayContent = `|MODE:${activeMode.title}|${userMsgContent}`;
      } else {
        apiContent = activeMode.promptText || activeMode.title;
        displayContent = `|MODE:${activeMode.title}|${activeMode.promptText || activeMode.title}`;
      }
      setSelectedMode(null);
    }

    // Determine thread ID and title for Sidebar
    const threadTitleToUse = activeMode?.title || (userMsgContent.length > 25 ? userMsgContent.substring(0, 25) + "..." : userMsgContent);
    const threadIdToUse = activeThreadId || createNewThread(threadTitleToUse);
    if (activeMode?.title) {
      updateThreadTitle(threadIdToUse, activeMode.title);
    }

    // Filter existing messages for non-empty text content
    const existingMessages = (activeThread?.messages || [])
      .filter(m => m.content && m.content.trim().length > 0);

    // Add user message to UI
    const userMsg: Message = { id: Date.now().toString(), role: "user", content: displayContent };
    addMessageToThread(threadIdToUse, userMsg);
    setIsTyping(true);
    setEmergencyAlert(null);

    // Client-side instant emergency detection
    const emergencyResult = detectEmergency(apiContent);
    if (emergencyResult) {
      setEmergencyAlert({
        type: 'emergency',
        condition: emergencyResult.condition,
        severity: emergencyResult.severity,
        message: emergencyResult.message,
        callNumber: emergencyResult.callNumber,
      });
    }

    // Update thread title if this is the first message
    if (existingMessages.length === 0) {
      updateThreadTitle(threadIdToUse, threadTitleToUse);
    }

    // Create placeholder bot message for streaming
    const botMsgId = (Date.now() + 1).toString();
    const botMsg: Message = { id: botMsgId, role: "bot", content: "" };
    addMessageToThread(threadIdToUse, botMsg);

    try {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();

      let pContext: any = patientProfile || user || null;
      if (typeof window !== "undefined") {
        const stored = localStorage.getItem("oxpecker_user") || localStorage.getItem("oxpecker_mock_user");
        if (stored) {
          try { 
            const parsed = JSON.parse(stored);
            pContext = { ...parsed, ...(patientProfile || {}), ...(user || {}) };
          } catch {}
        }
      }

      const apiMessages = [
        ...existingMessages.filter((message) => !message.sensitive).map(m => ({
          role: m.role === "bot" ? ("assistant" as const) : ("user" as const),
          content: m.content,
        })),
        { role: "user" as const, content: apiContent }
      ];

      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          messages: apiMessages,
          category: activeMode?.category || activeMode?.id || rawCategoryParam || undefined,
          patientContext: pContext
        }),
        signal: abortControllerRef.current.signal 
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Server error: ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No response stream");

      const decoder = new TextDecoder();
      let fullContent = "";
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed === "data: [DONE]") continue;
          if (trimmed.startsWith("data: ")) {
            try {
              const data = JSON.parse(trimmed.slice(6));
              if (data.content) {
                fullContent += data.content;
                updateMessageInThread(threadIdToUse, botMsgId, fullContent);
              }
            } catch {}
          }
        }
      }

      parseStructuredBlocks(fullContent);

    } catch (error: any) {
      if (error.name === "AbortError") return;
      console.error("[Oxpecker AI] Stream error:", error);
      const friendlyError = error.message && !error.message.includes("fetch") 
        ? error.message 
        : "সার্ভারের সাথে সংযোগ স্থাপন করা সম্ভব হচ্ছে না। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।";
      updateMessageInThread(
        threadIdToUse, 
        botMsgId, 
        `**Error:** ${friendlyError}`
      );
    } finally {
      setIsTyping(false);
    }
  };

  const handleSendRef = useRef(handleSend);
  handleSendRef.current = handleSend;

  const resolveCategoryMode = useCallback((param: string | null | undefined): ChatMode | null => {
    if (!param) return null;
    const clean = param.toLowerCase().trim();
    return COMPOSER_CATEGORIES.find(c => {
      const cat = (c.category || c.id || "").toLowerCase();
      return cat === clean || cat.startsWith(clean) || clean.startsWith(cat) || (clean === "report" && cat === "symptoms");
    }) || null;
  }, []);

  // Auto-activate mode/category from URL search parameter e.g. /chat?category=symptoms or /chat?mode=prescription
  useEffect(() => {
    if (rawCategoryParam) {
      const matched = resolveCategoryMode(rawCategoryParam);
      if (matched) {
        setSelectedMode(matched);
      }
    }
  }, [rawCategoryParam, resolveCategoryMode]);

  // Header call buttons link to /chat?voice=1 — open the call screen, then clean the URL
  useEffect(() => {
    if (voiceEnabled && searchParams?.get("voice") === "1") {
      setVoiceOpen(true);
      window.history.replaceState(null, "", "/chat");
    }
  }, [searchParams, voiceEnabled]);

  // Auto-send query passed via URL parameter e.g. /chat?q=হ্যালো or /chat?category=symptoms&q=মাথা ব্যথা
  useEffect(() => {
    if (initialQuery && initialQuery.trim() && !autoSentRef.current) {
      autoSentRef.current = true;
      const matchedMode = resolveCategoryMode(rawCategoryParam);
      handleSendRef.current(initialQuery.trim(), matchedMode);
    }
  }, [initialQuery, rawCategoryParam, resolveCategoryMode]);

  const handleWelcomeSelect = (modeItem: any) => {
    const modeObj: ChatMode = { 
      id: modeItem.id || modeItem.category,
      category: modeItem.category || modeItem.id,
      icon: modeItem.icon, 
      title: modeItem.title, 
      color: modeItem.color, 
      bg: modeItem.bg,
      promptText: modeItem.promptText 
    };
    setSelectedMode(modeObj);
  };

  const followUpChips = [
    "Explain More", "Find Doctors", "Compare Medicines", "Book Appointment"
  ];

  const handleFileUpload = async (file: File, analysisType: string, userPrompt?: string, previewUrl?: string) => {
    let documentAccessToken: string | null = null;
    if (analysisType === "prescription" || analysisType === "report") {
      try {
        documentAccessToken = await requestMedicalDocumentConsent();
        if (!documentAccessToken) return;
      } catch (error) {
        window.alert(error instanceof Error ? error.message : "Sign in before uploading a medical document.");
        return;
      }
    }
    const analysisEndpoints: Record<string, string> = {
      prescription: '/api/ai/analyze-prescription',
      report: '/api/ai/analyze-report',
      food: '/api/ai/analyze-food',
      image: '/api/ai/analyze-image',
    };

    const endpoint = analysisEndpoints[analysisType] || analysisEndpoints.image;

    const cleanPrompt = userPrompt?.trim() || "";
    const isImage = file.type.startsWith("image/");
    const effectivePreview = previewUrl || (isImage ? URL.createObjectURL(file) : undefined);
    const sizeStr = file.size > 1024 * 1024 
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` 
      : `${Math.round(file.size / 1024)} KB`;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: cleanPrompt,
      imageUrl: effectivePreview,
      imageName: file.name,
      fileSize: sizeStr,
      sensitive: analysisType === "prescription",
    };
    if (activeThreadId) addMessageToThread(activeThreadId, userMsg);
    setIsTyping(true);

    const botMsgId = (Date.now() + 1).toString();
    if (activeThreadId) {
      addMessageToThread(activeThreadId, { id: botMsgId, role: 'bot', content: '', sensitive: analysisType === "prescription" });
    }

    try {
      const formData = new FormData();
      formData.append('image', file);
      if (documentAccessToken) formData.append('consent', 'true');
      if (userPrompt && userPrompt.trim()) {
        formData.append('prompt', userPrompt.trim());
      }
      const activeCat = selectedMode?.category || selectedMode?.id || rawCategoryParam;
      if (activeCat) {
        formData.append('category', activeCat);
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: documentAccessToken ? { Authorization: `Bearer ${documentAccessToken}` } : undefined,
        body: formData,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `Analysis failed: ${response.status}`);
      }

      const data = await response.json();
      const analysisContent = analysisType === "prescription"
        ? `${data.analysis || 'Transcription could not be completed.'}\n\nOriginal image and editable transcription: [My Reports](/reports). OCR text is removed from local chat history; the saved account record remains available there until you delete it.`
        : data.analysis || 'Analysis could not be completed.';
      parseStructuredBlocks(analysisContent);

      if (activeThreadId) {
        updateMessageInThread(activeThreadId, botMsgId, analysisContent);
      }
    } catch (error: any) {
      if (activeThreadId) {
        updateMessageInThread(activeThreadId, botMsgId, `**Analysis Error:** ${error.message || "File analysis could not be completed."}`);
      }
    } finally {
      setIsTyping(false);
    }
  };

  return (
    <div className="relative flex flex-col h-full bg-white overflow-hidden">
      
      {/* Emergency Alert Banner */}
      <AnimatePresence>
        {emergencyAlert && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="bg-red-600 text-white overflow-hidden z-50 relative"
          >
            <div className="max-w-[900px] mx-auto px-4 py-4 flex flex-col sm:flex-row items-start sm:items-center gap-3">
              <div className="flex items-center gap-3 flex-1">
                <motion.div
                  animate={{ scale: [1, 1.2, 1] }}
                  transition={{ duration: 1, repeat: Infinity }}
                >
                  <AlertTriangle size={28} />
                </motion.div>
                <div>
                  <p className="font-black text-[16px]">জরুরি সতর্কবার্তা: {emergencyAlert.condition}</p>
                  <p className="text-[14px] text-red-100 mt-0.5">{emergencyAlert.message}</p>
                </div>
              </div>
              <a
                href={`tel:${emergencyAlert.callNumber}`}
                className="flex items-center gap-2 bg-white text-red-600 font-bold px-5 py-2.5 rounded-xl text-[14px] hover:bg-red-50 transition-colors shrink-0 shadow-lg"
              >
                <Phone size={18} /> কল করুন {emergencyAlert.callNumber}
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Background Watermark (Clean Subtle Logo) */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.025] select-none z-0">
        <div className="relative w-[300px] h-[300px] sm:w-[380px] sm:h-[380px] md:w-[460px] md:h-[460px] grayscale">
          <Image 
            src="/images/Oxpecker_icon.png" 
            alt="Oxpecker Logo Watermark" 
            fill 
            className="object-contain"
            priority
          />
        </div>
      </div>

      {/* Main Scrollable Area */}
      <div className="flex-1 overflow-y-auto scrollbar-hide pt-4 sm:pt-8 pb-4 relative z-10">
        <div className="max-w-[900px] mx-auto w-full px-4 md:px-8">
          
          {messages.length === 0 ? (
            <WelcomeScreen onSelect={handleWelcomeSelect} />
          ) : (
            <div className="flex flex-col space-y-2 mt-4 md:mt-8 pb-10">
              {messages.map((msg) => {
                if (isTyping && msg.role === "bot" && msg.content === "") return null;
                return <MessageBubble 
                    key={msg.id} 
                    role={msg.role} 
                    content={msg.content} 
                    imageUrl={msg.imageUrl}
                    imageName={msg.imageName}
                    fileSize={msg.fileSize}
                    onSelectFollowUp={(q) => handleSend(q)}
                  />;
              })}
              
              {isTyping && messages[messages.length - 1]?.content === "" && (
                <div className="flex justify-start mb-6">
                  <div className="flex gap-4 w-[760px] max-w-full">
                    <div className="relative shrink-0 w-10 h-10 rounded-full flex items-center justify-center mt-1 bg-sky-600/5 ring-1 ring-primary/20 shadow-sm overflow-hidden">
                      <motion.div
                        animate={{ opacity: [0.3, 0.8, 0.3], scale: [0.95, 1.05, 0.95] }}
                        transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
                        className="absolute inset-0 bg-sky-600/10 rounded-full"
                      />
                      <Image src="/images/Oxpecker_icon.png" alt="AI Processing" fill sizes="40px" className="object-contain p-2 relative z-10" />
                    </div>
                    
                    <div className="flex items-center">
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="text-[14px] text-sky-600/70 font-medium flex items-center gap-1.5"
                      >
                        Oxpecker AI is analyzing
                        <span className="flex gap-0.5">
                          <motion.span animate={{ opacity: [0, 1, 0] }} transition={{ duration: 1.5, repeat: Infinity, delay: 0 }}>.</motion.span>
                          <motion.span animate={{ opacity: [0, 1, 0] }} transition={{ duration: 1.5, repeat: Infinity, delay: 0.2 }}>.</motion.span>
                          <motion.span animate={{ opacity: [0, 1, 0] }} transition={{ duration: 1.5, repeat: Infinity, delay: 0.4 }}>.</motion.span>
                        </span>
                      </motion.div>
                    </div>
                  </div>
                </div>
              )}

              {!isTyping && messages.length > 0 && messages[messages.length - 1].role === "bot" && messages[messages.length - 1].content !== "" && !messages[messages.length - 1].content.includes("json:follow_ups") && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-wrap gap-2 mt-2 ml-12"
                >
                  {followUpChips.map((chip, idx) => (
                    <button 
                      key={idx}
                      onClick={() => handleSend(chip)}
                      className="flex items-center gap-1.5 h-[38px] px-4 rounded-full bg-white border border-slate-200 text-slate-600 text-[14px] font-medium hover:border-primary/50 hover:text-sky-600 transition-colors shadow-sm"
                    >
                      {chip} <ArrowRight size={14} className="opacity-50" />
                    </button>
                  ))}
                  {(() => {
                    const lastContent = messages[messages.length - 1]?.content || "";
                    const specMatch = lastContent.match(/"speciality"\s*:\s*"([^"]+)"/i);
                    const inferredSpecialty =
                      specMatch?.[1] ||
                      (/heart|chest|cardio|হৃদ/i.test(lastContent)
                        ? "Cardiology"
                        : /sugar|diabet|thyroid|ডায়াবেটিস/i.test(lastContent)
                          ? "Endocrinology"
                          : /kidney|urine|কিডনি/i.test(lastContent)
                            ? "Nephrology"
                            : /skin|rash|ত্বক/i.test(lastContent)
                              ? "Dermatology"
                              : "General Medicine");
                    return (
                      <>
                        <Link
                          href={`/doctors?specialty=${encodeURIComponent(inferredSpecialty)}`}
                          className="flex items-center gap-1.5 h-[38px] px-4 rounded-full bg-sky-600 hover:bg-sky-700 text-white text-[13px] font-bold transition-colors shadow-sm"
                        >
                          <Stethoscope size={14} /> কোন ডাক্তার দেখাবেন ({inferredSpecialty})
                        </Link>
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch("/api/integrations/v1/sync", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                channel: "widget",
                                clinicSlug: "oxpecker-flagship-hospital",
                                patient: {
                                  mrn: "HP-2026-8841",
                                  name: user?.name || "Rahim Uddin",
                                  phone: user?.phone || "+8801711000000",
                                },
                                labReport: {
                                  name: `Symptom Check (${inferredSpecialty})`,
                                  type: "Symptom Assistant Summary",
                                  facilityName: "Oxpecker AI Bengali Assistant",
                                  doctorName: inferredSpecialty,
                                  summary: lastContent.slice(0, 320),
                                  status: "Reviewed",
                                },
                              }),
                            }).catch(() => {});
                          }}
                          className="flex items-center gap-1.5 h-[38px] px-4 rounded-full bg-teal-50 border border-teal-200 text-teal-800 hover:bg-teal-100 text-[13px] font-bold transition-colors cursor-pointer"
                        >
                          <ShieldCheck size={14} /> Health ID-তে সংরক্ষণ করুন
                        </button>
                      </>
                    );
                  })()}
                </motion.div>
              )}
              
              <div ref={messagesEndRef} className="h-4" />
            </div>
          )}
        </div>
      </div>

      {/* Input Area */}
      <ChatInput 
        onSend={(t) => handleSend(t)} 
        onFileUpload={handleFileUpload}
        selectedMode={selectedMode} 
        onSelectMode={setSelectedMode}
        voiceCallEnabled={voiceEnabled}
        onStartVoiceCall={() => setVoiceOpen(true)}
      />

      {/* Voice call screen (flag-gated mount) */}
      {voiceEnabled && (
        <VoiceCallScreen
          open={voiceOpen}
          onClose={() => setVoiceOpen(false)}
          onBookingComplete={(slip) => setVoiceSlip(slip)}
        />
      )}

      {/* Appointment slip shown on the chat screen after a voice booking */}
      <AnimatePresence>
        {voiceSlip && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="absolute bottom-24 left-4 right-4 sm:left-auto sm:right-6 sm:w-[380px] z-50 bg-white border-2 border-green-600 rounded-2xl shadow-2xl p-5"
          >
            <p className="text-lg font-black text-green-700">বুকিং হয়ে গেছে ✓</p>
            <div className="mt-2 space-y-1 text-[16px] font-semibold text-slate-800">
              <p>ডাক্তার: {voiceSlip.doctorName} ({voiceSlip.speciality})</p>
              <p>{voiceSlip.hospital}, {voiceSlip.location}</p>
              <p>সময়: {voiceSlip.slotPublished ? voiceSlip.slotLabel : "ক্লিনিক থেকে ফোনে নিশ্চিত করা হবে"}</p>
              <p>ফি: {voiceSlip.fee} টাকা · বুকিং নম্বর: {voiceSlip.reference}</p>
            </div>
            <div className="mt-4 flex gap-2">
              <Link
                href={`/voice-slip/${voiceSlip.appointmentId}`}
                target="_blank"
                className="flex-1 text-center bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 rounded-xl transition-colors"
              >
                স্লিপ প্রিন্ট করুন
              </Link>
              <button
                type="button"
                onClick={() => setVoiceSlip(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-600 transition-colors"
              >
                বন্ধ
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<MedicalLoader fullScreen text="Loading Chat" />}>
      <ChatContent />
    </Suspense>
  );
}
