import { initializeApp } from 'firebase/app';
import { normalizeGroceryHubIds } from './utils/deliveryPartnerTypes';
import { getAuth, GoogleAuthProvider, type User as FirebaseAuthUser } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import {
  getStorage,
  ref as storageRef,
  uploadString,
  uploadBytes,
  getDownloadURL,
} from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';
import { Product, ProductColorVariant, ProductReview } from './data/mockProducts';
import { type CategoryItem, getCategoryAutoImage, slugifyCategoryId } from './utils/categoryArt';
import {
  DEFAULT_LIVE_CONFIG,
  type LiveBoxTheme,
  type LiveSaleBox,
  type LiveSaleConfig,
  type LiveSaleItem,
} from './utils/liveTypes';
import {
  getGroceryCategoryImage,
  formatPackItemsToList,
  parseItemsListToPackItems,
  type GroceryCategory,
  type GroceryItem,
  type GroceryPackItem,
  type GroceryPackage,
  type GroceryUnitOption,
} from './utils/groceryStore';
import type {
  PartnerTrackingStage,
  ServiceBooking,
  ServiceBookingLineItem,
  ServiceBookingStatus,
  ServiceCategory,
  ServiceItem,
  ServiceWorkItem,
} from './utils/serviceStore';

const app = initializeApp(firebaseConfig);
let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = dbInstance;
export const auth = getAuth(app);
export const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export function toAppUser(fbUser: FirebaseAuthUser | null | undefined): AppUser | null {
  if (!fbUser) return null;
  return {
    uid: fbUser.uid,
    email: fbUser.email || null,
    displayName: fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : null),
    photoURL: fbUser.photoURL || null,
    emailVerified: Boolean(fbUser.emailVerified),
  };
}

export async function uploadDataUrlToStorage(
  dataUrl: string,
  objectPath: string
): Promise<string | null> {
  try {
    if (!dataUrl.startsWith('data:')) {
      return dataUrl;
    }
    const cleanPath = objectPath.replace(/^\/+/, '');
    const fileRef = storageRef(storage, cleanPath);
    await uploadString(fileRef, dataUrl, 'data_url');
    return await getDownloadURL(fileRef);
  } catch (err) {
    console.warn('Firebase Storage upload skipped (using compressed fallback):', err);
    return null;
  }
}

export async function uploadMediaFileToStorage(
  file: File,
  objectPath: string
): Promise<string | null> {
  try {
    const cleanPath = objectPath.replace(/^\/+/, '');
    const fileRef = storageRef(storage, cleanPath);
    await uploadBytes(fileRef, file, {
      contentType: file.type || 'video/mp4',
    });
    return await getDownloadURL(fileRef);
  } catch (err) {
    console.warn('Firebase Storage media upload skipped:', err);
    return null;
  }
}

function normalizeTimestampValue(val: any): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'string') return val;
  if (typeof val?.toDate === 'function') return val.toDate().toISOString();
  if (typeof val?.seconds === 'number') return new Date(val.seconds * 1000).toISOString();
  return undefined;
}

export function mapProductFromDb(row: Record<string, any> | null | undefined, docId?: string): Product {
  const safeRow = row && typeof row === 'object' ? row : {};
  const validPlacement =
    safeRow.placement === 'banner' || safeRow.placement === 'deals' || safeRow.placement === 'spotlight'
      ? safeRow.placement
      : 'grid';
  const rawVariants = Array.isArray(safeRow.colorVariants) ? safeRow.colorVariants : [];
  const colorVariants: ProductColorVariant[] | undefined =
    rawVariants.length > 0
      ? rawVariants
          .filter((v: any) => v && typeof v === 'object' && (v.colorName || v.imageUrl))
          .slice(0, 15)
          .map((v: any, idx: number) => {
            const p = Math.max(0, Number(v.price ?? safeRow.price ?? 0) || 0);
            const dp = Math.max(0, Number(v.discountPrice ?? p) || 0);
            return {
              id: String(v.id || `var_${idx + 1}`).slice(0, 64),
              colorName: String(v.colorName || `Color ${idx + 1}`).trim().slice(0, 60),
              swatchHex: v.swatchHex ? String(v.swatchHex).trim().slice(0, 20) : '',
              imageUrl: String(v.imageUrl || safeRow.imageUrl || '').trim().slice(0, 950000),
              price: p,
              discountPrice: dp,
            };
          })
      : undefined;
  const availableSizes = Array.isArray(safeRow.availableSizes)
    ? safeRow.availableSizes
        .filter((s: any) => typeof s === 'string' || typeof s === 'number')
        .map((s: any) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 15)
    : undefined;
  const galleryImages = Array.isArray(safeRow.galleryImages)
    ? safeRow.galleryImages
        .filter((g: any) => typeof g === 'string' && g.trim().length > 0)
        .slice(0, 15)
    : undefined;
  const features = Array.isArray(safeRow.features)
    ? safeRow.features
        .filter((f: any) => typeof f === 'string' && f.trim().length > 0)
        .slice(0, 20)
    : undefined;

  return {
    id: String(docId || safeRow.id || ''),
    name: String(safeRow.name || 'Amal Coolguard Vest'),
    price: Number(safeRow.price) || 2499,
    discountPrice: Number(safeRow.discountPrice ?? safeRow.price) || 1999,
    description: String(safeRow.description || 'Cooling coat for heat protection.'),
    imageUrl: typeof safeRow.imageUrl === 'string' ? safeRow.imageUrl : String(safeRow.imageUrl || ''),
    galleryImages: galleryImages && galleryImages.length > 0 ? galleryImages : undefined,
    category: String(safeRow.category || 'Coats'),
    tag: safeRow.tag ? String(safeRow.tag) : undefined,
    placement: validPlacement,
    drop1: typeof safeRow.drop1 === 'boolean' ? safeRow.drop1 : undefined,
    drop2: typeof safeRow.drop2 === 'boolean' ? safeRow.drop2 : undefined,
    drop3: typeof safeRow.drop3 === 'boolean' ? safeRow.drop3 : undefined,
    enableCOD: safeRow.enableCOD !== false,
    enableUPI: safeRow.enableUPI !== false,
    enableCard: safeRow.enableCard !== false,
    sectionLabel: safeRow.sectionLabel ? String(safeRow.sectionLabel).trim() : '',
    visible: safeRow.visible !== false,
    isLive: Boolean(safeRow.isLive),
    isDemo: Boolean(safeRow.isDemo),
    rating: Number(safeRow.rating) || 4.8,
    reviewsCount: Number(safeRow.reviewsCount) || 1,
    features,
    stock: typeof safeRow.stock === 'number' && Number.isFinite(safeRow.stock) ? safeRow.stock : undefined,
    gstPercent: Number(safeRow.gstPercent ?? 0) || 0,
    deliveryCharge: Number(safeRow.deliveryCharge ?? 0) || 0,
    estimatedDeliveryDays: String(safeRow.estimatedDeliveryDays ?? ''),
    colorVariants,
    availableSizes: availableSizes && availableSizes.length > 0 ? availableSizes : undefined,
    fabricMaterial: safeRow.fabricMaterial ? String(safeRow.fabricMaterial).trim() : undefined,
    apparelBrand: safeRow.apparelBrand ? String(safeRow.apparelBrand).trim() : undefined,
    apparelFit: safeRow.apparelFit ? String(safeRow.apparelFit).trim() : undefined,
    uploaderId:
      typeof safeRow.uploaderId === 'string' && safeRow.uploaderId.trim()
        ? safeRow.uploaderId.trim().toUpperCase()
        : undefined,
    uploaderName:
      typeof safeRow.uploaderName === 'string' && safeRow.uploaderName.trim()
        ? safeRow.uploaderName.trim()
        : undefined,
  };
}

