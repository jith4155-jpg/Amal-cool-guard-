export type SpecTemplateType = 'electronics' | 'apparel' | 'general';

export interface ProductSpecDraft {
  templateMode: 'auto' | SpecTemplateType;
  brandName: string;
  // Electronics / Chargers / Appliances
  wattage: string;
  portType: string;
  hasWarranty: boolean;
  warrantyPeriod: string;
  // Apparel / Coats / Dresses / Shirts / Footwear
  availableSizes: string[];
  fabricMaterial: string;
  fitDetails: string;
  color: string;
  // General extra highlights
  extraHighlights: string;
}

export const APPAREL_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL'] as const;
export const FOOTWEAR_SIZES = ['6', '7', '8', '9', '10', '11'] as const;

export const APPAREL_FABRIC_PRESETS = [
  'Cotton',
  'Rayon',
  'Linen',
  'Cotton Blend',
  'Silk Blend',
  'Georgette',
  'Heat-Reflective Poly',
  'Ice-Silk',
] as const;

export const APPAREL_FIT_PRESETS = [
  'Regular Fit',
  'Relaxed Fit',
  'Slim Fit',
  'A-Line',
  'Flared',
  'Oversized',
] as const;

export const ELECTRONICS_PORTS = [
  'USB-C',
  'USB-A + USB-C',
  'USB-A',
  'Dual USB-C',
  'Lightning',
  'Micro USB',
  '3-Pin AC Plug',
  'Wireless',
] as const;

export const DEFAULT_PRODUCT_SPEC_DRAFT: ProductSpecDraft = {
  templateMode: 'auto',
  brandName: '',
  wattage: '',
  portType: 'USB-C',
  hasWarranty: true,
  warrantyPeriod: '1 Year',
  availableSizes: ['S', 'M', 'L', 'XL', 'XXL'],
  fabricMaterial: '',
  fitDetails: 'Regular Fit',
  color: '',
  extraHighlights: '',
};

const ELECTRONICS_KEYWORDS = [
  'charger',
  'mobile',
  'electronic',
  'appliance',
  'gadget',
  'cable',
  'power bank',
  'powerbank',
  'adapter',
  'adaptor',
  'plug',
  'usb',
  'type-c',
  'fan',
  'cooler',
  'smartwatch',
  'watch',
  'audio',
  'speaker',
  'headphone',
  'earbud',
  'earphone',
  'battery',
  'led',
  'light',
  'lamp',
  'iron',
  'mixer',
  'blender',
  'tv',
  'laptop',
  'phone',
  'tablet',
  'electrical',
  'motor',
  'solar',
  'heater',
  'fridge',
  'washing',
  'kettle',
  'trimmer',
  'camera',
];

const APPAREL_KEYWORDS = [
  'coat',
  'overcoat',
  'vest',
  'jacket',
  'dress',
  'shirt',
  't-shirt',
  'tshirt',
  'tee',
  'sleeve',
  'apparel',
  'cloth',
  'wear',
  'hoodie',
  'kurti',
  'kurta',
  'saree',
  'lehenga',
  'pant',
  'jean',
  'trouser',
  'short',
  'skirt',
  'suit',
  'blazer',
  'footwear',
  'shoe',
  'sandal',
  'slipper',
  'boot',
  'sneaker',
  'heel',
  'cap',
  'hat',
  'glove',
  'scarf',
  'uniform',
  'raincoat',
  'rider',
];

export function detectCategorySpecType(categoryName?: string): SpecTemplateType {
  const lower = String(categoryName || '').trim().toLowerCase();
  if (!lower) return 'general';

  if (ELECTRONICS_KEYWORDS.some(kw => lower.includes(kw))) {
    return 'electronics';
  }
  if (APPAREL_KEYWORDS.some(kw => lower.includes(kw))) {
    return 'apparel';
  }
  return 'general';
}

export function isFootwearCategory(categoryName?: string): boolean {
  const lower = String(categoryName || '').trim().toLowerCase();
  return ['footwear', 'shoe', 'sandal', 'slipper', 'boot', 'sneaker', 'heel'].some(kw =>
    lower.includes(kw)
  );
}

export function isDressOrApparelCategory(categoryName?: string): boolean {
  return detectCategorySpecType(categoryName) === 'apparel';
}

export function resolveActiveSpecType(
  categoryName: string,
  templateMode: 'auto' | SpecTemplateType
): SpecTemplateType {
  if (templateMode === 'auto') {
    return detectCategorySpecType(categoryName);
  }
  return templateMode;
}

