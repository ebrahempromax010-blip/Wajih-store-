import React, { useEffect, useRef, useState } from 'react';
import { Bot, Cloud, Send, ShoppingCart, Sparkles, X } from 'lucide-react';
import type {
  AiKnowledgeItem,
  ChatMessage,
  CloudSyncStatus,
  Language,
  Product,
  StoreSettings,
} from '../types/store';
import { findBestKnowledgeMatches, processCustomerMessage } from '../utils/aiAssistant';
import { formatEGP } from '../utils/storeLogic';

interface AIAssistantWidgetProps {
  isOpen: boolean;
  onToggle: () => void;
  messages: ChatMessage[];
  onAppendMessage: (msg: ChatMessage) => void;
  products: Product[];
  deletedProductsHistory: Product[];
  knowledgeBase: AiKnowledgeItem[];
  cloudSyncStatus: CloudSyncStatus;
  settings: StoreSettings;
  lang: Language;
  onSaveBugReport: (reportText: string) => Promise<void> | void;
  onAddToCart: (product: Product) => void;
  onOpenProduct: (product: Product) => void;
}

export const AIAssistantWidget: React.FC<AIAssistantWidgetProps> = ({
  isOpen,
  onToggle,
  messages,
  onAppendMessage,
  products,
  deletedProductsHistory,
  knowledgeBase,
  cloudSyncStatus,
  settings,
  lang,
  onSaveBugReport,
  onAddToCart,
  onOpenProduct,
}) => {
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isTyping) return;

    onAppendMessage({
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    });
    setInput('');
    setIsTyping(true);

    let localResult: ReturnType<typeof processCustomerMessage> | null = null;
    try {
      localResult = processCustomerMessage(trimmed, {
        products,
        deletedProductsHistory,
        settings,
        knowledgeBase,
      });

      if (localResult.matchedByKnowledgeBase) {
        // Slight warm human typing pause
        await new Promise((r) => setTimeout(r, 180));
        onAppendMessage({
          id: `a-${Date.now()}`,
          sender: 'ai',
          text: localResult.text,
          timestamp: new Date().toISOString(),
          suggestedProducts: localResult.suggestedProducts,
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

      const topKbMatches = findBestKnowledgeMatches(trimmed, knowledgeBase)
        .slice(0, 6)
        .map((m) => ({ q: m.item.question, a: m.item.answer }));

      // Server-side Gemini call strictly isolated from Admin PIN/secrets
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
        products: products.slice(0, 50).map((p) => ({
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
          message: trimmed,
          storeContext: safeStoreContext,
        }),
      });
      const data = await res.json();
      const combinedFallback = localResult.text
        ? `${localResult.text}\n\n${data.reply || ''}`.trim()
        : data.reply ||
          'تحت أمرك يا فندم! أنا "جيفي" معاك، قولي اسم الموبايل اللي بتسأل عليه أو ميزانيتك وأنا أساعدك فوراً ❤️📱';
      onAppendMessage({
        id: `a-${Date.now()}`,
        sender: 'ai',
        text: data.source === 'gemini' && data.reply ? data.reply : combinedFallback,
        timestamp: new Date().toISOString(),
        suggestedProducts: localResult.suggestedProducts,
      });
    } catch {
      onAppendMessage({
        id: `a-${Date.now()}`,
        sender: 'ai',
        text:
          localResult?.text ||
          'أنا معاك يا فندم! قولي اسم الموبايل أو ميزانيتك كام وأنا هفحصلك المخزون والضريبة حالاً ❤️📱',
        timestamp: new Date().toISOString(),
        suggestedProducts: localResult?.suggestedProducts,
      });
    } finally {
      setIsTyping(false);
    }
  };

  const quickPrompts =
    lang === 'ar'
      ? [
          'انت عامل ايه؟',
          'انت زعلان فشغلك ده؟',
          'أحسن موبايل بـ 20000 جنيه؟',
          'هل الموبايلات عليها ضريبة في مصر؟',
          'التطبيق مهنج عندي',
        ]
      : [
          'Who are you?',
          'Best phone around 20,000 EGP?',
          'Are phones taxed in Egypt?',
          'Store address & hours?',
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
          {lang === 'ar' ? 'جيفي · مساعد وجيه' : 'Jeevy · Wageeh AI'}
        </span>
      </button>

      {/* AI Chat Drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-start bg-black/60 p-0 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'محادثة جيفي مساعد وجيه الذكي' : 'Wageeh AI Chat'}
        >
          <div
            className="flex h-[85vh] sm:h-[640px] w-full sm:max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border shadow-2xl"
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
                    {lang === 'ar' ? 'جيفي — مساعد وجيه الذكي' : 'Jeevy — Wageeh Assistant'}
                  </h2>
                  <p className="text-[11px] text-[#FFCC00] flex items-center gap-1 truncate">
                    <Cloud className="h-3 w-3 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? `${knowledgeBase.length} سؤال متزامن سحابياً · رد بشري 24/7`
                        : `${knowledgeBase.length} Cloud Q&As · ${cloudSyncStatus.state}`}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggle}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/10"
                aria-label={lang === 'ar' ? 'إغلاق المساعد الذكي' : 'Close AI chat'}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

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
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-line ${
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
                    {m.text}
                  </div>

                  {m.suggestedProducts && m.suggestedProducts.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 w-full max-w-[88%]">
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
                  {lang === 'ar' ? 'جيفي بيكتبلك...' : 'Jeevy is typing...'}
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
                  lang === 'ar' ? 'اسأل جيفي عن أي موبايل، ضريبة، أو هزر معاه...' : 'Ask Jeevy anything...'
                }
                aria-label={lang === 'ar' ? 'اكتب رسالتك لمساعد وجيه' : 'Type message to Wageeh AI'}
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
