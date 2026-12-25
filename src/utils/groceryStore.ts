export type GroceryCategory =
  | 'Vegetables & Fruits'
  | 'Fresh Fish & Meat'
  | 'Rice, Grains & Staples'
  | 'Oil & Masala'
  | 'Household & Daily Essentials';

export interface GroceryDeliveryCalculation {
  mode: 'free' | 'fixed' | 'min_order';
  configuredFee: number;
  freeThreshold: number;
  deliveryFee: number;
  isFree: boolean;
  amountToFree: number;
  summaryLabel: string;
}

export interface GroceryUnitOption {
  label: string;
  price: number;
  discountPrice: number;
}

export type GroceryUnitKind = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'pack';
export type UnitFamily = 'mass' | 'volume' | 'count';

export interface ParsedWeight {
  amount: number;
  unit: GroceryUnitKind;
  family: UnitFamily;
  normalizedAmount: number;
}

export interface GroceryItem {
  id: string;
  name: string;
  malayalamName?: string;
  category: GroceryCategory;
  description?: string;
  unit: string;
  unitOptions?: GroceryUnitOption[];
  baseRateUnit?: string;
  baseRatePrice?: number;
  baseRateMrp?: number;
  price: number;
  discountPrice: number;
  stock: number;
  imageUrl: string;
  deliveryEta?: string;
  visible: boolean;
  hubIds?: string[]; // ['ALL'] or district Hub IDs like ['ACG-WYD', 'ACG-EKM']
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface GroceryPackItem {
  name: string;
  weight: string;
}

export interface GroceryPackage {
  id: string;
  title: string;
  malayalamTitle?: string;
  itemsList: string;
  packItems?: GroceryPackItem[];
  originalPrice: number;
  price: number;
  packagePrice?: number;
  discountPercent?: number;
  imageUrl: string;
  badge?: string;
  stock: number;
  visible: boolean;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface LocalDeliveryBoy {
  id: string;
  name: string;
  phone: string;
  vehicle?: string;
  hubId?: string;
  hubName?: string;
  riderId?: string;
}

export interface GroceryCartEntry {
  key: string;
  itemId: string;
  name: string;
  malayalamName?: string;
  category: GroceryCategory | 'Combo Package' | 'Grocery Combo';
  unitLabel: string;
  price: number;
  originalPrice: number;
  quantity: number;
  imageUrl: string;
  isPackage?: boolean;
  itemsList?: string;
}

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
}

const VEG_FRUITS_SVG = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ECFDF5"/><stop offset="100%" stop-color="#A7F3D0"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#g1)"/>
    <circle cx="84" cy="92" r="28" fill="#EF4444" stroke="#991B1B" stroke-width="3"/>
    <path d="M84 64c0-9 8-14 14-12-2 7-7 11-14 12z" fill="#16A34A"/>
    <circle cx="142" cy="96" r="24" fill="#F97316" stroke="#9A3412" stroke-width="3"/>
    <path d="M126 70c8-16 26-20 34-8-10 4-22 10-34 8z" fill="#22C55E" stroke="#166534" stroke-width="2"/>
    <ellipse cx="176" cy="104" rx="20" ry="15" fill="#FACC15" stroke="#854D0E" stroke-width="2.5"/>
    <text x="120" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="800" fill="#065F46">FRESH VEGETABLES &amp; FRUITS</text>
  </svg>`
);

const FISH_MEAT_SVG = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EFF6FF"/><stop offset="100%" stop-color="#BFDBFE"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#g2)"/>
    <path d="M55 82c28-28 78-28 106 0-28 28-78 28-106 0z" fill="#0284C7" stroke="#0C4A6E" stroke-width="3"/>
    <path d="M161 82l24-18v36l-24-18z" fill="#38BDF8" stroke="#0C4A6E" stroke-width="3"/>
    <circle cx="82" cy="78" r="4.5" fill="#FFFFFF"/>
    <circle cx="82" cy="78" r="2" fill="#0F172A"/>
    <path d="M105 68c-6 9-6 19 0 28" fill="none" stroke="#BAE6FD" stroke-width="3" stroke-linecap="round"/>
    <text x="120" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="800" fill="#1E3A8A">FRESH FISH &amp; MEAT</text>
  </svg>`
);

const RICE_STAPLES_SVG = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFFBEB"/><stop offset="100%" stop-color="#FDE68A"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#g3)"/>
    <rect x="68" y="42" width="104" height="82" rx="14" fill="#D97706" stroke="#78350F" stroke-width="3"/>
    <path d="M84 42l8-14h56l8 14" fill="#F59E0B" stroke="#78350F" stroke-width="3"/>
    <rect x="86" y="64" width="68" height="36" rx="8" fill="#FEF3C7"/>
    <text x="120" y="87" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="900" fill="#92400E">RICE &amp; DAL</text>
    <text x="120" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="800" fill="#78350F">RICE, GRAINS &amp; STAPLES</text>
  </svg>`
);

const HOUSEHOLD_SVG = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F0FDF4"/><stop offset="100%" stop-color="#BBF7D0"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#g4)"/>
    <rect x="78" y="44" width="42" height="78" rx="10" fill="#10B981" stroke="#064E3B" stroke-width="3"/>
    <rect x="90" y="30" width="18" height="14" rx="4" fill="#34D399" stroke="#064E3B" stroke-width="2.5"/>
    <rect x="132" y="62" width="36" height="60" rx="8" fill="#0EA5E9" stroke="#0C4A6E" stroke-width="3"/>
    <text x="120" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="800" fill="#064E3B">HOUSEHOLD ESSENTIALS</text>
  </svg>`
);

