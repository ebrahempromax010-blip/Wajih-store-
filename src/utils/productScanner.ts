import { PHONE_KNOWLEDGE_DB } from '../data/phoneKnowledgeDb';
import type { Product, ProductCondition } from '../types/store';

export interface ScannedProductResult {
  name: string;
  nameEn?: string;
  brand: Product['brand'];
  model: string;
  category: Product['category'];
  condition: ProductCondition;
  colors: string[];
  specs: string;
  display: string;
  ram: string;
  storage: string;
  processor: string;
  camera: string;
  battery: string;
  description: string;
  imageUrl?: string;
  barcode?: string;
  source: 'gemini' | 'catalog_intelligence';
}

export const PRESET_PRODUCT_COLORS: Array<{ label: string; hex: string }> = [
  { label: 'Titanium Black', hex: '#1E2024' },
  { label: 'Natural Titanium', hex: '#A8A39B' },
  { label: 'Titanium Gray', hex: '#7A7D82' },
  { label: 'Titanium Silverblue', hex: '#7E95AA' },
  { label: 'Desert Titanium', hex: '#C7A98B' },
  { label: 'Gold', hex: '#D4AF37' },
  { label: 'Blue', hex: '#2563EB' },
  { label: 'White', hex: '#F8FAFC' },
  { label: 'Black', hex: '#111317' },
  { label: 'Green', hex: '#059669' },
  { label: 'Purple', hex: '#7C3AED' },
  { label: 'Silver', hex: '#CBD5E1' },
];

export function resolveColorHex(colorName: string): string {
  const c = String(colorName || '').toLowerCase();
  if (/titanium black|اسود|أسود|black|obsidian|graphite|midnight/i.test(c)) return '#1E2024';
  if (/natural titanium|تيتانيوم طبيعي|natural|beige/i.test(c)) return '#A8A39B';
  if (/desert|صحراوي|bronze|rose|gold|ذهبي/i.test(c)) return '#D4AF37';
  if (/silverblue|silver blue|أزرق سماوي|sky/i.test(c)) return '#7E95AA';
  if (/blue|أزرق|ازرق|navy|ultramarine|teal/i.test(c)) return '#2563EB';
  if (/gray|grey|رمادي|titanium/i.test(c)) return '#7A7D82';
  if (/white|أبيض|ابيض|starlight|cream|pearl/i.test(c)) return '#F1F5F9';
  if (/green|أخضر|اخضر|emerald|mint|olive/i.test(c)) return '#10B981';
  if (/purple|بنفسجي|violet|lavender/i.test(c)) return '#7C3AED';
  if (/red|أحمر|احمر|burgundy/i.test(c)) return '#DC2626';
  if (/silver|فضي/i.test(c)) return '#CBD5E1';
  return '#FFCC00';
}

function normalizeBrand(raw?: string): Product['brand'] {
  const s = String(raw || '').toLowerCase();
  if (s.includes('samsung')) return 'Samsung';
  if (s.includes('apple') || s.includes('iphone')) return 'Apple';
  if (s.includes('xiaomi') || s.includes('redmi') || s.includes('poco')) return 'Xiaomi';
  if (s.includes('oppo')) return 'OPPO';
  if (s.includes('vivo')) return 'Vivo';
  if (s.includes('infinix')) return 'Infinix';
  if (s.includes('accessor') || s.includes('anker') || s.includes('baseus') || s.includes('joyroom')) {
    return 'Accessories';
  }
  if (s.includes('maint') || s.includes('repair')) return 'Maintenance';
  return 'Samsung';
}

function normalizeCategory(rawCat?: string, brand?: Product['brand']): Product['category'] {
  const c = String(rawCat || '').toLowerCase();
  const bStr = String(brand || '');
  if (c === 'used' || c.includes('kasr')) return 'used';
  if (c === 'accessories' || bStr === 'Accessories') return 'accessories';
  if (c === 'maintenance' || bStr === 'Maintenance') return 'maintenance';
  if (
    brand === 'Samsung' ||
    brand === 'Apple' ||
    brand === 'Xiaomi' ||
    brand === 'OPPO' ||
    brand === 'Vivo' ||
    brand === 'Infinix'
  ) {
    return brand;
  }
  return 'Samsung';
}

