import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, QrCode, ScanBarcode, Search, Upload, X } from 'lucide-react';
import type { Language } from '../types/store';
import type { ScannedProductResult } from '../utils/productScanner';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onProductScanned: (product: ScannedProductResult) => void;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  lang,
  onProductScanned,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [modelHint, setModelHint] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanError, setScanError] = useState('');
  const [detectedCode, setDetectedCode] = useState('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;

    const startCamera = async () => {
      setCameraError('');
      setScanError('');
      setDetectedCode('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          lang === 'ar'
            ? 'المتصفح لا يدعم تشغيل الكاميرا مباشرة — يمكنك رفع صورة العلبة أو إدخال الكود يدوياً.'
            : 'Camera access unavailable — upload a box photo or enter the barcode manually.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);

        if (window.BarcodeDetector) {
          const detector = new window.BarcodeDetector({
            formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'],
          });

          const tick = async () => {
            if (cancelled || !videoRef.current || !streamRef.current || isAnalyzing) return;
            try {
              if (videoRef.current.readyState >= 2) {
                const found = await detector.detect(videoRef.current);
                const rawVal = found?.[0]?.rawValue?.trim();
                if (rawVal) {
                  setDetectedCode(rawVal);
                  setManualCode(rawVal);
                  void analyzeScanPayload({ code: rawVal });
                  return;
                }
              }
            } catch {
              // ignore per-frame detector error
            }
            timerId = window.setTimeout(() => void tick(), 450);
          };

          timerId = window.setTimeout(() => void tick(), 500);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            lang === 'ar'
              ? 'تعذر فتح الكاميرا (تحقق من الإذن أو استخدم رفع صورة / إدخال الباركود يدوياً).'
              : 'Unable to open camera (check permissions, upload box photo, or enter code manually).'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      stopCamera();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const analyzeScanPayload = async (payload: {
    code?: string;
    modelQuery?: string;
    imageBase64?: string;
    mimeType?: string;
  }) => {
    setIsAnalyzing(true);
    setScanError('');
    try {
      const res = await fetch('/api/admin/scan-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.product) {
        setScanError(
          data?.error ||
            (lang === 'ar'
              ? 'لم يتم التعرف على المنتج، جرب كتابة الموديل أو تقريب الكود.'
              : 'Could not identify product. Try entering model name or clearer barcode.')
        );
        return;
      }
      stopCamera();
      onProductScanned(data.product as ScannedProductResult);
      onClose();
    } catch {
      setScanError(
        lang === 'ar' ? 'حدث خطأ أثناء الاتصال بخدمة التحليل.' : 'Error connecting to scanner service.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    const w = Math.min(960, video.videoWidth || 640);
    const h = Math.round((w * (video.videoHeight || 480)) / (video.videoWidth || 640));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    void analyzeScanPayload({
      code: manualCode.trim() || undefined,
      modelQuery: modelHint.trim() || undefined,
      imageBase64: dataUrl,
      mimeType: 'image/jpeg',
    });
  };

  const handleUploadBoxImage = async (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      void analyzeScanPayload({
        code: manualCode.trim() || undefined,
        modelQuery: modelHint.trim() || undefined,
        imageBase64: dataUrl,
        mimeType: file.type || 'image/jpeg',
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'ماسح QR وباركود العلبة الذكي' : 'Smart QR & Barcode Product Scanner'}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <div className="flex items-center justify-between bg-[#111317] px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#FFCC00]" />
            <h3 className="text-sm font-extrabold">
              {lang === 'ar'
                ? 'مسح QR / باركود العلبة لتعبئة المنتج تلقائياً'
                : 'Scan QR / Barcode to Auto-Fill Product'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
            aria-label={lang === 'ar' ? 'إغلاق الماسح' : 'Close scanner'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[82vh] overflow-y-auto">
          {/* Live Camera Viewfinder */}
          <div className="relative overflow-hidden rounded-xl border bg-black aspect-[16/10] flex items-center justify-center" style={{ borderColor: 'var(--border-hairline)' }}>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-20'}`}
            />
            {cameraActive && (
              <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-[#FFCC00]/80" />
            )}
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center text-white">
                <ScanBarcode className="h-10 w-10 text-[#FFCC00] mb-2" />
                <p className="text-xs font-bold max-w-xs leading-relaxed">
                  {cameraError ||
                    (lang === 'ar' ? 'جاري تشغيل الكاميرا...' : 'Starting camera...')}
                </p>
              </div>
            )}
            {isAnalyzing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/75 text-white">
                <Loader2 className="h-7 w-7 animate-spin text-[#FFCC00]" />
                <p className="text-xs font-extrabold">
                  {lang === 'ar'
                    ? 'جاري تحليل الكود وجلب المواصفات والألوان تلقائياً...'
                    : 'Analyzing barcode & fetching specs automatically...'}
                </p>
              </div>
            )}
          </div>

          {detectedCode && (
            <p className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
              {lang === 'ar' ? `تم التقاط الكود: ${detectedCode}` : `Detected code: ${detectedCode}`}
            </p>
          )}

          {/* Camera Frame Capture + Upload Box Image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!cameraActive || isAnalyzing}
              onClick={handleCaptureCameraFrame}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#FFCC00] px-3 py-2 text-xs font-extrabold text-[#111317] disabled:opacity-45"
            >
              <Camera className="h-4 w-4" />
              <span>{lang === 'ar' ? 'التقاط صورة من الكاميرا' : 'Capture Camera Frame'}</span>
            </button>

            <label className="inline-flex cursor-pointer min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold hover:border-[#FFCC00]" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}>
              <Upload className="h-4 w-4 text-[#FFCC00]" />
              <span>{lang === 'ar' ? 'رفع صورة العلبة / الباركود' : 'Upload Box / Barcode Photo'}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadBoxImage(file);
                }}
              />
            </label>
          </div>

          {/* Manual Barcode / Model Lookup */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualCode.trim() && !modelHint.trim()) return;
              void analyzeScanPayload({
                code: manualCode.trim() || undefined,
                modelQuery: modelHint.trim() || undefined,
              });
            }}
            className="rounded-xl border p-3 space-y-2"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface-muted)' }}
          >
            <p className="text-xs font-extrabold">
              {lang === 'ar'
                ? 'أو امسح بسكانر الباركود / اكتب الرقم أو اسم الموديل:'
                : 'Or enter barcode / model number directly:'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={lang === 'ar' ? 'رقم الباركود (مثال: 8806095854123)' : 'Barcode / EAN / UPC'}
                className="h-10 rounded-xl border px-3 text-xs font-mono-num"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
              />
              <input
                value={modelHint}
                onChange={(e) => setModelHint(e.target.value)}
                placeholder={lang === 'ar' ? 'أو اسم/كود الموديل (مثال: S25 Ultra)' : 'Model name/code (optional)'}
                className="h-10 rounded-xl border px-3 text-xs"
                style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-1">
                {[
                  { label: 'S25 Ultra', code: '8806095854123' },
                  { label: 'iPhone 16 Pro Max', code: '195949823456' },
                  { label: 'Xiaomi 15 Ultra', code: '6941812798812' },
                ].map((sample) => (
                  <button
                    key={sample.code}
                    type="button"
                    disabled={isAnalyzing}
                    onClick={() => {
                      setManualCode(sample.code);
                      void analyzeScanPayload({ code: sample.code });
                    }}
                    className="rounded-lg border px-2 py-1 text-[10px] font-bold hover:border-[#FFCC00]"
                    style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={isAnalyzing || (!manualCode.trim() && !modelHint.trim())}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#111317] px-4 py-1.5 text-xs font-extrabold text-[#FFCC00] disabled:opacity-50"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'جلب وتعبئة البيانات' : 'Fetch & Auto-Fill'}</span>
              </button>
            </div>
          </form>

          {scanError && (
            <p className="text-xs font-bold text-red-500">{scanError}</p>
          )}
        </div>
      </div>
    </div>
  );
};