const OIL_MASALA_SVG = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
    <defs><linearGradient id="g5" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FEFCE8"/><stop offset="100%" stop-color="#FDE047"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#g5)"/>
    <rect x="74" y="44" width="38" height="78" rx="10" fill="#EAB308" stroke="#854D0E" stroke-width="3"/>
    <rect x="84" y="30" width="18" height="14" rx="4" fill="#CA8A04" stroke="#854D0E" stroke-width="2.5"/>
    <circle cx="152" cy="86" r="24" fill="#DC2626" stroke="#7F1D1D" stroke-width="3"/>
    <circle cx="152" cy="86" r="10" fill="#FCA5A5"/>
    <text x="120" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="800" fill="#713F12">OIL, MASALA &amp; SUGAR</text>
  </svg>`
);

export const GROCERY_EXPRESS_HERO_IMAGE = encodeSvg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220">
    <defs><linearGradient id="gh" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#065F46"/><stop offset="100%" stop-color="#10B981"/></linearGradient></defs>
    <rect width="360" height="220" rx="20" fill="url(#gh)"/>
    <path d="M90 88h180l-22 86H112L90 88z" fill="#FFFFFF" opacity="0.95"/>
    <path d="M132 88V62a48 48 0 0 1 96 0v26" fill="none" stroke="#A7F3D0" stroke-width="10" stroke-linecap="round"/>
    <circle cx="152" cy="126" r="14" fill="#EF4444"/>
    <circle cx="188" cy="122" r="16" fill="#F59E0B"/>
    <circle cx="216" cy="132" r="12" fill="#22C55E"/>
    <text x="180" y="200" text-anchor="middle" font-family="system-ui,sans-serif" font-size="15" font-weight="900" fill="#ECFDF5">30-45 MIN EXPRESS GROCERY</text>
  </svg>`
);

export const GROCERY_CATEGORIES: Array<{
  id: GroceryCategory;
  title: string;
  mlTitle: string;
  subtitle: string;
  imageUrl: string;
}> = [
  {
    id: 'Rice, Grains & Staples',
    title: 'Rice & Grains',
    mlTitle: 'അരി & ധാന്യങ്ങൾ',
    subtitle: 'Matta rice, Jaya rice, basmati, dal & pulses',
    imageUrl: RICE_STAPLES_SVG,
  },
  {
    id: 'Vegetables & Fruits',
    title: 'Vegetables & Fruits',
    mlTitle: 'പച്ചക്കറികൾ & പഴങ്ങൾ',
    subtitle: 'Farm-fresh greens, tomatoes, onions & fruits',
    imageUrl: VEG_FRUITS_SVG,
  },
  {
    id: 'Oil & Masala',
    title: 'Oil & Masala',
    mlTitle: 'എണ്ണ, മസാല & പഞ്ചസാര',
    subtitle: 'Coconut oil, spices, chilli, sugar & salt',
    imageUrl: OIL_MASALA_SVG,
  },
  {
    id: 'Household & Daily Essentials',
    title: 'Daily Essentials',
    mlTitle: 'നിത്യോപയോഗ സാധനങ്ങൾ',
    subtitle: 'Dishwash, detergent, soaps & home cleaning',
    imageUrl: HOUSEHOLD_SVG,
  },
  {
    id: 'Fresh Fish & Meat',
    title: 'Fish & Meat',
    mlTitle: 'മീൻ & ഇറച്ചി',
    subtitle: 'Cleaned coastal catch & fresh dressed cuts',
    imageUrl: FISH_MEAT_SVG,
  },
];

export function getGroceryCategoryImage(category: GroceryCategory | string): string {
  const s = String(category || '').trim().toLowerCase();
  const found = GROCERY_CATEGORIES.find(
    c => c.id.toLowerCase() === s || c.title.toLowerCase() === s
  );
  return found ? found.imageUrl : VEG_FRUITS_SVG;
}

export const MAX_GROCERY_DELIVERY_RADIUS_KM = 5;
export const BASE_DELIVERY_FEE_UP_TO_2KM = 25;
export const EXTRA_FEE_PER_KM = 10;

export interface DistanceDeliveryCalculation {
  distanceKm: number;
  billableExtraKm: number;
  deliveryFee: number;
  isWithinRange: boolean;
  maxRadiusKm: number;
  formulaLabel: string;
}

export function calculateHaversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const rawKm = R * c;
  return Math.max(0.1, Math.round(rawKm * 10) / 10);
}

/**
 * Distance-based Grocery / Daily Mart Delivery Fee Rules:
 * - Max delivery range: 5 km
 * - 0 to 2 km: ₹25 fixed minimum charge
 * - Above 2 km: +₹10 per extra km (3km=₹35, 4km=₹45, 5km=₹55)
 */
export function calculateDistanceBasedDeliveryFee(
  distanceKm: number
): DistanceDeliveryCalculation {
  const safeKm = Number.isFinite(distanceKm) && distanceKm >= 0 ? distanceKm : 0;
  const roundedKm = Math.round(safeKm * 10) / 10;
  const isWithinRange = roundedKm <= MAX_GROCERY_DELIVERY_RADIUS_KM;
  const billableExtraKm = roundedKm > 2 ? Math.ceil(roundedKm - 2) : 0;
  const deliveryFee = BASE_DELIVERY_FEE_UP_TO_2KM + billableExtraKm * EXTRA_FEE_PER_KM;
  const formulaLabel =
    billableExtraKm > 0
      ? `₹${BASE_DELIVERY_FEE_UP_TO_2KM} + ${billableExtraKm}×₹${EXTRA_FEE_PER_KM} = ₹${deliveryFee}`
      : `Up to 2 km · ₹${BASE_DELIVERY_FEE_UP_TO_2KM}`;
  return {
    distanceKm: roundedKm,
    billableExtraKm,
    deliveryFee,
    isWithinRange,
    maxRadiusKm: MAX_GROCERY_DELIVERY_RADIUS_KM,
    formulaLabel,
  };
}

