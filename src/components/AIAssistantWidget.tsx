import React, { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Bot,
  Check,
  ChevronUp,
  Cloud,
  ExternalLink,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AiKnowledgeItem,
  CartItem,
  ChatMessage,
  CloudSyncStatus,
  Language,
  Order,
  Product,
  StockAlertSubscription,
  StoreSettings,
  TickerNewsItem,
} from '../types/store';
import type {
  AppModuleId,
  GivyIntent,
  IncidentReport,
  ModuleHealthInfo,
  SessionMemoryState,
} from '../types/givy';
import { findBestKnowledgeMatches, processCustomerMessage } from '../utils/aiAssistant';
import {
  resolveFollowUpWithMemory,
  updateMemoryFromTurn,
} from '../utils/conversationMemory';
import { runSafeRecoverySequence } from '../utils/selfRecovery';
import { formatEGP } from '../utils/storeLogic';
import { MAIN_DISCOVERY_OPTIONS, detectNeedsDiscoveryPrompt } from '../utils/needsDiscovery';
import { searchEgyptian100kCorpus } from '../data/egyptian100kCorpus';

interface AIAssistantWidgetProps {
  isOpen: boolean;
  onToggle: () => void;
  messages: ChatMessage[];
  onAppendMessage: (msg: ChatMessage) => void;
  onResetConversation?: () => void;
  sessionMemory: SessionMemoryState;
  onUpdateSessionMemory: (next: SessionMemoryState) => void;
  restoredMemoryNotice?: boolean;
  moduleHealth: Record<AppModuleId, ModuleHealthInfo>;
  onUpdateModuleHealth: (next: Record<AppModuleId, ModuleHealthInfo>) => void;
  onRecordIncident: (incident: IncidentReport) => Promise<void> | void;
  onVerifyCloudSync: () => Promise<{ ok: boolean; message: string }>;
  isOnline: boolean;
  products: Product[];
  deletedProductsHistory: Product[];
  knowledgeBase: AiKnowledgeItem[];
  cloudSyncStatus: CloudSyncStatus;
  settings: StoreSettings;
  lang: Language;
  cartItems?: CartItem[];
  orders?: Order[];
  tickerNews?: TickerNewsItem[];
  stockAlerts?: StockAlertSubscription[];
  onAutoSubscribeStockAlert?: (modelTitle: string, phone?: string) => Promise<StockAlertSubscription>;
  onSaveBugReport: (reportText: string) => Promise<void> | void;
  onAddToCart: (product: Product, selectedColor?: string) => void;
  onOpenProduct: (product: Product) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[*_`~#>]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const AIAssistantWidget: React.FC<AIAssistantWidgetProps> = ({
  isOpen,
  onToggle,
  messages,
  onAppendMessage,
  onResetConversation,
  sessionMemory,
  onUpdateSessionMemory,
  restoredMemoryNotice,
  moduleHealth,
  onUpdateModuleHealth,
  onRecordIncident,
  onVerifyCloudSync,
  isOnline,
  products,
  deletedProductsHistory,
  knowledgeBase,
  cloudSyncStatus,
  settings,
  lang,
  cartItems = [],
  orders = [],
  tickerNews = [],
  stockAlerts = [],
  onAutoSubscribeStockAlert,
  onSaveBugReport,
  onAddToCart,
  onOpenProduct,
}) => {
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [showAllMessages, setShowAllMessages] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [healingBanner, setHealingBanner] = useState<string | null>(null);
  const [alertPhones, setAlertPhones] = useState<Record<string, string>>({});
  const [savedAlertPhones, setSavedAlertPhones] = useState<Record<string, boolean>>({});

  const bottomRef = useRef<HTMLDivElement>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const stopSpeechOutput = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore browser synthesis errors
      }
    }
    setSpeakingMsgId(null);
  };

  const stopVoiceInput = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else {
      stopSpeechOutput();
      stopVoiceInput();
    }
  }, [messages, streamingText, isOpen]);

  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      stopSpeechOutput();
      stopVoiceInput();
    };
  }, []);

  const handleToggleSpeak = (msgId: string, rawText: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceNotice(
        lang === 'ar'
          ? 'قراءة الصوت غير مدعومة في هذا المتصفح، يمكنك استخدام المتصفح الحديث لتفعيل النطق.'
          : 'Speech synthesis is unavailable in this browser.'
      );
      setTimeout(() => setVoiceNotice(null), 3500);
      return;
    }

    if (speakingMsgId === msgId) {
      stopSpeechOutput();
      return;
    }

    stopSpeechOutput();
    const clean = cleanSpeechText(rawText);
    if (!clean) return;

    try {
      const utterance = new SpeechSynthesisUtterance(clean);
      const hasArabic = /[\u0600-\u06FF]/.test(clean);
      utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
      utterance.rate = 1.03;
      utterance.pitch = 1.0;
      utterance.onend = () => setSpeakingMsgId(null);
      utterance.onerror = () => setSpeakingMsgId(null);
      setSpeakingMsgId(msgId);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeakingMsgId(null);
    }
  };

  const handleToggleMic = async () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }

    if (typeof window === 'undefined') return;
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setVoiceNotice(
        lang === 'ar'
          ? 'التعرف الصوتي بالمايك متاح في Chrome / Edge أو متصفح الهاتف الحديث.'
          : 'Voice dictation requires Chrome/Edge speech support.'
      );
      setTimeout(() => setVoiceNotice(null), 3500);
      return;
    }

    stopSpeechOutput();
    setVoiceNotice(null);

    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStream.getTracks().forEach((track) => track.stop());
      } catch {
        setVoiceNotice(
          lang === 'ar'
            ? 'يرجى السماح بإذن الميكروفون من إعدادات المتصفح للتحدث مع جيفي.'
            : 'Please allow microphone permission to speak with Giffy.'
        );
        setTimeout(() => setVoiceNotice(null), 3500);
        return;
      }
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onresult = (ev) => {
        let collected = '';
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          if (item?.[0]?.transcript) {
            collected += item[0].transcript + ' ';
          }
        }
        if (collected.trim()) {
          setInput(collected.trim());
        }
      };

      rec.onerror = (ev) => {
        setIsListening(false);
        recognitionRef.current = null;
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          setVoiceNotice(
            lang === 'ar'
              ? 'يرجى السماح بإذن الميكروفون من إعدادات المتصفح للتحدث مع جيفي.'
              : 'Please allow microphone permission to speak with Giffy.'
          );
          setTimeout(() => setVoiceNotice(null), 3500);
        }
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
    }
  };

  const handleActivateSelfHeal = async () => {
    streamAbortRef.current?.abort();
    stopSpeechOutput();
    stopVoiceInput();
    setIsTyping(false);
    setStreamingText('');
    onResetConversation?.();
    setHealingBanner(
      lang === 'ar' ? 'جاري تنشيط نواة جيفي وإعادة ربط السحابة...' : 'Reactivating Giffy core...'
    );

    try {
      const res = await fetch('/api/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleId: 'gemini_api' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.modules)) {
          const updated: Record<AppModuleId, ModuleHealthInfo> = { ...moduleHealth };
          for (const mod of data.modules as ModuleHealthInfo[]) {
            updated[mod.id] = mod;
          }
          onUpdateModuleHealth(updated);
        }
      }
    } catch {
      // client state reset is already applied cleanly
    }

    setHealingBanner(
      lang === 'ar'
        ? '✓ تم تنشيط جيفي ومسح الجلسة بنجاح — جاهز لخدمتك بأعلى سرعة!'
        : '✓ Giffy AI reactivated & session refreshed!'
    );
    setTimeout(() => setHealingBanner(null), 3200);
  };

  const registerUnavailableAlertIfNeeded = async (modelName?: string) => {
    if (!modelName || !onAutoSubscribeStockAlert) return undefined;
    try {
      const sub = await onAutoSubscribeStockAlert(modelName);
      return sub.id;
    } catch {
      return undefined;
    }
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isTyping) return;

    stopVoiceInput();

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    onAppendMessage(userMsg);
    setInput('');
    setIsTyping(true);
    setStreamingText('');

    const followUp = resolveFollowUpWithMemory(trimmed, sessionMemory);
    const updatedMemory = updateMemoryFromTurn(sessionMemory, followUp.enrichedQuery);
    onUpdateSessionMemory(updatedMemory);

    let localResult: ReturnType<typeof processCustomerMessage> | null = null;
    try {
      localResult = processCustomerMessage(followUp.enrichedQuery, {
        products,
        deletedProductsHistory,
        settings,
        knowledgeBase,
        cartItems,
        orders,
        tickerNews,
        stockAlerts,
      });

      // Automatic Self-Recovery Flow when user reports app trouble
      if (localResult.detectedProblemModule) {
        const recovery = await runSafeRecoverySequence({
          moduleId: localResult.detectedProblemModule,
          userPrompt: trimmed,
          currentHealth: moduleHealth,
          isOnline,
          catalogCount: products.length,
          kbCount: knowledgeBase.length,
          onUpdateHealth: onUpdateModuleHealth,
          probeBackend: async () => {
            const t0 = Date.now();
            const r = await fetch('/api/health/modules');
            return { ok: r.ok, latencyMs: Date.now() - t0 };
          },
          resyncCloud: async () => {
            const res = await onVerifyCloudSync();
            return { ok: res.ok };
          },
        });
        void onRecordIncident(recovery.incidentReport);
        if (localResult.shouldSaveReport && localResult.reportMessage) {
          void onSaveBugReport(localResult.reportMessage);
        }
        onAppendMessage({
          id: `a-${Date.now()}`,
          sender: 'ai',
          text: recovery.userMessageAr,
          timestamp: new Date().toISOString(),
          metadata: {
            intent: 'app_problem_recovery',
            sentiment: localResult.sentiment,
            recoveryTriggered: true,
            verificationTimestamp: new Date().toISOString(),
          },
        });
        setIsTyping(false);
        return;
      }

      if (localResult.matchedByKnowledgeBase) {
        await new Promise((r) => setTimeout(r, 90));
        const alertId = await registerUnavailableAlertIfNeeded(
          localResult.unavailableRequestedModel
        );
        const allowCards =
          !localResult.suppressStoreProducts &&
          localResult.suggestedProducts &&
          localResult.suggestedProducts.length > 0;
        onAppendMessage({
          id: `a-${Date.now()}`,
          sender: 'ai',
          text: localResult.text,
          timestamp: new Date().toISOString(),
          suggestedProducts: allowCards ? localResult.suggestedProducts : undefined,
          metadata: {
            intent: localResult.intent || 'store_catalog_price',
            sentiment: localResult.sentiment,
            priceReferences: localResult.priceReferences,
            verificationTimestamp: new Date().toISOString(),
            unavailableModel: localResult.unavailableRequestedModel,
            stockAlertAutoSubscribed: Boolean(alertId),
            stockAlertId: alertId,
            suppressStoreProducts: localResult.suppressStoreProducts,
            interactiveOptions: localResult.interactiveOptions,
            needsDiscoveryDomain: localResult.needsDiscoveryDomain,
          },
        });
        if (localResult.shouldSaveReport && localResult.reportMessage) {
          void onSaveBugReport(localResult.reportMessage);
        }
        setIsTyping(false);
        return;
      }

      if (localResult.shouldSaveReport && localResult.reportMessage) {
        void onSaveBugReport(localResult.reportMessage);
      }

      const topKbMatches = findBestKnowledgeMatches(followUp.enrichedQuery, knowledgeBase)
        .slice(0, 6)
        .map((m) => ({ q: m.item.question, a: m.item.answer }));

      const trackingCodeMatch = trimmed.match(/\b(W[MG]-[A-Z0-9-]{3,16})\b/i);
      const matchedOrder = trackingCodeMatch
        ? orders.find((o) => o.trackingCode.toUpperCase() === trackingCodeMatch[1].toUpperCase())
        : undefined;

      const safeStoreContext = {
        storeName: settings.storeName,
        address: settings.address,
        mapsUrl: settings.mapsUrl,
        openingHour: settings.openingHour,
        closingHour: settings.closingHour,
        ordersWhatsApp: settings.ordersWhatsApp,
        generalWhatsApp: settings.generalWhatsApp,
        topKnowledgeMatches: topKbMatches,
        partialLocalReplies: localResult.partialReplies,
        unmatchedQuestions: localResult.unmatchedQuestions,
        tickerNews: tickerNews.slice(0, 8).map((tn) => ({
          brand: tn.brand,
          title: tn.title,
          expectedPrice: tn.expectedPrice,
          badgeText: tn.badgeText,
        })),
        cartSummary: cartItems.map((ci) => ({
          name: ci.product.name,
          quantity: ci.quantity,
          selectedColor: ci.selectedColor,
          price: ci.product.price,
        })),
        matchedOrderStatus: matchedOrder
          ? {
              trackingCode: matchedOrder.trackingCode,
              status: matchedOrder.status,
              total: matchedOrder.total,
              governorate: matchedOrder.governorate,
            }
          : undefined,
        products: products
          .filter((p) => p.inStock !== false)
          .slice(0, 50)
          .map((p) => ({
            name: p.name,
            brand: p.brand,
            model: p.model,
            condition: p.condition,
            price: p.price,
            colors: p.colors,
            specs: p.specs,
            hasTax: p.hasTax,
            taxAmount: p.taxAmount,
            taxInstallmentMonths: p.taxInstallmentMonths,
            taxNotes: p.taxNotes,
          })),
      };

      const controller = new AbortController();
      streamAbortRef.current = controller;
      const timeoutHandle = setTimeout(() => controller.abort(), 9_000);

      const res = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: followUp.enrichedQuery,
          history: messages.slice(-8).map((m) => ({ sender: m.sender, text: m.text })),
          sessionMemory: updatedMemory,
          intentHint: localResult.intent,
          unavailableModel: localResult.unavailableRequestedModel,
          suppressStoreProducts: localResult.suppressStoreProducts,
          storeContext: safeStoreContext,
        }),
      });

      if (!res.ok) {
        clearTimeout(timeoutHandle);
        throw new Error(`HTTP_${res.status}`);
      }

      let finalReply = '';
      let finalSource = 'hybrid_kb_fallback';
      let serverMetadata: Record<string, unknown> = {};

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr) as {
                type?: string;
                text?: string;
                reply?: string;
                source?: string;
                metadata?: Record<string, unknown>;
              };
              if (evt.type === 'delta' && evt.text) {
                accumulated += evt.text;
                setStreamingText(accumulated);
              } else if (evt.type === 'done') {
                finalReply = evt.reply || accumulated;
                finalSource = evt.source || 'gemini';
                serverMetadata = evt.metadata || {};
              }
            } catch {
              // skip malformed partial frame
            }
          }
        }
        if (!finalReply && accumulated) {
          finalReply = accumulated;
        }
      } else {
        const data = (await res.json()) as {
          reply?: string;
          source?: string;
          metadata?: Record<string, unknown>;
        };
        finalReply = data.reply || '';
        finalSource = data.source || 'hybrid_kb_fallback';
        serverMetadata = data.metadata || {};
      }

      clearTimeout(timeoutHandle);
      streamAbortRef.current = null;
      setStreamingText('');

      const finalUnavailableModel =
        localResult.unavailableRequestedModel ||
        (serverMetadata.unavailableModel as string | undefined);
      const alertId = await registerUnavailableAlertIfNeeded(finalUnavailableModel);

      const baseServerMeta = serverMetadata as unknown as Partial<
        NonNullable<ChatMessage['metadata']>
      >;
      const mergedMetadata: ChatMessage['metadata'] = {
        ...baseServerMeta,
        intent:
          baseServerMeta.intent ||
          localResult.intent ||
          'general_knowledge',
        priceReferences:
          localResult.priceReferences && localResult.priceReferences.length > 0
            ? localResult.priceReferences
            : baseServerMeta.priceReferences,
        unavailableModel: finalUnavailableModel,
        stockAlertAutoSubscribed: Boolean(alertId),
        stockAlertId: alertId,
        suppressStoreProducts: localResult.suppressStoreProducts,
        interactiveOptions:
          localResult.interactiveOptions && localResult.interactiveOptions.length > 0
            ? localResult.interactiveOptions
            : baseServerMeta.interactiveOptions,
        needsDiscoveryDomain:
          localResult.needsDiscoveryDomain ||
          baseServerMeta.needsDiscoveryDomain,
      };

      const nonGeminiText =
        localResult.text ||
        finalReply ||
        'تحت أمرك يا فندم! أنا "جيفي" معاك، قولي سؤالك أو اسم الموبايل اللي بتدور عليه وأنا أساعدك فوراً ❤️📱';

      const allowCards =
        !localResult.suppressStoreProducts &&
        localResult.suggestedProducts &&
        localResult.suggestedProducts.length > 0;

      onAppendMessage({
        id: `a-${Date.now()}`,
        sender: 'ai',
        text: finalSource === 'gemini' && finalReply ? finalReply : nonGeminiText,
        timestamp: new Date().toISOString(),
        suggestedProducts: allowCards ? localResult.suggestedProducts : undefined,
        metadata: mergedMetadata,
      });
    } catch {
      streamAbortRef.current = null;
      setStreamingText('');
      const alertId = await registerUnavailableAlertIfNeeded(
        localResult?.unavailableRequestedModel
      );
      const discoveryFallback = detectNeedsDiscoveryPrompt(followUp.enrichedQuery, products);
      const corpusFallback = searchEgyptian100kCorpus(followUp.enrichedQuery, 1)[0]?.record;
      const cleanFallbackText =
        localResult?.text ||
        discoveryFallback?.reply ||
        corpusFallback?.a ||
        'أهلاً بيك يا غالي في وجيه ستور! 🌟 عشان أساعدك بأفضل شكل ممكن، قولي **أنت محتاج إيه بالظبط وبتفاصيل أكتر** (للشغل ولا اللعب ولا البرمجة ولا المونتاج ولا استفسار عام)؟ 👇';

      onAppendMessage({
        id: `a-${Date.now()}`,
        sender: 'ai',
        text: cleanFallbackText,
        timestamp: new Date().toISOString(),
        suggestedProducts:
          discoveryFallback && !discoveryFallback.suppressStoreProducts
            ? discoveryFallback.suggestedProducts
            : !localResult?.suppressStoreProducts
              ? localResult?.suggestedProducts
              : undefined,
        metadata: {
          intent: localResult?.intent || 'clarification_needed',
          unavailableModel: localResult?.unavailableRequestedModel,
          stockAlertAutoSubscribed: Boolean(alertId),
          stockAlertId: alertId,
          interactiveOptions:
            localResult?.interactiveOptions ||
            discoveryFallback?.interactiveOptions ||
            MAIN_DISCOVERY_OPTIONS,
          needsDiscoveryDomain:
            localResult?.needsDiscoveryDomain || discoveryFallback?.domain,
        },
      });
    } finally {
      setIsTyping(false);
    }
  };

  const quickPrompts =
    lang === 'ar'
      ? [
          'عايز أشتري موبايل ومحتار',
          'هل أنت زعلان؟',
          'iPhone 18 هينزل إمتى؟',
          'مواصفات vivo X300 Pro',
          'قارن S25 Ultra و iPhone 16 Pro Max',
          'أخبار تحديثات شركات الموبايلات',
        ]
      : [
          'Help me choose a phone',
          'When will iPhone 18 launch?',
          'Compare S25 Ultra vs iPhone 16 Pro Max',
          'vivo X300 Pro specs & external price',
        ];

  const hiddenCount = Math.max(0, messages.length - 20);
  const visibleMessages = showAllMessages ? messages : messages.slice(-20);

  return (
    <>
      {/* Floating AI Assistant Trigger */}
      <button
        type="button"
        onClick={onToggle}
        data-testid="open-giffy-ai-btn"
        className="fixed bottom-24 md:bottom-5 start-3 md:start-5 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#111317] px-3.5 py-2 text-xs font-extrabold text-[#FFCC00] shadow-xl ring-2 ring-[#FFCC00] transition hover:scale-105 whitespace-nowrap shrink-0"
        aria-label={lang === 'ar' ? 'فتح مساعد وجيه الذكي (جيفي)' : 'Open Wageeh Smart Assistant'}
      >
        <Bot className="h-5 w-5 shrink-0" />
        <span className="hidden sm:inline">
          {lang === 'ar' ? 'جيفي · مساعد G Store' : 'Givy · G Store AI'}
        </span>
      </button>

      {/* AI Chat Drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-start bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'محادثة جيفي مساعد G Store الذكي' : 'Givy AI Chat'}
        >
          <div
            className="flex h-[88vh] sm:h-[660px] w-full sm:max-w-[480px] flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {/* Genius 3D Glassmorphic Orbital Header */}
            <div className="relative overflow-hidden bg-gradient-to-l from-[#111317] via-[#171B24] to-[#0D1117] px-3.5 py-3 text-white border-b border-white/10">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="givy-3d-orb-shell shrink-0" aria-hidden="true">
                    <div className="givy-3d-orb-ring-2" />
                    <div className="givy-3d-orb-ring" />
                    <div className="givy-3d-orb-core">
                      <Sparkles className="h-3.5 w-3.5" />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[13px] font-extrabold truncate flex items-center gap-1.5">
                      <span>{lang === 'ar' ? 'جيفي 3D — وجيه ستور' : 'Giffy 3D — Smart AI'}</span>
                    </h2>
                    <p className="text-[10.5px] text-[#FFCC00] flex items-center gap-1 truncate">
                      <Cloud className="h-3 w-3 shrink-0" />
                      <span>
                        {lang === 'ar'
                          ? `بث فوري · صوت · 106K+ سؤال (${knowledgeBase.length})`
                          : `Live Stream · Voice TTS/STT · Cloud (${cloudSyncStatus.state})`}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleActivateSelfHeal}
                    data-testid="ai-activate-reset-btn"
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#FFCC00]/15 border border-[#FFCC00]/45 px-2.5 text-[11px] font-extrabold text-[#FFCC00] hover:bg-[#FFCC00] hover:text-[#111317] transition whitespace-nowrap"
                    aria-label={lang === 'ar' ? 'تنشيط الذكاء الاصطناعي' : 'Reactivate AI'}
                    title={lang === 'ar' ? 'تنشيط الذكاء الاصطناعي وإعادة الربط' : 'Reset & Activate AI'}
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>{lang === 'ar' ? 'تنشيط الذكاء الاصطناعي' : 'Reset AI'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggle}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10"
                    aria-label={lang === 'ar' ? 'إغلاق المساعد الذكي' : 'Close AI chat'}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>
            </div>

            {healingBanner && (
              <div className="bg-emerald-500/15 px-3 py-1.5 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 border-b border-emerald-500/25">
                {healingBanner}
              </div>
            )}

            {restoredMemoryNotice && !healingBanner && (
              <div className="bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 border-b border-emerald-500/20">
                {lang === 'ar'
                  ? '✓ تم استرجاع ذاكرة محادثتك الأخيرة بأمان من النسخة الاحتياطية.'
                  : '✓ Session conversation memory restored safely.'}
              </div>
            )}

            {/* Quick Prompts */}
            <div
              className="flex gap-1.5 overflow-x-auto border-b px-3 py-2 no-scrollbar"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {quickPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => sendMessage(qp)}
                  className="shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold hover:border-[#FFCC00] whitespace-nowrap"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  {qp}
                </button>
              ))}
            </div>

            {/* Messages (capped at latest 20 active messages to keep DOM crisp & fast) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {hiddenCount > 0 && !showAllMessages && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAllMessages(true)}
                    className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold opacity-80 hover:opacity-100 hover:border-[#FFCC00]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-surface-muted)',
                    }}
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                    <span>
                      {lang === 'ar'
                        ? `عرض ${hiddenCount} رسالة أقدم`
                        : `Show ${hiddenCount} older messages`}
                    </span>
                  </button>
                </div>
              )}

              {visibleMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`relative max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
                      m.sender === 'user'
                        ? 'bg-[#FFCC00] text-[#111317] font-bold'
                        : m.isOrderNotification
                          ? 'border-2 border-[#FFCC00] bg-[#111317] text-white'
                          : 'border'
                    }`}
                    style={
                      m.sender === 'ai' && !m.isOrderNotification
                        ? {
                            backgroundColor: 'var(--bg-surface-muted)',
                            borderColor: 'var(--border-hairline)',
                          }
                        : undefined
                    }
                  >
                    {m.text.split(/(\*\*[^*]+\*\*)/g).map((seg, idx) =>
                      seg.startsWith('**') && seg.endsWith('**') && seg.length > 4 ? (
                        <strong key={idx} className="font-extrabold">
                          {seg.slice(2, -2)}
                        </strong>
                      ) : (
                        <React.Fragment key={idx}>{seg}</React.Fragment>
                      )
                    )}

                    {/* TTS Speaker Toggle on AI Bubbles */}
                    {m.sender === 'ai' && (
                      <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-black/10 dark:border-white/10 pt-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleSpeak(m.id, m.text)}
                          data-testid="ai-tts-btn"
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold transition ${
                            speakingMsgId === m.id
                              ? 'bg-[#FFCC00] text-[#111317]'
                              : 'opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10'
                          }`}
                          aria-label={
                            speakingMsgId === m.id
                              ? lang === 'ar'
                                ? 'إيقاف القراءة الصوتية'
                                : 'Stop speaking'
                              : lang === 'ar'
                                ? 'استمع للرد صوتياً'
                                : 'Read response aloud'
                          }
                        >
                          {speakingMsgId === m.id ? (
                            <>
                              <VolumeX className="h-3 w-3 shrink-0" />
                              <span>{lang === 'ar' ? 'إيقاف الصوت' : 'Stop'}</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3 shrink-0" />
                              <span>{lang === 'ar' ? 'استماع 🔊' : 'Listen 🔊'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive Needs Discovery Options */}
                  {m.sender === 'ai' &&
                    m.metadata?.interactiveOptions &&
                    m.metadata.interactiveOptions.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 max-w-[92%]">
                        {m.metadata.interactiveOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            disabled={isTyping}
                            onClick={() => sendMessage(opt)}
                            className="rounded-xl border border-[#FFCC00]/60 bg-[#FFCC00]/15 px-2.5 py-1.5 text-[11px] font-extrabold text-[#111317] dark:text-[#FFCC00] hover:bg-[#FFCC00] hover:text-[#111317] transition disabled:opacity-50"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}

                  {/* Auto Stock Availability Alert Banner for unavailable products */}
                  {m.sender === 'ai' && m.metadata?.unavailableModel && (
                    <div className="mt-1.5 w-full max-w-[90%] rounded-xl border border-[#FFCC00]/50 bg-[#FFCC00]/10 p-2.5 text-[11px]">
                      <div className="flex items-center gap-1.5 font-extrabold text-[#B58900] dark:text-[#FFCC00]">
                        <BellRing className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? `تم تفعيل إشعار التوفر لـ ${m.metadata.unavailableModel} — ولما يتوفر هنبعتلك فوراً!`
                            : `Stock alert active for ${m.metadata.unavailableModel} — we'll notify you!`}
                        </span>
                      </div>
                      {onAutoSubscribeStockAlert && !savedAlertPhones[m.id] && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const phoneVal = (alertPhones[m.id] || '').trim();
                            if (!phoneVal) return;
                            await onAutoSubscribeStockAlert(m.metadata!.unavailableModel!, phoneVal);
                            setSavedAlertPhones((prev) => ({ ...prev, [m.id]: true }));
                          }}
                          className="mt-2 flex items-center gap-1.5"
                        >
                          <input
                            type="tel"
                            value={alertPhones[m.id] || ''}
                            onChange={(e) =>
                              setAlertPhones((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            placeholder={
                              lang === 'ar' ? 'رقم واتساب إضافي (اختياري)' : 'Optional WhatsApp'
                            }
                            className="h-8 flex-1 rounded-lg border px-2 text-[11px] outline-none focus:border-[#FFCC00]"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              backgroundColor: 'var(--bg-surface)',
                            }}
                          />
                          <button
                            type="submit"
                            className="h-8 rounded-lg bg-[#FFCC00] px-2.5 text-[11px] font-extrabold text-[#111317]"
                          >
                            {lang === 'ar' ? 'حفظ' : 'Save'}
                          </button>
                        </form>
                      )}
                      {savedAlertPhones[m.id] && (
                        <p className="mt-1 flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400">
                          <Check className="h-3 w-3" />
                          <span>
                            {lang === 'ar'
                              ? 'تم ربط رقمك بإشعار التوفر في السحابة ✓'
                              : 'Phone saved to cloud restock alert ✓'}
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Internal vs External Price Badge & Grounding Citations */}
                  {m.sender === 'ai' &&
                    m.metadata?.priceReferences &&
                    m.metadata.priceReferences.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[90%]">
                        {m.metadata.priceReferences.map((pr, idx) => (
                          <span
                            key={`${pr.modelName}-${idx}`}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold border ${
                              pr.sourceKind === 'internal_official'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {pr.sourceKind === 'external_reference' && (
                              <ShieldAlert className="h-3 w-3 shrink-0" />
                            )}
                            <span>
                              {pr.modelName}: {pr.labelAr}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                  {m.sender === 'ai' &&
                    m.metadata?.groundingSources &&
                    m.metadata.groundingSources.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[90%]">
                        {m.metadata.groundingSources.slice(0, 3).map((src, i) => (
                          <a
                            key={`${src.uri}-${i}`}
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold hover:border-[#FFCC00]"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              backgroundColor: 'var(--bg-surface)',
                            }}
                          >
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate max-w-[160px]">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}

                  {m.suggestedProducts && m.suggestedProducts.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 w-full max-w-[90%]">
                      {m.suggestedProducts.map((sp) => (
                        <div
                          key={sp.id}
                          className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenProduct(sp)}
                            className="text-start min-w-0 flex-1"
                          >
                            <p className="font-extrabold truncate">{sp.name}</p>
                            <p className="text-[11px] font-bold text-[#B58900] dark:text-[#FFCC00] font-mono-num">
                              {formatEGP(sp.price, lang)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddToCart(sp, sp.colors?.[0])}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFCC00] text-[#111317]"
                            aria-label={`أضف ${sp.name} للسلة`}
                          >
                            <ShoppingCart className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {/* Progressive Live SSE Streaming Bubble */}
              {streamingText && (
                <div className="flex flex-col items-start" data-testid="ai-streaming-bubble">
                  <div
                    className="max-w-[90%] rounded-2xl border px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line"
                    style={{
                      backgroundColor: 'var(--bg-surface-muted)',
                      borderColor: 'var(--wageeh-gold, #FFCC00)',
                    }}
                  >
                    {streamingText}
                    <span className="inline-block h-3.5 w-1.5 ms-1 align-middle bg-[#FFCC00] animate-pulse" />
                  </div>
                </div>
              )}

              {isTyping && !streamingText && (
                <div className="flex items-center gap-2 text-xs opacity-70 px-2">
                  <span className="inline-block h-2 w-2 rounded-full bg-[#FFCC00] animate-ping" />
                  <span>
                    {lang === 'ar'
                      ? 'جيفي بيفكر ويبحث في المصادر...'
                      : 'Giffy is thinking & streaming live...'}
                  </span>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {voiceNotice && (
              <div className="border-t border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                {voiceNotice}
              </div>
            )}

            {/* Input with Mic STT + Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="flex items-center gap-2 border-t p-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <button
                type="button"
                onClick={handleToggleMic}
                data-testid="ai-mic-btn"
                className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition ${
                  isListening
                    ? 'border-red-500 bg-red-600 text-white shadow-md'
                    : 'hover:border-[#FFCC00]'
                }`}
                style={
                  !isListening
                    ? {
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-muted)',
                      }
                    : undefined
                }
                aria-label={
                  isListening
                    ? lang === 'ar'
                      ? 'إيقاف الميكروفون'
                      : 'Stop voice dictation'
                    : lang === 'ar'
                      ? 'تحدث بالمايكروفون'
                      : 'Voice input'
                }
                title={lang === 'ar' ? 'تحدث مع جيفي بالصوت 🎙️' : 'Speak to Giffy 🎙️'}
              >
                {isListening ? (
                  <div className="flex items-center gap-0.5" aria-hidden="true">
                    <span className="voice-wave-bar" style={{ animationDelay: '0ms' }} />
                    <span className="voice-wave-bar" style={{ animationDelay: '150ms' }} />
                    <span className="voice-wave-bar" style={{ animationDelay: '300ms' }} />
                  </div>
                ) : (
                  <Mic className="h-4.5 w-4.5" />
                )}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isListening
                    ? lang === 'ar'
                      ? 'بتسمعك دلوقتي... اتكلم براحتك 🎙️'
                      : 'Listening... speak now 🎙️'
                    : lang === 'ar'
                      ? 'اسأل جيفي بأي لغة، أو استخدم المايك 🎙️...'
                      : 'Ask Giffy or tap the mic 🎙️...'
                }
                aria-label={lang === 'ar' ? 'اكتب رسالتك لمساعد جيفي' : 'Type message to Giffy AI'}
                className="h-11 flex-1 rounded-xl border px-3 text-sm outline-none focus:border-[#FFCC00]"
                style={{
                  borderColor: isListening ? '#EF4444' : 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              />
              <button
                type="submit"
                disabled={!input.trim() || isTyping}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFCC00] text-[#111317] disabled:opacity-50"
                aria-label={lang === 'ar' ? 'إرسال' : 'Send'}
              >
                {isListening && !input.trim() ? (
                  <MicOff className="h-4.5 w-4.5" />
                ) : (
                  <Send className="h-4.5 w-4.5" />
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