function normalizeCondition(rawCond?: string, category?: Product['category']): ProductCondition {
  const c = String(rawCond || '').toLowerCase();
  if (c === 'kasr-zero' || c.includes('kasr')) return 'kasr-zero';
  if (c === 'used') return 'used';
  if (c === 'accessory' || category === 'accessories') return 'accessory';
  if (c === 'service' || category === 'maintenance') return 'service';
  return 'new';
}

export function parseScannedProductJson(
  rawText: string,
  source: 'gemini' | 'catalog_intelligence' = 'gemini',
  barcode?: string
): ScannedProductResult | null {
  if (!rawText || typeof rawText !== 'string') return null;

  const cleaned = rawText
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const startIdx = cleaned.indexOf('{');
  const endIdx = cleaned.lastIndexOf('}');
  if (startIdx === -1 || endIdx <= startIdx) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(startIdx, endIdx + 1)) as Record<string, unknown>;
    const name = String(parsed.name || parsed.model || '').trim();
    if (!name) return null;

    const brand = normalizeBrand(String(parsed.brand || name));
    const category = normalizeCategory(String(parsed.category || ''), brand);
    const condition = normalizeCondition(String(parsed.condition || ''), category);

    const rawColors = Array.isArray(parsed.colors)
      ? parsed.colors.map((x) => String(x || '').trim()).filter(Boolean)
      : typeof parsed.colors === 'string'
        ? parsed.colors
            .split(/[,،/|]+/)
            .map((x) => x.trim())
            .filter(Boolean)
        : [];

    const ram = String(parsed.ram || '').trim();
    const storage = String(parsed.storage || '').trim();
    const processor = String(parsed.processor || '').trim();
    const camera = String(parsed.camera || '').trim();
    const battery = String(parsed.battery || '').trim();
    const display = String(parsed.display || parsed.screen || '').trim();
    const model = String(parsed.model || name).trim();
    const description = String(parsed.description || '').trim();
    const rawSpecs = String(parsed.specs || '').trim();

    const fallbackSpecs = [
      ram && storage ? `${ram}/${storage}` : storage || ram,
      processor,
      display,
      camera,
      battery,
    ]
      .filter(Boolean)
      .join(' - ');

    const imageUrl = String(parsed.imageUrl || '').trim();

    return {
      name,
      nameEn: parsed.nameEn ? String(parsed.nameEn).trim() : name,
      brand,
      model,
      category,
      condition,
      colors: rawColors.length > 0 ? Array.from(new Set(rawColors)).slice(0, 6) : ['Black', 'Silver'],
      specs: rawSpecs || fallbackSpecs || 'مواصفات قياسية',
      display,
      ram,
      storage,
      processor,
      camera,
      battery,
      description,
      imageUrl: /^https?:\/\//i.test(imageUrl) ? imageUrl : undefined,
      barcode,
      source,
    };
  } catch {
    return null;
  }
}

interface BarcodeSeed {
  codes: string[];
  pattern: RegExp;
  product: Omit<ScannedProductResult, 'source' | 'barcode'>;
}