export function mapProductToDb(prod: Product) {
  const validPlacement =
    prod.placement === 'banner' || prod.placement === 'deals' || prod.placement === 'spotlight'
      ? prod.placement
      : 'grid';
  const cleanVariants = (prod.colorVariants || [])
    .filter(v => v && (v.colorName?.trim() || v.imageUrl?.trim()))
    .slice(0, 15)
    .map((v, idx) => {
      const baseP = Math.max(0, Number(v.price ?? prod.price ?? 0));
      const offerP = Math.max(0, Number(v.discountPrice ?? baseP));
      return {
        id: String(v.id || `var_${idx + 1}`).slice(0, 64),
        colorName: (String(v.colorName || `Color ${idx + 1}`).trim() || `Color ${idx + 1}`).slice(0, 60),
        swatchHex: String(v.swatchHex || '').trim().slice(0, 20),
        imageUrl: String(v.imageUrl || prod.imageUrl || '').trim().slice(0, 950000),
        price: baseP,
        discountPrice: offerP,
      };
    });
  const cleanSizes = (prod.availableSizes || [])
    .map(s => String(s || '').trim().slice(0, 30))
    .filter(Boolean)
    .slice(0, 15);

  return {
    name: String(prod.name || '').slice(0, 200),
    price: Math.max(0, Number(prod.price || 0)),
    discountPrice: Math.max(0, Number(prod.discountPrice || prod.price || 0)),
    description: String(prod.description || '').slice(0, 2000),
    imageUrl: String(prod.imageUrl || '').slice(0, 950000),
    galleryImages: (prod.galleryImages || (prod.imageUrl ? [prod.imageUrl] : []))
      .map(s => String(s || '').slice(0, 950000))
      .filter(Boolean)
      .slice(0, 15),
    category: String(prod.category || 'Coats').slice(0, 100),
    tag: String(prod.tag || '').trim().slice(0, 60),
    placement: validPlacement,
    drop1: typeof prod.drop1 === 'boolean' ? prod.drop1 : validPlacement === 'banner',
    drop2: typeof prod.drop2 === 'boolean' ? prod.drop2 : validPlacement === 'deals',
    drop3: typeof prod.drop3 === 'boolean' ? prod.drop3 : validPlacement === 'spotlight',
    enableCOD: prod.enableCOD !== false,
    enableUPI: prod.enableUPI !== false,
    enableCard: prod.enableCard !== false,
    sectionLabel: String(prod.sectionLabel || '').trim().slice(0, 80),
    visible: prod.visible !== false,
    isLive: Boolean(prod.isLive),
    isDemo: Boolean(prod.isDemo),
    rating: Number(prod.rating || 4.8),
    reviewsCount: Number(prod.reviewsCount || 1),
    features: (prod.features || []).map(f => String(f || '').slice(0, 200)).slice(0, 20),
    stock: Number(prod.stock ?? 25),
    gstPercent: Math.max(0, Number(prod.gstPercent || 0)),
    deliveryCharge: Math.max(0, Number(prod.deliveryCharge || 0)),
    estimatedDeliveryDays: String(prod.estimatedDeliveryDays || '').trim().slice(0, 100),
    colorVariants: cleanVariants,
    availableSizes: cleanSizes,
    fabricMaterial: String(prod.fabricMaterial || '').trim().slice(0, 120),
    apparelBrand: String(prod.apparelBrand || '').trim().slice(0, 120),
    apparelFit: String(prod.apparelFit || '').trim().slice(0, 80),
    uploaderId: String(prod.uploaderId || '').trim().toUpperCase().slice(0, 32),
    uploaderName: String(prod.uploaderName || '').trim().slice(0, 120),
    updatedAt: new Date().toISOString(),
  };
}

