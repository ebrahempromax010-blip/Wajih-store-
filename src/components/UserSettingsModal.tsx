import React from 'react';
import {
  Award,
  Bell,
  Building2,
  Clock,
  GitCompare,
  Image as ImageIcon,
  MapPin,
  Moon,
  Palette,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Sunset,
  X,
} from 'lucide-react';
import type {
  AccentColor,
  Language,
  Product,
  StoreSettings,
  ThemeMode,
  UserNotification,
  WallpaperOption,
} from '../types/store';
import { DEFAULT_WALLPAPERS } from '../data/defaultCatalog';

interface UserSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  themeMode: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  accentColor: AccentColor;
  onChangeAccentColor: (accent: AccentColor) => void;
  selectedWallpaperId: string;
  onSelectWallpaper: (id: string) => void;
  settings: StoreSettings;
  notifications: UserNotification[];
  onMarkAllRead: () => void;
  compareList: Product[];
  onOpenCompareTool: () => void;
}

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  isOpen,
  onClose,
  lang,
  themeMode,
  onChangeTheme,
  accentColor,
  onChangeAccentColor,
  selectedWallpaperId,
  onSelectWallpaper,
  settings,
  notifications,
  onMarkAllRead,
  compareList,
  onOpenCompareTool,
}) => {
  if (!isOpen) return null;

  const allWallpapers: WallpaperOption[] = [
    ...DEFAULT_WALLPAPERS,
    ...(settings.customWallpapers || []),
  ];

  const themeOptions: Array<{
    key: ThemeMode;
    ar: string;
    en: string;
    descAr: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'auto',
      ar: 'الوضع الذكي التلقائي (AI)',
      en: 'AI Smart Auto-Lighting',
      descAr: 'يتغير تلقائياً حسب وقت اليوم (نهار مشرق، مساء دافئ، ليل مريح للعين)',
      icon: <Sparkles className="h-4 w-4 text-[#FFCC00]" />,
    },
    {
      key: 'day',
      ar: 'النهار المشرق',
      en: 'Bright Day',
      descAr: 'أبيض ناصع ولمسات ذهبية واضحة',
      icon: <Sun className="h-4 w-4 text-amber-500" />,
    },
    {
      key: 'sky',
      ar: 'اللون السماوي المشرق',
      en: 'Sky Blue Light',
      descAr: 'خلفية سماوية هادئة ومريحة للعين في الإضاءة الساطعة',
      icon: <Sun className="h-4 w-4 text-sky-500" />,
    },
    {
      key: 'evening',
      ar: 'المساء الدافئ',
      en: 'Warm Evening',
      descAr: 'كريمي دافئ مريح للعين في المساء',
      icon: <Sunset className="h-4 w-4 text-orange-500" />,
    },
    {
      key: 'modern-dark',
      ar: 'الوضع الداكن العصري',
      en: 'Modern Dark',
      descAr: 'رمادي فحمي فاخر مع الإضاءة الذهبية',
      icon: <Moon className="h-4 w-4 text-slate-400" />,
    },
    {
      key: 'amoled',
      ar: 'الليل الدامس (AMOLED)',
      en: 'AMOLED Night',
      descAr: 'أسود حالك موفر للبطارية مع إضاءة ذهبية',
      icon: <Moon className="h-4 w-4 text-[#FFCC00]" />,
    },
  ];

  const accentSwatches: Array<{
    key: AccentColor;
    ar: string;
    en: string;
    hex: string;
  }> = [
    { key: 'gold', ar: 'ذهبي وجيه', en: 'Wageeh Gold', hex: '#FFCC00' },
    { key: 'sky', ar: 'أزرق سماوي', en: 'Sky Blue', hex: '#0EA5E9' },
    { key: 'emerald', ar: 'أخضر زمردي', en: 'Emerald', hex: '#10B981' },
    { key: 'violet', ar: 'بنفسجي ملكي', en: 'Royal Violet', hex: '#8B5CF6' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'إعدادات المظهر والإشعارات' : 'User Settings & Alerts'}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-s shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <h2 className="text-base font-extrabold">
            {lang === 'ar' ? 'الإعدادات، الألوان ومن نحن' : 'Settings, Colors & About Us'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl hover:bg-black/5"
            aria-label={lang === 'ar' ? 'إغلاق الإعدادات' : 'Close settings'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* 1. Notifications Inbox */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
                <Bell className="h-4 w-4 text-[#FFCC00]" />
                <span>{lang === 'ar' ? 'إشعارات الطلبات والتنبيهات' : 'Notifications'}</span>
              </h3>
              {notifications.some((n) => !n.read) && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-xs font-bold text-[#B58900] dark:text-[#FFCC00] underline"
                >
                  {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <p
                className="rounded-xl border p-3.5 text-xs opacity-75"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface-muted)',
                }}
              >
                {lang === 'ar'
                  ? 'لا توجد إشعارات جديدة حالياً. ستصلك هنا تحديثات الشحن وتوفر المنتجات.'
                  : 'No notifications yet. Order shipping and restock updates appear here.'}
              </p>
            ) : (
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3 text-xs ${
                      !n.read ? 'border-[#FFCC00]' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface-muted)',
                      borderColor: !n.read ? '#FFCC00' : 'var(--border-hairline)',
                    }}
                  >
                    <p className="font-extrabold">{n.title}</p>
                    <p className="mt-1 leading-relaxed opacity-85">{n.body}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Accent Color Swatches + Lighting Themes */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
              <Palette className="h-4 w-4 text-[#FFCC00]" />
              <span>{lang === 'ar' ? 'تغيير اللون وأوضاع الإضاءة' : 'Colors & Lighting Modes'}</span>
            </h3>

            {/* Accent Color Swatches */}
            <div className="grid grid-cols-2 gap-2">
              {accentSwatches.map((sw) => {
                const active = accentColor === sw.key;
                return (
                  <button
                    key={sw.key}
                    type="button"
                    onClick={() => onChangeAccentColor(sw.key)}
                    className={`flex items-center gap-2 rounded-xl border p-2.5 text-xs font-extrabold transition ${
                      active ? 'ring-2 ring-[#FFCC00]' : 'hover:border-[#FFCC00]/60'
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface-muted)',
                      borderColor: active ? sw.hex : 'var(--border-hairline)',
                    }}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/15"
                      style={{ backgroundColor: sw.hex }}
                    />
                    <span>{lang === 'ar' ? sw.ar : sw.en}</span>
                  </button>
                );
              })}
            </div>

            {/* 6 Lighting Themes */}
            <div className="space-y-2">
              {themeOptions.map((opt) => {
                const active = themeMode === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeTheme(opt.key)}
                    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-start transition ${
                      active ? 'border-[#FFCC00] ring-1 ring-[#FFCC00]' : 'hover:border-[#FFCC00]/60'
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface-muted)',
                      borderColor: active ? '#FFCC00' : 'var(--border-hairline)',
                    }}
                  >
                    <div className="mt-0.5 shrink-0">{opt.icon}</div>
                    <div>
                      <p className="text-xs font-extrabold">{lang === 'ar' ? opt.ar : opt.en}</p>
                      <p className="mt-0.5 text-[11px] opacity-75">{opt.descAr}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Compare Devices Section */}
          <section
            className="rounded-xl border p-4 space-y-3"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
                <GitCompare className="h-4 w-4 text-[#FFCC00]" />
                <span>{lang === 'ar' ? 'أجهزة المقارنة' : 'Device Comparison'}</span>
              </h3>
              <span className="rounded-lg bg-[#FFCC00]/20 px-2 py-0.5 text-[11px] font-extrabold font-mono-num">
                {compareList.length}/2
              </span>
            </div>
            <p className="text-xs opacity-80">
              {compareList.length > 0
                ? compareList.map((p) => p.name).join(' × ')
                : lang === 'ar'
                  ? 'قارن مواصفات وأسعار وضريبة أي جهازين جنباً إلى جنب لاختيار الأنسب.'
                  : 'Compare specs, prices, and tax status of any two phones side-by-side.'}
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCompareTool();
              }}
              className="w-full min-h-[40px] rounded-xl bg-[#FFCC00] px-4 py-2 text-xs font-extrabold text-[#111317] hover:bg-[#E6B800]"
            >
              {lang === 'ar' ? 'فتح مقارنة الأجهزة الآن' : 'Open Device Compare'}
            </button>
          </section>

          {/* 4. Where We Are & Branch Location */}
          <section
            className="rounded-xl border p-4 space-y-2.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
              <MapPin className="h-4 w-4 text-[#FFCC00]" />
              <span>{lang === 'ar' ? 'أين نحن والموقع بتاعنا فين؟' : 'Where We Are & Branch Location'}</span>
            </h3>
            <p className="leading-relaxed opacity-90">
              {lang === 'ar' ? settings.address : settings.addressEn}
            </p>
            <p className="flex items-center gap-2 opacity-85">
              <Clock className="h-4 w-4 shrink-0 text-[#FFCC00]" />
              <span>
                {lang === 'ar' ? 'مواعيد العمل يومياً:' : 'Open Daily:'} {settings.openingHour} —{' '}
                {settings.closingHour}
              </span>
            </p>
            <p className="flex items-center gap-2 opacity-85 font-mono-num">
              <Phone className="h-4 w-4 shrink-0 text-[#FFCC00]" />
              <span>{settings.directPhone}</span>
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {settings.mapsUrl && (
                <a
                  href={settings.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#111317] px-3 py-1.5 text-[11px] font-extrabold text-[#FFCC00]"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'افتح موقعنا على الخريطة' : 'Open on Google Maps'}</span>
                </a>
              )}
              {[
                { label: 'Facebook', url: settings.facebookUrl },
                { label: 'TikTok', url: settings.tiktokUrl },
                { label: 'Instagram', url: settings.instagramUrl },
                { label: 'YouTube', url: settings.youtubeUrl },
              ]
                .filter((s) => Boolean(s.url))
                .map((s) => (
                  <a
                    key={s.label}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border px-2.5 py-1.5 text-[11px] font-bold hover:border-[#FFCC00]"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    {s.label}
                  </a>
                ))}
            </div>
          </section>

          {/* 5. About Us: Specialists, Certified Phones, Corporate Export */}
          <section
            className="rounded-xl border p-4 space-y-3 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface-muted)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
              <Award className="h-4 w-4 text-[#FFCC00]" />
              <span>{lang === 'ar' ? 'من نحن — وجيه لخدمات المحمول' : 'About Wageeh Mobile Store'}</span>
            </h3>
            <ul className="space-y-2 leading-relaxed">
              <li className="flex items-start gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-[#FFCC00] mt-0.5" />
                <span>
                  <strong>{lang === 'ar' ? 'متخصصون في الهواتف الذكية:' : 'Smartphone Specialists:'}</strong>{' '}
                  {lang === 'ar'
                    ? 'بيع واستبدال أحدث هواتف سامسونج، أبل آيفون، شاومي، أوبو، فيفو، وإنفينيكس وإكسسواراتها الأصلية.'
                    : 'Sales and trade-in of the latest Samsung, Apple, Xiaomi, OPPO, Vivo, and Infinix phones.'}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
                <span>
                  <strong>{lang === 'ar' ? 'هواتف معتمدة بالضمان:' : 'Certified & Warranted Phones:'}</strong>{' '}
                  {lang === 'ar'
                    ? 'جميع أجهزتنا الجديدة وكسر الزيرو مفحوصة ومعتمدة بضمان رسمي وضمان المحل مع شفافية كاملة لحالة الضريبة.'
                    : 'Certified new and pre-owned phones inspected with warranty and full tax transparency.'}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-sky-500 mt-0.5" />
                <span>
                  <strong>{lang === 'ar' ? 'توريد وتصدير الشركات:' : 'Corporate Supply & Export:'}</strong>{' '}
                  {lang === 'ar'
                    ? 'قسم خاص لتجهيز طلبيات الشركات والمؤسسات والكميات وتصدير الأجهزة بأسعار تجارية خاصة وفواتير معتمدة.'
                    : 'Dedicated B2B supply, bulk corporate orders, and export fulfillment.'}
                </span>
              </li>
            </ul>
          </section>

          {/* 6. Wallpaper Gallery */}
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold">
              <ImageIcon className="h-4 w-4 text-[#FFCC00]" />
              <span>{lang === 'ar' ? 'معرض خلفيات المتجر' : 'Store Wallpapers'}</span>
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {allWallpapers.map((wp) => {
                const active = selectedWallpaperId === wp.id;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => onSelectWallpaper(wp.id)}
                    className={`rounded-xl border p-2.5 text-start text-xs font-bold transition ${
                      active ? 'border-[#FFCC00] bg-[#FFCC00]/15' : ''
                    }`}
                    style={{
                      borderColor: active ? '#FFCC00' : 'var(--border-hairline)',
                      backgroundColor: !active ? 'var(--bg-surface-muted)' : undefined,
                    }}
                  >
                    {lang === 'ar' ? wp.name : wp.nameEn}
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
