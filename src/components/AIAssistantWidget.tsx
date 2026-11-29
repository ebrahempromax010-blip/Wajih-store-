import React, { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Bot,
  Check,
  Cloud,
  ExternalLink,
  RotateCcw,
  Send,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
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
  onAddToCart: (product: Product) => void;
  onOpenProduct: (product: Product) => void;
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
  const [alertPhones, setAlertPhones] = useState<Record<string, string>>({});
  const [savedAlertPhones, setSavedAlertPhones] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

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

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    onAppendMessage(userMsg);
    setInput('');
    setIsTyping(true);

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
        await new Promise((r) => setTimeout(r, 120));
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

      const trackingCodeMatch = trimmed.match(/\b(WG-[A-Z0-9-]{4,16})\b/i);
      const matchedOrder = trackingCodeMatch
        ? orders.find((o) => o.trackingCode.toUpperCase() === trackingCodeMatch[1].toUpperCase())
        : undefined;

      // Server-side Gemini + Google Search Grounding + 10,550 KB + Full App Context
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
            condition: p.condition,
            price: p.price,
            specs: p.specs,
            hasTax: p.hasTax,
            taxAmount: p.taxAmount,
            taxInstallmentMonths: p.taxInstallmentMonths,
            taxNotes: p.taxNotes,
          })),
      };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: followUp.enrichedQuery,
          history: messages.slice(-10).map((m) => ({ sender: m.sender, text: m.text })),
          sessionMemory: updatedMemory,
          intentHint: localResult.intent,
          unavailableModel: localResult.unavailableRequestedModel,
          suppressStoreProducts: localResult.suppressStoreProducts,
          storeContext: safeStoreContext,
        }),
      });
      const data = await res.json();
      const serverMetadata = data.metadata || {};
      const finalUnavailableModel =
        localResult.unavailableRequestedModel || serverMetadata.unavailableModel;
      const alertId = await registerUnavailableAlertIfNeeded(finalUnavailableModel);

      const mergedMetadata = {
        ...serverMetadata,
        priceReferences:
          localResult.priceReferences && localResult.priceReferences.length > 0
            ? localResult.priceReferences
            : serverMetadata.priceReferences,
        unavailableModel: finalUnavailableModel,
        stockAlertAutoSubscribed: Boolean(alertId),
        stockAlertId: alertId,
        suppressStoreProducts: localResult.suppressStoreProducts,
        interactiveOptions:
          localResult.interactiveOptions && localResult.interactiveOptions.length > 0
            ? localResult.interactiveOptions
            : serverMetadata.interactiveOptions,
        needsDiscoveryDomain:
          localResult.needsDiscoveryDomain || serverMetadata.needsDiscoveryDomain,
      };
      const nonGeminiText =
        localResult.text ||
        data.reply ||
        'تحت أمرك يا فندم! أنا "جيفي" معاك، قولي سؤالك أو اسم الموبايل اللي بتدور عليه وأنا أساعدك فوراً ❤️📱';

      const allowCards =
        !localResult.suppressStoreProducts &&
        localResult.suggestedProducts &&
        localResult.suggestedProducts.length > 0;

      onAppendMessage({
        id: `a-${Date.now()}`,
        sender: 'ai',
        text: data.source === 'gemini' && data.reply ? data.reply : nonGeminiText,
        timestamp: new Date().toISOString(),
        suggestedProducts: allowCards ? localResult.suggestedProducts : undefined,
        metadata: mergedMetadata,
      });
    } catch {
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

  return (
    <>
      {/* Floating AI Assistant Trigger */}
      <button
        type="button"
        onClick={onToggle}
        className="fixed bottom-24 md:bottom-5 start-3 md:start-5 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#111317] px-3.5 py-2 text-xs font-extrabold text-[#FFCC00] shadow-xl ring-2 ring-[#FFCC00] transition hover:scale-105"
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
            className="flex h-[85vh] sm:h-[650px] w-full sm:max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between bg-[#111317] px-4 py-3.5 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFCC00] text-[#111317]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold truncate">
                    {lang === 'ar' ? 'جيفي — مساعد G Store / وجيه ستور' : 'Givy — G Store Smart AI'}
                  </h2>
                  <p className="text-[11px] text-[#FFCC00] flex items-center gap-1 truncate">
                    <Cloud className="h-3 w-3 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? `Gemini + بحث جوجل + 106K+ سؤال مصري (${knowledgeBase.length} سحابي)`
                        : `Gemini + Google Search + Cloud (${cloudSyncStatus.state})`}
                    </span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                {onResetConversation && (
                  <button
                    type="button"
                    onClick={onResetConversation}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
                    aria-label={lang === 'ar' ? 'بدء محادثة جديدة' : 'New chat'}
                    title={lang === 'ar' ? 'محادثة جديدة' : 'New chat'}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggle}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/10"
                  aria-label={lang === 'ar' ? 'إغلاق المساعد الذكي' : 'Close AI chat'}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {restoredMemoryNotice && (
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

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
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
                            onClick={() => onAddToCart(sp)}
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
              {isTyping && (
                <div className="text-xs opacity-60 px-2">
                  {lang === 'ar'
                    ? 'جيفي بيفكر ويبحث في المصادر...'
                    : 'Givy is thinking & searching sources...'}
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="flex items-center gap-2 border-t p-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'اسأل جيفي بأي لغة أو صيغة، أو عن نزول أي موبايل، أو هزر معاه...'
                    : 'Ask Givy anything in any language...'
                }
                aria-label={lang === 'ar' ? 'اكتب رسالتك لمساعد جيفي' : 'Type message to Givy AI'}
                className="h-11 flex-1 rounded-xl border px-3 text-sm outline-none focus:border-[#FFCC00]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              />
              <button
                type="submit"
                disabled={!input.trim() || isTyping}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFCC00] text-[#111317] disabled:opacity-50"
                aria-label={lang === 'ar' ? 'إرسال' : 'Send'}
              >
                <Send className="h-4.5 w-4.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