const KNOWN_BARCODE_CATALOG: BarcodeSeed[] = [
  {
    codes: ['8806095854123', '8806095999012', 'SM-S938B', 'SM-S938B/DS'],
    pattern: /s25\s*ultra|sm-?s938/i,
    product: {
      name: 'Samsung Galaxy S25 Ultra',
      nameEn: 'Samsung Galaxy S25 Ultra',
      brand: 'Samsung',
      model: 'SM-S938B (5G)',
      category: 'Samsung',
      condition: 'new',
      colors: ['Titanium Black', 'Titanium Gray', 'Titanium Silverblue', 'Titanium Whitesilver'],
      specs: '12GB/256GB - Snapdragon 8 Elite - 200MP - S-Pen - 5000mAh',
      display: '6.9" Dynamic AMOLED 2X 120Hz',
      ram: '12GB',
      storage: '256GB',
      processor: 'Snapdragon 8 Elite (3nm)',
      camera: '200MP OIS + 50MP Periscope 5x',
      battery: '5000mAh · 45W',
      description: 'فلاجشيب سامسونج الرسمي بقلم S-Pen وشاشة مضادة للانعكاس.',
    },
  },
  {
    codes: ['195949823456', '195949771122', 'MYWV3', 'A3296'],
    pattern: /iphone\s*16\s*pro\s*max|a3296|mywv3/i,
    product: {
      name: 'iPhone 16 Pro Max 256GB',
      nameEn: 'Apple iPhone 16 Pro Max',
      brand: 'Apple',
      model: 'A3296 (256GB)',
      category: 'Apple',
      condition: 'new',
      colors: ['Desert Titanium', 'Natural Titanium', 'Black Titanium', 'White Titanium'],
      specs: '8GB/256GB - Apple A18 Pro - 48MP Fusion - 6.9" ProMotion',
      display: '6.9" Super Retina XDR LTPO OLED 120Hz',
      ram: '8GB',
      storage: '256GB',
      processor: 'Apple A18 Pro (3nm)',
      camera: '48MP Fusion + 48MP Ultra Wide + 5x Telephoto',
      battery: '4685mAh · MagSafe 25W',
      description: 'أقوى آيفون بالتيتانيوم وزر Camera Control المخصص للتصوير.',
    },
  },
  {
    codes: ['195950112233', 'A3526', 'IPH17PM'],
    pattern: /iphone\s*17\s*pro\s*max|a3526/i,
    product: {
      name: 'iPhone 17 Pro Max',
      nameEn: 'Apple iPhone 17 Pro Max',
      brand: 'Apple',
      model: 'A3526 (256GB)',
      category: 'Apple',
      condition: 'new',
      colors: ['Cosmic Orange', 'Natural Titanium', 'Titanium Black', 'Silver'],
      specs: '12GB/256GB - Apple A19 Pro - 48MP Triple - ProMotion 120Hz',
      display: '6.9" Super Retina XDR LTPO 120Hz',
      ram: '12GB',
      storage: '256GB',
      processor: 'Apple A19 Pro (3nm)',
      camera: '48MP Triple ProRAW 8x Zoom',
      battery: '5088mAh · 40W Fast Charge',
      description: 'إصدار أبل الأحدث بتبريد غرفة البخار وشريحة A19 Pro.',
    },
  },
  {
    codes: ['6941812798812', '25010PN30G'],
    pattern: /xiaomi\s*15\s*ultra|25010pn30g/i,
    product: {
      name: 'Xiaomi 15 Ultra',
      nameEn: 'Xiaomi 15 Ultra Leica',
      brand: 'Xiaomi',
      model: '25010PN30G',
      category: 'Xiaomi',
      condition: 'new',
      colors: ['Black', 'White', 'Silver Chrome'],
      specs: '16GB/512GB - Snapdragon 8 Elite - Leica 200MP - 6000mAh',
      display: '6.73" LTPO AMOLED 120Hz',
      ram: '16GB',
      storage: '512GB',
      processor: 'Snapdragon 8 Elite',
      camera: 'Leica 50MP 1-inch + 200MP Periscope',
      battery: '6000mAh · 90W HyperCharge',
      description: 'تحفة التصوير الاحترافي بتعاون لايكا وبطارية سيليكون كربون عملاقة.',
    },
  },
  {
    codes: ['6932169365412', 'CPH2659'],
    pattern: /find\s*x8\s*pro|cph2659/i,
    product: {
      name: 'OPPO Find X8 Pro',
      nameEn: 'OPPO Find X8 Pro 5G',
      brand: 'OPPO',
      model: 'CPH2659',
      category: 'OPPO',
      condition: 'new',
      colors: ['Space Black', 'Pearl White', 'Blue'],
      specs: '16GB/512GB - Dimensity 9400 - Hasselblad Quad 50MP - 5910mAh',
      display: '6.78" LTPO AMOLED 120Hz',
      ram: '16GB',
      storage: '512GB',
      processor: 'MediaTek Dimensity 9400',
      camera: 'Hasselblad Quad 50MP Dual Periscope',
      battery: '5910mAh · 80W SuperVOOC',
      description: 'فلاجشيب أوبو بكاميرات هاسلبلاد الرباعية ومقاومة IP69.',
    },
  },
  {
    codes: ['6941812781123', '24090RA29G'],
    pattern: /redmi\s*note\s*14\s*pro|24090ra29g/i,
    product: {
      name: 'Xiaomi Redmi Note 14 Pro+ 5G',
      nameEn: 'Xiaomi Redmi Note 14 Pro+ 5G',
      brand: 'Xiaomi',
      model: '24090RA29G',
      category: 'Xiaomi',
      condition: 'new',
      colors: ['Midnight Black', 'Lavender Purple', 'Frost Blue'],
      specs: '12GB/512GB - Snapdragon 7s Gen 3 - 200MP OIS - 120W Charge',
      display: '6.67" CrystalRes AMOLED 120Hz',
      ram: '12GB',
      storage: '512GB',
      processor: 'Snapdragon 7s Gen 3',
      camera: '200MP OIS + 8MP + 2MP',
      battery: '5110mAh · 120W HyperCharge',
      description: 'أقوى فئة متوسطة عليا بشحن 120 وات ومقاومة ماء IP68.',
    },
  },
];

