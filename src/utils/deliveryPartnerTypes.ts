export type DeliveryPartnerStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DeliveryHub {
  id: string; // Brand/Hub ID or Zone Code, e.g. "ACG-WYD", "ACG-WYD-MNG"
  name: string; // Location / Town display name, e.g. "Wayanad", "Meenangadi"
  district?: string; // Canonical Kerala district name if district-level hub
  parentDistrict?: string; // Parent Kerala district name for sub-locations / zones
  parentHubId?: string; // Parent district Brand/Hub ID e.g. "ACG-WYD"
  customerCareId?: string; // Zone/Hub Customer Care ID or helpline code
  radiusKm?: number; // Delivery radius in km (defaults to 5 km)
  address?: string;
  lat?: number;
  lng?: number;
  active: boolean;
}

/**
 * All 14 Districts of Kerala pre-seeded with editable unique Brand/Hub IDs.
 * Manager edits saved in settings/payment.deliveryHubs cleanly override these defaults.
 */
export const KERALA_DISTRICTS: DeliveryHub[] = [
  { id: 'ACG-TVM', name: 'Thiruvananthapuram', district: 'Thiruvananthapuram', lat: 8.5241, lng: 76.9366, active: true },
  { id: 'ACG-KLM', name: 'Kollam', district: 'Kollam', lat: 8.8932, lng: 76.6141, active: true },
  { id: 'ACG-PTA', name: 'Pathanamthitta', district: 'Pathanamthitta', lat: 9.2648, lng: 76.787, active: true },
  { id: 'ACG-ALP', name: 'Alappuzha', district: 'Alappuzha', lat: 9.4981, lng: 76.3388, active: true },
  { id: 'ACG-KTM', name: 'Kottayam', district: 'Kottayam', lat: 9.5916, lng: 76.5222, active: true },
  { id: 'ACG-IDK', name: 'Idukki', district: 'Idukki', lat: 9.9189, lng: 77.1025, active: true },
  { id: 'ACG-EKM', name: 'Ernakulam', district: 'Ernakulam', lat: 9.9312, lng: 76.2673, active: true },
  { id: 'ACG-TSR', name: 'Thrissur', district: 'Thrissur', lat: 10.5276, lng: 76.2144, active: true },
  { id: 'ACG-PKD', name: 'Palakkad', district: 'Palakkad', lat: 10.7867, lng: 76.6548, active: true },
  { id: 'ACG-MLP', name: 'Malappuram', district: 'Malappuram', lat: 11.051, lng: 76.0711, active: true },
  { id: 'ACG-KKD', name: 'Kozhikode', district: 'Kozhikode', lat: 11.2588, lng: 75.7804, active: true },
  { id: 'ACG-WYD', name: 'Wayanad', district: 'Wayanad', lat: 11.6854, lng: 76.132, active: true },
  { id: 'ACG-KNR', name: 'Kannur', district: 'Kannur', lat: 11.8745, lng: 75.3704, active: true },
  { id: 'ACG-KSD', name: 'Kasaragod', district: 'Kasaragod', lat: 12.4996, lng: 74.9869, active: true },
];

export const SELECTED_DISTRICT_HUB_KEY = 'amal_selected_kerala_hub_id_v1';
export const DISTRICT_HUB_CHANGED_EVENT = 'amal_district_hub_changed';

export function getSelectedCustomerHubId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeHubId(localStorage.getItem(SELECTED_DISTRICT_HUB_KEY) || '');
  } catch {
    return '';
  }
}