export function resolveOrderDeliveryDistanceAndFee(order: {
  deliveryDistanceKm?: number;
  deliveryCharge?: number;
  pickupLat?: number;
  pickupLng?: number;
  dropLat?: number;
  dropLng?: number;
}): { distanceKm: number; deliveryFee: number } {
  let distanceKm =
    typeof order.deliveryDistanceKm === 'number' &&
    Number.isFinite(order.deliveryDistanceKm) &&
    order.deliveryDistanceKm > 0
      ? Math.round(order.deliveryDistanceKm * 10) / 10
      : 0;

  if (
    distanceKm === 0 &&
    typeof order.pickupLat === 'number' &&
    typeof order.pickupLng === 'number' &&
    typeof order.dropLat === 'number' &&
    typeof order.dropLng === 'number' &&
    Number.isFinite(order.pickupLat) &&
    Number.isFinite(order.pickupLng) &&
    Number.isFinite(order.dropLat) &&
    Number.isFinite(order.dropLng)
  ) {
    distanceKm = calculateHaversineDistanceKm(
      order.pickupLat,
      order.pickupLng,
      order.dropLat,
      order.dropLng
    );
  }

  const storedCharge =
    typeof order.deliveryCharge === 'number' && Number.isFinite(order.deliveryCharge)
      ? order.deliveryCharge
      : 0;

  if (storedCharge > 0) {
    return { distanceKm, deliveryFee: Math.round(storedCharge) };
  }

  const calc = calculateDistanceBasedDeliveryFee(distanceKm > 0 ? distanceKm : 2);
  return { distanceKm: distanceKm > 0 ? distanceKm : 2, deliveryFee: calc.deliveryFee };
}

export function calculateGroceryDeliveryFee(
  subtotal: number,
  settings?: {
    groceryDeliveryMode?: 'free' | 'fixed' | 'min_order';
    groceryDeliveryFee?: number;
    groceryFreeDeliveryMinOrder?: number;
  } | null
): GroceryDeliveryCalculation {
  const mode: 'free' | 'fixed' | 'min_order' =
    settings?.groceryDeliveryMode === 'fixed' || settings?.groceryDeliveryMode === 'min_order'
      ? settings.groceryDeliveryMode
      : 'free';
  const configuredFee = Math.max(0, Math.round(Number(settings?.groceryDeliveryFee ?? 25)));
  const freeThreshold = Math.max(0, Math.round(Number(settings?.groceryFreeDeliveryMinOrder ?? 300)));
  const cleanSubtotal = Math.max(0, Math.round(Number(subtotal || 0)));

  if (mode === 'free') {
    return {
      mode,
      configuredFee: 0,
      freeThreshold: 0,
      deliveryFee: 0,
      isFree: true,
      amountToFree: 0,
      summaryLabel: 'FREE Local Delivery',
    };
  }

  if (mode === 'fixed') {
    const fee = cleanSubtotal > 0 ? configuredFee : 0;
    return {
      mode,
      configuredFee,
      freeThreshold: 0,
      deliveryFee: fee,
      isFree: configuredFee === 0,
      amountToFree: 0,
      summaryLabel:
        configuredFee === 0
          ? 'FREE Local Delivery'
          : `Fixed Delivery Fee: ₹${configuredFee}`,
    };
  }

  // min_order mode
  if (cleanSubtotal >= freeThreshold) {
    return {
      mode,
      configuredFee,
      freeThreshold,
      deliveryFee: 0,
      isFree: true,
      amountToFree: 0,
      summaryLabel: `FREE Delivery (Orders ₹${freeThreshold}+)`,
    };
  }

  const amountToFree = Math.max(0, freeThreshold - cleanSubtotal);
  const fee = cleanSubtotal > 0 ? configuredFee : 0;
  return {
    mode,
    configuredFee,
    freeThreshold,
    deliveryFee: fee,
    isFree: false,
    amountToFree,
    summaryLabel: `FREE above ₹${freeThreshold} (otherwise ₹${configuredFee})`,
  };
}

export function getUnitFamily(unit: GroceryUnitKind): UnitFamily {
  if (unit === 'kg' || unit === 'g') return 'mass';
  if (unit === 'L' || unit === 'ml') return 'volume';
  return 'count';
}

export function normalizeUnitToken(rawUnit: string): GroceryUnitKind {
  const s = String(rawUnit || '').trim().toLowerCase();
  if (s === 'kg' || s === 'kgs' || s === 'kilogram' || s === 'kilograms') return 'kg';
  if (s === 'g' || s === 'gm' || s === 'gms' || s === 'gram' || s === 'grams') return 'g';
  if (s === 'l' || s === 'ltr' || s === 'ltrs' || s === 'liter' || s === 'liters' || s === 'litre' || s === 'litres') {
    return 'L';
  }
  if (s === 'ml' || s === 'mls' || s === 'milliliter' || s === 'milliliters') return 'ml';
  if (s === 'pack' || s === 'packs' || s === 'pkt' || s === 'pkts' || s === 'packet' || s === 'packets' || s === 'box' || s === 'bottle' || s === 'bottles') {
    return 'pack';
  }
  return 'pcs';
}

export function parseWeightExpression(rawLabel: string): ParsedWeight | null {
  const clean = String(rawLabel || '').trim();
  if (!clean) return null;
  const match = clean.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = normalizeUnitToken(match[2]);
  const family = getUnitFamily(unit);
  const normalizedAmount =
    unit === 'kg' || unit === 'L' ? amount * 1000 : amount;
  return { amount, unit, family, normalizedAmount };
}