export function lookupScannedFallbackProduct(params: {
  code?: string;
  modelQuery?: string;
}): ScannedProductResult | null {
  const code = (params.code || '').trim();
  const query = `${code} ${params.modelQuery || ''}`.trim();
  if (!query) return null;

  const exactSeed = KNOWN_BARCODE_CATALOG.find(
    (entry) =>
      (code && entry.codes.some((c) => c.toLowerCase() === code.toLowerCase())) ||
      entry.pattern.test(query)
  );
  if (exactSeed) {
    return {
      ...exactSeed.product,
      barcode: code || undefined,
      source: 'catalog_intelligence',
    };
  }

  // Fallback match against PHONE_KNOWLEDGE_DB
  const qLower = query.toLowerCase();
  const dbMatch = PHONE_KNOWLEDGE_DB.find(
    (p) =>
      p.modelName.toLowerCase().includes(qLower) ||
      p.aliases.some((a) => qLower.includes(a.toLowerCase()) || a.toLowerCase().includes(qLower)) ||
      p.arabicNames.some((ar) => qLower.includes(ar.toLowerCase()) || ar.toLowerCase().includes(qLower))
  );
  if (dbMatch) {
    const brand = normalizeBrand(dbMatch.brand);
    const primaryVariant = dbMatch.variants[0];
    const ram = primaryVariant?.ram || '8GB';
    const storage = primaryVariant?.storage || '256GB';
    const colors =
      primaryVariant?.colorOptions && primaryVariant.colorOptions.length > 0
        ? primaryVariant.colorOptions
        : ['Titanium Black', 'Natural Titanium', 'Blue', 'Silver'];
    return {
      name: dbMatch.modelName,
      nameEn: dbMatch.modelName,
      brand,
      model: primaryVariant?.sku || dbMatch.modelName,
      category: normalizeCategory(dbMatch.brand, brand),
      condition: 'new',
      colors,
      specs: `${ram}/${storage} - ${dbMatch.processor} - ${dbMatch.camera}`,
      display: dbMatch.display,
      ram,
      storage,
      processor: dbMatch.processor,
      camera: dbMatch.camera,
      battery: dbMatch.batteryAndCharging,
      description: dbMatch.strengths.join(' · '),
      barcode: code || undefined,
      source: 'catalog_intelligence',
    };
  }

  // Generic numeric barcode fallback inferring manufacturer GS1 prefix if unrecognized
  if (/^\d{8,14}$/.test(code)) {
    const brandGuess: Product['brand'] = code.startsWith('880')
      ? 'Samsung'
      : code.startsWith('195') || code.startsWith('194')
        ? 'Apple'
        : code.startsWith('694')
          ? 'Xiaomi'
          : code.startsWith('693')
            ? 'OPPO'
            : 'Samsung';
    return {
      name: `${brandGuess} Smartphone (${code.slice(-6)})`,
      nameEn: `${brandGuess} Smartphone`,
      brand: brandGuess,
      model: `SKU-${code.slice(-6)}`,
      category: brandGuess,
      condition: 'new',
      colors: ['Black', 'Blue', 'White'],
      specs: '8GB/256GB - شاشة AMOLED 120Hz - كاميرا 50MP - بطارية 5000mAh',
      display: '6.7" AMOLED 120Hz',
      ram: '8GB',
      storage: '256GB',
      processor: 'Octa-Core 5G',
      camera: '50MP OIS',
      battery: '5000mAh',
      description: `تم التعرف المبدئي من باركود العلبة (${code}) — راجع الاسم والسعر قبل الحفظ.`,
      barcode: code,
      source: 'catalog_intelligence',
    };
  }

  return null;
}
