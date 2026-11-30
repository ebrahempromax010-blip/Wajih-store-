import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cloud,
  Film,
  Image as ImageIcon,
  Lock,
  Package,
  Phone,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  Shield,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiKnowledgeCategory,
  AiKnowledgeItem,
  CloudSyncStatus,
  Language,
  Order,
  OrderStatus,
  Product,
  ProductCondition,
  StockAlertSubscription,
  StoreSettings,
  TickerNewsItem,
  UserReport,
} from '../types/store';
import type {
  AppModuleId,
  GivyKnowledgeRecord,
  IncidentReport,
  KnowledgeReviewStatus,
  ModuleHealthInfo,
} from '../types/givy';
import { formatEGP, getDeliveryMethodLabel, getPaymentMethodLabel } from '../utils/storeLogic';
import { OFFICIAL_LOGO_URL } from '../data/defaultCatalog';
import { DEFAULT_AI_KNOWLEDGE_BASE } from '../data/aiKnowledgeBase';
import {
  PRESET_PRODUCT_COLORS,
  resolveColorHex,
  type ScannedProductResult,
} from '../utils/productScanner';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface AdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  adminPin: string;
  onUpdateAdminPin: (newPin: string) => Promise<void> | void;
  settings: StoreSettings;
  onUpdateSettings: (next: StoreSettings) => Promise<void> | void;
  products: Product[];
  deletedProductsHistory: Product[];
  onSaveProduct: (product: Product) => Promise<void> | void;
  onDeleteProduct: (productId: string) => Promise<void> | void;
  onRestoreProduct: (productId: string) => Promise<void> | void;
  tickerNews: TickerNewsItem[];
  onSaveTickerNews: (next: TickerNewsItem[]) => Promise<void> | void;
  stockAlerts: StockAlertSubscription[];
  orders: Order[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void> | void;
  userReports: UserReport[];
  onResolveReport: (reportId: string) => Promise<void> | void;
  onDeleteReport: (reportId: string) => Promise<void> | void;
  aiKnowledgeBase: AiKnowledgeItem[];
  cloudSyncStatus: CloudSyncStatus;
  onSaveAiKnowledgeBase: (next: AiKnowledgeItem[]) => Promise<void> | void;
  onVerifyCloudSync: () => Promise<{ ok: boolean; message: string }>;
  moduleHealth?: Record<AppModuleId, ModuleHealthInfo>;
  onUpdateModuleHealth?: (next: Record<AppModuleId, ModuleHealthInfo>) => void;
  incidents?: IncidentReport[];
}