export function formatWeightLabel(amount: number, unit: GroceryUnitKind): string {
  if (!Number.isFinite(amount) || amount <= 0) {
    return unit === 'pcs' ? '1 pc' : unit === 'pack' ? '1 pack' : `1 ${unit}`;
  }
  const rounded = Math.round(amount * 1000) / 1000;
  const numStr = Number.isInteger(rounded) ? String(rounded) : String(Number(rounded.toFixed(2)));
  if (unit === 'pcs') return `${numStr} ${rounded === 1 ? 'pc' : 'pcs'}`;
  if (unit === 'pack') return `${numStr} ${rounded === 1 ? 'pack' : 'packs'}`;
  return `${numStr} ${unit}`;
}

export function getItemBaseRate(item: GroceryItem): {
  unitLabel: string;
  parsed: ParsedWeight;
  salePrice: number;
  mrpPrice: number;
} {
  const explicitUnit = String(item.baseRateUnit || '').trim();
  const explicitParsed = explicitUnit ? parseWeightExpression(explicitUnit) : null;
  const explicitSale = Number(item.baseRatePrice ?? 0);
  const explicitMrp = Number(item.baseRateMrp ?? 0);

  if (explicitParsed && explicitSale > 0) {
    return {
      unitLabel: explicitUnit,
      parsed: explicitParsed,
      salePrice: explicitSale,
      mrpPrice: Math.max(explicitSale, explicitMrp > 0 ? explicitMrp : explicitSale),
    };
  }

  const opts =
    item.unitOptions && item.unitOptions.length > 0
      ? item.unitOptions
      : [
          {
            label: item.unit || '1kg',
            price: item.price,
            discountPrice: item.discountPrice,
          },
        ];

  const preferredOpt =
    opts.find(o => /^(1\s*(?:kg|l|pc|pcs|pack|packs)|10\s*pcs)$/i.test(o.label.trim())) || opts[0];
  const parsedOpt = parseWeightExpression(preferredOpt.label) || {
    amount: 1,
    unit: 'kg' as GroceryUnitKind,
    family: 'mass' as UnitFamily,
    normalizedAmount: 1000,
  };
  const sale = Math.max(
    1,
    Number(preferredOpt.discountPrice > 0 ? preferredOpt.discountPrice : preferredOpt.price || 1)
  );
  const mrp = Math.max(sale, Number(preferredOpt.price || sale));

  // Normalize canonical display to 1kg / 1L / 1pc / 1pack if needed
  if (parsedOpt.family === 'mass') {
    const perKgSale = Math.max(1, Math.round((sale / parsedOpt.normalizedAmount) * 1000));
    const perKgMrp = Math.max(perKgSale, Math.round((mrp / parsedOpt.normalizedAmount) * 1000));
    return {
      unitLabel: '1kg',
      parsed: { amount: 1, unit: 'kg', family: 'mass', normalizedAmount: 1000 },
      salePrice: perKgSale,
      mrpPrice: perKgMrp,
    };
  }
  if (parsedOpt.family === 'volume') {
    const perLSale = Math.max(1, Math.round((sale / parsedOpt.normalizedAmount) * 1000));
    const perLMrp = Math.max(perLSale, Math.round((mrp / parsedOpt.normalizedAmount) * 1000));
    return {
      unitLabel: '1L',
      parsed: { amount: 1, unit: 'L', family: 'volume', normalizedAmount: 1000 },
      salePrice: perLSale,
      mrpPrice: perLMrp,
    };
  }
  const perUnitSale = Math.max(1, Math.round(sale / parsedOpt.normalizedAmount));
  const perUnitMrp = Math.max(perUnitSale, Math.round(mrp / parsedOpt.normalizedAmount));
  return {
    unitLabel: parsedOpt.unit === 'pack' ? '1pack' : '1pc',
    parsed: { amount: 1, unit: parsedOpt.unit, family: 'count', normalizedAmount: 1 },
    salePrice: perUnitSale,
    mrpPrice: perUnitMrp,
  };
}

export function getCompatibleUnits(item: GroceryItem): GroceryUnitKind[] {
  const base = getItemBaseRate(item);
  if (base.parsed.family === 'volume') return ['L', 'ml', 'kg', 'g'];
  if (base.parsed.family === 'count') return ['pcs', 'pack'];
  return ['kg', 'g', 'L', 'ml'];
}

export function calculateProportionalPrice(
  item: GroceryItem,
  amount: number,
  unit: GroceryUnitKind
): { unitLabel: string; salePrice: number; mrpPrice: number } {
  const cleanAmount = Number(amount);
  const unitLabel = formatWeightLabel(
    Number.isFinite(cleanAmount) && cleanAmount > 0 ? cleanAmount : 1,
    unit
  );
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    return { unitLabel, salePrice: 0, mrpPrice: 0 };
  }

  const base = getItemBaseRate(item);
  const requestedFamily = getUnitFamily(unit);
  let ratio = cleanAmount / base.parsed.amount;

  if (requestedFamily === base.parsed.family) {
    const requestedNormalized =
      unit === 'kg' || unit === 'L' ? cleanAmount * 1000 : cleanAmount;
    ratio = requestedNormalized / base.parsed.normalizedAmount;
  } else if (base.parsed.family === 'mass' && requestedFamily === 'volume') {
    const requestedNormalized = unit === 'L' ? cleanAmount * 1000 : cleanAmount;
    ratio = requestedNormalized / base.parsed.normalizedAmount;
  } else if (base.parsed.family === 'volume' && requestedFamily === 'mass') {
    const requestedNormalized = unit === 'kg' ? cleanAmount * 1000 : cleanAmount;
    ratio = requestedNormalized / base.parsed.normalizedAmount;
  }

  const salePrice = Math.max(1, Math.round(base.salePrice * ratio));
  const mrpPrice = Math.max(salePrice, Math.round(base.mrpPrice * ratio));
  return { unitLabel, salePrice, mrpPrice };
}

