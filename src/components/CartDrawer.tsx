import React, { useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  CartItem,
  DeliveryMethod,
  Language,
  Order,
  PaymentMethod,
  StoreSettings,
} from '../types/store';
import {
  buildOrderFromCheckout,
  formatEGP,
  formatWhatsAppOrderMessage,
  getDeliveryMethodLabel,
  getPaymentMethodLabel,
  getWhatsAppUrl,
} from '../utils/storeLogic';
import { resolveColorHex } from '../utils/productScanner';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  lang: Language;
  settings: StoreSettings;
  onUpdateQty: (productId: string, delta: number, selectedColor?: string) => void;
  onUpdateColor?: (productId: string, currentColor: string | undefined, nextColor: string) => void;
  onRemoveItem: (productId: string, selectedColor?: string) => void;
  onOrderCreated: (order: Order) => Promise<void> | void;
  onClearCart: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  items,
  lang,
  settings,
  onUpdateQty,
  onUpdateColor,
  onRemoveItem,
  onOrderCreated,
  onClearCart,
}) => {
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('delivery');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [customerName, setCustomerName] = useState('');
  const [governorate, setGovernorate] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [lastSummaryText, setLastSummaryText] = useState('');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const total = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);

  const handleCopySummary = async (summary?: string) => {
    const textToCopy =
      summary ||
      formatWhatsAppOrderMessage(
        items,
        {
          customerName: customerName || 'عميل وجيه ستور',
          governorate: governorate || (deliveryMethod === 'pickup' ? 'استلام من الفرع' : '—'),
          address: address || (deliveryMethod === 'pickup' ? settings.address : '—'),
          phone: phone || '—',
          deliveryMethod,
          paymentMethod,
          notes,
        },
        total,
        completedOrder?.trackingCode || 'WM-PREVIEW'
      );
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const isDelivery = deliveryMethod === 'delivery';
    if (
      !customerName.trim() ||
      !phone.trim() ||
      (isDelivery && (!governorate.trim() || !address.trim()))
    ) {
      setErrorMsg(
        lang === 'ar'
          ? isDelivery
            ? 'من فضلك أكمل الاسم ورقم الهاتف والمحافظة والعنوان التفصيلي للتوصيل.'
            : 'من فضلك أدخل الاسم ورقم الهاتف لتأكيد الاستلام من الفرع.'
          : 'Please complete required customer details.'
      );
      return;
    }
    setErrorMsg('');
    setSubmitting(true);

    try {
      const order = buildOrderFromCheckout(items, {
        customerName,
        governorate: isDelivery ? governorate : settings.address,
        address: isDelivery ? address : 'استلام مباشر من فرع وجيه ستور',
        phone,
        deliveryMethod,
        paymentMethod,
        notes,
      });
      const message = formatWhatsAppOrderMessage(
        items,
        {
          customerName,
          governorate: order.governorate,
          address: order.address,
          phone,
          deliveryMethod,
          paymentMethod,
          notes,
        },
        order.total,
        order.trackingCode
      );

      setCompletedOrder(order);
      setLastSummaryText(message);

      await onOrderCreated(order);
      onClearCart();
      setStep('done');
    } finally {
      setSubmitting(false);
    }
  };

  const resetToStore = () => {
    setStep('cart');
    setCompletedOrder(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'سلة المشتريات' : 'Shopping Cart'}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-s shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-[#FFCC00]" />
            <h2 className="text-base font-extrabold">
              {step === 'checkout'
                ? lang === 'ar'
                  ? 'إتمام الشراء والدفع'
                  : 'Checkout & Payment'
                : step === 'done'
                  ? lang === 'ar'
                    ? 'تأكيد الطلب والفاتورة'
                    : 'Order Confirmed'
                  : lang === 'ar'
                    ? 'سلة المشتريات'
                    : 'Shopping Cart'}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetToStore}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl hover:bg-black/5"
            aria-label={lang === 'ar' ? 'إغلاق السلة' : 'Close cart'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === 'done' && completedOrder ? (
            <div className="space-y-4 py-3 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 ring-4 ring-emerald-500/20 animate-bounce">
                <Check className="h-8 w-8" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold">
                  {lang === 'ar' ? 'تم استلام وتأكيد طلبك بنجاح!' : 'Order Confirmed Successfully!'}
                </h3>
                <p className="mt-1 text-xs opacity-75">
                  {lang === 'ar'
                    ? 'تم حفظ الفاتورة ومزامنتها لإدارة وجيه ستور فوراً.'
                    : 'Your order has been synced directly with Wageeh Store.'}
                </p>
              </div>

              {/* Digital Receipt Card */}
              <div
                className="rounded-2xl border p-4 text-start space-y-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface-muted)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span className="opacity-70">{lang === 'ar' ? 'رقم الطلب / التتبع' : 'Order ID'}</span>
                  <span
                    data-testid="order-receipt-code"
                    className="text-sm font-extrabold font-mono-num text-[#B58900] dark:text-[#FFCC00]"
                  >
                    {completedOrder.trackingCode}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="opacity-70">{lang === 'ar' ? 'العميل' : 'Customer'}</span>
                  <span className="font-bold">{completedOrder.customerName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="opacity-70">{lang === 'ar' ? 'الاستلام' : 'Delivery'}</span>
                  <span className="font-bold">{getDeliveryMethodLabel(completedOrder.deliveryMethod, lang)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="opacity-70">{lang === 'ar' ? 'الدفع' : 'Payment'}</span>
                  <span className="font-bold">{getPaymentMethodLabel(completedOrder.paymentMethod, lang)}</span>
                </div>
                <div className="border-t pt-2 space-y-1" style={{ borderColor: 'var(--border-hairline)' }}>
                  {completedOrder.items.map((item, idx) => (
                    <div key={`${item.productId}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold">
                        {item.name}
                        {item.selectedColor ? ` (${item.selectedColor})` : ''} ×{item.quantity}
                      </span>
                      <span className="font-mono-num shrink-0">
                        {formatEGP(item.price * item.quantity, lang)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t pt-2 text-sm font-extrabold" style={{ borderColor: 'var(--border-hairline)' }}>
                  <span>{lang === 'ar' ? 'الإجمالي المستحق' : 'Total'}</span>
                  <span className="text-[#B58900] dark:text-[#FFCC00] font-mono-num">
                    {formatEGP(completedOrder.total, lang)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <a
                  href={getWhatsAppUrl(settings.ordersWhatsApp, lastSummaryText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#20BD5A]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'إرسال تفاصيل الفاتورة على واتساب الطلبات' : 'Send Invoice via WhatsApp'}</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopySummary(lastSummaryText)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  <span>
                    {copied
                      ? lang === 'ar'
                        ? 'تم نسخ الفاتورة'
                        : 'Invoice Copied'
                      : lang === 'ar'
                        ? 'نسخ تفاصيل الفاتورة'
                        : 'Copy Invoice Details'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={resetToStore}
                  className="min-h-[42px] rounded-xl bg-[#FFCC00] px-4 py-2 text-xs font-extrabold text-[#111317]"
                >
                  {lang === 'ar' ? 'العودة لتصفح المتجر' : 'Continue Shopping'}
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <ShoppingBag className="mx-auto h-10 w-10 opacity-30" />
              <p className="text-sm font-bold opacity-75">
                {lang === 'ar' ? 'السلة فارغة حالياً' : 'Your cart is empty'}
              </p>
              <p className="text-xs opacity-60">
                {lang === 'ar'
                  ? 'تصفح الموبايلات والإكسسوارات وأضف ما يناسبك.'
                  : 'Browse phones and accessories to add items.'}
              </p>
            </div>
          ) : step === 'cart' ? (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={`${item.product.id}-${item.selectedColor || 'default'}`}
                  className="space-y-2.5 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: 'var(--bg-surface-muted)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold truncate">{item.product.name}</p>
                      {item.selectedColor && (
                        <p className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-bold opacity-85">
                          <span
                            className="h-2.5 w-2.5 rounded-full border border-black/25"
                            style={{ backgroundColor: resolveColorHex(item.selectedColor) }}
                          />
                          <span>{item.selectedColor}</span>
                        </p>
                      )}
                      <p className="mt-0.5 text-xs font-bold text-[#B58900] dark:text-[#FFCC00] font-mono-num">
                        {formatEGP(item.product.price * item.quantity, lang)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.product.id, -1, item.selectedColor)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                        style={{ borderColor: 'var(--border-hairline)' }}
                        aria-label={lang === 'ar' ? 'إنقاص الكمية' : 'Decrease quantity'}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-extrabold font-mono-num">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.product.id, 1, item.selectedColor)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border"
                        style={{ borderColor: 'var(--border-hairline)' }}
                        aria-label={lang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.product.id, item.selectedColor)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                        aria-label={lang === 'ar' ? `حذف ${item.product.name}` : `Remove ${item.product.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Color Selector inside Cart if product defines colors */}
                  {onUpdateColor && item.product.colors && item.product.colors.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                      <span className="text-[10px] font-bold opacity-70">
                        {lang === 'ar' ? 'اللون:' : 'Color:'}
                      </span>
                      {item.product.colors.map((c) => {
                        const active = (item.selectedColor || item.product.colors?.[0]) === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => onUpdateColor(item.product.id, item.selectedColor, c)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition ${
                              active ? 'border-[#FFCC00] bg-[#FFCC00]/20' : 'opacity-75 hover:opacity-100'
                            }`}
                            style={!active ? { borderColor: 'var(--border-hairline)' } : undefined}
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-black/25"
                              style={{ backgroundColor: resolveColorHex(c) }}
                            />
                            <span>{c}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <form id="checkout-form" onSubmit={handleConfirmCheckout} className="space-y-3.5">
              {/* Delivery Method Switcher */}
              <div className="space-y-1.5">
                <span className="block text-xs font-extrabold">
                  {lang === 'ar' ? 'طريقة الاستلام:' : 'Delivery Option:'}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('delivery')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border p-2.5 text-xs font-extrabold transition ${
                      deliveryMethod === 'delivery'
                        ? 'border-[#FFCC00] bg-[#FFCC00] text-[#111317]'
                        : 'hover:border-[#FFCC00]'
                    }`}
                    style={deliveryMethod !== 'delivery' ? { borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' } : undefined}
                  >
                    <Truck className="h-4 w-4 shrink-0" />
                    <span>{lang === 'ar' ? 'توصيل للمحافظات' : 'Home Delivery'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('pickup')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border p-2.5 text-xs font-extrabold transition ${
                      deliveryMethod === 'pickup'
                        ? 'border-[#FFCC00] bg-[#FFCC00] text-[#111317]'
                        : 'hover:border-[#FFCC00]'
                    }`}
                    style={deliveryMethod !== 'pickup' ? { borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' } : undefined}
                  >
                    <Store className="h-4 w-4 shrink-0" />
                    <span>{lang === 'ar' ? 'استلام من الفرع' : 'Store Pickup'}</span>
                  </button>
                </div>
              </div>

              {deliveryMethod === 'pickup' && (
                <div
                  className="flex items-start gap-2 rounded-xl border p-3 text-xs"
                  style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#FFCC00] mt-0.5" />
                  <div>
                    <p className="font-extrabold">{lang === 'ar' ? 'عنوان الاستلام بالفرع:' : 'Store Pickup Address:'}</p>
                    <p className="opacity-80">{lang === 'ar' ? settings.address : settings.addressEn}</p>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? 'الاسم بالكامل *' : 'Full Name *'}
                </label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: محمد أحمد علي' : 'Full Name'}
                  className="h-10 w-full rounded-xl border px-3 text-sm"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface-muted)',
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? 'رقم الهاتف *' : 'Phone Number *'}
                </label>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="h-10 w-full rounded-xl border px-3 text-sm font-mono-num"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface-muted)',
                  }}
                />
              </div>

              {deliveryMethod === 'delivery' && (
                <>
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      {lang === 'ar' ? 'المحافظة / المنطقة *' : 'Governorate / Area *'}
                    </label>
                    <input
                      required
                      value={governorate}
                      onChange={(e) => setGovernorate(e.target.value)}
                      placeholder={lang === 'ar' ? 'مثال: القاهرة - مدينة نصر' : 'Cairo - Nasr City'}
                      className="h-10 w-full rounded-xl border px-3 text-sm"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-muted)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      {lang === 'ar' ? 'العنوان التفصيلي *' : 'Detailed Address *'}
                    </label>
                    <input
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={lang === 'ar' ? 'الشارع، رقم العمارة، الدور، الشقة' : 'Street, Building, Apt'}
                      className="h-10 w-full rounded-xl border px-3 text-sm"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface-muted)',
                      }}
                    />
                  </div>
                </>
              )}

              {/* Payment Method Selector */}
              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-extrabold">
                  <CreditCard className="h-3.5 w-3.5 text-[#FFCC00]" />
                  <span>{lang === 'ar' ? 'طريقة الدفع:' : 'Payment Method:'}</span>
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { k: 'cod', ar: 'الدفع عند الاستلام', en: 'Cash on Delivery' },
                      { k: 'instapay', ar: 'إنستاباي InstaPay', en: 'InstaPay' },
                      { k: 'vodafone-cash', ar: 'فودافون كاش', en: 'Vodafone Cash' },
                      { k: 'installment', ar: 'تقسيط بنكي/شركات', en: 'Installment' },
                    ] as const
                  ).map((pm) => {
                    const active = paymentMethod === pm.k;
                    return (
                      <button
                        key={pm.k}
                        type="button"
                        onClick={() => setPaymentMethod(pm.k)}
                        className={`min-h-[38px] rounded-xl border px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                          active ? 'border-[#FFCC00] bg-[#FFCC00] text-[#111317]' : 'hover:border-[#FFCC00]'
                        }`}
                        style={!active ? { borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' } : undefined}
                      >
                        {lang === 'ar' ? pm.ar : pm.en}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  {lang === 'ar' ? 'ملاحظات إضافية (اختياري)' : 'Additional Notes (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'مثال: ميعاد التوصيل المناسب / استفسار تقسيط'
                      : 'Preferred delivery time / notes'
                  }
                  className="w-full rounded-xl border p-3 text-sm"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface-muted)',
                  }}
                />
              </div>

              {/* Compact Invoice Summary */}
              <div
                className="rounded-xl border p-3 space-y-1 text-xs"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
              >
                <p className="font-extrabold mb-1">{lang === 'ar' ? 'ملخص الفاتورة:' : 'Invoice Summary:'}</p>
                {items.map((item, idx) => (
                  <div key={`${item.product.id}-${idx}`} className="flex justify-between gap-2">
                    <span className="truncate opacity-85">
                      {item.product.name}
                      {item.selectedColor ? ` (${item.selectedColor})` : ''} ×{item.quantity}
                    </span>
                    <span className="font-bold font-mono-num shrink-0">
                      {formatEGP(item.product.price * item.quantity, lang)}
                    </span>
                  </div>
                ))}
              </div>

              {errorMsg && <p className="text-xs font-bold text-red-500">{errorMsg}</p>}
            </form>
          )}
        </div>

        {/* Footer CTA */}
        {items.length > 0 && step !== 'done' && (
          <div
            className="border-t p-5 space-y-3"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between text-sm font-extrabold">
              <span>{lang === 'ar' ? 'الإجمالي النهائي:' : 'Total:'}</span>
              <span className="text-lg text-[#B58900] dark:text-[#FFCC00] font-mono-num">
                {formatEGP(total, lang)}
              </span>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="w-full min-h-[48px] rounded-xl bg-[#FFCC00] px-4 py-3 text-sm font-extrabold text-[#111317] hover:bg-[#E6B800]"
              >
                {lang === 'ar' ? 'إتمام الشراء' : 'Proceed to Checkout'}
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="min-h-[46px] rounded-xl border px-4 py-2 text-xs font-bold"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  {lang === 'ar' ? 'رجوع' : 'Back'}
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting}
                  className="flex-1 min-h-[46px] rounded-xl bg-[#FFCC00] px-4 py-2 text-sm font-extrabold text-[#111317] hover:bg-[#E6B800] disabled:opacity-60"
                >
                  {submitting
                    ? lang === 'ar'
                      ? 'جاري تأكيد الطلب...'
                      : 'Confirming...'
                    : lang === 'ar'
                      ? 'تأكيد وإتمام الشراء'
                      : 'Confirm & Complete Purchase'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