export function buildFeaturesFromSpecs(
  specs: ProductSpecDraft,
  categoryName: string
): string[] {
  const activeType = resolveActiveSpecType(categoryName, specs.templateMode);
  const list: string[] = [];

  const brand = specs.brandName.trim();
  if (brand) {
    list.push(`Brand: ${brand}`);
  }

  if (activeType === 'electronics') {
    const wattRaw = specs.wattage.trim();
    if (wattRaw) {
      const normalizedWatt = /w$/i.test(wattRaw) ? wattRaw.toUpperCase() : `${wattRaw}W`;
      list.push(`Wattage: ${normalizedWatt}`);
    }
    const port = specs.portType.trim();
    if (port) {
      list.push(`Connector: ${port}`);
    }
    const period = specs.warrantyPeriod.trim();
    if (specs.hasWarranty) {
      list.push(period ? `Warranty: Yes (${period})` : 'Warranty: Yes');
    } else {
      list.push('Warranty: No');
    }
  } else if (activeType === 'apparel') {
    if (specs.availableSizes.length > 0) {
      list.push(`Sizes: ${specs.availableSizes.join(', ')}`);
    }
    const fabric = specs.fabricMaterial.trim();
    if (fabric) {
      list.push(`Fabric / Material: ${fabric}`);
    }
    const fit = specs.fitDetails.trim();
    if (fit) {
      list.push(`Fit: ${fit}`);
    }
    const color = specs.color.trim();
    if (color) {
      list.push(`Color: ${color}`);
    }
  } else {
    const fabric = specs.fabricMaterial.trim();
    if (fabric) {
      list.push(`Material: ${fabric}`);
    }
    const color = specs.color.trim();
    if (color) {
      list.push(`Color: ${color}`);
    }
  }

  const extras = specs.extraHighlights
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  for (const item of extras) {
    if (!list.some(existing => existing.toLowerCase() === item.toLowerCase())) {
      list.push(item);
    }
  }

  if (list.length === 0) {
    return ['Heat Reflective Fabric', 'UV Sun Protection', 'Lightweight & Breathable'];
  }

  return list.slice(0, 20).map(f => f.slice(0, 200));
}

export function parseSpecsFromFeatures(
  features: string[] | undefined,
  categoryName: string
): ProductSpecDraft {
  const detected = detectCategorySpecType(categoryName);
  const draft: ProductSpecDraft = {
    ...DEFAULT_PRODUCT_SPEC_DRAFT,
    templateMode: 'auto',
    fitDetails: '',
    availableSizes: [],
  };

  if (!Array.isArray(features) || features.length === 0) {
    return {
      ...DEFAULT_PRODUCT_SPEC_DRAFT,
      templateMode: 'auto',
      availableSizes: isFootwearCategory(categoryName) ? ['7', '8', '9'] : ['S', 'M', 'L', 'XL', 'XXL'],
    };
  }

  const extraList: string[] = [];

  for (const raw of features) {
    const item = String(raw || '').trim();
    if (!item) continue;
    const lower = item.toLowerCase();

    if (lower.startsWith('brand:')) {
      draft.brandName = item.slice(6).trim();
    } else if (lower.startsWith('wattage:')) {
      draft.wattage = item.slice(8).trim().replace(/w$/i, '');
      draft.templateMode = detected === 'electronics' ? 'auto' : 'electronics';
    } else if (lower.startsWith('connector:') || lower.startsWith('port:') || lower.startsWith('port / connector:')) {
      const idx = item.indexOf(':');
      draft.portType = item.slice(idx + 1).trim();
      draft.templateMode = detected === 'electronics' ? 'auto' : 'electronics';
    } else if (lower.startsWith('warranty:')) {
      const val = item.slice(9).trim();
      if (/^no\b/i.test(val)) {
        draft.hasWarranty = false;
        draft.warrantyPeriod = '';
      } else {
        draft.hasWarranty = true;
        const match = val.match(/\(([^)]+)\)/);
        draft.warrantyPeriod = match ? match[1].trim() : val.replace(/^yes\s*[-·]?\s*/i, '').trim() || '1 Year';
      }
    } else if (lower.startsWith('sizes:') || lower.startsWith('available sizes:')) {
      const idx = item.indexOf(':');
      draft.availableSizes = item
        .slice(idx + 1)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      draft.templateMode = detected === 'apparel' ? 'auto' : 'apparel';
    } else if (lower.startsWith('fabric / material:') || lower.startsWith('fabric:') || lower.startsWith('material:')) {
      const idx = item.indexOf(':');
      draft.fabricMaterial = item.slice(idx + 1).trim();
    } else if (lower.startsWith('fit:')) {
      draft.fitDetails = item.slice(4).trim();
      draft.templateMode = detected === 'apparel' ? 'auto' : 'apparel';
    } else if (lower.startsWith('color:')) {
      draft.color = item.slice(6).trim();
    } else {
      extraList.push(item);
    }
  }

  draft.extraHighlights = extraList.join(', ');
  return draft;
}