export function generatePresetOptionsFromBaseRate(
  baseUnit: string,
  baseSale: number,
  baseMrp: number
): GroceryUnitOption[] {
  const parsed = parseWeightExpression(baseUnit) || {
    amount: 1,
    unit: 'kg' as GroceryUnitKind,
    family: 'mass' as UnitFamily,
    normalizedAmount: 1000,
  };
  const cleanSale = Math.max(1, Number(baseSale || 1));
  const cleanMrp = Math.max(cleanSale, Number(baseMrp || cleanSale));

  const targets: Array<{ label: string; normalized: number }> =
    parsed.family === 'volume'
      ? [
          { label: '250ml', normalized: 250 },
          { label: '500ml', normalized: 500 },
          { label: '1L', normalized: 1000 },
          { label: '2L', normalized: 2000 },
          { label: '5L', normalized: 5000 },
        ]
      : parsed.family === 'count'
        ? parsed.unit === 'pack'
          ? [
              { label: '1 pack', normalized: 1 },
              { label: '2 packs', normalized: 2 },
              { label: '6 packs', normalized: 6 },
              { label: '10 packs', normalized: 10 },
            ]
          : [
              { label: '1 pc', normalized: 1 },
              { label: '6 pcs', normalized: 6 },
              { label: '10 pcs', normalized: 10 },
              { label: '30 pcs', normalized: 30 },
            ]
        : [
            { label: '500g', normalized: 500 },
            { label: '1kg', normalized: 1000 },
            { label: '2kg', normalized: 2000 },
            { label: '5kg', normalized: 5000 },
            { label: '10kg', normalized: 10000 },
          ];

  return targets.map(t => {
    const ratio = t.normalized / parsed.normalizedAmount;
    const discountPrice = Math.max(1, Math.round(cleanSale * ratio));
    const price = Math.max(discountPrice, Math.round(cleanMrp * ratio));
    return { label: t.label, price, discountPrice };
  });
}

