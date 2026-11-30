import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_ADMIN_PIN,
  DEFAULT_PRODUCTS,
  DEFAULT_STORE_SETTINGS,
  DEFAULT_TICKER_NEWS,
  DEFAULT_WALLPAPERS,
  OFFICIAL_LOGO_URL,
} from './data/defaultCatalog';
import { AI_KNOWLEDGE_VERSION, DEFAULT_AI_KNOWLEDGE_BASE } from './data/aiKnowledgeBase';
import {
  FIREBASE_PROJECT_ID,
  saveCloudData,
  subscribeCloudData,
  verifyCloudConnection,
} from './lib/firebase';
import type {
  AccentColor,
  AiKnowledgeItem,
  BrandCategory,
  CartItem,
  ChatMessage,
  CloudSyncStatus,
  Language,
  Order,
  OrderStatus,
  Product,
  SortByOption,
  StockAlertSubscription,
  StoreCloudData,
  StoreSettings,
  ThemeMode,
  TickerNewsItem,
  UserNotification,
  UserReport,
} from './types/store';
import type { AppModuleId, IncidentReport, ModuleHealthInfo, SessionMemoryState } from './types/givy';
import { mergeAiKnowledgeWithDefaults } from './utils/aiAssistant';
import {
  createEmptySessionMemory,
  getOrCreateIsolatedSessionId,
  loadIsolatedUserMemory,
  saveIsolatedUserMemory,
} from './utils/conversationMemory';
import { createInitialModuleHealth } from './utils/selfRecovery';
import {
  filterProducts,
  formatEGP,
  isDarkEffectiveTheme,
  mergeCatalogWithDefaults,
  removeProductCleanly,
  resolveEffectiveTheme,
  restoreDeletedProduct,
} from './utils/storeLogic';
import {
  matchAndFulfillStockAlerts,
  normalizeModelMatchKey,
  upsertGivyStockAlert,
} from './utils/stockAlertsLogic';
import { useOnlineStatus } from './utils/pwa';
import { Header } from './components/Header';
import { LiveBrandTicker } from './components/LiveBrandTicker';
import { PromoCinemaBox } from './components/PromoCinemaBox';
import { CircularHubs, type HubKey } from './components/CircularHubs';
import { ProductGrid } from './components/ProductGrid';
import { ProductDetailModal } from './components/ProductDetailModal';
import { SmartToolsModal, type SmartToolKey } from './components/SmartToolsModal';
import { CartDrawer } from './components/CartDrawer';
import { UserSettingsModal } from './components/UserSettingsModal';
import { AIAssistantWidget } from './components/AIAssistantWidget';
import { FloatingWhatsApp } from './components/FloatingWhatsApp';
import { AdminPanel } from './components/AdminPanel';
import { BottomCircularDock } from './components/BottomCircularDock';

const LOCAL_CACHE_KEY = 'wageeh_store_cache_v1';
const USER_PREFS_KEY = 'wageeh_user_prefs_v1';

interface UserPrefs {
  lang: Language;
  themeMode: ThemeMode;
  accentColor?: AccentColor;
  wallpaperId: string;
  wishlistIds: string[];
  cart: Array<{ productId: string; quantity: number; selectedColor?: string }>;
  notifications: UserNotification[];
}

function loadUserPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(USER_PREFS_KEY);
    if (raw) return JSON.parse(raw) as UserPrefs;
  } catch {
    // ignore
  }
  return {
    lang: 'ar',
    themeMode: 'auto',
    accentColor: 'gold',
    wallpaperId: 'wp-wageeh-watermark',
    wishlistIds: [],
    cart: [],
    notifications: [],
  };
}

function loadCachedCloud(): Partial<StoreCloudData> {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) return JSON.parse(raw) as Partial<StoreCloudData>;
  } catch {
    // ignore
  }
  return {};
}