type AdminTab =
  | 'identity'
  | 'products'
  | 'news'
  | 'contacts'
  | 'orders'
  | 'reports'
  | 'ai-kb'
  | 'health'
  | 'security';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  isOpen,
  onClose,
  lang,
  adminPin,
  onUpdateAdminPin,
  settings,
  onUpdateSettings,
  products,
  deletedProductsHistory,
  onSaveProduct,
  onDeleteProduct,
  onRestoreProduct,
  tickerNews,
  onSaveTickerNews,
  stockAlerts,
  orders,
  onUpdateOrderStatus,
  userReports,
  onResolveReport,
  onDeleteReport,
  aiKnowledgeBase,
  cloudSyncStatus,
  onSaveAiKnowledgeBase,
  onVerifyCloudSync,
  moduleHealth,
  onUpdateModuleHealth,
  incidents = [],
}) => {
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [activeTab, setActiveTab] = useState<AdminTab>('identity');

  // AI Knowledge Base editor state
  const [kbCategory, setKbCategory] = useState<AiKnowledgeCategory>('greetings');
  const [kbQuestion, setKbQuestion] = useState('');
  const [kbAnswer, setKbAnswer] = useState('');
  const [kbKeywords, setKbKeywords] = useState('');
  const [kbEditingId, setKbEditingId] = useState<string | null>(null);
  const [kbSearch, setKbSearch] = useState('');
  const [kbFilterCat, setKbFilterCat] = useState<'all' | AiKnowledgeCategory>('all');
  const [kbSyncLoading, setKbSyncLoading] = useState(false);
  const [kbSyncMsg, setKbSyncMsg] = useState('');

  // Phase 3: 10,550+ Hybrid KB Stats, Review Workflow & Self-Recovery Monitor
  const [hybridStats, setHybridStats] = useState<{
    totalRecords: number;
    totalBatches: number;
    version: number;
    buildDurationMs: number;
    reviewCounts: Record<KnowledgeReviewStatus, number>;
  } | null>(null);
  const [reviewRecords, setReviewRecords] = useState<GivyKnowledgeRecord[]>([]);
  const [reviewStatusFilter, setReviewStatusFilter] = useState<KnowledgeReviewStatus | ''>('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');

  // Local draft settings
  const [draftSettings, setDraftSettings] = useState<StoreSettings>(settings);
  const [savedFeedback, setSavedFeedback] = useState('');

  // Product editor state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [pName, setPName] = useState('');
  const [pModel, setPModel] = useState('');
  const [pBrand, setPBrand] = useState<Product['brand']>('Samsung');
  const [pCategory, setPCategory] = useState<Product['category']>('Samsung');
  const [pCondition, setPCondition] = useState<ProductCondition>('new');
  const [pPrice, setPPrice] = useState('');
  const [pOrigPrice, setPOrigPrice] = useState('');
  const [pSpecs, setPSpecs] = useState('');
  const [pDisplay, setPDisplay] = useState('');
  const [pProcessor, setPProcessor] = useState('');
  const [pRam, setPRam] = useState('');
  const [pStorage, setPStorage] = useState('');
  const [pCamera, setPCamera] = useState('');
  const [pBattery, setPBattery] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pColors, setPColors] = useState<string[]>([]);
  const [customColorInput, setCustomColorInput] = useState('');
  const [pBatteryHealth, setPBatteryHealth] = useState('');
  const [pImages, setPImages] = useState<string[]>([]);
  const [pVideoUrl, setPVideoUrl] = useState('');
  const [pHasTax, setPHasTax] = useState(false);
  const [pTaxAmount, setPTaxAmount] = useState('');
  const [pTaxMonths, setPTaxMonths] = useState('');
  const [pTaxNotes, setPTaxNotes] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanAutoFillBanner, setScanAutoFillBanner] = useState('');

  // News draft
  const [nBrand, setNBrand] = useState('Samsung');
  const [nTitle, setNTitle] = useState('');
  const [nSpecs, setNSpecs] = useState('');
  const [nPrice, setNPrice] = useState('');

  // Security PIN change
  const [newPin, setNewPin] = useState('');
  const [pinSaveMsg, setPinSaveMsg] = useState('');

  React.useEffect(() => {
    setDraftSettings(settings);
  }, [settings]);

  const loadHybridStatsAndReviews = async (statusFilter: KnowledgeReviewStatus | '' = reviewStatusFilter) => {
    try {
      const [statsRes, revRes] = await Promise.all([
        fetch('/api/kb/stats'),
        fetch(`/api/kb/review?limit=12${statusFilter ? `&status=${statusFilter}` : ''}`),
      ]);
      if (statsRes.ok) {
        const sd = await statsRes.json();
        if (sd?.stats) setHybridStats(sd.stats);
      }
      if (revRes.ok) {
        const rd = await revRes.json();
        if (Array.isArray(rd?.records)) setReviewRecords(rd.records);
      }
    } catch {
      // safe offline ignore
    }
  };

  React.useEffect(() => {
    if (unlocked && (activeTab === 'ai-kb' || activeTab === 'health')) {
      void loadHybridStatsAndReviews();
    }
  }, [unlocked, activeTab]);

  if (!isOpen) return null;

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === adminPin) {
      setUnlocked(true);
      setPinError('');
      setPinInput('');
    } else {
      setPinError(
        lang === 'ar'
          ? 'الرمز السري غير صحيح. أدخل الرمز المكون من 10 أرقام.'
          : 'Invalid 10-digit PIN.'
      );
    }
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setPName('');
    setPModel('');
    setPBrand('Samsung');
    setPCategory('Samsung');
    setPCondition('new');
    setPPrice('');
    setPOrigPrice('');
    setPSpecs('');
    setPDisplay('');
    setPProcessor('');
    setPRam('');
    setPStorage('');
    setPCamera('');
    setPBattery('');
    setPDescription('');
    setPColors([]);
    setCustomColorInput('');
    setPBatteryHealth('');
    setPImages([]);
    setPVideoUrl('');
    setPHasTax(false);
    setPTaxAmount('');
    setPTaxMonths('');
    setPTaxNotes('');
    setScanAutoFillBanner('');
  };

  const startEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setPName(p.name);
    setPModel(p.model || '');
    setPBrand(p.brand);
    setPCategory(p.category);
    setPCondition(p.condition);
    setPPrice(String(p.price));
    setPOrigPrice(p.originalPrice ? String(p.originalPrice) : '');
    setPSpecs(p.specs);
    setPDisplay(p.display || p.screen || '');
    setPProcessor(p.processor || '');
    setPRam(p.ram || '');
    setPStorage(p.storage || '');
    setPCamera(p.camera || '');
    setPBattery(p.battery || '');
    setPDescription(p.description || '');
    setPColors(p.colors || []);
    setPBatteryHealth(p.batteryHealth ? String(p.batteryHealth) : '');
    setPImages(p.images || []);
    setPVideoUrl(p.videoUrl || '');
    setPHasTax(Boolean(p.hasTax));
    setPTaxAmount(p.taxAmount || '');
    setPTaxMonths(p.taxInstallmentMonths || '');
    setPTaxNotes(p.taxNotes || '');
    setScanAutoFillBanner('');
  };

  const toggleProductColor = (color: string) => {
    setPColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    );
  };

  const handleProductScanned = (scanned: ScannedProductResult) => {
    setPName(scanned.name);
    setPBrand(scanned.brand);
    setPCategory(scanned.category);
    setPCondition(scanned.condition);
    setPModel(scanned.model || '');
    setPDisplay(scanned.display || '');
    setPProcessor(scanned.processor || '');
    setPRam(scanned.ram || '');
    setPStorage(scanned.storage || '');
    setPCamera(scanned.camera || '');
    setPBattery(scanned.battery || '');
    setPDescription(scanned.description || '');
    setPSpecs(scanned.specs || '');
    setPColors(scanned.colors || []);
    if (scanned.imageUrl) {
      setPImages([scanned.imageUrl]);
    }
    setScanAutoFillBanner(
      lang === 'ar'
        ? `تم تعبئة بيانات "${scanned.name}" وألوانه ومواصفاته تلقائياً ✓ — حدد السعر واضغط إضافة المنتج.`
        : `Auto-filled "${scanned.name}" specs & colors ✓ — review price and click Save.`
    );
  };

  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pPrice.trim()) return;
    const priceNum = Number(pPrice);
    const origNum = pOrigPrice.trim() ? Number(pOrigPrice) : undefined;
    const battNum = pBatteryHealth.trim() ? Number(pBatteryHealth) : undefined;
    const combinedSpecs =
      pSpecs.trim() ||
      [pRam && pStorage ? `${pRam}/${pStorage}` : pStorage || pRam, pProcessor, pDisplay, pCamera, pBattery]
        .filter(Boolean)
        .join(' - ') ||
      'مواصفات قياسية';

    const nextProduct: Product = {
      id: editingProductId || `custom-${Date.now()}`,
      name: pName.trim(),
      model: pModel.trim() || undefined,
      brand: pBrand,
      category: pCategory,
      condition: pCondition,
      price: isNaN(priceNum) ? 0 : priceNum,
      originalPrice: origNum && !isNaN(origNum) ? origNum : undefined,
      isDeal: Boolean(origNum && origNum > priceNum),
      specs: combinedSpecs,
      display: pDisplay.trim() || undefined,
      screen: pDisplay.trim() || undefined,
      processor: pProcessor.trim() || undefined,
      ram: pRam.trim() || undefined,
      storage: pStorage.trim() || undefined,
      camera: pCamera.trim() || undefined,
      battery: pBattery.trim() || undefined,
      description: pDescription.trim() || undefined,
      colors: pColors.length > 0 ? pColors : undefined,
      batteryHealth: battNum && !isNaN(battNum) ? battNum : undefined,
      images: pImages,
      videoUrl: pVideoUrl.trim() || undefined,
      inStock: true,
      hasTax: pHasTax,
      taxAmount: pTaxAmount.trim() || (pHasTax ? 'محددة' : '0 جنيه'),
      taxInstallmentMonths: pTaxMonths.trim() || (pHasTax ? '' : 'خالص الضريبة'),
      taxNotes: pTaxNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    await onSaveProduct(nextProduct);
    resetProductForm();
  };

  const handleSaveSettingsClick = async () => {
    await onUpdateSettings(draftSettings);
    setSavedFeedback(lang === 'ar' ? 'تم الحفظ والمزامنة السحابية ✓' : 'Saved & Synced ✓');
    setTimeout(() => setSavedFeedback(''), 2500);
  };

  const handleDeletePromoVideo = async () => {
    const next = { ...draftSettings, promoVideoUrl: '' };
    setDraftSettings(next);
    await onUpdateSettings(next);
  };

  const filteredAdminProducts = products.filter((p) =>
    productSearch.trim()
      ? p.name.toLowerCase().includes(productSearch.trim().toLowerCase()) ||
        p.brand.toLowerCase().includes(productSearch.trim().toLowerCase())
      : true
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'لوحة تحكم الأدمن السحابية' : 'Cloud Admin Panel'}
    >
      <div
        className="relative flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Subtle Official Wageeh Logo Watermark inside Admin Panel */}
        <img
          src={settings.logoUrl || OFFICIAL_LOGO_URL}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-auto h-64 w-64 rounded-full object-cover opacity-[0.04] select-none"
        />

        {/* Top Bar */}
        <div className="relative flex items-center justify-between bg-[#111317] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-[#FFCC00]" />
            <h2 className="text-sm sm:text-base font-extrabold">
              {lang === 'ar' ? 'لوحة تحكم وجيه ستور السحابية' : 'Wageeh Cloud Admin Panel'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {unlocked && (
              <button
                type="button"
                onClick={() => setUnlocked(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20"
              >
                {lang === 'ar' ? 'قفل' : 'Lock'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl hover:bg-white/10"
              aria-label={lang === 'ar' ? 'إغلاق لوحة الإدارة' : 'Close Admin Panel'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* PIN Gate */}
        {!unlocked ? (
          <form
            onSubmit={handleUnlock}
            className="relative flex flex-1 flex-col items-center justify-center p-8 text-center"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#111317] text-[#FFCC00] ring-2 ring-[#FFCC00]">
              <Lock className="h-8 w-8" />
            </div>
            <h3 className="mt-4 text-lg font-extrabold">
              {lang === 'ar' ? 'منطقة محمية لإدارة المتجر' : 'Protected Store Administration'}
            </h3>
            <p className="mt-1 text-xs opacity-75">
              {lang === 'ar'
                ? 'أدخل الرمز السري المكون من 10 أرقام للدخول إلى لوحة الإدارة.'
                : 'Enter the 10-digit security PIN to access management controls.'}
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={10}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
              placeholder="••••••••••"
              aria-label={lang === 'ar' ? 'الرمز السري المكون من 10 أرقام' : '10-digit Admin PIN'}
              className="mt-4 h-12 w-64 rounded-xl border px-4 text-center text-lg font-bold tracking-[0.25em] font-mono-num outline-none focus:border-[#FFCC00]"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface-muted)',
              }}
            />
            {pinError && <p className="mt-2 text-xs font-bold text-red-500">{pinError}</p>}
            <button
              type="submit"
              className="mt-4 min-h-[44px] w-64 rounded-xl bg-[#FFCC00] px-5 py-2.5 text-sm font-extrabold text-[#111317] hover:bg-[#E6B800]"
            >
              {lang === 'ar' ? 'فتح لوحة الإدارة' : 'Unlock Admin Panel'}
            </button>
          </form>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div
              className="relative flex items-center gap-1.5 overflow-x-auto border-b px-4 py-2.5 no-scrollbar"
              style={{
                backgroundColor: 'var(--bg-surface-muted)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {(
                [
                  { k: 'identity', ar: 'الهوية والفيديو الإعلاني', icon: <Film className="h-4 w-4" />, redBadge: 0 },
                  { k: 'products', ar: `المنتجات والضريبة (${products.length})`, icon: <Package className="h-4 w-4" />, redBadge: 0 },
                  { k: 'news', ar: 'أخبار الشركات', icon: <Radio className="h-4 w-4" />, redBadge: 0 },
                  { k: 'contacts', ar: 'الأرقام والمواعيد', icon: <Phone className="h-4 w-4" />, redBadge: 0 },
                  {
                    k: 'orders',
                    ar: `الطلبات (${orders.length})`,
                    icon: <ShoppingBag className="h-4 w-4" />,
                    redBadge: orders.filter((o) => o.status === 'new').length,
                  },
                  {
                    k: 'reports',
                    ar: `البلاغات (${userReports.filter((r) => r.status === 'open').length})`,
                    icon: <AlertTriangle className="h-4 w-4" />,
                    redBadge: userReports.filter((r) => r.status === 'open').length,
                  },
                  { k: 'ai-kb', ar: `الذكاء والسحابة (${aiKnowledgeBase.length} + 10.5k)`, icon: <Bot className="h-4 w-4" />, redBadge: 0 },
                  { k: 'health', ar: 'الصحة والاسترداد', icon: <RefreshCw className="h-4 w-4" />, redBadge: 0 },
                  { k: 'security', ar: 'الأمان (PIN)', icon: <Lock className="h-4 w-4" />, redBadge: 0 },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.k}
                  type="button"
                  onClick={() => setActiveTab(tab.k)}
                  className={`relative inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                    activeTab === tab.k ? 'bg-[#FFCC00] text-[#111317]' : 'hover:bg-black/5'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.ar}</span>
                  {tab.redBadge > 0 && (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white font-mono-num">
                      {tab.redBadge}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="relative flex-1 overflow-y-auto p-5 space-y-5">
              {/* TAB 1: IDENTITY & BLACK PROMO CINEMA BOX */}
              {activeTab === 'identity' && (
                <div className="space-y-5 max-w-2xl">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold mb-1">اسم المتجر (عربي)</label>
                      <input
                        value={draftSettings.storeName}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, storeName: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Store Name (EN)</label>
                      <input
                        value={draftSettings.storeNameEn}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, storeNameEn: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                  </div>

                  {/* Black Promo Cinema Box Section */}
                  <div
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <h3 className="text-sm font-extrabold flex items-center gap-2">
                      <Film className="h-4 w-4 text-[#FFCC00]" />
                      <span>المربع الإعلاني الأسود العلوي (تشغيل تلقائي)</span>
                    </h3>
                    <div>
                      <label className="block text-xs font-bold mb-1">رابط الفيديو الإعلاني (URL)</label>
                      <input
                        value={draftSettings.promoVideoUrl}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, promoVideoUrl: e.target.value })
                        }
                        placeholder="https://.../promo.mp4"
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer min-h-[40px] items-center gap-2 rounded-xl bg-[#111317] px-3.5 py-2 text-xs font-bold text-[#FFCC00]">
                        <Upload className="h-4 w-4" />
                        <span>رفع فيديو إعلاني من الهاتف</span>
                        <input
                          type="file"
                          accept="video/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const url =
                              file.size <= 1_200_000
                                ? await readFileAsDataUrl(file)
                                : URL.createObjectURL(file);
                            const next = { ...draftSettings, promoVideoUrl: url };
                            setDraftSettings(next);
                            await onUpdateSettings(next);
                          }}
                        />
                      </label>

                      {draftSettings.promoVideoUrl && (
                        <button
                          type="button"
                          onClick={handleDeletePromoVideo}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>حذف الفيديو الإعلاني الأسود</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Upload Wallpapers */}
                  <div
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <h3 className="text-sm font-extrabold flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 text-[#FFCC00]" />
                      <span>إضافة خلفيات جديدة من الهاتف</span>
                    </h3>
                    <label className="inline-flex cursor-pointer min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold hover:border-[#FFCC00]">
                      <Upload className="h-4 w-4" />
                      <span>اختيار صورة خلفية</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const dataUrl = await readFileAsDataUrl(file);
                          const nextWp = {
                            id: `wp-${Date.now()}`,
                            name: file.name.slice(0, 24),
                            nameEn: file.name.slice(0, 24),
                            type: 'custom' as const,
                            url: dataUrl,
                          };
                          const next = {
                            ...draftSettings,
                            customWallpapers: [...(draftSettings.customWallpapers || []), nextWp],
                          };
                          setDraftSettings(next);
                          await onUpdateSettings(next);
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleSaveSettingsClick}
                      className="min-h-[44px] rounded-xl bg-[#FFCC00] px-6 py-2.5 text-sm font-extrabold text-[#111317]"
                    >
                      حفظ التغييرات ومزامنة السحابة
                    </button>
                    {savedFeedback && (
                      <span className="text-xs font-bold text-emerald-600">{savedFeedback}</span>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: PRODUCTS & TAX/MONTHS MANAGER */}
              {activeTab === 'products' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleProductSubmit}
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold">
                        {editingProductId ? 'تعديل المنتج' : 'إضافة منتج جديد للكتالوج'}
                      </h3>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setScannerOpen(true)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#111317] px-3.5 py-1.5 text-xs font-extrabold text-[#FFCC00] ring-1 ring-[#FFCC00]/60 transition hover:bg-black whitespace-nowrap shrink-0"
                        >
                          <QrCode className="h-4 w-4" />
                          <span>مسح كود العلبة لتعبئة المنتج تلقائياً (QR / Barcode)</span>
                        </button>
                        {editingProductId && (
                          <button
                            type="button"
                            onClick={resetProductForm}
                            className="text-xs font-bold underline"
                          >
                            إلغاء التعديل
                          </button>
                        )}
                      </div>
                    </div>

                    {scanAutoFillBanner && (
                      <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                        {scanAutoFillBanner}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <input
                        required
                        value={pName}
                        onChange={(e) => setPName(e.target.value)}
                        placeholder="اسم الجهاز / المنتج *"
                        className="h-10 sm:col-span-2 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <select
                        value={pCategory}
                        onChange={(e) => {
                          const cat = e.target.value as Product['category'];
                          setPCategory(cat);
                          if (cat === 'used') setPCondition('kasr-zero');
                          else if (cat === 'accessories') {
                            setPBrand('Accessories');
                            setPCondition('accessory');
                          } else if (cat === 'maintenance') {
                            setPBrand('Maintenance');
                            setPCondition('service');
                          } else {
                            setPBrand(cat as Product['brand']);
                            setPCondition('new');
                          }
                        }}
                        className="h-10 rounded-xl border px-3 text-sm font-bold"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="Samsung">Samsung</option>
                        <option value="Apple">Apple</option>
                        <option value="Xiaomi">Xiaomi</option>
                        <option value="OPPO">OPPO</option>
                        <option value="Vivo">Vivo</option>
                        <option value="Infinix">Infinix</option>
                        <option value="used">مستعمل / كسر زيرو</option>
                        <option value="accessories">إكسسوارات</option>
                        <option value="maintenance">صيانة</option>
                      </select>
                      <select
                        value={pCondition}
                        onChange={(e) => setPCondition(e.target.value as ProductCondition)}
                        className="h-10 rounded-xl border px-3 text-sm font-bold"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="new">جديد</option>
                        <option value="kasr-zero">كسر زيرو</option>
                        <option value="used">مستعمل</option>
                        <option value="accessory">إكسسوار</option>
                        <option value="service">صيانة</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <input
                        required
                        type="number"
                        value={pPrice}
                        onChange={(e) => setPPrice(e.target.value)}
                        placeholder="السعر بالجنيه *"
                        className="h-10 rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        type="number"
                        value={pOrigPrice}
                        onChange={(e) => setPOrigPrice(e.target.value)}
                        placeholder="السعر قبل الخصم (اختياري)"
                        className="h-10 rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pModel}
                        onChange={(e) => setPModel(e.target.value)}
                        placeholder="الموديل (مثال: SM-S938B)"
                        className="h-10 rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        type="number"
                        value={pBatteryHealth}
                        onChange={(e) => setPBatteryHealth(e.target.value)}
                        placeholder="نسبة البطارية % (للمستعمل)"
                        className="h-10 rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>

                    {/* Structured Specs Grid */}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      <input
                        value={pDisplay}
                        onChange={(e) => setPDisplay(e.target.value)}
                        placeholder="الشاشة (Display)"
                        className="h-9 rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pProcessor}
                        onChange={(e) => setPProcessor(e.target.value)}
                        placeholder="المعالج (Processor)"
                        className="h-9 rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pRam}
                        onChange={(e) => setPRam(e.target.value)}
                        placeholder="الرام (مثال: 12GB)"
                        className="h-9 rounded-xl border px-3 text-xs font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pStorage}
                        onChange={(e) => setPStorage(e.target.value)}
                        placeholder="المساحة (مثال: 256GB)"
                        className="h-9 rounded-xl border px-3 text-xs font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pCamera}
                        onChange={(e) => setPCamera(e.target.value)}
                        placeholder="الكاميرا (Camera)"
                        className="h-9 rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pBattery}
                        onChange={(e) => setPBattery(e.target.value)}
                        placeholder="البطارية والشحن (Battery)"
                        className="h-9 rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        value={pSpecs}
                        onChange={(e) => setPSpecs(e.target.value)}
                        placeholder="ملخص المواصفات في سطر واحد"
                        className="h-10 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={pDescription}
                        onChange={(e) => setPDescription(e.target.value)}
                        placeholder="وصف تسويقي إضافي للعميل (اختياري)"
                        className="h-10 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>

                    {/* Colors Multi-Selector & Swatch Tag Input */}
                    <div
                      className="rounded-xl border p-3 space-y-2.5"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">
                          الألوان المتاحة للمنتج ({pColors.length}):
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            value={customColorInput}
                            onChange={(e) => setCustomColorInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && customColorInput.trim()) {
                                e.preventDefault();
                                const nextC = customColorInput.trim();
                                if (!pColors.includes(nextC)) setPColors([...pColors, nextC]);
                                setCustomColorInput('');
                              }
                            }}
                            placeholder="أضف لوناً مخصصاً (مثال: أخضر زمردي)"
                            className="h-8 rounded-lg border px-2.5 text-xs"
                            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const nextC = customColorInput.trim();
                              if (!nextC) return;
                              if (!pColors.includes(nextC)) setPColors([...pColors, nextC]);
                              setCustomColorInput('');
                            }}
                            className="h-8 rounded-lg bg-[#111317] px-2.5 text-[11px] font-extrabold text-[#FFCC00]"
                          >
                            إضافة
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_PRODUCT_COLORS.map((c) => {
                          const selected = pColors.includes(c.label);
                          return (
                            <button
                              key={c.label}
                              type="button"
                              onClick={() => toggleProductColor(c.label)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                selected ? 'border-[#FFCC00] bg-[#FFCC00]/20 ring-1 ring-[#FFCC00]' : 'opacity-80 hover:opacity-100'
                              }`}
                              style={!selected ? { borderColor: 'var(--border-hairline)' } : undefined}
                            >
                              <span
                                className="h-3 w-3 rounded-full border border-black/20"
                                style={{ backgroundColor: c.hex }}
                              />
                              <span>{c.label}</span>
                            </button>
                          );
                        })}
                        {pColors
                          .filter((c) => !PRESET_PRODUCT_COLORS.some((pc) => pc.label === c))
                          .map((customCol) => (
                            <button
                              key={customCol}
                              type="button"
                              onClick={() => toggleProductColor(customCol)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FFCC00] bg-[#FFCC00]/20 px-2.5 py-1 text-[11px] font-extrabold"
                            >
                              <span
                                className="h-3 w-3 rounded-full border border-black/20"
                                style={{ backgroundColor: resolveColorHex(customCol) }}
                              />
                              <span>{customCol} ×</span>
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Part 9: Tax & Installment Months Fields */}
                    <div
                      className="rounded-xl border p-3 space-y-2.5"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold">حالة الضريبة وعدد الشهور (مربوطة بالذكاء الاصطناعي):</span>
                        <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={pHasTax}
                            onChange={(e) => setPHasTax(e.target.checked)}
                            className="h-4 w-4 accent-[#FFCC00]"
                          />
                          <span>{pHasTax ? 'نعم — عليه ضريبة' : 'لأ — معفى أو خالص الضريبة'}</span>
                        </label>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          value={pTaxAmount}
                          onChange={(e) => setPTaxAmount(e.target.value)}
                          placeholder="قيمة الضريبة (مثال: 700 جنيه أو 38.5%)"
                          className="h-9 rounded-lg border px-2.5 text-xs"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                        />
                        <input
                          value={pTaxMonths}
                          onChange={(e) => setPTaxMonths(e.target.value)}
                          placeholder="عدد الشهور / السداد (مثال: 6 شهور)"
                          className="h-9 rounded-lg border px-2.5 text-xs"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                        />
                        <input
                          value={pTaxNotes}
                          onChange={(e) => setPTaxNotes(e.target.value)}
                          placeholder="ملاحظة الضريبة / السداد (اختياري)"
                          className="h-9 rounded-lg border px-2.5 text-xs"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                        />
                      </div>
                    </div>

                    {/* Multi-Image & Video Upload */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold hover:border-[#FFCC00]">
                        <Upload className="h-3.5 w-3.5" />
                        <span>رفع صور متعددة ({pImages.length})</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const files = Array.from(e.target.files || []).slice(0, 4);
                            const urls = await Promise.all(files.map(readFileAsDataUrl));
                            setPImages((prev) => [...prev, ...urls]);
                          }}
                        />
                      </label>
                      <input
                        value={pVideoUrl}
                        onChange={(e) => setPVideoUrl(e.target.value)}
                        placeholder="رابط فيديو تعريفي للمنتج (اختياري)"
                        className="h-9 flex-1 min-w-[180px] rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>

                    <button
                      type="submit"
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#FFCC00] px-5 py-2 text-xs font-extrabold text-[#111317]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>{editingProductId ? 'حفظ تعديل المنتج' : 'إضافة المنتج فوراً'}</span>
                    </button>
                  </form>

                  {/* Product List & Search */}
                  <div className="space-y-2.5">
                    <input
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="ابحث داخل منتجات الأدمن للتعديل أو الحذف..."
                      className="h-10 w-full rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                    <div className="max-h-72 overflow-y-auto space-y-2">
                      {filteredAdminProducts.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-3 rounded-xl border p-3 text-xs"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-extrabold truncate">{p.name}</p>
                            <p className="opacity-75 font-mono-num">
                              {formatEGP(p.price, 'ar')} · {p.hasTax ? `ضريبة: ${p.taxAmount || 'نعم'} (${p.taxInstallmentMonths || '—'})` : 'خالص الضريبة'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditProduct(p)}
                              className="rounded-lg border px-2.5 py-1.5 font-bold hover:border-[#FFCC00]"
                              style={{ borderColor: 'var(--border-hairline)' }}
                            >
                              تعديل
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProduct(p.id)}
                              className="rounded-lg bg-red-600 px-2.5 py-1.5 font-bold text-white"
                            >
                              حذف
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Deleted Products History & Restore */}
                  {deletedProductsHistory.length > 0 && (
                    <div
                      className="rounded-2xl border p-4 space-y-2"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    >
                      <h4 className="text-xs font-extrabold">
                        سجل المنتجات المحذوفة ({deletedProductsHistory.length}) — محمية من الاستعادة التلقائية
                      </h4>
                      <div className="space-y-1.5">
                        {deletedProductsHistory.map((dp) => (
                          <div key={dp.id} className="flex items-center justify-between text-xs">
                            <span className="truncate">{dp.name}</span>
                            <button
                              type="button"
                              onClick={() => onRestoreProduct(dp.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#FFCC00] px-2.5 py-1 font-extrabold text-[#111317]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>استعادة</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: BRAND TICKER NEWS */}
              {activeTab === 'news' && (
                <div className="space-y-4 max-w-2xl">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!nTitle.trim()) return;
                      const item: TickerNewsItem = {
                        id: `news-${Date.now()}`,
                        brand: nBrand,
                        title: nTitle.trim(),
                        specsSummary: nSpecs.trim() || 'ترقبوا التوفر في وجيه ستور',
                        expectedPrice: nPrice.trim() || undefined,
                        createdAt: new Date().toISOString(),
                      };
                      await onSaveTickerNews([item, ...tickerNews]);
                      setNTitle('');
                      setNSpecs('');
                      setNPrice('');
                    }}
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <h3 className="text-sm font-extrabold">إضافة خبر أو نزول موديل جديد للشريط المتحرك</h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        value={nBrand}
                        onChange={(e) => setNBrand(e.target.value)}
                        className="h-10 rounded-xl border px-3 text-sm font-bold"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="Samsung">Samsung</option>
                        <option value="Apple">Apple</option>
                        <option value="Xiaomi">Xiaomi</option>
                        <option value="OPPO">OPPO</option>
                        <option value="Vivo">Vivo</option>
                        <option value="Infinix">Infinix</option>
                      </select>
                      <input
                        required
                        value={nTitle}
                        onChange={(e) => setNTitle(e.target.value)}
                        placeholder="عنوان الخبر أو الموديل *"
                        className="h-10 sm:col-span-2 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={nSpecs}
                        onChange={(e) => setNSpecs(e.target.value)}
                        placeholder="أبرز المواصفات"
                        className="h-10 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <input
                        value={nPrice}
                        onChange={(e) => setNPrice(e.target.value)}
                        placeholder="السعر المتوقع / الرسمي"
                        className="h-10 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-xl bg-[#FFCC00] px-4 py-2 text-xs font-extrabold text-[#111317]"
                    >
                      نشر في شريط الأخبار
                    </button>
                  </form>

                  <div className="space-y-2">
                    {tickerNews.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center justify-between gap-2 rounded-xl border p-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div>
                          <span className="font-extrabold text-[#B58900] dark:text-[#FFCC00]">{n.brand}: </span>
                          <span className="font-bold">{n.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSaveTickerNews(tickerNews.filter((x) => x.id !== n.id))}
                          className="text-red-500 font-bold"
                        >
                          حذف
                        </button>
                      </div>
                    ))}
                  </div>

                  {stockAlerts.length > 0 && (
                    <div className="rounded-xl border p-3.5 text-xs space-y-2" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-extrabold">طلبات إشعارات التوفر ({stockAlerts.length})</p>
                        <span className="text-[11px] opacity-70">
                          بانتظار التوفر: {stockAlerts.filter((sa) => !sa.fulfilled).length} • تم الإشعار: {stockAlerts.filter((sa) => sa.fulfilled).length}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {stockAlerts.map((sa) => (
                          <div
                            key={sa.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2"
                            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                          >
                            <div className="min-w-0">
                              <p className="font-bold truncate">{sa.modelTitle}</p>
                              <p className="text-[11px] opacity-75">
                                {sa.source === 'givy_chat' ? 'من محادثة جيفي' : 'من شريط الأخبار'}
                                {sa.phone ? ` • واتساب: ${sa.phone}` : ''}
                                {sa.fulfilledProductName ? ` • توفر: ${sa.fulfilledProductName}` : ''}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                sa.fulfilled
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {sa.fulfilled ? 'تم التوفر والإشعار ✓' : 'بانتظار التوفر 🔔'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: CONTACTS, NUMBERS, HOURS & LINKS */}
              {activeTab === 'contacts' && (
                <div className="space-y-3 max-w-2xl text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block font-bold mb-1">رقم واتساب الطلبات والتوصيل (لسلة المشتريات)</label>
                      <input
                        value={draftSettings.ordersWhatsApp}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, ordersWhatsApp: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">رقم واتساب الاستفسارات العام (للزر العائم)</label>
                      <input
                        value={draftSettings.generalWhatsApp}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, generalWhatsApp: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">رقم الاتصال المباشر</label>
                      <input
                        value={draftSettings.directPhone}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, directPhone: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm font-mono-num"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">رابط الفرع على خرائط جوجل</label>
                      <input
                        value={draftSettings.mapsUrl}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, mapsUrl: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">ميعاد الفتح (يقرأه الذكاء الاصطناعي)</label>
                      <input
                        value={draftSettings.openingHour}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, openingHour: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                    <div>
                      <label className="block font-bold mb-1">ميعاد القفل (يقرأه الذكاء الاصطناعي)</label>
                      <input
                        value={draftSettings.closingHour}
                        onChange={(e) =>
                          setDraftSettings({ ...draftSettings, closingHour: e.target.value })
                        }
                        className="h-10 w-full rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">عنوان المحل التفصيلي</label>
                    <input
                      value={draftSettings.address}
                      onChange={(e) =>
                        setDraftSettings({ ...draftSettings, address: e.target.value })
                      }
                      className="h-10 w-full rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      value={draftSettings.facebookUrl}
                      onChange={(e) => setDraftSettings({ ...draftSettings, facebookUrl: e.target.value })}
                      placeholder="رابط فيسبوك"
                      className="h-10 rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                    <input
                      value={draftSettings.tiktokUrl}
                      onChange={(e) => setDraftSettings({ ...draftSettings, tiktokUrl: e.target.value })}
                      placeholder="رابط تيك توك"
                      className="h-10 rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                    <input
                      value={draftSettings.instagramUrl}
                      onChange={(e) => setDraftSettings({ ...draftSettings, instagramUrl: e.target.value })}
                      placeholder="رابط إنستغرام"
                      className="h-10 rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                    <input
                      value={draftSettings.youtubeUrl}
                      onChange={(e) => setDraftSettings({ ...draftSettings, youtubeUrl: e.target.value })}
                      placeholder="رابط يوتيوب"
                      className="h-10 rounded-xl border px-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                    />
                  </div>
                  <div className="flex items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleSaveSettingsClick}
                      className="min-h-[44px] rounded-xl bg-[#FFCC00] px-6 py-2.5 text-sm font-extrabold text-[#111317]"
                    >
                      حفظ الأرقام والمواعيد
                    </button>
                    {savedFeedback && (
                      <span className="text-xs font-bold text-emerald-600">{savedFeedback}</span>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 5: ORDERS INBOX (TRIGGERS AI NOTIFICATIONS ON SHIPPED/DELIVERED) */}
              {activeTab === 'orders' && (
                <div className="space-y-3">
                  {orders.length === 0 ? (
                    <p className="py-10 text-center text-sm opacity-75">لا توجد طلبات واردة حتى الآن.</p>
                  ) : (
                    orders.map((o) => (
                      <div
                        key={o.id}
                        className="rounded-xl border p-4 space-y-2.5 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold font-mono-num text-[#B58900] dark:text-[#FFCC00]">
                              {o.trackingCode} — {o.customerName}
                            </span>
                            {o.status === 'new' && (
                              <span className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                جديد · قيد المراجعة
                              </span>
                            )}
                          </div>
                          <span className="font-extrabold font-mono-num">{formatEGP(o.total, 'ar')}</span>
                        </div>
                        <p className="opacity-85">
                          {getDeliveryMethodLabel(o.deliveryMethod, 'ar')} · {getPaymentMethodLabel(o.paymentMethod, 'ar')} · {o.governorate} · {o.address} · هاتف: <span className="font-mono-num">{o.phone}</span>
                        </p>
                        <p className="font-bold">
                          {o.items
                            .map((i) => `${i.name}${i.selectedColor ? ` (${i.selectedColor})` : ''} (×${i.quantity})`)
                            .join('، ')}
                        </p>
                        {o.notes && <p className="opacity-75">ملاحظات: {o.notes}</p>}

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {(
                            [
                              { s: 'new', label: 'قيد المراجعة' },
                              { s: 'shipped', label: 'تم شحن الطلب' },
                              { s: 'delivered', label: 'تم التوصيل والاستلام' },
                              { s: 'cancelled', label: 'ملغي' },
                            ] as const
                          ).map((btn) => (
                            <button
                              key={btn.s}
                              type="button"
                              onClick={() => onUpdateOrderStatus(o.id, btn.s)}
                              className={`min-h-[34px] rounded-lg px-3 py-1 font-extrabold transition ${
                                o.status === btn.s
                                  ? 'bg-[#FFCC00] text-[#111317]'
                                  : 'border hover:border-[#FFCC00]'
                              }`}
                              style={o.status !== btn.s ? { borderColor: 'var(--border-hairline)' } : undefined}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 6: AI BUG REPORTS INBOX */}
              {activeTab === 'reports' && (
                <div className="space-y-3">
                  {userReports.length === 0 ? (
                    <p className="py-10 text-center text-sm opacity-75">
                      لا توجد بلاغات تقنية مسجلة من العملاء.
                    </p>
                  ) : (
                    userReports.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div>
                          <p className="font-extrabold">{r.message}</p>
                          <p className="mt-1 opacity-70">
                            الحالة: {r.status === 'resolved' ? 'تم الحل ✅' : 'بلاغ مفتوح 🔴'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {r.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => onResolveReport(r.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>تم الحل</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteReport(r.id)}
                            className="rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white"
                          >
                            حذف البلاغ
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 7: AI KNOWLEDGE BASE & FIRESTORE CLOUD SYNC */}
              {activeTab === 'ai-kb' && (
                <div className="space-y-5">
                  {/* Live Firestore Cloud Connection Status Card */}
                  <div
                    className="rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-extrabold">
                        <Cloud
                          className={`h-5 w-5 ${
                            cloudSyncStatus.state === 'synced' && !cloudSyncStatus.fromCache
                              ? 'text-emerald-500'
                              : 'text-amber-500'
                          }`}
                        />
                        <span>
                          ربط قاعدة الذكاء الاصطناعي بالسحابة العالمية (Firestore:{' '}
                          <span className="font-mono-num">{cloudSyncStatus.projectId}</span>)
                        </span>
                      </div>
                      <p className="text-xs opacity-80">
                        المسار السحابي: <span className="font-mono-num font-bold">wageeh_mobile_store/main_data</span> · عدد الأسئلة والأجوبة المتزامنة:{' '}
                        <span className="font-mono-num font-extrabold text-[#B58900] dark:text-[#FFCC00]">
                          {aiKnowledgeBase.length} سؤال وجواب
                        </span>{' '}
                        · الحالة:{' '}
                        <span className="font-bold">
                          {cloudSyncStatus.state === 'synced' && !cloudSyncStatus.fromCache
                            ? 'متصل ومحدّث لحظياً لجميع المستخدمين ✅'
                            : cloudSyncStatus.fromCache
                              ? 'متصل من الذاكرة المؤقتة (جاري المزامنة)'
                              : 'جاري الاتصال بالسحابة...'}
                        </span>
                      </p>
                      {kbSyncMsg && (
                        <p className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                          {kbSyncMsg}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={kbSyncLoading}
                        onClick={async () => {
                          setKbSyncLoading(true);
                          setKbSyncMsg('');
                          const res = await onVerifyCloudSync();
                          setKbSyncMsg(res.message);
                          setKbSyncLoading(false);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFCC00] px-4 py-2 text-xs font-extrabold text-[#111317] disabled:opacity-60"
                      >
                        <RefreshCw className={`h-4 w-4 ${kbSyncLoading ? 'animate-spin' : ''}`} />
                        <span>فحص ومزامنة السحابة الآن</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setKbSyncLoading(true);
                          await onSaveAiKnowledgeBase(DEFAULT_AI_KNOWLEDGE_BASE);
                          setKbSyncMsg(
                            `تمت استعادة ومزامنة جميع الـ ${DEFAULT_AI_KNOWLEDGE_BASE.length} سؤال وإجابة في السحابة العالمية ✓`
                          );
                          setKbSyncLoading(false);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold hover:border-[#FFCC00]"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>مزامنة القاعدة الأساسية</span>
                      </button>
                    </div>
                  </div>

                  {/* Phase 3: 10,550+ Hybrid KB Stats, Atomic Index Rebuild & Knowledge Review Workflow */}
                  <div
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold">
                          قاعدة المعرفة الشاملة الهجينة (53 دفعة · {hybridStats?.totalRecords ?? 10550} سجل معرفي)
                        </h3>
                        {hybridStats && (
                          <p className="text-xs opacity-75 font-mono-num">
                            الإصدار v{hybridStats.version} · وقت البناء {hybridStats.buildDurationMs}ms · معتمد: {hybridStats.reviewCounts.APPROVED} · قيد المراجعة: {hybridStats.reviewCounts.PENDING_REVIEW} · يحتاج تحقق: {hybridStats.reviewCounts.NEEDS_VERIFICATION}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setRecoveryBusy(true);
                          const res = await fetch('/api/kb/rebuild-index', { method: 'POST' });
                          if (res.ok) {
                            const data = await res.json();
                            setKbSyncMsg(`تم إعادة بناء الفهرس الهجين أوتوماتيكياً بدون توقف (v${data.rebuild?.version}, ${data.rebuild?.totalDocs} سجل في ${data.rebuild?.buildDurationMs}ms) ✓`);
                            await loadHybridStatsAndReviews();
                          }
                          setRecoveryBusy(false);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#111317] px-3 py-1.5 text-xs font-extrabold text-[#FFCC00]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${recoveryBusy ? 'animate-spin' : ''}`} />
                        <span>إعادة بناء الفهرس بأمان</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold">فلترة المراجعة:</span>
                      {(['', 'APPROVED', 'PENDING_REVIEW', 'NEEDS_VERIFICATION', 'REJECTED'] as const).map((st) => (
                        <button
                          key={st || 'ALL'}
                          type="button"
                          onClick={() => {
                            setReviewStatusFilter(st);
                            void loadHybridStatsAndReviews(st);
                          }}
                          className={`rounded-lg px-2.5 py-1 font-bold border ${
                            reviewStatusFilter === st ? 'bg-[#FFCC00] text-[#111317] border-[#FFCC00]' : ''
                          }`}
                          style={reviewStatusFilter !== st ? { borderColor: 'var(--border-hairline)' } : undefined}
                        >
                          {st || 'الكل'}
                        </button>
                      ))}
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-2">
                      {reviewRecords.map((rec) => (
                        <div
                          key={rec.id}
                          className="rounded-xl border p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-extrabold truncate">
                              [{rec.id}] {rec.title}
                            </p>
                            <p className="opacity-70 text-[11px]">
                              {rec.category} · الحالة: {rec.reviewStatus}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            {(['APPROVED', 'NEEDS_VERIFICATION', 'REJECTED'] as const).map((nextSt) => (
                              <button
                                key={nextSt}
                                type="button"
                                onClick={async () => {
                                  const r = await fetch('/api/kb/review', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ recordId: rec.id, status: nextSt }),
                                  });
                                  if (r.ok) {
                                    await loadHybridStatsAndReviews();
                                  }
                                }}
                                className={`rounded-lg px-2 py-1 text-[10px] font-bold border ${
                                  rec.reviewStatus === nextSt ? 'bg-[#FFCC00] text-[#111317]' : ''
                                }`}
                                style={{ borderColor: 'var(--border-hairline)' }}
                              >
                                {nextSt}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Add / Edit Q&A Form */}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!kbQuestion.trim() || !kbAnswer.trim()) return;
                      const keywordsArr = kbKeywords
                        .split(/[،,]+/)
                        .map((k) => k.trim())
                        .filter(Boolean);
                      const nextItem: AiKnowledgeItem = {
                        id: kbEditingId || `kb-custom-${Date.now()}`,
                        category: kbCategory,
                        question: kbQuestion.trim(),
                        answer: kbAnswer.trim(),
                        keywords: keywordsArr.length > 0 ? keywordsArr : [kbQuestion.trim()],
                        updatedAt: new Date().toISOString(),
                        isCustom: true,
                      };
                      const exists = aiKnowledgeBase.some((i) => i.id === nextItem.id);
                      const nextList = exists
                        ? aiKnowledgeBase.map((i) => (i.id === nextItem.id ? nextItem : i))
                        : [nextItem, ...aiKnowledgeBase];
                      await onSaveAiKnowledgeBase(nextList);
                      setKbEditingId(null);
                      setKbQuestion('');
                      setKbAnswer('');
                      setKbKeywords('');
                      setKbSyncMsg('تم حفظ السؤال ونشره في السحابة لجميع المستخدمين فوراً ✓');
                    }}
                    className="rounded-2xl border p-4 space-y-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold">
                        {kbEditingId
                          ? 'تعديل سؤال وإجابة في السحابة'
                          : 'تعليم الذكاء الاصطناعي سؤالاً وإجابة جديدة (ينتشر لجميع العملاء)'}
                      </h3>
                      {kbEditingId && (
                        <button
                          type="button"
                          onClick={() => {
                            setKbEditingId(null);
                            setKbQuestion('');
                            setKbAnswer('');
                            setKbKeywords('');
                          }}
                          className="text-xs font-bold underline"
                        >
                          إلغاء التعديل
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        value={kbCategory}
                        onChange={(e) => setKbCategory(e.target.value as AiKnowledgeCategory)}
                        className="h-10 rounded-xl border px-3 text-xs font-bold"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="greetings">ترحيب وعاطفي وهزار</option>
                        <option value="tax">الضريبة ومنظومة تليفوني</option>
                        <option value="models">الموديلات والمقارنات</option>
                        <option value="used">مستعمل وكسر زيرو</option>
                        <option value="recommendations">ترشيحات وميزانيات</option>
                        <option value="maintenance">الصيانة المعتمدة</option>
                        <option value="accessories">الإكسسوارات</option>
                        <option value="orders">الطلبات والشحن والتقسيط</option>
                      </select>
                      <input
                        required
                        value={kbQuestion}
                        onChange={(e) => setKbQuestion(e.target.value)}
                        placeholder="السؤال المتوقع من العميل *"
                        className="h-10 sm:col-span-2 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={kbAnswer}
                      onChange={(e) => setKbAnswer(e.target.value)}
                      placeholder="الإجابة البشرية الدافئة بإيموجي وقلوب *"
                      className="w-full rounded-xl border p-3 text-sm"
                      style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={kbKeywords}
                        onChange={(e) => setKbKeywords(e.target.value)}
                        placeholder="كلمات مفتاحية مفصولة بفاصلة (اختياري)"
                        className="h-10 flex-1 min-w-[200px] rounded-xl border px-3 text-xs"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                      />
                      <button
                        type="submit"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFCC00] px-5 py-2 text-xs font-extrabold text-[#111317]"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{kbEditingId ? 'حفظ التعديل سحابياً' : 'إضافة ونشر في السحابة'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Search & Filter Q&As */}
                  <div className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        value={kbSearch}
                        onChange={(e) => setKbSearch(e.target.value)}
                        placeholder={`ابحث داخل الـ ${aiKnowledgeBase.length} سؤال وإجابة...`}
                        className="h-10 flex-1 rounded-xl border px-3 text-sm"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      />
                      <select
                        value={kbFilterCat}
                        onChange={(e) => setKbFilterCat(e.target.value as 'all' | AiKnowledgeCategory)}
                        className="h-10 rounded-xl border px-3 text-xs font-bold"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <option value="all">كل الفئات ({aiKnowledgeBase.length})</option>
                        <option value="greetings">ترحيب وهزار وعاطفي</option>
                        <option value="tax">الضريبة وتليفوني</option>
                        <option value="models">الموديلات</option>
                        <option value="used">مستعمل وكسر زيرو</option>
                        <option value="recommendations">ترشيحات وميزانيات</option>
                        <option value="maintenance">الصيانة</option>
                        <option value="accessories">الإكسسوارات</option>
                        <option value="orders">الطلبات والشحن</option>
                      </select>
                    </div>

                    <div className="max-h-72 overflow-y-auto space-y-2">
                      {aiKnowledgeBase
                        .filter((item) => {
                          if (kbFilterCat !== 'all' && item.category !== kbFilterCat) return false;
                          if (!kbSearch.trim()) return true;
                          const s = kbSearch.trim().toLowerCase();
                          return (
                            item.question.toLowerCase().includes(s) ||
                            item.answer.toLowerCase().includes(s)
                          );
                        })
                        .slice(0, 60)
                        .map((item) => (
                          <div
                            key={item.id}
                            className="rounded-xl border p-3 text-xs space-y-1"
                            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-extrabold">س: {item.question}</p>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setKbEditingId(item.id);
                                    setKbCategory(item.category);
                                    setKbQuestion(item.question);
                                    setKbAnswer(item.answer);
                                    setKbKeywords((item.keywords || []).join('، '));
                                  }}
                                  className="rounded-lg border px-2 py-1 font-bold hover:border-[#FFCC00]"
                                  style={{ borderColor: 'var(--border-hairline)' }}
                                >
                                  تعديل
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onSaveAiKnowledgeBase(
                                      aiKnowledgeBase.filter((x) => x.id !== item.id)
                                    );
                                  }}
                                  className="rounded-lg bg-red-600 px-2 py-1 font-bold text-white"
                                >
                                  حذف
                                </button>
                              </div>
                            </div>
                            <p className="opacity-85 leading-relaxed">ج: {item.answer}</p>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 7B: APP HEALTH & SELF-RECOVERY MONITOR */}
              {activeTab === 'health' && (
                <div className="space-y-4">
                  <div
                    className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  >
                    <div>
                      <h3 className="text-sm font-extrabold">نظام المراقبة الصحية والاسترداد الذاتي (12 وحدة)</h3>
                      <p className="text-xs opacity-75">
                        يراقب الوحدات ويعالج الأعطال المؤقتة بأمان دون المساس بسلة المشتريات أو بيانات المستخدمين.
                      </p>
                      {recoveryNotice && (
                        <p className="mt-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                          {recoveryNotice}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={recoveryBusy}
                      onClick={async () => {
                        setRecoveryBusy(true);
                        setRecoveryNotice('');
                        try {
                          const r = await fetch('/api/recover', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ moduleId: 'kb_retrieval' }),
                          });
                          if (r.ok) {
                            const data = await r.json();
                            if (Array.isArray(data.modules) && onUpdateModuleHealth) {
                              const nextMap = { ...(moduleHealth || {}) } as Record<AppModuleId, ModuleHealthInfo>;
                              for (const m of data.modules as ModuleHealthInfo[]) {
                                nextMap[m.id] = m;
                              }
                              onUpdateModuleHealth(nextMap);
                            }
                            setRecoveryNotice(`تم فحص وإعادة تنشيط الوحدات وإعادة بناء الفهرس (${data.rebuild?.totalDocs ?? 10550} سجل) بنجاح ✓`);
                          }
                        } finally {
                          setRecoveryBusy(false);
                        }
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FFCC00] px-4 py-2 text-xs font-extrabold text-[#111317]"
                    >
                      <RefreshCw className={`h-4 w-4 ${recoveryBusy ? 'animate-spin' : ''}`} />
                      <span>تشغيل فحص واسترداد آمن الآن</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {Object.values(moduleHealth || {}).map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border p-3 text-xs space-y-1"
                        style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold">{m.nameAr}</span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                              m.status === 'HEALTHY'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : m.status === 'RECOVERING' || m.status === 'DEGRADED'
                                  ? 'bg-amber-500/15 text-amber-600'
                                  : 'bg-red-500/15 text-red-600'
                            }`}
                          >
                            {m.status}
                          </span>
                        </div>
                        <p className="opacity-70 text-[11px] font-mono-num">
                          Circuit: {m.circuitBreaker} · Fails: {m.consecutiveFailures}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold">سجل الحوادث المنقح (Sanitized Incidents · {incidents.length})</h4>
                    {incidents.length === 0 ? (
                      <p className="text-xs opacity-70">لا توجد حوادث تقنية مسجلة في هذه الجلسة ✅</p>
                    ) : (
                      incidents.slice(0, 10).map((inc) => (
                        <div
                          key={inc.id}
                          className="rounded-xl border p-3 text-xs space-y-1"
                          style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                        >
                          <p className="font-extrabold">
                            [{inc.moduleId}] {inc.errorCode} · {inc.recoveryOutcome}
                          </p>
                          <p className="opacity-80">{inc.sanitizedSummary}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 8: SECURITY (10-DIGIT PIN) */}
              {activeTab === 'security' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!/^\d{10}$/.test(newPin)) {
                      setPinSaveMsg('يجب أن يتكون الرمز السري من 10 أرقام بالضبط.');
                      return;
                    }
                    await onUpdateAdminPin(newPin);
                    setNewPin('');
                    setPinSaveMsg('تم تحديث الرمز السري وحفظه سحابياً في Firestore بنجاح ✓');
                    setTimeout(() => setPinSaveMsg(''), 3000);
                  }}
                  className="max-w-md space-y-3"
                >
                  <h3 className="text-sm font-extrabold">تغيير الرمز السري للوحة الإدارة (10 أرقام)</h3>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={10}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                    placeholder="أدخل 10 أرقام جديدة"
                    className="h-11 w-full rounded-xl border px-3 text-sm font-mono-num tracking-widest"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                  />
                  <button
                    type="submit"
                    className="min-h-[42px] rounded-xl bg-[#FFCC00] px-5 py-2 text-xs font-extrabold text-[#111317]"
                  >
                    حفظ الرمز السري الجديد
                  </button>
                  {pinSaveMsg && <p className="text-xs font-bold text-emerald-600">{pinSaveMsg}</p>}
                </form>
              )}
            </div>
          </>
        )}
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        lang={lang}
        onProductScanned={handleProductScanned}
      />
    </div>
  );
};