export const STARTER_GROCERY_ITEMS: GroceryItem[] = [
  {
    id: 'groc_tomato_fresh',
    name: 'Farm Fresh Red Tomatoes (തക്കാളി)',
    malayalamName: 'നാടൻ തക്കാളി',
    category: 'Vegetables & Fruits',
    description: 'Hand-picked ripe juicy tomatoes delivered fresh within 30–45 minutes.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 44,
    baseRateMrp: 56,
    unitOptions: [
      { label: '500g', price: 30, discountPrice: 24 },
      { label: '1kg', price: 56, discountPrice: 44 },
      { label: '2kg', price: 110, discountPrice: 85 },
    ],
    price: 56,
    discountPrice: 44,
    stock: 40,
    imageUrl: VEG_FRUITS_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 1,
  },
  {
    id: 'groc_onion_red',
    name: 'Quality Big Red Onion (സവാള)',
    malayalamName: 'സവാള',
    category: 'Vegetables & Fruits',
    description: 'Crisp farm-direct onions sorted for daily Kerala cooking.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 42,
    baseRateMrp: 52,
    unitOptions: [
      { label: '500g', price: 28, discountPrice: 22 },
      { label: '1kg', price: 52, discountPrice: 42 },
      { label: '5kg', price: 250, discountPrice: 199 },
    ],
    price: 52,
    discountPrice: 42,
    stock: 50,
    imageUrl: VEG_FRUITS_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 2,
  },
  {
    id: 'groc_banana_nendran',
    name: 'Kerala Nendran Banana (നേന്ത്രപ്പഴം)',
    malayalamName: 'നേന്ത്രപ്പഴം',
    category: 'Vegetables & Fruits',
    description: 'Fresh semi-ripe & ripe Kerala Nendran bananas.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 68,
    baseRateMrp: 80,
    unitOptions: [
      { label: '500g', price: 42, discountPrice: 35 },
      { label: '1kg', price: 80, discountPrice: 68 },
    ],
    price: 80,
    discountPrice: 68,
    stock: 30,
    imageUrl: VEG_FRUITS_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 3,
  },
  {
    id: 'groc_fish_mathi',
    name: 'Fresh Cleaned Coastal Sardines (മത്തി)',
    malayalamName: 'വൃത്തിയാക്കിയ മത്തി',
    category: 'Fresh Fish & Meat',
    description: 'Daily harbor catch, freshly cleaned and packed hygienically.',
    unit: '500g',
    baseRateUnit: '1kg',
    baseRatePrice: 259,
    baseRateMrp: 310,
    unitOptions: [
      { label: '500g', price: 160, discountPrice: 135 },
      { label: '1kg', price: 310, discountPrice: 259 },
    ],
    price: 160,
    discountPrice: 135,
    stock: 20,
    imageUrl: FISH_MEAT_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 4,
  },
  {
    id: 'groc_chicken_curry',
    name: 'Fresh Skinless Chicken Curry Cut (ചിക്കൻ)',
    malayalamName: 'കോഴി ഇറച്ചി (കറി കട്ട്)',
    category: 'Fresh Fish & Meat',
    description: 'Hygienically dressed tender curry-cut chicken pieces.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 229,
    baseRateMrp: 270,
    unitOptions: [
      { label: '500g', price: 140, discountPrice: 119 },
      { label: '1kg', price: 270, discountPrice: 229 },
      { label: '2kg', price: 520, discountPrice: 445 },
    ],
    price: 270,
    discountPrice: 229,
    stock: 25,
    imageUrl: FISH_MEAT_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 5,
  },
  {
    id: 'groc_matta_rice',
    name: 'Palakkadan Matta Rice (മട്ട അരി)',
    malayalamName: 'പാലക്കാടൻ മട്ട അരി',
    category: 'Rice, Grains & Staples',
    description: 'Rich fiber traditional Kerala red matta rice for everyday meals.',
    unit: '5kg',
    baseRateUnit: '1kg',
    baseRatePrice: 59,
    baseRateMrp: 68,
    unitOptions: [
      { label: '1kg', price: 68, discountPrice: 59 },
      { label: '5kg', price: 325, discountPrice: 279 },
      { label: '10kg', price: 640, discountPrice: 549 },
    ],
    price: 325,
    discountPrice: 279,
    stock: 35,
    imageUrl: RICE_STAPLES_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 6,
  },
  {
    id: 'groc_jaya_rice',
    name: 'Premium Jaya Rice (ജയ അരി)',
    malayalamName: 'ജയ അരി',
    category: 'Rice, Grains & Staples',
    description: 'Clean white parboiled Jaya rice for soft everyday meals.',
    unit: '5kg',
    baseRateUnit: '1kg',
    baseRatePrice: 55,
    baseRateMrp: 62,
    unitOptions: [
      { label: '1kg', price: 62, discountPrice: 55 },
      { label: '5kg', price: 300, discountPrice: 265 },
      { label: '10kg', price: 590, discountPrice: 520 },
    ],
    price: 300,
    discountPrice: 265,
    stock: 40,
    imageUrl: RICE_STAPLES_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 7,
  },
  {
    id: 'groc_basmati_rice',
    name: 'Long-Grain Biriyani Basmati Rice (ബസ്മതി അരി)',
    malayalamName: 'ബസ്മതി അരി',
    category: 'Rice, Grains & Staples',
    description: 'Aromatic aged extra-long grain basmati rice.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 118,
    baseRateMrp: 145,
    unitOptions: [
      { label: '1kg', price: 145, discountPrice: 118 },
      { label: '5kg', price: 699, discountPrice: 569 },
    ],
    price: 145,
    discountPrice: 118,
    stock: 28,
    imageUrl: RICE_STAPLES_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 8,
  },
  {
    id: 'groc_coconut_oil',
    name: 'Pure Cold-Pressed Coconut Oil (വെളിച്ചെണ്ണ)',
    malayalamName: 'ശുദ്ധമായ വെളിച്ചെണ്ണ',
    category: 'Oil & Masala',
    description: '100% pure roasted Kerala coconut oil for authentic aroma and taste.',
    unit: '1L',
    baseRateUnit: '1L',
    baseRatePrice: 239,
    baseRateMrp: 280,
    unitOptions: [
      { label: '500ml', price: 145, discountPrice: 125 },
      { label: '1L', price: 280, discountPrice: 239 },
      { label: '2L', price: 540, discountPrice: 465 },
    ],
    price: 280,
    discountPrice: 239,
    stock: 30,
    imageUrl: OIL_MASALA_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 9,
  },
  {
    id: 'groc_sugar_white',
    name: 'Refined Pure Crystal Sugar (പഞ്ചസാര)',
    malayalamName: 'പഞ്ചസാര',
    category: 'Oil & Masala',
    description: 'Clean sulphur-free crystal sugar packed hygienically.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 46,
    baseRateMrp: 54,
    unitOptions: [
      { label: '500g', price: 28, discountPrice: 24 },
      { label: '1kg', price: 54, discountPrice: 46 },
      { label: '2kg', price: 105, discountPrice: 90 },
      { label: '5kg', price: 255, discountPrice: 220 },
    ],
    price: 54,
    discountPrice: 46,
    stock: 50,
    imageUrl: OIL_MASALA_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 10,
  },
  {
    id: 'groc_dishwash_gel',
    name: 'Lemon Fresh Dishwash Liquid Gel (ഡിഷ്‌വാഷ്)',
    malayalamName: 'പാത്രം കഴുകുന്ന ജെൽ',
    category: 'Household & Daily Essentials',
    description: 'Concentrated grease-cutting lemon gel gentle on hands.',
    unit: '500ml',
    baseRateUnit: '1L',
    baseRatePrice: 179,
    baseRateMrp: 215,
    unitOptions: [
      { label: '500ml', price: 115, discountPrice: 95 },
      { label: '1L', price: 215, discountPrice: 179 },
    ],
    price: 115,
    discountPrice: 95,
    stock: 40,
    imageUrl: HOUSEHOLD_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 11,
  },
  {
    id: 'groc_laundry_detergent',
    name: 'Daily Fresh Laundry Detergent Pack (ഡിറ്റർജന്റ്)',
    malayalamName: 'അലക്കുപൊടി',
    category: 'Household & Daily Essentials',
    description: 'Gentle fresh-scent washing powder suitable for hand & machine wash.',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 99,
    baseRateMrp: 125,
    unitOptions: [
      { label: '500g', price: 65, discountPrice: 54 },
      { label: '1kg', price: 125, discountPrice: 99 },
      { label: '2kg', price: 240, discountPrice: 189 },
    ],
    price: 125,
    discountPrice: 99,
    stock: 45,
    imageUrl: HOUSEHOLD_SVG,
    deliveryEta: '30–45 Mins Local Delivery',
    visible: true,
    sortOrder: 12,
  },
];

export const DEFAULT_LOCAL_DELIVERY_BOYS: LocalDeliveryBoy[] = [];

const GROCERY_STORAGE_KEY = 'amal_grocery_items_v1';
const GROCERY_DELETED_KEY = 'amal_deleted_grocery_ids_v1';
const GROCERY_ITEMS_INITIALIZED_KEY = 'amal_grocery_items_initialized_v1';
const GROCERY_CART_KEY = 'amal_grocery_cart_v1';

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getDeletedGroceryIds(): string[] {
  const parsed = safeParse<unknown[]>(localStorage.getItem(GROCERY_DELETED_KEY), []);
  return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
}

