import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  toAppUser,
  mapCategoryFromDb,
  mapLiveConfigFromDb,
  mapProductFromDb,
  mapLiveItemFromDb,
  mapReviewFromDb,
  mapReviewToDb,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { Product, ProductReview } from '../data/mockProducts';
import { type CategoryItem } from '../utils/categoryArt';
import { ThemeSwitcher } from '../context/ThemeContext';
import { useLanguage, LanguageSelector } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import LocationPickerModal from './LocationPickerModal';
import { CardPaginationDots } from './MultiSlideCardMedia';
import {
  getSavedDeliveryLocation,
  getSavedLocationDisplayLabel,
  isPlaceholderLocation,
} from '../utils/locationSync';
import {
  getCatalogProducts,
  mergeRemoteCatalogProducts,
  syncDeletedProductIds,
  isProductDeleted,
  getCategoryItems,
  mergeRemoteCategoryItems,
  syncDeletedCategoryIds,
  getActiveReferralCode,
  syncReferralFromUrl,
  restoreDeletedCustomerMobile,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  markRemotePaymentSettingsConfirmed,
  shouldSkipRemotePaymentSnapshot,
  mergeRemotePaymentSettings,
  StorePaymentSettings,
  calculateProductTotals,
  safeJsonParse,
  getLiveConfig,
  saveLiveConfig,
  getLiveItems,
  mergeRemoteLiveItems,
  syncDeletedLiveItemIds,
  isLiveConfigCurrentlyActive,
  liveItemToProduct,
  getYoutubeEmbedUrl,
  getProductReviews,
  saveProductReview,
  syncRemoteReviews,
  formatDeliveryTimeLabel,
  resolveCommissionForProduct,
  type LiveSaleConfig,
  type LiveSaleItem,
} from '../utils/storeSync';
import { parseSpecsFromFeatures } from '../utils/categorySpecs';

type DetailedProduct = Product & { liveVideos?: string[]; isLiveDeal?: boolean };

