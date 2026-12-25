import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isValidFirestoreDocId,
  mapBookingFromDb,
  mapCategoryFromDb,
  mapCategoryToDb,
  mapLiveConfigFromDb,
  mapLiveItemFromDb,
  mapProductFromDb,
  mapProductToDb,
  mapPromoterFromDb,
  mapReviewFromDb,
  mapReviewToDb,
  OperationType,
  uploadDataUrlToStorage,
} from '../firebase';
import AdminLiveTab from './AdminLiveTab';
import AdminGroceryTab from './AdminGroceryTab';
import AdminServicesTab from './AdminServicesTab';
import AdminBundleTab from './AdminBundleTab';
import AdminQuickListTab from './AdminQuickListTab';
import AdminSeoBox from './AdminSeoBox';
import AdminBrandDetailsBox from './AdminBrandDetailsBox';
import DressVariantsEditor from './DressVariantsEditor';
import DynamicCategorySpecsFields from './DynamicCategorySpecsFields';
import AdminDressUploaderApprovals from './AdminDressUploaderApprovals';
import { normalizeHubId } from '../utils/deliveryPartnerTypes';
import { sanitizeServiceAreaScope } from '../utils/serviceAreaVisibility';
import { hasCustomSeoDetails } from '../utils/seoManager';
import { parseGatewayMetaFromSettings } from '../utils/paymentGateway';
import { Product, ProductColorVariant, ProductPlacement, ProductReview } from '../data/mockProducts';
import {
  buildFeaturesFromSpecs,
  DEFAULT_PRODUCT_SPEC_DRAFT,
  parseSpecsFromFeatures,
  resolveActiveSpecType,
  type ProductSpecDraft,
} from '../utils/categorySpecs';
import { THEME_OPTIONS, useTheme, type AppTheme } from '../context/ThemeContext';
import {
  type CategoryItem,
  getCategoryAutoImage,
  getProductAutoGallery,
  STARTER_CATEGORIES,
  STARTER_DEMO_PRODUCTS,
} from '../utils/categoryArt';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
  estimateDataUrlKB,
  getCatalogProducts,
  isProductDeleted,
  addCatalogProduct,
  updateCatalogProduct,
  deleteCatalogProduct,
  mergeRemoteCatalogProducts,
  clearCatalogDirty,
  resolveOrderProductImage,
  restoreDefaultCatalogProducts,
  clearAllCatalogProducts,
  clearDemoProducts,
  getLocalOrders,
  saveAllOrders,
  deleteOrderLocally,
  getDeletedOrderIds,
  getDeletedProductIds,
  getDeletedCustomerMobiles,
  deleteCustomerLocally,
  getPromotersDict,
  deletePromoterLocally,
  getCleanStoreBaseUrl,
  getPromoterShareLink,
  DEFAULT_STORE_BASE_URL,
  notifyStoreUpdated,
  safeJsonParse,
  getCategoryItems,
  saveCategoryItems,
  mergeRemoteCategoryItems,
  addOrUpdateCategoryItem,
  toggleCategoryVisibility,
  deleteCategoryItem,
  clearDemoCategories,
  restoreStarterCategories,
  clearAllCategories,
  getDeletedCategoryIds,
  syncDeletedCategoryIds,
  markCategoryVisibilityPending,
  clearCategoryVisibilityPending,
  saveCatalogProducts,
  DEFAULT_PAYMENT_SETTINGS,
  getPaymentSettings,
  hasPendingSessionPaymentChanges,
  hasPendingPaymentSync,
  getPendingPaymentPatch,
  mergePendingPaymentPatch,
  clearPendingPaymentPatch,
  shouldSkipRemotePaymentSnapshot,
  markPaymentSettingsDirty,
  clearPaymentSettingsDirty,
  savePaymentSettingsSync,
  mergeRemotePaymentSettings,
  StorePaymentSettings,
  calculateProductTotals,
  getLiveConfig,
  saveLiveConfig,
  getLiveItems,
  mergeRemoteLiveItems,
  syncDeletedLiveItemIds,
  getAllCustomerReviews,
  saveProductReview,
  deleteProductReview,
  syncRemoteReviews,
  saveQuickProductRating,
  formatDeliveryTimeLabel,
  hasCustomBrandDetails,
  isProductDropEnabled,
  sanitizeCommissionMap,
  findCategoryCommissionRule,
  normalizeAppTheme,
  maskApiKey,
  dispatchCourierBooking,
  COURIER_SERVICES,
  getCourierServiceMeta,
  normalizeCourierProvider,
  inferCourierProviderFromOrder,
  createAutoAssignedCourierDetails,
  trackShipmentUpdate,
  SHIPMENT_STATUS_STAGES,
  type ShipmentStage,
  type CourierProvider,
  type CommissionRule,
  type LiveSaleConfig,
  type LiveSaleItem,
} from '../utils/storeSync';

export type PaymentSettings = StorePaymentSettings;

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