export function syncDeletedGroceryIds(ids: string[]): string[] {
  const clean = Array.from(new Set(ids.map(String).filter(Boolean))).slice(0, 200);
  try {
    localStorage.setItem(GROCERY_DELETED_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota
  }
  return clean;
}

export function getLocalGroceryItems(): GroceryItem[] {
  const deletedSet = new Set(getDeletedGroceryIds());
  const raw = safeParse<GroceryItem[] | null>(localStorage.getItem(GROCERY_STORAGE_KEY), null);
  if (Array.isArray(raw)) {
    return raw.filter(it => it && it.id && !deletedSet.has(it.id));
  }
  if (localStorage.getItem(GROCERY_ITEMS_INITIALIZED_KEY) === 'true') {
    return [];
  }
  return STARTER_GROCERY_ITEMS.filter(it => !deletedSet.has(it.id));
}

export function saveLocalGroceryItems(items: GroceryItem[]): GroceryItem[] {
  const deletedSet = new Set(getDeletedGroceryIds());
  const clean = items.filter(it => it && it.id && !deletedSet.has(it.id));
  try {
    localStorage.setItem(GROCERY_STORAGE_KEY, JSON.stringify(clean));
    localStorage.setItem(GROCERY_ITEMS_INITIALIZED_KEY, 'true');
    window.dispatchEvent(new Event('amal_store_updated'));
  } catch {
    // ignore quota
  }
  return clean;
}

export function mergeRemoteGroceryItems(
  remote: GroceryItem[],
  authoritative = true
): GroceryItem[] {
  const deletedSet = new Set(getDeletedGroceryIds());
  const remoteMap = new Map<string, GroceryItem>();
  remote.forEach(it => {
    if (it && it.id && !deletedSet.has(it.id)) {
      remoteMap.set(it.id, it);
    }
  });
  if (remoteMap.size === 0 && authoritative) {
    return saveLocalGroceryItems([]);
  }
  const localOnly = getLocalGroceryItems().filter(
    it => it && it.id && !deletedSet.has(it.id) && !remoteMap.has(it.id)
  );
  const merged = remoteMap.size > 0 ? Array.from(remoteMap.values()) : localOnly;
  merged.sort((a, b) => Number(a.sortOrder ?? 99) - Number(b.sortOrder ?? 99));
  return saveLocalGroceryItems(merged);
}

export function getGroceryCart(): GroceryCartEntry[] {
  const parsed = safeParse<GroceryCartEntry[]>(localStorage.getItem(GROCERY_CART_KEY), []);
  return Array.isArray(parsed) ? parsed.filter(c => c && c.itemId && c.quantity > 0) : [];
}

export function saveGroceryCart(entries: GroceryCartEntry[]): GroceryCartEntry[] {
  const clean = entries.filter(c => c && c.itemId && c.quantity > 0);
  try {
    localStorage.setItem(GROCERY_CART_KEY, JSON.stringify(clean));
    window.dispatchEvent(new Event('amal_grocery_cart_updated'));
  } catch {
    // ignore quota
  }
  return clean;
}

export function formatPackItemsToList(packItems: GroceryPackItem[]): string {
  return packItems
    .filter(p => p && p.name.trim())
    .map(p => {
      const n = p.name.trim();
      const w = p.weight.trim();
      return w ? `${n} — ${w}` : n;
    })
    .join(', ');
}

export function parseItemsListToPackItems(itemsList: string): GroceryPackItem[] {
  if (!itemsList || !itemsList.trim()) return [];
  return itemsList
    .split(/[,;\n]+/)
    .map(raw => raw.trim())
    .filter(Boolean)
    .map(token => {
      const dashMatch = token.match(/^(.+?)\s+[—\-–:]\s+(.+)$/);
      if (dashMatch) {
        return { name: dashMatch[1].trim(), weight: dashMatch[2].trim() };
      }
      const parenMatch = token.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
      if (parenMatch) {
        return { name: parenMatch[1].trim(), weight: parenMatch[2].trim() };
      }
      const prefixQtyMatch = token.match(
        /^(\d+(?:\.\d+)?\s*(?:kg|g|gm|gms|grams|ml|l|ltr|ltrs|liter|liters|pcs|pc|pack|packs|packet|packets|pkt|pkts|box|bottle|bottles|x))\s+(.+)$/i
      );
      if (prefixQtyMatch) {
        return { name: prefixQtyMatch[2].trim(), weight: prefixQtyMatch[1].trim() };
      }
      const suffixQtyMatch = token.match(
        /^(.+?)\s+(\d+(?:\.\d+)?\s*(?:kg|g|gm|gms|grams|ml|l|ltr|ltrs|liter|liters|pcs|pc|pack|packs|packet|packets|pkt|pkts|box|bottle|bottles))$/i
      );
      if (suffixQtyMatch) {
        return { name: suffixQtyMatch[1].trim(), weight: suffixQtyMatch[2].trim() };
      }
      return { name: token, weight: '' };
    });
}

export function getPackagePackItems(pkg: Pick<GroceryPackage, 'packItems' | 'itemsList'>): GroceryPackItem[] {
  if (Array.isArray(pkg.packItems) && pkg.packItems.length > 0) {
    return pkg.packItems
      .filter(it => it && String(it.name || '').trim())
      .map(it => ({
        name: String(it.name || '').trim(),
        weight: String(it.weight || '').trim(),
      }));
  }
  return parseItemsListToPackItems(pkg.itemsList || '');
}

export const STARTER_GROCERY_PACKAGES: GroceryPackage[] = [
  {
    id: 'groc_pkg_family_weekly',
    title: 'Weekly Family Grocery Essentials Pack',
    malayalamTitle: 'ആഴ്ചയിലെ കുടുംബ പലവ്യഞ്ജന കിറ്റ്',
    itemsList:
      '5kg Matta Rice, 1L Coconut Oil, 1kg Fresh Onion, 1kg Tomato, 500g Toor Dal, 1kg Sugar, 250g Premium Tea',
    originalPrice: 850,
    price: 649,
    packagePrice: 649,
    discountPercent: 24,
    imageUrl: RICE_STAPLES_SVG,
    badge: 'SUPER SAVER',
    stock: 25,
    visible: true,
    sortOrder: 1,
  },
  {
    id: 'groc_pkg_veggie_box',
    title: 'Fresh Kitchen Veggie Box (Daily Pack)',
    malayalamTitle: 'പച്ചക്കറി കിറ്റ് (ദിവസേനയുള്ളത്)',
    itemsList:
      '1kg Red Tomato, 1kg Big Onion, 1kg Potato, 500g Carrot, 500g French Beans, 250g Green Chilli, Fresh Curry Leaves',
    originalPrice: 380,
    price: 289,
    packagePrice: 289,
    discountPercent: 24,
    imageUrl: VEG_FRUITS_SVG,
    badge: 'FARM FRESH',
    stock: 30,
    visible: true,
    sortOrder: 2,
  },
  {
    id: 'groc_pkg_seafood_special',
    title: 'Coastal Seafood & Curry Masala Combo',
    malayalamTitle: 'മീൻകറി സ്പെഷ്യൽ കോംബോ',
    itemsList:
      '1kg Fresh Cleaned Fish (Sardines / Mackerel), 500ml Cold Pressed Coconut Oil, 100g Kudampuli, 250g Shallots, Fresh Ginger & Garlic',
    originalPrice: 530,
    price: 419,
    packagePrice: 419,
    discountPercent: 21,
    imageUrl: FISH_MEAT_SVG,
    badge: 'CHEF PICK',
    stock: 20,
    visible: true,
    sortOrder: 3,
  },
  {
    id: 'groc_pkg_home_clean',
    title: 'Monthly Home & Kitchen Care Kit',
    malayalamTitle: 'വീട്ടുപകരണ ശുചിത്വ കിറ്റ്',
    itemsList:
      '1L Concentrated Dishwash Gel, 2x Handwash Refill, 1kg Washing Powder, Surface Cleaner 500ml, 3-Pack Scrub Pads',
    originalPrice: 420,
    price: 329,
    packagePrice: 329,
    discountPercent: 22,
    imageUrl: HOUSEHOLD_SVG,
    badge: 'HYGIENE PACK',
    stock: 35,
    visible: true,
    sortOrder: 4,
  },
];

const GROCERY_PACKAGES_KEY = 'amal_grocery_packages_v1';
const GROCERY_PACKAGES_DELETED_KEY = 'amal_deleted_grocery_package_ids_v1';
const GROCERY_PACKAGES_INITIALIZED_KEY = 'amal_grocery_packages_initialized_v1';

export function getDeletedGroceryPackageIds(): string[] {
  const parsed = safeParse<unknown[]>(localStorage.getItem(GROCERY_PACKAGES_DELETED_KEY), []);
  return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
}

export function syncDeletedGroceryPackageIds(ids: string[]): string[] {
  const clean = Array.from(new Set(ids.map(String).filter(Boolean))).slice(0, 200);
  try {
    localStorage.setItem(GROCERY_PACKAGES_DELETED_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota
  }
  return clean;
}

export function getLocalGroceryPackages(): GroceryPackage[] {
  const deletedSet = new Set(getDeletedGroceryPackageIds());
  const raw = safeParse<GroceryPackage[] | null>(localStorage.getItem(GROCERY_PACKAGES_KEY), null);
  if (Array.isArray(raw)) {
    return raw.filter(p => p && p.id && !deletedSet.has(p.id));
  }
  if (localStorage.getItem(GROCERY_PACKAGES_INITIALIZED_KEY) === 'true') {
    return [];
  }
  return STARTER_GROCERY_PACKAGES.filter(p => !deletedSet.has(p.id));
}

export function saveLocalGroceryPackages(packages: GroceryPackage[]): GroceryPackage[] {
  const deletedSet = new Set(getDeletedGroceryPackageIds());
  const clean = packages.filter(p => p && p.id && !deletedSet.has(p.id));
  try {
    localStorage.setItem(GROCERY_PACKAGES_KEY, JSON.stringify(clean));
    localStorage.setItem(GROCERY_PACKAGES_INITIALIZED_KEY, 'true');
    window.dispatchEvent(new Event('amal_store_updated'));
  } catch {
    // ignore quota
  }
  return clean;
}

export function mergeRemoteGroceryPackages(
  remote: GroceryPackage[],
  authoritative = true
): GroceryPackage[] {
  const deletedSet = new Set(getDeletedGroceryPackageIds());
  const remoteMap = new Map<string, GroceryPackage>();
  remote.forEach(p => {
    if (p && p.id && !deletedSet.has(p.id)) {
      remoteMap.set(p.id, p);
    }
  });
  if (remoteMap.size === 0 && authoritative) {
    return saveLocalGroceryPackages([]);
  }
  const localOnly = getLocalGroceryPackages().filter(
    p => p && p.id && !deletedSet.has(p.id) && !remoteMap.has(p.id)
  );
  const merged = remoteMap.size > 0 ? Array.from(remoteMap.values()) : localOnly;
  merged.sort((a, b) => Number(a.sortOrder ?? 99) - Number(b.sortOrder ?? 99));
  return saveLocalGroceryPackages(merged);
}