export function setSelectedCustomerHubId(hubId: string): string {
  const clean = normalizeHubId(hubId);
  if (typeof window === 'undefined') return clean;
  try {
    if (clean) {
      localStorage.setItem(SELECTED_DISTRICT_HUB_KEY, clean);
    } else {
      localStorage.removeItem(SELECTED_DISTRICT_HUB_KEY);
    }
    window.dispatchEvent(new Event(DISTRICT_HUB_CHANGED_EVENT));
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

/**
 * Merges all 14 Kerala default districts with Manager overrides and any custom extra hubs.
 * Guarantees all 14 Kerala districts are always available across Admin, Storefront, Daily Mart, and /delivery KYC.
 */
export function getEffectiveDeliveryHubs(savedHubs?: DeliveryHub[] | null): DeliveryHub[] {
  const savedList = Array.isArray(savedHubs)
    ? savedHubs.filter(h => h && h.id && h.name)
    : [];

  const matchedSavedIds = new Set<string>();
  const mergedDefaults: DeliveryHub[] = KERALA_DISTRICTS.map(def => {
    const defDistrict = (def.district || def.name).toLowerCase();
    const override = savedList.find(s => {
      const sDist = String(s.district || '').trim().toLowerCase();
      const sName = String(s.name || '').trim().toLowerCase();
      return (
        normalizeHubId(s.id) === def.id ||
        (sDist && sDist === defDistrict) ||
        sName === defDistrict
      );
    });
    if (override) {
      const cleanOverrideId = normalizeHubId(override.id) || def.id;
      matchedSavedIds.add(cleanOverrideId);
      return {
        ...def,
        ...override,
        id: cleanOverrideId,
        district: override.district || def.district || def.name,
        active: override.active !== false,
      };
    }
    return { ...def };
  });

  const extraCustom = savedList
    .filter(s => !matchedSavedIds.has(normalizeHubId(s.id)))
    .map(s => ({
      ...s,
      id: normalizeHubId(s.id),
      active: s.active !== false,
    }))
    .filter(s => Boolean(s.id));

  return [...mergedDefaults, ...extraCustom];
}

export function normalizeGroceryHubIds(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return ['ALL'];
  const cleaned = Array.from(
    new Set(
      raw
        .map(v => normalizeHubId(String(v || '')))
        .filter(Boolean)
    )
  ).slice(0, 50);
  if (cleaned.length === 0 || cleaned.includes('ALL')) return ['ALL'];
  return cleaned;
}

export const DEFAULT_DISTRICT_NAMES_LOWER = new Set(
  KERALA_DISTRICTS.map(d => String(d.district || d.name).trim().toLowerCase())
);

export function isDistrictBaseHub(hub: DeliveryHub): boolean {
  if (!hub) return false;
  if (hub.parentHubId || hub.parentDistrict) return false;
  const distLower = String(hub.district || '').trim().toLowerCase();
  const nameLower = String(hub.name || '').trim().toLowerCase();
  return Boolean(
    (distLower && DEFAULT_DISTRICT_NAMES_LOWER.has(distLower)) ||
      DEFAULT_DISTRICT_NAMES_LOWER.has(nameLower)
  );
}

export function resolveParentDistrictHub(
  targetHubOrZone: DeliveryHub | string,
  allHubs: DeliveryHub[]
): DeliveryHub | null {
  const districtHubs = allHubs.filter(isDistrictBaseHub);
  if (typeof targetHubOrZone === 'string') {
    const cleanId = normalizeHubId(targetHubOrZone);
    if (!cleanId) return null;
    const matched = allHubs.find(h => h.id === cleanId);
    if (matched) return resolveParentDistrictHub(matched, allHubs);
    return (
      districtHubs.find(d => cleanId === d.id || cleanId.startsWith(`${d.id}-`)) || null
    );
  }
  if (isDistrictBaseHub(targetHubOrZone)) return targetHubOrZone;
  if (targetHubOrZone.parentHubId) {
    const byId = districtHubs.find(d => d.id === normalizeHubId(targetHubOrZone.parentHubId));
    if (byId) return byId;
  }
  if (targetHubOrZone.parentDistrict) {
    const pLower = targetHubOrZone.parentDistrict.trim().toLowerCase();
    const byName = districtHubs.find(
      d => (d.district || d.name).trim().toLowerCase() === pLower
    );
    if (byName) return byName;
  }
  return (
    districtHubs.find(d => targetHubOrZone.id.startsWith(`${d.id}-`)) || null
  );
}

export function getZonesForDistrict(
  districtHub: DeliveryHub,
  allHubs: DeliveryHub[]
): DeliveryHub[] {
  const distNameLower = String(districtHub.district || districtHub.name).trim().toLowerCase();
  const distId = normalizeHubId(districtHub.id);
  return allHubs.filter(h => {
    if (!h || h.id === distId || isDistrictBaseHub(h)) return false;
    const hParentId = normalizeHubId(h.parentHubId || '');
    const hParentDist = String(h.parentDistrict || '').trim().toLowerCase();
    return (
      (hParentId && hParentId === distId) ||
      (hParentDist && hParentDist === distNameLower) ||
      h.id.startsWith(`${distId}-`)
    );
  });
}

/**
 * Generates a unique Zone Code under a parent District Hub ID.
 * E.g. parent "ACG-WYD" + place "Meenangadi" -> "ACG-WYD-MNG" (falls back to ACG-WYD-Z01 on conflict).
 */
export function generateZoneCode(
  parentHubId: string,
  placeName: string,
  existingHubs: DeliveryHub[],
  excludeHubId?: string
): string {
  const parentClean = normalizeHubId(parentHubId) || 'ACG-ZONE';
  const takenIds = new Set(
    existingHubs
      .filter(h => !excludeHubId || h.id !== excludeHubId)
      .map(h => normalizeHubId(h.id))
  );

  const words = String(placeName || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let abbr = '';
  if (words.length >= 2) {
    const first = words[0].charAt(0);
    const second = words[1].charAt(0);
    const restConsonants = words[1].slice(1).replace(/[AEIOU]/g, '');
    const third = restConsonants.charAt(0) || words[1].charAt(1) || words[0].charAt(1) || '1';
    abbr = `${first}${second}${third}`.slice(0, 4);
  } else if (words.length === 1) {
    const w = words[0];
    const first = w.charAt(0);
    const consonants: string[] = [];
    let prevChar = first;
    for (let i = 1; i < w.length && consonants.length < 2; i++) {
      const ch = w.charAt(i);
      if (!'AEIOU'.includes(ch) && ch !== prevChar) {
        consonants.push(ch);
      }
      prevChar = ch;
    }
    abbr = (first + consonants.join('') + w.slice(1)).replace(/[^A-Z0-9]/g, '').slice(0, 3);
    if (abbr.length < 3) {
      abbr = (w.replace(/[^A-Z0-9]/g, '') + 'ZN').slice(0, 3);
    }
  } else {
    abbr = 'Z01';
  }

  const candidate = normalizeHubId(`${parentClean}-${abbr}`);
  if (candidate && !takenIds.has(candidate)) {
    return candidate;
  }

  for (let i = 1; i <= 99; i++) {
    const seq = normalizeHubId(`${parentClean}-Z${String(i).padStart(2, '0')}`);
    if (!takenIds.has(seq)) {
      return seq;
    }
  }
  return normalizeHubId(`${parentClean}-Z${Date.now().toString().slice(-3)}`);
}

export function isGroceryItemAvailableInHub(
  item: { hubIds?: string[] },
  hubId?: string | null,
  allHubs?: DeliveryHub[] | null
): boolean {
  const assigned = normalizeGroceryHubIds(item.hubIds);
  if (assigned.includes('ALL')) return true;
  const cleanTarget = normalizeHubId(hubId || '');
  if (!cleanTarget) return true;
  if (assigned.includes(cleanTarget)) return true;

  // Allow items mapped to parent district (e.g. ACG-WYD) to show in child towns (e.g. ACG-WYD-MNG)
  if (Array.isArray(allHubs) && allHubs.length > 0) {
    const parent = resolveParentDistrictHub(cleanTarget, allHubs);
    if (parent && assigned.includes(parent.id)) return true;
  } else {
    const parts = cleanTarget.split('-');
    if (parts.length >= 3) {
      const parentPrefix = `${parts[0]}-${parts[1]}`;
      if (assigned.includes(parentPrefix)) return true;
    }
  }
  return false;
}

export interface DeliveryPartnerKyc {
  uid: string;
  riderId?: string; // e.g. "A01L0001"
  preferredHubId?: string;
  preferredHubName?: string;
  hubId?: string; // Locked/assigned Brand/Hub ID upon approval
  hubName?: string;
  email: string;
  fullName: string;
  phone: string;
  vehicleType: string;
  profilePhotoUrl: string;
  dlNumber?: string;
  dlPhotoUrl: string; // Front side
  dlBackPhotoUrl?: string; // Back side
  aadhaarNumber?: string;
  aadhaarPhotoUrl: string; // Front side
  aadhaarBackPhotoUrl?: string; // Back side
  panNumber?: string;
  panPhotoUrl: string; // Front side only
  bankAccountHolder: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  status: DeliveryPartnerStatus;
  rejectionReason?: string;
  submittedAt: string;
  reviewedAt?: string;
  updatedAt: string;
}

/**
 * PII-free status & identity lookup record stored in /delivery_partner_refs/{refId}.
 * NEVER includes Aadhaar, PAN, Driving License, bank account numbers, or raw document photos.
 */
export interface DeliveryPartnerRef {
  partnerId: string;
  riderId?: string;
  preferredHubId?: string;
  preferredHubName?: string;
  hubId?: string;
  hubName?: string;
  fullName: string;
  phone: string;
  email: string;
  vehicleType: string;
  status: DeliveryPartnerStatus;
  rejectionReason?: string;
  avatarUrl?: string;
  updatedAt: string;
}

export const PARTNER_REF_SESSION_KEY = 'amal_delivery_partner_ref_key_v1';

export function normalizeHubId(raw?: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

/**
 * Computes the Rider ID prefix letters & Firestore counter key from a partner's name.
 * Exact format rule: [FirstLetterUppercase][Series2Digits][LastLetterUppercase][Counter4Digits]
 * Example: "Amal" -> { first: 'A', last: 'L', counterKey: 'A_L' }
 */
export function getRiderIdParts(fullName: string): {
  first: string;
  last: string;
  counterKey: string;
} {
  const letters = String(fullName || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  const first = letters.charAt(0) || 'P';
  const last = letters.length > 1 ? letters.charAt(letters.length - 1) : first;
  return {
    first,
    last,
    counterKey: `${first}_${last}`,
  };
}

export function formatRiderId(
  first: string,
  last: string,
  series: number,
  counter: number
): string {
  const safeSeries = String(Math.max(1, Math.min(99, Math.floor(series)))).padStart(2, '0');
  const safeCounter = String(Math.max(1, Math.min(999, Math.floor(counter)))).padStart(4, '0');
  return `${first}${safeSeries}${last}${safeCounter}`;
}

export function nextRiderSeriesAndCounter(prevSeries?: number, prevCounter?: number): {
  series: number;
  counter: number;
} {
  const s = Number.isFinite(Number(prevSeries)) && Number(prevSeries) >= 1 ? Math.floor(Number(prevSeries)) : 1;
  const c = Number.isFinite(Number(prevCounter)) && Number(prevCounter) >= 0 ? Math.floor(Number(prevCounter)) : 0;
  if (c >= 999) {
    return { series: s + 1, counter: 1 };
  }
  return { series: s, counter: c + 1 };
}

export function normalizePartnerPhone(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

export function normalizePartnerEmail(raw?: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function isValidPartnerEmail(raw?: string): boolean {
  const email = normalizePartnerEmail(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
}

export function makePartnerId(phone10: string): string {
  const digits = normalizePartnerPhone(phone10);
  return `p_${digits}`;
}

export function makePhoneRefId(phone10: string): string {
  const digits = normalizePartnerPhone(phone10);
  return `ph_${digits}`;
}

/**
 * Collision-free, fixed-length Firestore doc ID for email lookups (matches ^[a-zA-Z0-9_-]+$).
 * Uses SHA-256 hex prefix so raw email addresses are never placed in document paths.
 */
export async function makeEmailRefId(rawEmail: string): Promise<string> {
  const email = normalizePartnerEmail(rawEmail);
  const encoder = new TextEncoder();
  const data = encoder.encode(email);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `em_${hex.slice(0, 48)}`;
}

export async function resolvePartnerRefId(identifier: string): Promise<string | null> {
  const trimmed = String(identifier || '').trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) {
    if (!isValidPartnerEmail(trimmed)) return null;
    return makeEmailRefId(trimmed);
  }
  const phone10 = normalizePartnerPhone(trimmed);
  if (phone10.length !== 10) return null;
  return makePhoneRefId(phone10);
}

export function safeAvatarUrl(url?: string): string {
  const val = String(url || '').trim();
  if (val.startsWith('https://') && val.length <= 600) return val;
  return '';
}

export function maskAadhaar(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '•••• •••• ••••';
  return `XXXX XXXX ${digits.slice(-4)}`;
}

export function maskPan(raw?: string): string {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (cleaned.length < 4) return '••••••••••';
  return `XXXXX${cleaned.slice(-4)}`;
}

export function maskBankAccount(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••••••';
  return `XXXX${digits.slice(-4)}`;
}
