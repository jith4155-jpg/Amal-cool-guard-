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

export function normalizeUploaderId(raw?: string): string {
  return String(raw || '')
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

/**
 * Resolves a returning uploader's login input (10-digit mobile number OR generated ID Code like A01L0001)
 * to the exact Firestore lookup key in /dress_uploader_refs/{refId}.
 */
export function resolveUploaderRefId(input: string): string | null {
  const trimmed = String(input || '').trim();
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