export default function ProductDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useLanguage();
  const { user, authReady, profile, updateUserProfile, recordLocalOrder, refreshMyOrders } = useAuth();

  const findProductFromCatalog = (targetId?: string): DetailedProduct | null => {
    if (targetId && targetId.startsWith('live_')) {
      const liveId = targetId.slice(5);
      const foundLive = getLiveItems().find(i => i.id === liveId || `live_${i.id}` === targetId);
      if (foundLive) return liveItemToProduct(foundLive);
    }
    const catalog = getCatalogProducts();
    if (!targetId) return catalog[0] || null;
    if (isProductDeleted(targetId)) return null;
    return catalog.find(p => p.id === targetId) || null;
  };

  // Synchronous initial product state lookup from Admin-synced catalog
  const [product, setProduct] = useState<DetailedProduct | null>(() => findProductFromCatalog(id));
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [liveItems, setLiveItems] = useState<LiveSaleItem[]>(() => getLiveItems());
  const [liveConfig, setLiveConfig] = useState<LiveSaleConfig>(() => getLiveConfig());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() => getPaymentSettings());
  const [remotePaymentReady, setRemotePaymentReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const [remoteCatalogReady, setRemoteCatalogReady] = useState<boolean>(false);
  const remoteReady = remotePaymentReady && remoteCatalogReady;
  const latestProductRef = useRef<DetailedProduct | null>(product);
  latestProductRef.current = product;
  const latestSettingsRef = useRef<StorePaymentSettings>(paymentSettings);
  latestSettingsRef.current = paymentSettings;
  const [loading] = useState(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState<1 | 2 | 3>(1);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3>(1);
  const [submittedOrderId, setSubmittedOrderId] = useState<string | null>(null);
  const [submittedDocId, setSubmittedDocId] = useState<string | null>(null);
  const [submittedPaymentId, setSubmittedPaymentId] = useState<string | null>(null);
  const [submittedPaymentStatus, setSubmittedPaymentStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderErrorMsg, setOrderErrorMsg] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [selectedColorIndex, setSelectedColorIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState('');
  const [upiStage, setUpiStage] = useState<'idle' | 'processing_gateway' | 'failed'>('idle');
  const [upiFailure, setUpiFailure] = useState<{ code?: string; reason?: string; message: string; at: string } | null>(null);
  const [gatewayStage, setGatewayStage] = useState<'idle' | 'processing' | 'failed'>('idle');
  const [gatewayFailure, setGatewayFailure] = useState<{ code?: string; reason?: string; message: string; at: string } | null>(null);
  const [cardStage, setCardStage] = useState<'idle' | 'processing_gateway' | 'failed'>('idle');
  const [cardFailure, setCardFailure] = useState<{ code?: string; reason?: string; message: string; at: string } | null>(null);
  const [showPriceBreakdown, setShowPriceBreakdown] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<string>(() =>
    getSavedLocationDisplayLabel()
  );
  const [showLocationModal, setShowLocationModal] = useState(false);

  const resetPaymentFlowStates = () => {
    setOrderErrorMsg('');
    setUpiStage('idle');
    setUpiFailure(null);
    setGatewayStage('idle');
    setGatewayFailure(null);
    setCardStage('idle');
    setCardFailure(null);
  };

  useEffect(() => {
    setQuantity(1);
    setSelectedColorIndex(0);
    setSelectedImageIndex(0);
    setSelectedSize('');
  }, [id]);

  useEffect(() => {
    if (typeof product?.stock === 'number' && Number.isFinite(product.stock) && product.stock > 0) {
      const cap = Math.floor(product.stock);
      setQuantity(prev => Math.max(1, Math.min(cap, prev)));
    }
  }, [product?.stock]);
  const addressEditedRef = useRef(false);
  const pincodeEditedRef = useRef(false);
  const galleryTouchStartXRef = useRef<number | null>(null);

  const openCheckout = () => {
    if (!showOrderNowButton || isProductBlocked) return;
    resetPaymentFlowStates();
    setSubmittedOrderId(null);
    setSubmittedDocId(null);
    setSubmittedPaymentId(null);
    setSubmittedPaymentStatus(null);
    setCheckoutStep(1);
    setShowPriceBreakdown(false);
    setShowOrderModal(true);
  };

  const closeCheckout = () => {
    setShowOrderModal(false);
    setSubmittedOrderId(null);
    setSubmittedDocId(null);
    setSubmittedPaymentId(null);
    setSubmittedPaymentStatus(null);
    resetPaymentFlowStates();
    setCheckoutStep(1);
    setShowPriceBreakdown(false);
  };

  // Interactive Reviews state (synced with storeSync & Firestore)
  const [reviewsList, setReviewsList] = useState<ProductReview[]>(() =>
    getProductReviews(id).filter(r => r.status !== 'hidden')
  );
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [newRating, setNewRating] = useState(5);
  const [reviewerName, setReviewerName] = useState('');
  const [reviewerLocation, setReviewerLocation] = useState('');
  const [reviewerComment, setReviewerComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmittedNotice, setReviewSubmittedNotice] = useState(false);

  const resolveDefaultPaymentMethod = (settings: StorePaymentSettings, prod?: Product | null): string => {
    if (settings.enableUPI !== false && prod?.enableUPI !== false) return 'UPI';
    if (settings.enableCOD !== false && prod?.enableCOD !== false) return 'COD';
    if (settings.enableCard !== false && prod?.enableCard !== false) return 'Card';
    if (settings.enablePaymentGateway) return 'Gateway';
    return '';
  };

  // Customer order form state with auto-fill from detected GPS/Map location & logged in user profile
  const [formData, setFormData] = useState(() => {
    try {
      const initSettings = getPaymentSettings();
      const initialProd = findProductFromCatalog(id);
      const session = safeJsonParse<any>(localStorage.getItem('amal_customer_session'), null);
      const savedLoc = getSavedDeliveryLocation();
      const savedAddr =
        savedLoc?.fullAddress && !isPlaceholderLocation(savedLoc.fullAddress)
          ? savedLoc.fullAddress
          : '';
      const savedPin = savedLoc?.pincode || '';
      return {
        customerName: profile?.name || user?.displayName || session?.name || '',
        phoneNumber: profile?.mobile || session?.mobile || '',
        address: savedAddr || profile?.address || session?.address || '',
        pincode: savedPin || profile?.pincode || session?.pincode || '',
        paymentMethod: resolveDefaultPaymentMethod(initSettings, initialProd),
        merchantUpiId: initSettings.merchantUpiId || 'amalcoolguard@upi',
        whatsappNumber: initSettings.whatsappNumber || '6238113451',
      };
    } catch {
      return {
        customerName: '',
        phoneNumber: '',
        address: '',
        pincode: '',
        paymentMethod: 'UPI',
        merchantUpiId: 'amalcoolguard@upi',
        whatsappNumber: '6238113451',
      };
    }
  });

  // Sync customer form fields when authenticated user profile or saved location loads
  useEffect(() => {
    const savedLoc = getSavedDeliveryLocation();
    const savedAddr =
      savedLoc?.fullAddress && !isPlaceholderLocation(savedLoc.fullAddress)
        ? savedLoc.fullAddress
        : '';
    const savedPin = savedLoc?.pincode || '';

    setFormData(prev => ({
      ...prev,
      customerName: prev.customerName || profile?.name || user?.displayName || '',
      phoneNumber: prev.phoneNumber || profile?.mobile || '',
      address: prev.address || savedAddr || profile?.address || '',
      pincode: prev.pincode || savedPin || profile?.pincode || '',
    }));
  }, [user, profile]);

  // Keep selected paymentMethod aligned whenever global paymentSettings or product-level rules change
  useEffect(() => {
    setFormData(prev => {
      const isAllowed =
        (prev.paymentMethod === 'UPI' && paymentSettings.enableUPI !== false && product?.enableUPI !== false) ||
        (prev.paymentMethod === 'COD' && paymentSettings.enableCOD !== false && product?.enableCOD !== false) ||
        (prev.paymentMethod === 'Card' && paymentSettings.enableCard !== false && product?.enableCard !== false) ||
        (prev.paymentMethod === 'Gateway' && Boolean(paymentSettings.enablePaymentGateway));
      const nextMethod = isAllowed
        ? prev.paymentMethod
        : resolveDefaultPaymentMethod(paymentSettings, product);
      if (nextMethod === prev.paymentMethod) return prev;
      return {
        ...prev,
        paymentMethod: nextMethod,
      };
    });
  }, [
    paymentSettings.enableUPI,
    paymentSettings.enableCOD,
    paymentSettings.enableCard,
    paymentSettings.enablePaymentGateway,
    paymentSettings.paymentGatewayCode,
    product?.enableUPI,
    product?.enableCOD,
    product?.enableCard,
  ]);

  const hiddenCategoryNames = new Set(
    categoryItems
      .filter(cat => cat.visible === false)
      .map(cat => cat.name.trim().toLowerCase())
  );
  const hiddenProductIdSet = new Set(
    catalogProducts.filter(p => p.visible === false).map(p => p.id)
  );
  const isLiveItemRoute = Boolean(id && id.startsWith('live_'));
  const liveAllowed =
    paymentSettings.enableStorefrontButtons !== false &&
    paymentSettings.enableLiveShowcase !== false;
  const sessionLiveActive = isLiveConfigCurrentlyActive(liveConfig);
  const matchedLiveItem = isLiveItemRoute
    ? liveItems.find(i => i.id === id!.slice(5) || `live_${i.id}` === id) || null
    : null;

  const isLiveRouteBlocked = isLiveItemRoute && (
    !liveAllowed ||
    !matchedLiveItem ||
    matchedLiveItem.visible === false ||
    (!matchedLiveItem.isCatalogProduct && !sessionLiveActive) ||
    Boolean(matchedLiveItem.category && hiddenCategoryNames.has(matchedLiveItem.category.trim().toLowerCase())) ||
    Boolean(
      matchedLiveItem.linkedProductId &&
        (isProductDeleted(matchedLiveItem.linkedProductId) ||
          hiddenProductIdSet.has(matchedLiveItem.linkedProductId))
    )
  );

  const isCatalogProductBlocked =
    !product ||
    (!isLiveItemRoute && isProductDeleted(product.id)) ||
    product.visible === false ||
    Boolean(product.category && hiddenCategoryNames.has(product.category.trim().toLowerCase()));

  const isProductBlocked = isLiveRouteBlocked || isCatalogProductBlocked;
  const showOrderNowButton =
    remoteReady &&
    !isProductBlocked &&
    paymentSettings.enableStorefrontButtons !== false &&
    paymentSettings.enableOrderNowButton !== false;

  useEffect(() => {
    if (remoteReady && isLiveItemRoute && !liveAllowed) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, isLiveItemRoute, liveAllowed, navigate]);

  useEffect(() => {
    if (remoteReady && showOrderModal && (!showOrderNowButton || isProductBlocked)) {
      setShowOrderModal(false);
    }
  }, [remoteReady, showOrderModal, showOrderNowButton, isProductBlocked]);

  // If user just returned from /login?redirect=...openOrder=1, open the booking modal automatically
  useEffect(() => {
    if (
      remoteReady &&
      authReady &&
      user &&
      searchParams.get('openOrder') === '1' &&
      product &&
      showOrderNowButton &&
      !isProductBlocked
    ) {
      openCheckout();
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('openOrder');
      setSearchParams(nextParams, { replace: true });
    }
  }, [remoteReady, authReady, user, product, showOrderNowButton, isProductBlocked, searchParams, setSearchParams]);

  useEffect(() => {
    let isMounted = true;
    let categoriesInitConfirmed = localStorage.getItem('amal_categories_initialized') === 'true';
    let catalogInitConfirmed = localStorage.getItem('amal_catalog_initialized') === 'true';

    syncReferralFromUrl(false);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted) {
        setRemoteCatalogReady(true);
        if (localStorage.getItem('amal_payment_settings')) {
          setRemotePaymentReady(true);
        }
      }
    }, 5000);

    const applySettings = (nextSettings: StorePaymentSettings, targetProd?: Product | null) => {
      latestSettingsRef.current = nextSettings;
      if (targetProd !== undefined) {
        latestProductRef.current = targetProd as DetailedProduct | null;
      }
      const prod = targetProd !== undefined ? targetProd : latestProductRef.current;
      setPaymentSettings(nextSettings);
      setFormData(prev => {
        const isCurrentAllowed =
          (prev.paymentMethod === 'UPI' && nextSettings.enableUPI !== false && prod?.enableUPI !== false) ||
          (prev.paymentMethod === 'COD' && nextSettings.enableCOD !== false && prod?.enableCOD !== false) ||
          (prev.paymentMethod === 'Card' && nextSettings.enableCard !== false && prod?.enableCard !== false) ||
          (prev.paymentMethod === 'Gateway' && Boolean(nextSettings.enablePaymentGateway));

        return {
          ...prev,
          paymentMethod: isCurrentAllowed ? prev.paymentMethod : resolveDefaultPaymentMethod(nextSettings, prod),
          merchantUpiId: nextSettings.merchantUpiId || prev.merchantUpiId,
          whatsappNumber: nextSettings.whatsappNumber || prev.whatsappNumber || '6238113451',
        };
      });
    };

    applySettings(getPaymentSettings(), latestProductRef.current);

    const handleSync = () => {
      if (isMounted) {
        const updatedP = findProductFromCatalog(id);
        setProduct(updatedP);
        setCatalogProducts(getCatalogProducts());
        setCategoryItems(getCategoryItems());
        setLiveItems(getLiveItems());
        setLiveConfig(getLiveConfig());
        applySettings(getPaymentSettings(), updatedP);
        if (hasConfirmedRemotePaymentSettings()) setRemotePaymentReady(true);
        setSelectedLocation(getSavedLocationDisplayLabel());

        const latestLoc = getSavedDeliveryLocation();
        if (latestLoc) {
          setFormData(prev => ({
            ...prev,
            address:
              !addressEditedRef.current &&
              latestLoc.fullAddress &&
              !isPlaceholderLocation(latestLoc.fullAddress)
                ? latestLoc.fullAddress
                : prev.address,
            pincode: !pincodeEditedRef.current && latestLoc.pincode ? latestLoc.pincode : prev.pincode,
          }));
        }
      }
    };
    window.addEventListener('amal_store_updated', handleSync);
    window.addEventListener('storage', handleSync);

    const fetchRemoteSettingsAndProduct = async () => {
      try {
        const paymentDocRef = doc(db, 'settings', 'payment');
        const [
          settingsSnap,
          catSettingsSnap,
          catalogSettingsSnap,
          liveCfgSnap,
          catsSnap,
          prodsSnap,
          liveItemsSnap,
        ] = await Promise.all([
          getDocFromServer(paymentDocRef).catch(() => getDoc(paymentDocRef)),
          getDocFromServer(doc(db, 'settings', 'categories')).catch(() =>
            getDoc(doc(db, 'settings', 'categories'))
          ),
          getDocFromServer(doc(db, 'settings', 'catalog')).catch(() =>
            getDoc(doc(db, 'settings', 'catalog'))
          ),
          getDocFromServer(doc(db, 'settings', 'live')).catch(() =>
            getDoc(doc(db, 'settings', 'live'))
          ),
          getDocsFromServer(collection(db, 'categories')).catch(() =>
            getDocs(collection(db, 'categories'))
          ),
          getDocsFromServer(collection(db, 'products')).catch(() =>
            getDocs(collection(db, 'products'))
          ),
          getDocsFromServer(collection(db, 'live_items')).catch(() =>
            getDocs(collection(db, 'live_items'))
          ),
        ]);

        if (!isMounted) return;

        if (settingsSnap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          const synced = mergeRemotePaymentSettings(
            settingsSnap.data() as Partial<StorePaymentSettings>
          );
          applySettings(synced, latestProductRef.current);
        }

        if (catSettingsSnap.exists()) {
          const csData = catSettingsSnap.data();
          if (csData?.initialized) categoriesInitConfirmed = true;
          if (Array.isArray(csData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(csData.deletedCategoryIds);
          }
        }
        if (catalogSettingsSnap.exists()) {
          const catData = catalogSettingsSnap.data();
          if (catData?.initialized) catalogInitConfirmed = true;
          if (Array.isArray(catData?.deletedIds)) {
            syncDeletedProductIds(catData.deletedIds);
          }
        }
        if (liveCfgSnap.exists()) {
          const lData = liveCfgSnap.data();
          if (Array.isArray(lData?.deletedLiveIds)) {
            syncDeletedLiveItemIds(lData.deletedLiveIds);
          }
          setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(lData), false));
        }

        setCategoryItems(
          mergeRemoteCategoryItems(
            catsSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id)),
            { authoritative: categoriesInitConfirmed }
          )
        );
        const fetchedProds = prodsSnap.docs.map(d => mapProductFromDb(d.data(), d.id));
        setCatalogProducts(
          mergeRemoteCatalogProducts(fetchedProds, { authoritative: catalogInitConfirmed })
        );
        setLiveItems(
          mergeRemoteLiveItems(liveItemsSnap.docs.map(d => mapLiveItemFromDb(d.data(), d.id)))
        );

        if (id) {
          if (id.startsWith('live_')) {
            const liveId = id.slice(5);
            try {
              const liveSnap = await getDocFromServer(doc(db, 'live_items', liveId)).catch(() =>
                getDoc(doc(db, 'live_items', liveId))
              );
              if (isMounted) {
                if (liveSnap.exists()) {
                  const lp = liveItemToProduct(mapLiveItemFromDb(liveSnap.data(), liveSnap.id));
                  setProduct(lp);
                  applySettings(latestSettingsRef.current, lp);
                } else {
                  setProduct(null);
                  applySettings(latestSettingsRef.current, null);
                }
              }
            } catch {
              if (isMounted) {
                const cp = findProductFromCatalog(id);
                setProduct(cp);
                applySettings(latestSettingsRef.current, cp);
              }
            }
          } else if (isProductDeleted(id)) {
            if (isMounted) setProduct(null);
          } else {
            try {
              const prodSnap = await getDocFromServer(doc(db, 'products', id)).catch(() =>
                getDoc(doc(db, 'products', id))
              );
              if (isMounted) {
                if (prodSnap.exists()) {
                  const rp = mapProductFromDb(prodSnap.data(), prodSnap.id);
                  setProduct(rp);
                  applySettings(latestSettingsRef.current, rp);
                } else {
                  const cp = findProductFromCatalog(id);
                  setProduct(cp);
                  applySettings(latestSettingsRef.current, cp);
                }
              }
            } catch {
              if (isMounted) {
                const cp = findProductFromCatalog(id);
                setProduct(cp);
                applySettings(latestSettingsRef.current, cp);
              }
            }
          }
        }
      } catch {
        // Fallback silently to local settings
      } finally {
        if (isMounted) {
          setRemoteCatalogReady(true);
          if (hasConfirmedRemotePaymentSettings() || localStorage.getItem('amal_payment_settings')) {
            setRemotePaymentReady(true);
          }
        }
      }
    };

    fetchRemoteSettingsAndProduct();

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        const synced = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        markRemotePaymentSettingsConfirmed();
        setRemotePaymentReady(true);
        applySettings(synced, latestProductRef.current);
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'settings/payment');
      }
    );

    const unsubCatSettings = onSnapshot(
      doc(db, 'settings', 'categories'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (data?.initialized) categoriesInitConfirmed = true;
        if (Array.isArray(data?.deletedCategoryIds)) {
          syncDeletedCategoryIds(data.deletedCategoryIds);
          setCategoryItems(getCategoryItems());
        }
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'settings/categories');
      }
    );

    const unsubCategories = onSnapshot(
      collection(db, 'categories'),
      snap => {
        if (!isMounted) return;
        const isInit =
          categoriesInitConfirmed ||
          localStorage.getItem('amal_categories_initialized') === 'true';
        if (!snap.empty || (!snap.metadata.fromCache && isInit)) {
          setCategoryItems(
            mergeRemoteCategoryItems(
              snap.docs.map(d => mapCategoryFromDb(d.data(), d.id)),
              { authoritative: !snap.metadata.fromCache && isInit }
            )
          );
        }
      },
      error => {
        handleFirestoreError(error, OperationType.LIST, 'categories');
      }
    );

    const unsubCatalogSettings = onSnapshot(
      doc(db, 'settings', 'catalog'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (data?.initialized) catalogInitConfirmed = true;
        if (Array.isArray(data?.deletedIds)) {
          syncDeletedProductIds(data.deletedIds);
          setCatalogProducts(getCatalogProducts());
          if (id && !id.startsWith('live_') && isProductDeleted(id)) {
            setProduct(null);
          }
        }
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'settings/catalog');
      }
    );

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snap => {
        if (!isMounted) return;
        const isInit =
          catalogInitConfirmed ||
          localStorage.getItem('amal_catalog_initialized') === 'true';
        if (!snap.empty || (!snap.metadata.fromCache && isInit)) {
          setCatalogProducts(
            mergeRemoteCatalogProducts(
              snap.docs.map(d => mapProductFromDb(d.data(), d.id)),
              { authoritative: !snap.metadata.fromCache && isInit }
            )
          );
        }
      },
      error => {
        handleFirestoreError(error, OperationType.LIST, 'products');
      }
    );

    const unsubLiveCfg = onSnapshot(
      doc(db, 'settings', 'live'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (Array.isArray(data?.deletedLiveIds)) {
          syncDeletedLiveItemIds(data.deletedLiveIds);
        }
        setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(data), false));
        setLiveItems(getLiveItems());
      },
      error => {
        handleFirestoreError(error, OperationType.GET, 'settings/live');
      }
    );

    const unsubLiveItems = onSnapshot(
      collection(db, 'live_items'),
      snap => {
        if (!isMounted) return;
        setLiveItems(
          mergeRemoteLiveItems(snap.docs.map(d => mapLiveItemFromDb(d.data(), d.id)))
        );
      },
      error => {
        handleFirestoreError(error, OperationType.LIST, 'live_items');
      }
    );

    const unsubProd = id
      ? id.startsWith('live_')
        ? onSnapshot(
            doc(db, 'live_items', id.slice(5)),
            snap => {
              if (!isMounted) return;
              if (!snap.exists()) {
                if (!snap.metadata.fromCache) {
                  setProduct(null);
                }
                return;
              }
              const lp = liveItemToProduct(mapLiveItemFromDb(snap.data(), snap.id));
              setProduct(lp);
              applySettings(latestSettingsRef.current, lp);
            },
            () => {}
          )
        : onSnapshot(
            doc(db, 'products', id),
            snap => {
              if (!isMounted) return;
              if (isProductDeleted(id)) {
                setProduct(null);
                return;
              }
              if (snap.exists()) {
                const rp = mapProductFromDb(snap.data(), snap.id);
                setProduct(rp);
                applySettings(latestSettingsRef.current, rp);
              } else if (!snap.metadata.fromCache && catalogInitConfirmed) {
                setProduct(null);
              }
            },
            error => {
              handleFirestoreError(error, OperationType.GET, `products/${id}`);
            }
          )
      : null;

    // Migrate any legacy per-product localStorage reviews into unified store
    const legacyLocalRev = safeJsonParse<any[]>(localStorage.getItem(`amal_reviews_${id}`), []);
    if (id && legacyLocalRev.length > 0) {
      legacyLocalRev.forEach((legacy, idx) => {
        if (legacy && legacy.comment) {
          saveProductReview({
            id: legacy.id || `legacy_${id}_${idx}_${String(legacy.comment).slice(0, 12).replace(/[^a-zA-Z0-9]/g, '')}`,
            productId: id,
            productName: product?.name,
            userName: legacy.name || 'Verified Customer',
            location: legacy.location || 'Customer',
            rating: Math.max(1, Math.min(5, Number(legacy.rating || 5))),
            comment: String(legacy.comment),
            status: 'approved',
            createdAt: legacy.createdAt || new Date().toISOString(),
          });
        }
      });
      localStorage.removeItem(`amal_reviews_${id}`);
    }

    const refreshLocalReviews = () => {
      if (!isMounted || !id) return;
      setReviewsList(getProductReviews(id).filter(r => r.status !== 'hidden'));
    };
    refreshLocalReviews();

    const unsubReviews = id
      ? onSnapshot(
          query(collection(db, 'reviews'), where('productId', '==', id)),
          snap => {
            if (!isMounted) return;
            const fetched = snap.docs.map(d => mapReviewFromDb(d.data(), d.id));
            if (fetched.length > 0) {
              syncRemoteReviews(fetched);
            }
            setReviewsList(getProductReviews(id).filter(r => r.status !== 'hidden'));
          },
          err => {
            console.warn('Firestore reviews listener warning:', err);
          }
        )
      : null;

    const handleReviewsSync = () => refreshLocalReviews();
    window.addEventListener('amal_store_updated', handleReviewsSync);

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubSettings();
      unsubCatSettings();
      unsubCategories();
      unsubCatalogSettings();
      unsubProducts();
      unsubLiveCfg();
      unsubLiveItems();
      if (unsubProd) unsubProd();
      if (unsubReviews) unsubReviews();
      window.removeEventListener('amal_store_updated', handleReviewsSync);
      window.removeEventListener('amal_store_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [id]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewerComment.trim() || !id || submittingReview) return;

    setSubmittingReview(true);
    const reviewId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const resolvedName =
      reviewerName.trim() ||
      profile?.name ||
      user?.displayName ||
      'Verified Customer';
    const savedLoc = getSavedDeliveryLocation();
    const resolvedLocation =
      reviewerLocation.trim() ||
      (savedLoc && !isPlaceholderLocation(savedLoc.displayName) ? savedLoc.displayName : '') ||
      'Customer';

    const newRev: ProductReview = {
      id: reviewId,
      productId: id,
      productName: product?.name || 'Product',
      userId: user?.uid || '',
      userEmail: user?.email || '',
      userName: resolvedName,
      location: resolvedLocation,
      rating: newRating,
      comment: reviewerComment.trim(),
      status: 'approved',
      createdAt: new Date().toISOString(),
    };

    saveProductReview(newRev);
    setReviewsList(getProductReviews(id).filter(r => r.status !== 'hidden'));

    try {
      await setDoc(doc(db, 'reviews', reviewId), mapReviewToDb(newRev));
    } catch (err) {
      console.warn('Firestore review submit warning:', err);
    }

    setReviewerComment('');
    setReviewerName('');
    setReviewerLocation('');
    setShowReviewForm(false);
    setSubmittingReview(false);
    setReviewSubmittedNotice(true);
    setTimeout(() => setReviewSubmittedNotice(false), 3500);
  };

  const parseGatewayMetaFromSettings = (settingsObj: StorePaymentSettings) => {
    const raw = (settingsObj.paymentGatewayCode || '').trim();
    const hasApiKey = raw.length > 0;
    const rzpMatch = raw.match(/rzp_(?:test|live)_[A-Za-z0-9]+/);
    const razorpayKey = rzpMatch ? rzpMatch[0] : null;
    const isRazorpayKeyValid = Boolean(razorpayKey && /^rzp_(?:test|live)_[A-Za-z0-9]{10,}$/.test(razorpayKey));

    let cashfreeSessionId: string | null = null;
    const cfSessionMatch = raw.match(/session_[A-Za-z0-9_-]{8,}/);
    if (cfSessionMatch) {
      cashfreeSessionId = cfSessionMatch[0];
    }

    let apiEndpoint: string | null = null;
    try {
      if (raw.startsWith('{') && raw.endsWith('}')) {
        const parsed = JSON.parse(raw);
        const cfCand = parsed?.payment_session_id || parsed?.paymentSessionId || parsed?.sessionId;
        if (typeof cfCand === 'string' && cfCand.trim()) {
          cashfreeSessionId = cfCand.trim();
        }
        const candidate = parsed?.apiUrl || parsed?.endpoint || parsed?.paymentUrl || parsed?.url;
        if (typeof candidate === 'string' && /^https:\/\//i.test(candidate.trim())) {
          apiEndpoint = candidate.trim();
        }
      }
    } catch {
      // ignore non-JSON gateway config
    }

    const urlMatch = raw.match(/https:\/\/[^\s"'<>]+/i);
    const urlCandidate =
      urlMatch && !urlMatch[0].includes('checkout.razorpay.com') && !urlMatch[0].includes('sdk.cashfree.com')
        ? urlMatch[0]
        : null;
    if (!apiEndpoint && urlCandidate && !/<script/i.test(raw)) {
      apiEndpoint = urlCandidate;
    }

    return {
      hasApiKey,
      enabled: Boolean(settingsObj.enablePaymentGateway && hasApiKey),
      mode: settingsObj.paymentGatewayMode === 'live' ? 'live' : 'test',
      raw,
      razorpayKey,
      isRazorpayKeyValid,
      cashfreeSessionId,
      apiEndpoint,
      gatewayUrl: urlCandidate,
    };
  };

  const getConfiguredGatewayMeta = () => parseGatewayMetaFromSettings(paymentSettings);

  const fetchLatestPaymentSettingsForCheckout = async (): Promise<StorePaymentSettings> => {
    try {
      const paymentDocRef = doc(db, 'settings', 'payment');
      const snap = await getDocFromServer(paymentDocRef).catch(() => getDoc(paymentDocRef));
      if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
        const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        setPaymentSettings(merged);
        latestSettingsRef.current = merged;
        return merged;
      }
    } catch {
      // Fall back to latest synced state when offline
    }
    return latestSettingsRef.current || paymentSettings;
  };

  const computeCurrentPayableAmount = () => {
    if (!product) return 0;
    return calculateProductTotals(
      Array.isArray(product.colorVariants) && product.colorVariants.length > 0
        ? (() => {
            const vars = product.colorVariants.filter(v => v && (v.colorName || v.imageUrl));
            const v = vars[selectedColorIndex < vars.length ? selectedColorIndex : 0];
            if (!v) return product;
            return {
              ...product,
              price: v.price > 0 ? v.price : product.price,
              discountPrice: v.discountPrice > 0 ? v.discountPrice : v.price > 0 ? v.price : product.discountPrice,
            };
          })()
        : product,
      Math.max(1, Math.floor(quantity) || 1)
    ).finalTotal;
  };

  const loadRazorpayCheckoutScript = (): Promise<boolean> => {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if ((window as any).Razorpay) return Promise.resolve(true);
    return new Promise(resolve => {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
      );
      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(Boolean((window as any).Razorpay)), { once: true });
        existingScript.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(() => resolve(Boolean((window as any).Razorpay)), 3500);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(Boolean((window as any).Razorpay));
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const loadCashfreeCheckoutScript = (): Promise<boolean> => {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if ((window as any).Cashfree) return Promise.resolve(true);
    return new Promise(resolve => {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]'
      );
      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(Boolean((window as any).Cashfree)), { once: true });
        existingScript.addEventListener('error', () => resolve(false), { once: true });
        setTimeout(() => resolve(Boolean((window as any).Cashfree)), 3500);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
      script.async = true;
      script.onload = () => resolve(Boolean((window as any).Cashfree));
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const launchOnlineGatewayCheckout = async (methodChannel: 'UPI' | 'Card' | 'Gateway') => {
    if (!product || submitting) return;
    if (
      (methodChannel === 'UPI' && upiStage === 'processing_gateway') ||
      (methodChannel === 'Card' && cardStage === 'processing_gateway') ||
      (methodChannel === 'Gateway' && gatewayStage === 'processing')
    ) {
      return;
    }

    const setChannelState = (
      stage: 'idle' | 'processing' | 'failed',
      failure: { code?: string; reason?: string; message: string; at: string } | null
    ) => {
      if (methodChannel === 'UPI') {
        setUpiStage(stage === 'processing' ? 'processing_gateway' : stage);
        setUpiFailure(failure);
      } else if (methodChannel === 'Card') {
        setCardStage(stage === 'processing' ? 'processing_gateway' : stage);
        setCardFailure(failure);
      } else {
        setGatewayStage(stage);
        setGatewayFailure(failure);
      }
    };

    if (typeof product.stock === 'number' && Number.isFinite(product.stock) && Math.floor(product.stock) <= 0) {
      setOrderErrorMsg('This product is currently out of stock.');
      return;
    }

    setOrderErrorMsg('');
    setChannelState('processing', null);

    const latestSettings = await fetchLatestPaymentSettingsForCheckout();
    const gw = parseGatewayMetaFromSettings(latestSettings);

    if (!gw.hasApiKey) {
      setChannelState('failed', {
        code: 'API_KEY_MISSING',
        message: 'Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel.',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    const payableAmount = computeCurrentPayableAmount();
    const refCode = `${methodChannel.toUpperCase()}${String(Date.now()).slice(-6)}${Math.floor(10 + Math.random() * 89)}`;

    // 1. Razorpay Checkout SDK (UPI / GPay / PhonePe / Paytm / Card / NetBanking)
    if (gw.razorpayKey) {
      if (!gw.isRazorpayKeyValid) {
        setChannelState('failed', {
          code: 'INVALID_API_KEY',
          message: 'Payment Failed or Cancelled — Order Not Placed (Invalid Razorpay Key ID in Admin Panel).',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !(window as any).Razorpay) {
        setChannelState('failed', {
          code: 'GATEWAY_SDK_ERROR',
          message: 'Payment Failed or Cancelled — Order Not Placed (Unable to load Payment Gateway SDK).',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }

      try {
        let settled = false;
        let failed = false;
        const rzp = new (window as any).Razorpay({
          key: gw.razorpayKey,
          amount: Math.max(100, Math.round(payableAmount * 100)),
          currency: 'INR',
          name: 'Amal Coolguard',
          description: `${product.name} (${refCode})`,
          prefill: {
            name: (formData.customerName || 'Customer').trim(),
            contact: (formData.phoneNumber || '').trim(),
            email: user?.email || '',
          },
          method: {
            upi: true,
            card: true,
            netbanking: true,
            wallet: true,
            emi: false,
            paylater: false,
          },
          theme: { color: methodChannel === 'Gateway' ? '#d97706' : '#2563eb' },
          handler: async (response: any) => {
            const paymentId = String(response?.razorpay_payment_id || '').trim();
            if (!paymentId) {
              failed = true;
              setChannelState('failed', {
                code: 'MISSING_PAYMENT_ID',
                message: 'Payment Failed or Cancelled — Order Not Placed',
                at: new Date().toLocaleTimeString(),
              });
              return;
            }
            settled = true;
            setChannelState('idle', null);
            await executeOrderSubmission(methodChannel, {
              gatewayVerified: true,
              transactionId: paymentId,
            });
          },
          modal: {
            ondismiss: () => {
              if (!settled && !failed) {
                setChannelState('failed', {
                  code: 'PAYMENT_CANCELLED',
                  message: 'Payment Failed or Cancelled — Order Not Placed',
                  at: new Date().toLocaleTimeString(),
                });
              }
            },
          },
        });
        rzp.on('payment.failed', (failEvent: any) => {
          failed = true;
          const desc = String(failEvent?.error?.description || '').trim();
          setChannelState('failed', {
            code: failEvent?.error?.code || 'PAYMENT_FAILED',
            reason: failEvent?.error?.reason || '',
            message: desc
              ? `Payment Failed or Cancelled — Order Not Placed (${desc})`
              : 'Payment Failed or Cancelled — Order Not Placed',
            at: new Date().toLocaleTimeString(),
          });
        });
        rzp.open();
        return;
      } catch (err: any) {
        setChannelState('failed', {
          code: 'GATEWAY_LAUNCH_FAILED',
          message: err?.message
            ? `Payment Failed or Cancelled — Order Not Placed (${err.message})`
            : 'Payment Failed or Cancelled — Order Not Placed',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }
    }

    // 2. Cashfree Checkout SDK (when a Cashfree payment_session_id is provided)
    if (gw.cashfreeSessionId) {
      const loaded = await loadCashfreeCheckoutScript();
      if (!loaded || typeof (window as any).Cashfree !== 'function') {
        setChannelState('failed', {
          code: 'CASHFREE_SDK_ERROR',
          message: 'Payment Failed or Cancelled — Order Not Placed (Unable to load Cashfree SDK).',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }

      try {
        const cashfree = (window as any).Cashfree({
          mode: gw.mode === 'live' ? 'production' : 'sandbox',
        });
        const result = await cashfree.checkout({
          paymentSessionId: gw.cashfreeSessionId,
          redirectTarget: '_modal',
        });
        const txId = String(
          result?.paymentDetails?.paymentId ||
            result?.paymentDetails?.cfPaymentId ||
            result?.paymentDetails?.transactionId ||
            ''
        ).trim();
        if (result?.error || !txId) {
          const cfReason = result?.error?.message ? ` (${result.error.message})` : '';
          setChannelState('failed', {
            code: result?.error?.code || 'PAYMENT_FAILED',
            message: `Payment Failed or Cancelled — Order Not Placed${cfReason}`,
            at: new Date().toLocaleTimeString(),
          });
          return;
        }
        setChannelState('idle', null);
        await executeOrderSubmission(methodChannel, {
          gatewayVerified: true,
          transactionId: txId,
        });
        return;
      } catch (cfErr: any) {
        setChannelState('failed', {
          code: 'CASHFREE_ERROR',
          message: cfErr?.message
            ? `Payment Failed or Cancelled — Order Not Placed (${cfErr.message})`
            : 'Payment Failed or Cancelled — Order Not Placed',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }
    }

    // 3. Configured Backend Payment Verification API Endpoint
    if (gw.apiEndpoint) {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(gw.apiEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            refCode,
            method: methodChannel,
            amount: payableAmount,
            currency: 'INR',
            productId: product.id,
            productName: product.name,
            customerName: formData.customerName,
            phoneNumber: formData.phoneNumber,
            mode: gw.mode,
          }),
        });
        window.clearTimeout(timeoutId);
        let data: any = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }
        const statusStr = String(data?.status || '').toLowerCase();
        const txId = String(
          data?.payment_id || data?.paymentId || data?.transactionId || data?.razorpay_payment_id || ''
        ).trim();
        const isPaid =
          res.ok &&
          Boolean(txId) &&
          (data?.success === true ||
            data?.paid === true ||
            ['paid', 'captured', 'succeeded', 'success'].includes(statusStr));

        if (isPaid) {
          setChannelState('idle', null);
          await executeOrderSubmission(methodChannel, {
            gatewayVerified: true,
            transactionId: txId,
          });
          return;
        }

        const errDetail = data?.error || data?.message ? ` (${data.error || data.message})` : '';
        setChannelState('failed', {
          code: String(data?.code || `HTTP_${res.status}`),
          message: `Payment Failed or Cancelled — Order Not Placed${errDetail}`,
          at: new Date().toLocaleTimeString(),
        });
        return;
      } catch (fetchErr: any) {
        window.clearTimeout(timeoutId);
        setChannelState('failed', {
          code: fetchErr?.name === 'AbortError' ? 'GATEWAY_TIMEOUT' : 'GATEWAY_NETWORK_ERROR',
          message: 'Payment Failed or Cancelled — Order Not Placed',
          at: new Date().toLocaleTimeString(),
        });
        return;
      }
    }

    // 4. Unrecognized or unconfigured gateway key -> strict fail, never fake confirmation
    setChannelState('failed', {
      code: 'UNSUPPORTED_GATEWAY_KEY',
      message:
        'Payment Failed or Cancelled — Order Not Placed (Please configure a valid Razorpay Key ID rzp_test_... / rzp_live_... or Cashfree session in the Admin Panel).',
      at: new Date().toLocaleTimeString(),
    });
  };

  const handleInitiateUpiPayment = () => launchOnlineGatewayCheckout('UPI');
  const handleInitiateCardGatewayPayment = () => launchOnlineGatewayCheckout('Card');
  const handleInitiateGatewayPayment = () => launchOnlineGatewayCheckout('Gateway');

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.paymentMethod === 'UPI') {
      await handleInitiateUpiPayment();
      return;
    }
    if (formData.paymentMethod === 'Card') {
      await handleInitiateCardGatewayPayment();
      return;
    }
    if (formData.paymentMethod === 'Gateway') {
      await handleInitiateGatewayPayment();
      return;
    }
    await executeOrderSubmission('COD');
  };

  const executeOrderSubmission = async (
    forcedMethod?: string,
    options?: { gatewayVerified?: boolean; transactionId?: string }
  ) => {
    if (!product || submitting || !showOrderNowButton || isProductBlocked) return;
    if (typeof product.stock === 'number' && Number.isFinite(product.stock) && Math.floor(product.stock) <= 0) {
      setOrderErrorMsg('This product is currently out of stock.');
      return;
    }
    const currentlyAllowed = [
      ...(paymentSettings.enableUPI !== false && product?.enableUPI !== false ? ['UPI'] : []),
      ...(paymentSettings.enableCard !== false && product?.enableCard !== false ? ['Card'] : []),
      ...(paymentSettings.enableCOD !== false && product?.enableCOD !== false ? ['COD'] : []),
      ...(paymentSettings.enablePaymentGateway ? ['Gateway'] : []),
    ];
    if (currentlyAllowed.length === 0) {
      setOrderErrorMsg('All payment methods are temporarily unavailable. Please contact WhatsApp support.');
      return;
    }
    const requestedMethod = forcedMethod || formData.paymentMethod;
    const chosenMethod = currentlyAllowed.includes(requestedMethod)
      ? requestedMethod
      : currentlyAllowed[0];

    const verifiedPaymentId = String(options?.transactionId || '').trim();
    const isOnlineMethod = chosenMethod !== 'COD';
    if (isOnlineMethod && (!options?.gatewayVerified || !verifiedPaymentId)) {
      const failPayload = {
        code: 'UNVERIFIED_PAYMENT',
        message: 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      };
      if (chosenMethod === 'UPI') {
        setUpiStage('failed');
        setUpiFailure(failPayload);
      } else if (chosenMethod === 'Card') {
        setCardStage('failed');
        setCardFailure(failPayload);
      } else {
        setGatewayStage('failed');
        setGatewayFailure(failPayload);
      }
      setOrderErrorMsg('Payment Failed or Cancelled — Order Not Placed');
      return;
    }

    setOrderErrorMsg('');
    setSubmitting(true);

    const safeFinite = (val: unknown, fallback = 0): number => {
      const n = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(n) ? n : fallback;
    };

    try {
      await auth.authStateReady();
    } catch {
      // ignore if authStateReady rejects offline
    }

    const fbUser = auth.currentUser;
    if (fbUser) {
      try {
        await fbUser.getIdToken();
      } catch (tokenErr) {
        console.warn('[Order Submit] Firebase Auth ID token check warning:', tokenErr);
      }
    }
    const currentUser = toAppUser(fbUser) || user;

    let guestUid = localStorage.getItem('amal_guest_uid');
    if (!guestUid || !/^guest_[a-zA-Z0-9_]+$/.test(guestUid)) {
      guestUid = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('amal_guest_uid', guestUid);
    }
    const currentUid = (fbUser?.uid || guestUid).slice(0, 128);
    const cleanCustomerName = (formData.customerName || 'Customer').trim().slice(0, 120) || 'Customer';
    const cleanPhone = (formData.phoneNumber || '0000000000').trim().slice(0, 30) || '0000000000';
    const cleanAddress = (formData.address || '').trim().slice(0, 500);
    const cleanPincode = (formData.pincode || '').trim().slice(0, 20);
    const currentEmail =
      currentUser?.email ||
      (cleanPhone && cleanPhone !== '0000000000'
        ? `${cleanPhone.replace(/\D/g, '')}@guest.amalcoolguard.in`
        : 'guest@amalcoolguard.in');
    const currentDisplayName = currentUser?.displayName || cleanCustomerName;
    const currentPhoto = currentUser?.photoURL || '';
    const safeProductId = (String(product.id || id || 'product').trim() || 'product').slice(0, 128);

    // Generate sequential Order ID atomically via Firestore transaction, or unique fallback ID
    const makeUniqueFallbackOrderId = () => {
      const tsPart = String(Date.now()).slice(-6);
      const randPart = String(Math.floor(10 + Math.random() * 89));
      return `A${tsPart}${randPart}`;
    };

    let orderId = '';
    try {
      const nextNum = await runTransaction(db, async tx => {
        const counterRef = doc(db, 'settings', 'order_counter');
        const counterSnap = await tx.get(counterRef);
        const rawNext = counterSnap.exists() ? safeFinite(counterSnap.data()?.nextVal, 1) : 1;
        const currentVal = Math.max(1, Math.floor(rawNext));
        tx.set(counterRef, { nextVal: currentVal + 1 });
        return currentVal;
      });
      orderId = 'A' + String(nextNum).padStart(6, '0');
      localStorage.setItem('amal_order_sequence_counter', String(nextNum + 1));
    } catch (counterErr: any) {
      console.error(
        `[Order Submit] Firestore permission/write error on collection "settings" (doc "order_counter"):`,
        {
          collection: 'settings',
          docId: 'order_counter',
          operation: 'write',
          uid: fbUser?.uid || null,
          isSignedIn: Boolean(fbUser),
          code: counterErr?.code,
          message: counterErr?.message,
        }
      );
      orderId = makeUniqueFallbackOrderId();
    }

    const maxAllowedQty =
      typeof product.stock === 'number' && Number.isFinite(product.stock) && product.stock > 0
        ? Math.floor(product.stock)
        : 99;
    const orderQuantity = Math.max(1, Math.min(maxAllowedQty, Math.floor(safeFinite(quantity, 1)) || 1));

    const orderVariants = Array.isArray(product.colorVariants)
      ? product.colorVariants.filter(v => v && (v.colorName || v.imageUrl))
      : [];
    const orderVariant =
      orderVariants.length > 0
        ? orderVariants[selectedColorIndex < orderVariants.length ? selectedColorIndex : 0]
        : null;
    const orderSizeOpts =
      product.availableSizes && product.availableSizes.length > 0
        ? product.availableSizes
        : parseSpecsFromFeatures(product.features, product.category || '').availableSizes;
    const orderSelectedSize =
      orderSizeOpts.length > 0
        ? orderSizeOpts.includes(selectedSize)
          ? selectedSize
          : orderSizeOpts[0]
        : '';
    const orderSelectedColor = (orderVariant?.colorName || '').trim().slice(0, 60);
    const pricingProduct = orderVariant
      ? {
          ...product,
          price: safeFinite(orderVariant.price, 0) > 0 ? orderVariant.price : product.price,
          discountPrice:
            safeFinite(orderVariant.discountPrice, 0) > 0
              ? orderVariant.discountPrice
              : safeFinite(orderVariant.price, 0) > 0
                ? orderVariant.price
                : product.discountPrice,
          imageUrl: orderVariant.imageUrl || product.imageUrl,
        }
      : product;

    const totals = calculateProductTotals(pricingProduct, orderQuantity);
    const amount = Math.max(0, safeFinite(totals.finalTotal, 0));
    const estDelivery = formatDeliveryTimeLabel(
      (product.estimatedDeliveryDays || '').trim() ||
        (paymentSettings.defaultDeliveryDays || '').trim() ||
        ''
    );

    // Attribute promoter cleanly whenever customer entered through any referral link
    const rawRefCode = getActiveReferralCode();
    const activeRefCode = rawRefCode ? rawRefCode.trim().toUpperCase().slice(0, 64) : null;
    let commissionAmt = 100;
    let promoterUserId = '';
    let promoterEmail = '';
    if (activeRefCode) {
      try {
        const refSnap = await getDoc(doc(db, 'promoter_refs', activeRefCode));
        if (refSnap.exists()) {
          const refData = refSnap.data();
          commissionAmt = Math.max(0, safeFinite(refData?.commissionPerSale, 100));
          promoterUserId = String(refData?.promoterUserId || '');
        }
      } catch (refErr: any) {
        console.error(
          `[Order Submit] Firestore error on collection "promoter_refs" (doc "${activeRefCode}"):`,
          {
            collection: 'promoter_refs',
            docId: activeRefCode,
            operation: 'get',
            code: refErr?.code,
            message: refErr?.message,
          }
        );
      }
      const promotersList = safeJsonParse<Record<string, any>>(
        localStorage.getItem('amal_promoters_list'),
        {}
      );
      const foundProm = promotersList[activeRefCode];
      if (foundProm) {
        if (!promoterUserId) promoterUserId = foundProm.userId || '';
        promoterEmail = foundProm.email || '';
        if (typeof foundProm.commissionPerSale === 'number' && Number.isFinite(foundProm.commissionPerSale)) {
          commissionAmt = Math.max(0, foundProm.commissionPerSale);
        }
      }

      // Apply Category Cash / custom product or category commission override (₹ or %)
      const resolvedCommission = resolveCommissionForProduct({
        product,
        promoterCommissionPerSale: commissionAmt,
        paymentSettings,
      });
      commissionAmt = Math.max(0, safeFinite(resolvedCommission.commissionAmount, commissionAmt));
    }

    const rawProductImg =
      orderVariant?.imageUrl || product.imageUrl || (product.galleryImages && product.galleryImages[0]) || '';
    const safeProductImage =
      typeof rawProductImg === 'string' && rawProductImg.length <= 800000 ? rawProductImg : '';

    const initialOrderStatus =
      isOnlineMethod && options?.gatewayVerified && verifiedPaymentId
        ? 'confirmed'
        : 'pending';
    const orderPaymentStatus =
      isOnlineMethod && options?.gatewayVerified && verifiedPaymentId
        ? 'Paid'
        : chosenMethod === 'COD'
          ? 'COD Pending'
          : 'Pending';

    const bookingPayload = {
      orderId: orderId.slice(0, 64),
      userId: currentUid,
      userEmail: currentEmail.slice(0, 200),
      userName: currentDisplayName.slice(0, 120),
      userPhoto: currentPhoto.slice(0, 1000),
      productId: safeProductId,
      productName: (product.name || 'Product').slice(0, 200),
      productCategory: String(product.category || '').trim().slice(0, 100),
      productImage: safeProductImage,
      productPrice: Math.max(0, safeFinite(totals.basePrice, 0)),
      quantity: orderQuantity,
      selectedColor: orderSelectedColor,
      selectedSize: orderSelectedSize.slice(0, 30),
      gstPercent: Math.max(0, safeFinite(totals.gstPercent, 0)),
      gstAmount: Math.max(0, safeFinite(totals.gstAmount, 0)),
      gstNumber: (paymentSettings.gstNumber || '').slice(0, 64),
      deliveryCharge: Math.max(0, safeFinite(totals.deliveryFee, 0)),
      estimatedDeliveryDays: estDelivery.slice(0, 100),
      price: amount,
      customerName: cleanCustomerName,
      phoneNumber: cleanPhone,
      address: cleanAddress,
      pincode: cleanPincode,
      paymentMethod: (chosenMethod || 'UPI').slice(0, 50),
      paymentStatus: orderPaymentStatus,
      payment_id: verifiedPaymentId ? verifiedPaymentId.slice(0, 128) : null,
      referralCode: activeRefCode || null,
      promoterId: activeRefCode || null,
      promoterUserId: activeRefCode ? promoterUserId.slice(0, 128) : '',
      promoterEmail: activeRefCode ? promoterEmail.slice(0, 200) : '',
      promoterCommission: activeRefCode ? Math.max(0, safeFinite(commissionAmt, 0)) : 0,
      deliveryStatus: 'pending',
      status: initialOrderStatus,
      paymentScreenshot: null,
      createdAt: serverTimestamp(),
    };

    let createdDocId: string | null = null;
    try {
      const bookingRef = await addDoc(collection(db, 'bookings'), bookingPayload);
      createdDocId = bookingRef.id;
    } catch (err: any) {
      console.error(
        `[Order Submit] Firestore permission/write error on collection "bookings":`,
        {
          collection: 'bookings',
          operation: 'create',
          uid: fbUser?.uid || null,
          isSignedIn: Boolean(fbUser),
          payloadUserId: currentUid,
          paymentMethod: chosenMethod,
          status: initialOrderStatus,
          code: err?.code,
          message: err?.message,
        }
      );
      setSubmitting(false);
      setOrderErrorMsg(
        err?.message
          ? `Order could not be sent to store: ${err.message}`
          : 'Unable to send your order to the store right now. Please retry.'
      );
      handleFirestoreError(err, OperationType.CREATE, 'bookings');
      return;
    }

    // Write PII-free referral sale summary so the owning Promoter sees live cross-device order stats
    if (activeRefCode && createdDocId) {
      try {
        await setDoc(doc(db, 'promoter_sales', orderId), {
          orderId: orderId.slice(0, 64),
          bookingDocId: createdDocId.slice(0, 128),
          buyerUserId: currentUid,
          promoterId: activeRefCode,
          promoterUserId: promoterUserId.slice(0, 128),
          promoterEmail: promoterEmail.slice(0, 200),
          productId: safeProductId,
          productName: (product.name || 'Product').slice(0, 200),
          productCategory: String(product.category || '').trim().slice(0, 100),
          price: amount,
          quantity: orderQuantity,
          selectedColor: orderSelectedColor,
          selectedSize: orderSelectedSize.slice(0, 30),
          commission: Math.max(0, safeFinite(commissionAmt, 0)),
          deliveryStatus: 'pending',
          status: initialOrderStatus,
          createdAt: serverTimestamp(),
        });
      } catch (err: any) {
        console.error(
          `[Order Submit] Firestore permission/write error on collection "promoter_sales" (doc "${orderId}"):`,
          {
            collection: 'promoter_sales',
            docId: orderId,
            operation: 'create',
            uid: fbUser?.uid || null,
            code: err?.code,
            message: err?.message,
          }
        );
      }
    }

    const newOrderRecord = {
      orderId,
      docId: createdDocId,
      id: createdDocId || orderId,
      userId: currentUid,
      userEmail: currentEmail,
      userName: currentDisplayName,
      userPhoto: currentPhoto,
      productId: safeProductId,
      productName: product.name,
      productCategory: String(product.category || '').trim().slice(0, 100),
      productImage: rawProductImg,
      imageUrl: rawProductImg,
      productPrice: totals.basePrice,
      quantity: orderQuantity,
      selectedColor: orderSelectedColor,
      selectedSize: orderSelectedSize,
      gstPercent: totals.gstPercent,
      gstAmount: totals.gstAmount,
      gstNumber: paymentSettings.gstNumber || '',
      deliveryCharge: totals.deliveryFee,
      estimatedDeliveryDays: estDelivery,
      price: amount,
      customerName: cleanCustomerName,
      phoneNumber: cleanPhone,
      address: cleanAddress,
      pincode: cleanPincode,
      paymentMethod: chosenMethod,
      paymentStatus: orderPaymentStatus,
      payment_id: verifiedPaymentId || '',
      referralCode: activeRefCode,
      promoterId: activeRefCode,
      promoterUserId: activeRefCode ? promoterUserId : '',
      promoterEmail: activeRefCode ? promoterEmail : '',
      promoterCommission: activeRefCode ? commissionAmt : 0,
      deliveryStatus: 'pending',
      status: initialOrderStatus,
      screenshot: null,
      paymentScreenshot: null,
      createdAt: new Date().toISOString(),
    };

    recordLocalOrder(newOrderRecord);

    if (formData.phoneNumber) {
      restoreDeletedCustomerMobile(formData.phoneNumber);
      localStorage.setItem('amal_customer_phone', cleanPhone);
    }
    localStorage.setItem('amal_customer_name', cleanCustomerName);
    localStorage.setItem('amal_customer_address', cleanAddress);
    localStorage.setItem('amal_customer_pincode', cleanPincode);

    if (currentUser && fbUser) {
      try {
        await updateUserProfile({
          name: formData.customerName,
          mobile: formData.phoneNumber,
          address: formData.address,
          pincode: formData.pincode,
        });
        await refreshMyOrders();
      } catch (postSyncErr: any) {
        console.error(
          `[Order Submit] Firestore error during post-order profile/orders sync (collection "users" / "bookings"):`,
          {
            uid: fbUser.uid,
            code: postSyncErr?.code,
            message: postSyncErr?.message,
          }
        );
      }
    }

    setFormData(prev => (prev.paymentMethod === chosenMethod ? prev : { ...prev, paymentMethod: chosenMethod }));
    resetPaymentFlowStates();
    setSubmitting(false);
    setSubmittedPaymentId(verifiedPaymentId || null);
    setSubmittedPaymentStatus(orderPaymentStatus);
    setSubmittedOrderId(orderId);
    setSubmittedDocId(createdDocId);
  };

  if (loading || !remoteReady) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Loading Amal Coolguard details...</p>
        </div>
      </div>
    );
  }

  if (!product || isProductBlocked) {
    return (
      <div className="min-h-screen bg-gray-50 p-6 text-center flex flex-col items-center justify-center">
        <p className="text-red-500 font-bold mb-4">This product is currently unavailable or hidden by Admin</p>
        <Link to="/" className="bg-blue-600 text-white px-6 py-2 rounded-full font-bold">Back to Shop</Link>
      </div>
    );
  }

  const colorVariants = Array.isArray(product.colorVariants)
    ? product.colorVariants.filter(v => v && (v.colorName || v.imageUrl))
    : [];
  const safeColorIdx = selectedColorIndex < colorVariants.length ? selectedColorIndex : 0;
  const activeColorVariant = colorVariants.length > 0 ? colorVariants[safeColorIdx] : null;
  const parsedApparelSpecs = parseSpecsFromFeatures(product.features, product.category || '');
  const availableSizeOptions =
    product.availableSizes && product.availableSizes.length > 0
      ? product.availableSizes
      : parsedApparelSpecs.availableSizes;
  const resolvedSelectedSize =
    availableSizeOptions.length > 0
      ? availableSizeOptions.includes(selectedSize)
        ? selectedSize
        : availableSizeOptions[0]
      : '';
  const resolvedFabric = (product.fabricMaterial || parsedApparelSpecs.fabricMaterial || '').trim();
  const resolvedFit = (product.apparelFit || parsedApparelSpecs.fitDetails || '').trim();
  const resolvedBrand = (product.apparelBrand || parsedApparelSpecs.brandName || '').trim();

  const baseGalleryImages = (
    product.galleryImages && product.galleryImages.length > 0
      ? product.galleryImages
      : [product.imageUrl]
  ).filter(Boolean);
  const activeDisplayImage =
    (activeColorVariant?.imageUrl || '').trim() || baseGalleryImages[0] || product.imageUrl;
  const imagesList = activeColorVariant?.imageUrl
    ? Array.from(new Set([activeColorVariant.imageUrl, ...baseGalleryImages]))
    : baseGalleryImages;
  const videosList = product.liveVideos || [];
  const totalMediaCount = imagesList.length + videosList.length;
  const safeImgIndex = selectedImageIndex < totalMediaCount ? selectedImageIndex : 0;
  const isVideoSlide = safeImgIndex >= imagesList.length;
  const activeVideoUrl = isVideoSlide ? videosList[safeImgIndex - imagesList.length] : '';
  const activeYoutubeEmbed = activeVideoUrl ? getYoutubeEmbedUrl(activeVideoUrl) : null;

  const hasStockCap = typeof product.stock === 'number' && Number.isFinite(product.stock);
  const availableStock = hasStockCap ? Math.max(0, Math.floor(product.stock!)) : null;
  const isOutOfStock = availableStock === 0;
  const maxSelectableQuantity =
    availableStock !== null && availableStock > 0 ? availableStock : 99;
  const safeQuantity = Math.max(1, Math.min(maxSelectableQuantity, quantity));
  const decreaseQuantity = () => setQuantity(prev => Math.max(1, prev - 1));
  const increaseQuantity = () =>
    setQuantity(prev => Math.min(maxSelectableQuantity, prev + 1));

  const effectiveOriginalUnitPrice =
    activeColorVariant && activeColorVariant.price > 0
      ? activeColorVariant.price
      : product.price;
  const effectiveOfferUnitPrice =
    activeColorVariant && activeColorVariant.discountPrice > 0
      ? activeColorVariant.discountPrice
      : activeColorVariant && activeColorVariant.price > 0
        ? activeColorVariant.price
        : product.discountPrice;
  const activePricingProduct: DetailedProduct = {
    ...product,
    price: effectiveOriginalUnitPrice,
    discountPrice: effectiveOfferUnitPrice,
    imageUrl: activeDisplayImage,
  };

  const unitTotals = calculateProductTotals(activePricingProduct, 1);
  const totals = calculateProductTotals(activePricingProduct, safeQuantity);
  const unitBasePrice = unitTotals.basePrice;
  const itemBasePrice = totals.basePrice;
  const deliveryFee = totals.deliveryFee;
  const finalTotalPayable = totals.finalTotal;
  const savingsAmount = Math.max(0, totals.originalTotal - totals.finalTotal);
  const estDeliveryText = formatDeliveryTimeLabel(
    (product.estimatedDeliveryDays || '').trim() ||
      (paymentSettings.defaultDeliveryDays || '').trim()
  );

  const allowedPaymentMethods = [
    ...(paymentSettings.enableUPI !== false && product?.enableUPI !== false ? [{ id: 'UPI', label: 'UPI' }] : []),
    ...(paymentSettings.enableCard !== false && product?.enableCard !== false ? [{ id: 'Card', label: 'Credit / Debit / ATM Card' }] : []),
    ...(paymentSettings.enableCOD !== false && product?.enableCOD !== false ? [{ id: 'COD', label: 'Cash on Delivery' }] : []),
    ...(paymentSettings.enablePaymentGateway
      ? [{ id: 'Gateway', label: paymentSettings.paymentGatewayName || 'Automated Payment Gateway' }]
      : []),
  ];

  const discountPercent =
    effectiveOriginalUnitPrice > 0 && effectiveOfferUnitPrice < effectiveOriginalUnitPrice
      ? Math.round(
          ((effectiveOriginalUnitPrice - effectiveOfferUnitPrice) / effectiveOriginalUnitPrice) *
            100
        )
      : 0;

  return (
    <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-32 lg:pb-20">
      {/* Clean Responsive Top Bar */}
      <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="h-9 inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-bold text-xs sm:text-sm px-2.5 rounded-lg hover:bg-[var(--bg-alt)] transition shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span>←</span>
            <span>Back</span>
          </button>

          <h1 className="font-display font-bold text-[var(--text-primary)] text-sm sm:text-base truncate flex-1 text-center">
            {product.name}
          </h1>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher compact />
            <LanguageSelector />
            {user ? (
              <Link
                to="/account"
                title={profile?.email || user.email || 'My Profile'}
                className="h-9 inline-flex items-center gap-1.5 theme-accent-soft border text-xs font-extrabold px-2 sm:px-2.5 rounded-lg hover:opacity-90 transition whitespace-nowrap shrink-0"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={profile?.name || user.displayName || 'User'}
                    className="w-5 h-5 rounded-full object-cover border shrink-0"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[var(--accent)] text-white text-[10px] font-black flex items-center justify-center shrink-0">
                    {(profile?.name || user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[64px] sm:max-w-[100px] truncate">
                  {(profile?.name || user.displayName || user.email || 'Account').split(' ')[0]}
                </span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              remoteReady && paymentSettings.enableLoginButton !== false && (
                <Link
                  to={`/login?redirect=${encodeURIComponent(`/product/${product.id}`)}`}
                  className="h-9 inline-flex items-center justify-center theme-card border text-xs font-bold px-3 rounded-lg hover:bg-[var(--bg-alt)] transition whitespace-nowrap shrink-0"
                >
                  {t('login')}
                </Link>
              )
            )}
            <Link
              to="/"
              title="Storefront"
              className="w-9 h-9 theme-alt border rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition shrink-0"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5Z" />
              </svg>
            </Link>
          </div>
        </div>
      </header>

      {/* Responsive Editorial Product Detail Container */}
      <div className="max-w-6xl mx-auto sm:px-6 lg:px-8 pt-0 sm:pt-5">
        <div className="lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
          {/* Left Column: Image + Video Gallery + Tap to Zoom */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 theme-card sm:rounded-2xl border-b sm:border p-4 space-y-3">
            <div
              onTouchStart={e => {
                galleryTouchStartXRef.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={e => {
                const startX = galleryTouchStartXRef.current;
                const endX = e.changedTouches[0]?.clientX ?? null;
                galleryTouchStartXRef.current = null;
                if (startX !== null && endX !== null && totalMediaCount > 1) {
                  const diff = startX - endX;
                  if (Math.abs(diff) > 40) {
                    setSelectedImageIndex(prev =>
                      diff > 0
                        ? (prev + 1) % totalMediaCount
                        : (prev - 1 + totalMediaCount) % totalMediaCount
                    );
                  }
                }
              }}
              onClick={() => {
                if (!isVideoSlide) {
                  setZoomScale(2);
                  setIsZoomOpen(true);
                }
              }}
              className={`relative w-full aspect-square sm:aspect-[4/3] lg:aspect-square bg-transparent rounded-xl overflow-hidden border border-gray-200/60 group ${
                isVideoSlide ? '' : 'cursor-zoom-in'
              }`}
            >
              {isVideoSlide && activeVideoUrl ? (
                activeYoutubeEmbed ? (
                  <iframe
                    src={activeYoutubeEmbed}
                    title={product.name}
                    allow="autoplay; encrypted-media"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                ) : (
                  <video
                    src={activeVideoUrl}
                    controls
                    playsInline
                    className="w-full h-full object-cover object-center bg-black"
                  />
                )
              ) : (
                <img
                  src={imagesList[safeImgIndex] || imagesList[0]}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center group-hover:scale-105 transition duration-300"
                />
              )}
              {discountPercent > 0 && (
                <span className="absolute top-3 left-3 bg-emerald-600 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-xs tabular-nums pointer-events-none">
                  {discountPercent}% OFF
                </span>
              )}
              {!isVideoSlide && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    setZoomScale(2);
                    setIsZoomOpen(true);
                  }}
                  className="absolute bottom-3 right-3 h-8 px-3 rounded-lg bg-white/95 border border-gray-200 text-gray-800 text-[11px] font-bold shadow-sm flex items-center gap-1.5 hover:bg-white transition"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                    <path d="M11 8v6M8 11h6" />
                  </svg>
                  <span>{t('tapToZoom')}</span>
                </button>
              )}
            </div>

            {/* Pagination Dots Indicator Directly Underneath Main Gallery Card */}
            <CardPaginationDots
              total={totalMediaCount}
              activeIndex={safeImgIndex}
              onSelect={setSelectedImageIndex}
            />

            {/* Thumbnails Strip (Photos + Videos) */}
            <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
              {imagesList.map((img, idx) => (
                <button
                  type="button"
                  key={`img_${idx}`}
                  onClick={() => setSelectedImageIndex(idx)}
                  className={`w-16 h-16 rounded-lg overflow-hidden border-2 flex-shrink-0 transition ${
                    safeImgIndex === idx
                      ? 'border-blue-600 ring-2 ring-blue-200'
                      : 'border-gray-200 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img src={img} alt="thumb" referrerPolicy="no-referrer" className="w-full h-full object-cover object-center" />
                </button>
              ))}
              {videosList.map((_, vIdx) => {
                const mediaIdx = imagesList.length + vIdx;
                return (
                  <button
                    type="button"
                    key={`vid_${vIdx}`}
                    onClick={() => setSelectedImageIndex(mediaIdx)}
                    className={`w-16 h-16 rounded-lg overflow-hidden border-2 flex-shrink-0 transition bg-slate-900 text-white flex flex-col items-center justify-center text-[10px] font-extrabold ${
                      safeImgIndex === mediaIdx
                        ? 'border-rose-600 ring-2 ring-rose-300'
                        : 'border-slate-700 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <span className="text-sm">▶</span>
                    <span>Vid {vIdx + 1}</span>
                  </button>
                );
              })}
            </div>

            {/* Desktop Primary Purchase CTA right under gallery */}
            {showOrderNowButton && (
              <div className="hidden lg:block pt-2">
                <button
                  type="button"
                  disabled={isOutOfStock}
                  onClick={openCheckout}
                  className="theme-cta-btn w-full h-12 font-extrabold text-sm rounded-xl shadow-sm active:scale-[0.99] transition flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer tabular-nums disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>
                    {isOutOfStock
                      ? 'Out of Stock'
                      : `${t('orderNow')} — ₹${finalTotalPayable}${safeQuantity > 1 ? ` (Qty ${safeQuantity})` : ''}`}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Right Column: Contiguous Product Information & Reviews */}
          <div className="lg:col-span-7 space-y-3 mt-2 sm:mt-4 lg:mt-0">
            <div className="theme-card sm:rounded-2xl border-y sm:border p-4 sm:p-6 space-y-4">
              {/* Unboxed Category + Rating Header */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0 truncate">
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-700 truncate">
                    {product.category}
                  </span>
                  {product.tag && (
                    <>
                      <span aria-hidden="true" className="text-gray-300">·</span>
                      <span className="text-xs font-bold text-emerald-700 truncate">
                        {product.tag}
                      </span>
                    </>
                  )}
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                  <span className="bg-emerald-600 text-white text-[11px] font-bold px-2 py-0.5 rounded tabular-nums">
                    {product.rating || 4.8} ★
                  </span>
                  <span className="tabular-nums">({reviewsList.length} reviews)</span>
                </div>
              </div>

              <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900 leading-snug">
                {product.name}
              </h2>

              {/* Flipkart-Style Color Variants & Size Selector */}
              {(colorVariants.length > 0 ||
                availableSizeOptions.length > 0 ||
                resolvedFabric ||
                resolvedFit) && (
                <div className="rounded-xl border border-gray-200 bg-white p-3.5 sm:p-4 space-y-3.5">
                  {colorVariants.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs sm:text-sm font-semibold text-gray-600">
                          Color:{' '}
                          <span className="font-extrabold text-gray-900">
                            {activeColorVariant?.colorName}
                          </span>
                        </p>
                        <span className="text-[11px] font-bold text-gray-500 tabular-nums">
                          {colorVariants.length} {colorVariants.length === 1 ? 'color' : 'colors'}
                        </span>
                      </div>

                      <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                        {colorVariants.map((variant, idx) => {
                          const isSelected = safeColorIdx === idx;
                          const varThumb =
                            variant.imageUrl || baseGalleryImages[0] || product.imageUrl;
                          const varTotals = calculateProductTotals(
                            {
                              ...product,
                              price: variant.price > 0 ? variant.price : product.price,
                              discountPrice:
                                variant.discountPrice > 0
                                  ? variant.discountPrice
                                  : variant.price > 0
                                    ? variant.price
                                    : product.discountPrice,
                            },
                            1
                          );
                          return (
                            <button
                              key={variant.id || `${variant.colorName}_${idx}`}
                              type="button"
                              onClick={() => {
                                setSelectedColorIndex(idx);
                                setSelectedImageIndex(0);
                              }}
                              className={`w-[82px] rounded-xl p-1.5 text-left transition shrink-0 cursor-pointer border-2 ${
                                isSelected
                                  ? 'border-blue-600 ring-2 ring-blue-100 bg-blue-50/40'
                                  : 'border-gray-200 bg-white hover:border-gray-400'
                              }`}
                            >
                              <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-gray-100 border border-gray-100">
                                <img
                                  src={varThumb}
                                  alt={variant.colorName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover object-center"
                                />
                                {variant.swatchHex && (
                                  <span
                                    className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full border border-white shadow-xs"
                                    style={{ backgroundColor: variant.swatchHex }}
                                  />
                                )}
                              </div>
                              <p
                                className={`mt-1.5 text-[11px] truncate ${
                                  isSelected
                                    ? 'font-extrabold text-blue-700'
                                    : 'font-semibold text-gray-800'
                                }`}
                              >
                                {variant.colorName}
                              </p>
                              <p className="text-[10.5px] font-extrabold text-gray-900 tabular-nums">
                                ₹{varTotals.finalTotal}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {availableSizeOptions.length > 0 && (
                    <div
                      className={`space-y-2 ${
                        colorVariants.length > 0 ? 'pt-2.5 border-t border-gray-100' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs sm:text-sm font-semibold text-gray-600">
                          Size:{' '}
                          <span className="font-extrabold text-gray-900">
                            {resolvedSelectedSize}
                          </span>
                        </p>
                        {resolvedFit && (
                          <span className="text-[11px] font-bold text-gray-500">
                            Fit: {resolvedFit}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {availableSizeOptions.map(sz => {
                          const isSelected = resolvedSelectedSize === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => setSelectedSize(sz)}
                              className={`min-w-[46px] h-10 px-3.5 rounded-xl text-xs sm:text-sm font-extrabold border-2 transition cursor-pointer whitespace-nowrap ${
                                isSelected
                                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                  : 'bg-white text-gray-900 border-gray-300 hover:border-blue-500'
                              }`}
                            >
                              {sz}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(resolvedFabric || resolvedBrand || (resolvedFit && availableSizeOptions.length === 0)) && (
                    <div className="pt-2 border-t border-gray-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700">
                      {resolvedBrand && (
                        <span>
                          <span className="text-gray-500">Brand:</span>{' '}
                          <strong className="text-gray-900">{resolvedBrand}</strong>
                        </span>
                      )}
                      {resolvedFabric && (
                        <span>
                          <span className="text-gray-500">Material / Fabric:</span>{' '}
                          <strong className="text-gray-900">{resolvedFabric}</strong>
                        </span>
                      )}
                      {resolvedFit && availableSizeOptions.length === 0 && (
                        <span>
                          <span className="text-gray-500">Fit:</span>{' '}
                          <strong className="text-gray-900">{resolvedFit}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Price, Quantity Selector & Tax Breakdown Box */}
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-baseline gap-2.5 flex-wrap tabular-nums">
                      {discountPercent > 0 && (
                        <span className="text-lg sm:text-xl font-extrabold text-emerald-600">
                          ↓{discountPercent}%
                        </span>
                      )}
                      {totals.originalTotal > finalTotalPayable && (
                        <span className="text-base sm:text-lg text-gray-400 line-through">
                          ₹{totals.originalTotal}
                        </span>
                      )}
                      <span className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                        ₹{finalTotalPayable}
                      </span>
                    </div>

                    <div className="text-xs font-semibold space-y-1 tabular-nums">
                      <p className="text-gray-700">
                        {safeQuantity > 1
                          ? `${safeQuantity} × ₹${unitBasePrice} = ₹${itemBasePrice}`
                          : `Item ₹${itemBasePrice}`}
                        {totals.gstPercent > 0 && ` + ${totals.gstPercent}% GST (₹${totals.gstAmount})`}
                        {deliveryFee > 0 ? ` + Delivery ₹${deliveryFee}` : ` · ${t('freeDelivery')}`}
                        {` = ₹${finalTotalPayable}`}
                      </p>
                      {paymentSettings.gstNumber && (
                        <p className="text-[11px] text-amber-700 font-mono">
                          GSTIN: {paymentSettings.gstNumber}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Interactive Quantity Stepper */}
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                      Quantity
                    </span>
                    <div className="inline-flex items-center rounded-xl border border-gray-300 bg-white overflow-hidden shadow-2xs">
                      <button
                        type="button"
                        onClick={decreaseQuantity}
                        disabled={safeQuantity <= 1 || isOutOfStock}
                        aria-label="Decrease quantity"
                        className="w-9 h-9 flex items-center justify-center text-base font-extrabold text-gray-800 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                      >
                        −
                      </button>
                      <span
                        aria-live="polite"
                        className="min-w-[2.25rem] px-2 text-center text-sm font-extrabold text-gray-900 tabular-nums select-none"
                      >
                        {safeQuantity}
                      </span>
                      <button
                        type="button"
                        onClick={increaseQuantity}
                        disabled={safeQuantity >= maxSelectableQuantity || isOutOfStock}
                        aria-label="Increase quantity"
                        className="w-9 h-9 flex items-center justify-center text-base font-extrabold text-gray-800 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    {availableStock !== null && (
                      <span
                        className={`text-[10.5px] font-bold tabular-nums ${
                          isOutOfStock
                            ? 'text-red-600'
                            : availableStock <= 5
                              ? 'text-amber-700'
                              : 'text-gray-500'
                        }`}
                      >
                        {isOutOfStock
                          ? 'Out of stock'
                          : safeQuantity >= maxSelectableQuantity
                            ? `Max ${availableStock} in stock`
                            : `${availableStock} in stock`}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Flipkart-Style Delivery Details Card */}
              <div className="rounded-xl border border-gray-200 overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                  <h3 className="text-xs sm:text-sm font-extrabold text-gray-900">Delivery details</h3>
                  {deliveryFee === 0 && (
                    <span className="text-[11px] font-bold text-emerald-700">Free Delivery</span>
                  )}
                </div>

                <div className="divide-y divide-gray-100 text-xs sm:text-sm">
                  {remoteReady && paymentSettings.enableLocationBar !== false && (
                    <div className="px-4 py-3 flex items-center justify-between gap-3 bg-blue-50/50">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <svg className="w-4 h-4 text-gray-700 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
                          <circle cx="12" cy="11" r="2.2" />
                        </svg>
                        <span className="text-gray-800 font-semibold truncate">
                          Deliver to {formData.pincode ? `${formData.pincode} · ` : ''}{selectedLocation}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowLocationModal(true)}
                        className="text-xs font-bold text-blue-600 hover:underline shrink-0 whitespace-nowrap cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  )}

                  <div className="px-4 py-3 flex items-center gap-2.5">
                    <svg className="w-4 h-4 text-gray-700 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M3 7h11v10H3z" />
                      <path d="M14 10h4l3 3v4h-7v-7Z" />
                      <circle cx="7.5" cy="17.5" r="1.5" />
                      <circle cx="17.5" cy="17.5" r="1.5" />
                    </svg>
                    <div>
                      <p className="font-bold text-gray-900">
                        Delivery by {estDeliveryText || '3–5 Days'}
                      </p>
                      <p className="text-[11px] text-gray-500">Order now for priority dispatch</p>
                    </div>
                  </div>

                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <svg className="w-4 h-4 text-gray-700 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M3 9l1-4h16l1 4" />
                        <path d="M5 9v11h14V9" />
                        <path d="M9 20v-6h6v6" />
                      </svg>
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">Fulfilled by Amal Coolguard</p>
                        <p className="text-[11px] text-gray-500 tabular-nums">
                          {product.rating || 4.8} ★ · Verified Seller
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                {product.description}
              </p>

              {/* Key Features */}
              <div>
                <h3 className="font-bold text-xs uppercase tracking-wider text-gray-500 mb-2.5">
                  Product Highlights
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(product.features || ['Heat Reflective Fabric', 'UV Sun Shield', 'Lightweight & Breathable', 'All-Day Comfort']).map((feature, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 bg-blue-50/70 px-3 py-2.5 rounded-lg border border-blue-100 text-xs font-semibold text-blue-900"
                    >
                      <span className="text-blue-600 font-bold">✓</span>
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4-Pillar Customer Assurance Strip */}
              <div className="border-t border-gray-200 pt-4 grid grid-cols-4 gap-2 text-center text-[11px] text-gray-700">
                <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 flex flex-col items-center gap-1.5">
                  <svg className="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  <p className="font-semibold leading-tight">Fast Dispatch</p>
                </div>
                <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 flex flex-col items-center gap-1.5">
                  <svg className="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <path d="M21 12a9 9 0 0 1-15.4 6.4L3 16" />
                    <path d="M3 12a9 9 0 0 1 15.4-6.4L21 8" />
                    <path d="M21 3v5h-5" />
                    <path d="M3 21v-5h5" />
                  </svg>
                  <p className="font-semibold leading-tight">Quality Checked</p>
                </div>
                <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 flex flex-col items-center gap-1.5">
                  <svg className="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <rect x="3" y="6" width="18" height="12" rx="2" />
                    <circle cx="12" cy="12" r="2.2" />
                  </svg>
                  <p className="font-semibold leading-tight">
                    {paymentSettings.enableCOD !== false && product?.enableCOD !== false
                      ? 'Cash on Delivery (COD)'
                      : 'UPI & Cards'}
                  </p>
                </div>
                <div className="p-2 bg-gray-50 rounded-lg border border-gray-100 flex flex-col items-center gap-1.5">
                  <svg className="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <path d="M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6l-7-3Z" />
                    <path d="m9.5 12 1.8 1.8L15 10" />
                  </svg>
                  <p className="font-semibold leading-tight">Amal Assured</p>
                </div>
              </div>
            </div>

            {/* Customer Reviews & Rating Submission Section */}
            <div className="bg-white sm:rounded-xl border-y sm:border border-gray-200 p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm sm:text-base text-gray-900">Customer Reviews & Ratings</h3>
                <button
                  type="button"
                  onClick={() => setShowReviewForm(!showReviewForm)}
                  className="h-8 bg-blue-50 text-blue-700 text-xs font-bold px-3 rounded-lg border border-blue-200 hover:bg-blue-100 transition whitespace-nowrap"
                >
                  {showReviewForm ? 'Close' : '★ Write a Review'}
                </button>
              </div>

              {reviewSubmittedNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold">
                  ✓ Thank you! Your rating &amp; review has been saved.
                </div>
              )}

              {showReviewForm && (
                <form onSubmit={handleReviewSubmit} className="bg-blue-50/70 p-4 rounded-xl border border-blue-200 space-y-3">
                  <p className="text-xs font-bold text-blue-900">Add Rating & Review:</p>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">Select Rating Stars:</label>
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          type="button"
                          key={star}
                          onClick={() => setNewRating(star)}
                          className={`text-2xl transition hover:scale-110 ${
                            star <= newRating ? 'text-amber-500 scale-110' : 'text-gray-300'
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      placeholder="Your Name (optional)"
                      value={reviewerName}
                      onChange={e => setReviewerName(e.target.value)}
                      className="w-full p-2.5 text-xs bg-white border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="text"
                      placeholder="City / District (optional)"
                      value={reviewerLocation}
                      onChange={e => setReviewerLocation(e.target.value)}
                      className="w-full p-2.5 text-xs bg-white border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <textarea
                    placeholder="Share your experience with this product..."
                    required
                    rows={3}
                    value={reviewerComment}
                    onChange={e => setReviewerComment(e.target.value)}
                    className="w-full p-3 text-xs bg-white border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="w-full h-10 bg-blue-600 disabled:opacity-60 text-white font-bold rounded-lg text-xs shadow-xs hover:bg-blue-700 transition"
                  >
                    {submittingReview ? 'Submitting...' : 'Submit Review'}
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {reviewsList.length === 0 ? (
                  <p className="text-xs text-gray-500 py-2">
                    No reviews yet. Be the first to rate and review this product!
                  </p>
                ) : (
                  reviewsList.map((rev, idx) => (
                    <div key={rev.id || idx} className="p-3.5 bg-gray-50 rounded-xl text-xs border border-gray-100 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-gray-900">
                          {rev.userName || 'Verified Customer'} ({rev.location || 'Customer'})
                        </span>
                        <span className="text-amber-500 font-bold tabular-nums">
                          {'★'.repeat(Math.max(1, Math.min(5, Math.round(rev.rating || 5))))}
                          {'☆'.repeat(5 - Math.max(1, Math.min(5, Math.round(rev.rating || 5))))}
                        </span>
                      </div>
                      <p className="text-gray-700 leading-relaxed">{rev.comment}</p>
                      <p className="text-[10px] text-gray-400 text-right">
                        {rev.createdAt ? new Date(rev.createdAt).toLocaleDateString() : 'Recent'}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Sticky Bottom Purchase CTA */}
      <div className="lg:hidden fixed bottom-14 left-0 right-0 theme-header border-t px-3 py-2.5 flex items-center justify-between gap-3 shadow-lg z-40">
        <div className="min-w-0 tabular-nums">
          <div className="flex items-center gap-1.5">
            {totals.originalTotal > finalTotalPayable && (
              <p className="text-[11px] text-[var(--text-muted)] line-through leading-none">
                ₹{totals.originalTotal}
              </p>
            )}
            {safeQuantity > 1 && (
              <span className="text-[10.5px] font-bold theme-accent-text leading-none">
                Qty {safeQuantity}
              </span>
            )}
          </div>
          <p className="text-lg font-extrabold text-[var(--text-primary)] leading-tight">₹{finalTotalPayable}</p>
        </div>

        {showOrderNowButton && (
          <button
            type="button"
            disabled={isOutOfStock}
            onClick={openCheckout}
            className="theme-cta-btn h-11 px-6 font-extrabold text-sm rounded-xl shadow-xs active:scale-[0.98] transition flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer tabular-nums disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span>{isOutOfStock ? 'Out of Stock' : `${t('orderNow')} — ₹${finalTotalPayable}`}</span>
          </button>
        )}
      </div>

      {/* Interactive Product Image Zoom Modal */}
      {isZoomOpen && (
        <div className="fixed inset-0 bg-black/95 z-[300] flex flex-col">
          {/* Zoom Modal Top Toolbar */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/15 text-white shrink-0">
            <span className="text-xs font-bold truncate max-w-[45%]">{product.name}</span>

            <div className="flex items-center gap-1.5">
              {([1, 2, 3] as const).map(level => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setZoomScale(level)}
                  className={`h-8 px-2.5 rounded-lg text-xs font-bold transition ${
                    zoomScale === level
                      ? 'bg-blue-600 text-white'
                      : 'bg-white/10 text-gray-200 hover:bg-white/20'
                  }`}
                >
                  {level}x
                </button>
              ))}
              <button
                type="button"
                onClick={() => setIsZoomOpen(false)}
                aria-label="Close zoom viewer"
                className="h-8 w-8 ml-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-sm flex items-center justify-center"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Scrollable / Pannable Zoom Stage */}
          <div
            onClick={() => setZoomScale(prev => (prev === 1 ? 2 : prev === 2 ? 3 : 1))}
            className="flex-1 overflow-auto flex items-center justify-center p-4 cursor-zoom-in relative"
          >
            <img
              src={imagesList[safeImgIndex] || imagesList[0]}
              alt={product.name}
              referrerPolicy="no-referrer"
              style={{
                transform: `scale(${zoomScale})`,
                transformOrigin: 'center center',
              }}
              className="max-h-[75vh] max-w-full object-contain rounded-lg transition-transform duration-200 select-none"
            />
          </div>

          {/* Thumbnail switcher inside zoom modal */}
          {imagesList.length > 1 && (
            <div className="flex items-center justify-center gap-2 px-4 py-3 border-t border-white/15 overflow-x-auto shrink-0">
              {imagesList.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSelectedImageIndex(idx);
                    setZoomScale(2);
                  }}
                  className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 ${
                    safeImgIndex === idx ? 'border-blue-500' : 'border-white/20 opacity-60'
                  }`}
                >
                  <img src={img} alt="zoom thumb" referrerPolicy="no-referrer" className="w-full h-full object-cover object-center" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Editorial 3-Step Checkout Experience (No Login Required) */}
      {showOrderModal && (
        <div className="theme-page fixed inset-0 z-[200] overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-0 md:p-4 lg:p-6">
          <div className="theme-page w-full md:max-w-3xl lg:max-w-4xl xl:max-w-5xl min-h-screen md:min-h-[85vh] md:max-h-[92vh] md:rounded-3xl md:shadow-2xl flex flex-col overflow-x-hidden relative box-border">
            {/* Sticky Top Checkout Navigation Bar */}
            <header className="theme-header sticky top-0 z-20 border-b px-4 h-14 flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    if (submittedOrderId) {
                      closeCheckout();
                    } else if (checkoutStep > 1) {
                      resetPaymentFlowStates();
                      setCheckoutStep((checkoutStep - 1) as 1 | 2 | 3);
                    } else {
                      closeCheckout();
                    }
                  }}
                  aria-label="Go back"
                  className="w-9 h-9 -ml-1.5 rounded-lg flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-alt)] transition shrink-0 cursor-pointer"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path d="M19 12H5M12 19l-7-7 7-7" />
                  </svg>
                </button>
                <div className="min-w-0">
                  {!submittedOrderId && checkoutStep === 3 && (
                    <p className="text-[11px] font-semibold text-[var(--text-muted)] leading-none mb-0.5">
                      Step 3 of 3
                    </p>
                  )}
                  <h2 className="font-display text-base font-extrabold text-[var(--text-primary)] truncate leading-tight">
                    {submittedOrderId
                      ? 'Order Confirmed'
                      : checkoutStep === 1
                        ? 'Delivery Address'
                        : checkoutStep === 2
                          ? 'Order Summary'
                          : 'Payments'}
                  </h2>
                </div>
              </div>

              {!submittedOrderId && checkoutStep === 3 ? (
                <div className="theme-alt inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold shrink-0 whitespace-nowrap">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  <span>100% Secure</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={closeCheckout}
                  aria-label="Close checkout"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-alt)] font-bold text-base shrink-0 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </header>

            {/* 3-Step Progress Stepper */}
            {!submittedOrderId && (
              <div className="theme-card border-b px-4 py-3">
                <div className="flex items-center justify-between max-w-md mx-auto">
                  {[
                    { step: 1, label: 'Address' },
                    { step: 2, label: 'Order Summary' },
                    { step: 3, label: 'Payment' },
                  ].map((item, idx) => {
                    const isActive = checkoutStep === item.step;
                    const isDone = checkoutStep > item.step;
                    return (
                      <div key={item.step} className="flex items-center flex-1 last:flex-none">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-extrabold tabular-nums transition ${
                              isDone
                                ? 'bg-emerald-600 text-white'
                                : isActive
                                  ? 'theme-cta-btn'
                                  : 'theme-alt text-[var(--text-muted)]'
                            }`}
                          >
                            {isDone ? '✓' : item.step}
                          </span>
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${
                              isActive
                                ? 'theme-accent-text'
                                : isDone
                                  ? 'text-[var(--text-primary)]'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {item.label}
                          </span>
                        </div>
                        {idx < 2 && (
                          <div
                            className={`h-[2px] flex-1 mx-2 sm:mx-3 rounded ${
                              isDone ? 'bg-emerald-600' : 'bg-[var(--border-subtle)]'
                            }`}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Main Checkout Content */}
            {submittedOrderId ? (
              <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-3xl mx-auto w-full flex flex-col justify-between gap-5">
                <div className="space-y-4">
                  {/* Clean Confirmed Hero Card */}
                  <div className="bg-white rounded-xl border border-gray-200 p-6 text-center space-y-3 shadow-xs">
                    <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                      <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xl sm:text-2xl font-extrabold text-gray-900">
                        {submittedPaymentStatus === 'Paid'
                          ? 'Payment Successful & Order Confirmed!'
                          : formData.paymentMethod === 'COD'
                            ? 'Cash on Delivery Order Confirmed!'
                            : 'Order Confirmed!'}
                      </h3>
                      <p className="text-xs sm:text-sm text-gray-600">
                        {formData.paymentMethod === 'COD' ? (
                          <>
                            Thank you, <span className="font-bold text-gray-900">{formData.customerName || 'Customer'}</span>. Your COD order is placed — pay{' '}
                            <span className="font-extrabold text-gray-900 tabular-nums">₹{finalTotalPayable}</span> when your order is delivered.
                          </>
                        ) : (
                          <>
                            Thank you, <span className="font-bold text-gray-900">{formData.customerName || 'Customer'}</span>. Your order has been placed.
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-xs font-bold text-gray-800 tabular-nums">
                        <span>Order ID:</span>
                        <span className="font-mono text-gray-900">#{submittedOrderId}</span>
                      </div>
                      {submittedPaymentStatus === 'Paid' ? (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-extrabold text-emerald-800">
                          <span>✓ Payment: Paid</span>
                        </div>
                      ) : formData.paymentMethod === 'COD' ? (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-extrabold text-amber-900">
                          <span>💵 {submittedPaymentStatus || 'COD Pending'}</span>
                        </div>
                      ) : null}
                    </div>
                    {formData.paymentMethod === 'COD' && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-semibold leading-relaxed tabular-nums">
                        💵 <span className="font-extrabold">Pay ₹{finalTotalPayable} on Delivery:</span> Please keep cash or UPI ready to pay the courier partner when your order is delivered.
                      </div>
                    )}
                    {submittedPaymentId && (
                      <p className="text-[11px] font-mono text-gray-600">
                        Payment ID: {submittedPaymentId}
                      </p>
                    )}
                    <p className="text-xs font-semibold text-emerald-700">
                      Expected Delivery: {estDeliveryText || '3–5 Days'}
                    </p>
                  </div>

                  {/* Clean Order Summary Box */}
                  <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3 shadow-xs">
                    <div className="flex items-center gap-3 pb-3 border-b border-gray-100">
                      <div className="w-16 h-16 rounded-lg overflow-hidden border border-gray-200 bg-transparent shrink-0">
                        <img
                          src={activeDisplayImage}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-gray-900 truncate">{product.name}</p>
                        {(activeColorVariant?.colorName || resolvedSelectedSize) && (
                          <p className="text-[11px] font-semibold text-gray-600 mt-0.5 truncate">
                            {[
                              activeColorVariant?.colorName ? `Color: ${activeColorVariant.colorName}` : '',
                              resolvedSelectedSize ? `Size: ${resolvedSelectedSize}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <p className="text-xs text-gray-500 mt-0.5 tabular-nums">Qty: {safeQuantity}</p>
                        <p className="text-sm font-extrabold text-gray-900 mt-1 tabular-nums">
                          ₹{finalTotalPayable}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-500 font-medium">Payment Method</span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {formData.paymentMethod === 'COD'
                            ? 'Cash on Delivery (COD)'
                            : formData.paymentMethod === 'Card'
                              ? 'Credit / Debit Card'
                              : formData.paymentMethod === 'Gateway'
                                ? paymentSettings.paymentGatewayName || 'Online Payment Gateway'
                                : 'UPI'}
                        </span>
                      </div>
                      {submittedPaymentStatus && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-gray-500 font-medium">Payment Status</span>
                          <span
                            className={`font-extrabold ${
                              submittedPaymentStatus === 'Paid' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {submittedPaymentStatus}
                          </span>
                        </div>
                      )}
                      {submittedPaymentId && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-gray-500 font-medium">Payment ID</span>
                          <span className="font-mono font-bold text-gray-900">{submittedPaymentId}</span>
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-4">
                        <span className="text-gray-500 font-medium shrink-0">Deliver to</span>
                        <span className="font-semibold text-gray-900 text-right">
                          {formData.customerName}, {formData.address} - {formData.pincode}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-gray-500 font-medium">Mobile</span>
                        <span className="font-semibold text-gray-900 tabular-nums">
                          {formData.phoneNumber}
                        </span>
                      </div>
                    </div>

                    {remoteReady && paymentSettings.enableWhatsAppWidget !== false && (
                      <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-xs">
                        <span className="text-gray-500">Need help with this order?</span>
                        <a
                          href={`https://wa.me/91${formData.whatsappNumber || '6238113451'}?text=${encodeURIComponent(
                            `Hello Amal Coolguard Support,\nOrder ID: #${submittedOrderId}\nProduct: ${product.name}${
                              activeColorVariant?.colorName ? `\nColor: ${activeColorVariant.colorName}` : ''
                            }${resolvedSelectedSize ? `\nSize: ${resolvedSelectedSize}` : ''}\nQty: ${safeQuantity}\nAmount: ₹${finalTotalPayable}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold text-blue-600 hover:underline whitespace-nowrap"
                        >
                          WhatsApp Support
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                {/* Single Continue Button */}
                <div className="theme-header sticky bottom-0 border-t -mx-4 sm:-mx-6 px-4 sm:px-6 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      closeCheckout();
                      navigate('/orders');
                    }}
                    className="theme-cta-btn w-full h-12 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer"
                  >
                    Continue to Orders
                  </button>
                </div>
              </div>
            ) : checkoutStep === 1 ? (
              /* STEP 1: Delivery Address (No Login Required) */
              <div className="flex-1 flex flex-col justify-between">
                <div className="p-4 sm:p-6 lg:p-8 space-y-4 max-w-3xl mx-auto w-full">
                  {!user && (
                    <div className="theme-accent-soft rounded-xl border px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold">
                      <span aria-hidden="true">⚡</span>
                      <span>Quick Guest Checkout · No login or account needed</span>
                    </div>
                  )}
                  <div className="theme-card rounded-2xl border p-4 sm:p-5 space-y-4">
                    <div className="flex items-start justify-between gap-2.5">
                      <div>
                        <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Contact & Delivery Details</h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Enter details below or auto-fill via GPS / Google Maps pin.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowLocationModal(true)}
                        className="h-8 px-2.5 rounded-xl theme-accent-soft border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition hover:opacity-90"
                      >
                        <span aria-hidden="true">📍</span>
                        <span>Use GPS / Map</span>
                      </button>
                    </div>

                    {!isPlaceholderLocation(selectedLocation) && (
                      <div className="rounded-xl theme-alt border px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text-secondary)] truncate">
                          Saved location: <strong className="theme-accent-text">{selectedLocation}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const savedLoc = getSavedDeliveryLocation();
                            if (savedLoc) {
                              addressEditedRef.current = false;
                              pincodeEditedRef.current = false;
                              setFormData(prev => ({
                                ...prev,
                                address: savedLoc.fullAddress || prev.address,
                                pincode: savedLoc.pincode || prev.pincode,
                              }));
                            }
                          }}
                          className="theme-accent-text font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Re-apply
                        </button>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">Full Name *</label>
                      <input
                        type="text"
                        placeholder="Enter your full name"
                        required
                        value={formData.customerName}
                        onChange={e => setFormData({ ...formData, customerName: e.target.value })}
                        className="w-full h-11 px-3.5 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        10-Digit Mobile Number (WhatsApp) *
                      </label>
                      <input
                        type="tel"
                        placeholder="Enter 10-digit mobile number"
                        required
                        value={formData.phoneNumber}
                        onChange={e => setFormData({ ...formData, phoneNumber: e.target.value })}
                        className="w-full h-11 px-3.5 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        House No., Building, Road, Area *
                      </label>
                      <textarea
                        placeholder="House name, street, landmark, town"
                        required
                        rows={3}
                        value={formData.address}
                        onChange={e => {
                          addressEditedRef.current = true;
                          setFormData({ ...formData, address: e.target.value });
                        }}
                        className="w-full p-3.5 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">Pincode *</label>
                      <input
                        type="text"
                        placeholder="e.g. 673001"
                        required
                        value={formData.pincode}
                        onChange={e => {
                          pincodeEditedRef.current = true;
                          setFormData({ ...formData, pincode: e.target.value });
                        }}
                        className="w-full h-11 px-3.5 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 bg-white tabular-nums"
                      />
                    </div>

                    {orderErrorMsg && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-bold text-red-700">
                        {orderErrorMsg}
                      </div>
                    )}
                  </div>
                </div>

                {/* Sticky Step 1 Footer */}
                <div className="theme-header sticky bottom-0 border-t px-4 py-3 flex items-center justify-between gap-4 shadow-sm">
                  <div className="tabular-nums">
                    <div className="flex items-center gap-1.5">
                      {totals.originalTotal > finalTotalPayable && (
                        <p className="text-[11px] text-[var(--text-muted)] line-through leading-none">
                          ₹{totals.originalTotal}
                        </p>
                      )}
                      {safeQuantity > 1 && (
                        <span className="text-[10.5px] font-bold theme-accent-text leading-none">
                          Qty {safeQuantity}
                        </span>
                      )}
                    </div>
                    <p className="text-lg font-extrabold text-[var(--text-primary)] leading-tight">
                      ₹{finalTotalPayable}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        !formData.customerName.trim() ||
                        !formData.phoneNumber.trim() ||
                        !formData.address.trim() ||
                        !formData.pincode.trim()
                      ) {
                        setOrderErrorMsg('Please fill in your name, mobile number, address, and pincode.');
                        return;
                      }
                      setOrderErrorMsg('');
                      setCheckoutStep(2);
                    }}
                    className="theme-cta-btn h-11 px-8 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : checkoutStep === 2 ? (
              /* STEP 2: Flipkart-Style Order Summary (No Donation Section) */
              <div className="flex-1 flex flex-col justify-between">
                <div className="p-4 sm:p-6 lg:p-8 space-y-4 max-w-3xl mx-auto w-full">
                  {/* Deliver To Card */}
                  <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                        Deliver to:
                      </p>
                      <p className="text-sm font-extrabold text-gray-900 truncate">
                        {formData.customerName}
                      </p>
                      <p className="text-xs text-gray-600 leading-relaxed">
                        {formData.address}, {formData.pincode}
                      </p>
                      <p className="text-xs font-semibold text-gray-800 tabular-nums">
                        {formData.phoneNumber}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderErrorMsg('');
                        setCheckoutStep(1);
                      }}
                      className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-blue-600 font-bold text-xs hover:bg-blue-50 transition shrink-0 whitespace-nowrap"
                    >
                      Change
                    </button>
                  </div>

                  {/* Product Summary Card with Interactive Quantity Control */}
                  <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                    <div className="flex items-start gap-3.5">
                      <div className="flex flex-col items-center gap-2 shrink-0">
                        <div className="w-20 h-20 rounded-lg overflow-hidden border border-gray-200 bg-transparent">
                          <img
                            src={activeDisplayImage}
                            alt={product.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover object-center"
                          />
                        </div>
                        <div className="inline-flex items-center rounded-lg border border-gray-300 bg-gray-50 overflow-hidden">
                          <button
                            type="button"
                            onClick={decreaseQuantity}
                            disabled={safeQuantity <= 1 || isOutOfStock}
                            aria-label="Decrease quantity"
                            className="w-7 h-7 flex items-center justify-center text-sm font-extrabold text-gray-800 hover:bg-gray-200/70 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            −
                          </button>
                          <span
                            aria-live="polite"
                            className="min-w-[1.75rem] px-1 text-center text-xs font-extrabold text-gray-900 tabular-nums select-none"
                          >
                            {safeQuantity}
                          </span>
                          <button
                            type="button"
                            onClick={increaseQuantity}
                            disabled={safeQuantity >= maxSelectableQuantity || isOutOfStock}
                            aria-label="Increase quantity"
                            className="w-7 h-7 flex items-center justify-center text-sm font-extrabold text-gray-800 hover:bg-gray-200/70 disabled:opacity-35 disabled:cursor-not-allowed transition cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <p className="text-sm font-bold text-gray-900 leading-snug line-clamp-2">
                          {product.name}
                        </p>
                        {(activeColorVariant?.colorName || resolvedSelectedSize) && (
                          <p className="text-[11px] font-semibold text-gray-600 truncate">
                            {[
                              activeColorVariant?.colorName ? `Color: ${activeColorVariant.colorName}` : '',
                              resolvedSelectedSize ? `Size: ${resolvedSelectedSize}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <div className="inline-flex items-center gap-1.5 text-xs">
                          <span className="bg-emerald-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded tabular-nums">
                            {product.rating || 4.8} ★
                          </span>
                          <span className="text-gray-500 text-[11px]">Amal Assured</span>
                        </div>
                        <div className="flex items-baseline gap-2 pt-0.5 tabular-nums flex-wrap">
                          {discountPercent > 0 && (
                            <span className="text-xs font-extrabold text-emerald-700">
                              ↓{discountPercent}%
                            </span>
                          )}
                          {totals.originalTotal > finalTotalPayable && (
                            <span className="text-xs text-gray-400 line-through">
                              ₹{totals.originalTotal}
                            </span>
                          )}
                          <span className="text-base font-extrabold text-gray-900">
                            ₹{finalTotalPayable}
                          </span>
                          {safeQuantity > 1 && (
                            <span className="text-[11px] font-semibold text-gray-500">
                              (₹{unitTotals.finalTotal} each)
                            </span>
                          )}
                        </div>
                        {availableStock !== null && (
                          <p
                            className={`text-[10.5px] font-semibold tabular-nums ${
                              isOutOfStock
                                ? 'text-red-600'
                                : safeQuantity >= maxSelectableQuantity
                                  ? 'text-amber-700'
                                  : 'text-gray-500'
                            }`}
                          >
                            {isOutOfStock
                              ? 'Out of stock'
                              : safeQuantity >= maxSelectableQuantity
                                ? `Max ${availableStock} available in stock`
                                : `${availableStock} available in stock`}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-gray-100 flex items-center justify-between text-xs text-gray-700">
                      <span>Delivery by {estDeliveryText || '3–5 Days'}</span>
                      <span className="font-bold text-emerald-700">
                        {deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}
                      </span>
                    </div>
                  </div>

                  {/* Price Details Card */}
                  <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
                    <h3 className="text-sm font-extrabold text-gray-900">Price Details</h3>
                    <div className="space-y-2 text-xs sm:text-sm tabular-nums">
                      <div className="flex items-center justify-between text-gray-700">
                        <span>
                          Price ({safeQuantity} {safeQuantity === 1 ? 'item' : 'items'})
                        </span>
                        <span className="font-semibold text-gray-900">₹{totals.originalTotal}</span>
                      </div>
                      {savingsAmount > 0 && (
                        <div className="flex items-center justify-between text-gray-700">
                          <span>Discount</span>
                          <span className="font-bold text-emerald-700">-₹{savingsAmount}</span>
                        </div>
                      )}
                      {totals.gstPercent > 0 && (
                        <div className="flex items-center justify-between text-gray-700">
                          <span>GST ({totals.gstPercent}%)</span>
                          <span className="font-semibold text-gray-900">₹{totals.gstAmount}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-gray-700">
                        <span>Delivery Charges</span>
                        <span className={deliveryFee === 0 ? 'font-bold text-emerald-700' : 'font-semibold text-gray-900'}>
                          {deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}
                        </span>
                      </div>
                      <div className="pt-2.5 border-t border-dashed border-gray-200 flex items-center justify-between text-sm sm:text-base font-extrabold text-gray-900">
                        <span>Total Amount</span>
                        <span>₹{finalTotalPayable}</span>
                      </div>
                    </div>

                    {savingsAmount > 0 && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs font-bold text-emerald-800 flex items-center gap-2 tabular-nums">
                        <svg className="w-4 h-4 text-emerald-700 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <circle cx="12" cy="12" r="9" />
                          <path d="m9 12 2 2 4-4" />
                        </svg>
                        <span>You&apos;ll save ₹{savingsAmount} on this order!</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Sticky Step 2 Footer */}
                <div className="theme-header sticky bottom-0 border-t px-4 py-3 flex items-center justify-between gap-4 shadow-sm">
                  <div className="tabular-nums">
                    <div className="flex items-center gap-1.5">
                      {totals.originalTotal > finalTotalPayable && (
                        <p className="text-[11px] text-[var(--text-muted)] line-through leading-none">
                          ₹{totals.originalTotal}
                        </p>
                      )}
                      {safeQuantity > 1 && (
                        <span className="text-[10.5px] font-bold theme-accent-text leading-none">
                          Qty {safeQuantity}
                        </span>
                      )}
                    </div>
                    <p className="text-lg font-extrabold text-[var(--text-primary)] leading-tight">
                      ₹{finalTotalPayable}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => {
                      setOrderErrorMsg('');
                      setCheckoutStep(3);
                    }}
                    className="theme-cta-btn h-11 px-8 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : (
              /* STEP 3: Flipkart-Style Secure Payments Accordion */
              <form onSubmit={handleOrderSubmit} className="flex-1 flex flex-col justify-between p-4 sm:p-6 lg:p-8 space-y-4 max-w-3xl mx-auto w-full">
                <div className="space-y-3">
                  {/* Total Amount Summary Bar */}
                  <div className="bg-blue-50 border border-blue-200 rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowPriceBreakdown(prev => !prev)}
                      className="w-full px-4 py-3 flex items-center justify-between text-left"
                    >
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-700">
                        <span>
                          Total Amount{safeQuantity > 1 ? ` (Qty ${safeQuantity})` : ''}
                        </span>
                        <svg
                          className={`w-4 h-4 transition-transform ${showPriceBreakdown ? 'rotate-180' : ''}`}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                      <span className="text-base font-extrabold text-blue-700 tabular-nums">
                        ₹{finalTotalPayable}
                      </span>
                    </button>
                    {showPriceBreakdown && (
                      <div className="px-4 pb-3 pt-1 border-t border-blue-200/70 text-xs text-gray-700 space-y-1 tabular-nums">
                        <div className="flex justify-between">
                          <span>
                            Item Price ({safeQuantity} × ₹{unitBasePrice})
                          </span>
                          <span>₹{itemBasePrice}</span>
                        </div>
                        {totals.gstPercent > 0 && (
                          <div className="flex justify-between">
                            <span>GST ({totals.gstPercent}%)</span>
                            <span>₹{totals.gstAmount}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span>Delivery</span>
                          <span>{deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Accordion Payment Options */}
                  {allowedPaymentMethods.length === 0 ? (
                    <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 text-center">
                      {paymentSettings.enableWhatsAppWidget !== false
                        ? `All payment methods are temporarily unavailable. Please contact WhatsApp support (${formData.whatsappNumber || '6238113451'}).`
                        : 'All payment methods are temporarily unavailable. Please check back later.'}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {/* 1. UPI Payment Option */}
                      {paymentSettings.enableUPI !== false && product?.enableUPI !== false && (
                        <div
                          className={`bg-white rounded-xl border transition overflow-hidden ${
                            formData.paymentMethod === 'UPI'
                              ? 'border-blue-600 ring-1 ring-blue-200'
                              : 'border-gray-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              resetPaymentFlowStates();
                              setFormData({ ...formData, paymentMethod: 'UPI' });
                            }}
                            className="w-full p-4 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center text-[11px] font-black text-gray-800 shrink-0">
                                UPI
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-gray-900">UPI</p>
                                <p className="text-xs text-gray-500">
                                  Pay by any UPI app (GPay, PhonePe, Paytm, BHIM)
                                </p>
                              </div>
                            </div>
                            <svg
                              className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${
                                formData.paymentMethod === 'UPI' ? 'rotate-180 text-blue-600' : ''
                              }`}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>

                          {formData.paymentMethod === 'UPI' && (
                            <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-3">
                              {!getConfiguredGatewayMeta().hasApiKey ? (
                                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                                  <p className="text-xs font-extrabold text-amber-950">
                                    Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel.
                                  </p>
                                  <button
                                    type="button"
                                    disabled
                                    className="w-full h-10 bg-gray-200 text-gray-500 font-extrabold text-xs sm:text-sm rounded-xl cursor-not-allowed tabular-nums"
                                  >
                                    {`Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : upiStage === 'processing_gateway' ? (
                                <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-center space-y-2.5">
                                  <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                                  <p className="text-xs font-extrabold text-blue-900 tabular-nums">
                                    Opening Payment Gateway for ₹{finalTotalPayable}...
                                  </p>
                                  <p className="text-[11px] text-blue-700">
                                    Pay via GPay, PhonePe, Paytm, UPI, or Card inside the gateway. Order confirms only after payment succeeds.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUpiStage('failed');
                                      setUpiFailure({
                                        code: 'PAYMENT_CANCELLED',
                                        message: 'Payment Failed or Cancelled — Order Not Placed',
                                        at: new Date().toLocaleTimeString(),
                                      });
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-bold text-blue-800 hover:bg-blue-100 transition"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : upiStage === 'failed' ? (
                                <div className="p-4 rounded-xl bg-red-50 border border-red-300 space-y-3">
                                  <div className="flex items-start gap-2.5">
                                    <span className="w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center text-xs font-black shrink-0 mt-0.5">
                                      ✕
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <p className="text-sm font-extrabold text-red-900">
                                          Payment Failed or Cancelled
                                        </p>
                                        <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase tracking-wide shrink-0">
                                          NOT PLACED
                                        </span>
                                      </div>
                                      <p className="text-xs text-red-800 mt-1 leading-relaxed">
                                        {upiFailure?.message || 'Payment Failed or Cancelled — Order Not Placed'}
                                      </p>
                                      {upiFailure?.code && (
                                        <p className="text-[10px] font-mono text-red-700 mt-1">
                                          Code: {upiFailure.code}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={handleInitiateUpiPayment}
                                    className="w-full h-10 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                                  >
                                    {`Retry • Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={handleInitiateUpiPayment}
                                  className="theme-cta-btn w-full h-11 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                                >
                                  {submitting ? 'Saving Order...' : `Pay ₹${finalTotalPayable}`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* 2. Credit / Debit / ATM Card Option */}
                      {paymentSettings.enableCard !== false && product?.enableCard !== false && (
                        <div
                          className={`bg-white rounded-xl border transition overflow-hidden ${
                            formData.paymentMethod === 'Card'
                              ? 'border-blue-600 ring-1 ring-blue-200'
                              : 'border-gray-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              resetPaymentFlowStates();
                              setFormData({ ...formData, paymentMethod: 'Card' });
                            }}
                            className="w-full p-4 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center text-gray-700 shrink-0">
                                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                                  <rect x="2" y="5" width="20" height="14" rx="2" />
                                  <path d="M2 10h20" />
                                </svg>
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-gray-900">Credit / Debit / ATM Card</p>
                                <p className="text-xs text-gray-500">
                                  Visa, Mastercard, RuPay & Maestro supported
                                </p>
                              </div>
                            </div>
                            <svg
                              className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${
                                formData.paymentMethod === 'Card' ? 'rotate-180 text-blue-600' : ''
                              }`}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>

                          {formData.paymentMethod === 'Card' && (
                            <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-3">
                              {!getConfiguredGatewayMeta().hasApiKey ? (
                                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                                  <p className="text-xs font-extrabold text-amber-950">
                                    Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel.
                                  </p>
                                  <button
                                    type="button"
                                    disabled
                                    className="w-full h-10 bg-gray-200 text-gray-500 font-extrabold text-xs sm:text-sm rounded-xl cursor-not-allowed tabular-nums"
                                  >
                                    {`Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : cardStage === 'processing_gateway' ? (
                                <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-center space-y-2.5">
                                  <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                                  <p className="text-xs font-extrabold text-blue-900 tabular-nums">
                                    Opening Payment Gateway for ₹{finalTotalPayable}...
                                  </p>
                                  <p className="text-[11px] text-blue-700">
                                    Complete card payment in the gateway popup. Order confirms only after payment succeeds.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCardStage('failed');
                                      setCardFailure({
                                        code: 'PAYMENT_CANCELLED',
                                        message: 'Payment Failed or Cancelled — Order Not Placed',
                                        at: new Date().toLocaleTimeString(),
                                      });
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-bold text-blue-800 hover:bg-blue-100 transition"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : cardStage === 'failed' ? (
                                <div className="p-4 rounded-xl bg-red-50 border border-red-300 space-y-3">
                                  <div className="flex items-start gap-2.5">
                                    <span className="w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center text-xs font-black shrink-0 mt-0.5">
                                      ✕
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <p className="text-sm font-extrabold text-red-900">
                                          Payment Failed or Cancelled
                                        </p>
                                        <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase tracking-wide shrink-0">
                                          NOT PLACED
                                        </span>
                                      </div>
                                      <p className="text-xs text-red-800 mt-1 leading-relaxed">
                                        {cardFailure?.message || 'Payment Failed or Cancelled — Order Not Placed'}
                                      </p>
                                      {cardFailure?.code && (
                                        <p className="text-[10px] font-mono text-red-700 mt-1">
                                          Code: {cardFailure.code}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={handleInitiateCardGatewayPayment}
                                    className="w-full h-10 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                                  >
                                    {`Retry • Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={handleInitiateCardGatewayPayment}
                                  className="theme-cta-btn w-full h-11 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                                >
                                  {submitting ? 'Saving Order...' : `Pay ₹${finalTotalPayable}`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* 3. Cash on Delivery Option */}
                      {paymentSettings.enableCOD !== false && product?.enableCOD !== false && (
                        <div
                          className={`bg-white rounded-xl border transition overflow-hidden ${
                            formData.paymentMethod === 'COD'
                              ? 'border-blue-600 ring-1 ring-blue-200'
                              : 'border-gray-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              resetPaymentFlowStates();
                              setFormData({ ...formData, paymentMethod: 'COD' });
                            }}
                            className="w-full p-4 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-center text-gray-700 shrink-0">
                                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                                  <rect x="2" y="6" width="20" height="12" rx="2" />
                                  <circle cx="12" cy="12" r="2.5" />
                                </svg>
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-gray-900">Cash on Delivery (COD)</p>
                                <p className="text-xs text-gray-500">
                                  Pay in cash or UPI when your order arrives
                                </p>
                              </div>
                            </div>
                            <svg
                              className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${
                                formData.paymentMethod === 'COD' ? 'rotate-180 text-blue-600' : ''
                              }`}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>

                          {formData.paymentMethod === 'COD' && (
                            <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-3">
                              <p className="text-xs text-gray-600 leading-relaxed tabular-nums">
                                Pay <span className="font-bold text-gray-900">₹{finalTotalPayable}</span> directly at delivery to the courier partner.
                              </p>
                              <button
                                type="submit"
                                disabled={submitting}
                                className="theme-cta-btn w-full h-11 font-extrabold text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                              >
                                {submitting ? 'Confirming Order...' : `Confirm COD Order • ₹${finalTotalPayable}`}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 4. Automated Payment Gateway Option */}
                      {paymentSettings.enablePaymentGateway && (
                        <div
                          className={`bg-white rounded-xl border transition overflow-hidden ${
                            formData.paymentMethod === 'Gateway'
                              ? 'border-blue-600 ring-1 ring-blue-200'
                              : 'border-gray-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              resetPaymentFlowStates();
                              setFormData({ ...formData, paymentMethod: 'Gateway' });
                            }}
                            className="w-full p-4 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-lg border border-amber-300 bg-amber-50 flex items-center justify-center text-amber-700 shrink-0">
                                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
                                </svg>
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-gray-900">
                                  {paymentSettings.paymentGatewayName || 'Automated Payment Gateway'}
                                  <span className="ml-2 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                                    {paymentSettings.paymentGatewayMode || 'test'} mode
                                  </span>
                                </p>
                                <p className="text-xs text-gray-500">
                                  GPay, PhonePe, Paytm, UPI &amp; Cards via Payment Gateway
                                </p>
                              </div>
                            </div>
                            <svg
                              className={`w-4 h-4 text-gray-500 shrink-0 transition-transform ${
                                formData.paymentMethod === 'Gateway' ? 'rotate-180 text-blue-600' : ''
                              }`}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>

                          {formData.paymentMethod === 'Gateway' && (
                            <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-3">
                              {!getConfiguredGatewayMeta().hasApiKey ? (
                                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                                  <p className="text-xs font-extrabold text-amber-950">
                                    Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel.
                                  </p>
                                  <button
                                    type="button"
                                    disabled
                                    className="w-full h-10 bg-gray-200 text-gray-500 font-extrabold text-xs sm:text-sm rounded-xl cursor-not-allowed tabular-nums"
                                  >
                                    {`Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : gatewayStage === 'processing' ? (
                                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-center space-y-2.5">
                                  <div className="w-6 h-6 border-2 border-amber-600 border-t-transparent rounded-full animate-spin mx-auto" />
                                  <p className="text-xs font-extrabold text-amber-950 tabular-nums">
                                    Opening Payment Gateway for ₹{finalTotalPayable}...
                                  </p>
                                  <p className="text-[11px] text-amber-900">
                                    Complete payment in the gateway popup. Order confirms only after payment succeeds.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGatewayStage('failed');
                                      setGatewayFailure({
                                        code: 'PAYMENT_CANCELLED',
                                        message: 'Payment Failed or Cancelled — Order Not Placed',
                                        at: new Date().toLocaleTimeString(),
                                      });
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : gatewayStage === 'failed' ? (
                                <div className="p-4 rounded-xl bg-red-50 border border-red-300 space-y-3">
                                  <div className="flex items-start gap-2.5">
                                    <span className="w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center text-xs font-black shrink-0 mt-0.5">
                                      ✕
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <p className="text-sm font-extrabold text-red-900">
                                          Payment Failed or Cancelled
                                        </p>
                                        <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase tracking-wide shrink-0">
                                          NOT PLACED
                                        </span>
                                      </div>
                                      <p className="text-xs text-red-800 mt-1 leading-relaxed">
                                        {gatewayFailure?.message || 'Payment Failed or Cancelled — Order Not Placed'}
                                      </p>
                                      {gatewayFailure?.code && (
                                        <p className="text-[10px] font-mono text-red-700 mt-1">
                                          Code: {gatewayFailure.code}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={handleInitiateGatewayPayment}
                                    className="w-full h-10 bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 tabular-nums"
                                  >
                                    {`Retry • Pay ₹${finalTotalPayable}`}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={handleInitiateGatewayPayment}
                                  className="flipkart-cta-btn w-full h-11 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-extrabold text-sm rounded-lg shadow-md transition cursor-pointer disabled:opacity-50 tabular-nums flex items-center justify-center gap-2"
                                >
                                  {submitting ? 'Saving Order...' : `Pay ₹${finalTotalPayable}`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {orderErrorMsg && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 text-center">
                      {orderErrorMsg}
                    </div>
                  )}
                </div>

                {/* Trust Footer */}
                <div className="py-4 text-center text-[11px] font-medium text-gray-500 flex items-center justify-center gap-1.5">
                  <svg className="w-3.5 h-3.5 text-gray-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6l-7-3Z" />
                    <path d="m9.5 12 1.8 1.8L15 10" />
                  </svg>
                  <span>100% Safe & Secure Payments • Genuine Amal Coolguard Products</span>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Interactive Live GPS & Google Maps Location Modal */}
      <LocationPickerModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        onSaved={loc => {
          addressEditedRef.current = false;
          pincodeEditedRef.current = false;
          setSelectedLocation(loc.displayName);
          setFormData(prev => ({
            ...prev,
            address: loc.fullAddress || prev.address,
            pincode: loc.pincode || prev.pincode,
          }));
          if (user) {
            void updateUserProfile({
              address: loc.fullAddress,
              pincode: loc.pincode || undefined,
            }).catch(() => {});
          }
        }}
      />
    </div>
  );
}
