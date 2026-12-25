import {
  formatRiderId,
  getRiderIdParts,
  nextRiderSeriesAndCounter,
  normalizePartnerPhone,
} from './deliveryPartnerTypes';

export type DressUploaderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DressUploaderRecord {
  uploaderId: string; // e.g. "A01L0001"
  fullName: string;
  phone: string; // normalized 10-digit mobile number
  status: DressUploaderStatus;
  rejectionReason?: string;
  createdAt: string;
  reviewedAt?: string;
  updatedAt: string;
}

export interface DressUploaderRef {
  uploaderId: string;
  fullName: string;
  phone: string;
  status: DressUploaderStatus;
  rejectionReason?: string;
  updatedAt: string;
}

export const DRESS_UPLOADER_SESSION_KEY = 'amal_dress_uploader_ref_key_v1';

export const normalizeUploaderPhone = normalizePartnerPhone;

export function normalizeUploaderId(raw?: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 32);
}

export function makeUploaderPhoneRefId(phone10: string): string {
  const digits = normalizeUploaderPhone(phone10);
  return `ph_${digits}`;
}

export function makeUploaderCodeRefId(uploaderId: string): string {
  const clean = normalizeUploaderId(uploaderId);
  return `id_${clean}`;
}

export function isValidUploaderRefKey(raw?: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return /^(ph_[0-9]{10}|id_[A-Z0-9]{4,32})$/.test(trimmed);
}

export function sanitizeUploaderStatus(raw?: unknown): DressUploaderStatus {
  const norm = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (norm === 'APPROVED' || norm === 'REJECTED' || norm === 'PENDING') {
    return norm;
  }
  return 'PENDING';
}

export function sanitizeUploaderRef(
  raw: unknown,
  fallbackRefKey?: string
): DressUploaderRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;

  const fallbackCode =
    typeof fallbackRefKey === 'string' && fallbackRefKey.startsWith('id_')
      ? fallbackRefKey.slice(3)
      : '';
  const fallbackPhone =
    typeof fallbackRefKey === 'string' && fallbackRefKey.startsWith('ph_')
      ? fallbackRefKey.slice(3)
      : '';

  const uploaderId = normalizeUploaderId(rec.uploaderId || fallbackCode);
  if (!uploaderId) return null;

  const phone = normalizeUploaderPhone(
    typeof rec.phone === 'string' || typeof rec.phone === 'number'
      ? String(rec.phone)
      : fallbackPhone
  );
  const fullName =
    (typeof rec.fullName === 'string' ? rec.fullName.trim() : '') || 'Dress Uploader';

  return {
    uploaderId,
    fullName,
    phone,
    status: sanitizeUploaderStatus(rec.status),
    rejectionReason:
      typeof rec.rejectionReason === 'string' ? rec.rejectionReason.trim() : '',
    updatedAt:
      typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
  };
}

/**
 * Resolves a returning uploader's login input (10-digit mobile number OR generated ID Code like A01L0001)
 * to the exact Firestore lookup key in /dress_uploader_refs/{refId}.
 */
export function resolveUploaderRefId(input: unknown): string | null {
  const trimmed = typeof input === 'string' ? input.trim() : String(input || '').trim();
  if (!trimmed) return null;

  // Check if input looks like an Uploader ID Code (contains letters, e.g. A01L0001)
  if (/[a-zA-Z]/.test(trimmed)) {
    const cleanId = normalizeUploaderId(trimmed);
    if (cleanId.length < 4 || cleanId.length > 32) return null;
    return makeUploaderCodeRefId(cleanId);
  }

  // Otherwise treat as Mobile Number (10 digits)
  const phone10 = normalizeUploaderPhone(trimmed);
  if (phone10.length !== 10) return null;
  return makeUploaderPhoneRefId(phone10);
}

/**
 * Exact same format as Delivery Partners:
 * [FirstLetterUppercase][Series2Digits][LastLetterUppercase][Counter4Digits]
 * Example: "Amal" -> A01L0001 ... A01L0999 -> A02L0001
 */
export const getUploaderIdParts = getRiderIdParts;
export const formatUploaderId = formatRiderId;
export const nextUploaderSeriesAndCounter = nextRiderSeriesAndCounter;