export default function App() {
  const isOnline = useOnlineStatus();
  const initialPrefs = useMemo(() => loadUserPrefs(), []);
  const initialCache = useMemo(() => loadCachedCloud(), []);

  // Store cloud-synced state
  const [settings, setSettings] = useState<StoreSettings>(
    initialCache.settings ? { ...DEFAULT_STORE_SETTINGS, ...initialCache.settings } : DEFAULT_STORE_SETTINGS
  );
  const [deletedDefaultIds, setDeletedDefaultIds] = useState<string[]>(
    initialCache.deletedDefaultIds || []
  );
  const [deletedProductsHistory, setDeletedProductsHistory] = useState<Product[]>(
    initialCache.deletedProductsHistory || []
  );
  const [products, setProducts] = useState<Product[]>(() =>
    mergeCatalogWithDefaults(
      DEFAULT_PRODUCTS,
      initialCache.products,
      initialCache.deletedDefaultIds || []
    )
  );
  const [tickerNews, setTickerNews] = useState<TickerNewsItem[]>(
    initialCache.tickerNews?.length ? initialCache.tickerNews : DEFAULT_TICKER_NEWS
  );
  const [orders, setOrders] = useState<Order[]>(initialCache.orders || []);
  const [userReports, setUserReports] = useState<UserReport[]>(initialCache.userReports || []);
  const [stockAlerts, setStockAlerts] = useState<StockAlertSubscription[]>(
    initialCache.stockAlerts || []
  );
  const [aiKnowledgeBase, setAiKnowledgeBase] = useState<AiKnowledgeItem[]>(() => {
    const cachedKb = Array.isArray(initialCache.aiKnowledgeBase) ? initialCache.aiKnowledgeBase : [];
    const usableCached =
      initialCache.aiKnowledgeVersion === AI_KNOWLEDGE_VERSION
        ? cachedKb
        : cachedKb.filter((i) => i.isCustom);
    return mergeAiKnowledgeWithDefaults(usableCached, DEFAULT_AI_KNOWLEDGE_BASE);
  });
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>({
    state: 'connecting',
    fromCache: true,
    knowledgeCount: DEFAULT_AI_KNOWLEDGE_BASE.length,
    projectId: FIREBASE_PROJECT_ID,
  });
  const autoSeededCloudRef = useRef(false);
  const [adminPin, setAdminPin] = useState<string>(
    initialCache.adminPin && initialCache.adminPin !== '1020304050'
      ? initialCache.adminPin
      : DEFAULT_ADMIN_PIN
  );

  // User local state
  const [lang, setLang] = useState<Language>(initialPrefs.lang);
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialPrefs.themeMode);
  const [accentColor, setAccentColor] = useState<AccentColor>(initialPrefs.accentColor || 'gold');
  const [selectedWallpaperId, setSelectedWallpaperId] = useState<string>(initialPrefs.wallpaperId);
  const [wishlistIds, setWishlistIds] = useState<string[]>(initialPrefs.wishlistIds);
  const [notifications, setNotifications] = useState<UserNotification[]>(
    initialPrefs.notifications || []
  );
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    const map = new Map(products.map((p) => [p.id, p]));
    return (initialPrefs.cart || [])
      .map((c): CartItem | null => {
        const prod = map.get(c.productId);
        return prod
          ? { product: prod, quantity: c.quantity, ...(c.selectedColor ? { selectedColor: c.selectedColor } : {}) }
          : null;
      })
      .filter((x): x is CartItem => x !== null);
  });

  // Navigation & Modal state
  const [activeHub, setActiveHub] = useState<HubKey>('home');
  const [selectedCategory, setSelectedCategory] = useState<BrandCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [taxFilter, setTaxFilter] = useState<'all' | 'exempt' | 'taxed'>('all');
  const [sortBy, setSortBy] = useState<SortByOption>('featured');
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [compareList, setCompareList] = useState<Product[]>([]);
  const [toolsModalOpen, setToolsModalOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<SmartToolKey>('compare');
  const [cartOpen, setCartOpen] = useState(false);
  const [userSettingsOpen, setUserSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const isolatedSessionId = useMemo(() => getOrCreateIsolatedSessionId(), []);
  const initialMemoryLoad = useMemo(
    () => loadIsolatedUserMemory(isolatedSessionId),
    [isolatedSessionId]
  );
  const defaultWelcomeMsg: ChatMessage = {
    id: 'welcome-1',
    sender: 'ai',
    text: 'أهلاً بيك يا فندم في G Store / وجيه ستور (وجيه لخدمات المحمول)! ❤️📱\nأنا "جيفي" مساعدك الذكي المتطور: اسألني عن أي موبايل، قارن أجهزة، اعرف الأسعار الرسمية والاسترشادية وحالة الضريبة، أو اسألني في أي موضوع عام (علوم، برمجة، تعليم، أو دردشة وهزار مصري 😂💛).',
    timestamp: new Date().toISOString(),
  };
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    initialMemoryLoad.messages.length > 0 ? initialMemoryLoad.messages : [defaultWelcomeMsg]
  );
  const [sessionMemory, setSessionMemory] = useState<SessionMemoryState>(
    () => initialMemoryLoad.memory
  );
  const [restoredMemoryNotice, setRestoredMemoryNotice] = useState<boolean>(
    initialMemoryLoad.restoredFromBackup
  );
  const [moduleHealth, setModuleHealth] = useState<Record<AppModuleId, ModuleHealthInfo>>(
    () => createInitialModuleHealth()
  );
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const deliveredAlertIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem('givy_delivered_alerts_v1');
        return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
      } catch {
        return new Set<string>();
      }
    })()
  );

  const deliverFulfilledStockAlerts = (alerts: StockAlertSubscription[]) => {
    const matchesForThisUser = alerts.filter(
      (sa) =>
        sa.fulfilled === true &&
        !deliveredAlertIdsRef.current.has(sa.id) &&
        (!sa.requesterSessionId || sa.requesterSessionId === isolatedSessionId)
    );
    if (matchesForThisUser.length === 0) return;

    for (const sa of matchesForThisUser) {
      deliveredAlertIdsRef.current.add(sa.id);
      const productLabel = sa.fulfilledProductName || sa.modelTitle;
      const priceLabel = sa.fulfilledProductPrice
        ? ` بسعر ${formatEGP(sa.fulfilledProductPrice, 'ar')}`
        : '';
      const notifTitle = `توفر الآن: ${productLabel} 🎉`;
      const notifBody = `الموديل اللي سألت عنه (${sa.modelTitle}) وصل مخزون وجيه ستور الآن${priceLabel}! تقدر تطلبه فوراً.`;

      setNotifications((prev) => [
        {
          id: `notif-restock-${sa.id}`,
          title: notifTitle,
          body: notifBody,
          type: 'restock',
          read: false,
          createdAt: sa.fulfilledAt || new Date().toISOString(),
        },
        ...prev,
      ]);

      setChatMessages((prev) => [
        ...prev,
        {
          id: `ai-restock-${sa.id}`,
          sender: 'ai',
          text: `🔔🎉 **خبر حلو يا فندم!** الموديل **${productLabel}** اللي سألت عنه قبل كده وطلبت إشعاره توفر الآن رسمياً في مخزون وجيه ستور${priceLabel}! ❤️📱\nتقدر تطلبه دلوقتي أو تسألني عن تفاصيله وضريبته فوراً!`,
          timestamp: sa.fulfilledAt || new Date().toISOString(),
          isOrderNotification: true,
        },
      ]);

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(notifTitle, { body: notifBody });
        } catch {
          // ignore notification constructor errors in restricted iframes
        }
      }
    }

    try {
      localStorage.setItem(
        'givy_delivered_alerts_v1',
        JSON.stringify(Array.from(deliveredAlertIdsRef.current).slice(-200))
      );
    } catch {
      // ignore storage quota errors
    }
  };

  // Persist isolated per-user conversation memory & backup snapshot
  useEffect(() => {
    saveIsolatedUserMemory(isolatedSessionId, sessionMemory, chatMessages);
  }, [isolatedSessionId, sessionMemory, chatMessages]);

  // Periodically check server module health on boot
  useEffect(() => {
    fetch('/api/health/modules')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.modules && Array.isArray(data.modules)) {
          setModuleHealth((prev) => {
            const next = { ...prev };
            for (const m of data.modules as ModuleHealthInfo[]) {
              next[m.id] = m;
            }
            return next;
          });
        }
      })
      .catch(() => {});
  }, []);

  // Apply Language RTL/LTR
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Apply 6 Lighting Themes + Accent Color to <html>
  useEffect(() => {
    const applyTheme = () => {
      const effective = resolveEffectiveTheme(themeMode);
      const root = document.documentElement;
      root.classList.remove(
        'theme-day',
        'theme-evening',
        'theme-sky',
        'theme-modern-dark',
        'theme-amoled',
        'dark'
      );
      root.classList.add(`theme-${effective}`);
      if (isDarkEffectiveTheme(effective)) {
        root.classList.add('dark');
      }
      root.setAttribute('data-accent', accentColor);
    };
    applyTheme();
    if (themeMode === 'auto') {
      const timer = setInterval(applyTheme, 60000);
      return () => clearInterval(timer);
    }
  }, [themeMode, accentColor]);

  // Persist user preferences locally
  useEffect(() => {
    try {
      const payload: UserPrefs = {
        lang,
        themeMode,
        accentColor,
        wallpaperId: selectedWallpaperId,
        wishlistIds,
        cart: cartItems.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          ...(c.selectedColor ? { selectedColor: c.selectedColor } : {}),
        })),
        notifications,
      };
      localStorage.setItem(USER_PREFS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [lang, themeMode, accentColor, selectedWallpaperId, wishlistIds, cartItems, notifications]);

  // Cache cloud data locally
  useEffect(() => {
    try {
      const cache: Partial<StoreCloudData> = {
        settings,
        products,
        deletedDefaultIds,
        deletedProductsHistory,
        tickerNews,
        orders,
        userReports,
        stockAlerts,
        aiKnowledgeBase,
        aiKnowledgeVersion: AI_KNOWLEDGE_VERSION,
        adminPin,
      };
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // ignore
    }
  }, [
    settings,
    products,
    deletedDefaultIds,
    deletedProductsHistory,
    tickerNews,
    orders,
    userReports,
    stockAlerts,
    aiKnowledgeBase,
    adminPin,
  ]);

  // Subscribe to Firebase Firestore real-time cloud sync (shared across ALL users worldwide)
  useEffect(() => {
    const unsub = subscribeCloudData(
      (cloud, meta) => {
        const c = (cloud || {}) as Partial<StoreCloudData>;
        if (c.settings) {
          setSettings({ ...DEFAULT_STORE_SETTINGS, ...c.settings });
        }
        const nextDeletedIds = Array.isArray(c.deletedDefaultIds) ? c.deletedDefaultIds : [];
        if (Array.isArray(c.deletedDefaultIds)) {
          setDeletedDefaultIds(nextDeletedIds);
        }
        if (Array.isArray(c.deletedProductsHistory)) {
          setDeletedProductsHistory(c.deletedProductsHistory);
        }
        if (Array.isArray(c.products)) {
          setProducts(mergeCatalogWithDefaults(DEFAULT_PRODUCTS, c.products, nextDeletedIds));
        }
        if (Array.isArray(c.tickerNews) && c.tickerNews.length > 0) {
          setTickerNews(c.tickerNews);
        }
        if (Array.isArray(c.orders)) {
          setOrders(c.orders);
        }
        if (Array.isArray(c.userReports)) {
          setUserReports(c.userReports);
        }
        if (Array.isArray(c.stockAlerts)) {
          setStockAlerts(c.stockAlerts);
          deliverFulfilledStockAlerts(c.stockAlerts);
        }
        if (
          typeof c.adminPin === 'string' &&
          c.adminPin.length === 10 &&
          c.adminPin !== '1020304050'
        ) {
          setAdminPin(c.adminPin);
        }

        const cloudKb = Array.isArray(c.aiKnowledgeBase) ? c.aiKnowledgeBase : [];
        const cloudVersion = typeof c.aiKnowledgeVersion === 'number' ? c.aiKnowledgeVersion : 0;

        let activeKb: AiKnowledgeItem[];
        if (cloudVersion >= AI_KNOWLEDGE_VERSION && cloudKb.length > 0) {
          activeKb = cloudKb;
        } else {
          // Preserve any custom admin Q&As while upgrading/seeding the full 660+ Q&As
          const customCloudItems = cloudKb.filter((i) => i.isCustom);
          activeKb = mergeAiKnowledgeWithDefaults(customCloudItems, DEFAULT_AI_KNOWLEDGE_BASE);
        }
        setAiKnowledgeBase(activeKb);

        setCloudSyncStatus({
          state: meta.fromCache ? 'connecting' : 'synced',
          fromCache: meta.fromCache,
          lastSyncedAt: new Date().toISOString(),
          knowledgeCount: activeKb.length,
          projectId: FIREBASE_PROJECT_ID,
        });

        // Auto-seed the complete 660+ Q&A KB & missing store defaults to Firestore on server connection
        // so EVERY user globally receives the exact same Q&As, emojis, and store info!
        if (!meta.fromCache && !autoSeededCloudRef.current) {
          const needsSeed =
            !meta.exists ||
            cloudKb.length === 0 ||
            cloudVersion < AI_KNOWLEDGE_VERSION ||
            !c.settings ||
            !Array.isArray(c.tickerNews);

          if (needsSeed) {
            autoSeededCloudRef.current = true;
            const patch: Partial<StoreCloudData> = {
              aiKnowledgeBase: activeKb,
              aiKnowledgeVersion: AI_KNOWLEDGE_VERSION,
              lastUpdated: new Date().toISOString(),
            };
            if (!c.settings) patch.settings = DEFAULT_STORE_SETTINGS;
            if (!Array.isArray(c.tickerNews)) patch.tickerNews = DEFAULT_TICKER_NEWS;
            void saveCloudData(patch).catch(() => {
              autoSeededCloudRef.current = false;
            });
          }
        }
      },
      (err) => {
        setCloudSyncStatus((prev) => ({
          ...prev,
          state: navigator.onLine ? 'error' : 'offline',
          errorMessage: err instanceof Error ? err.message : 'Sync interrupted',
        }));
      }
    );
    return () => unsub();
  }, []);

  const persistCloudPatch = async (patch: Partial<StoreCloudData>) => {
    try {
      await Promise.race([
        saveCloudData({
          ...patch,
          lastUpdated: new Date().toISOString(),
        }),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    } catch {
      // IndexedDB persistence + localStorage cache still preserve changes offline
    }
  };

  const handleSaveAiKnowledgeBase = async (nextKb: AiKnowledgeItem[]) => {
    setAiKnowledgeBase(nextKb);
    await saveCloudData({
      aiKnowledgeBase: nextKb,
      aiKnowledgeVersion: AI_KNOWLEDGE_VERSION,
      lastUpdated: new Date().toISOString(),
    });
    setCloudSyncStatus((prev) => ({
      ...prev,
      state: 'synced',
      fromCache: false,
      lastSyncedAt: new Date().toISOString(),
      knowledgeCount: nextKb.length,
    }));
  };

  const handleVerifyCloudSync = async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const merged = mergeAiKnowledgeWithDefaults(
        aiKnowledgeBase.filter((i) => i.isCustom),
        DEFAULT_AI_KNOWLEDGE_BASE
      );
      const finalList = aiKnowledgeBase.length >= merged.length ? aiKnowledgeBase : merged;
      await saveCloudData({
        aiKnowledgeBase: finalList,
        aiKnowledgeVersion: AI_KNOWLEDGE_VERSION,
        settings,
        tickerNews,
        lastUpdated: new Date().toISOString(),
      });
      const check = await verifyCloudConnection();
      if (!check.ok || !check.exists) {
        setCloudSyncStatus((prev) => ({
          ...prev,
          state: 'error',
          errorMessage: check.error || 'تعذر الوصول إلى السيرفر',
        }));
        return {
          ok: false,
          message: `تعذر التحقق من السيرفر: ${check.error || 'تحقق من الإنترنت'}`,
        };
      }
      const remoteKb = Array.isArray(check.data?.aiKnowledgeBase)
        ? (check.data?.aiKnowledgeBase as AiKnowledgeItem[])
        : finalList;
      setAiKnowledgeBase(remoteKb);
      setCloudSyncStatus({
        state: 'synced',
        fromCache: false,
        lastSyncedAt: new Date().toISOString(),
        knowledgeCount: remoteKb.length,
        projectId: FIREBASE_PROJECT_ID,
      });
      return {
        ok: true,
        message: `تم التحقق من الاتصال المباشر بالسحابة (${FIREBASE_PROJECT_ID}) ومزامنة ${remoteKb.length} سؤال وإجابة لجميع المستخدمين ✓`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'فشل الاتصال بالسحابة',
      };
    }
  };

  // Filtered products
  const visibleProducts = useMemo(
    () =>
      filterProducts(products, deletedDefaultIds, {
        category: selectedCategory,
        searchQuery,
        taxFilter,
        sortBy,
      }),
    [products, deletedDefaultIds, selectedCategory, searchQuery, taxFilter, sortBy]
  );

  // Handlers
  const handleSelectHub = (hub: HubKey) => {
    setActiveHub(hub);
    if (hub === 'home') {
      setSelectedCategory('all');
      setTaxFilter('all');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (hub === 'categories') {
      document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
    } else if (hub === 'deals') {
      setSelectedCategory('deals');
      document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
    } else if (hub === 'tools') {
      setActiveTool('compare');
      setToolsModalOpen(true);
    } else if (hub === 'cart') {
      setCartOpen(true);
    } else if (hub === 'admin') {
      setAdminOpen(true);
    }
  };

  const handleAddToCart = (product: Product, selectedColor?: string) => {
    const normalizedColor = selectedColor || product.colors?.[0];
    setCartItems((prev) => {
      const existing = prev.find(
        (i) => i.product.id === product.id && (i.selectedColor || '') === (normalizedColor || '')
      );
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id && (i.selectedColor || '') === (normalizedColor || '')
            ? { ...i, quantity: i.quantity + 1 }
            : i
        );
      }
      return [...prev, { product, quantity: 1, selectedColor: normalizedColor }];
    });
  };

  const handleUpdateCartQty = (productId: string, delta: number, selectedColor?: string) => {
    setCartItems((prev) =>
      prev
        .map((i) =>
          i.product.id === productId &&
          (selectedColor === undefined || (i.selectedColor || '') === (selectedColor || ''))
            ? { ...i, quantity: i.quantity + delta }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
  };

  const handleUpdateCartColor = (
    productId: string,
    currentColor: string | undefined,
    nextColor: string
  ) => {
    setCartItems((prev) =>
      prev.map((i) =>
        i.product.id === productId && (i.selectedColor || '') === (currentColor || '')
          ? { ...i, selectedColor: nextColor }
          : i
      )
    );
  };

  const handleRemoveCartItem = (productId: string, selectedColor?: string) => {
    setCartItems((prev) =>
      prev.filter(
        (i) =>
          !(
            i.product.id === productId &&
            (selectedColor === undefined || (i.selectedColor || '') === (selectedColor || ''))
          )
      )
    );
  };

  const handleToggleWishlist = (id: string) => {
    setWishlistIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleToggleCompare = (product: Product) => {
    setCompareList((prev) => {
      const exists = prev.some((p) => p.id === product.id);
      if (exists) return prev.filter((p) => p.id !== product.id);
      const next = [...prev.slice(-1), product];
      if (next.length === 2) {
        setActiveTool('compare');
        setToolsModalOpen(true);
      }
      return next;
    });
  };

  const handleOrderCreated = async (order: Order) => {
    const nextOrders = [order, ...orders];
    setOrders(nextOrders);
    await persistCloudPatch({ orders: nextOrders });
    // Silent on new order: no noisy AI alert until admin ships or delivers!
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    const nextOrders = orders.map((o) =>
      o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o
    );
    setOrders(nextOrders);
    await persistCloudPatch({ orders: nextOrders });

    if (status === 'shipped') {
      const body =
        'خبر حلو يا فندم! تم شحن طلبيتك من وجيه لخدمات الهاتف المحمول وهي الآن في الطريق للتوصيل إليك. خليك قريب من تليفونك المندوب هيتواصل معاك! 🚚✨';
      setChatMessages((prev) => [
        ...prev,
        {
          id: `ship-${Date.now()}`,
          sender: 'ai',
          text: body,
          timestamp: new Date().toISOString(),
          isOrderNotification: true,
        },
      ]);
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: `تم شحن طلبك (${targetOrder?.trackingCode || ''})`,
          body,
          type: 'order-shipped',
          read: false,
          createdAt: new Date().toISOString(),
          orderId,
        },
        ...prev,
      ]);
    } else if (status === 'delivered') {
      const body =
        'تم تسليم واستلام طلبيتك بنجاح! 🎉 نتمنى لك تجربة رائعة مع جهازك الجديد من وجيه لخدمات الهاتف المحمول، ولو احتجت أي مساعدة أو استفسار إحنا معاك في أي وقت! ❤️📱';
      setChatMessages((prev) => [
        ...prev,
        {
          id: `del-${Date.now()}`,
          sender: 'ai',
          text: body,
          timestamp: new Date().toISOString(),
          isOrderNotification: true,
        },
      ]);
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: `تم توصيل طلبك بنجاح (${targetOrder?.trackingCode || ''})`,
          body,
          type: 'order-delivered',
          read: false,
          createdAt: new Date().toISOString(),
          orderId,
        },
        ...prev,
      ]);
    }
  };

  const handleSaveBugReport = async (reportText: string) => {
    const newReport: UserReport = {
      id: `rep-${Date.now()}`,
      message: reportText,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    const nextReports = [newReport, ...userReports];
    setUserReports(nextReports);
    await persistCloudPatch({ userReports: nextReports });
  };

  const handleRecordIncident = async (incident: IncidentReport) => {
    setIncidents((prev) => [incident, ...prev].slice(0, 50));
    try {
      await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(incident),
      });
    } catch {
      // fallback already kept in client state
    }
    try {
      await saveCloudData(incident, `givy_incidents/${incident.id}`);
    } catch {
      // safe non-blocking
    }
  };

  const handleResolveReport = async (reportId: string) => {
    const nextReports = userReports.map((r) =>
      r.id === reportId
        ? { ...r, status: 'resolved' as const, resolvedAt: new Date().toISOString() }
        : r
    );
    setUserReports(nextReports);
    await persistCloudPatch({ userReports: nextReports });
    setNotifications((prev) => [
      {
        id: `notif-rep-${Date.now()}`,
        title: 'تم حل بلاغك الفني ✅',
        body: 'شكراً لتواصلك! إدارة وجيه ستور راجعت بلاغك وتم حل المشكلة بنجاح.',
        type: 'report-resolved',
        read: false,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleDeleteReport = async (reportId: string) => {
    const nextReports = userReports.filter((r) => r.id !== reportId);
    setUserReports(nextReports);
    await persistCloudPatch({ userReports: nextReports });
  };

  const handleReserveStockAlert = async (newsItem: TickerNewsItem, phone?: string) => {
    const sub: StockAlertSubscription = {
      id: `alert-${Date.now()}`,
      newsId: newsItem.id,
      modelTitle: newsItem.title,
      normalizedKey: normalizeModelMatchKey(newsItem.title),
      requesterSessionId: isolatedSessionId,
      source: 'ticker',
      phone: phone?.trim() || undefined,
      createdAt: new Date().toISOString(),
      fulfilled: false,
    };
    const nextAlerts = [sub, ...stockAlerts];
    setStockAlerts(nextAlerts);
    await persistCloudPatch({ stockAlerts: nextAlerts });
  };

  const handleAutoSubscribeStockAlert = async (
    modelTitle: string,
    phone?: string
  ): Promise<StockAlertSubscription> => {
    const { alert, nextAlerts } = upsertGivyStockAlert({
      modelTitle,
      sessionId: isolatedSessionId,
      stockAlerts,
      phone,
    });
    setStockAlerts(nextAlerts);
    await persistCloudPatch({ stockAlerts: nextAlerts });
    return alert;
  };

  const handleSaveProduct = async (product: Product) => {
    const exists = products.some((p) => p.id === product.id);
    const nextProducts = exists
      ? products.map((p) => (p.id === product.id ? product : p))
      : [product, ...products];

    const { nextAlerts, newlyFulfilled } = matchAndFulfillStockAlerts(product, stockAlerts);
    if (newlyFulfilled.length > 0) {
      setStockAlerts(nextAlerts);
      deliverFulfilledStockAlerts(newlyFulfilled);
    }

    setProducts(nextProducts);
    await persistCloudPatch({
      products: nextProducts,
      ...(newlyFulfilled.length > 0 ? { stockAlerts: nextAlerts } : {}),
    });
  };

  const handleDeleteProduct = async (productId: string) => {
    const clean = removeProductCleanly(
      products,
      deletedDefaultIds,
      deletedProductsHistory,
      productId
    );
    setProducts(clean.products);
    setDeletedDefaultIds(clean.deletedDefaultIds);
    setDeletedProductsHistory(clean.deletedProductsHistory);
    setCartItems((prev) => prev.filter((c) => c.product.id !== productId));
    if (detailProduct?.id === productId) setDetailProduct(null);
    await persistCloudPatch({
      products: clean.products,
      deletedDefaultIds: clean.deletedDefaultIds,
      deletedProductsHistory: clean.deletedProductsHistory,
    });
  };

  const handleRestoreProduct = async (productId: string) => {
    const restored = restoreDeletedProduct(
      products,
      deletedDefaultIds,
      deletedProductsHistory,
      productId
    );
    const restoredProd = restored.products.find((p) => p.id === productId);
    let nextAlerts = stockAlerts;
    let newlyFulfilled: StockAlertSubscription[] = [];
    if (restoredProd) {
      const matchRes = matchAndFulfillStockAlerts(restoredProd, stockAlerts);
      nextAlerts = matchRes.nextAlerts;
      newlyFulfilled = matchRes.newlyFulfilled;
      if (newlyFulfilled.length > 0) {
        setStockAlerts(nextAlerts);
        deliverFulfilledStockAlerts(newlyFulfilled);
      }
    }
    setProducts(restored.products);
    setDeletedDefaultIds(restored.deletedDefaultIds);
    setDeletedProductsHistory(restored.deletedProductsHistory);
    await persistCloudPatch({
      products: restored.products,
      deletedDefaultIds: restored.deletedDefaultIds,
      deletedProductsHistory: restored.deletedProductsHistory,
      ...(newlyFulfilled.length > 0 ? { stockAlerts: nextAlerts } : {}),
    });
  };

  // Wallpaper background style
  const activeWallpaper = [...DEFAULT_WALLPAPERS, ...(settings.customWallpapers || [])].find(
    (w) => w.id === selectedWallpaperId
  );

  const totalCartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);
  const unreadNotifsCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="relative min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
        backgroundImage:
          activeWallpaper?.type === 'custom' && activeWallpaper.url
            ? `linear-gradient(rgba(0,0,0,0.28), rgba(0,0,0,0.28)), url(${activeWallpaper.url})`
            : activeWallpaper?.type === 'pattern' && activeWallpaper.cssBackground !== 'none'
              ? activeWallpaper.cssBackground
              : undefined,
        backgroundSize: activeWallpaper?.type === 'custom' ? 'cover' : '24px 24px',
        backgroundAttachment: activeWallpaper?.type === 'custom' ? 'fixed' : undefined,
      }}
    >
      {/* Subtle Wageeh Official Watermark Layer when watermark wallpaper is active */}
      {(!activeWallpaper || activeWallpaper.type === 'watermark') && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 opacity-[0.035] bg-center bg-no-repeat"
          style={{
            backgroundImage: `url(${settings.logoUrl || OFFICIAL_LOGO_URL})`,
            backgroundSize: '340px 340px',
          }}
        />
      )}

      {/* Offline Status Banner */}
      {!isOnline && (
        <div className="bg-amber-500 px-4 py-1.5 text-center text-xs font-extrabold text-[#111317]">
          {lang === 'ar'
            ? 'أنت الآن في وضع عدم الاتصال — يتم تصفح البيانات المخزنة محلياً بأمان'
            : 'Offline Mode — Using cached store catalog'}
        </div>
      )}

      <div className="relative z-10 flex-1 flex flex-col">
        <Header
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          settings={settings}
          unreadNotificationsCount={unreadNotifsCount}
          onOpenUserSettings={() => setUserSettingsOpen(true)}
          onGoHome={() => handleSelectHub('home')}
        />

        <LiveBrandTicker
          items={tickerNews}
          lang={lang}
          reservedNewsIds={stockAlerts.map((a) => a.newsId)}
          onReserveAlert={handleReserveStockAlert}
        />

        <main className="flex-1">
          <PromoCinemaBox settings={settings} lang={lang} />

          <CircularHubs
            activeHub={activeHub}
            onSelectHub={handleSelectHub}
            cartCount={totalCartCount}
            newOrdersCount={orders.filter((o) => o.status === 'new').length}
            lang={lang}
          />

          <ProductGrid
            products={visibleProducts}
            lang={lang}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            taxFilter={taxFilter}
            onChangeTaxFilter={setTaxFilter}
            sortBy={sortBy}
            onChangeSortBy={setSortBy}
            wishlistIds={wishlistIds}
            compareIds={compareList.map((p) => p.id)}
            onToggleWishlist={handleToggleWishlist}
            onToggleCompare={handleToggleCompare}
            onAddToCart={handleAddToCart}
            onOpenDetail={setDetailProduct}
            logoUrl={settings.logoUrl}
          />
        </main>

        {/* Footer */}
        <footer
          className="border-t pt-6 pb-28 px-4 text-center text-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <img
                src={settings.logoUrl || OFFICIAL_LOGO_URL}
                alt="Wageeh Mobile Store"
                className="h-7 w-7 rounded-full object-cover ring-1 ring-[#FFCC00]"
              />
              <span className="font-extrabold">
                {lang === 'ar' ? settings.storeName : settings.storeNameEn}
              </span>
            </div>
            <p className="opacity-75">
              {lang === 'ar' ? settings.address : settings.addressEn} · {settings.openingHour} –{' '}
              {settings.closingHour}
            </p>
            <div className="flex items-center gap-3 font-bold">
              {settings.mapsUrl && (
                <a href={settings.mapsUrl} target="_blank" rel="noreferrer" className="hover:text-[#FFCC00]">
                  {lang === 'ar' ? 'خريطة الفرع' : 'Maps'}
                </a>
              )}
              {settings.facebookUrl && (
                <a href={settings.facebookUrl} target="_blank" rel="noreferrer" className="hover:text-[#FFCC00]">
                  Facebook
                </a>
              )}
              {settings.tiktokUrl && (
                <a href={settings.tiktokUrl} target="_blank" rel="noreferrer" className="hover:text-[#FFCC00]">
                  TikTok
                </a>
              )}
            </div>
          </div>
        </footer>
      </div>

      {/* Floating Controls */}
      <AIAssistantWidget
        isOpen={aiOpen}
        onToggle={() => setAiOpen((prev) => !prev)}
        messages={chatMessages}
        onAppendMessage={(msg) => setChatMessages((prev) => [...prev, msg])}
        onResetConversation={() => {
          const freshMem = createEmptySessionMemory(isolatedSessionId);
          setSessionMemory(freshMem);
          setChatMessages([defaultWelcomeMsg]);
          setRestoredMemoryNotice(false);
        }}
        sessionMemory={sessionMemory}
        onUpdateSessionMemory={setSessionMemory}
        restoredMemoryNotice={restoredMemoryNotice}
        moduleHealth={moduleHealth}
        onUpdateModuleHealth={setModuleHealth}
        onRecordIncident={handleRecordIncident}
        onVerifyCloudSync={handleVerifyCloudSync}
        isOnline={isOnline}
        products={products}
        deletedProductsHistory={deletedProductsHistory}
        knowledgeBase={aiKnowledgeBase}
        cloudSyncStatus={cloudSyncStatus}
        settings={settings}
        lang={lang}
        cartItems={cartItems}
        orders={orders}
        tickerNews={tickerNews}
        stockAlerts={stockAlerts}
        onAutoSubscribeStockAlert={handleAutoSubscribeStockAlert}
        onSaveBugReport={handleSaveBugReport}
        onAddToCart={handleAddToCart}
        onOpenProduct={(p) => {
          setAiOpen(false);
          setDetailProduct(p);
        }}
      />

      <FloatingWhatsApp settings={settings} lang={lang} />

      <BottomCircularDock
        lang={lang}
        activeTab={
          userSettingsOpen
            ? 'settings'
            : cartOpen
              ? 'cart'
              : selectedCategory === 'accessories'
                ? 'accessories'
                : selectedCategory !== 'all' || sortBy !== 'featured'
                  ? 'catalog'
                  : 'home'
        }
        selectedCategory={selectedCategory}
        sortBy={sortBy}
        cartCount={totalCartCount}
        unreadNotificationsCount={unreadNotifsCount}
        onGoHome={() => handleSelectHub('home')}
        onOpenCart={() => setCartOpen(true)}
        onSelectCategory={setSelectedCategory}
        onChangeSortBy={setSortBy}
        onOpenSettings={() => setUserSettingsOpen(true)}
      />

      {/* Modals & Drawers */}
      <ProductDetailModal
        product={detailProduct}
        lang={lang}
        onClose={() => setDetailProduct(null)}
        onAddToCart={handleAddToCart}
        logoUrl={settings.logoUrl}
      />

      <SmartToolsModal
        isOpen={toolsModalOpen}
        initialTool={activeTool}
        onClose={() => setToolsModalOpen(false)}
        products={products}
        compareList={compareList}
        wishlistIds={wishlistIds}
        orders={orders}
        settings={settings}
        lang={lang}
        onAddToCart={handleAddToCart}
        onToggleWishlist={handleToggleWishlist}
      />

      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cartItems}
        lang={lang}
        settings={settings}
        onUpdateQty={handleUpdateCartQty}
        onUpdateColor={handleUpdateCartColor}
        onRemoveItem={handleRemoveCartItem}
        onOrderCreated={handleOrderCreated}
        onClearCart={() => setCartItems([])}
      />

      <UserSettingsModal
        isOpen={userSettingsOpen}
        onClose={() => setUserSettingsOpen(false)}
        lang={lang}
        themeMode={themeMode}
        onChangeTheme={setThemeMode}
        accentColor={accentColor}
        onChangeAccentColor={setAccentColor}
        selectedWallpaperId={selectedWallpaperId}
        onSelectWallpaper={setSelectedWallpaperId}
        settings={settings}
        notifications={notifications}
        onMarkAllRead={() =>
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
        }
        compareList={compareList}
        onOpenCompareTool={() => {
          setActiveTool('compare');
          setToolsModalOpen(true);
        }}
      />

      <AdminPanel
        isOpen={adminOpen}
        onClose={() => setAdminOpen(false)}
        lang={lang}
        adminPin={adminPin}
        onUpdateAdminPin={async (nextPin) => {
          setAdminPin(nextPin);
          await persistCloudPatch({ adminPin: nextPin });
        }}
        settings={settings}
        onUpdateSettings={async (next) => {
          setSettings(next);
          await persistCloudPatch({ settings: next });
        }}
        products={products}
        deletedProductsHistory={deletedProductsHistory}
        onSaveProduct={handleSaveProduct}
        onDeleteProduct={handleDeleteProduct}
        onRestoreProduct={handleRestoreProduct}
        tickerNews={tickerNews}
        onSaveTickerNews={async (next) => {
          setTickerNews(next);
          await persistCloudPatch({ tickerNews: next });
        }}
        stockAlerts={stockAlerts}
        orders={orders}
        onUpdateOrderStatus={handleUpdateOrderStatus}
        userReports={userReports}
        onResolveReport={handleResolveReport}
        onDeleteReport={handleDeleteReport}
        aiKnowledgeBase={aiKnowledgeBase}
        cloudSyncStatus={cloudSyncStatus}
        onSaveAiKnowledgeBase={handleSaveAiKnowledgeBase}
        onVerifyCloudSync={handleVerifyCloudSync}
        moduleHealth={moduleHealth}
        onUpdateModuleHealth={setModuleHealth}
        incidents={incidents}
      />
    </div>
  );
}