export function isValidFirestoreDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function mapCategoryFromDb(row: Record<string, any>, docId?: string): CategoryItem {
  const name = String(row.name || 'Category').trim();
  const rawId = String(docId || row.id || '').trim();
  const id = isValidFirestoreDocId(rawId) ? rawId : slugifyCategoryId(name);
  const parsedSort = Number(row.sortOrder);
  return {
    id,
    name,
    imageUrl: String(row.imageUrl || '').trim() || getCategoryAutoImage(name),
    visible: row.visible !== false,
    sortOrder: Number.isFinite(parsedSort) ? parsedSort : 99,
    isDemo: Boolean(row.isDemo),
    subTags: Array.isArray(row.subTags)
      ? row.subTags.map((s: any) => String(s).trim()).filter(Boolean).slice(0, 15)
      : undefined,
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapCategoryToDb(cat: CategoryItem) {
  const cleanName = String(cat.name || 'Category').trim().slice(0, 100) || 'Category';
  const rawId = String(cat.id || '').trim();
  const cleanId = isValidFirestoreDocId(rawId) ? rawId : slugifyCategoryId(cleanName).slice(0, 128);
  const parsedSort = Number(cat.sortOrder);
  const rawImg = String(cat.imageUrl || '').trim() || getCategoryAutoImage(cleanName);
  const cleanSubTags = Array.isArray(cat.subTags)
    ? cat.subTags.map(s => String(s || '').trim().slice(0, 60)).filter(Boolean).slice(0, 15)
    : [];
  const rawUpdatedAt = typeof cat.updatedAt === 'string' && cat.updatedAt.trim()
    ? cat.updatedAt.trim().slice(0, 100)
    : new Date().toISOString();
  return {
    id: cleanId,
    name: cleanName,
    imageUrl: rawImg.slice(0, 950000),
    visible: cat.visible !== false,
    sortOrder: Number.isFinite(parsedSort) ? parsedSort : 99,
    isDemo: Boolean(cat.isDemo),
    subTags: cleanSubTags,
    updatedAt: rawUpdatedAt,
  };
}

export function mapUserProfileFromDb(row: Record<string, any>, docId?: string) {
  return {
    uid: String(row.uid || docId || ''),
    email: String(row.email || ''),
    name: String(row.name || 'Customer'),
    photoURL: String(row.photoURL || ''),
    mobile: String(row.mobile || ''),
    address: String(row.address || ''),
    pincode: String(row.pincode || ''),
    createdAt: normalizeTimestampValue(row.createdAt),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapUserProfileToDb(profile: {
  uid: string;
  email: string;
  name: string;
  photoURL?: string;
  mobile?: string;
  address?: string;
  pincode?: string;
  createdAt?: string;
  updatedAt?: string;
}) {
  return {
    uid: String(profile.uid).slice(0, 128),
    email: String(profile.email || '').slice(0, 200),
    name: (String(profile.name || 'Customer').trim() || 'Customer').slice(0, 120),
    photoURL: String(profile.photoURL || '').slice(0, 1000),
    mobile: String(profile.mobile || '').slice(0, 30),
    address: String(profile.address || '').slice(0, 500),
    pincode: String(profile.pincode || '').slice(0, 20),
    createdAt: profile.createdAt || new Date().toISOString(),
    updatedAt: profile.updatedAt || new Date().toISOString(),
  };
}

export function mapBookingFromDb(row: Record<string, any>, docId?: string) {
  const resolvedDocId = String(docId || row.docId || row.id || row.orderId || '');
  return {
    id: resolvedDocId,
    docId: resolvedDocId,
    orderId: String(row.orderId ?? resolvedDocId),
    userId: String(row.userId ?? ''),
    userEmail: String(row.userEmail ?? ''),
    userName: String(row.userName ?? ''),
    userPhoto: String(row.userPhoto ?? ''),
    customerName: String(row.customerName ?? 'Customer'),
    phoneNumber: String(row.phoneNumber ?? ''),
    address: String(row.address ?? ''),
    pincode: String(row.pincode ?? ''),
    productId: String(row.productId ?? ''),
    productName: String(row.productName ?? 'Amal Coolguard Vest'),
    productCategory: String(row.productCategory ?? ''),
    productImage: String(row.productImage ?? ''),
    productPrice: Number(row.productPrice ?? 0),
    quantity: Math.max(1, Math.floor(Number(row.quantity ?? 1))),
    selectedColor: String(row.selectedColor ?? ''),
    selectedSize: String(row.selectedSize ?? ''),
    gstPercent: Number(row.gstPercent ?? 0),
    gstAmount: Number(row.gstAmount ?? 0),
    gstNumber: String(row.gstNumber ?? ''),
    deliveryCharge: Number(row.deliveryCharge ?? 0),
    estimatedDeliveryDays: String(row.estimatedDeliveryDays ?? ''),
    price: Number(row.price ?? 0),
    paymentMethod: String(row.paymentMethod ?? 'UPI'),
    paymentStatus: String(row.paymentStatus ?? ''),
    payment_id: String(row.payment_id ?? ''),
    paymentScreenshot: row.paymentScreenshot ?? null,
    screenshot: row.paymentScreenshot ?? row.screenshot ?? null,
    referralCode: row.referralCode ?? null,
    promoterId: row.promoterId ?? null,
    promoterUserId: String(row.promoterUserId ?? ''),
    promoterEmail: String(row.promoterEmail ?? ''),
    promoterCommission: Number(row.promoterCommission ?? 0),
    trackingId: String(row.trackingId ?? ''),
    trackingUrl: String(row.trackingUrl ?? ''),
    courierName: String(row.courierName ?? ''),
    deliveryStatus: (row.deliveryStatus ?? 'pending') as 'pending' | 'shipped' | 'delivered',
    dispatchedAt: String(row.dispatchedAt ?? ''),
    deliveredAt: String(row.deliveredAt ?? ''),
    shipmentStatus: String(row.shipmentStatus ?? ''),
    currentLocation: String(row.currentLocation ?? ''),
    lastTrackedAt: normalizeTimestampValue(row.lastTrackedAt),
    isLocalGroceryOrder: Boolean(row.isLocalGroceryOrder) || row.orderType === 'grocery',
    orderType: String(row.orderType ?? 'standard'),
    groceryItemsSummary: String(row.groceryItemsSummary ?? ''),
    unitLabel: String(row.unitLabel ?? ''),
    deliveryPartnerName: String(row.deliveryPartnerName ?? ''),
    deliveryPartnerPhone: String(row.deliveryPartnerPhone ?? ''),
    deliveryPartnerRiderId: String(row.deliveryPartnerRiderId ?? ''),
    hubId: String(row.hubId ?? ''),
    hubName: String(row.hubName ?? ''),
    deliveryBoyStatus: (row.deliveryBoyStatus ?? 'unassigned') as
      | 'unassigned'
      | 'assigned'
      | 'picked_up'
      | 'out_for_delivery'
      | 'delivered',
    pickupAddress: String(row.pickupAddress ?? ''),
    pickupLat: row.pickupLat != null ? Number(row.pickupLat) : undefined,
    pickupLng: row.pickupLng != null ? Number(row.pickupLng) : undefined,
    dropLat: row.dropLat != null ? Number(row.dropLat) : undefined,
    dropLng: row.dropLng != null ? Number(row.dropLng) : undefined,
    partnerLat: row.partnerLat != null ? Number(row.partnerLat) : undefined,
    partnerLng: row.partnerLng != null ? Number(row.partnerLng) : undefined,
    deliveryDistanceKm:
      row.deliveryDistanceKm != null && Number.isFinite(Number(row.deliveryDistanceKm))
        ? Number(row.deliveryDistanceKm)
        : undefined,
    pickedUpAt: normalizeTimestampValue(row.pickedUpAt),
    status: String(row.status ?? 'pending_verification'),
    createdAt: normalizeTimestampValue(row.createdAt) || new Date().toISOString(),
  };
}

export function mapPromoterFromDb(row: Record<string, any>, docId?: string) {
  return {
    id: String(row.id || docId || ''),
    userId: String(row.userId ?? ''),
    email: String(row.email || ''),
    name: String(row.name || ''),
    phone: String(row.phone || ''),
    channelName: String(row.channelName ?? 'YouTuber / Influencer'),
    paymentType: (row.paymentType === 'bank' ? 'bank' : 'upi') as 'upi' | 'bank',
    upiId: String(row.upiId ?? ''),
    bankName: String(row.bankName ?? ''),
    accountNumber: String(row.accountNumber ?? ''),
    ifscCode: String(row.ifscCode ?? ''),
    accountHolderName: String(row.accountHolderName ?? ''),
    commissionPerSale: Number(row.commissionPerSale ?? 100),
    paidAmount: Number(row.paidAmount ?? 0),
    createdAt: normalizeTimestampValue(row.createdAt) || new Date().toISOString(),
  };
}

export function mapPromoterToDb(p: Record<string, any>) {
  return {
    id: String(p.id).slice(0, 64),
    userId: String(p.userId || '').slice(0, 128),
    email: String(p.email || '').slice(0, 200),
    name: String(p.name || '').slice(0, 120),
    phone: String(p.phone || '').slice(0, 30),
    channelName: String(p.channelName || 'YouTuber / Influencer').slice(0, 120),
    paymentType: p.paymentType === 'bank' ? 'bank' : 'upi',
    upiId: String(p.upiId || '').slice(0, 120),
    bankName: String(p.bankName || '').slice(0, 120),
    accountNumber: String(p.accountNumber || '').slice(0, 64),
    ifscCode: String(p.ifscCode || '').slice(0, 32),
    accountHolderName: String(p.accountHolderName || '').slice(0, 120),
    commissionPerSale: Number(p.commissionPerSale ?? 100),
    paidAmount: Number(p.paidAmount ?? 0),
    createdAt: String(p.createdAt || new Date().toISOString()).slice(0, 100),
  };
}

export function mapPromoterSaleFromDb(row: Record<string, any>, docId?: string) {
  const orderId = String(row.orderId ?? docId ?? row.id ?? '');
  return {
    id: orderId,
    orderId,
    bookingDocId: String(row.bookingDocId ?? ''),
    buyerUserId: String(row.buyerUserId ?? ''),
    promoterId: String(row.promoterId ?? ''),
    promoterUserId: String(row.promoterUserId ?? ''),
    promoterEmail: String(row.promoterEmail ?? ''),
    productId: String(row.productId ?? ''),
    productName: String(row.productName ?? 'Amal Coolguard Vest'),
    productCategory: String(row.productCategory ?? ''),
    price: Number(row.price ?? 0),
    quantity: Math.max(1, Math.floor(Number(row.quantity ?? 1))),
    selectedColor: String(row.selectedColor ?? ''),
    selectedSize: String(row.selectedSize ?? ''),
    commission: Number(row.commission ?? 100),
    deliveryStatus: (row.deliveryStatus ?? 'pending') as 'pending' | 'shipped' | 'delivered',
    courierName: String(row.courierName ?? ''),
    trackingId: String(row.trackingId ?? ''),
    dispatchedAt: String(row.dispatchedAt ?? ''),
    deliveredAt: String(row.deliveredAt ?? ''),
    status: String(row.status ?? 'pending_verification'),
    createdAt: normalizeTimestampValue(row.createdAt) || new Date().toISOString(),
  };
}

export function mapLiveConfigFromDb(row: Record<string, any>): LiveSaleConfig {
  const validTheme = (t: any): LiveBoxTheme =>
    t === 'amber' || t === 'blue' || t === 'emerald' ? t : 'crimson';
  const rawBoxes = Array.isArray(row.liveBoxes) ? row.liveBoxes : DEFAULT_LIVE_CONFIG.liveBoxes;
  const boxes: LiveSaleBox[] = rawBoxes
    .filter((b: any) => b && (b.title || b.offerBadge))
    .slice(0, 20)
    .map((b: any, i: number) => ({
      id: String(b.id || `box_${i + 1}`).slice(0, 64),
      sectionName: String(b.sectionName || '').trim().slice(0, 80),
      title: String(b.title || 'Live Deal').slice(0, 100),
      subtitle: String(b.subtitle || '').slice(0, 140),
      offerBadge: String(b.offerBadge || 'LIVE OFFER').slice(0, 40),
      offerPercent: Number(b.offerPercent || 0),
      offerAmount: Number(b.offerAmount || 0),
      ctaText: String(b.ctaText || 'Shop Live').slice(0, 40),
      theme: validTheme(b.theme),
    }));

  return {
    active: Boolean(row.active),
    headerLabel: String(row.headerLabel || 'LIVE').trim() || 'LIVE',
    subtitle: String(row.subtitle ?? DEFAULT_LIVE_CONFIG.subtitle),
    durationHours: Math.max(0, Number(row.durationHours ?? 2)),
    durationMinutes: Math.max(0, Number(row.durationMinutes ?? 0)),
    durationText: String(row.durationText ?? ''),
    startedAt: normalizeTimestampValue(row.startedAt) || '',
    endsAt: normalizeTimestampValue(row.endsAt) || '',
    defaultDiscountPercent: Math.max(0, Number(row.defaultDiscountPercent ?? 20)),
    defaultOfferAmount: Math.max(0, Number(row.defaultOfferAmount ?? 0)),
    liveBoxes: boxes,
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapLiveConfigToDb(cfg: LiveSaleConfig, deletedLiveIds: string[] = []) {
  return {
    active: Boolean(cfg.active),
    headerLabel: (String(cfg.headerLabel || 'LIVE').trim() || 'LIVE').slice(0, 80),
    subtitle: String(cfg.subtitle || '').slice(0, 200),
    durationHours: Math.max(0, Number(cfg.durationHours || 0)),
    durationMinutes: Math.max(0, Number(cfg.durationMinutes || 0)),
    durationText: String(cfg.durationText || '').slice(0, 100),
    startedAt: String(cfg.startedAt || '').slice(0, 100),
    endsAt: String(cfg.endsAt || '').slice(0, 100),
    defaultDiscountPercent: Math.max(0, Number(cfg.defaultDiscountPercent || 0)),
    defaultOfferAmount: Math.max(0, Number(cfg.defaultOfferAmount || 0)),
    liveBoxes: (cfg.liveBoxes || []).slice(0, 20).map((b, i) => ({
      id: String(b.id || `box_${i + 1}`).slice(0, 64),
      sectionName: String(b.sectionName || '').trim().slice(0, 80),
      title: String(b.title || 'Live Deal').slice(0, 100),
      subtitle: String(b.subtitle || '').slice(0, 140),
      offerBadge: String(b.offerBadge || 'LIVE OFFER').slice(0, 40),
      offerPercent: Math.max(0, Number(b.offerPercent || 0)),
      offerAmount: Math.max(0, Number(b.offerAmount || 0)),
      ctaText: String(b.ctaText || 'Shop Live').slice(0, 40),
      theme: b.theme || 'crimson',
    })),
    deletedLiveIds: deletedLiveIds.map(String).filter(Boolean).slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
}

export function mapLiveItemFromDb(row: Record<string, any>, docId?: string): LiveSaleItem {
  const category = String(row.category || 'Coats').trim();
  const images = Array.isArray(row.images)
    ? row.images.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const videos = Array.isArray(row.videos)
    ? row.videos.map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  return {
    id: String(docId || row.id || ''),
    boxId: row.boxId ? String(row.boxId).trim() : '',
    sectionName: row.sectionName ? String(row.sectionName).trim() : '',
    title: String(row.title || 'Live Deal Item'),
    modelName: String(row.modelName || ''),
    category,
    originalPrice: Math.max(0, Number(row.originalPrice || 0)),
    offerPrice: Math.max(0, Number(row.offerPrice ?? row.originalPrice ?? 0)),
    discountPercent: Math.max(0, Number(row.discountPercent || 0)),
    offerAmount: Math.max(0, Number(row.offerAmount || 0)),
    tag: String(row.tag || ''),
    description: String(row.description || ''),
    images: images.length > 0 ? images : [getCategoryAutoImage(category)],
    videos,
    linkedProductId: row.linkedProductId ? String(row.linkedProductId) : '',
    visible: row.visible !== false,
    sortOrder: Number(row.sortOrder ?? 99),
    createdAt: normalizeTimestampValue(row.createdAt),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapLiveItemToDb(item: LiveSaleItem) {
  const cleanId = String(item.id || `live_${Date.now()}`).slice(0, 128);
  const category = String(item.category || 'Coats').trim().slice(0, 100);
  const cleanImages = (item.images || [])
    .map(s => String(s || '').trim().slice(0, 950000))
    .filter(Boolean)
    .slice(0, 15);
  const cleanVideos = (item.videos || [])
    .map(s => String(s || '').trim().slice(0, 950000))
    .filter(Boolean)
    .slice(0, 10);

  return {
    id: cleanId,
    boxId: String(item.boxId || '').trim().slice(0, 64),
    sectionName: String(item.sectionName || '').trim().slice(0, 80),
    title: (String(item.title || 'Live Deal').trim() || 'Live Deal').slice(0, 200),
    modelName: String(item.modelName || '').trim().slice(0, 120),
    category,
    originalPrice: Math.max(0, Number(item.originalPrice || 0)),
    offerPrice: Math.max(0, Number(item.offerPrice || 0)),
    discountPercent: Math.max(0, Number(item.discountPercent || 0)),
    offerAmount: Math.max(0, Number(item.offerAmount || 0)),
    tag: String(item.tag || '').trim().slice(0, 80),
    description: String(item.description || '').trim().slice(0, 2000),
    images: cleanImages,
    videos: cleanVideos,
    linkedProductId: String(item.linkedProductId || '').trim().slice(0, 128),
    visible: item.visible !== false,
    sortOrder: Number(item.sortOrder ?? 99),
    createdAt: String(item.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };
}

export function mapReviewFromDb(row: Record<string, any>, docId?: string): ProductReview {
  return {
    id: String(docId || row.id || ''),
    productId: String(row.productId || ''),
    productName: row.productName ? String(row.productName) : undefined,
    userId: row.userId ? String(row.userId) : undefined,
    userEmail: row.userEmail ? String(row.userEmail) : undefined,
    userName: String(row.userName || 'Verified Customer'),
    location: String(row.location || 'Customer'),
    rating: Math.max(1, Math.min(5, Number(row.rating || 5))),
    comment: String(row.comment || ''),
    status: String(row.status || 'approved'),
    createdAt: normalizeTimestampValue(row.createdAt) || new Date().toISOString(),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapReviewToDb(rev: ProductReview) {
  const cleanId = String(rev.id || `rev_${Date.now()}`).slice(0, 128);
  return {
    id: cleanId,
    productId: String(rev.productId || '').slice(0, 128),
    productName: String(rev.productName || '').trim().slice(0, 200),
    userId: String(rev.userId || '').trim().slice(0, 128),
    userEmail: String(rev.userEmail || '').trim().slice(0, 200),
    userName: (String(rev.userName || 'Verified Customer').trim() || 'Verified Customer').slice(0, 120),
    location: (String(rev.location || 'Customer').trim() || 'Customer').slice(0, 120),
    rating: Math.max(1, Math.min(5, Math.round(Number(rev.rating || 5)))),
    comment: (String(rev.comment || '').trim() || 'Great product').slice(0, 2000),
    status: String(rev.status || 'approved').slice(0, 50),
    createdAt: String(rev.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };
}

const VALID_GROCERY_CATEGORIES: GroceryCategory[] = [
  'Vegetables & Fruits',
  'Fresh Fish & Meat',
  'Rice, Grains & Staples',
  'Oil & Masala',
  'Household & Daily Essentials',
];

function normalizeGroceryCategory(raw: unknown): GroceryCategory {
  const s = String(raw || '').trim().toLowerCase();
  const matched = VALID_GROCERY_CATEGORIES.find(c => c.toLowerCase() === s);
  if (matched) return matched;
  if (s.includes('rice') || s.includes('grain')) return 'Rice, Grains & Staples';
  if (s.includes('oil') || s.includes('masala')) return 'Oil & Masala';
  if (s.includes('fish') || s.includes('meat')) return 'Fresh Fish & Meat';
  if (s.includes('essential') || s.includes('household')) return 'Household & Daily Essentials';
  return 'Vegetables & Fruits';
}

export function mapGroceryItemFromDb(row: Record<string, any>, docId?: string): GroceryItem {
  const category = normalizeGroceryCategory(row.category);
  const price = Math.max(0, Number(row.price ?? 0));
  const discountPrice = Math.max(0, Number(row.discountPrice ?? price));
  const rawUnits = Array.isArray(row.unitOptions) ? row.unitOptions : [];
  const unitOptions: GroceryUnitOption[] =
    rawUnits.length > 0
      ? rawUnits
          .filter((u: any) => u && u.label)
          .slice(0, 25)
          .map((u: any) => {
            const p = Math.max(0, Number(u.price ?? price));
            const dp = Math.max(0, Number(u.discountPrice ?? p));
            return {
              label: String(u.label).trim().slice(0, 40),
              price: p,
              discountPrice: dp,
            };
          })
      : [{ label: String(row.unit || '1kg').trim() || '1kg', price, discountPrice }];

  return {
    id: String(docId || row.id || ''),
    name: String(row.name || 'Fresh Grocery Item'),
    malayalamName: row.malayalamName ? String(row.malayalamName) : '',
    category,
    description: String(row.description || ''),
    unit: String(row.unit || unitOptions[0]?.label || '1kg'),
    unitOptions,
    baseRateUnit: row.baseRateUnit ? String(row.baseRateUnit).trim().slice(0, 40) : undefined,
    baseRatePrice: row.baseRatePrice != null ? Math.max(0, Number(row.baseRatePrice)) : undefined,
    baseRateMrp: row.baseRateMrp != null ? Math.max(0, Number(row.baseRateMrp)) : undefined,
    price,
    discountPrice,
    stock: Math.max(0, Number(row.stock ?? 25)),
    imageUrl: String(row.imageUrl || '').trim() || getGroceryCategoryImage(category),
    deliveryEta: String(row.deliveryEta || '30–45 Mins Local Delivery'),
    visible: row.visible !== false,
    hubIds: normalizeGroceryHubIds(row.hubIds),
    sortOrder: Number(row.sortOrder ?? 99),
    createdAt: normalizeTimestampValue(row.createdAt),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapGroceryItemToDb(item: GroceryItem) {
  const cleanId = String(item.id || `groc_${Date.now()}`).slice(0, 128);
  const category = normalizeGroceryCategory(item.category);
  const basePrice = Math.max(0, Number(item.price || 0));
  const baseDiscount = Math.max(0, Number(item.discountPrice ?? basePrice));
  const unitLabel = (String(item.unit || '1kg').trim() || '1kg').slice(0, 40);
  const rawOpts = Array.isArray(item.unitOptions) && item.unitOptions.length > 0
    ? item.unitOptions
    : [{ label: unitLabel, price: basePrice, discountPrice: baseDiscount }];
  const baseRateUnit = String(item.baseRateUnit || unitLabel).trim().slice(0, 40);
  const baseRatePrice = Math.max(0, Number(item.baseRatePrice ?? baseDiscount));
  const baseRateMrp = Math.max(baseRatePrice, Number(item.baseRateMrp ?? basePrice));

  return {
    id: cleanId,
    name: (String(item.name || 'Grocery Item').trim() || 'Grocery Item').slice(0, 200),
    malayalamName: String(item.malayalamName || '').trim().slice(0, 200),
    category,
    description: String(item.description || '').trim().slice(0, 1000),
    unit: unitLabel,
    unitOptions: rawOpts.slice(0, 25).map(u => ({
      label: (String(u.label || '1kg').trim() || '1kg').slice(0, 40),
      price: Math.max(0, Number(u.price || 0)),
      discountPrice: Math.max(0, Number(u.discountPrice ?? u.price ?? 0)),
    })),
    baseRateUnit,
    baseRatePrice,
    baseRateMrp,
    price: basePrice,
    discountPrice: baseDiscount,
    stock: Math.max(0, Number(item.stock ?? 25)),
    imageUrl: String(item.imageUrl || getGroceryCategoryImage(category)).slice(0, 950000),
    deliveryEta: (String(item.deliveryEta || '30–45 Mins Local Delivery').trim() || '30–45 Mins Local Delivery').slice(0, 80),
    visible: item.visible !== false,
    hubIds: normalizeGroceryHubIds(item.hubIds),
    sortOrder: Number(item.sortOrder ?? 99),
    createdAt: String(item.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };
}

export function mapGroceryPackageFromDb(
  row: Record<string, any>,
  docId?: string
): GroceryPackage {
  const price = Math.max(0, Number(row.price ?? 0));
  const originalPrice = Math.max(price, Number(row.originalPrice ?? price));
  const autoDiscount =
    originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;
  const discountPercent = Math.max(0, Number(row.discountPercent ?? autoDiscount));
  const rawPackItems = Array.isArray(row.packItems) ? row.packItems : [];
  const packItems: GroceryPackItem[] =
    rawPackItems.length > 0
      ? rawPackItems
          .filter((it: any) => it && String(it.name || '').trim())
          .slice(0, 50)
          .map((it: any) => ({
            name: String(it.name || '').trim().slice(0, 160),
            weight: String(it.weight || '').trim().slice(0, 60),
          }))
      : parseItemsListToPackItems(String(row.itemsList || ''));
  const itemsList = String(row.itemsList || '').trim() || formatPackItemsToList(packItems);

  return {
    id: String(docId || row.id || ''),
    title: String(row.title || 'Grocery Combo Pack'),
    malayalamTitle: row.malayalamTitle ? String(row.malayalamTitle) : '',
    itemsList,
    packItems,
    originalPrice,
    price,
    packagePrice: price,
    discountPercent,
    imageUrl: String(row.imageUrl || '').trim(),
    badge: String(row.badge || 'COMBO SAVER'),
    stock: Math.max(0, Number(row.stock ?? 30)),
    visible: row.visible !== false,
    sortOrder: Number(row.sortOrder ?? 99),
    createdAt: normalizeTimestampValue(row.createdAt),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapGroceryPackageToDb(pkg: GroceryPackage) {
  const cleanId = String(pkg.id || `groc_pkg_${Date.now()}`).slice(0, 128);
  const price = Math.max(0, Number(pkg.price || 0));
  const originalPrice = Math.max(price, Number(pkg.originalPrice ?? price));
  const autoDiscount =
    originalPrice > price
      ? Math.round(((originalPrice - price) / originalPrice) * 100)
      : 0;
  const discountPercent = Math.max(0, Number(pkg.discountPercent ?? autoDiscount));
  const cleanPackItems: GroceryPackItem[] = (
    Array.isArray(pkg.packItems) && pkg.packItems.length > 0
      ? pkg.packItems
      : parseItemsListToPackItems(pkg.itemsList || '')
  )
    .filter(it => it && String(it.name || '').trim())
    .slice(0, 50)
    .map(it => ({
      name: String(it.name || '').trim().slice(0, 160),
      weight: String(it.weight || '').trim().slice(0, 60),
    }));
  const cleanItemsList = (
    cleanPackItems.length > 0 ? formatPackItemsToList(cleanPackItems) : String(pkg.itemsList || '').trim()
  ).slice(0, 4000);

  return {
    id: cleanId,
    title: (String(pkg.title || 'Grocery Combo Pack').trim() || 'Grocery Combo Pack').slice(0, 200),
    malayalamTitle: String(pkg.malayalamTitle || '').trim().slice(0, 200),
    itemsList: cleanItemsList,
    packItems: cleanPackItems,
    originalPrice,
    price,
    discountPercent,
    imageUrl: String(pkg.imageUrl || '').trim().slice(0, 950000),
    badge: String(pkg.badge || 'COMBO SAVER').trim().slice(0, 60),
    stock: Math.max(0, Number(pkg.stock ?? 30)),
    visible: pkg.visible !== false,
    sortOrder: Number(pkg.sortOrder ?? 99),
    createdAt: String(pkg.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };
}

const VALID_SERVICE_CATEGORIES: ServiceCategory[] = [
  'Electrical & Fans',
  'Appliance Repair',
  'Plumbing',
  'Pickup & Local Help',
  'Home Maintenance',
];

function normalizeServiceCategory(raw: unknown): ServiceCategory {
  const s = String(raw || '').trim().toLowerCase();
  const matched = VALID_SERVICE_CATEGORIES.find(c => c.toLowerCase() === s);
  if (matched) return matched;
  if (s.includes('elec') || s.includes('fan')) return 'Electrical & Fans';
  if (s.includes('plumb') || s.includes('tap')) return 'Plumbing';
  if (s.includes('pick') || s.includes('errand')) return 'Pickup & Local Help';
  if (s.includes('home') || s.includes('maint')) return 'Home Maintenance';
  return 'Appliance Repair';
}

export function mapServiceItemFromDb(row: Record<string, any>, docId?: string): ServiceItem {
  return {
    id: String(docId || row.id || ''),
    name: String(row.name || 'Local Service'),
    malayalamName: row.malayalamName ? String(row.malayalamName) : '',
    category: normalizeServiceCategory(row.category),
    description: row.description ? String(row.description) : '',
    malayalamDescription: row.malayalamDescription ? String(row.malayalamDescription) : '',
    basePrice: Math.max(0, Number(row.basePrice ?? 0)),
    estimatedDuration: row.estimatedDuration ? String(row.estimatedDuration) : '30–45 mins',
    visitingNote: row.visitingNote ? String(row.visitingNote) : '',
    available: row.available !== false,
    visible: row.visible !== false,
    sortOrder: Number(row.sortOrder ?? 99),
    createdAt: normalizeTimestampValue(row.createdAt),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapServiceItemToDb(item: ServiceItem) {
  const cleanId = String(item.id || `srv_${Date.now()}`).slice(0, 128);
  return {
    id: cleanId,
    name: (String(item.name || 'Local Service').trim() || 'Local Service').slice(0, 200),
    malayalamName: String(item.malayalamName || '').trim().slice(0, 200),
    category: normalizeServiceCategory(item.category),
    description: String(item.description || '').trim().slice(0, 1000),
    malayalamDescription: String(item.malayalamDescription || '').trim().slice(0, 1000),
    basePrice: Math.max(0, Number(item.basePrice ?? 0)),
    estimatedDuration: String(item.estimatedDuration || '30–45 mins').trim().slice(0, 80),
    visitingNote: String(item.visitingNote || '').trim().slice(0, 240),
    available: item.available !== false,
    visible: item.visible !== false,
    sortOrder: Number(item.sortOrder ?? 99),
    createdAt: String(item.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeServiceBookingStatus(raw: unknown): ServiceBookingStatus {
  if (
    raw === 'assigned' ||
    raw === 'picked_up' ||
    raw === 'on_the_way' ||
    raw === 'completed' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'pending';
}

function normalizePartnerTrackingStage(raw: unknown): PartnerTrackingStage {
  if (
    raw === 'picked_up' ||
    raw === 'on_the_way' ||
    raw === 'arrived' ||
    raw === 'completed'
  ) {
    return raw;
  }
  return 'pending';
}

export function mapServiceBookingFromDb(
  row: Record<string, any>,
  docId?: string
): ServiceBooking {
  const resolvedDocId = String(docId || row.docId || row.id || row.bookingId || '');
  const rawServices = Array.isArray(row.services) ? row.services : [];
  const services: ServiceBookingLineItem[] = rawServices
    .filter((s: any) => s && (s.name || s.serviceId))
    .slice(0, 30)
    .map((s: any) => {
      const basePrice = Math.max(0, Number(s.basePrice ?? 0));
      const quantity = Math.max(1, Math.round(Number(s.quantity ?? 1)));
      return {
        serviceId: String(s.serviceId || ''),
        name: String(s.name || 'Service'),
        malayalamName: s.malayalamName ? String(s.malayalamName) : '',
        category: normalizeServiceCategory(s.category),
        basePrice,
        quantity,
        lineTotal: Math.max(0, Number(s.lineTotal ?? basePrice * quantity)),
      };
    });

  const rawWorkItems = Array.isArray(row.workItems) ? row.workItems : [];
  const workItems: ServiceWorkItem[] = rawWorkItems
    .filter((w: any) => w && String(w.title || '').trim())
    .slice(0, 30)
    .map((w: any, idx: number) => ({
      id: String(w.id || `work_${idx + 1}`).slice(0, 64),
      title: String(w.title || 'Repair Work').trim().slice(0, 160),
      amount: Math.max(0, Number(w.amount ?? 0)),
    }));

  const status = normalizeServiceBookingStatus(row.status);
  const trackingStage =
    row.trackingStage != null
      ? normalizePartnerTrackingStage(row.trackingStage)
      : status === 'completed'
        ? 'completed'
        : status === 'on_the_way'
          ? 'on_the_way'
          : status === 'picked_up'
            ? 'picked_up'
            : 'pending';

  return {
    id: resolvedDocId,
    docId: resolvedDocId,
    bookingId: String(row.bookingId || resolvedDocId),
    userId: String(row.userId || ''),
    customerName: String(row.customerName || 'Customer'),
    phoneNumber: String(row.phoneNumber || ''),
    address: String(row.address || ''),
    pincode: row.pincode ? String(row.pincode) : '',
    customerLat: row.customerLat != null ? Number(row.customerLat) : undefined,
    customerLng: row.customerLng != null ? Number(row.customerLng) : undefined,
    pickupLocation: row.pickupLocation ? String(row.pickupLocation) : '',
    pickupLat: row.pickupLat != null ? Number(row.pickupLat) : undefined,
    pickupLng: row.pickupLng != null ? Number(row.pickupLng) : undefined,
    pickedUpAt: normalizeTimestampValue(row.pickedUpAt),
    partnerLat: row.partnerLat != null ? Number(row.partnerLat) : undefined,
    partnerLng: row.partnerLng != null ? Number(row.partnerLng) : undefined,
    trackingStage,
    lastTrackedAt: normalizeTimestampValue(row.lastTrackedAt),
    issueNotes: row.issueNotes ? String(row.issueNotes) : '',
    preferredTime: row.preferredTime ? String(row.preferredTime) : '',
    services,
    servicesSummary:
      String(row.servicesSummary || '') ||
      services.map(s => `${s.name}${s.quantity > 1 ? ` × ${s.quantity}` : ''}`).join(', '),
    subtotal: Math.max(0, Number(row.subtotal ?? 0)),
    visitingCharge: Math.max(0, Number(row.visitingCharge ?? 0)),
    totalEstimate: Math.max(0, Number(row.totalEstimate ?? 0)),
    workItems,
    workTotal: row.workTotal != null ? Math.max(0, Number(row.workTotal)) : undefined,
    commissionAmount:
      row.commissionAmount != null ? Math.max(0, Number(row.commissionAmount)) : undefined,
    commissionSettled: Boolean(row.commissionSettled),
    commissionSettledAt: normalizeTimestampValue(row.commissionSettledAt),
    commissionSettledBy: row.commissionSettledBy ? String(row.commissionSettledBy) : '',
    workCompletedAt: normalizeTimestampValue(row.workCompletedAt),
    status,
    technicianId: row.technicianId ? String(row.technicianId) : '',
    technicianName: row.technicianName ? String(row.technicianName) : '',
    technicianPhone: row.technicianPhone ? String(row.technicianPhone) : '',
    createdAt: normalizeTimestampValue(row.createdAt) || new Date().toISOString(),
    updatedAt: normalizeTimestampValue(row.updatedAt),
  };
}

export function mapServiceBookingToDb(booking: Partial<ServiceBooking>) {
  const cleanServices = (booking.services || []).slice(0, 30).map(s => {
    const basePrice = Math.max(0, Number(s.basePrice ?? 0));
    const quantity = Math.max(1, Math.round(Number(s.quantity ?? 1)));
    return {
      serviceId: String(s.serviceId || '').slice(0, 128),
      name: String(s.name || 'Service').trim().slice(0, 200),
      malayalamName: String(s.malayalamName || '').trim().slice(0, 200),
      category: normalizeServiceCategory(s.category),
      basePrice,
      quantity,
      lineTotal: Math.max(0, Number(s.lineTotal ?? basePrice * quantity)),
    };
  });

  const cleanWorkItems = (booking.workItems || []).slice(0, 30).map((w, idx) => ({
    id: String(w.id || `work_${idx + 1}`).slice(0, 64),
    title: String(w.title || 'Repair Work').trim().slice(0, 160),
    amount: Math.max(0, Number(w.amount ?? 0)),
  }));

  const subtotal = Math.max(0, Number(booking.subtotal ?? 0));
  const visitingCharge = Math.max(0, Number(booking.visitingCharge ?? 0));

  const payload: Record<string, any> = {
    bookingId: String(booking.bookingId || `SRV${Date.now()}`).slice(0, 64),
    userId: String(booking.userId || 'guest').slice(0, 128),
    customerName: (String(booking.customerName || 'Customer').trim() || 'Customer').slice(0, 120),
    phoneNumber: String(booking.phoneNumber || '').trim().slice(0, 30),
    address: String(booking.address || '').trim().slice(0, 500),
    pincode: String(booking.pincode || '').trim().slice(0, 20),
    pickupLocation: String(booking.pickupLocation || '').trim().slice(0, 300),
    trackingStage: normalizePartnerTrackingStage(booking.trackingStage),
    issueNotes: String(booking.issueNotes || '').trim().slice(0, 1500),
    preferredTime: String(booking.preferredTime || 'Anytime Today').trim().slice(0, 120),
    services: cleanServices,
    servicesSummary: String(booking.servicesSummary || '').trim().slice(0, 2000),
    subtotal,
    visitingCharge,
    totalEstimate: Math.max(0, Number(booking.totalEstimate ?? subtotal + visitingCharge)),
    workItems: cleanWorkItems,
    commissionSettled: Boolean(booking.commissionSettled),
    status: normalizeServiceBookingStatus(booking.status),
    technicianId: String(booking.technicianId || '').trim().slice(0, 128),
    technicianName: String(booking.technicianName || '').trim().slice(0, 120),
    technicianPhone: String(booking.technicianPhone || '').trim().slice(0, 30),
    createdAt: String(booking.createdAt || new Date().toISOString()).slice(0, 100),
    updatedAt: new Date().toISOString(),
  };

  if (booking.customerLat != null) payload.customerLat = Number(booking.customerLat);
  if (booking.customerLng != null) payload.customerLng = Number(booking.customerLng);
  if (booking.pickupLat != null) payload.pickupLat = Number(booking.pickupLat);
  if (booking.pickupLng != null) payload.pickupLng = Number(booking.pickupLng);
  if (booking.partnerLat != null) payload.partnerLat = Number(booking.partnerLat);
  if (booking.partnerLng != null) payload.partnerLng = Number(booking.partnerLng);
  if (booking.pickedUpAt) payload.pickedUpAt = String(booking.pickedUpAt).slice(0, 100);
  if (booking.lastTrackedAt) payload.lastTrackedAt = String(booking.lastTrackedAt).slice(0, 100);
  if (booking.workTotal != null) payload.workTotal = Math.max(0, Number(booking.workTotal));
  if (booking.commissionAmount != null) {
    payload.commissionAmount = Math.max(0, Number(booking.commissionAmount));
  }
  if (booking.commissionSettledAt) {
    payload.commissionSettledAt = String(booking.commissionSettledAt).slice(0, 100);
  }
  if (booking.commissionSettledBy) {
    payload.commissionSettledBy = String(booking.commissionSettledBy).slice(0, 120);
  }
  if (booking.workCompletedAt) {
    payload.workCompletedAt = String(booking.workCompletedAt).slice(0, 100);
  }

  return payload;
}