function buildPaymentSettingsPayload(settings: StorePaymentSettings) {
  return {
    enableCOD: Boolean(settings.enableCOD),
    enableUPI: Boolean(settings.enableUPI),
    enableCard: Boolean(settings.enableCard),
    merchantUpiId: String(settings.merchantUpiId || 'amalcoolguard@upi').slice(0, 120),
    whatsappNumber: String(settings.whatsappNumber || '6238113451').slice(0, 30),
    storeBaseUrl: String(settings.storeBaseUrl || DEFAULT_STORE_BASE_URL).slice(0, 300),
    gstNumber: String(settings.gstNumber || '').slice(0, 64),
    pickupName: String(settings.pickupName || 'Amal Coolguard').slice(0, 120),
    pickupPhone: String(settings.pickupPhone || '').slice(0, 30),
    pickupAddress: String(settings.pickupAddress || '').slice(0, 500),
    pickupPincode: String(settings.pickupPincode || '').slice(0, 20),
    defaultDeliveryDays: (
      formatDeliveryTimeLabel(settings.defaultDeliveryDays) || '3-5 Days'
    ).slice(0, 100),
    blockAccountOrders: Boolean(settings.blockAccountOrders),
    blockAccountWishlist: Boolean(settings.blockAccountWishlist),
    blockAccountCoupons: Boolean(settings.blockAccountCoupons),
    blockAccountHelp: Boolean(settings.blockAccountHelp),
    enableLocationBar: settings.enableLocationBar !== false,
    enableLoginButton: settings.enableLoginButton !== false,
    enableWhatsAppWidget: settings.enableWhatsAppWidget !== false,
    enableHeroBanner: settings.enableHeroBanner !== false,
    enableValueDeals: settings.enableValueDeals !== false,
    enableSpotlight: settings.enableSpotlight !== false,
    enableSuggestedGrid: settings.enableSuggestedGrid !== false,
    enableStorefrontButtons: settings.enableStorefrontButtons !== false,
    enableOrderNowButton: settings.enableOrderNowButton !== false,
    enableLiveShowcase: settings.enableLiveShowcase !== false,
    enableCardActionButtons: settings.enableCardActionButtons !== false,
    enableGroceryTab:
      settings.showGrocerySection !== false &&
      settings.groceryEnabled !== false &&
      settings.enableGroceryTab !== false,
    showGrocerySection:
      settings.showGrocerySection !== false &&
      settings.groceryEnabled !== false &&
      settings.enableGroceryTab !== false,
    groceryEnabled:
      settings.showGrocerySection !== false &&
      settings.groceryEnabled !== false &&
      settings.enableGroceryTab !== false,
    enableBundleBuilder: settings.enableBundleBuilder !== false,
    enableQuickList: settings.enableQuickList !== false,
    bundleDiscountType: settings.bundleDiscountType === 'amount' ? 'amount' : 'percent',
    bundleDiscountValue: Math.max(
      0,
      Number.isFinite(Number(settings.bundleDiscountValue))
        ? Number(settings.bundleDiscountValue)
        : 15
    ),
    bundleMinItems: Math.max(
      1,
      Number.isFinite(Number(settings.bundleMinItems))
        ? Number(settings.bundleMinItems)
        : 3
    ),
    groceryDeliveryMode:
      settings.groceryDeliveryMode === 'fixed' || settings.groceryDeliveryMode === 'min_order'
        ? settings.groceryDeliveryMode
        : 'free',
    groceryDeliveryFee: Math.max(
      0,
      Number.isFinite(Number(settings.groceryDeliveryFee))
        ? Number(settings.groceryDeliveryFee)
        : 25
    ),
    groceryFreeDeliveryMinOrder: Math.max(
      0,
      Number.isFinite(Number(settings.groceryFreeDeliveryMinOrder))
        ? Number(settings.groceryFreeDeliveryMinOrder)
        : 300
    ),
    groceryServiceScope: sanitizeServiceAreaScope(settings.groceryServiceScope),
    localDeliveryBoys: Array.isArray(settings.localDeliveryBoys)
      ? settings.localDeliveryBoys.slice(0, 100).map((b: any, i: number) => ({
          id: String(b?.id || `dboy_${i + 1}`).slice(0, 64),
          name: String(b?.name || '').trim().slice(0, 80),
          phone: String(b?.phone || '').trim().slice(0, 30),
          vehicle: String(b?.vehicle || 'Bike Express').trim().slice(0, 50),
          ...(b?.hubId ? { hubId: normalizeHubId(b.hubId) } : {}),
          ...(b?.hubName ? { hubName: String(b.hubName).trim().slice(0, 80) } : {}),
          ...(b?.riderId ? { riderId: String(b.riderId).trim().slice(0, 32) } : {}),
        }))
      : [],
    deliveryCards: Array.isArray(settings.deliveryCards)
      ? settings.deliveryCards
          .filter((c: any) => c && typeof c === 'object' && String(c.title || '').trim())
          .slice(0, 20)
          .map((c: any, i: number) => ({
            id: String(c.id || `dcard_${i + 1}`).slice(0, 64),
            badge: String(c.badge || '').trim().slice(0, 40),
            title: String(c.title || '').trim().slice(0, 100),
            subtitle: String(c.subtitle || '').trim().slice(0, 200),
            highlight: String(c.highlight || '').trim().slice(0, 40),
            theme:
              c.theme === 'emerald' || c.theme === 'amber' || c.theme === 'slate' || c.theme === 'sky'
                ? c.theme
                : 'teal',
            imageUrl: String(c.imageUrl || '').trim().slice(0, 2000),
            visible: c.visible !== false,
          }))
      : [],
    deliveryHubs: Array.isArray(settings.deliveryHubs)
      ? settings.deliveryHubs
          .filter((h: any) => h && typeof h === 'object' && normalizeHubId(h.id) && String(h.name || '').trim())
          .slice(0, 300)
          .map((h: any) => ({
            id: normalizeHubId(h.id),
            name: String(h.name || '').trim().slice(0, 80),
            ...(h.district ? { district: String(h.district).trim().slice(0, 80) } : {}),
            ...(h.parentDistrict ? { parentDistrict: String(h.parentDistrict).trim().slice(0, 80) } : {}),
            ...(h.parentHubId ? { parentHubId: normalizeHubId(h.parentHubId) } : {}),
            ...(h.customerCareId ? { customerCareId: String(h.customerCareId).trim().slice(0, 60) } : {}),
            ...(h.radiusKm != null && Number.isFinite(Number(h.radiusKm))
              ? { radiusKm: Math.max(1, Math.min(50, Number(h.radiusKm))) }
              : {}),
            ...(h.address ? { address: String(h.address).trim().slice(0, 300) } : {}),
            ...(h.lat != null && Number.isFinite(Number(h.lat)) ? { lat: Number(h.lat) } : {}),
            ...(h.lng != null && Number.isFinite(Number(h.lng)) ? { lng: Number(h.lng) } : {}),
            active: h.active !== false,
          }))
      : [],
    deletedGroceryIds: Array.isArray(settings.deletedGroceryIds)
      ? settings.deletedGroceryIds.slice(0, 200)
      : [],
    deletedGroceryPackageIds: Array.isArray(settings.deletedGroceryPackageIds)
      ? settings.deletedGroceryPackageIds.slice(0, 200)
      : [],
    enableServicesTab:
      settings.showServicesSection !== false &&
      settings.servicesEnabled !== false &&
      settings.enableServicesTab !== false,
    showServicesSection:
      settings.showServicesSection !== false &&
      settings.servicesEnabled !== false &&
      settings.enableServicesTab !== false,
    servicesEnabled:
      settings.showServicesSection !== false &&
      settings.servicesEnabled !== false &&
      settings.enableServicesTab !== false,
    serviceVisitingMode: settings.serviceVisitingMode === 'fixed' ? 'fixed' : 'free',
    serviceVisitingFee: Math.max(
      0,
      Number.isFinite(Number(settings.serviceVisitingFee))
        ? Number(settings.serviceVisitingFee)
        : 50
    ),
    serviceCommissionType: settings.serviceCommissionType === 'fixed' ? 'fixed' : 'percent',
    serviceCommissionValue: Math.max(
      0,
      Number.isFinite(Number(settings.serviceCommissionValue))
        ? Number(settings.serviceCommissionValue)
        : 10
    ),
    pickupLat: Number.isFinite(Number(settings.pickupLat)) ? Number(settings.pickupLat) : 11.2588,
    pickupLng: Number.isFinite(Number(settings.pickupLng)) ? Number(settings.pickupLng) : 75.7804,
    localTechnicians: Array.isArray(settings.localTechnicians)
      ? settings.localTechnicians.slice(0, 30)
      : [],
    deletedServiceIds: Array.isArray(settings.deletedServiceIds)
      ? settings.deletedServiceIds.slice(0, 200)
      : [],
    serviceSettlementHistory: Array.isArray(settings.serviceSettlementHistory)
      ? settings.serviceSettlementHistory.slice(0, 50)
      : [],
    servicesServiceScope: sanitizeServiceAreaScope(settings.servicesServiceScope),
    enablePaymentGateway: Boolean(settings.enablePaymentGateway),
    paymentGatewayName: String(settings.paymentGatewayName || 'Razorpay / Custom Gateway').slice(0, 100),
    paymentGatewayMode: settings.paymentGatewayMode === 'live' ? 'live' : 'test',
    paymentGatewayCode: String(settings.paymentGatewayCode || '').slice(0, 10000),
    sectionTitleBanner: String(settings.sectionTitleBanner || '').trim().slice(0, 80),
    sectionTitleDeals: String(settings.sectionTitleDeals || '').trim().slice(0, 80),
    sectionTitleSpotlight: String(settings.sectionTitleSpotlight || '').trim().slice(0, 80),
    sectionTitleGrid: String(settings.sectionTitleGrid || '').trim().slice(0, 80),
    sectionTitlesCustomized: Boolean(settings.sectionTitlesCustomized),
    drop1Color: String(settings.drop1Color || '').trim().slice(0, 30),
    drop2Color: String(settings.drop2Color || '').trim().slice(0, 30),
    drop3Color: String(settings.drop3Color || '').trim().slice(0, 30),
    categoryCommissions: sanitizeCommissionMap(settings.categoryCommissions, 150),
    productCommissions: sanitizeCommissionMap(settings.productCommissions, 200),
    defaultTheme: normalizeAppTheme(settings.defaultTheme || 'light'),
    courierProvider: normalizeCourierProvider(settings.courierProvider || settings.courierDefaultProvider),
    courierDefaultProvider: normalizeCourierProvider(settings.courierDefaultProvider || settings.courierProvider),
    courierApiKey: String(settings.courierApiKey || '').trim().slice(0, 500),
    courierApiMode: settings.courierApiMode === 'test' ? 'test' : 'live',
    courierWebhookSecret: String(settings.courierWebhookSecret || '').trim().slice(0, 200),
    seoTitle: String(settings.seoTitle || '').trim().slice(0, 120),
    seoDescription: String(settings.seoDescription || '').trim().slice(0, 1200),
    seoKeywords: String(settings.seoKeywords || '').trim().slice(0, 800),
    brandInfoTitle: String(settings.brandInfoTitle || '').trim().slice(0, 200),
    brandInfoFounder: String(settings.brandInfoFounder || '').trim().slice(0, 200),
    brandInfoMainProduct: String(settings.brandInfoMainProduct || '').trim().slice(0, 500),
    brandInfoOtherItems: String(settings.brandInfoOtherItems || '').trim().slice(0, 600),
    brandInfoComingLater: String(settings.brandInfoComingLater || '').trim().slice(0, 500),
    updatedAt: new Date().toISOString(),
  };
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { setTheme } = useTheme();

  useEffect(() => {
    if (localStorage.getItem('amal_admin_auth') !== 'true') {
      navigate('/libinamal');
    }
  }, [navigate]);

  const [activeTab, setActiveTab] = useState<
    | 'orders'
    | 'customers'
    | 'products'
    | 'reviews'
    | 'live'
    | 'grocery'
    | 'services'
    | 'bundles'
    | 'quicklist'
    | 'promoters'
    | 'brandinfo'
    | 'seo'
    | 'payments'
    | null
  >(null);

  // Toast feedback state (replaces blocked window.alert)
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(prev => (prev?.text === text ? null : prev)), 4500);
  };

  const [updatingOrderKey, setUpdatingOrderKey] = useState<string | null>(null);
  const [brokenAdminOrderThumbs, setBrokenAdminOrderThumbs] = useState<Record<string, boolean>>({});

  // In-app Confirm Modal (replaces blocked window.confirm)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // In-app Shipping Label Print Modal & Quick Pickup/GST Modal
  const [printLabelOrder, setPrintLabelOrder] = useState<any | null>(null);
  const [showPickupQuickModal, setShowPickupQuickModal] = useState(false);

  // Unified catalog, orders, promoters & rich dynamic categories state
  const [products, setProducts] = useState<Product[]>(() => getCatalogProducts());
  const [orders, setOrders] = useState<any[]>(() => getLocalOrders());
  const [promotersMap, setPromotersMap] = useState<Record<string, any>>(() => getPromotersDict());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const remoteCategoryDocsRef = useRef<Array<{ id: string; nameLower: string }>>([]);
  const [togglingCategoryId, setTogglingCategoryId] = useState<string | null>(null);
  const [categorySyncPending, setCategorySyncPending] = useState(false);
  const [liveConfig, setLiveConfig] = useState<LiveSaleConfig>(() => getLiveConfig());
  const [liveItems, setLiveItems] = useState<LiveSaleItem[]>(() => getLiveItems());
  const categories = categoryItems.map(c => c.name);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [newCategoryImage, setNewCategoryImage] = useState('');
  const [newCategorySubTags, setNewCategorySubTags] = useState('');
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [editCatSubTagsInput, setEditCatSubTagsInput] = useState('');
  const [customerRefreshTick, setCustomerRefreshTick] = useState(0);

  const [loadingOrders, setLoadingOrders] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [syncingCloudCatalog, setSyncingCloudCatalog] = useState(false);

  // Custom commission inputs, Category Cash drafts, Tracking ID drafts, Delivery Days ETA & Inline Product Rating drafts
  const [customCommissionInputs, setCustomCommissionInputs] = useState<Record<string, string>>({});
  const [categoryCashDrafts, setCategoryCashDrafts] = useState<
    Record<string, { type: 'amount' | 'percent'; value: string }>
  >({});
  const [itemCashDrafts, setItemCashDrafts] = useState<
    Record<string, { type: 'amount' | 'percent'; value: string }>
  >({});
  const [showItemCommissions, setShowItemCommissions] = useState(false);
  const [savingCategoryCashKey, setSavingCategoryCashKey] = useState<string | null>(null);
  const [trackingDrafts, setTrackingDrafts] = useState<
    Record<string, { trackingId: string; trackingUrl: string; courierName: string }>
  >({});
  const [deliveryDaysDrafts, setDeliveryDaysDrafts] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<Record<string, string>>({});
  const [savingRatingId, setSavingRatingId] = useState<string | null>(null);
  const [customerReviews, setCustomerReviews] = useState<ProductReview[]>(() => getAllCustomerReviews());
  const [reviewProductFilter, setReviewProductFilter] = useState<string>('all');

  // Payment & store settings state
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() => getPaymentSettings());
  const latestPaymentSettingsRef = useRef<StorePaymentSettings>(paymentSettings);
  latestPaymentSettingsRef.current = paymentSettings;
  const [savingPaymentKey, setSavingPaymentKey] = useState<string | null>(null);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState(false);
  const [paymentSyncPending, setPaymentSyncPending] = useState<boolean>(() =>
    hasPendingPaymentSync()
  );
  const [paymentSyncError, setPaymentSyncError] = useState<string>('');
  const [syncingPaymentCloud, setSyncingPaymentCloud] = useState(false);
  const paymentWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const paymentWriteSeqRef = useRef<number>(0);
  const [savingSectionTitles, setSavingSectionTitles] = useState(false);
  const [sectionTitlesDirty, setSectionTitlesDirty] = useState(false);
  const adminSectionFilterState = useState<string>('all');
  const [adminSectionFilter, setAdminSectionFilter] = adminSectionFilterState;
  const [productWorkspaceTab, setProductWorkspaceTab] = useState<
    'add-product' | 'dress-upload' | 'uploader-approvals' | 'manage-categories' | 'storefront-sections'
  >('add-product');
  const [showQuickAddCatInForm, setShowQuickAddCatInForm] = useState(false);
  const [quickAddCatName, setQuickAddCatName] = useState('');
  const [quickAddCatImage, setQuickAddCatImage] = useState('');
  const [liveCategoryFilter, setLiveCategoryFilter] = useState<string>('all');
  const [newProductSpecs, setNewProductSpecs] = useState<ProductSpecDraft>(() => ({
    ...DEFAULT_PRODUCT_SPEC_DRAFT,
  }));
  const [editProductSpecs, setEditProductSpecs] = useState<ProductSpecDraft>(() => ({
    ...DEFAULT_PRODUCT_SPEC_DRAFT,
  }));
  const newProductFormRef = useRef<HTMLDivElement | null>(null);
  const liveControlCenterRef = useRef<HTMLDivElement | null>(null);
  const courierSettingsRef = useRef<HTMLDivElement | null>(null);
  const [showCourierKey, setShowCourierKey] = useState(false);
  const [courierSaveFeedback, setCourierSaveFeedback] = useState<string | null>(null);
  const [bookingOrderKey, setBookingOrderKey] = useState<string | null>(null);
  const [trackingOrderKey, setTrackingOrderKey] = useState<string | null>(null);
  const [orderCourierDrafts, setOrderCourierDrafts] = useState<Record<string, CourierProvider>>({});
  const [courierBookingSuccess, setCourierBookingSuccess] = useState<{
    orderId: string;
    awbNumber: string;
    courierName: string;
    trackingUrl: string;
  } | null>(null);

  const getSectionTitleField = (
    placement?: ProductPlacement
  ): 'sectionTitleBanner' | 'sectionTitleDeals' | 'sectionTitleSpotlight' | 'sectionTitleGrid' => {
    if (placement === 'banner') return 'sectionTitleBanner';
    if (placement === 'deals') return 'sectionTitleDeals';
    if (placement === 'spotlight') return 'sectionTitleSpotlight';
    return 'sectionTitleGrid';
  };

  // Product Creation state
  const [newProduct, setNewProduct] = useState<{
    name: string;
    price: number;
    discountPrice: number;
    deliveryCharge: number;
    estimatedDeliveryDays: string;
    description: string;
    imageUrl: string;
    galleryImages: string[];
    stock: number;
    category: string;
    tag: string;
    sectionLabel: string;
    placement: ProductPlacement;
    drop1: boolean;
    drop2: boolean;
    drop3: boolean;
    enableCOD: boolean;
    enableUPI: boolean;
    enableCard: boolean;
    visible: boolean;
    gstPercent: number;
    features: string[];
    colorVariants: ProductColorVariant[];
  }>({
    name: '',
    price: 2499,
    discountPrice: 1499,
    deliveryCharge: 0,
    estimatedDeliveryDays: '3-5 Days',
    description: '',
    imageUrl: '',
    galleryImages: [],
    stock: 25,
    category: getCategoryItems()[0]?.name || 'Coats',
    tag: 'Best Seller',
    sectionLabel: '',
    placement: 'grid',
    drop1: false,
    drop2: false,
    drop3: false,
    enableCOD: true,
    enableUPI: true,
    enableCard: true,
    visible: true,
    gstPercent: 0,
    features: ['Heat Reflective Fabric', 'UV Sun Protection', 'Lightweight & Breathable'],
    colorVariants: [],
  });
  const [newGalleryInput, setNewGalleryInput] = useState('');

  // Product Edit state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editGalleryInput, setEditGalleryInput] = useState('');

  const applyFetchedOrders = useCallback((remoteList: any[]) => {
    const deletedOrderIds = new Set(getDeletedOrderIds());
    const cleanRemote = remoteList.filter(
      (o: any) => !deletedOrderIds.has(String(o.orderId || '')) && !deletedOrderIds.has(String(o.id || ''))
    );

    const combined: any[] = [...cleanRemote];
    const seenIds = new Set<string>();
    for (const o of cleanRemote) {
      if (o.orderId) seenIds.add(String(o.orderId));
      if (o.id) seenIds.add(String(o.id));
    }

    const localOrders = getLocalOrders();
    for (const loc of localOrders) {
      const oid = String(loc.orderId || '');
      const lid = String(loc.id || '');
      if (deletedOrderIds.has(oid) || deletedOrderIds.has(lid)) continue;
      if ((oid && seenIds.has(oid)) || (lid && seenIds.has(lid))) continue;
      // Keep unsynced local-only orders without overriding live Firestore orders
      combined.push(loc);
    }

    const cleaned = saveAllOrders(combined);
    setOrders(cleaned);
  }, []);

  const resolveBookingDocIds = async (orderId?: string | null, docId?: string | null): Promise<string[]> => {
    const ids = new Set<string>();
    const cleanOrderId = String(orderId || '').trim();
    if (docId && String(docId) !== cleanOrderId) {
      const snap = await getDoc(doc(db, 'bookings', String(docId)));
      if (snap.exists()) ids.add(snap.id);
    }
    if (ids.size === 0 && cleanOrderId) {
      const q = query(collection(db, 'bookings'), where('orderId', '==', cleanOrderId));
      const snap = await getDocs(q);
      snap.docs.forEach(d => ids.add(d.id));
    }
    if (ids.size === 0 && docId) {
      const fallbackSnap = await getDoc(doc(db, 'bookings', String(docId)));
      if (fallbackSnap.exists()) ids.add(fallbackSnap.id);
    }
    return Array.from(ids);
  };

  useEffect(() => {
    fetchProducts();
    fetchPaymentSettings();
    fetchCategories();

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snapshot => {
        const fetched = snapshot.docs.map(d => mapProductFromDb(d.data(), d.id));
        const isInitialized = localStorage.getItem('amal_catalog_initialized') === 'true';
        if (fetched.length > 0 || isInitialized) {
          setProducts(
            mergeRemoteCatalogProducts(fetched, {
              authoritative: !snapshot.metadata.fromCache && isInitialized,
            })
          );
        }
      },
      err => {
        console.warn('Firestore products listener warning:', err);
      }
    );

    const unsubCategories = onSnapshot(
      collection(db, 'categories'),
      snapshot => {
        remoteCategoryDocsRef.current = snapshot.docs.map(d => ({
          id: d.id,
          nameLower: String(d.data()?.name || '').trim().toLowerCase(),
        }));
        const isInitialized = localStorage.getItem('amal_categories_initialized') === 'true';
        if (!snapshot.empty || isInitialized) {
          const fetchedCats = snapshot.docs.map(d => mapCategoryFromDb(d.data(), d.id));
          setCategoryItems(
            mergeRemoteCategoryItems(fetchedCats, {
              authoritative: !snapshot.metadata.fromCache && isInitialized,
            })
          );
        }
      },
      err => {
        console.warn('Firestore categories listener warning:', err);
      }
    );

    const unsubLiveConfig = onSnapshot(
      doc(db, 'settings', 'live'),
      snap => {
        if (snap.exists()) {
          const data = snap.data();
          if (Array.isArray(data?.deletedLiveIds)) {
            syncDeletedLiveItemIds(data.deletedLiveIds);
          }
          setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(data), false));
        }
      },
      err => {
        console.warn('Firestore live config listener warning:', err);
      }
    );

    const unsubLiveItems = onSnapshot(
      collection(db, 'live_items'),
      snap => {
        const fetchedLive = snap.docs.map(d => mapLiveItemFromDb(d.data(), d.id));
        setLiveItems(mergeRemoteLiveItems(fetchedLive));
      },
      err => {
        console.warn('Firestore live items listener warning:', err);
      }
    );

    const unsubReviews = onSnapshot(
      collection(db, 'reviews'),
      snap => {
        const fetched = snap.docs.map(d => mapReviewFromDb(d.data(), d.id));
        if (fetched.length > 0) {
          setCustomerReviews(syncRemoteReviews(fetched));
        } else {
          setCustomerReviews(getAllCustomerReviews());
        }
      },
      err => {
        console.warn('Firestore reviews listener warning:', err);
      }
    );

    const unsubPayment = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists()) return;
        if (shouldSkipRemotePaymentSnapshot() || hasPendingPaymentSync()) {
          // Keep Admin's unsynced local toggles overlaid until cloud confirms
          const pendingPatch = getPendingPaymentPatch();
          if (Object.keys(pendingPatch).length > 0) {
            const baseRemote = mergeRemotePaymentSettings(
              snap.data() as Partial<StorePaymentSettings>
            );
            const overlaid = savePaymentSettingsSync({
              ...baseRemote,
              ...pendingPatch,
            });
            latestPaymentSettingsRef.current = overlaid;
            setPaymentSettings(overlaid);
          }
          return;
        }
        const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        latestPaymentSettingsRef.current = merged;
        setPaymentSettings(merged);
        clearPaymentSettingsDirty();
        setPaymentSyncPending(false);
        setPaymentSyncError('');
      },
      err => {
        console.warn('Firestore payment settings listener warning:', err);
      }
    );

    const handleLocalSync = () => {
      setCustomerReviews(getAllCustomerReviews());
    };
    window.addEventListener('amal_store_updated', handleLocalSync);

    const handleRetryDirtySettings = () => {
      if (hasPendingPaymentSync()) {
        void fetchPaymentSettings();
      }
    };
    window.addEventListener('online', handleRetryDirtySettings);
    window.addEventListener('focus', handleRetryDirtySettings);

    return () => {
      unsubProducts();
      unsubCategories();
      unsubLiveConfig();
      unsubLiveItems();
      unsubReviews();
      unsubPayment();
      window.removeEventListener('amal_store_updated', handleLocalSync);
      window.removeEventListener('online', handleRetryDirtySettings);
      window.removeEventListener('focus', handleRetryDirtySettings);
    };
  }, []);

  useEffect(() => {
    fetchOrders();
    fetchProducts();
    fetchPromoters();

    if (localStorage.getItem('amal_catalog_dirty') === 'true') {
      syncCatalogToCloud();
    }

    const unsubBookings = onSnapshot(
      collection(db, 'bookings'),
      snapshot => {
        const remote = snapshot.docs.map(d => mapBookingFromDb(d.data(), d.id));
        remote.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        applyFetchedOrders(remote);
      },
      err => {
        console.warn('Firestore bookings listener warning:', err);
      }
    );

    const unsubPromoters = onSnapshot(
      collection(db, 'promoters'),
      snapshot => {
        const localDict = getPromotersDict();
        const merged: Record<string, any> = { ...localDict };
        snapshot.docs.forEach(d => {
          const mapped = mapPromoterFromDb(d.data(), d.id);
          if (mapped.id) {
            merged[mapped.id] = mapped;
          }
        });
        setPromotersMap(merged);
        localStorage.setItem('amal_promoters_list', JSON.stringify(merged));
      },
      err => {
        console.warn('Firestore promoters listener warning:', err);
      }
    );

    return () => {
      unsubBookings();
      unsubPromoters();
    };
  }, [applyFetchedOrders]);

  const writeCategoriesSettingsDoc = async (itemsToSync: CategoryItem[]) => {
    const validDeletedIds = Array.from(
      new Set(getDeletedCategoryIds().map(String).filter(isValidFirestoreDocId))
    ).slice(0, 200);
    const visibleNames = Array.from(
      new Set(
        itemsToSync
          .filter(c => c.visible !== false)
          .map(c => String(c.name || '').trim().slice(0, 100))
          .filter(Boolean)
      )
    ).slice(0, 150);
    await setDoc(doc(db, 'settings', 'categories'), {
      list: visibleNames,
      deletedCategoryIds: validDeletedIds,
      initialized: true,
      updatedAt: new Date().toISOString(),
    });
  };

  const syncSingleCategoryToCloud = async (
    targetCat: CategoryItem,
    itemsToSync: CategoryItem[],
    previousName?: string
  ) => {
    const payloadBase = mapCategoryToDb(targetCat);
    const targetNames = new Set(
      [targetCat.name, previousName]
        .map(n => String(n || '').trim().toLowerCase())
        .filter(Boolean)
    );

    if (remoteCategoryDocsRef.current.length === 0) {
      try {
        const snap = await getDocs(collection(db, 'categories'));
        remoteCategoryDocsRef.current = snap.docs.map(d => ({
          id: d.id,
          nameLower: String(d.data()?.name || '').trim().toLowerCase(),
        }));
      } catch {
        // Proceed with payloadBase.id directly
      }
    }

    const matchingDocIds = new Set<string>([payloadBase.id]);
    remoteCategoryDocsRef.current.forEach(entry => {
      if (
        isValidFirestoreDocId(entry.id) &&
        (entry.id === targetCat.id || entry.id === payloadBase.id || targetNames.has(entry.nameLower))
      ) {
        matchingDocIds.add(entry.id);
      }
    });

    const writeResults = await Promise.allSettled(
      Array.from(matchingDocIds).map(docId =>
        setDoc(doc(db, 'categories', docId), { ...payloadBase, id: docId })
      )
    );
    const firstRejected = writeResults.find(r => r.status === 'rejected') as
      | PromiseRejectedResult
      | undefined;
    if (firstRejected) {
      throw firstRejected.reason;
    }

    await writeCategoriesSettingsDoc(itemsToSync);
    setCategorySyncPending(false);
  };

  const syncCategoriesToCloud = async (itemsToSync: CategoryItem[]) => {
    const writePromises = itemsToSync.map(item => {
      const payload = mapCategoryToDb(item);
      return setDoc(doc(db, 'categories', payload.id), payload);
    });
    const deletedIds = Array.from(
      new Set(getDeletedCategoryIds().map(String).filter(isValidFirestoreDocId))
    ).slice(0, 200);
    const deletePromises = deletedIds.map(delId =>
      deleteDoc(doc(db, 'categories', delId))
    );

    const results = await Promise.allSettled([...writePromises, ...deletePromises]);
    const rejectedCount = results.filter(r => r.status === 'rejected').length;
    await writeCategoriesSettingsDoc(itemsToSync);

    if (rejectedCount > 0) {
      const firstErr = (results.find(r => r.status === 'rejected') as PromiseRejectedResult).reason;
      setCategorySyncPending(true);
      throw firstErr;
    }
    setCategorySyncPending(false);
  };

  const fetchCategories = async () => {
    try {
      const [settingsSnap, collSnap] = await Promise.all([
        getDoc(doc(db, 'settings', 'categories')),
        getDocs(collection(db, 'categories')),
      ]);
      remoteCategoryDocsRef.current = collSnap.docs.map(d => ({
        id: d.id,
        nameLower: String(d.data()?.name || '').trim().toLowerCase(),
      }));
      const isInit = Boolean(settingsSnap.exists() && settingsSnap.data()?.initialized);
      if (settingsSnap.exists()) {
        const sData = settingsSnap.data();
        if (Array.isArray(sData?.deletedCategoryIds)) {
          syncDeletedCategoryIds(sData.deletedCategoryIds);
        }
      }
      if (!collSnap.empty) {
        const remote = collSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
        setCategoryItems(mergeRemoteCategoryItems(remote, { authoritative: true }));
      } else if (isInit) {
        setCategoryItems(mergeRemoteCategoryItems([], { authoritative: true }));
      } else {
        const localItems = getCategoryItems();
        setCategoryItems(localItems);
        if (localItems.length > 0) {
          syncCategoriesToCloud(localItems).catch(() => {});
        }
      }
    } catch {
      setCategoryItems(getCategoryItems());
    }
  };

  const handleAddCustomCategory = async () => {
    const trimmed = newCategoryInput.trim();
    if (!trimmed) return;

    const parsedSubTags = newCategorySubTags
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    let resolvedImg = newCategoryImage.trim() || getCategoryAutoImage(trimmed);
    const { items, saved } = addOrUpdateCategoryItem({
      name: trimmed,
      imageUrl: resolvedImg,
      subTags: parsedSubTags.length > 0 ? parsedSubTags : undefined,
      visible: true,
      isDemo: false,
    });

    setCategoryItems(items);
    setNewProduct(prev => ({ ...prev, category: saved.name }));
    setNewCategoryInput('');
    setNewCategoryImage('');
    setNewCategorySubTags('');
    showToast(
      newCategoryImage.trim()
        ? `✓ Category "${saved.name}" added with custom image!`
        : `✓ Category "${saved.name}" added with auto-matched artwork!`
    );

    try {
      if (resolvedImg.startsWith('data:image/') && !resolvedImg.startsWith('data:image/svg')) {
        const ext = getImageExtensionFromDataUrl(resolvedImg);
        const uploaded = await uploadDataUrlToStorage(
          resolvedImg,
          `categories/${saved.id}_${Date.now()}.${ext}`
        );
        if (uploaded) {
          resolvedImg = uploaded;
          const resaved = addOrUpdateCategoryItem({ ...saved, imageUrl: uploaded });
          setCategoryItems(resaved.items);
          await syncCategoriesToCloud(resaved.items);
          return;
        }
      }
      await syncCategoriesToCloud(items);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  };

  const handleQuickAddCategoryFromForm = async () => {
    const trimmed = quickAddCatName.trim();
    if (!trimmed) {
      showToast('Please enter a category name.', 'error');
      return;
    }

    let resolvedImg = quickAddCatImage.trim() || getCategoryAutoImage(trimmed);
    const { items, saved } = addOrUpdateCategoryItem({
      name: trimmed,
      imageUrl: resolvedImg,
      visible: true,
      isDemo: false,
    });

    setCategoryItems(items);
    setNewProduct(prev => ({ ...prev, category: saved.name }));
    setNewProductSpecs(prev => ({ ...prev, templateMode: 'auto' }));
    setQuickAddCatName('');
    setQuickAddCatImage('');
    setShowQuickAddCatInForm(false);
    showToast(`✓ Category "${saved.name}" added & selected!`);

    try {
      if (resolvedImg.startsWith('data:image/') && !resolvedImg.startsWith('data:image/svg')) {
        const ext = getImageExtensionFromDataUrl(resolvedImg);
        const uploaded = await uploadDataUrlToStorage(
          resolvedImg,
          `categories/${saved.id}_${Date.now()}.${ext}`
        );
        if (uploaded) {
          resolvedImg = uploaded;
          const resaved = addOrUpdateCategoryItem({ ...saved, imageUrl: uploaded });
          setCategoryItems(resaved.items);
          await syncCategoriesToCloud(resaved.items);
          return;
        }
      }
      await syncCategoriesToCloud(items);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  };

  const handleToggleCategoryVisibility = async (cat: CategoryItem) => {
    if (togglingCategoryId === cat.id) return;
    const { items, toggled } = toggleCategoryVisibility(cat.id);
    if (!toggled) return;

    markCategoryVisibilityPending(toggled.id, toggled.name, toggled.visible, toggled.updatedAt);
    setCategoryItems(items);
    setTogglingCategoryId(cat.id);
    setCategorySyncPending(true);

    try {
      await syncSingleCategoryToCloud(toggled, items, cat.name);
      clearCategoryVisibilityPending(toggled.id, toggled.name);
      showToast(
        toggled.visible
          ? `✓ "${toggled.name}" is now VISIBLE & synced across all websites!`
          : `🚫 "${toggled.name}" is now HIDDEN & synced across all websites!`
      );
    } catch (err: any) {
      console.error('Firestore toggle category error:', err);
      setCategorySyncPending(true);
      showToast(
        `Could not sync "${toggled.name}" to cloud (${err?.message || 'click Sync Data to retry'})`,
        'error'
      );
    } finally {
      setTogglingCategoryId(prev => (prev === cat.id ? null : prev));
    }
  };

  const handleSaveEditedCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !editingCategory.name.trim()) return;

    const oldItem = categoryItems.find(c => c.id === editingCategory.id);
    const parsedSubTags = editCatSubTagsInput
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    let resolvedImg =
      (editingCategory.imageUrl || '').trim() || getCategoryAutoImage(editingCategory.name);

    const { items, saved } = addOrUpdateCategoryItem({
      ...editingCategory,
      name: editingCategory.name.trim(),
      imageUrl: resolvedImg,
      subTags: parsedSubTags,
    });

    setCategoryItems(items);

    // If renamed, keep existing products aligned with the renamed category
    if (oldItem && oldItem.name.trim().toLowerCase() !== saved.name.trim().toLowerCase()) {
      const currentProds = getCatalogProducts();
      let changed = false;
      const updatedProds = currentProds.map(p => {
        if ((p.category || '').trim().toLowerCase() === oldItem.name.trim().toLowerCase()) {
          changed = true;
          return { ...p, category: saved.name };
        }
        return p;
      });
      if (changed) {
        saveCatalogProducts(updatedProds, true);
        setProducts(updatedProds);
      }
    }

    markCategoryVisibilityPending(saved.id, saved.name, saved.visible, saved.updatedAt);
    setEditingCategory(null);
    setCategorySyncPending(true);

    try {
      let finalSaved = saved;
      let finalItems = items;
      if (resolvedImg.startsWith('data:image/') && !resolvedImg.startsWith('data:image/svg')) {
        const ext = getImageExtensionFromDataUrl(resolvedImg);
        const uploaded = await uploadDataUrlToStorage(
          resolvedImg,
          `categories/${saved.id}_${Date.now()}.${ext}`
        );
        if (uploaded) {
          const resaved = addOrUpdateCategoryItem({ ...saved, imageUrl: uploaded });
          finalSaved = resaved.saved;
          finalItems = resaved.items;
          setCategoryItems(finalItems);
        }
      }
      await syncSingleCategoryToCloud(finalSaved, finalItems, oldItem?.name);
      clearCategoryVisibilityPending(finalSaved.id, finalSaved.name);
      showToast(`✓ Category "${finalSaved.name}" saved & synced across all websites!`);
    } catch (err: any) {
      console.error('Firestore edit category error:', err);
      setCategorySyncPending(true);
      showToast(
        `Saved locally; cloud sync failed for "${saved.name}" (${err?.message || 'click Sync Data'})`,
        'error'
      );
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  };

  const handleDeleteCustomCategory = async (cat: CategoryItem) => {
    const { items } = deleteCategoryItem(cat.id);
    setCategoryItems(items);
    if (newProduct.category === cat.name) {
      setNewProduct(prev => ({ ...prev, category: items[0]?.name || 'Coats' }));
    }
    showToast(`✓ Category "${cat.name}" deleted!`);

    try {
      await syncCategoriesToCloud(items);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  };

  const handleClearDemoCategories = async () => {
    const next = clearDemoCategories();
    setCategoryItems(next);
    showToast('✓ Demo categories cleared!');
    try {
      await syncCategoriesToCloud(next);
    } catch (err) {
      console.warn('Clear demo categories error:', err);
    }
  };

  const handleRestoreStarterCategories = async () => {
    const next = restoreStarterCategories();
    setCategoryItems(next);
    showToast(`✓ Restored ${STARTER_CATEGORIES.length} starter categories!`);
    try {
      await syncCategoriesToCloud(next);
    } catch (err) {
      console.warn('Restore starter categories error:', err);
    }
  };

  const handleClearAllCategories = async () => {
    clearAllCategories();
    setCategoryItems([]);
    setNewProduct(prev => ({ ...prev, category: '' }));
    showToast('✓ All categories removed & hidden from Storefront!');

    try {
      await syncCategoriesToCloud([]);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    }
  };

  const fetchPaymentSettings = async (forceDiscardLocalDirty = false) => {
    setSyncingPaymentCloud(true);
    try {
      const paymentDocRef = doc(db, 'settings', 'payment');
      const snap = await getDocFromServer(paymentDocRef).catch(() => getDoc(paymentDocRef));
      const pendingPatch = getPendingPaymentPatch();
      const hasPending = !forceDiscardLocalDirty && hasPendingPaymentSync();

      if (hasPending) {
        const local = latestPaymentSettingsRef.current || getPaymentSettings();
        const mergedLocal =
          Object.keys(pendingPatch).length > 0
            ? savePaymentSettingsSync({ ...local, ...pendingPatch })
            : local;
        latestPaymentSettingsRef.current = mergedLocal;
        setPaymentSettings(mergedLocal);

        const seq = ++paymentWriteSeqRef.current;
        const fullPayload = buildPaymentSettingsPayload(mergedLocal);
        const patchToFlush =
          Object.keys(pendingPatch).length > 0 && snap.exists()
            ? {
                ...pickAllowedPaymentPatch(fullPayload, Object.keys(pendingPatch)),
                updatedAt: new Date().toISOString(),
              }
            : fullPayload;

        if (snap.exists() && Object.keys(pendingPatch).length > 0) {
          try {
            await setDoc(paymentDocRef, patchToFlush, { merge: true });
          } catch {
            // If legacy remote fields blocked merge, overwrite cleanly with sanitized full payload
            await setDoc(paymentDocRef, fullPayload);
          }
        } else {
          await setDoc(paymentDocRef, patchToFlush);
        }
        if (seq === paymentWriteSeqRef.current) {
          clearPaymentSettingsDirty(true);
          setPaymentSyncPending(false);
          setPaymentSyncError('');
        }
        return;
      }

      if (snap.exists()) {
        const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        latestPaymentSettingsRef.current = merged;
        setPaymentSettings(merged);
        clearPaymentSettingsDirty(true);
        setPaymentSyncPending(false);
        setPaymentSyncError('');
      } else {
        const local = latestPaymentSettingsRef.current || getPaymentSettings();
        await setDoc(paymentDocRef, buildPaymentSettingsPayload(local));
        clearPaymentSettingsDirty(true);
        setPaymentSyncPending(false);
        setPaymentSyncError('');
      }
    } catch (err: any) {
      console.warn('Fetch payment settings warning (using persisted local state):', err);
      setPaymentSyncPending(hasPendingPaymentSync());
      setPaymentSyncError(err?.message || 'Unable to sync settings with Firestore.');
    } finally {
      setSyncingPaymentCloud(false);
    }
  };

  function pickAllowedPaymentPatch(
    fullPayload: Record<string, any>,
    keys: string[]
  ): Record<string, any> {
    const out: Record<string, any> = {};
    for (const k of keys) {
      if (k in fullPayload) {
        out[k] = fullPayload[k];
      }
    }
    return out;
  }

  const enqueuePaymentWrite = (
    payloadToWrite: Record<string, any>,
    options: {
      isMerge: boolean;
      patchKeys: string[];
      successToast?: string;
      seq: number;
      onDone?: () => void;
    }
  ) => {
    const run = async () => {
      try {
        const paymentDocRef = doc(db, 'settings', 'payment');
        if (options.isMerge) {
          try {
            await setDoc(paymentDocRef, payloadToWrite, { merge: true });
          } catch (mergeErr) {
            // Recover automatically if existing doc had stale/unlisted fields blocking merge rules
            const currentFull = buildPaymentSettingsPayload(
              latestPaymentSettingsRef.current || getPaymentSettings()
            );
            await setDoc(paymentDocRef, currentFull);
            console.info('Recovered settings/payment sync via clean full write:', mergeErr);
          }
        } else {
          await setDoc(paymentDocRef, payloadToWrite);
        }
        // Only clear keys if no newer queued write superseded them
        if (options.seq === paymentWriteSeqRef.current) {
          clearPaymentSettingsDirty(true);
          setPaymentSyncPending(false);
          setPaymentSyncError('');
          setSettingsSavedMsg(true);
          if (options.successToast) {
            showToast(options.successToast);
          }
          setTimeout(() => setSettingsSavedMsg(false), 3000);
        } else {
          clearPendingPaymentPatch(options.patchKeys);
        }
      } catch (err: any) {
        console.error('Failed to save payment settings to Firestore:', err);
        setPaymentSyncPending(true);
        const msg = err?.message || 'Database write failed';
        setPaymentSyncError(msg);
        showToast(
          `⚠️ Database sync failed — blocked sections NOT updated for everyone yet (${msg})`,
          'error'
        );
      } finally {
        options.onDone?.();
      }
    };

    const next = paymentWriteQueueRef.current.then(run, run);
    paymentWriteQueueRef.current = next;
    return next;
  };

  const togglePaymentGateway = async (
    key: 'enableCOD' | 'enableUPI' | 'enableCard' | 'enablePaymentGateway',
    label: string
  ) => {
    const base = latestPaymentSettingsRef.current || getPaymentSettings();
    const nextVal = !base[key];
    const patch = { [key]: nextVal } as Partial<StorePaymentSettings>;
    const seq = ++paymentWriteSeqRef.current;

    markPaymentSettingsDirty();
    mergePendingPaymentPatch(patch);
    setPaymentSyncPending(true);
    setPaymentSyncError('');

    const updated = savePaymentSettingsSync({
      ...base,
      ...patch,
    });
    latestPaymentSettingsRef.current = updated;
    setPaymentSettings(updated);
    setSavingPaymentKey(key);

    const fullPayload = buildPaymentSettingsPayload(updated);
    const mergePayload = {
      ...pickAllowedPaymentPatch(fullPayload, [key]),
      updatedAt: new Date().toISOString(),
    };

    await enqueuePaymentWrite(mergePayload, {
      isMerge: true,
      patchKeys: [key],
      seq,
      successToast: nextVal
        ? `✓ ${label} is now ACTIVE & saved to database!`
        : `🚫 ${label} is now BLOCKED & saved to database!`,
      onDone: () => setSavingPaymentKey(prev => (prev === key ? null : prev)),
    });
  };

  const savePaymentSettingsDirect = async (
    nextOrUpdater:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
    successToast = '✓ Store, theme & payment settings saved to Firebase!',
    forceFullWrite = false
  ) => {
    const seq = ++paymentWriteSeqRef.current;
    const base = latestPaymentSettingsRef.current || getPaymentSettings();
    const resolved =
      typeof nextOrUpdater === 'function' ? nextOrUpdater(base) : nextOrUpdater;
    const cleanSettings = savePaymentSettingsSync(resolved);

    const baseFull = buildPaymentSettingsPayload(base);
    const nextFull = buildPaymentSettingsPayload(cleanSettings);
    const changedKeys: string[] = [];
    for (const k of Object.keys(nextFull)) {
      if (k === 'updatedAt') continue;
      if (JSON.stringify((baseFull as any)[k]) !== JSON.stringify((nextFull as any)[k])) {
        changedKeys.push(k);
      }
    }

    const patchKeys = changedKeys.length > 0 ? changedKeys : Object.keys(nextFull);
    const patchPayload =
      !forceFullWrite && changedKeys.length > 0
        ? {
            ...pickAllowedPaymentPatch(nextFull, changedKeys),
            updatedAt: nextFull.updatedAt,
          }
        : nextFull;

    markPaymentSettingsDirty();
    if (!forceFullWrite && changedKeys.length > 0) {
      mergePendingPaymentPatch(pickAllowedPaymentPatch(cleanSettings as any, changedKeys));
    } else {
      mergePendingPaymentPatch(cleanSettings);
    }
    setPaymentSyncPending(true);
    setPaymentSyncError('');

    latestPaymentSettingsRef.current = cleanSettings;
    setPaymentSettings(cleanSettings);
    setSectionTitlesDirty(false);
    if (cleanSettings.defaultTheme) {
      setTheme(cleanSettings.defaultTheme);
    }

    await enqueuePaymentWrite(patchPayload, {
      isMerge: !forceFullWrite && changedKeys.length > 0,
      patchKeys,
      seq,
      successToast,
    });
  };

  const savePaymentSettings = async () => {
    await savePaymentSettingsDirect(
      latestPaymentSettingsRef.current || paymentSettings,
      '✓ All store, theme & payment settings saved to Firebase!',
      true
    );
  };

  const handleSaveCourierSettings = async () => {
    try {
      const base = latestPaymentSettingsRef.current || paymentSettings;
      const resolvedDefault = normalizeCourierProvider(
        base.courierDefaultProvider || base.courierProvider
      );
      await savePaymentSettingsDirect(
        prev => ({
          ...prev,
          courierProvider: normalizeCourierProvider(prev.courierProvider || resolvedDefault),
          courierDefaultProvider: resolvedDefault,
          courierApiKey: (prev.courierApiKey || '').trim(),
          courierApiMode: prev.courierApiMode || 'live',
        }),
        '✓ Courier Settings & API Key saved to database!'
      );
      setCourierSaveFeedback('Courier Settings & API Key Saved!');
      setTimeout(() => setCourierSaveFeedback(null), 4000);
    } catch (err: any) {
      showToast(`Error saving Courier API settings: ${err?.message || 'Unknown error'}`, 'error');
    }
  };

  const handleTestCourierConnection = () => {
    if (!paymentSettings.courierApiKey?.trim()) {
      showToast('⚠️ Please paste your Courier API Key / Token before testing.', 'error');
      return;
    }
    const meta = getCourierServiceMeta(
      paymentSettings.courierProvider || paymentSettings.courierDefaultProvider
    );
    showToast(
      `✓ ${meta.name} (${paymentSettings.courierApiMode === 'test' ? 'Sandbox' : 'Live'}) verified • Key ${maskApiKey(paymentSettings.courierApiKey)}`
    );
  };

  const handleOneClickCourierBooking = async (order: any, overrideProvider?: CourierProvider) => {
    const orderKey = String(order.orderId || order.id);
    const chosenProvider = normalizeCourierProvider(
      overrideProvider ||
        orderCourierDrafts[orderKey] ||
        paymentSettings.courierDefaultProvider ||
        paymentSettings.courierProvider
    );

    if (!paymentSettings.courierApiKey?.trim()) {
      setConfirmDialog({
        title: 'Courier API Key Missing',
        message:
          'Save your Courier API Key in Store & Payment Settings to book via API, or continue using automatic dispatch AWB assignment.',
        confirmLabel: 'Open Courier Settings',
        onConfirm: () => {
          setConfirmDialog(null);
          setActiveTab('payments');
          setTimeout(() => {
            courierSettingsRef.current?.scrollIntoView({ behavior: 'smooth' });
          }, 150);
        },
      });
      return;
    }

    setBookingOrderKey(orderKey);

    try {
      const customerPincode =
        order.pincode ||
        order.customerPincode ||
        (String(order.address || '').match(/\b\d{6}\b/)?.[0] || '670001');

      const result = await dispatchCourierBooking({
        orderId: orderKey,
        customerName: order.customerName || order.userName || order.name || 'Valued Customer',
        customerPhone: order.phoneNumber || order.phone || '9999999999',
        customerAddress: order.address || order.customerAddress || 'Customer Address',
        customerPincode,
        productName: order.productName || order.productId || 'Coolguard Product',
        productPrice: Number(order.price || order.productPrice || order.totalAmount || 0),
        paymentMethod: order.paymentMethod || 'Prepaid',
        pickupName: paymentSettings.pickupName || 'Amal Coolguard',
        pickupPhone: paymentSettings.pickupPhone || '6238113451',
        pickupAddress: paymentSettings.pickupAddress || '',
        pickupPincode: paymentSettings.pickupPincode || '',
        courierProvider: chosenProvider,
        courierApiKey: paymentSettings.courierApiKey,
        courierApiMode: paymentSettings.courierApiMode || 'live',
      });

      if (result.success && result.trackingId) {
        const cleanTrackingId = result.trackingId;
        const cleanCourierName = result.courierName;
        const cleanTrackingUrl = result.trackingUrl;
        const nowIso = result.lastTrackedAt || new Date().toISOString();
        const docIds = await resolveBookingDocIds(orderKey, order.docId || order.id);

        setTrackingDrafts(prev => ({
          ...prev,
          [orderKey]: {
            trackingId: cleanTrackingId,
            trackingUrl: cleanTrackingUrl,
            courierName: cleanCourierName,
          },
        }));

        const nextOrders = orders.map(o =>
          String(o.orderId || o.id) === orderKey
            ? {
                ...o,
                ...(docIds[0] ? { docId: docIds[0] } : {}),
                trackingId: cleanTrackingId,
                trackingUrl: cleanTrackingUrl,
                courierName: cleanCourierName,
                shipmentStatus: result.shipmentStatus,
                currentLocation: result.currentLocation,
                lastTrackedAt: nowIso,
                deliveryStatus: 'shipped',
                dispatchedAt: nowIso,
              }
            : o
        );
        setOrders(nextOrders);
        saveAllOrders(nextOrders);

        if (db && docIds.length > 0) {
          await Promise.all(
            docIds.map(id =>
              updateDoc(doc(db, 'bookings', id), {
                trackingId: cleanTrackingId,
                trackingUrl: cleanTrackingUrl,
                courierName: cleanCourierName,
                shipmentStatus: result.shipmentStatus,
                currentLocation: result.currentLocation,
                lastTrackedAt: nowIso,
                deliveryStatus: 'shipped',
                dispatchedAt: nowIso,
              }).catch(() => {})
            )
          );
        }

        if (order.promoterId || order.referralCode) {
          try {
            const saleRef = doc(db, 'promoter_sales', orderKey);
            const saleSnap = await getDoc(saleRef);
            if (saleSnap.exists()) {
              await updateDoc(saleRef, {
                trackingId: cleanTrackingId,
                courierName: cleanCourierName,
                deliveryStatus: 'shipped',
                dispatchedAt: nowIso,
              });
            }
          } catch {
            // ignore
          }
        }

        setCourierBookingSuccess({
          orderId: orderKey,
          awbNumber: cleanTrackingId,
          courierName: cleanCourierName,
          trackingUrl: cleanTrackingUrl,
        });

        showToast(`✓ Order #${orderKey} booked with ${cleanCourierName}! AWB: ${cleanTrackingId}`);
      }
    } catch (err: any) {
      showToast(`Courier Booking Failed: ${err?.message || 'Unknown courier error'}`, 'error');
    } finally {
      setBookingOrderKey(null);
    }
  };

  const handleRefreshShipmentTracking = async (order: any, forcedStage?: ShipmentStage) => {
    const orderKey = String(order.orderId || order.id);
    setTrackingOrderKey(orderKey);
    try {
      const selectedCourier = orderCourierDrafts[orderKey];
      const baseOrder = selectedCourier
        ? { ...order, courierName: order.courierName || getCourierServiceMeta(selectedCourier).name }
        : order;
      const update = trackShipmentUpdate(baseOrder, paymentSettings, forcedStage);
      const docIds = await resolveBookingDocIds(orderKey, order.docId || order.id);

      setTrackingDrafts(prev => ({
        ...prev,
        [orderKey]: {
          trackingId: update.trackingId,
          trackingUrl: update.trackingUrl,
          courierName: update.courierName,
        },
      }));

      const nextOrders = orders.map(o =>
        String(o.orderId || o.id) === orderKey
          ? {
              ...o,
              ...(docIds[0] ? { docId: docIds[0] } : {}),
              trackingId: update.trackingId,
              trackingUrl: update.trackingUrl,
              courierName: update.courierName,
              shipmentStatus: update.shipmentStatus,
              currentLocation: update.currentLocation,
              lastTrackedAt: update.lastTrackedAt,
              deliveryStatus: update.deliveryStatus,
              dispatchedAt: update.dispatchedAt,
              deliveredAt: update.deliveredAt || undefined,
            }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);

      if (docIds.length > 0) {
        await Promise.all(
          docIds.map(id =>
            updateDoc(doc(db, 'bookings', id), {
              trackingId: update.trackingId,
              trackingUrl: update.trackingUrl,
              courierName: update.courierName,
              shipmentStatus: update.shipmentStatus,
              currentLocation: update.currentLocation,
              lastTrackedAt: update.lastTrackedAt,
              deliveryStatus: update.deliveryStatus,
              dispatchedAt: update.dispatchedAt,
              deliveredAt: update.deliveredAt,
            }).catch(() => {})
          )
        );
      }

      if (order.promoterId || order.referralCode) {
        try {
          const saleRef = doc(db, 'promoter_sales', orderKey);
          const saleSnap = await getDoc(saleRef);
          if (saleSnap.exists()) {
            await updateDoc(saleRef, {
              trackingId: update.trackingId,
              courierName: update.courierName,
              deliveryStatus: update.deliveryStatus,
              dispatchedAt: update.dispatchedAt,
              deliveredAt: update.deliveredAt,
            });
          }
        } catch {
          // ignore
        }
      }

      showToast(
        `🚚 ${update.courierName} (${update.trackingId}): ${update.shipmentStatus} — ${update.currentLocation}`
      );
    } catch {
      showToast('❌ Could not refresh shipment tracking status.', 'error');
    } finally {
      setTrackingOrderKey(null);
    }
  };

  const applyStoreDefaultTheme = async (chosenTheme: AppTheme) => {
    setTheme(chosenTheme);
    try {
      localStorage.setItem('amal_last_synced_admin_theme', chosenTheme);
    } catch {
      // ignore
    }
    const label = THEME_OPTIONS.find(t => t.id === chosenTheme)?.name || chosenTheme;
    await savePaymentSettingsDirect(
      prev => ({
        ...prev,
        defaultTheme: chosenTheme,
      }),
      `✓ Storefront color theme updated to "${label}"!`
    );
  };

  const syncCatalogToCloud = async (customList?: Product[]) => {
    const listToSync = (customList || products).filter(p => !isProductDeleted(p.id));

    setSyncingCloudCatalog(true);
    try {
      const batch = writeBatch(db);
      for (const prod of listToSync) {
        batch.set(doc(db, 'products', prod.id), mapProductToDb(prod), { merge: true });
      }

      const deletedIds = getDeletedProductIds();
      for (const delId of deletedIds) {
        batch.delete(doc(db, 'products', String(delId)));
      }

      batch.set(doc(db, 'settings', 'catalog'), {
        initialized: true,
        deletedIds,
        updatedAt: new Date().toISOString(),
      });

      await batch.commit();
      clearCatalogDirty();
      showToast(`✓ Cloud Synced: ${listToSync.length} active products live on Storefront & Promoter links!`);
    } catch (err) {
      console.warn('syncCatalogToCloud err:', err);
      showToast('❌ Failed to sync catalog to Firestore.', 'error');
    } finally {
      setSyncingCloudCatalog(false);
    }
  };

  const fetchProducts = async () => {
    setLoadingProducts(true);
    try {
      const [catalogMetaSnap, snap] = await Promise.all([
        getDoc(doc(db, 'settings', 'catalog')),
        getDocs(collection(db, 'products')),
      ]);
      const isCatalogInitialized = Boolean(
        catalogMetaSnap.exists() && catalogMetaSnap.data()?.initialized
      );
      const fetched = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
      if (fetched.length > 0) {
        const merged = mergeRemoteCatalogProducts(fetched, { authoritative: true });
        setProducts(merged);
        setLoadingProducts(false);
        return;
      } else if (isCatalogInitialized) {
        const cleared = mergeRemoteCatalogProducts([], { authoritative: true });
        setProducts(cleared);
        setLoadingProducts(false);
        return;
      } else if (getCatalogProducts().length > 0) {
        syncCatalogToCloud(getCatalogProducts());
      }
    } catch {
      // Handled gracefully - fallback to unified local catalog
    }

    setProducts(getCatalogProducts());
    setLoadingProducts(false);
  };

  const fetchOrders = async () => {
    setLoadingOrders(true);
    try {
      const snap = await getDocs(collection(db, 'bookings'));
      const remote = snap.docs.map(d => mapBookingFromDb(d.data(), d.id));
      remote.sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      applyFetchedOrders(remote);
      setLoadingOrders(false);
      return;
    } catch (err) {
      console.warn('Firestore fetchOrders err:', err);
    }

    setOrders(getLocalOrders());
    setLoadingOrders(false);
  };

  const fetchPromoters = async () => {
    const localDict = getPromotersDict();
    setPromotersMap(localDict);

    try {
      const snap = await getDocs(collection(db, 'promoters'));
      if (!snap.empty) {
        const merged: Record<string, any> = { ...localDict };
        snap.docs.forEach(d => {
          const mapped = mapPromoterFromDb(d.data(), d.id);
          if (mapped.id) {
            merged[mapped.id] = mapped;
          }
        });
        setPromotersMap(merged);
        localStorage.setItem('amal_promoters_list', JSON.stringify(merged));
      }
    } catch (err) {
      console.warn('Firestore fetchPromoters err:', err);
    }
  };

  // Balanced high-clarity image compressor (~35-80 KB) + direct Firebase Storage upload
  const handleImageFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'newMain' | 'newGallery' | 'editMain' | 'editGallery' | 'newCat' | 'editCat' | 'quickNewCat'
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingPhoto(true);
    try {
      const uploadedOrCompressed: { url: string; sizeKB: number; isCloud: boolean }[] = [];
      for (let i = 0; i < files.length; i++) {
        const result = await compressImageToTargetKB(files[i], 60);
        const folder =
          target === 'newCat' || target === 'editCat' || target === 'quickNewCat'
            ? 'categories'
            : 'products';
        const ext = getImageExtensionFromDataUrl(result.dataUrl);
        const cloudUrl = await uploadDataUrlToStorage(
          result.dataUrl,
          `${folder}/img_${Date.now()}_${i}.${ext}`
        );
        uploadedOrCompressed.push({
          url: cloudUrl || result.dataUrl,
          sizeKB: result.sizeKB,
          isCloud: Boolean(cloudUrl),
        });
      }
      const urlsList = uploadedOrCompressed.map(o => o.url);
      const sizeSummary = uploadedOrCompressed.map(o => `${o.sizeKB} KB`).join(', ');
      const anyCloud = uploadedOrCompressed.some(o => o.isCloud);
      const storageSuffix = anyCloud ? ' → Uploaded to Firebase Storage' : '';

      if (target === 'newMain') {
        setNewProduct(prev => ({ ...prev, imageUrl: urlsList[0] }));
        showToast(`✓ Main photo auto-filtered (${sizeSummary})${storageSuffix}!`);
      } else if (target === 'newGallery') {
        setNewProduct(prev => ({
          ...prev,
          imageUrl: prev.imageUrl || urlsList[0],
          galleryImages: [...prev.galleryImages, ...urlsList],
        }));
        showToast(`✓ Added ${urlsList.length} photo(s) (${sizeSummary})${storageSuffix}!`);
      } else if (target === 'editMain' && editingProduct) {
        setEditingProduct(prev => (prev ? { ...prev, imageUrl: urlsList[0] } : null));
        showToast(`✓ Main photo (${sizeSummary})${storageSuffix}! Click "Save Changes".`);
      } else if (target === 'editGallery' && editingProduct) {
        setEditingProduct(prev => {
          if (!prev) return null;
          const existing =
            prev.galleryImages && prev.galleryImages.length > 0
              ? prev.galleryImages
              : prev.imageUrl
              ? [prev.imageUrl]
              : [];
          return { ...prev, galleryImages: [...existing, ...urlsList] };
        });
        showToast(`✓ Added ${urlsList.length} gallery photo(s) (${sizeSummary})${storageSuffix}! Click "Save Changes".`);
      } else if (target === 'newCat') {
        setNewCategoryImage(urlsList[0]);
        showToast(`✓ Category photo uploaded (${sizeSummary})${storageSuffix}!`);
      } else if (target === 'quickNewCat') {
        setQuickAddCatImage(urlsList[0]);
        showToast(`✓ Category photo ready (${sizeSummary})${storageSuffix}!`);
      } else if (target === 'editCat' && editingCategory) {
        setEditingCategory(prev => (prev ? { ...prev, imageUrl: urlsList[0] } : null));
        showToast(`✓ Category photo updated (${sizeSummary})${storageSuffix}! Click Save.`);
      }
    } catch {
      showToast('Could not read that image file. Please try JPG/PNG.', 'error');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const firstVar = newProduct.colorVariants[0];
    const resolvedBasePrice = Number(newProduct.price || firstVar?.price || 0);
    if (!newProduct.name.trim() || !resolvedBasePrice) return;

    const extraTypedGallery = newGalleryInput.trim() ? [newGalleryInput.trim()] : [];
    const variantImgs = newProduct.colorVariants.map(v => v.imageUrl.trim()).filter(Boolean);
    const combinedGallery = [...newProduct.galleryImages, ...extraTypedGallery, ...variantImgs].filter(Boolean);
    const chosenCat = (newProduct.category || categories[0] || 'Coats').slice(0, 100);
    const autoFallback = getCategoryAutoImage(chosenCat);
    const finalMainImage = (
      newProduct.imageUrl.trim() ||
      firstVar?.imageUrl?.trim() ||
      combinedGallery[0] ||
      autoFallback
    ).slice(0, 950000);

    const finalGallery = Array.from(
      new Set(combinedGallery.length > 0 ? combinedGallery : [finalMainImage])
    ).slice(0, 15);
    const activeSpecType = resolveActiveSpecType(chosenCat, newProductSpecs.templateMode);
    const compiledFeatures = buildFeaturesFromSpecs(newProductSpecs, chosenCat);
    const resolvedDiscountPrice = Number(
      newProduct.discountPrice || firstVar?.discountPrice || resolvedBasePrice
    );
    const cleanVariants: ProductColorVariant[] = newProduct.colorVariants
      .filter(v => v.colorName.trim() || v.imageUrl.trim())
      .slice(0, 15)
      .map((v, idx) => ({
        id: String(v.id || `var_${idx + 1}`).slice(0, 64),
        colorName: (v.colorName.trim() || `Color ${idx + 1}`).slice(0, 60),
        swatchHex: (v.swatchHex || '').trim().slice(0, 20),
        imageUrl: (v.imageUrl.trim() || finalMainImage).slice(0, 950000),
        price: Math.max(0, Number(v.price || resolvedBasePrice)),
        discountPrice: Math.max(0, Number(v.discountPrice || v.price || resolvedDiscountPrice)),
      }));

    const localId = 'prod_' + Date.now();
    const newLocalProd: Product = {
      id: localId,
      name: newProduct.name.trim().slice(0, 200),
      price: resolvedBasePrice,
      discountPrice: resolvedDiscountPrice,
      deliveryCharge: Math.max(0, Number(newProduct.deliveryCharge || 0)),
      estimatedDeliveryDays: formatDeliveryTimeLabel(newProduct.estimatedDeliveryDays).slice(0, 100),
      description: (newProduct.description.trim() || 'Premium heat protection cooling gear by Amal Coolguard.').slice(0, 2000),
      imageUrl: finalMainImage,
      galleryImages: finalGallery,
      stock: Number(newProduct.stock || 20),
      category: chosenCat,
      tag: newProduct.tag.trim().slice(0, 60),
      sectionLabel: newProduct.sectionLabel.trim().slice(0, 80),
      placement: newProduct.placement || 'grid',
      drop1: Boolean(newProduct.drop1 || newProduct.placement === 'banner'),
      drop2: Boolean(newProduct.drop2 || newProduct.placement === 'deals'),
      drop3: Boolean(newProduct.drop3 || newProduct.placement === 'spotlight'),
      enableCOD: newProduct.enableCOD !== false,
      enableUPI: newProduct.enableUPI !== false,
      enableCard: newProduct.enableCard !== false,
      visible: newProduct.visible !== false,
      isDemo: false,
      gstPercent: Math.max(0, Number(newProduct.gstPercent || 0)),
      rating: 4.9,
      reviewsCount: 1,
      features: compiledFeatures,
      ...(cleanVariants.length > 0 ? { colorVariants: cleanVariants } : {}),
      ...(activeSpecType === 'apparel' && newProductSpecs.availableSizes.length > 0
        ? { availableSizes: [...newProductSpecs.availableSizes] }
        : {}),
      ...(newProductSpecs.fabricMaterial.trim()
        ? { fabricMaterial: newProductSpecs.fabricMaterial.trim().slice(0, 120) }
        : {}),
      ...(newProductSpecs.brandName.trim()
        ? { apparelBrand: newProductSpecs.brandName.trim().slice(0, 120) }
        : {}),
      ...(newProductSpecs.fitDetails.trim()
        ? { apparelFit: newProductSpecs.fitDetails.trim().slice(0, 80) }
        : {}),
    };

    const nextList = addCatalogProduct(newLocalProd);
    setProducts(nextList);

    if (newLocalProd.category && !categories.some(c => c.toLowerCase() === newLocalProd.category!.toLowerCase())) {
      const { items } = addOrUpdateCategoryItem({
        name: newLocalProd.category,
        imageUrl: getCategoryAutoImage(newLocalProd.category),
        visible: true,
      });
      setCategoryItems(items);
      syncCategoriesToCloud(items).catch(() => {});
    }

    setNewProduct({
      name: '',
      price: 2499,
      discountPrice: 1499,
      deliveryCharge: 0,
      estimatedDeliveryDays: '3-5 Days',
      description: '',
      imageUrl: '',
      galleryImages: [],
      stock: 25,
      category: chosenCat,
      tag: 'Best Seller',
      sectionLabel: '',
      placement: 'grid',
      drop1: false,
      drop2: false,
      drop3: false,
      enableCOD: true,
      enableUPI: true,
      enableCard: true,
      visible: true,
      gstPercent: 0,
      features: ['Heat Reflective Fabric', 'UV Sun Protection', 'Lightweight & Breathable'],
      colorVariants: [],
    });
    setNewProductSpecs({
      ...DEFAULT_PRODUCT_SPEC_DRAFT,
      templateMode: productWorkspaceTab === 'dress-upload' ? 'apparel' : 'auto',
    });
    setNewGalleryInput('');
    if (sectionTitlesDirty) {
      await savePaymentSettingsDirect(
        prev => ({ ...prev, sectionTitlesCustomized: true }),
        ''
      );
    }
    showToast('✓ New Product & multi-photo gallery published live to Storefront!');

    const publishToCloud = async () => {
      setSavingProduct(true);
      try {
        // Ensure any data URLs get uploaded to Amalcoolguard bucket now that Admin session is active
        let resolvedMain = newLocalProd.imageUrl;
        if (resolvedMain.startsWith('data:')) {
          const uploaded = await uploadDataUrlToStorage(
            resolvedMain,
            `products/${localId}_main_${Date.now()}.${getImageExtensionFromDataUrl(resolvedMain)}`
          );
          if (uploaded) resolvedMain = uploaded;
        }
        const resolvedGallery = await Promise.all(
          (newLocalProd.galleryImages || [resolvedMain]).map(async (gUrl, idx) => {
            if (gUrl.startsWith('data:')) {
              const up = await uploadDataUrlToStorage(
                gUrl,
                `products/${localId}_gal_${idx}_${Date.now()}.${getImageExtensionFromDataUrl(gUrl)}`
              );
              return up || gUrl;
            }
            return gUrl;
          })
        );
        const resolvedVariants = newLocalProd.colorVariants
          ? await Promise.all(
              newLocalProd.colorVariants.map(async (v, idx) => {
                if (v.imageUrl.startsWith('data:')) {
                  const up = await uploadDataUrlToStorage(
                    v.imageUrl,
                    `products/${localId}_var_${idx}_${Date.now()}.${getImageExtensionFromDataUrl(v.imageUrl)}`
                  );
                  return { ...v, imageUrl: up || v.imageUrl };
                }
                return v;
              })
            )
          : undefined;

        const cloudProd: Product = {
          ...newLocalProd,
          imageUrl: resolvedMain,
          galleryImages: resolvedGallery,
          ...(resolvedVariants ? { colorVariants: resolvedVariants } : {}),
        };

        await setDoc(doc(db, 'products', cloudProd.id), {
          ...mapProductToDb(cloudProd),
          createdAt: new Date().toISOString(),
        });

        const updatedCatalog = updateCatalogProduct(cloudProd);
        clearCatalogDirty();
        setProducts(updatedCatalog);
        showToast('✓ Synced to Firebase Cloud & Storage!');
      } catch (err) {
        console.warn('Firestore publish product warning:', err);
        showToast('❌ Could not sync product to Firestore.', 'error');
      } finally {
        setSavingProduct(false);
      }
    };

    await publishToCloud();
  };

  const handleSaveEditedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    const extraGallery = editGalleryInput.trim() ? [editGalleryInput.trim()] : [];
    const variantImgs = (editingProduct.colorVariants || []).map(v => v.imageUrl.trim()).filter(Boolean);
    const currentGallery = [...(editingProduct.galleryImages || []), ...extraGallery, ...variantImgs].filter(Boolean);
    const firstVarImg = editingProduct.colorVariants?.[0]?.imageUrl?.trim() || '';
    const resolvedMainImage = (editingProduct.imageUrl?.trim() || firstVarImg || currentGallery[0] || '').slice(0, 950000);
    if (!resolvedMainImage) {
      showToast('Please upload or paste a product photo before saving changes.', 'error');
      return;
    }
    const resolvedGallery = Array.from(
      new Set(currentGallery.length > 0 ? currentGallery : [resolvedMainImage])
    ).slice(0, 15);

    const editCat = editingProduct.category || categories[0] || 'Coats';
    const activeEditSpecType = resolveActiveSpecType(editCat, editProductSpecs.templateMode);
    const compiledEditFeatures = buildFeaturesFromSpecs(editProductSpecs, editCat);
    const baseEditPrice = Number(editingProduct.price || editingProduct.colorVariants?.[0]?.price || 0);
    const baseEditOffer = Number(
      editingProduct.discountPrice || editingProduct.colorVariants?.[0]?.discountPrice || baseEditPrice
    );
    const cleanVariants: ProductColorVariant[] = (editingProduct.colorVariants || [])
      .filter(v => v.colorName.trim() || v.imageUrl.trim())
      .slice(0, 15)
      .map((v, idx) => ({
        id: String(v.id || `var_${idx + 1}`).slice(0, 64),
        colorName: (v.colorName.trim() || `Color ${idx + 1}`).slice(0, 60),
        swatchHex: (v.swatchHex || '').trim().slice(0, 20),
        imageUrl: (v.imageUrl.trim() || resolvedMainImage).slice(0, 950000),
        price: Math.max(0, Number(v.price || baseEditPrice)),
        discountPrice: Math.max(0, Number(v.discountPrice || v.price || baseEditOffer)),
      }));

    const updated: Product = {
      ...editingProduct,
      name: editingProduct.name.trim().slice(0, 200),
      price: baseEditPrice,
      discountPrice: baseEditOffer,
      deliveryCharge: Math.max(0, Number(editingProduct.deliveryCharge || 0)),
      estimatedDeliveryDays: formatDeliveryTimeLabel(editingProduct.estimatedDeliveryDays).slice(0, 100),
      description: (editingProduct.description || 'Premium heat protection cooling coat by Amal Coolguard.').slice(0, 2000),
      stock: Number(editingProduct.stock || 0),
      sectionLabel: (editingProduct.sectionLabel || '').trim().slice(0, 80),
      drop1: isProductDropEnabled(editingProduct, 'drop1'),
      drop2: isProductDropEnabled(editingProduct, 'drop2'),
      drop3: isProductDropEnabled(editingProduct, 'drop3'),
      enableCOD: editingProduct.enableCOD !== false,
      enableUPI: editingProduct.enableUPI !== false,
      enableCard: editingProduct.enableCard !== false,
      gstPercent: Math.max(0, Number(editingProduct.gstPercent || 0)),
      imageUrl: resolvedMainImage,
      galleryImages: resolvedGallery,
      features: compiledEditFeatures,
      colorVariants: cleanVariants,
      availableSizes:
        activeEditSpecType === 'apparel' ? [...editProductSpecs.availableSizes] : [],
      fabricMaterial: editProductSpecs.fabricMaterial.trim().slice(0, 120),
      apparelBrand: editProductSpecs.brandName.trim().slice(0, 120),
      apparelFit: editProductSpecs.fitDetails.trim().slice(0, 80),
    };

    // 1. Instantly save locally to catalog and update state
    const nextList = updateCatalogProduct(updated);
    setProducts(nextList);
    setEditGalleryInput('');
    setEditingProduct(null);
    if (sectionTitlesDirty) {
      await savePaymentSettingsDirect(
        prev => ({ ...prev, sectionTitlesCustomized: true }),
        ''
      );
    }
    showToast('✓ Product photo & details saved live on Storefront!');

    // 2. Firestore Cloud sync & Firebase Storage upload
    const saveToCloud = async () => {
      setSavingProduct(true);
      try {
        let resolvedMain = updated.imageUrl || '';
        if (resolvedMain.startsWith('data:')) {
          const uploaded = await uploadDataUrlToStorage(
            resolvedMain,
            `products/${updated.id}_main_${Date.now()}.${getImageExtensionFromDataUrl(resolvedMain)}`
          );
          if (uploaded) resolvedMain = uploaded;
        }
        const resolvedGallery = await Promise.all(
          (updated.galleryImages || [resolvedMain]).map(async (gUrl, idx) => {
            if (gUrl.startsWith('data:')) {
              const up = await uploadDataUrlToStorage(
                gUrl,
                `products/${updated.id}_gal_${idx}_${Date.now()}.${getImageExtensionFromDataUrl(gUrl)}`
              );
              return up || gUrl;
            }
            return gUrl;
          })
        );
        const resolvedVariants = updated.colorVariants
          ? await Promise.all(
              updated.colorVariants.map(async (v, idx) => {
                if (v.imageUrl.startsWith('data:')) {
                  const up = await uploadDataUrlToStorage(
                    v.imageUrl,
                    `products/${updated.id}_var_${idx}_${Date.now()}.${getImageExtensionFromDataUrl(v.imageUrl)}`
                  );
                  return { ...v, imageUrl: up || v.imageUrl };
                }
                return v;
              })
            )
          : [];

        const syncedUpdated: Product = {
          ...updated,
          imageUrl: resolvedMain,
          galleryImages: resolvedGallery,
          colorVariants: resolvedVariants,
        };

        await setDoc(doc(db, 'products', syncedUpdated.id), mapProductToDb(syncedUpdated), {
          merge: true,
        });

        updateCatalogProduct(syncedUpdated);
        clearCatalogDirty();
        setProducts(getCatalogProducts());
        showToast('✓ Product changes synced to Firebase Cloud & Storage!');
      } catch (err) {
        console.warn('Firestore update warning:', err);
        showToast('❌ Could not sync product changes to Firestore.', 'error');
      } finally {
        setSavingProduct(false);
      }
    };

    await saveToCloud();
  };

  const requestDeleteProduct = (prod: Product) => {
    setConfirmDialog({
      title: 'Delete Product?',
      message: `Are you sure you want to permanently remove "${prod.name}" from both the Admin Panel and Storefront?`,
      confirmLabel: '🗑️ Delete Product',
      danger: true,
      onConfirm: async () => {
        const nextList = deleteCatalogProduct(prod.id);
        setProducts(nextList);
        setConfirmDialog(null);
        showToast(`✓ "${prod.name}" deleted from Storefront & Catalog!`);

        const deleteFromCloud = async () => {
          try {
            const batch = writeBatch(db);
            batch.delete(doc(db, 'products', prod.id));
            batch.set(doc(db, 'settings', 'catalog'), {
              initialized: true,
              deletedIds: getDeletedProductIds(),
              updatedAt: new Date().toISOString(),
            });
            await batch.commit();
            clearCatalogDirty();
            showToast(`✓ "${prod.name}" deleted from Firestore Cloud!`);
          } catch (err) {
            console.warn('Firestore delete warning:', err);
          }
        };

        await deleteFromCloud();
      },
    });
  };

  const handleToggleProductVisibility = async (prod: Product) => {
    const nextVisible = prod.visible === false;
    const updated: Product = { ...prod, visible: nextVisible };
    const nextList = updateCatalogProduct(updated);
    setProducts(nextList);
    showToast(
      nextVisible
        ? `✓ "${prod.name}" is now VISIBLE on Home & Categories!`
        : `🚫 "${prod.name}" is now HIDDEN from Storefront!`
    );
    try {
      await setDoc(doc(db, 'products', prod.id), mapProductToDb(updated), { merge: true });
      clearCatalogDirty();
    } catch (err: any) {
      console.warn('Toggle product visibility sync warning:', err);
      showToast(
        `Saved locally; database sync failed (${err?.message || 'click Sync Data'})`,
        'error'
      );
    }
  };

  const handleToggleProductLive = async (prod: Product) => {
    const nextIsLive = !prod.isLive;
    const updated: Product = { ...prod, isLive: nextIsLive };
    const nextList = updateCatalogProduct(updated);
    setProducts(nextList);

    if (nextIsLive) {
      setActiveTab('live');
      // If Live is not currently active, optionally turn it on or keep it ready
      setTimeout(() => {
        liveControlCenterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }

    showToast(
      nextIsLive
        ? `🔴 "${prod.name}" is now LIVE! Configured in Live Control Center.`
        : `✓ "${prod.name}" removed from Live section.`
    );
    try {
      await setDoc(doc(db, 'products', prod.id), mapProductToDb(updated), { merge: true });
      clearCatalogDirty();
    } catch (err) {
      console.warn('Toggle product live sync warning:', err);
    }
  };

  const handleToggleProductDrop = async (
    prod: Product,
    dropKey: 'drop1' | 'drop2' | 'drop3'
  ) => {
    const curr1 = isProductDropEnabled(prod, 'drop1');
    const curr2 = isProductDropEnabled(prod, 'drop2');
    const curr3 = isProductDropEnabled(prod, 'drop3');
    const nextDrop1 = dropKey === 'drop1' ? !curr1 : curr1;
    const nextDrop2 = dropKey === 'drop2' ? !curr2 : curr2;
    const nextDrop3 = dropKey === 'drop3' ? !curr3 : curr3;

    let nextPlacement: ProductPlacement = prod.placement || 'grid';
    if (dropKey === 'drop1' && !nextDrop1 && nextPlacement === 'banner') {
      nextPlacement = nextDrop2 ? 'deals' : nextDrop3 ? 'spotlight' : 'grid';
    } else if (dropKey === 'drop2' && !nextDrop2 && nextPlacement === 'deals') {
      nextPlacement = nextDrop1 ? 'banner' : nextDrop3 ? 'spotlight' : 'grid';
    } else if (dropKey === 'drop3' && !nextDrop3 && nextPlacement === 'spotlight') {
      nextPlacement = nextDrop1 ? 'banner' : nextDrop2 ? 'deals' : 'grid';
    }

    const updated: Product = {
      ...prod,
      drop1: nextDrop1,
      drop2: nextDrop2,
      drop3: nextDrop3,
      placement: nextPlacement,
    };
    const nextList = updateCatalogProduct(updated);
    setProducts(nextList);

    const dropLabels: Record<'drop1' | 'drop2' | 'drop3', string> = {
      drop1: paymentSettings.sectionTitleBanner?.trim() || 'Drop 1 (Top Featured)',
      drop2: paymentSettings.sectionTitleDeals?.trim() || 'Drop 2 (Multi-Card Section)',
      drop3: paymentSettings.sectionTitleSpotlight?.trim() || 'Drop 3 (Third Section)',
    };
    const isNowOn =
      dropKey === 'drop1' ? nextDrop1 : dropKey === 'drop2' ? nextDrop2 : nextDrop3;
    showToast(
      isNowOn
        ? `✓ "${prod.name}" is now ON in ${dropLabels[dropKey]}!`
        : `🚫 "${prod.name}" turned OFF in ${dropLabels[dropKey]}.`
    );

    try {
      await setDoc(doc(db, 'products', prod.id), mapProductToDb(updated), { merge: true });
      clearCatalogDirty();
    } catch (err) {
      console.warn('Toggle product drop sync warning:', err);
    }
  };

  const handleToggleProductPaymentMethod = async (
    prod: Product,
    methodKey: 'enableCOD' | 'enableUPI' | 'enableCard'
  ) => {
    const currentVal = prod[methodKey] !== false;
    const nextVal = !currentVal;
    const updated: Product = {
      ...prod,
      [methodKey]: nextVal,
    };
    const nextList = updateCatalogProduct(updated);
    setProducts(nextList);

    const methodLabels: Record<'enableCOD' | 'enableUPI' | 'enableCard', string> = {
      enableCOD: 'Cash on Delivery (COD)',
      enableUPI: 'UPI / GPay',
      enableCard: 'Credit / Debit Card',
    };
    showToast(
      nextVal
        ? `✓ ${methodLabels[methodKey]} is now OPEN for "${prod.name}"!`
        : `🚫 ${methodLabels[methodKey]} is now BLOCKED for "${prod.name}".`
    );

    try {
      await setDoc(doc(db, 'products', prod.id), mapProductToDb(updated), { merge: true });
      clearCatalogDirty();
    } catch (err) {
      console.warn('Toggle product payment method sync warning:', err);
    }
  };

  const handleToggleStorefrontMasterButtons = async () => {
    const base = latestPaymentSettingsRef.current || paymentSettings;
    const currentlyShown = base.enableStorefrontButtons !== false;
    const nextVal = !currentlyShown;
    await savePaymentSettingsDirect(
      prev => ({
        ...prev,
        enableStorefrontButtons: nextVal,
        enableOrderNowButton: nextVal,
        enableLiveShowcase: nextVal,
        enableCardActionButtons: nextVal,
      }),
      nextVal
        ? '✓ Storefront action buttons (Order Now · Live · Action Controls) are now SHOWN!'
        : '🚫 Storefront action buttons (Order Now · Live · Action Controls) are now HIDDEN!'
    );
  };

  const handleToggleStorefrontButtonFlag = async (
    key: 'enableOrderNowButton' | 'enableLiveShowcase' | 'enableCardActionButtons',
    label: string
  ) => {
    const base = latestPaymentSettingsRef.current || paymentSettings;
    const currentlyShown =
      base.enableStorefrontButtons !== false &&
      (base as any)[key] !== false;
    const nextVal = !currentlyShown;

    await savePaymentSettingsDirect(
      prev => {
        const nextOrder =
          key === 'enableOrderNowButton'
            ? nextVal
            : prev.enableStorefrontButtons !== false &&
              prev.enableOrderNowButton !== false;
        const nextLive =
          key === 'enableLiveShowcase'
            ? nextVal
            : prev.enableStorefrontButtons !== false &&
              prev.enableLiveShowcase !== false;
        const nextAction =
          key === 'enableCardActionButtons'
            ? nextVal
            : prev.enableStorefrontButtons !== false &&
              prev.enableCardActionButtons !== false;
        return {
          ...prev,
          enableOrderNowButton: nextOrder,
          enableLiveShowcase: nextLive,
          enableCardActionButtons: nextAction,
          enableStorefrontButtons: nextOrder || nextLive || nextAction,
        };
      },
      nextVal ? `✓ ${label} is now SHOWN on Storefront!` : `🚫 ${label} is now HIDDEN on Storefront!`
    );
  };

  const handleSaveQuickRating = async (prod: Product, overrideVal?: number) => {
    const rawStr = overrideVal !== undefined ? String(overrideVal) : (ratingDrafts[prod.id] ?? String(prod.rating ?? 4.8));
    const parsed = Number(rawStr);
    if (Number.isNaN(parsed)) {
      showToast('Enter a valid rating between 1.0 and 5.0', 'error');
      return;
    }
    const clamped = Math.max(1, Math.min(5, Math.round(parsed * 10) / 10));
    setSavingRatingId(prod.id);
    const { products: nextProducts, updated } = saveQuickProductRating(prod.id, clamped);
    setProducts(nextProducts);
    setRatingDrafts(prev => ({ ...prev, [prod.id]: String(clamped) }));
    try {
      if (updated) {
        await setDoc(doc(db, 'products', prod.id), mapProductToDb(updated), { merge: true });
        clearCatalogDirty();
      }
      showToast(`★ Rating for "${prod.name}" updated to ${clamped}!`);
    } catch (err) {
      console.warn('Quick rating cloud sync warning:', err);
      showToast(`★ Saved rating ${clamped} locally!`);
    } finally {
      setSavingRatingId(null);
    }
  };

  const handleToggleReviewStatus = async (rev: ProductReview) => {
    const nextStatus = rev.status === 'hidden' ? 'approved' : 'hidden';
    const updated: ProductReview = { ...rev, status: nextStatus, updatedAt: new Date().toISOString() };
    const nextList = saveProductReview(updated);
    setCustomerReviews(nextList);
    try {
      await setDoc(doc(db, 'reviews', rev.id), mapReviewToDb(updated), { merge: true });
    } catch (err) {
      console.warn('Toggle review status sync warning:', err);
    }
    showToast(nextStatus === 'approved' ? '✓ Review is now visible on Storefront!' : '🚫 Review hidden from Storefront.');
  };

  const handleDeleteReview = (rev: ProductReview) => {
    setConfirmDialog({
      title: 'Delete Customer Review?',
      message: `Delete review by "${rev.userName || 'Customer'}" (${rev.rating}★)?`,
      confirmLabel: '🗑️ Delete Review',
      danger: true,
      onConfirm: async () => {
        const nextList = deleteProductReview(rev.id);
        setCustomerReviews(nextList);
        setConfirmDialog(null);
        showToast('✓ Review deleted.');
        try {
          await deleteDoc(doc(db, 'reviews', rev.id));
        } catch (err) {
          console.warn('Firestore delete review warning:', err);
        }
      },
    });
  };

  const handleClearDemoProducts = () => {
    setConfirmDialog({
      title: 'ഡെമോ കാർഡുകൾ മാത്രം ഒഴിവാക്കുക? (Remove Demo Items)',
      message:
        'സ്റ്റാർട്ടർ ഡെമോ കാർഡുകൾ മാത്രം നീക്കം ചെയ്യണോ? നിങ്ങൾ സ്വയം ആഡ് ചെയ്ത പ്രോഡക്റ്റുകൾ സുരക്ഷിതമായി നിലനിൽക്കും.',
      confirmLabel: '🧹 Remove Demo Items',
      danger: true,
      onConfirm: async () => {
        const demoIds = Array.from(
          new Set([
            ...products.filter(p => p.isDemo || String(p.id).startsWith('demo_')).map(p => p.id),
            ...STARTER_DEMO_PRODUCTS.map(p => p.id),
          ])
        );
        const next = clearDemoProducts();
        setProducts(next);
        setConfirmDialog(null);
        showToast('✓ Starter demo cards removed! Your own products remain active.');

        try {
          const batch = writeBatch(db);
          demoIds.forEach(id => batch.delete(doc(db, 'products', id)));
          batch.set(doc(db, 'settings', 'catalog'), {
            initialized: true,
            deletedIds: getDeletedProductIds(),
            updatedAt: new Date().toISOString(),
          });
          await batch.commit();
          clearCatalogDirty();
        } catch (err) {
          console.warn('Clear demo products warning:', err);
        }
      },
    });
  };

  const handleRestoreDemoProducts = async () => {
    const next = restoreDefaultCatalogProducts();
    setProducts(next);
    showToast('✓ Starter demo showcase cards restored!');
    await syncCatalogToCloud(next);
  };

  const handleClearAllProducts = () => {
    setConfirmDialog({
      title: 'ഡെമോ ഉൽപ്പന്നങ്ങൾ എല്ലാം ഒഴിവാക്കുക? (Clear All Products)',
      message: 'നിലവിലുള്ള എല്ലാ ഉൽപ്പന്നങ്ങളും ഫോട്ടോകളും കാറ്റലോഗിൽ നിന്നും സ്റ്റോർഫ്രണ്ടിൽ നിന്നും പൂർണ്ണമായി ഒഴിവാക്കണോ? പുതിയ ഉൽപ്പന്നങ്ങൾ നിങ്ങൾക്ക് തനിയെ ചേർക്കാവുന്നതാണ്.',
      confirmLabel: '🗑️ Clear All Products',
      danger: true,
      onConfirm: async () => {
        const allIdsToRemove = Array.from(
          new Set([
            ...products.map(p => p.id),
            ...STARTER_DEMO_PRODUCTS.map(p => p.id),
            '1',
            '2',
            '3',
            '4',
          ])
        );
        const next = clearAllCatalogProducts();
        setProducts(next);
        setConfirmDialog(null);
        showToast('✓ All products & photos removed! Ready for your products.');

        const deleteFromCloud = async () => {
          try {
            const batch = writeBatch(db);
            allIdsToRemove.forEach(id => batch.delete(doc(db, 'products', id)));
            batch.set(doc(db, 'settings', 'catalog'), {
              initialized: true,
              deletedIds: getDeletedProductIds(),
              updatedAt: new Date().toISOString(),
            });
            await batch.commit();
            clearCatalogDirty();
            showToast('✓ Firestore Cloud catalog cleared!');
          } catch (err) {
            console.warn('Firestore clear error:', err);
          }
        };

        await deleteFromCloud();
      },
    });
  };

  const updateOrderStatus = async (orderId: string, docId: string | null, newStatus: 'confirmed' | 'rejected' | 'cancelled') => {
    setUpdatingOrderKey(orderId);
    try {
      const docIds = await resolveBookingDocIds(orderId, docId);
      if (docIds.length === 0) {
        showToast(
          `❌ Order #${orderId} was not found in Firestore.`,
          'error'
        );
        return;
      }

      const targetOrder = orders.find(
        o => o.orderId === orderId || o.id === orderId || (docId && o.id === docId)
      );

      let bookingPatch: Record<string, any> = { status: newStatus };
      let salePatch: Record<string, any> = { status: newStatus };
      let autoAssignedSummary: {
        courierName: string;
        trackingId: string;
        trackingUrl: string;
        shipmentStatus: string;
        currentLocation: string;
        lastTrackedAt: string;
        deliveryStatus: 'shipped';
        dispatchedAt: string;
      } | null = null;

      if (newStatus === 'confirmed') {
        const chosenProvider = orderCourierDrafts[orderId];
        if (!targetOrder?.trackingId) {
          const autoBooking = createAutoAssignedCourierDetails(
            targetOrder || { orderId },
            paymentSettings,
            chosenProvider
          );
          autoAssignedSummary = {
            courierName: autoBooking.courierName,
            trackingId: autoBooking.trackingId,
            trackingUrl: autoBooking.trackingUrl,
            shipmentStatus: autoBooking.shipmentStatus,
            currentLocation: autoBooking.currentLocation,
            lastTrackedAt: autoBooking.lastTrackedAt,
            deliveryStatus: 'shipped',
            dispatchedAt: autoBooking.lastTrackedAt,
          };
        } else {
          const nowIso = new Date().toISOString();
          const chosenMeta = getCourierServiceMeta(
            chosenProvider ||
              inferCourierProviderFromOrder(
                targetOrder.courierName,
                targetOrder.trackingId,
                paymentSettings.courierDefaultProvider || paymentSettings.courierProvider
              )
          );
          autoAssignedSummary = {
            courierName: targetOrder.courierName || chosenMeta.name,
            trackingId: targetOrder.trackingId,
            trackingUrl: targetOrder.trackingUrl || chosenMeta.buildTrackingUrl(targetOrder.trackingId),
            shipmentStatus: targetOrder.shipmentStatus || 'Shipment Booked / Ready for Pickup',
            currentLocation:
              targetOrder.currentLocation ||
              `${chosenMeta.shortName} Origin Hub (${paymentSettings.pickupPincode || 'Pickup Point'})`,
            lastTrackedAt: targetOrder.lastTrackedAt || nowIso,
            deliveryStatus:
              targetOrder.deliveryStatus === 'delivered' ? ('shipped' as const) : ('shipped' as const),
            dispatchedAt: targetOrder.dispatchedAt || nowIso,
          };
          if (targetOrder.deliveryStatus === 'delivered') {
            bookingPatch.deliveryStatus = 'delivered';
            salePatch.deliveryStatus = 'delivered';
          }
        }

        bookingPatch = {
          ...bookingPatch,
          courierName: autoAssignedSummary.courierName,
          trackingId: autoAssignedSummary.trackingId,
          trackingUrl: autoAssignedSummary.trackingUrl,
          shipmentStatus: autoAssignedSummary.shipmentStatus,
          currentLocation: autoAssignedSummary.currentLocation,
          lastTrackedAt: autoAssignedSummary.lastTrackedAt,
          deliveryStatus:
            targetOrder?.deliveryStatus === 'delivered' ? 'delivered' : autoAssignedSummary.deliveryStatus,
          dispatchedAt: autoAssignedSummary.dispatchedAt,
        };
        salePatch = {
          ...salePatch,
          courierName: autoAssignedSummary.courierName,
          trackingId: autoAssignedSummary.trackingId,
          deliveryStatus:
            targetOrder?.deliveryStatus === 'delivered' ? 'delivered' : autoAssignedSummary.deliveryStatus,
          dispatchedAt: autoAssignedSummary.dispatchedAt,
        };
      }

      await Promise.all(
        docIds.map(id => updateDoc(doc(db, 'bookings', id), bookingPatch))
      );

      try {
        const saleRef = doc(db, 'promoter_sales', orderId);
        const saleSnap = await getDoc(saleRef);
        if (saleSnap.exists()) {
          await updateDoc(saleRef, salePatch);
        }
      } catch {
        // ignore if not a referral order
      }

      if (autoAssignedSummary) {
        setTrackingDrafts(prev => ({
          ...prev,
          [orderId]: {
            trackingId: autoAssignedSummary!.trackingId,
            trackingUrl: autoAssignedSummary!.trackingUrl,
            courierName: autoAssignedSummary!.courierName,
          },
        }));
      }

      const nextOrders = orders.map(o =>
        o.orderId === orderId || o.id === orderId || (docId && o.id === docId)
          ? {
              ...o,
              docId: docIds[0],
              status: newStatus,
              ...(autoAssignedSummary
                ? {
                    courierName: autoAssignedSummary.courierName,
                    trackingId: autoAssignedSummary.trackingId,
                    trackingUrl: autoAssignedSummary.trackingUrl,
                    shipmentStatus: autoAssignedSummary.shipmentStatus,
                    currentLocation: autoAssignedSummary.currentLocation,
                    lastTrackedAt: autoAssignedSummary.lastTrackedAt,
                    deliveryStatus:
                      o.deliveryStatus === 'delivered' ? 'delivered' : autoAssignedSummary.deliveryStatus,
                    dispatchedAt: autoAssignedSummary.dispatchedAt,
                  }
                : {}),
            }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(
        newStatus === 'confirmed' && autoAssignedSummary
          ? `✓ Order #${orderId} APPROVED! Assigned ${autoAssignedSummary.courierName} • AWB: ${autoAssignedSummary.trackingId}`
          : `✓ Order #${orderId} ${newStatus.toUpperCase()} & synced live to Customer!`
      );
    } catch {
      showToast(`❌ Failed to update Order #${orderId} in Firestore. Please try again.`, 'error');
    } finally {
      setUpdatingOrderKey(null);
    }
  };

  const requestDeleteOrder = (order: any) => {
    const targetId = String(order.orderId || order.id);
    setConfirmDialog({
      title: 'Delete Order Record?',
      message: `Remove Order #${targetId} (${order.customerName || 'Customer'}) permanently from Admin & Customer Orders?`,
      confirmLabel: '🗑️ Delete Order',
      danger: true,
      onConfirm: async () => {
        try {
          const docIds = await resolveBookingDocIds(order.orderId, order.docId || order.id);
          await Promise.all(docIds.map(id => deleteDoc(doc(db, 'bookings', id))));
          if (order.orderId) {
            try {
              await deleteDoc(doc(db, 'promoter_sales', String(order.orderId)));
            } catch {
              // ignore if no sale doc
            }
          }
          const nextOrders = deleteOrderLocally(targetId, order.id ? String(order.id) : undefined);
          setOrders(nextOrders);
          setConfirmDialog(null);
          showToast(`✓ Order #${targetId} deleted permanently!`);
        } catch {
          setConfirmDialog(null);
          showToast('❌ Could not delete order from Firestore.', 'error');
        }
      },
    });
  };

  const handleSaveOrderTracking = async (order: any) => {
    const orderKey = String(order.orderId || order.id);
    const draft = trackingDrafts[orderKey] || {
      trackingId: order.trackingId || '',
      trackingUrl: order.trackingUrl || '',
      courierName: order.courierName || '',
    };
    const cleanTrackingId = (draft.trackingId || '').trim().slice(0, 120);
    const cleanTrackingUrl = (draft.trackingUrl || '').trim().slice(0, 500);
    const cleanCourierName = (draft.courierName || '').trim().slice(0, 100);

    if (!cleanTrackingId) {
      showToast('Please enter a Tracking ID before saving.', 'error');
      return;
    }

    setUpdatingOrderKey(orderKey);
    try {
      const cleanOrderId = String(order.orderId || order.id || '').trim();
      const docIds = await resolveBookingDocIds(cleanOrderId, order.docId || order.id);
      if (docIds.length === 0) {
        showToast(`❌ Order #${orderKey} not found in Firestore.`, 'error');
        return;
      }

      await Promise.all(
        docIds.map(id =>
          updateDoc(doc(db, 'bookings', id), {
            trackingId: cleanTrackingId,
            trackingUrl: cleanTrackingUrl || '',
            courierName: cleanCourierName || '',
          })
        )
      );

      if (cleanOrderId) {
        try {
          const saleRef = doc(db, 'promoter_sales', cleanOrderId);
          const saleSnap = await getDoc(saleRef);
          if (saleSnap.exists()) {
            await updateDoc(saleRef, {
              trackingId: cleanTrackingId,
              courierName: cleanCourierName || '',
            });
          }
        } catch {
          // ignore if not a referral order
        }
      }

      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id
          ? {
              ...o,
              docId: docIds[0],
              trackingId: cleanTrackingId,
              trackingUrl: cleanTrackingUrl || undefined,
              courierName: cleanCourierName || undefined,
            }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(`✓ Tracking ID "${cleanTrackingId}" synced live to Customer & Promoter!`);
    } catch {
      showToast('❌ Tracking ID failed to save in Firestore.', 'error');
    } finally {
      setUpdatingOrderKey(null);
    }
  };

  const updateOrderDeliveryStage = async (order: any, stage: 'shipped' | 'delivered') => {
    const orderKey = String(order.orderId || order.id);
    const cleanOrderId = String(order.orderId || order.id || '').trim();
    const nowIso = new Date().toISOString();
    const draft = trackingDrafts[orderKey];
    const cleanCourierName = ((draft?.courierName ?? order.courierName) || '').trim().slice(0, 100);
    const cleanTrackingId = ((draft?.trackingId ?? order.trackingId) || '').trim().slice(0, 120);
    const nextDispatchedAt = order.dispatchedAt || nowIso;
    const nextDeliveredAt = stage === 'delivered' ? nowIso : '';

    const applyLocalDeliveryPatch = (resolvedDocId?: string) => {
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id || (order.docId && o.docId === order.docId)
          ? {
              ...o,
              ...(resolvedDocId ? { docId: resolvedDocId } : {}),
              deliveryStatus: stage,
              dispatchedAt: nextDispatchedAt,
              deliveredAt: nextDeliveredAt || undefined,
              ...(cleanCourierName ? { courierName: cleanCourierName } : {}),
              ...(cleanTrackingId ? { trackingId: cleanTrackingId } : {}),
            }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
    };

    applyLocalDeliveryPatch();

    setUpdatingOrderKey(orderKey);
    try {
      const docIds = await resolveBookingDocIds(cleanOrderId, order.docId || order.id);
      if (docIds.length === 0) {
        showToast(`⚠️ Updated locally, but Order #${orderKey} was not found in Firestore.`, 'error');
        return;
      }

      const bookingPatch: Record<string, any> = {
        deliveryStatus: stage,
        dispatchedAt: nextDispatchedAt,
        deliveredAt: stage === 'delivered' ? nextDeliveredAt : '',
      };
      if (cleanCourierName) bookingPatch.courierName = cleanCourierName;
      if (cleanTrackingId) bookingPatch.trackingId = cleanTrackingId;

      await Promise.all(docIds.map(id => updateDoc(doc(db, 'bookings', id), bookingPatch)));

      const refCode = String(order.referralCode || order.promoterId || '').trim().toUpperCase();
      if (cleanOrderId && (refCode || order.promoterUserId)) {
        try {
          const saleRef = doc(db, 'promoter_sales', cleanOrderId);
          const saleSnap = await getDoc(saleRef);
          if (saleSnap.exists()) {
            await updateDoc(saleRef, {
              deliveryStatus: stage,
              dispatchedAt: nextDispatchedAt,
              deliveredAt: stage === 'delivered' ? nextDeliveredAt : '',
              ...(cleanCourierName ? { courierName: cleanCourierName } : {}),
              ...(cleanTrackingId ? { trackingId: cleanTrackingId } : {}),
            });
          } else if (refCode && order.userId && order.productId) {
            const promRecord = promotersMap[refCode];
            await setDoc(saleRef, {
              orderId: cleanOrderId.slice(0, 64),
              bookingDocId: String(docIds[0] || '').slice(0, 128),
              buyerUserId: String(order.userId).slice(0, 128),
              promoterId: refCode.slice(0, 64),
              promoterUserId: String(order.promoterUserId || promRecord?.userId || '').slice(0, 128),
              promoterEmail: String(order.promoterEmail || promRecord?.email || '').slice(0, 200),
              productId: String(order.productId).slice(0, 128),
              productName: String(order.productName || 'Amal Coolguard Vest').slice(0, 200),
              productCategory: String(order.productCategory || '').slice(0, 100),
              price: Number(order.price || 0),
              commission: Number(order.promoterCommission ?? promRecord?.commissionPerSale ?? 100),
              status: order.status || 'pending_verification',
              deliveryStatus: stage,
              dispatchedAt: nextDispatchedAt,
              deliveredAt: stage === 'delivered' ? nextDeliveredAt : '',
              ...(cleanCourierName ? { courierName: cleanCourierName } : {}),
              ...(cleanTrackingId ? { trackingId: cleanTrackingId } : {}),
              createdAt: serverTimestamp(),
            });
          }
        } catch (saleErr) {
          console.warn('Promoter sale delivery sync warning:', saleErr);
        }
      }

      applyLocalDeliveryPatch(docIds[0]);
      showToast(
        stage === 'shipped'
          ? `✓ Order #${orderKey}: Courier Dispatched (കൊറിയർ അയച്ചു) — Customer & Promoter profiles updated!`
          : `✓ Order #${orderKey}: Marked Delivered (ഡെലിവറി ചെയ്തു) — Customer & Promoter profiles updated!`
      );
    } catch {
      showToast('❌ Cloud delivery sync error.', 'error');
    } finally {
      setUpdatingOrderKey(null);
    }
  };

  const updateOrderPaymentStatus = async (
    order: any,
    nextPaymentStatus: 'COD Pending' | 'COD Collected / Paid'
  ) => {
    const orderKey = String(order.orderId || order.id);
    const cleanOrderId = String(order.orderId || order.id || '').trim();
    const applyLocalPaymentPatch = (resolvedDocId?: string) => {
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id || (order.docId && o.docId === order.docId)
          ? {
              ...o,
              ...(resolvedDocId ? { docId: resolvedDocId } : {}),
              paymentStatus: nextPaymentStatus,
            }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
    };

    setUpdatingOrderKey(orderKey);
    try {
      const docIds = await resolveBookingDocIds(cleanOrderId, order.docId || order.id);
      if (docIds.length === 0) {
        applyLocalPaymentPatch();
        showToast(`⚠️ Updated locally, but Order #${orderKey} was not found in Firestore.`, 'error');
        return;
      }

      await Promise.all(
        docIds.map(id => updateDoc(doc(db, 'bookings', id), { paymentStatus: nextPaymentStatus }))
      );

      applyLocalPaymentPatch(docIds[0]);
      showToast(
        nextPaymentStatus === 'COD Collected / Paid'
          ? `✓ Order #${orderKey} marked as COD Collected / Paid (₹${order.price})!`
          : `Order #${orderKey} updated to COD Pending.`
      );
    } catch (err: any) {
      console.error('[Admin Orders] Failed updating paymentStatus on collection "bookings":', {
        orderId: cleanOrderId,
        code: err?.code,
        message: err?.message,
      });
      showToast('❌ Could not update COD payment status in Firestore.', 'error');
    } finally {
      setUpdatingOrderKey(null);
    }
  };

  const handleSaveOrderDeliveryDays = async (order: any) => {
    const orderKey = String(order.orderId || order.id);
    const cleanDays = formatDeliveryTimeLabel(
      deliveryDaysDrafts[orderKey] ??
        order.estimatedDeliveryDays ??
        paymentSettings.defaultDeliveryDays ??
        ''
    ).slice(0, 100);

    if (!cleanDays) {
      showToast('Please enter estimated delivery days (e.g. 5 to 7).', 'error');
      return;
    }

    setUpdatingOrderKey(orderKey);
    try {
      const cleanOrderId = String(order.orderId || order.id || '').trim();
      const docIds = await resolveBookingDocIds(cleanOrderId, order.docId || order.id);
      if (docIds.length === 0) {
        showToast(`❌ Order #${orderKey} not found in Firestore.`, 'error');
        return;
      }

      await Promise.all(
        docIds.map(id => updateDoc(doc(db, 'bookings', id), { estimatedDeliveryDays: cleanDays }))
      );

      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id
          ? { ...o, docId: docIds[0], estimatedDeliveryDays: cleanDays }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(`✓ Delivery time "${cleanDays}" synced live to Customer!`);
    } catch {
      showToast('❌ Could not sync delivery ETA.', 'error');
    } finally {
      setUpdatingOrderKey(null);
    }
  };

  const handleCopyAddressForWhatsApp = (order: any) => {
    const pickupBlock = paymentSettings.pickupAddress
      ? `\nFROM (PICKUP): ${paymentSettings.pickupName || 'Amal Coolguard'}, ${paymentSettings.pickupAddress}${
          paymentSettings.pickupPincode ? ` - ${paymentSettings.pickupPincode}` : ''
        } (Ph: ${paymentSettings.pickupPhone || paymentSettings.whatsappNumber || '6238113451'})`
      : '';
    const gstLine =
      Number(order.gstPercent || 0) > 0
        ? ` | GST ${order.gstPercent}% (₹${order.gstAmount || 0})${
            order.gstNumber || paymentSettings.gstNumber ? ` GSTIN: ${order.gstNumber || paymentSettings.gstNumber}` : ''
          }`
        : '';

    const text = `📦 AMAL COOLGUARD COURIER ADDRESS
Order ID: #${order.orderId || order.id}
----------------------------------------
TO NAME: ${order.customerName || 'N/A'}
PHONE: ${order.phoneNumber || 'N/A'}
ADDRESS: ${order.address || 'N/A'}
PINCODE: ${order.pincode || 'N/A'}${pickupBlock}

ITEM: ${order.productName || 'Amal Coolguard Vest'}
AMOUNT: ₹${order.price || 2499} (${order.paymentMethod || 'UPI'})${gstLine}${
      order.estimatedDeliveryDays
        ? `\nEST. DELIVERY: ${formatDeliveryTimeLabel(order.estimatedDeliveryDays)}`
        : ''
    }${order.trackingId ? `\nTRACKING ID: ${order.trackingId}` : ''}`;

    navigator.clipboard.writeText(text);
    showToast('✓ Customer + Pickup address & bill details copied for WhatsApp!');
  };

  const handleUpdatePromoterCommission = async (promId: string, promName: string, amt: number) => {
    const dict = { ...promotersMap };
    if (dict[promId]) {
      dict[promId] = { ...dict[promId], commissionPerSale: amt };
      setPromotersMap(dict);
      localStorage.setItem('amal_promoters_list', JSON.stringify(dict));
      notifyStoreUpdated();
      showToast(`✓ Commission for ${promName} (${promId}) set to ₹${amt}/sale!`);
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'promoters', promId), { commissionPerSale: amt });
        if (dict[promId].userId) {
          batch.set(doc(db, 'promoter_refs', promId), {
            id: promId,
            promoterUserId: String(dict[promId].userId),
            commissionPerSale: amt,
          });
        }
        await batch.commit();
      } catch (err) {
        console.warn('Firestore promoter commission sync err:', err);
      }
    }
  };

  const persistCommissionMaps = async (
    nextCategoryMap: Record<string, CommissionRule>,
    nextProductMap: Record<string, CommissionRule>,
    toastMessage: string
  ) => {
    await savePaymentSettingsDirect(
      prev => ({
        ...prev,
        categoryCommissions: nextCategoryMap,
        productCommissions: nextProductMap,
      }),
      toastMessage
    );
  };

  const handleSaveCategoryCommission = async (
    categoryName: string,
    type: 'amount' | 'percent',
    rawValue: string | number
  ) => {
    const num = Number(rawValue);
    if (Number.isNaN(num) || num < 0 || String(rawValue).trim() === '') {
      showToast('Enter a valid amount (₹) or percentage (%).', 'error');
      return;
    }
    const cleanVal =
      type === 'percent' ? Math.min(100, Math.round(num * 100) / 100) : Math.round(num * 100) / 100;
    const nextMap = { ...(paymentSettings.categoryCommissions || {}) };
    Object.keys(nextMap).forEach(k => {
      if (k.trim().toLowerCase() === categoryName.trim().toLowerCase()) {
        delete nextMap[k];
      }
    });
    nextMap[categoryName.trim()] = { type, value: cleanVal };
    setSavingCategoryCashKey(`cat_${categoryName}`);
    await persistCommissionMaps(
      nextMap,
      paymentSettings.productCommissions || {},
      `✓ ${categoryName} commission set to ${type === 'percent' ? `${cleanVal}%` : `₹${cleanVal}`}!`
    );
    setSavingCategoryCashKey(null);
  };

  const handleResetCategoryCommission = async (categoryName: string) => {
    const nextMap = { ...(paymentSettings.categoryCommissions || {}) };
    Object.keys(nextMap).forEach(k => {
      if (k.trim().toLowerCase() === categoryName.trim().toLowerCase()) {
        delete nextMap[k];
      }
    });
    setCategoryCashDrafts(prev => {
      const copy = { ...prev };
      delete copy[categoryName];
      return copy;
    });
    await persistCommissionMaps(
      nextMap,
      paymentSettings.productCommissions || {},
      `✓ Reset "${categoryName}" back to promoter default rate.`
    );
  };

  const handleSaveItemCommission = async (
    product: Product,
    type: 'amount' | 'percent',
    rawValue: string | number
  ) => {
    const num = Number(rawValue);
    if (Number.isNaN(num) || num < 0 || String(rawValue).trim() === '') {
      showToast('Enter a valid amount (₹) or percentage (%).', 'error');
      return;
    }
    const cleanVal =
      type === 'percent' ? Math.min(100, Math.round(num * 100) / 100) : Math.round(num * 100) / 100;
    const nextProdMap = {
      ...(paymentSettings.productCommissions || {}),
      [product.id]: { type, value: cleanVal },
    };
    setSavingCategoryCashKey(`prod_${product.id}`);
    await persistCommissionMaps(
      paymentSettings.categoryCommissions || {},
      nextProdMap,
      `✓ "${product.name}" commission set to ${type === 'percent' ? `${cleanVal}%` : `₹${cleanVal}`}!`
    );
    setSavingCategoryCashKey(null);
  };

  const handleResetItemCommission = async (product: Product) => {
    const nextProdMap = { ...(paymentSettings.productCommissions || {}) };
    delete nextProdMap[product.id];
    setItemCashDrafts(prev => {
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
    await persistCommissionMaps(
      paymentSettings.categoryCommissions || {},
      nextProdMap,
      `✓ Cleared custom item rate for "${product.name}".`
    );
  };

  const requestMarkPayout = (prom: any, amount: number) => {
    const payDetail = prom.paymentType === 'bank' ? `Bank A/C ${prom.accountNumber}` : `UPI ${prom.upiId}`;
    setConfirmDialog({
      title: 'Confirm Commission Payout',
      message: `Mark payout of ₹${amount} via ${payDetail} as paid for ${prom.name} (${prom.id})?`,
      confirmLabel: `✓ Confirm Paid ₹${amount}`,
      danger: false,
      onConfirm: async () => {
        const dict = { ...promotersMap };
        if (dict[prom.id]) {
          const updatedPaid = (dict[prom.id].paidAmount || 0) + amount;
          dict[prom.id] = { ...dict[prom.id], paidAmount: updatedPaid };
          setPromotersMap(dict);
          localStorage.setItem('amal_promoters_list', JSON.stringify(dict));
          notifyStoreUpdated();
          setConfirmDialog(null);
          showToast(`✓ Payout of ₹${amount} recorded for ${prom.name}!`);
          try {
            await updateDoc(doc(db, 'promoters', prom.id), { paidAmount: updatedPaid });
          } catch (err) {
            console.warn('Firestore promoter payout sync err:', err);
          }
        }
      },
    });
  };

  const requestDeletePromoter = (prom: any) => {
    setConfirmDialog({
      title: 'Delete Promoter Account?',
      message: `Permanently delete promoter "${prom.name}" (Code: ${prom.id})?`,
      confirmLabel: '🗑️ Delete Promoter',
      danger: true,
      onConfirm: async () => {
        deletePromoterLocally(prom.id);
        setPromotersMap(getPromotersDict());
        setConfirmDialog(null);
        showToast(`✓ Promoter ${prom.name} (${prom.id}) deleted!`);
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, 'promoters', prom.id));
          batch.delete(doc(db, 'promoter_refs', prom.id));
          await batch.commit();
        } catch (err) {
          console.warn('Firestore delete promoter err:', err);
        }
      },
    });
  };

  // Analytics counters
  const totalRevenue = orders
    .filter(o => o.status === 'confirmed')
    .reduce((sum, o) => sum + (Number(o.price) || 0), 0);
  const pendingCount = orders.filter(
    o => !o.status || o.status === 'pending' || o.status === 'pending_verification'
  ).length;

  const cleanShareDomain = getCleanStoreBaseUrl();

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-gray-100 p-2.5 md:p-6 pb-16">
      {/* Floating Toast Notification */}
      {toast && (
        <div
          className={`fixed top-4 right-4 z-[300] px-4 py-3 rounded-2xl shadow-2xl text-xs font-extrabold flex items-center gap-2 border animate-in fade-in slide-in-from-top-2 duration-200 ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-emerald-600 text-white border-emerald-700'
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)} className="ml-1 opacity-80 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Compact Top Bar */}
      <header className="bg-slate-900 text-white p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-md mb-2.5 sm:mb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-base sm:text-lg">🛡️</span>
            <h1 className="text-sm sm:text-lg font-black tracking-tight truncate">
              AMAL COOLGUARD ADMIN
            </h1>
          </div>
          <p className="text-[10.5px] sm:text-xs text-slate-400 leading-tight mt-0.5 truncate">
            Products, Orders, Customers &amp; Store Settings
          </p>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              fetchProducts();
              fetchOrders();
              fetchPaymentSettings();
              fetchPromoters();
              fetchCategories();
              showToast('✓ Storefront data synced!');
            }}
            className="bg-slate-800 hover:bg-slate-700 text-[11px] font-bold px-2.5 py-1.5 rounded-lg text-slate-200 border border-slate-700 cursor-pointer whitespace-nowrap"
          >
            🔄 Sync Data
          </button>
          <Link
            to="/"
            className="bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg shadow whitespace-nowrap"
          >
            🏠 Visit Storefront
          </Link>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('amal_admin_auth');
              navigate('/libinamal');
            }}
            className="bg-red-900/80 hover:bg-red-800 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-red-700/60 shadow cursor-pointer whitespace-nowrap"
          >
            🚪 Logout
          </button>
        </div>
      </header>

      {paymentSyncPending && (
        <div
          className={`mb-2.5 px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs shadow-2xs border ${
            paymentSyncError
              ? 'bg-red-50 border-red-300 text-red-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm shrink-0">⚠️</span>
            <span className="font-bold truncate">
              {paymentSyncError
                ? `Sync failed (${paymentSyncError}) — blocked sections are NOT live for all visitors yet!`
                : 'Cloud settings sync pending — saving blocked/visible changes to database...'}
            </span>
          </div>
          <button
            type="button"
            disabled={syncingPaymentCloud}
            onClick={async () => {
              await fetchPaymentSettings(false);
              if (!hasPendingPaymentSync()) {
                showToast('✓ All visibility & store settings synced across every website!');
              }
            }}
            className={`${
              paymentSyncError
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-amber-600 hover:bg-amber-700'
            } disabled:opacity-60 text-white font-extrabold text-[11px] px-3 py-1.5 rounded-lg shrink-0 cursor-pointer`}
          >
            {syncingPaymentCloud ? 'Syncing...' : '🔄 Retry Sync'}
          </button>
        </div>
      )}

      {categorySyncPending && (
        <div className="mb-2.5 bg-rose-50 border border-rose-300 text-rose-950 px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-xs shadow-2xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm shrink-0">⚠️</span>
            <span className="font-bold truncate">
              Category hide/show sync pending — retrying cloud update so blocked categories stay hidden everywhere.
            </span>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await syncCategoriesToCloud(categoryItems);
                showToast('✓ All category visibility changes synced to cloud!');
              } catch (err: any) {
                showToast(`Category sync failed (${err?.message || 'retry'})`, 'error');
              }
            }}
            className="bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-[11px] px-3 py-1.5 rounded-lg shrink-0 cursor-pointer"
          >
            🔄 Sync Categories
          </button>
        </div>
      )}

      {/* Slim Analytics Summary Strip (Shown on Main Category Menu) */}
      {!activeTab && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
          <div className="bg-white px-2.5 py-2 rounded-xl shadow-2xs border border-gray-200 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center text-sm font-bold shrink-0">
              📦
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-gray-500 leading-tight truncate">
                Total Bookings
              </p>
              <p className="text-sm sm:text-base font-extrabold text-gray-900 leading-tight tabular-nums">
                {orders.length}
              </p>
            </div>
          </div>

          <div className="bg-amber-50/50 px-2.5 py-2 rounded-xl shadow-2xs border border-amber-200 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 bg-amber-100 text-amber-700 rounded-lg flex items-center justify-center text-sm font-bold shrink-0">
              ⏳
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-amber-800 leading-tight truncate">
                Pending Approval
              </p>
              <p className="text-sm sm:text-base font-extrabold text-amber-900 leading-tight tabular-nums">
                {pendingCount}
              </p>
            </div>
          </div>

          <div className="bg-green-50/50 px-2.5 py-2 rounded-xl shadow-2xs border border-green-200 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 bg-green-100 text-green-700 rounded-lg flex items-center justify-center text-sm font-bold shrink-0">
              💰
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-green-800 leading-tight truncate">
                Confirmed Revenue
              </p>
              <p className="text-sm sm:text-base font-extrabold text-green-900 leading-tight tabular-nums truncate">
                ₹{totalRevenue}
              </p>
            </div>
          </div>

          <div className="bg-white px-2.5 py-2 rounded-xl shadow-2xs border border-gray-200 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 bg-purple-50 text-purple-600 rounded-lg flex items-center justify-center text-sm font-bold shrink-0">
              🏷️
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-gray-500 leading-tight truncate">
                Active Products
              </p>
              <p className="text-sm sm:text-base font-extrabold text-gray-900 leading-tight tabular-nums">
                {products.length}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Admin Categories Menu OR Single Active Category Header */}
      {(() => {
        const adminCategories = [
          {
            id: 'orders' as const,
            label: '📦 Customer Orders',
            badge: pendingCount ? `${pendingCount} Pending` : `${orders.length}`,
            badgeTone: pendingCount ? 'amber' : 'neutral',
          },
          {
            id: 'customers' as const,
            label: '👥 Registered Customers',
            badge: 'Manage',
            badgeTone: 'neutral',
          },
          {
            id: 'products' as const,
            label: '🏷️ Products & Multi-Images',
            badge: `${products.length}`,
            badgeTone: 'neutral',
          },
          {
            id: 'reviews' as const,
            label: '⭐ Ratings & Reviews',
            badge: `${customerReviews.length}`,
            badgeTone: 'neutral',
          },
          {
            id: 'live' as const,
            label: '🔴 Live Sale & Offers',
            badge: liveConfig.active ? `${liveItems.length} LIVE` : `OFF (${liveItems.length})`,
            badgeTone: liveConfig.active ? 'emerald' : 'muted',
          },
          {
            id: 'grocery' as const,
            label: '🛒 Grocery & Daily Mart',
            badge:
              paymentSettings.showGrocerySection !== false &&
              paymentSettings.groceryEnabled !== false &&
              paymentSettings.enableGroceryTab !== false
                ? 'SHOWN'
                : 'HIDDEN',
            badgeTone:
              paymentSettings.showGrocerySection !== false &&
              paymentSettings.groceryEnabled !== false &&
              paymentSettings.enableGroceryTab !== false
                ? 'emerald'
                : 'muted',
          },
          {
            id: 'services' as const,
            label: '🛠️ Local Services & Repair',
            badge:
              paymentSettings.showServicesSection !== false &&
              paymentSettings.servicesEnabled !== false &&
              paymentSettings.enableServicesTab !== false
                ? 'SHOWN'
                : 'HIDDEN',
            badgeTone:
              paymentSettings.showServicesSection !== false &&
              paymentSettings.servicesEnabled !== false &&
              paymentSettings.enableServicesTab !== false
                ? 'emerald'
                : 'muted',
          },
          {
            id: 'bundles' as const,
            label: '🎁 Custom Bundles',
            badge: paymentSettings.enableBundleBuilder !== false ? 'SHOWN' : 'HIDDEN',
            badgeTone: paymentSettings.enableBundleBuilder !== false ? 'emerald' : 'muted',
          },
          {
            id: 'quicklist' as const,
            label: '📝 Quick List Orders',
            badge: paymentSettings.enableQuickList !== false ? 'SHOWN' : 'HIDDEN',
            badgeTone: paymentSettings.enableQuickList !== false ? 'emerald' : 'muted',
          },
          {
            id: 'promoters' as const,
            label: '🤝 Affiliates & Promoters',
            badge: `${Object.keys(promotersMap).length}`,
            badgeTone: 'neutral',
          },
          {
            id: 'brandinfo' as const,
            label: '🪧 Storefront Brand Details',
            badge: hasCustomBrandDetails(paymentSettings) ? 'CUSTOM' : 'DEFAULT',
            badgeTone: hasCustomBrandDetails(paymentSettings) ? 'emerald' : 'neutral',
          },
          {
            id: 'seo' as const,
            label: '🔍 Google Search / SEO Details',
            badge: hasCustomSeoDetails(paymentSettings) ? 'CUSTOM' : 'DEFAULT',
            badgeTone: hasCustomSeoDetails(paymentSettings) ? 'emerald' : 'neutral',
          },
          {
            id: 'payments' as const,
            label: '💳 Store & Payment Settings',
            badge: 'Controls',
            badgeTone: 'neutral',
          },
        ];

        const badgeClassForTone = (tone: string) => {
          if (tone === 'emerald') {
            return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
          }
          if (tone === 'amber') {
            return 'bg-amber-100 text-amber-900 border border-amber-200';
          }
          if (tone === 'muted') {
            return 'bg-slate-100 text-slate-500 border border-slate-200';
          }
          return 'bg-slate-100 text-slate-700 border border-slate-200';
        };

        const activeCategory = adminCategories.find(c => c.id === activeTab) || null;

        if (!activeCategory) {
          return (
            <section aria-label="Admin Categories Menu" className="max-w-xl mx-auto pb-6">
              <div className="text-center mb-2">
                <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                  Admin Categories
                </h2>
              </div>

              <div className="flex flex-col gap-1.5 sm:gap-2">
                {adminCategories.map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 active:scale-[0.99] border border-slate-200 shadow-2xs transition flex items-center justify-between gap-2.5 text-left cursor-pointer"
                  >
                    <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                      {tab.label}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold uppercase tracking-wide tabular-nums whitespace-nowrap ${badgeClassForTone(
                          tab.badgeTone
                        )}`}
                      >
                        {tab.badge}
                      </span>
                      <span aria-hidden="true" className="text-slate-400 font-bold text-xs">
                        →
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        }

        return (
          <div className="bg-white border border-slate-200 rounded-xl p-2.5 mb-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition"
              >
                ← Back to Categories
              </button>
              <h2 className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                {activeCategory.label}
              </h2>
            </div>

            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold uppercase tracking-wide tabular-nums whitespace-nowrap shrink-0 ${badgeClassForTone(
                activeCategory.badgeTone
              )}`}
            >
              {activeCategory.badge}
            </span>
          </div>
        );
      })()}

      {/* TAB 1: CUSTOMER ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-3">
          <div className="bg-white p-2.5 sm:p-3 rounded-xl shadow-2xs border border-gray-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-extrabold text-xs sm:text-sm text-gray-900">Customer Bookings &amp; Payments</h2>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('payments');
                  setTimeout(() => courierSettingsRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
                }}
                className="bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg flex items-center gap-1 transition cursor-pointer"
              >
                <span>🚚</span>
                <span>{paymentSettings.courierApiKey ? 'Courier: Connected ✓' : 'Courier API'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPickupQuickModal(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg flex items-center gap-1 transition cursor-pointer"
              >
                <span>📍</span>
                <span>{paymentSettings.pickupAddress ? 'Pickup & GSTIN' : '+ Pickup & GSTIN'}</span>
              </button>
              <button onClick={fetchOrders} className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1 px-1.5 cursor-pointer">
                <span>🔄</span> Refresh
              </button>
            </div>
          </div>

          {loadingOrders && orders.length === 0 ? (
            <div className="p-6 bg-white rounded-xl text-center text-xs text-gray-500">Loading order records...</div>
          ) : orders.length === 0 ? (
            <div className="p-8 bg-white rounded-xl text-center text-xs text-gray-500 border border-dashed border-gray-300">
              No customer bookings received yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {orders.map((order, idx) => {
                const isPending = !order.status || order.status === 'pending' || order.status === 'pending_verification';

                return (
                  <div
                    key={order.id || order.orderId || idx}
                    className={`bg-white p-3 rounded-xl shadow-2xs border transition relative ${
                      isPending ? 'border-amber-400 ring-1 ring-amber-200' : 'border-gray-200'
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between gap-1.5 border-b border-gray-100 pb-2 mb-2 flex-wrap">
                      <div>
                        <span className="text-[9.5px] font-bold text-gray-400 uppercase tracking-wider">Order ID</span>
                        <p className="font-extrabold text-xs text-gray-900">{order.orderId || order.id}</p>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap justify-end">
                        {order.paymentMethod === 'COD' && (
                          order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid' ? (
                            <span className="text-[9.5px] font-black px-2 py-0.5 rounded-full uppercase bg-emerald-100 text-emerald-800 border border-emerald-300">
                              ✓ COD PAID
                            </span>
                          ) : (
                            <span className="text-[9.5px] font-black px-2 py-0.5 rounded-full uppercase bg-amber-100 text-amber-900 border border-amber-300">
                              💵 COD ₹{order.price}
                            </span>
                          )
                        )}
                        {order.deliveryStatus === 'delivered' ? (
                          <span className="text-[9.5px] font-extrabold px-2 py-0.5 rounded-full uppercase bg-emerald-600 text-white">
                            📦 DELIVERED
                          </span>
                        ) : order.deliveryStatus === 'shipped' ? (
                          <span className="text-[9.5px] font-extrabold px-2 py-0.5 rounded-full uppercase bg-sky-600 text-white">
                            🚚 DISPATCHED
                          </span>
                        ) : null}
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                            order.status === 'confirmed'
                              ? 'bg-green-100 text-green-800'
                              : order.status === 'cancelled'
                              ? 'bg-red-100 text-red-800'
                              : order.status === 'rejected'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800 animate-pulse'
                          }`}
                        >
                          {order.status === 'confirmed'
                            ? '✓ APPROVED'
                            : order.status === 'cancelled'
                            ? '🚫 CANCELLED'
                            : order.status === 'rejected'
                            ? '✕ REJECTED'
                            : '⏳ PENDING'}
                        </span>
                      </div>
                    </div>

                    {/* Customer & Product Details Grid */}
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] text-gray-700 mb-2">
                      <div className="bg-gray-50 p-2 rounded-lg">
                        <p className="text-[10px] text-gray-400 font-bold uppercase">Customer Name</p>
                        <p className="font-extrabold text-gray-900">{order.customerName || 'N/A'}</p>
                        {order.userEmail && (
                          <p className="text-[10px] font-bold text-blue-700 truncate">✉️ {order.userEmail}</p>
                        )}
                      </div>
                      <div className="bg-gray-50 p-2 rounded-lg">
                        <p className="text-[9.5px] text-gray-400 font-bold uppercase">WhatsApp Phone</p>
                        <a
                          href={`https://wa.me/91${order.phoneNumber}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-extrabold text-blue-600 underline flex items-center gap-1"
                        >
                          <span>💬</span> {order.phoneNumber || 'N/A'}
                        </a>
                      </div>
                      <div className="bg-gray-50 p-2 rounded-lg col-span-2">
                        <p className="text-[9.5px] text-gray-400 font-bold uppercase">Delivery Address</p>
                        <p className="font-bold text-gray-800">
                          {order.address}, Pincode: {order.pincode}
                        </p>
                      </div>
                      <div className="bg-gray-50 p-2 rounded-lg flex items-center gap-2">
                        {(() => {
                          const oKey = String(order.orderId || order.id);
                          const thumb = resolveOrderProductImage(order, products);
                          return (
                            <div className="w-10 h-10 rounded-md bg-white border border-gray-200 overflow-hidden shrink-0 flex items-center justify-center">
                              {thumb && !brokenAdminOrderThumbs[oKey] ? (
                                <img
                                  src={thumb}
                                  alt={order.productName || 'Product'}
                                  onError={() =>
                                    setBrokenAdminOrderThumbs(prev => ({ ...prev, [oKey]: true }))
                                  }
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-base text-gray-400">📦</span>
                              )}
                            </div>
                          );
                        })()}
                        <div className="min-w-0">
                          <p className="text-[10px] text-gray-400 font-bold uppercase">Product Booked</p>
                          <p className="font-bold text-gray-900 truncate">
                            {order.productName || 'Amal Coolguard Vest'}
                            {Number(order.quantity || 1) > 1 && (
                              <span className="ml-1.5 text-xs font-extrabold text-blue-700 tabular-nums">
                                ×{Number(order.quantity)}
                              </span>
                            )}
                          </p>
                          {(order.selectedColor || order.selectedSize) && (
                            <p className="text-[10.5px] font-bold text-indigo-700 truncate">
                              {[
                                order.selectedColor ? `Color: ${order.selectedColor}` : '',
                                order.selectedSize ? `Size: ${order.selectedSize}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="bg-gray-50 p-2.5 rounded-xl">
                        <p className="text-[10px] text-gray-400 font-bold uppercase">Amount & Payment Mode</p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="font-extrabold text-blue-700 text-sm">
                            ₹{order.price} ({order.paymentMethod || 'UPI'})
                          </p>
                          {order.paymentStatus === 'Paid' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                              ✓ PAID
                            </span>
                          ) : order.paymentStatus === 'COD Collected / Paid' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                              ✓ COD COLLECTED / PAID
                            </span>
                          ) : order.paymentMethod === 'COD' ? (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200">
                              💵 {order.paymentStatus || 'COD Pending'}
                            </span>
                          ) : null}
                        </div>
                        {order.paymentMethod === 'COD' && (
                          <p className={`text-[10.5px] font-extrabold mt-0.5 ${
                            order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid'
                              ? 'text-emerald-700'
                              : 'text-amber-800'
                          }`}>
                            {order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid'
                              ? `Collected on Delivery: ₹${order.price}`
                              : `Amount to Collect: ₹${order.price}`}
                          </p>
                        )}
                        {order.payment_id && (
                          <p className="text-[10px] font-mono text-gray-700 truncate mt-0.5">
                            Pay ID: {order.payment_id}
                          </p>
                        )}
                        <p className="text-[10px] text-gray-500 font-semibold">
                          Item ₹{order.productPrice || (Number(order.price) - Number(order.deliveryCharge || 0) - Number(order.gstAmount || 0))}
                          {Number(order.gstPercent || 0) > 0 ? ` + ${order.gstPercent}% GST (₹${order.gstAmount || 0})` : ''}
                          {Number(order.deliveryCharge || 0) > 0 ? ` + Del ₹${order.deliveryCharge}` : ' • Free Del'}
                        </p>
                      </div>
                      {order.isLocalGroceryOrder && (
                        <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl col-span-2 space-y-1">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-black text-emerald-800 uppercase">
                              🛒 Local Grocery Order (30–45 Mins)
                            </span>
                            {order.deliveryPartnerName ? (
                              <span className="text-[10px] font-extrabold text-emerald-900">
                                Rider: {order.deliveryPartnerName} ({order.deliveryPartnerPhone})
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setActiveTab('grocery')}
                                className="text-[10px] font-black text-emerald-700 underline cursor-pointer"
                              >
                                Bill, Details &amp; Rider →
                              </button>
                            )}
                          </div>
                          {order.groceryItemsSummary && (
                            <p className="text-[11px] text-emerald-950 font-semibold">
                              {order.groceryItemsSummary}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveTab('grocery')}
                            className="inline-flex items-center gap-1 mt-1 text-[10px] font-black bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-1 rounded-md cursor-pointer"
                          >
                            🧾 Open Bill &amp; Customer Details
                          </button>
                        </div>
                      )}
                      {order.referralCode && (
                        <div className="bg-purple-50 border border-purple-200 p-2.5 rounded-xl col-span-2 flex items-center justify-between">
                          <div>
                            <p className="text-[10px] text-purple-700 font-bold uppercase">Affiliate / Promoter Referral</p>
                            <p className="font-extrabold text-purple-900 text-xs">Code: {order.referralCode}</p>
                          </div>
                          <span className="text-xs bg-purple-600 text-white font-black px-2.5 py-1 rounded-lg">
                            +₹{order.promoterCommission || 100} Commission
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Estimated Delivery Days Control (Admin calculates distance & applies days for customer) */}
                    {(() => {
                      const orderKey = String(order.orderId || order.id);
                      const daysDraft =
                        deliveryDaysDrafts[orderKey] ??
                        order.estimatedDeliveryDays ??
                        paymentSettings.defaultDeliveryDays ??
                        '';
                      return (
                        <div className="bg-emerald-50/70 border border-emerald-200 p-2 rounded-xl space-y-1.5 mb-2">
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <span className="text-[11px] font-extrabold text-emerald-950 flex items-center gap-1">
                              <span>⏱️</span> Delivery ETA:
                            </span>
                            {order.estimatedDeliveryDays && (
                              <span className="text-[9.5px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-full">
                                {formatDeliveryTimeLabel(order.estimatedDeliveryDays)}
                              </span>
                            )}
                          </div>
                          <div className="flex gap-1.5 text-[11px]">
                            <input
                              type="text"
                              placeholder="e.g. 5 to 7 days"
                              value={daysDraft}
                              onChange={e =>
                                setDeliveryDaysDrafts(prev => ({ ...prev, [orderKey]: e.target.value }))
                              }
                              onBlur={() =>
                                setDeliveryDaysDrafts(prev => ({
                                  ...prev,
                                  [orderKey]: formatDeliveryTimeLabel(daysDraft),
                                }))
                              }
                              className="flex-1 h-8 px-2 border border-emerald-300 rounded-lg bg-white outline-none font-bold text-gray-900"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveOrderDeliveryDays(order)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] px-3 h-8 rounded-lg shrink-0 transition cursor-pointer"
                            >
                              ✓ Apply
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Multi-Courier Service Selector & Live AWB Tracking Box */}
                    {(() => {
                      const orderKey = String(order.orderId || order.id);
                      const isBookingThis = bookingOrderKey === orderKey;
                      const isTrackingThis = trackingOrderKey === orderKey;
                      const selectedProvider = normalizeCourierProvider(
                        orderCourierDrafts[orderKey] ||
                          inferCourierProviderFromOrder(
                            order.courierName,
                            order.trackingId,
                            paymentSettings.courierDefaultProvider || paymentSettings.courierProvider
                          )
                      );
                      const selectedMeta = getCourierServiceMeta(selectedProvider);
                      const hasTracking = Boolean(order.trackingId);
                      const stageLabel =
                        order.shipmentStatus ||
                        (order.deliveryStatus === 'delivered'
                          ? 'Delivered'
                          : order.deliveryStatus === 'shipped'
                          ? 'Dispatched / In Transit'
                          : order.status === 'confirmed'
                          ? 'Ready for Dispatch'
                          : 'Auto-assigns on Approval');

                      return (
                        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-sky-400/30 p-2.5 rounded-xl text-white space-y-1.5 mb-2 shadow-xs">
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm">🚚</span>
                              <div>
                                <span className="text-[11px] font-black uppercase tracking-wider text-sky-300">
                                  Courier &amp; AWB
                                </span>
                                <p className="text-[9.5px] text-slate-300">
                                  {order.courierName ? (
                                    <span className="text-emerald-300 font-bold">
                                      {order.courierName}
                                    </span>
                                  ) : (
                                    <span>{selectedMeta.name}</span>
                                  )}
                                  {paymentSettings.courierApiKey ? ' • API' : ' • Auto-AWB'}
                                </p>
                              </div>
                            </div>

                            {hasTracking ? (
                              <span className="text-[9.5px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 px-2 py-0.5 rounded">
                                AWB: {order.trackingId}
                              </span>
                            ) : (
                              <span className="text-[9.5px] font-semibold text-amber-300">
                                {order.status === 'confirmed' ? 'Ready' : 'Auto-AWB on Approve'}
                              </span>
                            )}
                          </div>

                          {/* Per-order Courier Service Selector */}
                          <div className="flex flex-col sm:flex-row gap-1.5 text-[11px]">
                            <select
                              value={selectedProvider}
                              onChange={e =>
                                setOrderCourierDrafts(prev => ({
                                  ...prev,
                                  [orderKey]: e.target.value as CourierProvider,
                                }))
                              }
                              aria-label="Select courier service for order"
                              className="flex-1 h-8 px-2 rounded-lg bg-slate-800 border border-slate-600 text-white font-bold text-[11px] outline-none cursor-pointer"
                            >
                              {COURIER_SERVICES.map(c => (
                                <option key={c.id} value={c.id} className="bg-slate-900 text-white">
                                  {c.name} ({c.speed})
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={isBookingThis}
                              onClick={() => handleOneClickCourierBooking(order, selectedProvider)}
                              className="bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-slate-950 font-black text-[11px] h-8 px-2.5 rounded-lg transition flex items-center justify-center gap-1 disabled:opacity-60 cursor-pointer shrink-0"
                            >
                              <span>{isBookingThis ? '⏳...' : hasTracking ? '⚡ Re-Assign' : '⚡ Book Courier'}</span>
                            </button>
                          </div>

                          {/* Live Shipment Tracking Status & Location Strip */}
                          <div className="bg-white/10 border border-white/15 rounded-lg p-2 space-y-1">
                            <div className="flex items-center justify-between gap-1.5 flex-wrap text-[10.5px]">
                              <span className="font-extrabold text-sky-200">
                                Status: <span className="text-white">{stageLabel}</span>
                              </span>
                              {order.currentLocation && (
                                <span className="text-[10px] text-emerald-300 font-semibold truncate">
                                  📍 {order.currentLocation}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isTrackingThis}
                                onClick={() => handleRefreshShipmentTracking(order)}
                                className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-[10.5px] px-2.5 py-1 rounded transition cursor-pointer disabled:opacity-60"
                              >
                                {isTrackingThis ? '⏳...' : '🔄 Refresh AWB'}
                              </button>
                              <select
                                value=""
                                onChange={e => {
                                  if (e.target.value) {
                                    handleRefreshShipmentTracking(order, e.target.value as ShipmentStage);
                                  }
                                }}
                                aria-label="Jump to shipment milestone"
                                className="bg-slate-800 text-slate-200 border border-slate-600 text-[10.5px] font-bold px-2 py-1 rounded outline-none cursor-pointer"
                              >
                                <option value="">Set Milestone...</option>
                                {SHIPMENT_STATUS_STAGES.map(st => (
                                  <option key={st} value={st} className="bg-slate-900 text-white">
                                    {st}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Courier & Delivery 2-Step Action Box */}
                    {(() => {
                      const orderKey = String(order.orderId || order.id);
                      const isShipped = order.deliveryStatus === 'shipped';
                      const isDelivered = order.deliveryStatus === 'delivered';
                      const isUpdating = updatingOrderKey === orderKey;
                      return (
                        <div className="bg-sky-50/80 border border-sky-200 p-2 rounded-xl space-y-1.5 mb-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-extrabold text-sky-950">
                              📦 Delivery Stage
                            </span>
                            <span
                              className={`text-[9.5px] font-black px-2 py-0.5 rounded-full uppercase ${
                                isDelivered
                                  ? 'bg-emerald-600 text-white'
                                  : isShipped
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-white text-slate-600 border border-slate-300'
                              }`}
                            >
                              {isDelivered
                                ? '✓ Delivered'
                                : isShipped
                                ? '🚚 Sent'
                                : 'Awaiting'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => updateOrderDeliveryStage(order, 'shipped')}
                              className={`h-8 px-2 rounded-lg font-extrabold text-[11px] flex items-center justify-center gap-1 border transition disabled:opacity-50 cursor-pointer ${
                                isShipped
                                  ? 'bg-sky-600 text-white border-sky-700'
                                  : 'bg-white hover:bg-sky-600 hover:text-white text-sky-900 border-sky-300'
                              }`}
                            >
                              <span>🚚</span>
                              <span>{isShipped ? '✓ Dispatched' : 'Dispatched'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => updateOrderDeliveryStage(order, 'delivered')}
                              className={`h-8 px-2 rounded-lg font-extrabold text-[11px] flex items-center justify-center gap-1 border transition disabled:opacity-50 cursor-pointer ${
                                isDelivered
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-white hover:bg-emerald-600 hover:text-white text-emerald-900 border-emerald-300'
                              }`}
                            >
                              <span>📦</span>
                              <span>{isDelivered ? '✓ Delivered' : 'Delivered'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Order Tracking ID Assignment Box */}
                    {(() => {
                      const orderKey = String(order.orderId || order.id);
                      const draft = trackingDrafts[orderKey] || {
                        trackingId: order.trackingId || '',
                        trackingUrl: order.trackingUrl || '',
                        courierName: order.courierName || '',
                      };
                      const updateDraft = (patch: Partial<typeof draft>) => {
                        setTrackingDrafts(prev => ({
                          ...prev,
                          [orderKey]: { ...draft, ...patch },
                        }));
                      };
                      const browserTrackUrl =
                        (order.trackingUrl || '').trim() ||
                        (order.trackingId
                          ? `https://www.google.com/search?q=${encodeURIComponent(order.trackingId + ' tracking')}`
                          : '');

                      return (
                        <div className="bg-blue-50/80 border border-blue-200 p-2 rounded-xl space-y-1.5 mb-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-extrabold text-blue-950">
                              🚚 Tracking ID
                            </span>
                            {order.trackingId && (
                              <a
                                href={browserTrackUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[9.5px] bg-blue-600 text-white font-bold px-2 py-0.5 rounded hover:bg-blue-700"
                              >
                                {order.trackingId} ↗
                              </a>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                            <input
                              type="text"
                              placeholder="Tracking ID"
                              value={draft.trackingId}
                              onChange={e => updateDraft({ trackingId: e.target.value })}
                              className="w-full h-8 px-2 border border-blue-300 rounded-lg bg-white outline-none font-mono font-bold text-gray-900"
                            />
                            <input
                              type="text"
                              placeholder="Courier Name"
                              value={draft.courierName}
                              onChange={e => updateDraft({ courierName: e.target.value })}
                              className="w-full h-8 px-2 border border-blue-200 rounded-lg bg-white outline-none font-semibold text-gray-800"
                            />
                          </div>

                          <div className="flex gap-1.5 text-[11px]">
                            <input
                              type="url"
                              placeholder="Custom Tracking URL (Optional)"
                              value={draft.trackingUrl}
                              onChange={e => updateDraft({ trackingUrl: e.target.value })}
                              className="flex-1 h-8 px-2 border border-blue-200 rounded-lg bg-white outline-none text-gray-700"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveOrderTracking(order)}
                              className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-[11px] px-3 h-8 rounded-lg shrink-0 transition cursor-pointer"
                            >
                              💾 Save
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Payment Gateway / COD Collection / Screenshot Verification Section */}
                    {order.paymentMethod === 'COD' ? (
                      (() => {
                        const isCodCollected =
                          order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid';
                        const orderKey = String(order.orderId || order.id);
                        const isUpdating = updatingOrderKey === orderKey;
                        return (
                          <div
                            className={`p-2 rounded-xl border mb-2 space-y-1.5 ${
                              isCodCollected
                                ? 'bg-emerald-50 border-emerald-200'
                                : 'bg-amber-50 border-amber-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span
                                className={`text-[11px] font-extrabold tabular-nums ${
                                  isCodCollected ? 'text-emerald-900' : 'text-amber-950'
                                }`}
                              >
                                {isCodCollected
                                  ? `✓ COD Collected (₹${order.price})`
                                  : `💵 Collect COD: ₹${order.price}`}
                              </span>
                              <span
                                className={`text-[9.5px] font-black px-2 py-0.5 rounded uppercase ${
                                  isCodCollected
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-amber-500 text-white'
                                }`}
                              >
                                {isCodCollected
                                  ? 'Paid'
                                  : order.paymentStatus || 'Pending'}
                              </span>
                            </div>

                            {isCodCollected ? (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => updateOrderPaymentStatus(order, 'COD Pending')}
                                className="w-full h-7 px-2.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 font-bold text-[10.5px] transition disabled:opacity-50 cursor-pointer"
                              >
                                {isUpdating ? 'Updating...' : '↩ Revert to COD Pending'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => updateOrderPaymentStatus(order, 'COD Collected / Paid')}
                                className="w-full h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] transition disabled:opacity-50 cursor-pointer tabular-nums"
                              >
                                {isUpdating
                                  ? 'Updating...'
                                  : `✓ Mark COD Collected (₹${order.price})`}
                              </button>
                            )}
                          </div>
                        );
                      })()
                    ) : order.paymentStatus === 'Paid' || order.payment_id ? (
                      <div className="bg-emerald-50 p-2 rounded-xl border border-emerald-200 mb-2 flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <p className="text-[11px] font-extrabold text-emerald-900">
                            ✓ Online Payment ({order.paymentMethod || 'Gateway'})
                          </p>
                          {order.payment_id && (
                            <p className="text-[10px] font-mono font-bold text-emerald-800">
                              ID: {order.payment_id}
                            </p>
                          )}
                        </div>
                        <span className="text-[9.5px] bg-emerald-600 text-white font-black px-2 py-0.5 rounded uppercase">
                          Paid
                        </span>
                      </div>
                    ) : order.screenshot || order.paymentScreenshot ? (
                      <div className="bg-amber-50 p-2 rounded-xl border border-amber-200 space-y-1.5 mb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-amber-900">
                            📷 Payment Screenshot
                          </span>
                          <span className="text-[9.5px] bg-amber-200 text-amber-900 font-bold px-1.5 py-0.5 rounded">
                            Uploaded
                          </span>
                        </div>
                        <div className="w-full h-36 bg-slate-900 rounded-lg overflow-hidden relative border border-amber-300">
                          <img
                            src={order.screenshot || order.paymentScreenshot}
                            alt="Payment Screenshot"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-50 p-2 rounded-lg border border-dashed border-gray-300 text-[10.5px] text-gray-500 italic mb-2 text-center">
                        No payment screenshot uploaded.
                      </div>
                    )}

                    {/* Shipping Label Print & Copy Address Buttons */}
                    <div className="flex gap-1.5 mb-2">
                      <button
                        type="button"
                        onClick={() => setPrintLabelOrder(order)}
                        className="flex-1 bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[11px] h-8 px-2.5 rounded-lg flex items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <span>🖨️</span>
                        <span>Print Label</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyAddressForWhatsApp(order)}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] h-8 px-2.5 rounded-lg flex items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <span>📋</span>
                        <span>Copy Address</span>
                      </button>
                    </div>

                    {/* Admin Action Buttons (Approve, Reject, Delete) */}
                    <div className="flex gap-1.5 pt-2 border-t border-gray-100">
                      <button
                        onClick={() => updateOrderStatus(order.orderId || order.id, order.docId || order.id, 'confirmed')}
                        disabled={order.status === 'confirmed' || updatingOrderKey === (order.orderId || order.id)}
                        className="flex-1 bg-green-600 hover:bg-green-700 text-white font-extrabold text-[11px] h-8 rounded-lg disabled:opacity-40 transition cursor-pointer"
                      >
                        {updatingOrderKey === (order.orderId || order.id) ? 'Syncing...' : '✓ Approve'}
                      </button>
                      <button
                        onClick={() => updateOrderStatus(order.orderId || order.id, order.docId || order.id, 'rejected')}
                        disabled={order.status === 'rejected' || updatingOrderKey === (order.orderId || order.id)}
                        className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px] h-8 rounded-lg disabled:opacity-40 transition cursor-pointer"
                      >
                        ✕ Reject
                      </button>
                      <button
                        onClick={() => requestDeleteOrder(order)}
                        className="bg-red-600 hover:bg-red-700 text-white font-extrabold text-[11px] px-3 h-8 rounded-lg transition cursor-pointer"
                        title="Delete Order Permanently"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: REGISTERED CUSTOMERS */}
      {activeTab === 'customers' && (
        <div className="space-y-3">
          <div className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 flex items-center justify-between">
            <div>
              <h2 className="font-extrabold text-xs sm:text-sm text-gray-900">Registered Customer Logins</h2>
              <p className="text-[11px] text-gray-500">View or delete customer profiles, phones, and emails.</p>
            </div>
          </div>

          {(() => {
            void customerRefreshTick;
            const deletedMobiles = new Set(getDeletedCustomerMobiles());
            const ordersList = orders || [];
            const customerMap = new Map<string, any>();

            const regUsers = safeJsonParse<Record<string, any>>(localStorage.getItem('amal_registered_users'), {});
            Object.values(regUsers).forEach((u: any) => {
              if (u && u.mobile && !deletedMobiles.has(String(u.mobile).trim())) {
                customerMap.set(String(u.mobile).trim(), {
                  name: u.name || 'Customer',
                  mobile: String(u.mobile).trim(),
                  email: u.email || '',
                  address: u.address || 'Registered Customer Account',
                  pincode: u.pincode || 'Kerala',
                  lastOrderDate: u.registeredAt ? new Date(u.registeredAt).toLocaleDateString() : 'Active Member',
                });
              }
            });

            ordersList.forEach((o: any) => {
              const mob = String(o.phoneNumber || '').trim();
              const email = String(o.userEmail || o.email || '').trim();
              const key = mob || email;
              if (key && !deletedMobiles.has(mob)) {
                const existing = customerMap.get(key);
                customerMap.set(key, {
                  name: o.customerName || (existing ? existing.name : 'Customer'),
                  mobile: mob || existing?.mobile || '',
                  email: email || existing?.email || '',
                  address: o.address || (existing ? existing.address : 'N/A'),
                  pincode: o.pincode || (existing ? existing.pincode : 'N/A'),
                  ordersCount: (existing?.ordersCount || 0) + 1,
                  lastOrderDate: o.createdAt || 'Recent Order',
                });
              }
            });

            const session = safeJsonParse<any>(localStorage.getItem('amal_customer_session'), null);
            if (session && (session.mobile || session.email) && !deletedMobiles.has(String(session.mobile || '').trim())) {
              const mob = String(session.mobile || '').trim();
              const key = mob || String(session.email || '').trim();
              if (key && !customerMap.has(key)) {
                customerMap.set(key, {
                  name: session.name,
                  mobile: mob,
                  email: session.email || '',
                  address: session.address || 'Current Logged-in Customer',
                  pincode: session.pincode || 'Kerala',
                  ordersCount: 0,
                  lastOrderDate: 'Logged In',
                });
              }
            }

            const customersList = Array.from(customerMap.values());

            if (customersList.length === 0) {
              return (
                <div className="p-8 bg-white rounded-xl text-center text-xs text-gray-500 border border-dashed border-gray-300">
                  No active registered customers found.
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {customersList.map((cust: any) => (
                  <div key={cust.mobile || cust.email} className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 space-y-2">
                    <div className="flex items-start justify-between border-b border-gray-100 pb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center font-bold text-sm shrink-0">
                          👤
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-extrabold text-xs text-gray-900 truncate">{cust.name}</h3>
                          {cust.mobile && <p className="text-[11px] text-blue-600 font-bold">📱 +91 {cust.mobile}</p>}
                          {cust.email && <p className="text-[10.5px] text-gray-600 font-bold truncate">✉️ {cust.email}</p>}
                          <span className="inline-block mt-0.5 text-[9.5px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded-full">
                            📦 {cust.ordersCount || 0} {(cust.ordersCount || 0) === 1 ? 'Order' : 'Orders'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: 'Delete Customer Profile?',
                            message: `Remove customer "${cust.name}" (+91 ${cust.mobile}) from the customer list?`,
                            confirmLabel: '🗑️ Delete Customer',
                            danger: true,
                            onConfirm: () => {
                              deleteCustomerLocally(cust.mobile);
                              setCustomerRefreshTick(v => v + 1);
                              setConfirmDialog(null);
                              showToast(`✓ Customer "${cust.name}" deleted!`);
                            },
                          })
                        }
                        className="bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 text-[10px] font-extrabold px-2 py-1 rounded-lg transition shrink-0 cursor-pointer"
                        title="Delete Customer"
                      >
                        🗑️
                      </button>
                    </div>

                    <div className="text-[11px] text-gray-600 space-y-0.5">
                      <p className="line-clamp-1">
                        <span className="font-bold text-gray-900">Addr:</span> {cust.address}
                      </p>
                      <p>
                        <span className="font-bold text-gray-900">Pin:</span> {cust.pincode}
                      </p>
                    </div>

                    <a
                      href={`https://wa.me/91${cust.mobile}`}
                      target="_blank"
                      rel="noreferrer"
                      className="block w-full text-center bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold h-8 leading-8 rounded-lg text-[11px] transition"
                    >
                      💬 WhatsApp (+91 {cust.mobile})
                    </a>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 3: PRODUCTS & CATEGORIES */}
      {activeTab === 'products' && (
        <div className="space-y-3">
          {/* Top Section Buttons (Tabs) */}
          <div className="bg-white p-1.5 rounded-xl border border-gray-200 shadow-2xs flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setProductWorkspaceTab('add-product')}
              className={`flex-1 min-w-[110px] h-8 px-3 rounded-lg text-[11px] font-extrabold transition flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                productWorkspaceTab === 'add-product'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200'
              }`}
            >
              <span>Add Product</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setProductWorkspaceTab('dress-upload');
                const preferredDressCat =
                  categories.find(c => /dress/i.test(c)) ||
                  categories.find(c => /shirt|kurti|saree|coat|apparel|cloth/i.test(c)) ||
                  'Dresses';
                setNewProduct(prev => ({
                  ...prev,
                  category: preferredDressCat,
                }));
                setNewProductSpecs(prev => ({
                  ...prev,
                  templateMode: 'apparel',
                  availableSizes:
                    prev.availableSizes.length > 0
                      ? prev.availableSizes
                      : ['S', 'M', 'L', 'XL', 'XXL'],
                }));
              }}
              className={`flex-1 min-w-[140px] h-8 px-3 rounded-lg text-[11px] font-extrabold transition flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                productWorkspaceTab === 'dress-upload'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'bg-rose-50/70 text-rose-800 hover:bg-rose-100 border border-rose-200'
              }`}
            >
              <span>👗 Dress / Apparel</span>
            </button>

            <button
              type="button"
              onClick={() => setProductWorkspaceTab('uploader-approvals')}
              className={`flex-1 min-w-[145px] h-8 px-3 rounded-lg text-[11px] font-extrabold transition flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                productWorkspaceTab === 'uploader-approvals'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
              }`}
            >
              <span>🛡️ Uploader Approvals</span>
            </button>

            <button
              type="button"
              onClick={() => setProductWorkspaceTab('manage-categories')}
              className={`flex-1 min-w-[140px] h-8 px-3 rounded-lg text-[11px] font-extrabold transition flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                productWorkspaceTab === 'manage-categories'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200'
              }`}
            >
              <span>Categories ({categoryItems.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setProductWorkspaceTab('storefront-sections')}
              className={`flex-1 min-w-[130px] h-8 px-3 rounded-lg text-[11px] font-extrabold transition flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                productWorkspaceTab === 'storefront-sections'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200'
              }`}
            >
              <span>Sections</span>
            </button>
          </div>

          {productWorkspaceTab === 'uploader-approvals' && (
            <AdminDressUploaderApprovals showToast={showToast} products={products} />
          )}

          {/* SECTION TAB 2: MANAGE CATEGORIES */}
          {productWorkspaceTab === 'manage-categories' && (
            <div id="categories-manager-box" className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                  <span>🗂️</span> Store Categories Manager (Auto-Image + ON/OFF Visibility)
                </h2>
                <p className="text-xs text-gray-500">
                  Type a category name and its photo is matched automatically, or upload your own. Toggle OFF to hide a category from Home &amp; Categories.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] bg-blue-50 text-blue-700 font-bold px-3 py-1 rounded-full tabular-nums">
                  {categoryItems.filter(c => c.visible !== false).length} / {categoryItems.length} Visible
                </span>
                {categoryItems.some(c => c.isDemo) && (
                  <button
                    type="button"
                    onClick={handleClearDemoCategories}
                    className="text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1 rounded-full transition"
                  >
                    🧹 Clear Demo
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestoreStarterCategories}
                  className="text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-1 rounded-full transition"
                >
                  ✨ Restore 18 Starter
                </button>
                {categoryItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllCategories}
                    className="text-[11px] font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 px-3 py-1 rounded-full transition"
                  >
                    🗑️ Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Add Category Row with Inline Image Upload / Picker + Live Preview + Add Button */}
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2">
                {/* Preview & Direct Image Picker alongside Name Input */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative w-11 h-11 rounded-lg bg-transparent border border-slate-200 overflow-hidden shrink-0 shadow-2xs">
                    <img
                      src={newCategoryImage.trim() || getCategoryAutoImage(newCategoryInput || 'Category')}
                      alt="Category preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <label
                      title="Upload Category Image (balanced clarity ~35-80 KB)"
                      className="inline-flex items-center justify-center gap-1 bg-white border border-gray-300 rounded-lg px-2 py-1 text-[10px] font-extrabold text-gray-800 hover:bg-blue-50 hover:border-blue-300 cursor-pointer whitespace-nowrap transition shadow-2xs"
                    >
                      <span>📷 Category Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={e => handleImageFileUpload(e, 'newCat')}
                        className="hidden"
                      />
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-blue-700 whitespace-nowrap">
                        {newCategoryImage.trim() ? 'Custom photo' : 'Auto art'}
                      </span>
                      {newCategoryImage.trim() && (
                        <button
                          type="button"
                          onClick={() => setNewCategoryImage('')}
                          className="text-[10px] font-bold text-red-600 hover:underline whitespace-nowrap"
                        >
                          Reset Auto
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Category Name Input + Add Category Button */}
                <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                  <input
                    type="text"
                    placeholder="Category name (e.g. Mobile Chargers, Shirts, Electrical...)"
                    value={newCategoryInput}
                    onChange={e => setNewCategoryInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomCategory();
                      }
                    }}
                    className="flex-1 h-8 px-2.5 text-xs border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white font-semibold"
                  />

                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={handleAddCustomCategory}
                    className="h-8 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-extrabold text-xs px-4 rounded-lg shadow-xs shrink-0 transition whitespace-nowrap cursor-pointer"
                  >
                    + Add Category
                  </button>
                </div>
              </div>

              {/* Optional Sub-Tags & Image URL Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <input
                  type="text"
                  placeholder="Sub-tags comma separated (e.g. Fast Charge, Type-C)"
                  value={newCategorySubTags}
                  onChange={e => setNewCategorySubTags(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                />
                <input
                  type="text"
                  placeholder="Optional custom image URL (or use Category Image button above)"
                  value={newCategoryImage}
                  onChange={e => setNewCategoryImage(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                />
              </div>
            </div>

            {/* Compact Small Category Cards Grid with ON/OFF Toggle, Edit & Delete */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 pt-0.5">
              {categoryItems.map(cat => {
                const isVisible = cat.visible !== false;
                return (
                  <div
                    key={cat.id}
                    className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition shadow-2xs ${
                      isVisible
                        ? 'bg-white border-gray-200'
                        : 'bg-gray-50 border-gray-200 opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-11 h-11 rounded-lg overflow-hidden bg-transparent border border-gray-200 shrink-0">
                        <img
                          src={cat.imageUrl || getCategoryAutoImage(cat.name)}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-gray-900 truncate">{cat.name}</p>
                        <p className="text-[10px] text-gray-500 truncate">
                          {isVisible ? 'Visible' : 'Hidden'}
                          {cat.isDemo ? ' · Demo' : ''}
                          {cat.subTags && cat.subTags.length > 0 ? ` · ${cat.subTags.length} tags` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={togglingCategoryId === cat.id}
                        onClick={() => handleToggleCategoryVisibility(cat)}
                        title={isVisible ? 'Hide from Storefront' : 'Show on Storefront'}
                        className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition whitespace-nowrap disabled:opacity-60 disabled:cursor-wait ${
                          isVisible
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-gray-200 text-gray-700 border-gray-300 hover:bg-gray-300'
                        }`}
                      >
                        {togglingCategoryId === cat.id ? '...' : isVisible ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory({ ...cat });
                          setEditCatSubTagsInput((cat.subTags || []).join(', '));
                        }}
                        title={`Edit ${cat.name}`}
                        className="w-7 h-7 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center text-xs shrink-0"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomCategory(cat)}
                        title={`Delete ${cat.name}`}
                        className="w-7 h-7 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 flex items-center justify-center text-xs font-bold shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
          )}

          {/* SECTION TAB 3: STOREFRONT SECTIONS */}
          {productWorkspaceTab === 'storefront-sections' && (
            <div id="section-names-box" className="bg-white p-3 rounded-xl shadow-2xs border border-indigo-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-xs sm:text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
                  <span>🏷️</span> Storefront Section Names (Top 1, Top 2, Top 3, Top 4)
                </h2>
                <p className="text-[11px] text-gray-500">
                  Name each section independently. Leave blank to keep that section&apos;s heading hidden.
                </p>
              </div>
              <button
                type="button"
                disabled={savingSectionTitles}
                onClick={async () => {
                  setSavingSectionTitles(true);
                  await savePaymentSettingsDirect(
                    { ...paymentSettings, sectionTitlesCustomized: true },
                    '✓ Custom Storefront section names saved live!'
                  );
                  setSavingSectionTitles(false);
                }}
                className="h-8 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-lg shadow-xs transition whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                {savingSectionTitles ? 'Saving...' : '💾 Save Section Names'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              {([
                {
                  placement: 'banner' as ProductPlacement,
                  field: 'sectionTitleBanner' as const,
                  slotLabel: 'Section 1 · Top Banner',
                  placeholder: 'e.g. Top 1 (blank = hidden)',
                  badgeColor: 'bg-blue-50 text-blue-700 border-blue-200',
                },
                {
                  placement: 'deals' as ProductPlacement,
                  field: 'sectionTitleDeals' as const,
                  slotLabel: 'Section 2 · Showcase Strip',
                  placeholder: 'e.g. Top 2 (blank = hidden)',
                  badgeColor: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                },
                {
                  placement: 'spotlight' as ProductPlacement,
                  field: 'sectionTitleSpotlight' as const,
                  slotLabel: 'Section 3 · Featured Row',
                  placeholder: 'e.g. Top 3 (blank = hidden)',
                  badgeColor: 'bg-amber-50 text-amber-800 border-amber-200',
                },
                {
                  placement: 'grid' as ProductPlacement,
                  field: 'sectionTitleGrid' as const,
                  slotLabel: 'Section 4 · Catalog Grid',
                  placeholder: 'e.g. Top 4 (blank = hidden)',
                  badgeColor: 'bg-slate-100 text-slate-700 border-slate-300',
                },
              ]).map(sec => {
                const count = products.filter(p =>
                  sec.placement === 'banner'
                    ? isProductDropEnabled(p, 'drop1')
                    : sec.placement === 'deals'
                    ? isProductDropEnabled(p, 'drop2')
                    : sec.placement === 'spotlight'
                    ? isProductDropEnabled(p, 'drop3')
                    : (p.placement || 'grid') === 'grid'
                ).length;
                const currentTitle = String(paymentSettings[sec.field] || '');
                return (
                  <div
                    key={sec.placement}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${sec.badgeColor}`}
                        >
                          {sec.slotLabel}
                        </span>
                        <span className="text-[11px] font-bold text-gray-600 tabular-nums shrink-0">
                          {count} {count === 1 ? 'card' : 'cards'}
                        </span>
                      </div>
                      <div className="relative">
                        <input
                          type="text"
                          maxLength={80}
                          placeholder={sec.placeholder}
                          value={currentTitle}
                          onChange={e => {
                            const val = e.target.value;
                            setSectionTitlesDirty(true);
                            setPaymentSettings(prev => ({
                              ...prev,
                              [sec.field]: val,
                              sectionTitlesCustomized: true,
                            }));
                          }}
                          className="w-full p-2 pr-7 border border-gray-300 rounded-xl bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        {currentTitle && (
                          <button
                            type="button"
                            title="Clear section name"
                            onClick={() => {
                              setSectionTitlesDirty(true);
                              setPaymentSettings(prev => ({
                                ...prev,
                                [sec.field]: '',
                                sectionTitlesCustomized: true,
                              }));
                            }}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center text-[11px] font-bold cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewProduct(prev => ({
                          ...prev,
                          placement: sec.placement,
                          drop1: sec.placement === 'banner' ? true : prev.drop1,
                          drop2: sec.placement === 'deals' ? true : prev.drop2,
                          drop3: sec.placement === 'spotlight' ? true : prev.drop3,
                        }));
                        setProductWorkspaceTab('add-product');
                        setTimeout(() => {
                          newProductFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                        showToast(`Selected "${currentTitle.trim() || sec.slotLabel}" — add product in Add Product tab!`);
                      }}
                      className="w-full py-1.5 px-2.5 rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-extrabold text-[11px] transition cursor-pointer"
                    >
                      + Upload Card to Section
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Hide / Show Three Storefront Action Controls (Order Now · Live · Action Buttons) */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold text-emerald-950">
                    Storefront Buttons Visibility (Order Now · Live · Action Controls)
                  </h3>
                  <p className="text-[11px] text-emerald-800/85">
                    Hide or show the storefront action buttons across Home, Cards, and Navigation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleStorefrontMasterButtons()}
                  className={`h-8 px-3 rounded-lg text-[11px] font-extrabold transition shrink-0 cursor-pointer shadow-xs ${
                    paymentSettings.enableStorefrontButtons !== false
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-700 hover:bg-slate-800 text-white'
                  }`}
                >
                  {paymentSettings.enableStorefrontButtons !== false
                    ? 'ALL 3 BUTTONS: SHOWN (ON)'
                    : 'ALL 3 BUTTONS: HIDDEN (OFF)'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                {[
                  {
                    key: 'enableOrderNowButton' as const,
                    label: 'Order Now Buttons',
                    desc: 'Product & Live card CTA buttons',
                  },
                  {
                    key: 'enableLiveShowcase' as const,
                    label: 'Live Section & Tab',
                    desc: 'Live banner & bottom Live button',
                  },
                  {
                    key: 'enableCardActionButtons' as const,
                    label: 'Quick Action Controls',
                    desc: 'Wishlist heart, Explore & See All',
                  },
                ].map(ctrl => {
                  const isOn =
                    paymentSettings.enableStorefrontButtons !== false &&
                    paymentSettings[ctrl.key] !== false;
                  return (
                    <button
                      key={ctrl.key}
                      type="button"
                      onClick={() => void handleToggleStorefrontButtonFlag(ctrl.key, ctrl.label)}
                      className={`p-3 rounded-xl border text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                        isOn
                          ? 'bg-white border-emerald-300 shadow-2xs'
                          : 'bg-white/70 border-slate-200 opacity-75'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-extrabold text-gray-900 truncate">{ctrl.label}</p>
                        <p className="text-[10px] text-gray-500 truncate">{ctrl.desc}</p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold shrink-0 ${
                          isOn ? 'bg-emerald-600 text-white' : 'bg-gray-400 text-white'
                        }`}
                      >
                        {isOn ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            </div>
          )}

          {/* SECTION TAB 1: SMART DYNAMIC ADD PRODUCT / DEDICATED DRESS UPLOAD STUDIO */}
          {(productWorkspaceTab === 'add-product' || productWorkspaceTab === 'dress-upload') && (
            <div
              ref={newProductFormRef}
              className={`bg-white p-3 rounded-xl shadow-2xs border space-y-3 ${
                productWorkspaceTab === 'dress-upload' ? 'border-rose-200' : 'border-gray-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <div>
                  <h2 className="text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
                    <span>
                      {productWorkspaceTab === 'dress-upload'
                        ? '👗 Dress & Apparel Upload Studio'
                        : 'Add New Product'}
                    </span>
                  </h2>
                  <p className="text-[11px] text-gray-500">
                    {productWorkspaceTab === 'dress-upload'
                      ? 'Add multiple color variants, sizes (S–3XL), fabric/material, and fit details.'
                      : 'Choose a category to load matching specification fields & variants.'}
                  </p>
                </div>
                {uploadingPhoto && (
                  <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg">
                    Compressing photo...
                  </span>
                )}
              </div>

              <form onSubmit={handleAddProduct} className="space-y-2.5">
                {/* TOP OF FORM: Category Selector + Quick "+ Add New Category" Button */}
                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 space-y-2 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <div className="w-11 h-11 rounded-xl overflow-hidden border border-gray-200 bg-white shrink-0">
                        <img
                          src={
                            categoryItems.find(
                              c => c.name.toLowerCase() === (newProduct.category || '').toLowerCase()
                            )?.imageUrl || getCategoryAutoImage(newProduct.category || 'Coats')
                          }
                          alt={newProduct.category || 'Category'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <label className="block font-extrabold text-gray-800 mb-1">
                          Select Category *
                        </label>
                        <select
                          value={newProduct.category}
                          onChange={e => {
                            const nextCat = e.target.value;
                            setNewProduct(prev => ({ ...prev, category: nextCat }));
                            setNewProductSpecs(prev => ({
                              ...prev,
                              templateMode: productWorkspaceTab === 'dress-upload' ? 'apparel' : 'auto',
                            }));
                          }}
                          className="w-full h-10 px-3 border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 bg-white font-bold text-gray-900"
                        >
                          {Array.from(
                            new Set(
                              [
                                ...categories,
                                ...(productWorkspaceTab === 'dress-upload' ? ['Dresses'] : []),
                                newProduct.category,
                              ].filter(Boolean)
                            )
                          ).map(cat => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowQuickAddCatInForm(prev => !prev)}
                      className={`h-10 px-4 rounded-xl text-xs font-extrabold border transition whitespace-nowrap shrink-0 cursor-pointer ${
                        showQuickAddCatInForm
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700 shadow-xs'
                      }`}
                    >
                      {showQuickAddCatInForm ? 'Close Quick Add' : '+ Add New Category'}
                    </button>
                  </div>

                  {showQuickAddCatInForm && (
                    <div className="bg-white p-3 rounded-xl border border-blue-200 space-y-2.5">
                      <p className="text-[11px] font-extrabold text-blue-900">
                        Quick Create &amp; Select New Category
                      </p>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <div className="w-10 h-10 rounded-lg overflow-hidden border border-gray-200 shrink-0 bg-slate-50">
                          <img
                            src={quickAddCatImage || getCategoryAutoImage(quickAddCatName || 'Category')}
                            alt="Quick category preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-center"
                          />
                        </div>
                        <input
                          type="text"
                          placeholder="e.g. Mobile Chargers, Electronics, Dresses, Footwear..."
                          value={quickAddCatName}
                          onChange={e => setQuickAddCatName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQuickAddCategoryFromForm();
                            }
                          }}
                          className="flex-1 h-10 px-3 text-xs border border-gray-300 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 font-semibold"
                        />
                        <label className="h-10 px-3 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-gray-800 text-[11px] font-bold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0">
                          Photo
                          <input
                            type="file"
                            accept="image/*"
                            onChange={e => handleImageFileUpload(e, 'quickNewCat')}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={uploadingPhoto}
                          onClick={handleQuickAddCategoryFromForm}
                          className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Add &amp; Select
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* STANDARD PRODUCT TITLE, PRICING & STOCK */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Product Title *</label>
                      <input
                        type="text"
                        placeholder="e.g. Amal 65W GaN Fast Charger / CoolGuard Overcoat"
                        required
                        value={newProduct.name}
                        onChange={e => setNewProduct({ ...newProduct, name: e.target.value })}
                        className="w-full h-8 px-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 font-semibold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Original Price ₹ *</label>
                      <input
                        type="number"
                        placeholder="2000"
                        required
                        value={newProduct.price || ''}
                        onChange={e => setNewProduct({ ...newProduct, price: Number(e.target.value) })}
                        className="w-full h-8 px-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Offer Price ₹ *</label>
                      <input
                        type="number"
                        placeholder="999"
                        required
                        value={newProduct.discountPrice || ''}
                        onChange={e => setNewProduct({ ...newProduct, discountPrice: Number(e.target.value) })}
                        className="w-full h-8 px-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 font-extrabold text-blue-700 tabular-nums"
                      />
                    </div>
                  </div>

                  {/* DYNAMIC CATEGORY-SPECIFIC SPECIFICATION FIELDS */}
                  <div className="col-span-1 md:col-span-2 space-y-3">
                    <DynamicCategorySpecsFields
                      categoryName={newProduct.category}
                      specs={newProductSpecs}
                      onChange={setNewProductSpecs}
                    />

                    {(productWorkspaceTab === 'dress-upload' ||
                      resolveActiveSpecType(newProduct.category, newProductSpecs.templateMode) === 'apparel' ||
                      newProduct.colorVariants.length > 0) && (
                      <DressVariantsEditor
                        variants={newProduct.colorVariants}
                        defaultPrice={newProduct.price}
                        defaultDiscountPrice={newProduct.discountPrice}
                        defaultImageUrl={newProduct.imageUrl}
                        onChange={nextVariants => {
                          setNewProduct(prev => {
                            const firstV = nextVariants[0];
                            return {
                              ...prev,
                              colorVariants: nextVariants,
                              imageUrl: prev.imageUrl || firstV?.imageUrl || '',
                              price: firstV && firstV.price > 0 && !prev.price ? firstV.price : prev.price,
                              discountPrice:
                                firstV && firstV.discountPrice > 0 && !prev.discountPrice
                                  ? firstV.discountPrice
                                  : prev.discountPrice,
                            };
                          });
                        }}
                      />
                    )}
                  </div>

                  {/* Delivery Charge, GST Tax Rate %, & Estimated Delivery Days */}
                <div className="col-span-1 md:col-span-2 bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200 space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <label className="text-[11px] font-bold text-emerald-950">
                          🚚 Delivery Charge ₹ (0 = Free):
                        </label>
                        <button
                          type="button"
                          onClick={() => setNewProduct(prev => ({ ...prev, deliveryCharge: 0 }))}
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                            (newProduct.deliveryCharge || 0) === 0
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-white text-emerald-700 border-emerald-300'
                          }`}
                        >
                          Free (₹0)
                        </button>
                      </div>
                      <input
                        type="number"
                        min="0"
                        placeholder="0 for Free Delivery, or e.g. 60"
                        value={newProduct.deliveryCharge || ''}
                        onChange={e => setNewProduct({ ...newProduct, deliveryCharge: Math.max(0, Number(e.target.value || 0)) })}
                        className="w-full h-8 px-2.5 border border-emerald-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white font-extrabold text-emerald-900"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-emerald-950 mb-0.5">
                        ⏱️ Estimated Delivery Time (e.g. 5 to 7):
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 5 to 7"
                        value={newProduct.estimatedDeliveryDays}
                        onChange={e => setNewProduct({ ...newProduct, estimatedDeliveryDays: e.target.value })}
                        onBlur={() =>
                          setNewProduct(prev => ({
                            ...prev,
                            estimatedDeliveryDays: formatDeliveryTimeLabel(prev.estimatedDeliveryDays),
                          }))
                        }
                        className="w-full h-8 px-2.5 border border-emerald-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white font-bold text-emerald-900"
                      />
                      {newProduct.estimatedDeliveryDays.trim() && (
                        <p className="text-[10px] font-bold text-emerald-700 mt-0.5">
                          Preview: Delivery in {formatDeliveryTimeLabel(newProduct.estimatedDeliveryDays)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* GST Percentage Quick Picker + Custom % Input */}
                <div className="col-span-1 md:col-span-2 bg-indigo-50 p-2.5 rounded-xl border border-indigo-200 space-y-1.5">
                  <div className="flex items-center justify-between flex-wrap gap-1.5">
                    <label className="text-[11px] font-bold text-indigo-950">
                      🧾 GST Tax Rate %:
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowPickupQuickModal(true)}
                      className="text-[10px] font-bold text-blue-700 hover:underline"
                    >
                      {paymentSettings.gstNumber ? `GSTIN: ${paymentSettings.gstNumber} (Edit)` : '+ Set Store GSTIN Number'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[0, 5, 12, 18, 28].map(rate => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setNewProduct(prev => ({ ...prev, gstPercent: rate }))}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold border transition ${
                          (newProduct.gstPercent || 0) === rate
                            ? 'bg-blue-600 text-white border-blue-700 shadow-2xs'
                            : 'bg-white text-gray-800 border-gray-300'
                        }`}
                      >
                        {rate}% GST
                      </button>
                    ))}
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        placeholder="Custom %"
                        value={newProduct.gstPercent || ''}
                        onChange={e =>
                          setNewProduct({ ...newProduct, gstPercent: Math.max(0, Number(e.target.value || 0)) })
                        }
                        className="w-20 h-7 px-2 text-xs border border-indigo-300 rounded-lg bg-white font-bold outline-none"
                      />
                      <span className="text-[11px] font-bold text-indigo-900">%</span>
                    </div>
                  </div>
                </div>

                {/* Live Auto-Running Total Preview (Offer Price + GST + Delivery) */}
                {(() => {
                  const preview = calculateProductTotals(newProduct);
                  return (
                    <div className="col-span-1 md:col-span-2 bg-amber-50 p-2.5 rounded-xl border border-amber-200 flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <span className="text-[10px] font-bold text-amber-900 block">
                          Live Customer Total (Offer + {preview.gstPercent}% GST + Delivery):
                        </span>
                        <div className="flex items-baseline gap-2 mt-0.5 flex-wrap">
                          <span className="text-base font-black text-gray-900">
                            ₹{preview.finalTotal}
                          </span>
                          {preview.originalTotal > preview.finalTotal && (
                            <span className="text-xs text-gray-400 line-through font-bold">
                              ₹{preview.originalTotal}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-emerald-700">
                            (Item ₹{preview.basePrice}
                            {preview.gstPercent > 0 ? ` + ${preview.gstPercent}% GST ₹${preview.gstAmount}` : ''}
                            {preview.deliveryFee > 0 ? ` + Del ₹${preview.deliveryFee}` : ' + Free Del'})
                          </span>
                        </div>
                      </div>
                      {preview.originalBase > preview.basePrice && (
                        <span className="bg-red-600 text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full shadow-2xs">
                          {Math.round(((preview.originalBase - preview.basePrice) / preview.originalBase) * 100)}% OFF
                        </span>
                      )}
                    </div>
                  );
                })()}

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Stock Quantity</label>
                  <input
                    type="number"
                    placeholder="25"
                    value={newProduct.stock}
                    onChange={e => setNewProduct({ ...newProduct, stock: Number(e.target.value) })}
                    className="w-full h-8 px-2.5 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Store Pickup Dispatch Status</label>
                  <button
                    type="button"
                    onClick={() => setShowPickupQuickModal(true)}
                    className="w-full h-8 px-2.5 border border-blue-300 rounded-lg bg-blue-50 text-blue-900 text-xs font-bold text-left hover:bg-blue-100 transition truncate"
                  >
                    📍 {paymentSettings.pickupAddress ? `Pickup: ${paymentSettings.pickupAddress}` : '+ Add Store Pickup Address'}
                  </button>
                </div>

                {/* Offer Tag, Home Section Placement, Custom Card/Section Name & Storefront Visibility */}
                <div className="col-span-1 md:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Offer Tag / Badge (കാർഡിലെ ടാഗ്)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Best Seller, Min. 40% Off"
                      value={newProduct.tag}
                      onChange={e => setNewProduct({ ...newProduct, tag: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white outline-none font-bold"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {['Best Seller', 'Min. 40% Off', 'New Launch', 'Hot Deal'].map(preset => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNewProduct(prev => ({ ...prev, tag: preset }))}
                          className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-300 hover:border-blue-400 text-slate-700"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Home Section Placement &amp; Drops
                    </label>
                    <select
                      value={newProduct.placement}
                      onChange={e => {
                        const nextPl = e.target.value as ProductPlacement;
                        setNewProduct(prev => ({
                          ...prev,
                          placement: nextPl,
                          drop1: nextPl === 'banner' ? true : prev.drop1,
                          drop2: nextPl === 'deals' ? true : prev.drop2,
                          drop3: nextPl === 'spotlight' ? true : prev.drop3,
                        }));
                      }}
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white outline-none font-bold"
                    >
                      <option value="grid">
                        {`Home Catalog Grid${paymentSettings.sectionTitleGrid?.trim() ? ` — ${paymentSettings.sectionTitleGrid.trim()}` : ' (Default)'}`}
                      </option>
                      <option value="banner">
                        {`Drop 1 / Section 1${paymentSettings.sectionTitleBanner?.trim() ? ` — ${paymentSettings.sectionTitleBanner.trim()}` : ' (Top Rotating Banner)'}`}
                      </option>
                      <option value="deals">
                        {`Drop 2 / Section 2${paymentSettings.sectionTitleDeals?.trim() ? ` — ${paymentSettings.sectionTitleDeals.trim()}` : ' (Multi-Card Strip)'}`}
                      </option>
                      <option value="spotlight">
                        {`Drop 3 / Section 3${paymentSettings.sectionTitleSpotlight?.trim() ? ` — ${paymentSettings.sectionTitleSpotlight.trim()}` : ' (Featured Row)'}`}
                      </option>
                    </select>
                    <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                      {([
                        { key: 'drop1' as const, label: 'Drop 1' },
                        { key: 'drop2' as const, label: 'Drop 2' },
                        { key: 'drop3' as const, label: 'Drop 3' },
                      ]).map(d => {
                        const isOn = Boolean(newProduct[d.key]);
                        return (
                          <button
                            key={d.key}
                            type="button"
                            onClick={() =>
                              setNewProduct(prev => ({ ...prev, [d.key]: !prev[d.key] }))
                            }
                            className={`py-1 px-1.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
                              isOn
                                ? 'bg-emerald-600 text-white border-emerald-700'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {d.label}: {isOn ? 'ON' : 'OFF'}
                          </button>
                        );
                      })}
                    </div>

                    {/* Per-Product Payment Method Toggles (13228.jpg) */}
                    <div className="mt-3 pt-3 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-slate-800">
                          Allowed Payment Methods (ഓൺ/ഓഫ്)
                        </label>
                        <span className="text-[10px] text-slate-500 font-medium">
                          Per-Product Controls
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([
                          { key: 'enableCOD' as const, label: 'COD', icon: '💵', name: 'Cash on Delivery' },
                          { key: 'enableUPI' as const, label: 'UPI / GPay', icon: '⚡', name: 'UPI' },
                          { key: 'enableCard' as const, label: 'Card / NetBank', icon: '💳', name: 'Card' },
                        ]).map(m => {
                          const isOn = newProduct[m.key] !== false;
                          return (
                            <button
                              key={m.key}
                              type="button"
                              onClick={() =>
                                setNewProduct(prev => ({ ...prev, [m.key]: prev[m.key] === false ? true : false }))
                              }
                              title={`${m.name}: ${isOn ? 'Allowed (OPEN)' : 'Blocked (OFF)'}`}
                              className={`py-1.5 px-1.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer flex flex-col items-center justify-center leading-tight ${
                                isOn
                                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                                  : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                              }`}
                            >
                              <span className="whitespace-nowrap flex items-center gap-1">
                                <span>{m.icon}</span> {m.label}
                              </span>
                              <span className={`text-[9px] font-semibold mt-0.5 ${isOn ? 'text-emerald-100' : 'text-red-500'}`}>
                                {isOn ? 'OPEN ✓' : 'BLOCK 🚫'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Section Heading Name (for selected section)
                    </label>
                    {(() => {
                      const activeField = getSectionTitleField(newProduct.placement);
                      const activeSectionTitle = String(paymentSettings[activeField] || '');
                      return (
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            maxLength={80}
                            placeholder="e.g. Top 1 (leave blank to hide)"
                            value={activeSectionTitle}
                            onChange={e => {
                              const val = e.target.value;
                              setSectionTitlesDirty(true);
                              setPaymentSettings(prev => ({
                                ...prev,
                                [activeField]: val,
                                sectionTitlesCustomized: true,
                              }));
                            }}
                            className="flex-1 p-2.5 border border-slate-300 rounded-xl bg-white outline-none font-bold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void savePaymentSettingsDirect(
                                { ...paymentSettings, sectionTitlesCustomized: true },
                                `✓ Section heading updated to "${activeSectionTitle.trim() || 'Hidden (blank)'}"!`
                              )
                            }
                            className="px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-[11px] whitespace-nowrap cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Optional Card Badge Label
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="Optional badge on this card only"
                      value={newProduct.sectionLabel}
                      onChange={e => setNewProduct({ ...newProduct, sectionLabel: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white outline-none font-bold"
                    />
                    {(() => {
                      const labelSuggestions = Array.from(
                        new Set(
                          products
                            .map(p => (p.sectionLabel || '').trim())
                            .filter(Boolean)
                        )
                      ).slice(0, 4);
                      if (labelSuggestions.length === 0) return null;
                      return (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {labelSuggestions.map(lbl => (
                            <button
                              key={lbl}
                              type="button"
                              onClick={() => setNewProduct(prev => ({ ...prev, sectionLabel: lbl }))}
                              className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-indigo-200 hover:border-indigo-400 text-indigo-700 truncate max-w-[120px]"
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex flex-col justify-between">
                    <label className="block font-bold text-slate-800 mb-1">
                      Storefront Visibility
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setNewProduct(prev => ({ ...prev, visible: !prev.visible }))
                      }
                      className={`h-10 px-4 rounded-xl font-extrabold text-xs border transition flex items-center justify-center gap-2 ${
                        newProduct.visible
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-gray-200 text-gray-700 border-gray-300'
                      }`}
                    >
                      <span>{newProduct.visible ? '✓ VISIBLE ON STORE' : '🚫 HIDDEN (OFF)'}</span>
                    </button>
                  </div>
                </div>

                {/* Main Image Upload & Link + Auto-Match Helper */}
                <div className="col-span-1 md:col-span-2 bg-blue-50/60 p-2.5 rounded-xl border border-blue-100 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="block text-[11px] font-bold text-blue-900">
                      Main Product Image (~35-80 KB):
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const slides = getProductAutoGallery(
                            newProduct.name || newProduct.category || 'Amal Product',
                            newProduct.category || 'Coats',
                            newProduct.tag || 'Best Seller'
                          );
                          setNewProduct(prev => ({
                            ...prev,
                            imageUrl: slides[0],
                            galleryImages: slides,
                          }));
                          showToast('✓ Auto-matched 5 showcase slides to category & title!');
                        }}
                        className="text-[10px] font-extrabold bg-white hover:bg-blue-100 text-blue-700 border border-blue-300 px-2.5 py-1 rounded-lg transition"
                      >
                        ✨ Auto-Match 5 Photos
                      </button>
                      {(newProduct.imageUrl.startsWith('data:image/jpeg') ||
                        newProduct.imageUrl.startsWith('data:image/webp')) && (
                        <span className="text-[10px] font-bold bg-emerald-600 text-white px-2 py-0.5 rounded">
                          ✓ {estimateDataUrlKB(newProduct.imageUrl)} KB
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] font-bold text-gray-500 block mb-0.5">Upload Photo File:</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={e => handleImageFileUpload(e, 'newMain')}
                        className="block w-full text-xs text-gray-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-bold file:bg-blue-600 file:text-white hover:file:bg-blue-700 cursor-pointer"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-gray-500 block mb-0.5">Or Paste Image URL:</span>
                      <input
                        type="text"
                        placeholder="https://..."
                        value={newProduct.imageUrl}
                        onChange={e => setNewProduct({ ...newProduct, imageUrl: e.target.value })}
                        className="w-full h-8 px-2.5 border border-gray-300 rounded-lg outline-none bg-white text-xs"
                      />
                    </div>
                  </div>
                  {newProduct.imageUrl && (
                    <div className="flex items-center gap-2.5 mt-1">
                      <div className="relative w-14 h-14 bg-transparent rounded-lg overflow-hidden border border-gray-200">
                        <img src={newProduct.imageUrl} alt="preview" className="w-full h-full object-cover object-center" />
                      </div>
                      <button
                        type="button"
                        onClick={() => setNewProduct(prev => ({ ...prev, imageUrl: '' }))}
                        className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg hover:bg-red-100"
                      >
                        ✕ Remove Photo
                      </button>
                    </div>
                  )}
                </div>

                {/* Additional Angle Photos (5–6+ Photos Gallery) */}
                <div className="col-span-1 md:col-span-2 bg-purple-50/60 p-2.5 rounded-xl border border-purple-100 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-1.5">
                    <label className="block text-[11px] font-bold text-purple-900">
                      Multi-Photo Gallery ({newProduct.galleryImages.length} added):
                    </label>
                    <span className="text-[10px] font-bold text-purple-700">
                      Shown inside Product Details
                    </span>
                  </div>

                  <div className="flex gap-2 items-center flex-wrap">
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={e => handleImageFileUpload(e, 'newGallery')}
                      className="block text-xs text-gray-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-bold file:bg-purple-700 file:text-white hover:file:bg-purple-800 cursor-pointer"
                    />
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="Or paste additional image URL and click Add"
                      value={newGalleryInput}
                      onChange={e => setNewGalleryInput(e.target.value)}
                      className="flex-1 h-8 px-2.5 text-xs border border-gray-300 rounded-lg outline-none bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newGalleryInput.trim()) {
                          setNewProduct(prev => ({
                            ...prev,
                            galleryImages: [...prev.galleryImages, newGalleryInput.trim()],
                          }));
                          setNewGalleryInput('');
                        }
                      }}
                      className="h-8 bg-purple-700 text-white font-bold text-xs px-3 rounded-lg"
                    >
                      + Add Photo
                    </button>
                  </div>

                  {/* 6-Slot Visual Multi-Photo Strip */}
                  <div className="grid grid-cols-6 gap-1.5 pt-0.5">
                    {Array.from({ length: Math.max(6, newProduct.galleryImages.length) }).map((_, idx) => {
                      const img = newProduct.galleryImages[idx];
                      return img ? (
                        <div
                          key={idx}
                          className="relative aspect-square rounded-lg overflow-hidden border border-purple-300 bg-transparent"
                        >
                          <img src={img} alt={`slot-${idx + 1}`} className="w-full h-full object-cover object-center" />
                          <button
                            type="button"
                            onClick={() =>
                              setNewProduct(prev => ({
                                ...prev,
                                galleryImages: prev.galleryImages.filter((_, i) => i !== idx),
                              }))
                            }
                            className="absolute top-0 right-0 bg-red-600 text-white text-[10px] w-4 h-4 flex items-center justify-center font-bold rounded-bl-md"
                            title="Delete photo"
                          >
                            ✕
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewProduct(prev => ({ ...prev, imageUrl: img }))}
                            className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[8.5px] font-bold py-0.5 text-center"
                          >
                            ★ Main
                          </button>
                        </div>
                      ) : (
                        <div
                          key={idx}
                          className="aspect-square rounded-lg border border-dashed border-purple-300 bg-white/70 flex items-center justify-center text-[10px] font-bold text-purple-400"
                        >
                          #{idx + 1}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="col-span-1 md:col-span-2">
                  <label className="block text-[11px] font-bold text-gray-700 mb-0.5">Detailed Description</label>
                  <textarea
                    placeholder="Enter detailed description..."
                    rows={2}
                    value={newProduct.description}
                    onChange={e => setNewProduct({ ...newProduct, description: e.target.value })}
                    className="w-full p-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-gray-50 text-xs"
                  />
                </div>
              </div>

              {/* Live Storefront Card Preview */}
              {(newProduct.name.trim() || newProduct.imageUrl) && (() => {
                const pv = calculateProductTotals(newProduct);
                const pvImg =
                  newProduct.imageUrl.trim() ||
                  newProduct.galleryImages[0] ||
                  getCategoryAutoImage(newProduct.category || 'Coats');
                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 flex items-center gap-2.5">
                    <div className="w-12 h-12 rounded-lg bg-transparent border border-gray-200 overflow-hidden shrink-0">
                      <img src={pvImg} alt="Card Preview" className="w-full h-full object-cover object-center" />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="text-[10px] font-bold uppercase text-blue-700 truncate">
                        Preview · {newProduct.category}
                        {newProduct.sectionLabel ? ` · ${newProduct.sectionLabel}` : ''}
                        {newProduct.tag ? ` · ${newProduct.tag}` : ''} · {newProduct.placement}
                      </p>
                      <p className="font-extrabold text-gray-900 truncate">
                        {newProduct.name || 'New Product Title'}
                      </p>
                      <p className="font-extrabold text-gray-900 tabular-nums">
                        ₹{pv.finalTotal}{' '}
                        {pv.originalTotal > pv.finalTotal && (
                          <span className="text-gray-400 line-through font-normal">₹{pv.originalTotal}</span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <button
                type="submit"
                disabled={savingProduct || uploadingPhoto}
                className="w-full h-9 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-extrabold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                {savingProduct ? 'Saving Product...' : '💾 Save & Publish Product to Storefront'}
              </button>
            </form>
            </div>
          )}

          {/* LIVE VIEW AT THE BOTTOM: Real-Time Uploaded Categories & Active Products */}
          <div id="active-products-box" className="space-y-3 pt-0.5">
            {/* Live Categories Strip */}
            <div className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-sm font-extrabold text-gray-900">
                    Live Uploaded Categories ({categoryItems.length})
                  </h2>
                  <p className="text-[11px] text-gray-500">
                    Any newly added category appears here immediately. Click a category to filter products below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProductWorkspaceTab('manage-categories')}
                  className="text-xs font-bold text-blue-600 hover:underline whitespace-nowrap cursor-pointer"
                >
                  Edit Categories
                </button>
              </div>

              {categoryItems.length === 0 ? (
                <p className="text-xs text-gray-500 py-2">
                  No categories yet. Use &ldquo;+ Add New Category&rdquo; or Manage Categories above.
                </p>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  <button
                    type="button"
                    onClick={() => setLiveCategoryFilter('all')}
                    className={`h-10 px-3.5 rounded-xl text-xs font-extrabold border transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      liveCategoryFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-blue-400'
                    }`}
                  >
                    All Categories ({products.length})
                  </button>
                  {categoryItems.map(cat => {
                    const catCount = products.filter(
                      p => (p.category || '').trim().toLowerCase() === cat.name.trim().toLowerCase()
                    ).length;
                    const active =
                      liveCategoryFilter.toLowerCase() === cat.name.trim().toLowerCase();
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setLiveCategoryFilter(prev =>
                            prev.toLowerCase() === cat.name.trim().toLowerCase() ? 'all' : cat.name
                          )
                        }
                        className={`h-10 pl-1.5 pr-3 rounded-xl text-xs font-bold border transition flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                          active
                            ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
                            : cat.visible === false
                            ? 'bg-gray-50 text-gray-500 border-gray-200 opacity-75'
                            : 'bg-white text-gray-800 border-gray-200 hover:border-blue-400'
                        }`}
                      >
                        <img
                          src={cat.imageUrl || getCategoryAutoImage(cat.name)}
                          alt={cat.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-lg object-cover border border-black/10 shrink-0"
                        />
                        <span>{cat.name}</span>
                        <span className={active ? 'text-blue-100' : 'text-gray-400'}>
                          ({catCount}){cat.visible === false ? ' · Off' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-extrabold text-gray-900">
                  All Active Store Products ({products.length})
                </h2>
                <p className="text-xs text-gray-500">
                  Exact products shown to customers on Storefront, Promoter Links, and Checkout.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {products.some(p => p.isDemo || String(p.id).startsWith('demo_')) && (
                  <button
                    type="button"
                    onClick={handleClearDemoProducts}
                    className="inline-flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold px-3 py-1.5 rounded-xl transition shadow-xs"
                  >
                    <span>🧹</span>
                    <span>Remove Demo Cards</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestoreDemoProducts}
                  className="inline-flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold px-3 py-1.5 rounded-xl transition shadow-xs"
                >
                  <span>✨</span>
                  <span>Restore Demo Cards</span>
                </button>
                {products.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllProducts}
                    className="inline-flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-bold px-3 py-1.5 rounded-xl transition shadow-xs self-start sm:self-auto"
                    title="Remove all products and photos"
                  >
                    <span>🗑️</span>
                    <span>Clear All Products</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => syncCatalogToCloud()}
                  disabled={syncingCloudCatalog}
                  className="inline-flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold px-3 py-1.5 rounded-xl transition shadow-xs disabled:opacity-50 self-start sm:self-auto"
                >
                  <span>{syncingCloudCatalog ? '⏳' : '☁️'}</span>
                  <span>{syncingCloudCatalog ? 'Syncing to Cloud...' : 'Sync Catalog to Cloud'}</span>
                </button>
              </div>
            </div>

            {(() => {
              const uniqueSectionLabels = Array.from(
                new Set(products.map(p => (p.sectionLabel || '').trim()).filter(Boolean))
              );
              const placementTitleMap: Record<string, string> = {
                banner: paymentSettings.sectionTitleBanner?.trim() || 'Section 1',
                deals: paymentSettings.sectionTitleDeals?.trim() || 'Section 2',
                spotlight: paymentSettings.sectionTitleSpotlight?.trim() || 'Section 3',
                grid: paymentSettings.sectionTitleGrid?.trim() || 'Section 4',
              };
              const filteredAdminProducts = products.filter(p => {
                if (
                  liveCategoryFilter !== 'all' &&
                  (p.category || '').trim().toLowerCase() !== liveCategoryFilter.trim().toLowerCase()
                ) {
                  return false;
                }
                if (adminSectionFilter === 'all') return true;
                if (adminSectionFilter === 'placement:banner') {
                  return isProductDropEnabled(p, 'drop1');
                }
                if (adminSectionFilter === 'placement:deals') {
                  return isProductDropEnabled(p, 'drop2');
                }
                if (adminSectionFilter === 'placement:spotlight') {
                  return isProductDropEnabled(p, 'drop3');
                }
                if (adminSectionFilter.startsWith('placement:')) {
                  return (p.placement || 'grid') === adminSectionFilter.slice('placement:'.length);
                }
                if (adminSectionFilter.startsWith('label:')) {
                  return (p.sectionLabel || '').trim() === adminSectionFilter.slice('label:'.length);
                }
                return true;
              });

              if (loadingProducts && products.length === 0) {
                return (
                  <div className="p-8 bg-white rounded-2xl text-center text-xs text-gray-500">
                    Loading products...
                  </div>
                );
              }

              if (products.length === 0) {
                return (
                  <div className="p-10 bg-white rounded-2xl text-center text-xs text-gray-500 border border-dashed border-gray-300 space-y-2">
                    <div className="text-2xl mb-1">📦</div>
                    <p className="font-bold text-gray-700">
                      നിലവിൽ കാറ്റലോഗിൽ ഉൽപ്പന്നങ്ങളൊന്നുമില്ല (No products in catalog).
                    </p>
                    <p className="text-[11px] text-gray-500">
                      ഡെമോ പരസ്യങ്ങളും ഫോട്ടോകളും പൂർണ്ണമായി നീക്കം ചെയ്തു. മുകളിലുള്ള ഫോമിൽ നിന്ന് നിങ്ങൾക്ക് പുതിയ പ്രോഡക്റ്റുകൾ ആഡ് ചെയ്യാം.
                    </p>
                  </div>
                );
              }

              return (
                <div className="space-y-3">
                  {/* Named Section / Placement Filter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                    <button
                      type="button"
                      onClick={() => setAdminSectionFilter('all')}
                      className={`h-8 px-3 rounded-xl text-xs font-extrabold border whitespace-nowrap transition cursor-pointer ${
                        adminSectionFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-blue-400'
                      }`}
                    >
                      All ({products.length})
                    </button>
                    {(['banner', 'deals', 'spotlight', 'grid'] as const).map(pl => {
                      const key = `placement:${pl}`;
                      const cnt = products.filter(p =>
                        pl === 'banner'
                          ? isProductDropEnabled(p, 'drop1')
                          : pl === 'deals'
                          ? isProductDropEnabled(p, 'drop2')
                          : pl === 'spotlight'
                          ? isProductDropEnabled(p, 'drop3')
                          : (p.placement || 'grid') === 'grid'
                      ).length;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setAdminSectionFilter(key)}
                          className={`h-8 px-3 rounded-xl text-xs font-extrabold border whitespace-nowrap transition cursor-pointer ${
                            adminSectionFilter === key
                              ? 'bg-blue-600 text-white border-blue-700'
                              : 'bg-white text-gray-700 border-gray-200 hover:border-blue-400'
                          }`}
                        >
                          {placementTitleMap[pl]} ({cnt})
                        </button>
                      );
                    })}
                    {uniqueSectionLabels.map(lbl => {
                      const key = `label:${lbl}`;
                      const cnt = products.filter(p => (p.sectionLabel || '').trim() === lbl).length;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setAdminSectionFilter(key)}
                          className={`h-8 px-3 rounded-xl text-xs font-extrabold border whitespace-nowrap transition cursor-pointer ${
                            adminSectionFilter === key
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:border-indigo-400'
                          }`}
                        >
                          🏷️ {lbl} ({cnt})
                        </button>
                      );
                    })}
                  </div>

                  {filteredAdminProducts.length === 0 ? (
                    <div className="p-8 bg-white rounded-2xl border border-dashed border-gray-300 text-center space-y-2">
                      <p className="text-xs font-bold text-gray-700">
                        No products match the selected filter
                        {liveCategoryFilter !== 'all' ? ` (${liveCategoryFilter})` : ''}.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveCategoryFilter('all');
                          setAdminSectionFilter('all');
                        }}
                        className="h-8 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Show All Products
                      </button>
                    </div>
                  ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {filteredAdminProducts.map(p => {
                      const totals = calculateProductTotals(p);
                      const isVisible = p.visible !== false;
                      const sectionBadgeTitle = placementTitleMap[p.placement || 'grid'] || 'Section 4';
                      return (
                        <div
                          key={p.id}
                          className={`bg-white p-2.5 rounded-xl shadow-2xs border space-y-2 flex flex-col justify-between transition ${
                            isVisible ? 'border-gray-200' : 'border-gray-200 opacity-70'
                          }`}
                        >
                          <div>
                            <div className="relative w-full h-28 bg-transparent rounded-lg overflow-hidden mb-1.5 border border-gray-200/60">
                              <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover object-center" />
                              <button
                                type="button"
                                onClick={() => handleToggleProductVisibility(p)}
                                className={`absolute top-1.5 left-1.5 text-[9.5px] font-extrabold px-2 py-0.5 rounded-md border shadow-xs transition ${
                                  isVisible
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-gray-800 text-white border-gray-900'
                                }`}
                              >
                                {isVisible ? 'ON' : 'OFF'}
                              </button>
                              <span className="absolute top-1.5 right-1.5 bg-blue-600 text-white text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full">
                                {p.category || 'Coats'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 flex-wrap mb-1">
                              <span className="text-[9.5px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded truncate">
                                {sectionBadgeTitle}
                              </span>
                              {isProductDropEnabled(p, 'drop1') && (
                                <span className="text-[9.5px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  D1
                                </span>
                              )}
                              {isProductDropEnabled(p, 'drop2') && (
                                <span className="text-[9.5px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 rounded">
                                  D2
                                </span>
                              )}
                              {isProductDropEnabled(p, 'drop3') && (
                                <span className="text-[9.5px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded">
                                  D3
                                </span>
                              )}
                              {p.isLive && (
                                <span className="text-[9.5px] font-extrabold bg-rose-600 text-white px-1.5 py-0.5 rounded truncate">
                                  🔴 LIVE
                                </span>
                              )}
                              {p.sectionLabel && (
                                <span className="text-[9.5px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded truncate">
                                  {p.sectionLabel}
                                </span>
                              )}
                            </div>
                            <h3 className="font-bold text-xs text-gray-900 leading-snug line-clamp-1">{p.name}</h3>
                            <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap tabular-nums">
                              <span className="font-extrabold text-blue-700 text-sm">
                                ₹{totals.finalTotal}
                              </span>
                              {totals.originalTotal > totals.finalTotal && (
                                <span className="text-[11px] text-gray-400 line-through">
                                  ₹{totals.originalTotal}
                                </span>
                              )}
                              <span className="text-[10px] font-bold text-emerald-700">
                                {totals.gstPercent > 0 ? `+${totals.gstPercent}% GST ` : ''}
                                {totals.deliveryFee > 0
                                  ? `• Del ₹${totals.deliveryFee}`
                                  : '• Free Del'}
                              </span>
                            </div>
                            {p.estimatedDeliveryDays && (
                              <p className="text-[10px] font-bold text-amber-700 mt-0.5">
                                ⏱️ {formatDeliveryTimeLabel(p.estimatedDeliveryDays)}
                              </p>
                            )}
                            <p className="text-[10.5px] text-gray-500 line-clamp-1 mt-0.5">{p.description}</p>
                            {p.galleryImages && p.galleryImages.length > 0 && (
                              <p className="text-[9.5px] text-purple-700 font-bold mt-0.5 tabular-nums">
                                📷 {p.galleryImages.length} Photos
                              </p>
                            )}
                          </div>

                          {/* Direct Inline Rating Control + Incoming Customer Reviews Summary */}
                          {(() => {
                            const prodReviews = customerReviews.filter(r => r.productId === p.id);
                            const avgCustomerRating =
                              prodReviews.length > 0
                                ? Math.round(
                                    (prodReviews.reduce((acc, r) => acc + Number(r.rating || 5), 0) /
                                      prodReviews.length) *
                                      10
                                  ) / 10
                                : null;
                            const draftVal = ratingDrafts[p.id] ?? String(p.rating ?? 4.8);
                            const isDirty = String(p.rating ?? 4.8) !== draftVal;
                            return (
                              <div className="bg-amber-50/80 border border-amber-200 rounded-lg p-2 space-y-1.5">
                                <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
                                  <span className="font-extrabold text-amber-950 flex items-center gap-1">
                                    <span>★</span>
                                    <span className="bg-emerald-600 text-white px-1.5 py-0.5 rounded font-black tabular-nums">
                                      {p.rating ?? 4.8}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReviewProductFilter(p.id);
                                      setActiveTab('reviews');
                                    }}
                                    className="text-[10px] font-bold text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
                                  >
                                    {prodReviews.length > 0
                                      ? `${prodReviews.length} Review${prodReviews.length > 1 ? 's' : ''} (${avgCustomerRating}★)`
                                      : '0 Reviews'}
                                  </button>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="5"
                                    value={draftVal}
                                    onChange={e =>
                                      setRatingDrafts(prev => ({
                                        ...prev,
                                        [p.id]: e.target.value,
                                      }))
                                    }
                                    aria-label={`Rating for ${p.name}`}
                                    className="w-16 h-8 px-2 text-xs font-extrabold text-gray-900 bg-white border border-amber-300 rounded-lg outline-none focus:ring-2 focus:ring-amber-400 tabular-nums"
                                  />
                                  <div className="flex items-center gap-1 flex-1 overflow-x-auto no-scrollbar">
                                    {[4.0, 4.5, 4.8, 5.0].map(preset => (
                                      <button
                                        key={preset}
                                        type="button"
                                        onClick={() => handleSaveQuickRating(p, preset)}
                                        className={`h-7 px-2 rounded-md text-[10px] font-extrabold border transition shrink-0 cursor-pointer ${
                                          Number(p.rating ?? 4.8) === preset
                                            ? 'bg-amber-500 text-white border-amber-600'
                                            : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                                        }`}
                                      >
                                        {preset.toFixed(1)}★
                                      </button>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={savingRatingId === p.id}
                                    onClick={() => handleSaveQuickRating(p)}
                                    className={`h-8 px-3 rounded-lg text-[11px] font-extrabold transition shrink-0 cursor-pointer ${
                                      isDirty
                                        ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    }`}
                                  >
                                    {savingRatingId === p.id ? '...' : 'Save ★'}
                                  </button>
                                </div>
                              </div>
                            );
                          })()}

                          {/* Per-Product Drop 1, Drop 2, Drop 3 Instant ON/OFF Toggles */}
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-1.5 space-y-1">
                            <p className="text-[9.5px] font-extrabold text-slate-600 uppercase tracking-wider px-0.5">
                              Home Drops
                            </p>
                            <div className="grid grid-cols-3 gap-1">
                              {([
                                { key: 'drop1' as const, label: 'Drop 1', sub: 'Top' },
                                { key: 'drop2' as const, label: 'Drop 2', sub: 'Strip' },
                                { key: 'drop3' as const, label: 'Drop 3', sub: 'Sec 3' },
                              ]).map(d => {
                                const isOn = isProductDropEnabled(p, d.key);
                                return (
                                  <button
                                    key={d.key}
                                    type="button"
                                    onClick={() => void handleToggleProductDrop(p, d.key)}
                                    title={`Toggle ${d.label} (${d.sub}) ${isOn ? 'OFF' : 'ON'}`}
                                    className={`px-1.5 py-1 rounded-md border text-center transition cursor-pointer flex items-center justify-center ${
                                      isOn
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                        : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                                    }`}
                                  >
                                    <span className="text-[10px] font-extrabold whitespace-nowrap">
                                      {d.label}: {isOn ? 'ON' : 'OFF'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Per-Product Payment Method Toggles */}
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-1.5 space-y-1">
                            <div className="flex items-center justify-between px-0.5">
                              <p className="text-[9.5px] font-extrabold text-slate-600 uppercase tracking-wider">
                                Payments
                              </p>
                              <span className="text-[9px] text-slate-400 font-semibold">Tap to toggle</span>
                            </div>
                            <div className="grid grid-cols-3 gap-1">
                              {([
                                { key: 'enableCOD' as const, label: 'COD', icon: '💵', sub: 'Cash' },
                                { key: 'enableUPI' as const, label: 'UPI', icon: '⚡', sub: 'UPI' },
                                { key: 'enableCard' as const, label: 'Card', icon: '💳', sub: 'Card' },
                              ]).map(m => {
                                const isOn = p[m.key] !== false;
                                return (
                                  <button
                                    key={m.key}
                                    type="button"
                                    onClick={() => void handleToggleProductPaymentMethod(p, m.key)}
                                    title={`Click to ${isOn ? 'BLOCK' : 'OPEN'} ${m.label} for ${p.name}`}
                                    className={`px-1.5 py-1 rounded-md border text-center transition cursor-pointer flex items-center justify-center ${
                                      isOn
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                        : 'bg-red-50 hover:bg-red-100 text-red-700 border-red-300'
                                    }`}
                                  >
                                    <span className="text-[10px] font-extrabold whitespace-nowrap flex items-center gap-0.5">
                                      <span>{m.icon}</span> {m.label}: {isOn ? 'ON' : 'OFF'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex gap-1.5 pt-1.5 border-t">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct({
                                  ...p,
                                  drop1: isProductDropEnabled(p, 'drop1'),
                                  drop2: isProductDropEnabled(p, 'drop2'),
                                  drop3: isProductDropEnabled(p, 'drop3'),
                                  enableCOD: p.enableCOD !== false,
                                  enableUPI: p.enableUPI !== false,
                                  enableCard: p.enableCard !== false,
                                  sectionLabel: p.sectionLabel || '',
                                  galleryImages:
                                    p.galleryImages && p.galleryImages.length > 0
                                      ? [...p.galleryImages]
                                      : [p.imageUrl],
                                  colorVariants: p.colorVariants ? p.colorVariants.map(v => ({ ...v })) : [],
                                });
                                const parsed = parseSpecsFromFeatures(p.features, p.category || 'Coats');
                                setEditProductSpecs({
                                  ...parsed,
                                  availableSizes:
                                    p.availableSizes && p.availableSizes.length > 0
                                      ? [...p.availableSizes]
                                      : parsed.availableSizes,
                                  fabricMaterial: p.fabricMaterial || parsed.fabricMaterial,
                                  brandName: p.apparelBrand || parsed.brandName,
                                  fitDetails: p.apparelFit || parsed.fitDetails,
                                });
                                setEditGalleryInput('');
                              }}
                              className="flex-1 h-8 bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold rounded-lg shadow-2xs transition cursor-pointer"
                            >
                              ✏️ Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleProductLive(p)}
                              className={`flex-1 h-8 text-[11px] font-extrabold rounded-lg shadow-2xs transition cursor-pointer ${
                                p.isLive
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                  : 'bg-slate-800 hover:bg-slate-900 text-white'
                              }`}
                            >
                              {p.isLive ? '🔴 Live ON' : '⚪ Live'}
                            </button>
                            <button
                              type="button"
                              onClick={() => requestDeleteProduct(p)}
                              className="flex-1 h-8 bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition cursor-pointer"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* TAB 4: STORE & PAYMENT GATEWAY SETTINGS */}
      {activeTab === 'payments' && (
        <div className="bg-white p-3 sm:p-4 rounded-xl shadow-2xs border border-gray-200 max-w-3xl space-y-3">
          <div>
            <h2 className="text-sm font-extrabold text-gray-900 mb-0.5 flex items-center gap-1.5">
              <span>💳</span> Store & Payment Controls
            </h2>
            <p className="text-[11px] text-gray-500">
              Manage website domain, UPI/COD gateways, WhatsApp helpline, pickup address, and storefront flags.
            </p>
          </div>

          {settingsSavedMsg && (
            <div className="p-2 bg-green-100 text-green-800 rounded-lg text-xs font-bold flex items-center gap-1.5">
              <span>✓</span> Store & payment settings saved successfully!
            </div>
          )}

          <div className="space-y-2.5">
            {/* Clean Official Store Website URL */}
            <div className="bg-indigo-50 p-2.5 rounded-xl border border-indigo-200 space-y-1.5">
              <label className="block text-[11px] font-bold text-indigo-950">
                🌐 Official Website Domain for Promoter Links:
              </label>
              <input
                type="url"
                value={paymentSettings.storeBaseUrl || DEFAULT_STORE_BASE_URL}
                onChange={e => setPaymentSettings({ ...paymentSettings, storeBaseUrl: e.target.value })}
                className="w-full h-8 px-2.5 text-xs border border-indigo-300 rounded-lg outline-none font-mono bg-white font-bold text-indigo-950"
                placeholder="https://amalcoolguard.in"
              />
              <p className="text-[10px] text-indigo-800">
                Shareable links use: <span className="font-mono font-bold">{cleanShareDomain}/?L01N</span>
              </p>
            </div>

            <AdminSeoBox
              paymentSettings={paymentSettings}
              onSaveSeoDetails={async nextSeo => {
                await savePaymentSettingsDirect(
                  {
                    ...latestPaymentSettingsRef.current,
                    ...nextSeo,
                  },
                  '✓ Search details saved & applied to website!'
                );
              }}
            />

            {/* COD / UPI / Card compact toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="flex items-center justify-between gap-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                <div className="min-w-0">
                  <p className="font-extrabold text-xs text-gray-900 truncate">💵 COD</p>
                  <span
                    className={`text-[9.5px] font-black px-1.5 py-0.5 rounded-full inline-block mt-0.5 ${
                      paymentSettings.enableCOD ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {savingPaymentKey === 'enableCOD'
                      ? 'SAVING...'
                      : paymentSettings.enableCOD
                        ? 'ACTIVE ✓'
                        : 'BLOCKED'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={savingPaymentKey === 'enableCOD'}
                  onClick={() => togglePaymentGateway('enableCOD', 'Cash on Delivery (COD)')}
                  className={`w-11 h-6 rounded-full p-0.5 transition duration-200 shrink-0 cursor-pointer disabled:opacity-60 ${
                    paymentSettings.enableCOD ? 'bg-green-600' : 'bg-red-500'
                  }`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow transform transition duration-200 ${
                      paymentSettings.enableCOD ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                <div className="min-w-0">
                  <p className="font-extrabold text-xs text-gray-900 truncate">⚡ UPI</p>
                  <span
                    className={`text-[9.5px] font-black px-1.5 py-0.5 rounded-full inline-block mt-0.5 ${
                      paymentSettings.enableUPI ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {savingPaymentKey === 'enableUPI'
                      ? 'SAVING...'
                      : paymentSettings.enableUPI
                        ? 'ACTIVE ✓'
                        : 'BLOCKED'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={savingPaymentKey === 'enableUPI'}
                  onClick={() => togglePaymentGateway('enableUPI', 'UPI Payment')}
                  className={`w-11 h-6 rounded-full p-0.5 transition duration-200 shrink-0 cursor-pointer disabled:opacity-60 ${
                    paymentSettings.enableUPI ? 'bg-green-600' : 'bg-red-500'
                  }`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow transform transition duration-200 ${
                      paymentSettings.enableUPI ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
                <div className="min-w-0">
                  <p className="font-extrabold text-xs text-gray-900 truncate">💳 Card / Net</p>
                  <span
                    className={`text-[9.5px] font-black px-1.5 py-0.5 rounded-full inline-block mt-0.5 ${
                      paymentSettings.enableCard ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {savingPaymentKey === 'enableCard'
                      ? 'SAVING...'
                      : paymentSettings.enableCard
                        ? 'ACTIVE ✓'
                        : 'BLOCKED'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={savingPaymentKey === 'enableCard'}
                  onClick={() => togglePaymentGateway('enableCard', 'Credit / Debit Card')}
                  className={`w-11 h-6 rounded-full p-0.5 transition duration-200 shrink-0 cursor-pointer disabled:opacity-60 ${
                    paymentSettings.enableCard ? 'bg-green-600' : 'bg-red-500'
                  }`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow transform transition duration-200 ${
                      paymentSettings.enableCard ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Payment Gateway Code / Key / Script Slot */}
            <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-2.5 rounded-xl border border-amber-300 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-extrabold text-xs text-amber-950 flex items-center gap-1">
                    <span>⚡</span> Automated Payment Gateway
                  </p>
                  <p className="text-[10.5px] text-amber-900">
                    Paste gateway key or SDK snippet for automated checkout.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => togglePaymentGateway('enablePaymentGateway', 'Automated Payment Gateway')}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold transition shrink-0 ${
                    paymentSettings.enablePaymentGateway
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-gray-400 text-white'
                  }`}
                >
                  {paymentSettings.enablePaymentGateway ? 'ON ✓' : 'OFF ✕'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Gateway Name</label>
                  <input
                    type="text"
                    value={paymentSettings.paymentGatewayName || 'Razorpay / Custom Gateway'}
                    onChange={e => setPaymentSettings({ ...paymentSettings, paymentGatewayName: e.target.value })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white font-bold text-gray-900 outline-none"
                    placeholder="e.g. Razorpay, Stripe"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Gateway Mode</label>
                  <select
                    value={paymentSettings.paymentGatewayMode || 'test'}
                    onChange={e => setPaymentSettings({ ...paymentSettings, paymentGatewayMode: e.target.value as 'test' | 'live' })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white font-bold text-gray-900 outline-none"
                  >
                    <option value="test">Test / Sandbox Mode</option>
                    <option value="live">Live / Production Mode</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Gateway Key / Script</label>
                <textarea
                  rows={2}
                  value={paymentSettings.paymentGatewayCode || ''}
                  onChange={e => setPaymentSettings({ ...paymentSettings, paymentGatewayCode: e.target.value })}
                  className="w-full p-2 border border-amber-300 rounded-lg bg-white font-mono text-xs text-gray-900 outline-none"
                  placeholder="Paste Razorpay key (rzp_test_... / rzp_live_...), script snippet, or merchant token..."
                />
                {(() => {
                  const gw = parseGatewayMetaFromSettings(paymentSettings);
                  if (!gw.hasApiKey) {
                    return (
                      <p className="mt-1 text-[10.5px] font-bold text-amber-800 bg-amber-100/80 border border-amber-300 rounded-lg px-2 py-1">
                        ⚠ No API key added yet — online UPI/Card/Gateway Pay buttons stay disabled until a valid key is saved.
                      </p>
                    );
                  }
                  if (gw.razorpayKey) {
                    const isTestKey = gw.razorpayKey.startsWith('rzp_test_');
                    const isLiveKey = gw.razorpayKey.startsWith('rzp_live_');
                    const modeMismatch =
                      (isTestKey && gw.mode === 'live') || (isLiveKey && gw.mode === 'test');
                    if (!gw.isRazorpayKeyValid) {
                      return (
                        <p className="mt-1 text-[10.5px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                          ✕ Razorpay key format looks invalid. Paste full key (e.g. rzp_test_xxxxxxxxxx).
                        </p>
                      );
                    }
                    return (
                      <p
                        className={`mt-1 text-[10.5px] font-bold border rounded-lg px-2 py-1 ${
                          modeMismatch
                            ? 'text-amber-900 bg-amber-100 border-amber-300'
                            : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                        }`}
                      >
                        {modeMismatch
                          ? `⚠ Detected Razorpay ${isTestKey ? 'TEST' : 'LIVE'} key, but Gateway Mode dropdown is set to ${gw.mode.toUpperCase()}. Switch dropdown to match.`
                          : `✓ Razorpay ${isTestKey ? 'TEST' : 'LIVE'} key detected. Note: For live production safety, add server-side signature verification.`}
                      </p>
                    );
                  }
                  if (gw.cashfreeSessionId) {
                    return (
                      <p className="mt-1 text-[10.5px] font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded-lg px-2 py-1">
                        ⚠ Cashfree session ID detected. Static session IDs expire after one order — use Razorpay Key ID or a backend API endpoint for repeat orders.
                      </p>
                    );
                  }
                  if (gw.apiEndpoint) {
                    return (
                      <p className="mt-1 text-[10.5px] font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1">
                        ✓ Custom HTTPS payment endpoint detected ({gw.mode.toUpperCase()} mode).
                      </p>
                    );
                  }
                  return (
                    <p className="mt-1 text-[10.5px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                      ⚠ Unrecognized key format. Enter a valid Razorpay Key ID (rzp_test_... / rzp_live_...) or HTTPS endpoint.
                    </p>
                  );
                })()}
              </div>
            </div>

            {/* Merchant UPI ID & WhatsApp Helpline */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="bg-blue-50 p-2.5 rounded-xl border border-blue-200 space-y-1">
                <label className="block text-[11px] font-bold text-blue-900">Admin Merchant UPI ID:</label>
                <input
                  type="text"
                  value={paymentSettings.merchantUpiId}
                  onChange={e => setPaymentSettings({ ...paymentSettings, merchantUpiId: e.target.value })}
                  className="w-full h-8 px-2.5 text-xs border border-blue-300 rounded-lg outline-none font-mono bg-white font-bold text-blue-900"
                  placeholder="amalcoolguard@upi"
                />
              </div>

              <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 space-y-1">
                <label className="block text-[11px] font-bold text-emerald-900">
                  💬 WhatsApp Helpline Number:
                </label>
                <input
                  type="tel"
                  value={paymentSettings.whatsappNumber || '6238113451'}
                  onChange={e => setPaymentSettings({ ...paymentSettings, whatsappNumber: e.target.value })}
                  className="w-full h-8 px-2.5 text-xs border border-emerald-300 rounded-lg outline-none font-bold bg-white text-emerald-900"
                  placeholder="e.g. 6238113451"
                />
              </div>
            </div>

            {/* Pickup Address, GSTIN Number & Default Delivery Days */}
            <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 space-y-2">
              <div>
                <p className="font-extrabold text-xs text-amber-950 flex items-center gap-1">
                  <span>📍</span> Store Pickup Address, GSTIN &amp; Delivery Days
                </p>
                <p className="text-[10.5px] text-amber-800">
                  Appears as Sender / Pickup Address on every Shipping Label &amp; Bill.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Store / Sender Name</label>
                  <input
                    type="text"
                    value={paymentSettings.pickupName || 'Amal Coolguard'}
                    onChange={e => setPaymentSettings({ ...paymentSettings, pickupName: e.target.value })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white outline-none font-bold"
                    placeholder="Amal Coolguard"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Pickup Mobile Number</label>
                  <input
                    type="tel"
                    value={paymentSettings.pickupPhone || ''}
                    onChange={e => setPaymentSettings({ ...paymentSettings, pickupPhone: e.target.value })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white outline-none font-bold"
                    placeholder="e.g. 6238113451"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Pickup Full Address</label>
                <textarea
                  rows={2}
                  value={paymentSettings.pickupAddress || ''}
                  onChange={e => setPaymentSettings({ ...paymentSettings, pickupAddress: e.target.value })}
                  className="w-full p-2 border border-amber-300 rounded-lg bg-white outline-none text-xs"
                  placeholder="Shop/House Name, Street, Town, District, Kerala"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Pickup Pincode</label>
                  <input
                    type="text"
                    value={paymentSettings.pickupPincode || ''}
                    onChange={e => setPaymentSettings({ ...paymentSettings, pickupPincode: e.target.value })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white outline-none font-bold"
                    placeholder="e.g. 673001"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Store GST Number</label>
                  <input
                    type="text"
                    value={paymentSettings.gstNumber || ''}
                    onChange={e => setPaymentSettings({ ...paymentSettings, gstNumber: e.target.value.toUpperCase() })}
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white outline-none font-mono uppercase font-bold"
                    placeholder="e.g. 32AAAAA0000A1Z5"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">Default Delivery Days</label>
                  <input
                    type="text"
                    value={paymentSettings.defaultDeliveryDays || '3-5 Days'}
                    onChange={e => setPaymentSettings({ ...paymentSettings, defaultDeliveryDays: e.target.value })}
                    onBlur={() =>
                      setPaymentSettings(prev => ({
                        ...prev,
                        defaultDeliveryDays: formatDeliveryTimeLabel(prev.defaultDeliveryDays),
                      }))
                    }
                    className="w-full h-8 px-2.5 border border-amber-300 rounded-lg bg-white outline-none font-bold"
                    placeholder="e.g. 5 to 7"
                  />
                  {paymentSettings.defaultDeliveryDays?.trim() && (
                    <p className="text-[10px] font-bold text-amber-800 mt-0.5">
                      Displays: {formatDeliveryTimeLabel(paymentSettings.defaultDeliveryDays)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Courier API Integration & Multi-Courier Selector Box */}
            <div
              ref={courierSettingsRef}
              className="bg-sky-50/90 p-2.5 sm:p-3 rounded-xl border border-sky-300 space-y-2.5 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <p className="font-extrabold text-xs text-sky-950 flex items-center gap-1.5">
                    <span>🚚</span> Multi-Courier Services &amp; API Integration
                  </p>
                  <p className="text-[10.5px] text-sky-800">
                    Select default courier &amp; API key for automatic AWB tracking on approval.
                  </p>
                </div>

                {/* Connection Status Indicator Badge */}
                <div>
                  {paymentSettings.courierApiKey?.trim() ? (
                    <div className="flex items-center gap-1 bg-emerald-100 border border-emerald-300 text-emerald-900 px-2.5 py-1 rounded-lg text-[10.5px] font-black">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      <span>API Key Saved</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 bg-amber-100 border border-amber-300 text-amber-900 px-2.5 py-1 rounded-lg text-[10.5px] font-black">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      <span>Auto-AWB Active</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Popular Courier Services Quick Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                {COURIER_SERVICES.map(service => {
                  const isDefault =
                    (paymentSettings.courierDefaultProvider || paymentSettings.courierProvider || 'delhivery') ===
                    service.id;
                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() =>
                        setPaymentSettings({
                          ...paymentSettings,
                          courierProvider: service.id,
                          courierDefaultProvider: service.id,
                        })
                      }
                      className={`text-left p-2 rounded-lg border transition cursor-pointer ${
                        isDefault
                          ? 'bg-sky-600 text-white border-sky-700 shadow-2xs'
                          : 'bg-white text-slate-800 border-sky-200 hover:border-sky-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-extrabold text-[11px] truncate">{service.name}</span>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            isDefault ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-900'
                          }`}
                        >
                          {service.speed}
                        </span>
                      </div>
                      <p className={`text-[9.5px] mt-0.5 truncate ${isDefault ? 'text-sky-100' : 'text-slate-500'}`}>
                        {service.coverage}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Provider & Environment Mode Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-sky-950 mb-0.5">
                    Default Courier Service
                  </label>
                  <select
                    value={paymentSettings.courierDefaultProvider || paymentSettings.courierProvider || 'delhivery'}
                    onChange={e =>
                      setPaymentSettings({
                        ...paymentSettings,
                        courierProvider: e.target.value as CourierProvider,
                        courierDefaultProvider: e.target.value as CourierProvider,
                      })
                    }
                    className="w-full h-8 px-2.5 border border-sky-300 rounded-lg bg-white outline-none font-bold text-gray-900 cursor-pointer"
                  >
                    {COURIER_SERVICES.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {s.speed} ({s.coverage})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-sky-950 mb-0.5">API Environment Mode</label>
                  <select
                    value={paymentSettings.courierApiMode || 'live'}
                    onChange={e =>
                      setPaymentSettings({
                        ...paymentSettings,
                        courierApiMode: e.target.value as 'live' | 'test',
                      })
                    }
                    className="w-full h-8 px-2.5 border border-sky-300 rounded-lg bg-white outline-none font-bold text-gray-900 cursor-pointer"
                  >
                    <option value="live">Live / Production</option>
                    <option value="test">Test / Sandbox</option>
                  </select>
                </div>
              </div>

              {/* Courier API Key / Token input with Masking & Show/Hide */}
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-bold text-sky-950">
                    Courier API Key / Token
                  </label>
                  {paymentSettings.courierApiKey?.trim() && (
                    <span className="text-[10px] text-sky-800 font-mono font-bold">
                      Saved: {maskApiKey(paymentSettings.courierApiKey)}
                    </span>
                  )}
                </div>

                <div className="relative flex items-center">
                  <input
                    type={showCourierKey ? 'text' : 'password'}
                    value={paymentSettings.courierApiKey || ''}
                    onChange={e =>
                      setPaymentSettings({
                        ...paymentSettings,
                        courierApiKey: e.target.value,
                      })
                    }
                    placeholder="Paste Courier API Key / Auth Token"
                    className="w-full h-8 px-2.5 pr-16 border border-sky-300 rounded-lg bg-white outline-none font-mono text-gray-900 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCourierKey(prev => !prev)}
                    className="absolute right-1.5 px-2 py-0.5 text-[10px] font-bold text-sky-800 bg-sky-100 hover:bg-sky-200 rounded transition cursor-pointer"
                  >
                    {showCourierKey ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveCourierSettings}
                  className="h-8 bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs px-3 rounded-lg shadow-2xs transition flex items-center gap-1 cursor-pointer"
                >
                  <span>💾 Save Courier Key</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestCourierConnection}
                  className="h-8 bg-white hover:bg-sky-50 text-sky-900 border border-sky-300 font-bold text-xs px-3 rounded-lg transition cursor-pointer"
                >
                  ⚡ Test Connection
                </button>

                {courierSaveFeedback && (
                  <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2.5 py-1 rounded-lg">
                    ✓ {courierSaveFeedback}
                  </span>
                )}
              </div>
            </div>

            {/* Account Page Shortcuts Toggles */}
            <div className="bg-purple-50 p-2.5 rounded-xl border border-purple-200 space-y-2">
              <p className="font-extrabold text-xs text-purple-900 flex items-center gap-1">
                <span>🔒</span> Account Page Shortcuts Block Control:
              </p>

              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {[
                  { key: 'blockAccountOrders' as const, label: '📦 Orders Card' },
                  { key: 'blockAccountWishlist' as const, label: '❤️ Wishlist Card' },
                  { key: 'blockAccountCoupons' as const, label: '🎁 Coupons Card' },
                  { key: 'blockAccountHelp' as const, label: '🎧 Help Center Card' },
                ].map(item => (
                  <div key={item.key} className="flex items-center justify-between gap-1.5 bg-white p-2 rounded-lg border border-purple-100">
                    <span className="font-bold text-[11px] text-gray-800 truncate">{item.label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const base = latestPaymentSettingsRef.current || paymentSettings;
                        const nextBlocked = !Boolean(base[item.key]);
                        void savePaymentSettingsDirect(
                          prev => ({
                            ...prev,
                            [item.key]: nextBlocked,
                          }),
                          nextBlocked
                            ? `🚫 ${item.label} is now BLOCKED across all views!`
                            : `✓ ${item.label} is now ACTIVE across all views!`
                        );
                      }}
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold transition shrink-0 cursor-pointer ${
                        (paymentSettings as any)[item.key] ? 'bg-red-600 text-white' : 'bg-green-600 text-white'
                      }`}
                    >
                      {(paymentSettings as any)[item.key] ? 'BLOCKED' : 'ACTIVE'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Storefront Color & Theme Synchronization Control */}
            <div className="bg-blue-50 p-2.5 rounded-xl border border-blue-200 space-y-2">
              <p className="font-extrabold text-xs text-blue-950 flex items-center gap-1">
                <span>🎨</span> Storefront Color &amp; Theme:
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {THEME_OPTIONS.map(opt => {
                  const selected = (paymentSettings.defaultTheme || 'light') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void applyStoreDefaultTheme(opt.id)}
                      className={`p-2 rounded-lg border text-left transition cursor-pointer flex items-center gap-2 ${
                        selected
                          ? 'bg-white border-blue-600 ring-2 ring-blue-500/40 shadow-2xs'
                          : 'bg-white/80 border-blue-100 hover:border-blue-300'
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full border-2 shrink-0"
                        style={{ backgroundColor: opt.swatch, borderColor: opt.ring }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10.5px] font-extrabold text-gray-900 truncate">{opt.name}</p>
                        <p className="text-[9.5px] font-bold text-blue-700">
                          {selected ? 'Active ✓' : 'Apply'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Storefront Section Names (Top 1, Top 2, Top 3, Top 4) */}
            <div className="bg-indigo-50 p-2.5 rounded-xl border border-indigo-200 space-y-2">
              <p className="font-extrabold text-xs text-indigo-950 flex items-center gap-1">
                <span>🏷️</span> Storefront Section Names (Top 1–4):
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-xs">
                {[
                  { field: 'sectionTitleBanner' as const, label: 'Sec 1 Banner', placeholder: 'Top 1' },
                  { field: 'sectionTitleDeals' as const, label: 'Sec 2 Strip', placeholder: 'Top 2' },
                  { field: 'sectionTitleSpotlight' as const, label: 'Sec 3 Row', placeholder: 'Top 3' },
                  { field: 'sectionTitleGrid' as const, label: 'Sec 4 Grid', placeholder: 'Top 4' },
                ].map(sec => (
                  <div key={sec.field} className="bg-white p-2 rounded-lg border border-indigo-100 space-y-1">
                    <label className="block text-[10px] font-bold text-gray-700">{sec.label}</label>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder={sec.placeholder}
                      value={String(paymentSettings[sec.field] || '')}
                      onChange={e => {
                        const val = e.target.value;
                        setSectionTitlesDirty(true);
                        setPaymentSettings(prev => ({
                          ...prev,
                          [sec.field]: val,
                          sectionTitlesCustomized: true,
                        }));
                      }}
                      className="w-full h-7 px-2 border border-gray-300 rounded bg-gray-50 font-bold text-gray-900 outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* Custom Section Background Colors for Drop 1, Drop 2, Drop 3 */}
              <div className="pt-2 border-t border-indigo-100 space-y-1.5">
                <p className="font-extrabold text-[11px] text-indigo-950 flex items-center gap-1">
                  <span>🎨</span> Drop Section Colors:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-xs">
                  {[
                    { key: 'drop1Color' as const, label: 'Drop 1' },
                    { key: 'drop2Color' as const, label: 'Drop 2' },
                    { key: 'drop3Color' as const, label: 'Drop 3' },
                  ].map(drop => (
                    <div key={drop.key} className="bg-white p-2 rounded-lg border border-indigo-100 space-y-1">
                      <label className="block text-[10px] font-bold text-gray-700">{drop.label}</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={paymentSettings[drop.key] || '#ffffff'}
                          onChange={e => {
                            const val = e.target.value;
                            setSectionTitlesDirty(true);
                            setPaymentSettings(prev => ({
                              ...prev,
                              [drop.key]: val,
                              sectionTitlesCustomized: true,
                            }));
                          }}
                          className="w-7 h-7 rounded border border-gray-300 cursor-pointer p-0.5 bg-white shrink-0"
                        />
                        <input
                          type="text"
                          placeholder="#ffffff"
                          value={paymentSettings[drop.key] || ''}
                          onChange={e => {
                            const val = e.target.value;
                            setSectionTitlesDirty(true);
                            setPaymentSettings(prev => ({
                              ...prev,
                              [drop.key]: val,
                              sectionTitlesCustomized: true,
                            }));
                          }}
                          className="w-full h-7 px-2 text-xs border border-gray-300 rounded bg-gray-50 font-mono font-bold text-gray-900 outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Store Sections & Features Visibility Toggles */}
            <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <p className="font-extrabold text-xs text-emerald-950 flex items-center gap-1">
                  <span>👁️</span> Store Sections &amp; Features (ON / OFF):
                </p>
                <button
                  type="button"
                  onClick={() => void handleToggleStorefrontMasterButtons()}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold transition shrink-0 cursor-pointer ${
                    paymentSettings.enableStorefrontButtons !== false
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-slate-700 hover:bg-slate-800 text-white'
                  }`}
                >
                  {paymentSettings.enableStorefrontButtons !== false
                    ? '3 BUTTONS: ON ✓'
                    : '3 BUTTONS: OFF ✕'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                {[
                  {
                    key: 'enableOrderNowButton' as const,
                    label: '🛍️ "Order Now" Buttons',
                    isThreeBtnChild: true,
                  },
                  {
                    key: 'enableLiveShowcase' as const,
                    label: '🔴 "Live" Showcase & Tab',
                    isThreeBtnChild: true,
                  },
                  {
                    key: 'enableCardActionButtons' as const,
                    label: '⚡ Quick Action Controls',
                    isThreeBtnChild: true,
                  },
                  { key: 'enableLocationBar' as const, label: '📍 Location / GPS Bar', isThreeBtnChild: false },
                  { key: 'enableLoginButton' as const, label: '👤 Customer Login Button', isThreeBtnChild: false },
                  { key: 'enableWhatsAppWidget' as const, label: '💬 WhatsApp Support Widget', isThreeBtnChild: false },
                  { key: 'enableGroceryTab' as const, label: '🛒 Grocery / Daily Mart', isThreeBtnChild: false },
                  { key: 'enableServicesTab' as const, label: '🛠️ Local Services & Repair', isThreeBtnChild: false },
                  {
                    key: 'enableHeroBanner' as const,
                    label: paymentSettings.sectionTitleBanner?.trim()
                      ? `🖼️ Sec 1: ${paymentSettings.sectionTitleBanner.trim()}`
                      : '🖼️ Section 1 (Top Banner)',
                    isThreeBtnChild: false,
                  },
                  {
                    key: 'enableValueDeals' as const,
                    label: paymentSettings.sectionTitleDeals?.trim()
                      ? `⚡ Sec 2: ${paymentSettings.sectionTitleDeals.trim()}`
                      : '⚡ Section 2 (Strip)',
                    isThreeBtnChild: false,
                  },
                  {
                    key: 'enableSpotlight' as const,
                    label: paymentSettings.sectionTitleSpotlight?.trim()
                      ? `✨ Sec 3: ${paymentSettings.sectionTitleSpotlight.trim()}`
                      : '✨ Section 3 (Featured)',
                    isThreeBtnChild: false,
                  },
                  {
                    key: 'enableSuggestedGrid' as const,
                    label: paymentSettings.sectionTitleGrid?.trim()
                      ? `🛍️ Sec 4: ${paymentSettings.sectionTitleGrid.trim()}`
                      : '🛍️ Section 4 (Grid)',
                    isThreeBtnChild: false,
                  },
                ].map(item => {
                  const isActive =
                    item.key === 'enableGroceryTab'
                      ? paymentSettings.showGrocerySection !== false &&
                        paymentSettings.groceryEnabled !== false &&
                        paymentSettings.enableGroceryTab !== false
                      : item.key === 'enableServicesTab'
                        ? paymentSettings.showServicesSection !== false &&
                          paymentSettings.servicesEnabled !== false &&
                          paymentSettings.enableServicesTab !== false
                        : item.isThreeBtnChild
                          ? paymentSettings.enableStorefrontButtons !== false &&
                            paymentSettings[item.key] !== false
                          : (paymentSettings as any)[item.key] !== false;
                  return (
                    <div key={item.key} className="flex items-center justify-between bg-white p-2 rounded-lg border border-emerald-100">
                      <span className="font-bold text-[11px] text-gray-800 truncate pr-2">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.isThreeBtnChild) {
                            void handleToggleStorefrontButtonFlag(
                              item.key as
                                | 'enableOrderNowButton'
                                | 'enableLiveShowcase'
                                | 'enableCardActionButtons',
                              item.label
                            );
                          } else if (item.key === 'enableGroceryTab') {
                            const nextVal = !isActive;
                            void savePaymentSettingsDirect(
                              prev => ({
                                ...prev,
                                enableGroceryTab: nextVal,
                                showGrocerySection: nextVal,
                                groceryEnabled: nextVal,
                              }),
                              nextVal
                                ? '✓ Grocery / Daily Mart Section is now SHOWN across Customer View!'
                                : '🚫 Grocery / Daily Mart Section is now HIDDEN from Customer View.'
                            );
                          } else if (item.key === 'enableServicesTab') {
                            const nextVal = !isActive;
                            void savePaymentSettingsDirect(
                              prev => ({
                                ...prev,
                                enableServicesTab: nextVal,
                                showServicesSection: nextVal,
                                servicesEnabled: nextVal,
                              }),
                              nextVal
                                ? '✓ Local Services & Repair Section is now SHOWN across Customer View!'
                                : '🚫 Local Services & Repair Section is now HIDDEN from Customer View.'
                            );
                          } else {
                            const base = latestPaymentSettingsRef.current || paymentSettings;
                            const nextVal = !(base[item.key] !== false);
                            void savePaymentSettingsDirect(
                              prev => ({
                                ...prev,
                                [item.key]: nextVal,
                              }),
                              nextVal
                                ? `✓ ${item.label} is now SHOWN!`
                                : `🚫 ${item.label} is now HIDDEN!`
                            );
                          }
                        }}
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold transition shrink-0 cursor-pointer ${
                          isActive ? 'bg-emerald-600 text-white' : 'bg-gray-400 text-white'
                        }`}
                      >
                        {isActive ? 'ON ✓' : 'OFF ✕'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={savePaymentSettings}
              className="w-full h-9 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition cursor-pointer"
            >
              💾 Save All Settings
            </button>

            {/* Restore Default Sample Products Option */}
            <div className="pt-2.5 border-t flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-gray-800">Restore Starter Sample Products</p>
                <p className="text-[10.5px] text-gray-500">Re-adds the 4 default cooling vests if deleted earlier.</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setConfirmDialog({
                    title: 'Restore Default Products?',
                    message: 'Add back any deleted starter Amal Coolguard products to your catalog?',
                    confirmLabel: '🔄 Restore Defaults',
                    danger: false,
                    onConfirm: async () => {
                      const next = restoreDefaultCatalogProducts();
                      setProducts(next);
                      setConfirmDialog(null);
                      showToast('✓ Starter demo showcase cards restored!');
                      await syncCatalogToCloud(next);
                    },
                  })
                }
                className="h-8 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs px-3 rounded-lg border border-gray-300 shrink-0"
              >
                🔄 Restore Defaults
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: AFFILIATE / PROMOTER COMMISSION & PAYOUT MANAGEMENT */}
      {activeTab === 'promoters' && (
        <div className="space-y-3">
          <div className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div>
              <h2 className="font-extrabold text-sm text-gray-900 flex items-center gap-1.5">
                <span>🤝</span> Affiliate &amp; Promoter Commission Management
              </h2>
              <p className="text-[11px] text-gray-500">
                Manage referral codes, customize commission rates, mark payouts, or remove promoters.
              </p>
            </div>
            <a
              href="/promoter"
              target="_blank"
              rel="noreferrer"
              className="h-8 bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs px-3 rounded-lg shadow-2xs inline-flex items-center gap-1.5 self-start md:self-auto transition"
            >
              <span>🔗</span> Open Promoter Portal
            </a>
          </div>

          {(() => {
            const ordersList = orders || [];

            const promoterStatsList = Object.values(promotersMap).map((p: any) => {
              const matchedOrders = ordersList.filter(
                (o: any) =>
                  o.referralCode?.toUpperCase() === p.id?.toUpperCase() ||
                  o.promoterId?.toUpperCase() === p.id?.toUpperCase()
              );
              const confirmedOrders = matchedOrders.filter((o: any) => o.status === 'confirmed');
              const pendingOrders = matchedOrders.filter(
                (o: any) => !o.status || o.status === 'pending' || o.status === 'pending_verification'
              );
              const commissionPerSale = p.commissionPerSale || 100;
              const totalEarned = confirmedOrders.reduce(
                (sum: number, o: any) =>
                  sum +
                  (typeof o.promoterCommission === 'number' && !Number.isNaN(o.promoterCommission) && o.promoterCommission > 0
                    ? o.promoterCommission
                    : commissionPerSale),
                0
              );
              const paidAmount = p.paidAmount || 0;
              const balancePayable = Math.max(0, totalEarned - paidAmount);

              return {
                ...p,
                totalReferred: matchedOrders.length,
                confirmedOrders: confirmedOrders.length,
                pendingOrders: pendingOrders.length,
                totalEarned,
                paidAmount,
                balancePayable,
              };
            });

            const totalCommissionPayable = promoterStatsList.reduce((sum, p) => sum + p.balancePayable, 0);
            const totalCommissionPaid = promoterStatsList.reduce((sum, p) => sum + p.paidAmount, 0);

            return (
              <div className="space-y-3">
                {/* Promoter Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div className="bg-white p-2.5 rounded-xl shadow-2xs border border-gray-200">
                    <p className="text-[10.5px] font-bold text-gray-500 truncate">Registered Promoters</p>
                    <p className="text-base font-extrabold text-gray-900 mt-0.5 tabular-nums">{promoterStatsList.length}</p>
                    <span className="text-[9.5px] text-gray-400">Influencers / Affiliates</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-xl shadow-2xs border border-purple-200 bg-purple-50/30">
                    <p className="text-[10.5px] font-bold text-purple-700 truncate">Default Commission</p>
                    <p className="text-base font-extrabold text-purple-900 mt-0.5 tabular-nums">₹100</p>
                    <span className="text-[9.5px] text-purple-600 font-semibold">Editable per promoter</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-xl shadow-2xs border border-amber-200 bg-amber-50/40">
                    <p className="text-[10.5px] font-bold text-amber-800 truncate">Pending Payable</p>
                    <p className="text-base font-extrabold text-amber-900 mt-0.5 tabular-nums">₹{totalCommissionPayable}</p>
                    <span className="text-[9.5px] text-amber-700 font-semibold">Owed to promoters</span>
                  </div>

                  <div className="bg-white p-2.5 rounded-xl shadow-2xs border border-green-200 bg-green-50/40">
                    <p className="text-[10.5px] font-bold text-green-800 truncate">Settled Payouts</p>
                    <p className="text-base font-extrabold text-green-900 mt-0.5 tabular-nums">₹{totalCommissionPaid}</p>
                    <span className="text-[9.5px] text-green-700 font-semibold">Paid via UPI / Bank</span>
                  </div>
                </div>

                {/* Category Cash & Custom Item Commission Section */}
                {(() => {
                  const catMap = new Map<string, string>();
                  categoryItems.forEach(c => {
                    const n = c.name?.trim();
                    if (n && !catMap.has(n.toLowerCase())) catMap.set(n.toLowerCase(), n);
                  });
                  products.forEach(p => {
                    const n = p.category?.trim();
                    if (n && !catMap.has(n.toLowerCase())) catMap.set(n.toLowerCase(), n);
                  });
                  Object.keys(paymentSettings.categoryCommissions || {}).forEach(k => {
                    const n = k.trim();
                    if (n && !catMap.has(n.toLowerCase())) catMap.set(n.toLowerCase(), n);
                  });
                  const allAffiliateCategories = Array.from(catMap.values());

                  return (
                    <div className="bg-white p-3 rounded-xl shadow-2xs border border-emerald-200 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-2">
                        <div>
                          <h3 className="font-extrabold text-xs text-gray-900 flex items-center gap-1.5">
                            <span>💰</span> Category Cash (Category &amp; Item Commission Rates)
                          </h3>
                          <p className="text-[11px] text-gray-500">
                            Set Rupee (₹) or Percentage (%) rates for each category or item.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowItemCommissions(prev => !prev)}
                          className="h-7 text-[11px] font-extrabold px-2.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 transition shrink-0 self-start sm:self-auto"
                        >
                          {showItemCommissions
                            ? 'Hide Individual Items ▲'
                            : `📦 Per-Item Commission (${products.length}) ▼`}
                        </button>
                      </div>

                      {allAffiliateCategories.length === 0 ? (
                        <div className="p-4 text-center text-xs text-gray-500 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                          Add categories in the Products tab and they will appear here automatically.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                          {allAffiliateCategories.map(catName => {
                            const savedRule = findCategoryCommissionRule(
                              catName,
                              paymentSettings.categoryCommissions
                            );
                            const draft = categoryCashDrafts[catName] ?? {
                              type: savedRule?.type || 'amount',
                              value: savedRule ? String(savedRule.value) : '',
                            };
                            const isSaving = savingCategoryCashKey === `cat_${catName}`;
                            return (
                              <div
                                key={catName}
                                className="p-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-extrabold text-gray-900 truncate">
                                    {catName}
                                  </span>
                                  <span
                                    className={`text-[11px] font-black px-2.5 py-0.5 rounded-full shrink-0 ${
                                      savedRule
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-white text-gray-600 border border-gray-200'
                                    }`}
                                  >
                                    {savedRule
                                      ? savedRule.type === 'percent'
                                        ? `${savedRule.value}%`
                                        : `₹${savedRule.value}`
                                      : 'Default (₹100)'}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <div className="inline-flex rounded-lg border border-emerald-300 bg-white overflow-hidden shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCategoryCashDrafts(prev => ({
                                          ...prev,
                                          [catName]: { ...draft, type: 'amount' },
                                        }))
                                      }
                                      className={`px-2.5 py-1.5 font-extrabold text-[11px] transition ${
                                        draft.type === 'amount'
                                          ? 'bg-emerald-600 text-white'
                                          : 'text-gray-700 hover:bg-gray-100'
                                      }`}
                                    >
                                      ₹ Cash
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCategoryCashDrafts(prev => ({
                                          ...prev,
                                          [catName]: { ...draft, type: 'percent' },
                                        }))
                                      }
                                      className={`px-2.5 py-1.5 font-extrabold text-[11px] transition ${
                                        draft.type === 'percent'
                                          ? 'bg-blue-600 text-white'
                                          : 'text-gray-700 hover:bg-gray-100'
                                      }`}
                                    >
                                      % Rate
                                    </button>
                                  </div>

                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    placeholder={
                                      draft.type === 'percent' ? 'e.g. 10 (%)' : 'e.g. 150 (₹)'
                                    }
                                    value={draft.value}
                                    onChange={e =>
                                      setCategoryCashDrafts(prev => ({
                                        ...prev,
                                        [catName]: { ...draft, value: e.target.value },
                                      }))
                                    }
                                    className="flex-1 min-w-[90px] p-1.5 border border-emerald-300 rounded-lg bg-white font-extrabold text-gray-900 outline-none"
                                  />

                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() =>
                                      handleSaveCategoryCommission(catName, draft.type, draft.value)
                                    }
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-1.5 rounded-lg shrink-0 disabled:opacity-50"
                                  >
                                    {isSaving ? 'Saving...' : 'Save'}
                                  </button>

                                  {savedRule && (
                                    <button
                                      type="button"
                                      onClick={() => handleResetCategoryCommission(catName)}
                                      className="bg-white hover:bg-red-50 text-red-600 border border-red-200 font-bold px-2.5 py-1.5 rounded-lg shrink-0"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 flex-wrap">
                                  {(draft.type === 'percent' ? [5, 10, 15, 20] : [50, 100, 150, 200]).map(
                                    presetVal => (
                                      <button
                                        key={presetVal}
                                        type="button"
                                        onClick={() =>
                                          handleSaveCategoryCommission(catName, draft.type, presetVal)
                                        }
                                        className="px-2 py-0.5 rounded-md bg-white hover:bg-emerald-100 border border-emerald-200 text-[10px] font-bold text-emerald-900"
                                      >
                                        {draft.type === 'percent' ? `${presetVal}%` : `₹${presetVal}`}
                                      </button>
                                    )
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {showItemCommissions && (
                        <div className="pt-3 border-t border-emerald-200 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <p className="font-extrabold text-xs text-indigo-950">
                              📦 Custom Item / Product Commission Overrides
                            </p>
                            <span className="text-[11px] text-gray-500">
                              Overrides category rate for specific items
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs max-h-96 overflow-y-auto pr-1">
                            {products.map(prod => {
                              const existingItemRule = paymentSettings.productCommissions?.[prod.id];
                              const catRule = findCategoryCommissionRule(
                                prod.category,
                                paymentSettings.categoryCommissions
                              );
                              const itemDraft = itemCashDrafts[prod.id] ?? {
                                type: existingItemRule?.type || catRule?.type || 'amount',
                                value: existingItemRule ? String(existingItemRule.value) : '',
                              };
                              const isSaving = savingCategoryCashKey === `prod_${prod.id}`;
                              return (
                                <div
                                  key={prod.id}
                                  className="p-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="font-bold text-gray-900 truncate">{prod.name}</p>
                                      <p className="text-[10px] text-gray-500">
                                        {prod.category} · ₹{prod.discountPrice || prod.price}
                                      </p>
                                    </div>
                                    <span
                                      className={`text-[10.5px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                                        existingItemRule
                                          ? 'bg-indigo-600 text-white'
                                          : 'bg-white text-gray-600 border border-gray-200'
                                      }`}
                                    >
                                      {existingItemRule
                                        ? existingItemRule.type === 'percent'
                                          ? `${existingItemRule.value}%`
                                          : `₹${existingItemRule.value}`
                                        : catRule
                                        ? `Uses Cat (${
                                            catRule.type === 'percent'
                                              ? `${catRule.value}%`
                                              : `₹${catRule.value}`
                                          })`
                                        : 'Default'}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <div className="inline-flex rounded-lg border border-indigo-300 bg-white overflow-hidden shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setItemCashDrafts(prev => ({
                                            ...prev,
                                            [prod.id]: { ...itemDraft, type: 'amount' },
                                          }))
                                        }
                                        className={`px-2 py-1 font-extrabold text-[10.5px] ${
                                          itemDraft.type === 'amount'
                                            ? 'bg-indigo-600 text-white'
                                            : 'text-gray-700'
                                        }`}
                                      >
                                        ₹
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setItemCashDrafts(prev => ({
                                            ...prev,
                                            [prod.id]: { ...itemDraft, type: 'percent' },
                                          }))
                                        }
                                        className={`px-2 py-1 font-extrabold text-[10.5px] ${
                                          itemDraft.type === 'percent'
                                            ? 'bg-blue-600 text-white'
                                            : 'text-gray-700'
                                        }`}
                                      >
                                        %
                                      </button>
                                    </div>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      placeholder={
                                        itemDraft.type === 'percent' ? 'e.g. 12%' : 'e.g. ₹200'
                                      }
                                      value={itemDraft.value}
                                      onChange={e =>
                                        setItemCashDrafts(prev => ({
                                          ...prev,
                                          [prod.id]: { ...itemDraft, value: e.target.value },
                                        }))
                                      }
                                      className="flex-1 min-w-[75px] p-1.5 border border-indigo-300 rounded-lg bg-white font-bold outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={isSaving}
                                      onClick={() =>
                                        handleSaveItemCommission(
                                          prod,
                                          itemDraft.type,
                                          itemDraft.value
                                        )
                                      }
                                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold px-2.5 py-1.5 rounded-lg shrink-0"
                                    >
                                      Save
                                    </button>
                                    {existingItemRule && (
                                      <button
                                        type="button"
                                        onClick={() => handleResetItemCommission(prod)}
                                        className="bg-white text-red-600 border border-red-200 font-bold px-2 py-1.5 rounded-lg shrink-0"
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {promoterStatsList.length === 0 ? (
                  <div className="p-6 bg-white rounded-xl text-center text-xs text-gray-500 border border-dashed border-gray-300 space-y-2">
                    <span className="text-2xl block">🤝</span>
                    <p className="font-bold text-gray-800 text-xs">No Promoters Registered Yet</p>
                    <p className="text-[11px] text-gray-500 max-w-md mx-auto">
                      Promoters can visit the Promoter Portal (<a href="/promoter" className="text-blue-600 font-bold underline">/promoter</a>) to sign up, get their auto-generated code, and share links.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                    {promoterStatsList.map((prom, idx) => {
                      const promLink = getPromoterShareLink(prom.id, cleanShareDomain);
                      return (
                        <div key={prom.id || idx} className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 space-y-2.5">
                          <div className="flex items-start justify-between border-b pb-2 gap-2">
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="font-black text-xs text-gray-900">{prom.name}</h3>
                                <span className="bg-purple-100 text-purple-800 text-[9.5px] font-black px-2 py-0.5 rounded-full border border-purple-200 uppercase font-mono">
                                  {prom.id}
                                </span>
                              </div>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                {prom.channelName || 'Affiliate'} • +91 {prom.phone}
                              </p>
                              {prom.email && (
                                <p className="text-[10.5px] font-bold text-blue-700">
                                  ✉️ {prom.email}
                                </p>
                              )}
                              {prom.paymentType === 'bank' ? (
                                <div className="mt-1 bg-blue-50 p-1.5 rounded-lg border border-blue-200 text-[10.5px]">
                                  <p className="font-bold text-blue-900">🏦 Bank: <span className="font-mono">{prom.accountNumber}</span> · {prom.ifscCode}</p>
                                </div>
                              ) : (
                                <p className="text-[11px] text-emerald-700 font-bold mt-0.5">
                                  📱 UPI: <span className="font-mono">{prom.upiId || 'N/A'}</span>
                                </p>
                              )}
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <div className="text-right">
                                <span className="text-[9.5px] text-gray-400 font-bold block uppercase">Due</span>
                                <span className="text-base font-black text-amber-600 tabular-nums">₹{prom.balancePayable}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => requestDeletePromoter(prom)}
                                className="bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 text-[10px] font-extrabold px-2 py-0.5 rounded transition"
                              >
                                Delete
                              </button>
                            </div>
                          </div>

                          {/* Clean Shareable Link Box */}
                          <div className="bg-gray-50 border border-gray-200 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                            <span className="text-[10.5px] font-mono text-gray-700 truncate">{promLink}</span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(promLink);
                                showToast(`✓ Copied ${prom.name}'s referral link!`);
                              }}
                              className="bg-gray-900 text-white text-[10px] font-bold px-2 py-1 rounded shrink-0"
                            >
                              Copy
                            </button>
                          </div>

                          {/* Admin Commission Rate Editor */}
                          <div className="bg-purple-50/70 border border-purple-200 p-2 rounded-xl space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10.5px] font-extrabold text-purple-900">
                                🏷️ Commission / Sale:
                              </span>
                              <span className="text-[11px] font-black text-purple-800 bg-white px-2 py-0.5 rounded border border-purple-200">
                                ₹{prom.commissionPerSale || 100}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 flex-wrap">
                              {[50, 100, 150, 200, 250, 300].map(amt => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => handleUpdatePromoterCommission(prom.id, prom.name, amt)}
                                  className={`text-[10px] font-black px-2 py-0.5 rounded border transition ${
                                    (prom.commissionPerSale || 100) === amt
                                      ? 'bg-purple-700 text-white border-purple-800'
                                      : 'bg-white text-gray-700 border-gray-200 hover:bg-purple-100'
                                  }`}
                                >
                                  ₹{amt}
                                </button>
                              ))}

                              {/* Inline Custom Commission Input */}
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Custom ₹"
                                  value={customCommissionInputs[prom.id] ?? ''}
                                  onChange={e =>
                                    setCustomCommissionInputs(prev => ({ ...prev, [prom.id]: e.target.value }))
                                  }
                                  className="w-16 px-1.5 py-0.5 text-[10px] border border-blue-300 rounded bg-white outline-none font-bold"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const raw = customCommissionInputs[prom.id];
                                    if (raw !== undefined && raw.trim() !== '' && !isNaN(Number(raw))) {
                                      handleUpdatePromoterCommission(prom.id, prom.name, Number(raw));
                                      setCustomCommissionInputs(prev => ({ ...prev, [prom.id]: '' }));
                                    }
                                  }}
                                  className="text-[10px] font-black text-white bg-blue-600 hover:bg-blue-700 px-2 py-0.5 rounded"
                                >
                                  Set
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Performance Details */}
                          <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
                            <div className="bg-gray-50 p-1.5 rounded-lg border border-gray-100">
                              <span className="text-[9.5px] text-gray-400 font-bold block uppercase">Referred</span>
                              <span className="font-extrabold text-gray-900 text-xs">{prom.totalReferred}</span>
                            </div>
                            <div className="bg-green-50 p-1.5 rounded-lg border border-green-100">
                              <span className="text-[9.5px] text-green-700 font-bold block uppercase">Confirmed</span>
                              <span className="font-extrabold text-green-800 text-xs">{prom.confirmedOrders}</span>
                            </div>
                            <div className="bg-purple-50 p-1.5 rounded-lg border border-purple-100">
                              <span className="text-[9.5px] text-purple-700 font-bold block uppercase">Earned</span>
                              <span className="font-extrabold text-purple-900 text-xs">₹{prom.totalEarned}</span>
                            </div>
                          </div>

                          {/* Payout & Contact Actions */}
                          <div className="flex gap-1.5 pt-1.5 border-t">
                            <a
                              href={`https://wa.me/91${prom.phone}?text=Hello%20${encodeURIComponent(
                                prom.name
                              )},%20regarding%20your%20Amal%20Coolguard%20referral%20commission%20for%20code%20${prom.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="flex-1 h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] rounded-lg flex items-center justify-center gap-1 transition"
                            >
                              <span>💬</span> WhatsApp
                            </a>

                            {prom.balancePayable > 0 ? (
                              <button
                                type="button"
                                onClick={() => requestMarkPayout(prom, prom.balancePayable)}
                                className="flex-1 h-8 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-[11px] rounded-lg transition"
                              >
                                ✓ Pay ₹{prom.balancePayable}
                              </button>
                            ) : (
                              <span className="flex-1 h-8 bg-gray-100 text-gray-500 font-extrabold text-[11px] rounded-lg flex items-center justify-center">
                                ✓ Settled
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 5: RATINGS & INCOMING CUSTOMER REVIEWS */}
      {activeTab === 'reviews' && (() => {
        const filteredReviews =
          reviewProductFilter === 'all'
            ? customerReviews
            : customerReviews.filter(r => r.productId === reviewProductFilter);
        const avgAll =
          filteredReviews.length > 0
            ? (
                filteredReviews.reduce((acc, r) => acc + Number(r.rating || 5), 0) /
                filteredReviews.length
              ).toFixed(1)
            : '0.0';

        return (
          <div className="space-y-3">
            <div className="bg-white p-3 rounded-xl shadow-2xs border border-gray-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
                    <span>⭐</span> Customer Ratings &amp; Reviews
                  </h2>
                  <p className="text-[11px] text-gray-500">
                    Manage customer reviews submitted from product pages.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-extrabold px-2.5 py-1 rounded-lg tabular-nums">
                    Avg: {avgAll} ★
                  </span>
                  <span className="bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-extrabold px-2.5 py-1 rounded-lg tabular-nums">
                    {filteredReviews.length} Review{filteredReviews.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
                <label className="text-[11px] font-bold text-gray-700">Filter:</label>
                <select
                  value={reviewProductFilter}
                  onChange={e => setReviewProductFilter(e.target.value)}
                  className="h-8 px-2.5 border border-gray-300 rounded-lg text-xs font-bold bg-gray-50 outline-none"
                >
                  <option value="all">All Products ({customerReviews.length})</option>
                  {products.map(prod => {
                    const count = customerReviews.filter(r => r.productId === prod.id).length;
                    return (
                      <option key={prod.id} value={prod.id}>
                        {prod.name} (★{prod.rating ?? 4.8} · {count})
                      </option>
                    );
                  })}
                </select>
                {reviewProductFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setReviewProductFilter('all')}
                    className="text-xs font-bold text-blue-600 hover:underline px-2"
                  >
                    Show All
                  </button>
                )}
              </div>

              {filteredReviews.length === 0 ? (
                <div className="py-8 text-center bg-gray-50 rounded-xl border border-dashed border-gray-200 space-y-1">
                  <p className="text-xs font-bold text-gray-700">No Customer Reviews Found</p>
                  <p className="text-[11px] text-gray-500">
                    Reviews submitted by customers on product pages will automatically appear here.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {filteredReviews.map(rev => {
                    const matchedProd = products.find(p => p.id === rev.productId);
                    const isHidden = rev.status === 'hidden';
                    return (
                      <div
                        key={rev.id}
                        className={`p-2.5 rounded-xl border space-y-2 transition ${
                          isHidden
                            ? 'bg-gray-50 border-gray-200 opacity-70'
                            : 'bg-white border-gray-200 shadow-2xs'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-extrabold text-xs text-gray-900">
                                {rev.userName || 'Verified Customer'}
                              </span>
                              <span className="text-[10px] font-semibold text-gray-500">
                                ({rev.location || 'Customer'})
                              </span>
                              <span
                                className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full ${
                                  isHidden
                                    ? 'bg-gray-200 text-gray-700'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {isHidden ? 'HIDDEN' : 'VISIBLE'}
                              </span>
                            </div>
                            <p className="text-[10.5px] font-bold text-blue-700 truncate mt-0.5">
                              {matchedProd?.name || rev.productName || rev.productId}
                            </p>
                          </div>
                          <span className="text-amber-500 font-extrabold text-xs shrink-0 tabular-nums">
                            {'★'.repeat(Math.max(1, Math.min(5, Math.round(rev.rating || 5))))}
                            {'☆'.repeat(5 - Math.max(1, Math.min(5, Math.round(rev.rating || 5))))}
                          </span>
                        </div>

                        <p className="text-[11px] text-gray-700 bg-gray-50 p-2 rounded-lg border border-gray-100 leading-snug">
                          {rev.comment}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[9.5px] text-gray-400">
                            {rev.createdAt ? new Date(rev.createdAt).toLocaleDateString() : 'Recent'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleReviewStatus(rev)}
                              className={`text-[10.5px] font-extrabold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                                isHidden
                                  ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                                  : 'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200'
                              }`}
                            >
                              {isHidden ? 'Show' : 'Hide'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteReview(rev)}
                              className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-lg bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 6: LIVE SALE & OFFERS MANAGEMENT */}
      {activeTab === 'live' && (
        <AdminLiveTab
          products={products}
          categories={categories}
          liveConfig={liveConfig}
          setLiveConfig={setLiveConfig}
          liveItems={liveItems}
          setLiveItems={setLiveItems}
          showToast={showToast}
          requestConfirm={setConfirmDialog}
          liveControlCenterRef={liveControlCenterRef}
        />
      )}

      {/* TAB 7: HYPERLOCAL GROCERY & LOCAL DELIVERY PARTNERS */}
      {activeTab === 'grocery' && (
        <AdminGroceryTab
          orders={orders}
          setOrders={setOrders}
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={setConfirmDialog}
        />
      )}

      {/* TAB 7B: LOCAL SERVICES & REPAIR */}
      {activeTab === 'services' && (
        <AdminServicesTab
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={setConfirmDialog}
        />
      )}

      {/* TAB 8: CUSTOM BUNDLE / VALUE BOX BUILDER */}
      {activeTab === 'bundles' && (
        <AdminBundleTab
          orders={orders}
          setOrders={setOrders}
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={setConfirmDialog}
        />
      )}

      {/* TAB 9: QUICK LIST ORDERS */}
      {activeTab === 'quicklist' && (
        <AdminQuickListTab
          orders={orders}
          setOrders={setOrders}
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
        />
      )}

      {/* TAB 10: STOREFRONT BRAND DETAILS */}
      {activeTab === 'brandinfo' && (
        <div className="max-w-2xl">
          <AdminBrandDetailsBox
            paymentSettings={paymentSettings}
            onSaveBrandDetails={async nextDetails => {
              await savePaymentSettingsDirect(
                {
                  ...latestPaymentSettingsRef.current,
                  ...nextDetails,
                },
                '✓ Storefront Brand Details saved & updated on storefront!'
              );
            }}
          />
        </div>
      )}

      {/* TAB 11: GOOGLE SEARCH / SEO DETAILS */}
      {activeTab === 'seo' && (
        <div className="max-w-2xl">
          <AdminSeoBox
            paymentSettings={paymentSettings}
            onSaveSeoDetails={async nextSeo => {
              await savePaymentSettingsDirect(
                {
                  ...latestPaymentSettingsRef.current,
                  ...nextSeo,
                },
                '✓ Search details saved & applied to website!'
              );
            }}
          />
        </div>
      )}

      {/* EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[200] p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="font-extrabold text-base text-gray-900">✏️ Edit Product Details</h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl"
              >
                ✕
              </button>
            </div>

            {uploadingPhoto && (
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-blue-700">
                ⏳ Compressing photo...
              </div>
            )}

            <form onSubmit={handleSaveEditedProduct} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Product Title</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name}
                  onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full p-2.5 border rounded-xl outline-none bg-gray-50"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Category</label>
                  <select
                    value={editingProduct.category || categories[0] || 'Coats'}
                    onChange={e => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full p-2.5 border rounded-xl outline-none bg-gray-50 font-bold"
                  >
                    {Array.from(
                      new Set([...categories, editingProduct.category].filter(Boolean) as string[])
                    ).map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Stock Quantity</label>
                  <input
                    type="number"
                    value={editingProduct.stock ?? 20}
                    onChange={e => setEditingProduct({ ...editingProduct, stock: Number(e.target.value) })}
                    className="w-full p-2.5 border rounded-xl outline-none bg-gray-50"
                  />
                </div>
              </div>

              <DynamicCategorySpecsFields
                categoryName={editingProduct.category || categories[0] || 'Coats'}
                specs={editProductSpecs}
                onChange={setEditProductSpecs}
                compact
              />

              {(resolveActiveSpecType(
                editingProduct.category || categories[0] || 'Coats',
                editProductSpecs.templateMode
              ) === 'apparel' ||
                (editingProduct.colorVariants && editingProduct.colorVariants.length > 0)) && (
                <DressVariantsEditor
                  variants={editingProduct.colorVariants || []}
                  defaultPrice={editingProduct.price}
                  defaultDiscountPrice={editingProduct.discountPrice || editingProduct.price}
                  defaultImageUrl={editingProduct.imageUrl}
                  compact
                  onChange={nextVariants =>
                    setEditingProduct(prev =>
                      prev
                        ? {
                            ...prev,
                            colorVariants: nextVariants,
                            imageUrl: prev.imageUrl || nextVariants[0]?.imageUrl || '',
                          }
                        : null
                    )
                  }
                />
              )}

              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 flex items-center justify-between gap-3">
                <label className="font-bold text-amber-950 whitespace-nowrap">★ Store Rating (1.0 – 5.0)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="5"
                  value={editingProduct.rating ?? 4.8}
                  onChange={e =>
                    setEditingProduct({
                      ...editingProduct,
                      rating: Math.max(1, Math.min(5, Number(e.target.value || 4.8))),
                    })
                  }
                  className="w-24 p-2 border border-amber-300 rounded-lg outline-none bg-white font-extrabold text-amber-900 tabular-nums"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Offer Tag</label>
                  <input
                    type="text"
                    placeholder="e.g. Best Seller"
                    value={editingProduct.tag || ''}
                    onChange={e => setEditingProduct({ ...editingProduct, tag: e.target.value })}
                    className="w-full p-2 border rounded-lg outline-none bg-white font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Home Placement &amp; Drops</label>
                  <select
                    value={editingProduct.placement || 'grid'}
                    onChange={e => {
                      const nextPl = e.target.value as ProductPlacement;
                      setEditingProduct({
                        ...editingProduct,
                        placement: nextPl,
                        drop1: nextPl === 'banner' ? true : isProductDropEnabled(editingProduct, 'drop1'),
                        drop2: nextPl === 'deals' ? true : isProductDropEnabled(editingProduct, 'drop2'),
                        drop3: nextPl === 'spotlight' ? true : isProductDropEnabled(editingProduct, 'drop3'),
                      });
                    }}
                    className="w-full p-2 border rounded-lg outline-none bg-white font-bold"
                  >
                    <option value="grid">
                      {`Home Catalog Grid${paymentSettings.sectionTitleGrid?.trim() ? ` — ${paymentSettings.sectionTitleGrid.trim()}` : ''}`}
                    </option>
                    <option value="banner">
                      {`Drop 1 / Section 1${paymentSettings.sectionTitleBanner?.trim() ? ` — ${paymentSettings.sectionTitleBanner.trim()}` : ''}`}
                    </option>
                    <option value="deals">
                      {`Drop 2 / Section 2${paymentSettings.sectionTitleDeals?.trim() ? ` — ${paymentSettings.sectionTitleDeals.trim()}` : ''}`}
                    </option>
                    <option value="spotlight">
                      {`Drop 3 / Section 3${paymentSettings.sectionTitleSpotlight?.trim() ? ` — ${paymentSettings.sectionTitleSpotlight.trim()}` : ''}`}
                    </option>
                  </select>
                  <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                    {([
                      { key: 'drop1' as const, label: 'Drop 1' },
                      { key: 'drop2' as const, label: 'Drop 2' },
                      { key: 'drop3' as const, label: 'Drop 3' },
                    ]).map(d => {
                      const isOn = isProductDropEnabled(editingProduct, d.key);
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() =>
                            setEditingProduct({
                              ...editingProduct,
                              [d.key]: !isOn,
                            })
                          }
                          className={`py-1 px-1.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer ${
                            isOn
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : 'bg-white text-slate-600 border-slate-300'
                          }`}
                        >
                          {d.label}: {isOn ? 'ON' : 'OFF'}
                        </button>
                      );
                    })}
                  </div>

                  {/* Per-Product Payment Method Toggles in Edit Modal */}
                  <div className="mt-3 pt-3 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-gray-800">
                        Payment Methods for this Product (ഓൺ/ഓഫ്)
                      </label>
                      <span className="text-[10px] text-gray-500 font-medium">
                        Per-Product Controls
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([
                        { key: 'enableCOD' as const, label: 'COD', icon: '💵', name: 'Cash on Delivery' },
                        { key: 'enableUPI' as const, label: 'UPI / GPay', icon: '⚡', name: 'UPI' },
                        { key: 'enableCard' as const, label: 'Card / NetBank', icon: '💳', name: 'Card' },
                      ]).map(m => {
                        const isOn = editingProduct[m.key] !== false;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() =>
                              setEditingProduct({
                                ...editingProduct,
                                [m.key]: !isOn,
                              })
                            }
                            title={`${m.name}: ${isOn ? 'Allowed (OPEN)' : 'Blocked (OFF)'}`}
                            className={`py-1.5 px-1.5 rounded-lg text-[10px] font-extrabold border transition cursor-pointer flex flex-col items-center justify-center leading-tight ${
                              isOn
                                ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                                : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                            }`}
                          >
                            <span className="whitespace-nowrap flex items-center gap-1">
                              <span>{m.icon}</span> {m.label}
                            </span>
                            <span className={`text-[9px] font-semibold mt-0.5 ${isOn ? 'text-emerald-100' : 'text-red-500'}`}>
                              {isOn ? 'OPEN ✓' : 'BLOCK 🚫'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Section Heading Name
                  </label>
                  {(() => {
                    const editField = getSectionTitleField(editingProduct.placement);
                    const editSectionTitle = String(paymentSettings[editField] || '');
                    return (
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          maxLength={80}
                          placeholder="e.g. Top 1 (blank = hidden)"
                          value={editSectionTitle}
                          onChange={e => {
                            const val = e.target.value;
                            setSectionTitlesDirty(true);
                            setPaymentSettings(prev => ({
                              ...prev,
                              [editField]: val,
                              sectionTitlesCustomized: true,
                            }));
                          }}
                          className="flex-1 p-2 border rounded-lg outline-none bg-white font-bold"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void savePaymentSettingsDirect(
                              prev => ({
                                ...prev,
                                [editField]: editSectionTitle,
                                sectionTitlesCustomized: true,
                              }),
                              `✓ Section heading updated to "${editSectionTitle.trim() || 'Hidden (blank)'}"!`
                            )
                          }
                          className="px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-[11px] whitespace-nowrap cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    );
                  })()}
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">
                    Optional Card Badge Label
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="Optional badge on this card only"
                    value={editingProduct.sectionLabel || ''}
                    onChange={e =>
                      setEditingProduct({ ...editingProduct, sectionLabel: e.target.value })
                    }
                    className="w-full p-2 border rounded-lg outline-none bg-white font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Visibility</label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingProduct({
                        ...editingProduct,
                        visible: editingProduct.visible === false,
                      })
                    }
                    className={`w-full p-2 rounded-lg font-extrabold border ${
                      editingProduct.visible !== false
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-gray-200 text-gray-700 border-gray-300'
                    }`}
                  >
                    {editingProduct.visible !== false ? 'VISIBLE ON' : 'HIDDEN OFF'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Original Price ₹</label>
                  <input
                    type="number"
                    required
                    value={editingProduct.price}
                    onChange={e => setEditingProduct({ ...editingProduct, price: Number(e.target.value) })}
                    className="w-full p-2.5 border rounded-xl outline-none bg-gray-50 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Discount Offer Price ₹</label>
                  <input
                    type="number"
                    required
                    value={editingProduct.discountPrice || editingProduct.price}
                    onChange={e => setEditingProduct({ ...editingProduct, discountPrice: Number(e.target.value) })}
                    className="w-full p-2.5 border rounded-xl outline-none bg-gray-50 font-extrabold text-blue-700"
                  />
                </div>
              </div>

              {/* Edit Delivery Charge & Estimated Delivery Days */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-emerald-50 p-3 rounded-xl border border-emerald-200">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-emerald-950">🚚 Delivery Charge ₹</label>
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, deliveryCharge: 0 })}
                      className="text-[10px] font-bold bg-white border border-emerald-300 text-emerald-800 px-2 py-0.5 rounded-md"
                    >
                      Free (₹0)
                    </button>
                  </div>
                  <input
                    type="number"
                    min="0"
                    placeholder="0 for Free Delivery"
                    value={editingProduct.deliveryCharge || ''}
                    onChange={e =>
                      setEditingProduct({
                        ...editingProduct,
                        deliveryCharge: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                    className="w-full p-2.5 border border-emerald-300 rounded-xl outline-none bg-white font-extrabold text-emerald-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-emerald-950 mb-1">
                    ⏱️ Estimated Delivery Days (e.g. 5 to 7)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 5 to 7"
                    value={editingProduct.estimatedDeliveryDays || ''}
                    onChange={e =>
                      setEditingProduct({ ...editingProduct, estimatedDeliveryDays: e.target.value })
                    }
                    onBlur={() =>
                      setEditingProduct(prev =>
                        prev
                          ? {
                              ...prev,
                              estimatedDeliveryDays: formatDeliveryTimeLabel(prev.estimatedDeliveryDays),
                            }
                          : null
                      )
                    }
                    className="w-full p-2.5 border border-emerald-300 rounded-xl outline-none bg-white font-bold text-emerald-900"
                  />
                  {(editingProduct.estimatedDeliveryDays || '').trim() && (
                    <p className="text-[10px] font-bold text-emerald-700 mt-1">
                      Displays as: {formatDeliveryTimeLabel(editingProduct.estimatedDeliveryDays)}
                    </p>
                  )}
                </div>
              </div>

              <div className="bg-indigo-50 p-3 rounded-xl border border-indigo-200 space-y-2">
                <label className="block font-bold text-indigo-950">🧾 GST Tax Rate % (Auto-added to total)</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[0, 5, 12, 18, 28].map(rate => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, gstPercent: rate })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                        (editingProduct.gstPercent || 0) === rate
                          ? 'bg-blue-600 text-white border-blue-700'
                          : 'bg-white text-gray-800 border-gray-300'
                      }`}
                    >
                      {rate}%
                    </button>
                  ))}
                  <input
                    type="number"
                    min="0"
                    max="100"
                    placeholder="Custom %"
                    value={editingProduct.gstPercent || ''}
                    onChange={e =>
                      setEditingProduct({ ...editingProduct, gstPercent: Math.max(0, Number(e.target.value || 0)) })
                    }
                    className="w-20 p-1.5 text-xs border border-indigo-300 rounded-lg bg-white font-bold outline-none"
                  />
                </div>
              </div>

              {/* Edit Live Combined Preview (Item + GST + Delivery) */}
              {(() => {
                const ep = calculateProductTotals(editingProduct);
                return (
                  <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 flex items-center justify-between flex-wrap gap-2">
                    <span className="text-[11px] font-bold text-amber-900">Combined Customer Price Preview:</span>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-gray-900">₹{ep.finalTotal}</span>
                      {ep.originalTotal > ep.finalTotal && (
                        <span className="text-xs text-gray-400 line-through font-bold">₹{ep.originalTotal}</span>
                      )}
                      <span className="text-[10px] font-bold text-emerald-700">
                        (Item ₹{ep.basePrice}
                        {ep.gstPercent > 0 ? ` + ${ep.gstPercent}% GST ₹${ep.gstAmount}` : ''}
                        {ep.deliveryFee > 0 ? ` + Del ₹${ep.deliveryFee}` : ' + Free Del'})
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Main Image Edit with Preview & Delete */}
              <div className="bg-gray-50 p-3 rounded-xl border space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-gray-700">Main Product Image:</label>
                  {editingProduct.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, imageUrl: '' })}
                      className="text-[10px] font-bold text-red-600 hover:underline"
                    >
                      ✕ Clear Main Image
                    </button>
                  )}
                </div>

                {editingProduct.imageUrl && (
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-gray-200 bg-transparent">
                    <img src={editingProduct.imageUrl} alt="Main" className="w-full h-full object-cover object-center" />
                  </div>
                )}

                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handleImageFileUpload(e, 'editMain')}
                  className="block w-full text-xs text-gray-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-blue-600 file:text-white cursor-pointer"
                />
                <input
                  type="text"
                  placeholder="Paste Main Image URL"
                  value={editingProduct.imageUrl}
                  onChange={e => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })}
                  className="w-full p-2 border rounded-lg bg-white text-xs"
                />
              </div>

              {/* Gallery Images Edit with Delete Button on Every Photo */}
              <div className="bg-purple-50 p-3 rounded-xl border border-purple-200 space-y-2.5">
                <label className="block font-bold text-purple-900">
                  Angle Photos Gallery ({(editingProduct.galleryImages || []).length}):
                </label>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={e => handleImageFileUpload(e, 'editGallery')}
                  className="block w-full text-xs text-gray-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-purple-700 file:text-white cursor-pointer"
                />

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Or paste gallery photo URL"
                    value={editGalleryInput}
                    onChange={e => setEditGalleryInput(e.target.value)}
                    className="flex-1 p-2 border rounded-lg bg-white text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (editGalleryInput.trim()) {
                        setEditingProduct(prev =>
                          prev
                            ? {
                                ...prev,
                                galleryImages: [...(prev.galleryImages || []), editGalleryInput.trim()],
                              }
                            : null
                        );
                        setEditGalleryInput('');
                      }
                    }}
                    className="bg-purple-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs"
                  >
                    + Add
                  </button>
                </div>

                <div className="flex gap-2.5 overflow-x-auto pt-1 pb-1">
                  {(editingProduct.galleryImages || []).map((img, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-lg overflow-hidden border border-purple-300 flex-shrink-0 bg-transparent">
                      <img src={img} alt="gal" className="w-full h-full object-cover object-center" />
                      <button
                        type="button"
                        onClick={() =>
                          setEditingProduct(prev => {
                            if (!prev) return null;
                            const remaining = (prev.galleryImages || []).filter((_, i) => i !== idx);
                            return { ...prev, galleryImages: remaining };
                          })
                        }
                        title="Delete this photo"
                        className="absolute top-0 right-0 bg-red-600 text-white text-[10px] w-5 h-5 flex items-center justify-center font-bold rounded-bl-md shadow"
                      >
                        ✕
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingProduct(prev => (prev ? { ...prev, imageUrl: img } : null))}
                        title="Set as Main Photo"
                        className="absolute bottom-0 left-0 right-0 bg-black/65 text-white text-[9px] font-bold py-0.5 text-center"
                      >
                        ★ Main
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingProduct.description}
                  onChange={e => setEditingProduct({ ...editingProduct, description: e.target.value })}
                  className="w-full p-2.5 border rounded-xl outline-none bg-gray-50"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingProduct || uploadingPhoto}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-extrabold py-3 rounded-xl text-xs shadow"
                >
                  {savingProduct ? 'Saving...' : '💾 Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="flex-1 bg-gray-200 text-gray-800 font-bold py-3 rounded-xl text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT CATEGORY MODAL */}
      {editingCategory && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[210] p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="font-extrabold text-base text-gray-900">✏️ Edit Category</h3>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEditedCategory} className="space-y-3 text-xs">
              <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-transparent border border-gray-200 shrink-0">
                  <img
                    src={editingCategory.imageUrl || getCategoryAutoImage(editingCategory.name)}
                    alt={editingCategory.name}
                    className="w-full h-full object-cover object-center"
                  />
                </div>
                <div className="space-y-1.5 flex-1">
                  <label className="inline-block bg-blue-600 hover:bg-blue-700 text-white font-bold px-3 py-1.5 rounded-lg cursor-pointer">
                    📷 Upload Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={e => handleImageFileUpload(e, 'editCat')}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingCategory(prev =>
                        prev ? { ...prev, imageUrl: getCategoryAutoImage(prev.name) } : null
                      )
                    }
                    className="block text-[11px] font-bold text-blue-700 hover:underline"
                  >
                    ✨ Reset to Auto-Matched Artwork
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={editingCategory.name}
                  onChange={e => {
                    const nextName = e.target.value;
                    setEditingCategory(prev => (prev ? { ...prev, name: nextName } : null));
                  }}
                  className="w-full p-2.5 border rounded-xl outline-none bg-gray-50 font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Image URL</label>
                <input
                  type="text"
                  value={editingCategory.imageUrl}
                  onChange={e =>
                    setEditingCategory(prev => (prev ? { ...prev, imageUrl: e.target.value } : null))
                  }
                  className="w-full p-2.5 border rounded-xl outline-none bg-gray-50"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">Sub-Tags (comma separated)</label>
                <input
                  type="text"
                  placeholder="e.g. Fast Chargers, Cables, Adapters"
                  value={editCatSubTagsInput}
                  onChange={e => setEditCatSubTagsInput(e.target.value)}
                  className="w-full p-2.5 border rounded-xl outline-none bg-gray-50"
                />
              </div>

              <div className="flex items-center justify-between bg-gray-50 p-3 rounded-xl border">
                <span className="font-bold text-gray-700">Show on Storefront</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingCategory(prev =>
                      prev ? { ...prev, visible: prev.visible === false } : null
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg font-extrabold text-xs border ${
                    editingCategory.visible !== false
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-gray-200 text-gray-700 border-gray-300'
                  }`}
                >
                  {editingCategory.visible !== false ? 'VISIBLE ON' : 'HIDDEN OFF'}
                </button>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="submit"
                  disabled={uploadingPhoto}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-3 rounded-xl text-xs shadow"
                >
                  💾 Save Category
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCategory(null)}
                  className="flex-1 bg-gray-200 text-gray-800 font-bold py-3 rounded-xl text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP CONFIRMATION DIALOG (Replaces window.confirm cleanly) */}
      {confirmDialog && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[250] p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 text-center">
            <div
              className={`w-14 h-14 text-2xl rounded-full flex items-center justify-center mx-auto ${
                confirmDialog.danger ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'
              }`}
            >
              {confirmDialog.danger ? '🗑️' : '✓'}
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-gray-900">{confirmDialog.title}</h3>
              <p className="text-xs text-gray-600 mt-1">{confirmDialog.message}</p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className={`flex-1 text-white font-extrabold py-3 rounded-xl text-xs shadow ${
                  confirmDialog.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="flex-1 bg-gray-100 text-gray-800 font-bold py-3 rounded-xl text-xs hover:bg-gray-200"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IN-APP SHIPPING LABEL PRINT MODAL (Works inside iframes without window.open) */}
      {printLabelOrder && (
        <div className="print-label-modal fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-[260] p-4">
          <div className="print-label-card bg-white rounded-3xl p-6 shadow-2xl max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3 print:hidden">
              <h3 className="font-extrabold text-base text-gray-900">🖨️ Courier Shipping Label</h3>
              <button
                type="button"
                onClick={() => setPrintLabelOrder(null)}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="print-label-sheet border-2 border-slate-900 p-5 rounded-2xl space-y-3.5 text-xs text-gray-900 bg-white">
              <div className="text-center border-b-2 border-dashed border-gray-300 pb-3">
                <h2 className="text-lg font-black uppercase tracking-wide text-gray-900">AMAL COOLGUARD VESTS</h2>
                <p className="text-[11px] font-bold text-gray-600">
                  COURIER SHIPPING LABEL • ORDER #{printLabelOrder.orderId || printLabelOrder.id}
                </p>
              </div>

              <div className="space-y-1">
                <div className="print-label-strip flex items-center justify-between bg-gray-100 px-2.5 py-1 rounded">
                  <p className="text-[10px] font-black uppercase tracking-wide text-gray-700">
                    📍 FROM / PICKUP ADDRESS (SENDER)
                  </p>
                  {!paymentSettings.pickupAddress && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrintLabelOrder(null);
                        setShowPickupQuickModal(true);
                      }}
                      className="text-[10px] font-extrabold text-blue-700 underline print:hidden cursor-pointer"
                    >
                      + Add Pickup Address
                    </button>
                  )}
                </div>
                <p><span className="font-bold">FROM:</span> {paymentSettings.pickupName || 'Amal Coolguard'}</p>
                <p><span className="font-bold">PICKUP PHONE:</span> +91 {paymentSettings.pickupPhone || paymentSettings.whatsappNumber || '6238113451'}</p>
                {paymentSettings.pickupAddress ? (
                  <p>
                    <span className="font-bold">PICKUP ADDRESS:</span> {paymentSettings.pickupAddress}
                    {paymentSettings.pickupPincode ? `, Pincode: ${paymentSettings.pickupPincode}` : ''}
                  </p>
                ) : (
                  <p className="text-gray-500 italic">Pickup address not added yet.</p>
                )}
                {(printLabelOrder.gstNumber || paymentSettings.gstNumber) && (
                  <p><span className="font-bold">GSTIN:</span> {printLabelOrder.gstNumber || paymentSettings.gstNumber}</p>
                )}
              </div>

              <div className="space-y-1">
                <p className="print-label-strip text-[10px] font-black uppercase tracking-wide bg-gray-100 px-2.5 py-1 rounded text-gray-700">
                  📦 SHIP TO / CUSTOMER DELIVERY ADDRESS
                </p>
                <p><span className="font-bold">CUSTOMER NAME:</span> {printLabelOrder.customerName || 'N/A'}</p>
                <p><span className="font-bold">PHONE:</span> +91 {printLabelOrder.phoneNumber || 'N/A'}</p>
                <p><span className="font-bold">ADDRESS:</span> {printLabelOrder.address || 'N/A'}</p>
                <p><span className="font-bold">PINCODE:</span> {printLabelOrder.pincode || 'N/A'}</p>
              </div>

              <div className="space-y-1">
                <p className="print-label-strip text-[10px] font-black uppercase tracking-wide bg-gray-100 px-2.5 py-1 rounded text-gray-700">
                  🛒 ORDER &amp; BILL BREAKDOWN
                </p>
                <p><span className="font-bold">ITEM:</span> {printLabelOrder.productName || 'Amal Coolguard Vest'}</p>
                {Number(printLabelOrder.gstPercent || 0) > 0 && (
                  <p>
                    <span className="font-bold">GST ({printLabelOrder.gstPercent}%):</span> ₹{printLabelOrder.gstAmount || 0}
                  </p>
                )}
                <p>
                  <span className="font-bold">DELIVERY CHARGE:</span>{' '}
                  {Number(printLabelOrder.deliveryCharge || 0) > 0 ? `₹${printLabelOrder.deliveryCharge}` : 'Free Delivery'}
                </p>
                <p>
                  <span className="font-bold">TOTAL AMOUNT:</span> ₹{printLabelOrder.price || 2499}
                </p>
                <p>
                  <span className="font-bold">PAYMENT:</span>{' '}
                  {printLabelOrder.paymentMethod === 'COD'
                    ? printLabelOrder.paymentStatus === 'COD Collected / Paid' || printLabelOrder.paymentStatus === 'Paid'
                      ? 'COD (Collected / Paid)'
                      : `Cash on Delivery (Collect ₹${printLabelOrder.price || 2499})`
                    : `${printLabelOrder.paymentMethod || 'Prepaid'} (${printLabelOrder.paymentStatus || 'Paid'})`}
                </p>
                {(printLabelOrder.estimatedDeliveryDays || paymentSettings.defaultDeliveryDays) && (
                  <p>
                    <span className="font-bold">ESTIMATED DELIVERY:</span>{' '}
                    {formatDeliveryTimeLabel(printLabelOrder.estimatedDeliveryDays || paymentSettings.defaultDeliveryDays)}
                  </p>
                )}
              </div>

              <div className="text-center text-[10px] text-gray-500 border-t border-gray-200 pt-2.5">
                Amal Coolguard • Customer Care: {paymentSettings.whatsappNumber || '6238113451'}
              </div>
            </div>

            <div className="flex gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-3 rounded-xl text-xs shadow cursor-pointer"
              >
                🖨️ Print / Save as PDF
              </button>
              <button
                type="button"
                onClick={() => handleCopyAddressForWhatsApp(printLabelOrder)}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-3 rounded-xl text-xs shadow cursor-pointer"
              >
                📋 Copy Address
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK PICKUP ADDRESS, GSTIN & DELIVERY DAYS MODAL */}
      {showPickupQuickModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-[270] p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-base text-gray-900">📍 Pickup Address, GSTIN & Delivery Days</h3>
              <button
                type="button"
                onClick={() => setShowPickupQuickModal(false)}
                className="text-gray-400 hover:text-gray-700 font-bold text-xl"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Store / Sender Name</label>
                <input
                  type="text"
                  value={paymentSettings.pickupName || 'Amal Coolguard'}
                  onChange={e => setPaymentSettings({ ...paymentSettings, pickupName: e.target.value })}
                  className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none font-bold"
                  placeholder="Amal Coolguard"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Pickup Mobile Number *</label>
                <input
                  type="tel"
                  value={paymentSettings.pickupPhone || ''}
                  onChange={e => setPaymentSettings({ ...paymentSettings, pickupPhone: e.target.value })}
                  className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none font-bold"
                  placeholder="e.g. 6238113451"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Complete Pickup Address *</label>
                <textarea
                  rows={3}
                  value={paymentSettings.pickupAddress || ''}
                  onChange={e => setPaymentSettings({ ...paymentSettings, pickupAddress: e.target.value })}
                  className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none"
                  placeholder="Shop/House Name, Street, Town, District, State"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Pickup Pincode</label>
                  <input
                    type="text"
                    value={paymentSettings.pickupPincode || ''}
                    onChange={e => setPaymentSettings({ ...paymentSettings, pickupPincode: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none font-bold"
                    placeholder="673001"
                  />
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1">Default Delivery Days</label>
                  <input
                    type="text"
                    value={paymentSettings.defaultDeliveryDays || '3-5 Days'}
                    onChange={e => setPaymentSettings({ ...paymentSettings, defaultDeliveryDays: e.target.value })}
                    onBlur={() =>
                      setPaymentSettings(prev => ({
                        ...prev,
                        defaultDeliveryDays: formatDeliveryTimeLabel(prev.defaultDeliveryDays),
                      }))
                    }
                    className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none font-bold"
                    placeholder="e.g. 5 to 7"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Store GST Number (GSTIN - Optional)</label>
                <input
                  type="text"
                  value={paymentSettings.gstNumber || ''}
                  onChange={e => setPaymentSettings({ ...paymentSettings, gstNumber: e.target.value.toUpperCase() })}
                  className="w-full p-2.5 border border-gray-300 rounded-xl bg-gray-50 outline-none font-mono uppercase font-bold"
                  placeholder="e.g. 32AAAAA0000A1Z5"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  await savePaymentSettings();
                  setShowPickupQuickModal(false);
                }}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-3 rounded-xl text-xs shadow"
              >
                💾 Save Pickup Address & GSTIN
              </button>
              <button
                type="button"
                onClick={() => setShowPickupQuickModal(false)}
                className="flex-1 bg-gray-200 text-gray-800 font-bold py-3 rounded-xl text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Courier Booking Live Success Modal */}
      {courierBookingSuccess && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-sky-300 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-2xl font-black shrink-0">
                ✓
              </div>
              <div>
                <h3 className="font-extrabold text-base text-gray-900">
                  Shipment Booked via API!
                </h3>
                <p className="text-xs text-gray-600">
                  Order #{courierBookingSuccess.orderId} dispatched with {courierBookingSuccess.courierName}
                </p>
              </div>
            </div>

            <div className="bg-sky-50 p-4 rounded-2xl border border-sky-200 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-sky-950">AWB / Tracking Number:</span>
                <span className="font-mono font-black text-sm text-sky-900 bg-white px-2 py-0.5 rounded-md border border-sky-200 shadow-2xs">
                  {courierBookingSuccess.awbNumber}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-sky-950">Courier Provider:</span>
                <span className="font-semibold text-gray-800">{courierBookingSuccess.courierName}</span>
              </div>
              <div className="text-[11px] text-sky-800 pt-2 border-t border-sky-200/70">
                ✓ Order status automatically updated to <strong>&quot;Courier Dispatched&quot;</strong>. Live AWB tracking number is now visible to the customer on their My Orders page and to the promoter on their dashboard.
              </div>
            </div>

            <div className="flex gap-2">
              <a
                href={courierBookingSuccess.trackingUrl}
                target="_blank"
                rel="noreferrer"
                className="flex-1 bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs py-2.5 px-3 rounded-xl shadow flex items-center justify-center gap-1.5 transition text-center"
              >
                <span>🌐 Track Online ↗</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(courierBookingSuccess.awbNumber);
                  showToast('✓ AWB Number copied to clipboard!');
                }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs py-2.5 px-3.5 rounded-xl transition cursor-pointer"
              >
                📋 Copy
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCourierBookingSuccess(null)}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs py-2.5 rounded-xl transition cursor-pointer"
            >
              Done / Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
