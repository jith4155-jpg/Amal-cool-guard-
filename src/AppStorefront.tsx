import { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
} from 'firebase/firestore';
import {
  db,
  mapProductFromDb,
  mapCategoryFromDb,
  mapLiveConfigFromDb,
  mapLiveItemFromDb,
  OperationType,
  handleFirestoreError,
} from './firebase';
import { Link } from 'react-router-dom';
import { Product } from './data/mockProducts';
import { useLanguage, LanguageSelector } from './context/LanguageContext';
import { ThemeSwitcher, useTheme } from './context/ThemeContext';
import { useAuth } from './context/AuthContext';
import LiveShowcaseSection from './components/LiveShowcaseSection';
import LocationPickerModal from './components/LocationPickerModal';
import { CardPaginationDots, MultiSlideCardMedia } from './components/MultiSlideCardMedia';
import { getSavedLocationDisplayLabel } from './utils/locationSync';
import { type CategoryItem, getCategoryAutoImage } from './utils/categoryArt';
import {
  getCatalogProducts,
  mergeRemoteCatalogProducts,
  syncReferralFromUrl,
  getCategoryItems,
  mergeRemoteCategoryItems,
  syncDeletedCategoryIds,
  calculateProductTotals,
  syncDeletedProductIds,
  safeJsonParse,
  getLiveConfig,
  saveLiveConfig,
  getLiveItems,
  isLiveConfigCurrentlyActive,
  mergeRemoteLiveItems,
  syncDeletedLiveItemIds,
  catalogProductToLiveItem,
  formatDeliveryTimeLabel,
  isProductDropEnabled,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  markRemotePaymentSettingsConfirmed,
  shouldSkipRemotePaymentSnapshot,
  mergeRemotePaymentSettings,
  DEFAULT_BRAND_DETAILS,
  type StorePaymentSettings,
  type LiveSaleConfig,
  type LiveSaleItem,
} from './utils/storeSync';

export default function AppStorefront() {
  const { t, lang } = useLanguage();
  const { user, profile, updateUserProfile } = useAuth();

  const [products, setProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [liveConfig, setLiveConfig] = useState<LiveSaleConfig>(() => getLiveConfig());
  const [liveItems, setLiveItems] = useState<LiveSaleItem[]>(() => getLiveItems());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remotePaymentReady, setRemotePaymentReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const [remoteCatalogReady, setRemoteCatalogReady] = useState<boolean>(false);
  const remoteReady = remotePaymentReady && remoteCatalogReady;
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [bannerIndex, setBannerIndex] = useState(0);
  const bannerManualLockRef = useRef<number>(0);
  const bannerTouchStartXRef = useRef<number | null>(null);

  const wishlistKey = user ? `amal_wishlist_${user.uid}` : 'amal_wishlist_guest';
  const [wishlist, setWishlist] = useState<Record<string, boolean>>({});

  // Location selector state
  const [selectedLocation, setSelectedLocation] = useState<string>(() =>
    getSavedLocationDisplayLabel()
  );
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [profileAvatarFailed, setProfileAvatarFailed] = useState(false);
  const { theme } = useTheme();
  const topbarRef = useRef<HTMLDivElement | null>(null);
  const [topbarContrast, setTopbarContrast] = useState<{
    text: string;
    muted: string;
    chipBg: string;
    border: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const syncTopbarContrast = () => {
      const el = topbarRef.current;
      if (!el) return;
      const probe = document.createElement('span');
      probe.style.cssText =
        'position:absolute;width:0;height:0;opacity:0;pointer-events:none;transition:none;background-color:var(--bg-topbar, var(--accent));';
      el.appendChild(probe);
      const bgColor = window.getComputedStyle(probe).backgroundColor;
      probe.remove();
      const match = bgColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
      if (!match) return;
      const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])].map(channel => {
        const srgb = channel / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
      });
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luminance > 0.205) {
        setTopbarContrast({
          text: '#0f172a',
          muted: 'rgba(15, 23, 42, 0.78)',
          chipBg: 'rgba(15, 23, 42, 0.1)',
          border: 'rgba(15, 23, 42, 0.22)',
        });
      } else {
        setTopbarContrast({
          text: '#ffffff',
          muted: 'rgba(255, 255, 255, 0.86)',
          chipBg: 'rgba(255, 255, 255, 0.18)',
          border: 'rgba(255, 255, 255, 0.28)',
        });
      }
    };

    const rafId = window.requestAnimationFrame(syncTopbarContrast);
    const observer = new MutationObserver(() => {
      window.requestAnimationFrame(syncTopbarContrast);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style', 'class'],
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [theme, paymentSettings.enableLocationBar]);

  useEffect(() => {
    if (!liveConfig.active) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveConfig.active]);

  useEffect(() => {
    setProfileAvatarFailed(false);
  }, [user?.photoURL]);

  useEffect(() => {
    try {
      const savedWishlistIds: string[] = safeJsonParse<string[]>(
        localStorage.getItem(wishlistKey),
        []
      );
      const wishMap: Record<string, boolean> = {};
      savedWishlistIds.forEach(id => {
        wishMap[id] = true;
      });
      setWishlist(wishMap);
    } catch {
      setWishlist({});
    }
  }, [wishlistKey]);

  useEffect(() => {
    let isMounted = true;

    syncReferralFromUrl(true);

    const handleStoreSync = () => {
      if (isMounted) {
        setProducts(getCatalogProducts());
        setCategoryItems(getCategoryItems());
        setLiveConfig(getLiveConfig());
        setLiveItems(getLiveItems());
        setPaymentSettings(getPaymentSettings());
        if (hasConfirmedRemotePaymentSettings()) {
          setRemotePaymentReady(true);
        }
        setSelectedLocation(getSavedLocationDisplayLabel());
        setBrokenImages({});
      }
    };
    window.addEventListener('amal_store_updated', handleStoreSync);
    window.addEventListener('storage', handleStoreSync);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted) {
        markRemotePaymentSettingsConfirmed();
        setRemotePaymentReady(true);
        setRemoteCatalogReady(true);
      }
    }, 1800);

    let catalogInitConfirmed = localStorage.getItem('amal_catalog_initialized') === 'true';
    let categoriesInitConfirmed = localStorage.getItem('amal_categories_initialized') === 'true';

    Promise.all([
      getDocFromServer(doc(db, 'settings', 'categories')).catch(() =>
        getDoc(doc(db, 'settings', 'categories'))
      ),
      getDocFromServer(doc(db, 'settings', 'catalog')).catch(() =>
        getDoc(doc(db, 'settings', 'catalog'))
      ),
      getDocsFromServer(collection(db, 'categories')).catch(() =>
        getDocs(collection(db, 'categories'))
      ),
      getDocsFromServer(collection(db, 'products')).catch(() =>
        getDocs(collection(db, 'products'))
      ),
    ])
      .then(([catSettingsSnap, catalogMetaSnap, catCollSnap, prodSnap]) => {
        if (!isMounted) return;
        if (catSettingsSnap.exists()) {
          const data = catSettingsSnap.data();
          if (data?.initialized) categoriesInitConfirmed = true;
          if (Array.isArray(data?.deletedCategoryIds)) {
            syncDeletedCategoryIds(data.deletedCategoryIds);
          }
        }
        if (catalogMetaSnap.exists()) {
          const data = catalogMetaSnap.data();
          if (data?.initialized) catalogInitConfirmed = true;
          if (Array.isArray(data?.deletedIds)) {
            syncDeletedProductIds(data.deletedIds);
          }
        }
        const fetchedCats = catCollSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
        setCategoryItems(
          mergeRemoteCategoryItems(fetchedCats, { authoritative: categoriesInitConfirmed })
        );
        const fetchedProds = prodSnap.docs.map(d => mapProductFromDb(d.data(), d.id));
        setProducts(
          mergeRemoteCatalogProducts(fetchedProds, { authoritative: catalogInitConfirmed })
        );
        setRemoteCatalogReady(true);
      })
      .catch(() => {
        if (isMounted) setRemoteCatalogReady(true);
      });

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snap => {
        if (!isMounted) return;
        const fetched = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
        const isInit =
          catalogInitConfirmed || localStorage.getItem('amal_catalog_initialized') === 'true';
        const merged = mergeRemoteCatalogProducts(fetched, {
          authoritative: !snap.metadata.fromCache && isInit,
        });
        setProducts(merged);
        if (!snap.metadata.fromCache) setRemoteCatalogReady(true);
        setBrokenImages({});
      },
      error => {
        if ((error as any)?.code === 'unavailable') {
          console.warn('Firestore products listener offline fallback:', error.message);
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'products');
      }
    );

    const unsubCategoriesColl = onSnapshot(
      collection(db, 'categories'),
      snap => {
        if (!isMounted) return;
        const isInit =
          categoriesInitConfirmed ||
          localStorage.getItem('amal_categories_initialized') === 'true';
        if (!snap.empty || (!snap.metadata.fromCache && isInit)) {
          const fetchedCats = snap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
          setCategoryItems(
            mergeRemoteCategoryItems(fetchedCats, {
              authoritative: !snap.metadata.fromCache && isInit,
            })
          );
        } else {
          setCategoryItems(getCategoryItems());
        }
        setBrokenImages({});
      },
      error => {
        if ((error as any)?.code === 'unavailable') {
          console.warn('Firestore categories listener offline fallback:', error.message);
          return;
        }
        handleFirestoreError(error, OperationType.LIST, 'categories');
      }
    );

    const unsubCategoriesSettings = onSnapshot(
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
        if ((error as any)?.code === 'unavailable') {
          console.warn('Firestore category settings offline fallback:', error.message);
          return;
        }
        handleFirestoreError(error, OperationType.GET, 'settings/categories');
      }
    );

    const unsubCatalog = onSnapshot(
      doc(db, 'settings', 'catalog'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (data?.initialized) catalogInitConfirmed = true;
        if (Array.isArray(data?.deletedIds)) {
          syncDeletedProductIds(data.deletedIds);
          setProducts(getCatalogProducts());
        }
      },
      error => {
        if ((error as any)?.code === 'unavailable') {
          console.warn('Firestore catalog settings offline fallback:', error.message);
          return;
        }
        handleFirestoreError(error, OperationType.GET, 'settings/catalog');
      }
    );

    const unsubLiveConfig = onSnapshot(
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
        console.warn('Firestore live config warning:', error);
      }
    );

    const unsubLiveItems = onSnapshot(
      collection(db, 'live_items'),
      snap => {
        if (!isMounted) return;
        const fetchedLive = snap.docs.map(d => mapLiveItemFromDb(d.data(), d.id));
        setLiveItems(mergeRemoteLiveItems(fetchedLive));
      },
      error => {
        console.warn('Firestore live items warning:', error);
      }
    );

    const paymentDocRef = doc(db, 'settings', 'payment');

    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(
            mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>)
          );
        }
        markRemotePaymentSettingsConfirmed();
        setRemotePaymentReady(true);
      })
      .catch(() => {
        if (!isMounted) return;
        markRemotePaymentSettingsConfirmed();
        setRemotePaymentReady(true);
      });

    const unsubPaymentSettings = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        setRemotePaymentReady(true);
      },
      error => {
        console.warn('Firestore payment settings warning:', error);
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubProducts();
      unsubCategoriesColl();
      unsubCategoriesSettings();
      unsubCatalog();
      unsubLiveConfig();
      unsubLiveItems();
      unsubPaymentSettings();
      window.removeEventListener('amal_store_updated', handleStoreSync);
      window.removeEventListener('storage', handleStoreSync);
    };
  }, []);

  const toggleWishlist = (e: React.MouseEvent, productId: string) => {
    e.preventDefault();
    e.stopPropagation();

    const isSaved = wishlist[productId];
    const newWishlist = { ...wishlist, [productId]: !isSaved };
    setWishlist(newWishlist);

    const activeIds = Object.keys(newWishlist).filter(id => newWishlist[id]);
    localStorage.setItem(wishlistKey, JSON.stringify(activeIds));
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  const visibleCategories = useMemo(
    () => categoryItems.filter(c => c.visible !== false),
    [categoryItems]
  );

  const hiddenCategoryNames = useMemo(
    () =>
      new Set(
        categoryItems
          .filter(c => c.visible === false)
          .map(c => c.name.trim().toLowerCase())
      ),
    [categoryItems]
  );

  // If currently selected category becomes hidden or deleted, reset to All
  useEffect(() => {
    if (
      selectedCategory !== 'All' &&
      !visibleCategories.some(
        c => c.name.trim().toLowerCase() === selectedCategory.trim().toLowerCase()
      )
    ) {
      setSelectedCategory('All');
    }
  }, [selectedCategory, visibleCategories]);

  const visibleProducts = useMemo(
    () =>
      products.filter(
        p =>
          p.visible !== false &&
          !hiddenCategoryNames.has((p.category || '').trim().toLowerCase())
      ),
    [products, hiddenCategoryNames]
  );

  const sessionLiveActive = isLiveConfigCurrentlyActive(liveConfig, nowMs);

  const catalogLiveItems = useMemo(
    () => visibleProducts.filter(p => p.isLive).map(catalogProductToLiveItem),
    [visibleProducts]
  );

  const hiddenProductIdSet = useMemo(
    () => new Set(products.filter(p => p.visible === false).map(p => p.id)),
    [products]
  );

  const combinedLiveItems = useMemo(
    () => [
      ...catalogLiveItems,
      ...(sessionLiveActive
        ? liveItems.filter(
            i =>
              i.visible !== false &&
              !hiddenCategoryNames.has((i.category || '').trim().toLowerCase()) &&
              (!i.linkedProductId || !hiddenProductIdSet.has(i.linkedProductId))
          )
        : []),
    ],
    [catalogLiveItems, sessionLiveActive, liveItems, hiddenCategoryNames, hiddenProductIdSet]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleProducts.filter(p => {
      const matchesCategory =
        selectedCategory === 'All' ||
        (p.category || '').trim().toLowerCase() === selectedCategory.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.tag?.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [visibleProducts, selectedCategory, searchQuery]);

  // Drop-driven Home sections when unfiltered
  const bannerProducts = useMemo(
    () => visibleProducts.filter(p => isProductDropEnabled(p, 'drop1')),
    [visibleProducts]
  );

  const bannerSlides = useMemo(() => {
    if (bannerProducts.length === 0) return [];
    if (bannerProducts.length === 1) {
      const p = bannerProducts[0];
      const imgs = (p.galleryImages || []).filter(Boolean);
      const uniqueImgs = imgs.length > 1 ? imgs : [p.imageUrl || imgs[0] || getCategoryAutoImage(p.category || 'Coats')];
      return uniqueImgs.map((img, idx) => ({
        key: `${p.id}_${idx}`,
        product: p,
        image: img,
      }));
    }
    return bannerProducts.map(p => ({
      key: p.id,
      product: p,
      image: p.imageUrl || (p.galleryImages?.[0] ?? '') || getCategoryAutoImage(p.category || 'Coats'),
    }));
  }, [bannerProducts]);

  const safeBannerIndex =
    bannerSlides.length > 0 ? ((bannerIndex % bannerSlides.length) + bannerSlides.length) % bannerSlides.length : 0;
  const activeBannerSlide = bannerSlides.length > 0 ? bannerSlides[safeBannerIndex] : null;
  const activeBanner = activeBannerSlide ? activeBannerSlide.product : null;
  const bannerTotals = activeBanner ? calculateProductTotals(activeBanner) : null;
  const bannerDiscount =
    bannerTotals && bannerTotals.originalTotal > bannerTotals.finalTotal
      ? Math.round(((bannerTotals.originalTotal - bannerTotals.finalTotal) / bannerTotals.originalTotal) * 100)
      : 0;

  const dealProducts = useMemo(
    () => visibleProducts.filter(p => isProductDropEnabled(p, 'drop2')).slice(0, 8),
    [visibleProducts]
  );

  const spotlightProducts = useMemo(
    () => visibleProducts.filter(p => isProductDropEnabled(p, 'drop3')).slice(0, 6),
    [visibleProducts]
  );

  const showMasterButtons = paymentSettings.enableStorefrontButtons !== false;
  const showOrderNowButton = showMasterButtons && paymentSettings.enableOrderNowButton !== false;
  const showLiveShowcase = showMasterButtons && paymentSettings.enableLiveShowcase !== false;
  const showCardActionButtons = showMasterButtons && paymentSettings.enableCardActionButtons !== false;

  const selectedCategoryObj = useMemo(
    () =>
      selectedCategory === 'All'
        ? null
        : visibleCategories.find(
            c => c.name.trim().toLowerCase() === selectedCategory.trim().toLowerCase()
          ) || null,
    [selectedCategory, visibleCategories]
  );

  const isFilteredView = selectedCategory !== 'All' || Boolean(searchQuery.trim());

  // Gentle auto-scroll for single-card Hero Banner slider
  useEffect(() => {
    if (isFilteredView || bannerSlides.length <= 1) return;
    const timer = setInterval(() => {
      if (Date.now() < bannerManualLockRef.current) return;
      setBannerIndex(prev => (prev + 1) % bannerSlides.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [isFilteredView, bannerSlides.length]);

  const handleSelectBannerSlide = (nextIdx: number) => {
    if (bannerSlides.length === 0) return;
    bannerManualLockRef.current = Date.now() + 6500;
    setBannerIndex(((nextIdx % bannerSlides.length) + bannerSlides.length) % bannerSlides.length);
  };

  const whatsappNum = paymentSettings.whatsappNumber || '6238113451';
  const bannerSectionHeading = paymentSettings.sectionTitleBanner?.trim() || '';
  const dealsHeading = paymentSettings.sectionTitleDeals?.trim() || '';
  const spotlightHeading = paymentSettings.sectionTitleSpotlight?.trim() || '';
  const gridHeading = paymentSettings.sectionTitleGrid?.trim() || '';

  return (
    <div className="min-h-screen theme-page pb-20">
      {/* Top Location Bar (Theme & Accent-Synchronized Auto-Contrast Utility Strip) */}
      {remotePaymentReady && paymentSettings.enableLocationBar !== false && (
        <div
          ref={topbarRef}
          className="theme-topbar px-3 sm:px-6 lg:px-8 py-2 text-[11px] sm:text-xs font-medium"
          style={
            topbarContrast
              ? ({
                  '--text-topbar': topbarContrast.text,
                  '--text-topbar-muted': topbarContrast.muted,
                  '--bg-topbar-chip': topbarContrast.chipBg,
                  '--border-topbar': topbarContrast.border,
                } as React.CSSProperties)
              : undefined
          }
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
            >
              <span
                className="w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors duration-200"
                style={{
                  backgroundColor: 'var(--bg-topbar-chip)',
                  color: 'var(--text-topbar)',
                }}
              >
                <svg
                  className="w-3.5 h-3.5 category-icon-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  aria-hidden="true"
                >
                  <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
              </span>
              <span className="theme-topbar-muted shrink-0">Deliver to</span>
              <span className="font-bold tracking-tight group-hover:underline underline-offset-2 truncate">
                {selectedLocation}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="theme-topbar-btn inline-flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <svg className="w-3 h-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
              </svg>
              <span>GPS / Map</span>
            </button>
          </div>
        </div>
      )}

      {/* Editorial Storefront Header & Integrated Search */}
      <header
        className="theme-header border-b sticky top-0 z-40 shadow-2xs"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3">
          <div className="flex items-center justify-between gap-2.5">
            <Link to="/" className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <img
                src="/assets/aistudio/file_000000004d888211a2ae8deecb004de1_adbff682.png"
                alt="Amal Coolguard"
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border-2 object-cover shadow-2xs shrink-0 category-icon-spin"
                style={{ borderColor: 'var(--accent)' }}
                onError={e => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
              <div className="flex flex-col min-w-0">
                <span className="font-display text-sm sm:text-lg font-extrabold tracking-tight whitespace-nowrap truncate leading-tight">
                  {t('brandName')}
                </span>
                <span className="text-[10px] sm:text-[11px] font-semibold opacity-65 truncate leading-tight tracking-wide uppercase">
                  {t('tagline') || 'Sun Protection Gear'}
                </span>
              </div>
            </Link>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <ThemeSwitcher compact />
              <LanguageSelector compact />

              {user ? (
                <Link
                  to="/account"
                  title={profile?.email || user.email || 'My Profile'}
                  aria-label="My Profile"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden border theme-card flex items-center justify-center shadow-2xs hover:opacity-90 transition shrink-0"
                  style={{ borderColor: 'var(--accent-border)' }}
                >
                  {user.photoURL && !profileAvatarFailed ? (
                    <img
                      src={user.photoURL}
                      alt="Profile"
                      referrerPolicy="no-referrer"
                      onError={() => setProfileAvatarFailed(true)}
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <svg
                      className="w-4 h-4 theme-accent-text"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="8.5" r="4" />
                      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                    </svg>
                  )}
                </Link>
              ) : (
                remotePaymentReady &&
                paymentSettings.enableLoginButton !== false && (
                  <Link
                    to="/login"
                    title="Optional account login"
                    className="h-8 sm:h-9 inline-flex items-center justify-center theme-card border text-[11px] sm:text-xs font-bold px-2.5 sm:px-3 rounded-lg shadow-2xs hover:opacity-90 transition whitespace-nowrap shrink-0"
                  >
                    {t('login')}
                  </Link>
                )
              )}

              {remotePaymentReady && paymentSettings.enableWhatsAppWidget !== false && (
                <a
                  href={`https://wa.me/91${whatsappNum}?text=Hello%20Amal%20Coolguard,%20I%20have%20an%20enquiry.`}
                  target="_blank"
                  rel="noreferrer"
                  title="WhatsApp Support"
                  aria-label="WhatsApp Support"
                  className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center justify-center shadow-2xs transition shrink-0"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.6 14.1c-.2.6-1.3 1.1-1.9 1.2-.5.1-1.1.1-1.8-.1a14 14 0 0 1-5.8-3.6 10.6 10.6 0 0 1-2.2-3.4c-.3-.8 0-1.6.5-2.1.3-.3.7-.5 1-.5h.7c.2 0 .5 0 .7.5l.9 2.1c.1.2.1.5 0 .7l-.4.6c-.2.2-.3.4-.1.7.4.7 1 1.4 1.7 2 .8.7 1.6 1.2 2.4 1.5.3.1.5 0 .7-.2l.7-.8c.2-.2.5-.3.8-.2l2 .9c.4.2.5.4.5.7 0 .3-.1.8-.4 1.3Z" />
                  </svg>
                </a>
              )}
            </div>
          </div>

          {/* Search Bar */}
          <div className="pt-2.5">
            <div className="relative flex items-center">
              <svg
                className="w-4 h-4 opacity-50 absolute left-3.5 pointer-events-none"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="text"
                placeholder={t('searchPlaceholder')}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full h-9 sm:h-10 theme-alt border rounded-xl pl-10 pr-8 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 w-6 h-6 flex items-center justify-center rounded-md opacity-60 hover:opacity-100 text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Continuously Rotating Circular Category Strip */}
      <div className="theme-rail border-b px-3 sm:px-6 lg:px-8 py-3 overflow-x-auto no-scrollbar fk-card-shadow">
        <div className="max-w-7xl mx-auto flex items-start gap-3 sm:gap-5 min-w-max">
          {/* For You / All Round Icon */}
          <button
            type="button"
            onClick={() => setSelectedCategory('All')}
            className="w-[68px] sm:w-[80px] shrink-0 flex flex-col items-center justify-start gap-1.5 bg-transparent border-0 p-0 transition cursor-pointer group"
          >
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden flex items-center justify-center border-2 shrink-0 category-icon-spin ${
                selectedCategory === 'All' ? 'theme-cta-btn shadow-sm' : 'theme-alt'
              }`}
              style={{
                borderColor: selectedCategory === 'All' ? 'var(--accent)' : 'var(--border-subtle)',
                boxShadow:
                  selectedCategory === 'All' ? '0 4px 12px var(--accent-soft)' : undefined,
              }}
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                <path d="M3 6h18" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </div>
            <span
              className={`text-[11px] sm:text-xs text-center leading-tight line-clamp-2 w-full transition ${
                selectedCategory === 'All'
                  ? 'font-extrabold theme-accent-text'
                  : 'font-semibold opacity-85 group-hover:opacity-100'
              }`}
            >
              For You
            </span>
          </button>

          {remoteReady ? (
            visibleCategories.map(cat => {
              const active =
                selectedCategory.trim().toLowerCase() === cat.name.trim().toLowerCase();
              const imgSrc = brokenImages[cat.id]
                ? getCategoryAutoImage(cat.name)
                : cat.imageUrl || getCategoryAutoImage(cat.name);

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.name)}
                  className="w-[68px] sm:w-[80px] shrink-0 flex flex-col items-center justify-start gap-1.5 bg-transparent border-0 p-0 transition cursor-pointer group"
                >
                  <div
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden theme-alt border-2 shrink-0 category-icon-spin ${
                      active ? 'shadow-sm' : ''
                    }`}
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                      boxShadow: active ? '0 4px 12px var(--accent-soft)' : undefined,
                    }}
                  >
                    <img
                      src={imgSrc}
                      alt={cat.name}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages(prev => ({ ...prev, [cat.id]: true }))}
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <span
                    className={`text-[11px] sm:text-xs text-center leading-tight line-clamp-2 w-full transition ${
                      active
                        ? 'font-extrabold theme-accent-text'
                        : 'font-semibold opacity-85 group-hover:opacity-100'
                    }`}
                  >
                    {cat.name}
                  </span>
                </button>
              );
            })
          ) : (
            [0, 1, 2, 3].map(idx => (
              <div
                key={`cat_skel_${idx}`}
                className="w-[68px] sm:w-[80px] shrink-0 flex flex-col items-center gap-1.5 animate-pulse"
              >
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full theme-alt border" />
                <div className="w-11 h-2.5 rounded theme-alt" />
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Store Container */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-5 space-y-6 sm:space-y-7">
        {!remoteReady ? (
          <div className="space-y-4 animate-pulse py-2">
            <div className="w-full h-44 sm:h-64 rounded-2xl theme-card border" />
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {[0, 1, 2, 3].map(idx => (
                <div key={`prod_skel_${idx}`} className="h-60 rounded-xl theme-card border" />
              ))}
            </div>
          </div>
        ) : (
          <>
            {!isFilteredView && showLiveShowcase && (sessionLiveActive || catalogLiveItems.length > 0) && (
              <LiveShowcaseSection
                config={liveConfig}
                items={combinedLiveItems}
                variant="home"
                showOrderNow={showOrderNowButton}
              />
            )}

            {visibleProducts.length === 0 ? (
          showLiveShowcase && combinedLiveItems.length > 0 ? null : (
            <div className="py-16 px-4 theme-card rounded-2xl border border-dashed text-center space-y-4 max-w-md mx-auto my-4 fk-card-shadow">
              <div className="w-16 h-16 theme-accent-soft border rounded-full flex items-center justify-center mx-auto">
                <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                  <path d="M3 6h18" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </div>
              <div className="space-y-1">
                <h3 className="font-display font-extrabold text-base">
                  ഉൽപ്പന്നങ്ങൾ ലഭ്യമല്ല (No Products Yet)
                </h3>
                <p className="text-xs opacity-65 leading-relaxed">
                  Add or enable products and categories from the Admin Panel.
                </p>
              </div>
            </div>
          )
        ) : isFilteredView ? (
          /* Filtered Category or Search View */
          <main className="space-y-4">
            {selectedCategoryObj && !searchQuery.trim() && (
              <div className="theme-card border rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 fk-card-shadow">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden theme-alt border-2 shrink-0 category-icon-spin"
                    style={{ borderColor: 'var(--accent-border)' }}
                  >
                    <img
                      src={
                        selectedCategoryObj.imageUrl ||
                        getCategoryAutoImage(selectedCategoryObj.name)
                      }
                      alt={selectedCategoryObj.name}
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display font-extrabold text-sm sm:text-lg truncate">
                      {selectedCategoryObj.name}
                    </h2>
                    <p className="text-xs theme-accent-text font-semibold tabular-nums">
                      {filteredProducts.length} {t('productsCount')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCategory('All')}
                  className="h-8 px-3.5 rounded-lg theme-alt border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition hover:opacity-80"
                >
                  Show All
                </button>
              </div>
            )}

            {searchQuery.trim() && (
              <div className="flex items-center justify-between">
                <h2 className="font-display font-extrabold text-sm sm:text-base">
                  Results for &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
                <span className="text-xs opacity-65 font-semibold tabular-nums">
                  {filteredProducts.length} {t('productsCount')}
                </span>
              </div>
            )}

            {filteredProducts.length === 0 ? (
              <div className="py-12 px-4 theme-card rounded-2xl border text-center space-y-3 max-w-md mx-auto">
                <h3 className="font-extrabold text-sm">
                  No matching products found
                </h3>
                <p className="text-xs opacity-65">
                  Try another category or clear your search filter.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('All');
                    setSearchQuery('');
                  }}
                  className="h-9 px-4 theme-cta-btn text-xs font-bold rounded-lg transition whitespace-nowrap cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <StoreProductGrid
                products={filteredProducts}
                wishlist={wishlist}
                brokenImages={brokenImages}
                onToggleWishlist={toggleWishlist}
                onImageError={id => setBrokenImages(prev => ({ ...prev, [id]: true }))}
                defaultDeliveryDays={paymentSettings.defaultDeliveryDays}
                showOrderNow={showOrderNowButton}
                showActionControls={showCardActionButtons}
                t={t}
              />
            )}
          </main>
        ) : (
          /* High-Craft Editorial D2C Storefront Layout */
          <>
            {/* 1. Full-Bleed Hero Showcase Slider + Synced Pagination Dots */}
            {paymentSettings.enableHeroBanner !== false && activeBanner && activeBannerSlide && (
              <div className="space-y-2 p-3 sm:p-4 rounded-2xl transition" style={{ backgroundColor: paymentSettings.drop1Color || undefined }}>
                {bannerSectionHeading && (
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display font-extrabold text-base sm:text-xl tracking-tight">
                      {bannerSectionHeading}
                    </h2>
                  </div>
                )}
                <section
                  onTouchStart={e => {
                    bannerTouchStartXRef.current = e.touches[0]?.clientX ?? null;
                    bannerManualLockRef.current = Date.now() + 6500;
                  }}
                  onTouchEnd={e => {
                    const startX = bannerTouchStartXRef.current;
                    const endX = e.changedTouches[0]?.clientX ?? null;
                    bannerTouchStartXRef.current = null;
                    if (startX !== null && endX !== null && bannerSlides.length > 1) {
                      const diff = startX - endX;
                      if (Math.abs(diff) > 40) {
                        handleSelectBannerSlide(
                          diff > 0 ? safeBannerIndex + 1 : safeBannerIndex - 1
                        );
                      }
                    }
                  }}
                  className="relative w-full rounded-2xl overflow-hidden shadow-xs border group"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <Link
                    to={`/product/${activeBanner.id}`}
                    className="relative block w-full aspect-[16/8] sm:aspect-[21/8] lg:aspect-[24/8] min-h-[160px] max-h-[380px] overflow-hidden bg-transparent"
                  >
                    <img
                      src={activeBannerSlide.image}
                      alt={activeBanner.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center group-hover:scale-[1.01] transition duration-300"
                    />

                    {(bannerDiscount > 0 || activeBanner.sectionLabel?.trim() || activeBanner.tag?.trim()) && (
                      <>
                        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 via-black/15 to-transparent pointer-events-none" />
                        <div className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 z-10 pointer-events-none flex items-center gap-2 flex-wrap">
                          {bannerDiscount > 0 && (
                            <span className="inline-flex items-center bg-red-600 text-white text-[10.5px] sm:text-xs font-extrabold px-3 py-1 rounded-lg shadow-md uppercase tracking-wider tabular-nums">
                              🔥 {bannerDiscount}% OFF
                            </span>
                          )}
                          {(activeBanner.sectionLabel?.trim() || activeBanner.tag?.trim()) && (
                            <span className="inline-flex items-center theme-cta-btn text-[10.5px] sm:text-xs font-extrabold px-3 py-1 rounded-lg shadow-md uppercase tracking-wider">
                              {activeBanner.sectionLabel?.trim() || activeBanner.tag?.trim()}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </Link>

                  {bannerSlides.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous featured slide"
                        onClick={() => handleSelectBannerSlide(safeBannerIndex - 1)}
                        className="hidden sm:flex opacity-0 group-hover:opacity-100 absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white text-sm font-bold items-center justify-center transition cursor-pointer z-20"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        aria-label="Next featured slide"
                        onClick={() => handleSelectBannerSlide(safeBannerIndex + 1)}
                        className="hidden sm:flex opacity-0 group-hover:opacity-100 absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white text-sm font-bold items-center justify-center transition cursor-pointer z-20"
                      >
                        ›
                      </button>
                    </>
                  )}
                </section>

                <CardPaginationDots
                  total={bannerSlides.length}
                  activeIndex={safeBannerIndex}
                  onSelect={handleSelectBannerSlide}
                />
              </div>
            )}



            {/* 2. Section 2 Showcase Strip (Theme-Synchronized Equal-Height Card Grid with Adaptive Sizing) */}
            {paymentSettings.enableValueDeals !== false && dealProducts.length > 0 && (
              <section className="theme-deals-banner rounded-2xl p-4 sm:p-6 shadow-xs space-y-4 transition" style={{ backgroundColor: paymentSettings.drop2Color || undefined }}>
                {(dealsHeading || showCardActionButtons) && (
                  <div className={`flex items-center gap-3 ${dealsHeading ? 'justify-between' : 'justify-end'}`}>
                    {dealsHeading && (
                      <div className="min-w-0">
                        <h2 className="font-display text-base sm:text-xl font-extrabold tracking-tight truncate">
                          {dealsHeading}
                        </h2>
                      </div>
                    )}
                    {showCardActionButtons && (
                      <Link
                        to="/categories"
                        className="h-8 sm:h-9 px-3.5 rounded-lg theme-deals-badge text-xs font-extrabold inline-flex items-center whitespace-nowrap shrink-0 hover:opacity-90 transition"
                      >
                        Explore →
                      </Link>
                    )}
                  </div>
                )}

                <div className="no-scrollbar flex flex-nowrap overflow-x-auto gap-3 sm:gap-4 pb-2 pt-1 w-full" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                  {dealProducts.map(deal => {
                    const dTotals = calculateProductTotals(deal);
                    const dPercent =
                      dTotals.originalBase > dTotals.basePrice
                        ? Math.round(
                            ((dTotals.originalBase - dTotals.basePrice) / dTotals.originalBase) * 100
                          )
                        : 0;
                    const dealRibbon =
                      deal.tag?.trim() || (dPercent > 0 ? `${dPercent}% OFF` : '');
                    return (
                      <div
                        key={deal.id}
                        className={
                          dealProducts.length === 1 ? 'w-full max-w-xs sm:max-w-sm' : 'w-[calc(50%-0.375rem)] sm:w-[calc(33.333%-0.66rem)] shrink-0 h-full'
                        }
                      >
                        <Link
                          to={`/product/${deal.id}`}
                          className="theme-card rounded-xl border overflow-hidden shadow-xs hover:shadow-md hover:-translate-y-0.5 transition group flex flex-col h-full"
                        >
                          <div className="relative aspect-[4/5] w-full bg-transparent overflow-hidden shrink-0">
                            <img
                              src={deal.imageUrl}
                              alt={deal.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-center group-hover:scale-105 transition duration-300"
                            />
                            {dealRibbon && (
                              <span className="absolute top-2 left-2 theme-deals-badge text-[10px] font-extrabold px-2 py-0.5 rounded-md shadow-xs uppercase tracking-wide truncate max-w-[85%] pointer-events-none">
                                {dealRibbon}
                              </span>
                            )}
                          </div>
                          <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-1.5">
                            <p className="text-xs sm:text-[13px] font-bold leading-snug line-clamp-2 min-h-[2.2rem]">
                              {deal.name}
                            </p>
                            <div className="flex items-baseline gap-1.5 flex-wrap tabular-nums">
                              <span className="font-display text-sm sm:text-base font-extrabold">
                                ₹{dTotals.finalTotal}
                              </span>
                              {dTotals.originalTotal > dTotals.finalTotal && (
                                <span className="text-[11px] opacity-50 line-through">
                                  ₹{dTotals.originalTotal}
                                </span>
                              )}
                              {dPercent > 0 && (
                                <span className="text-[10.5px] font-bold text-emerald-500">
                                  {dPercent}% off
                                </span>
                              )}
                            </div>
                          </div>
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 3. Section 3 Showcase Row (Balanced Equal-Height Showcase Grid with Adaptive Sizing) */}
            {paymentSettings.enableSpotlight !== false && spotlightProducts.length > 0 && (
              <section className="space-y-3.5 p-4 sm:p-5 rounded-2xl transition" style={{ backgroundColor: paymentSettings.drop3Color || undefined }}>
                {(spotlightHeading || showCardActionButtons) && (
                  <div className={`flex items-center gap-2 ${spotlightHeading ? 'justify-between' : 'justify-end'}`}>
                    {spotlightHeading && (
                      <h2 className="font-display font-extrabold text-base sm:text-xl tracking-tight">
                        {spotlightHeading}
                      </h2>
                    )}
                    {showCardActionButtons && (
                      <Link
                        to="/categories"
                        className="text-xs font-bold theme-accent-text hover:underline whitespace-nowrap"
                      >
                        See All →
                      </Link>
                    )}
                  </div>
                )}

                <div className="no-scrollbar flex flex-nowrap overflow-x-auto gap-3 sm:gap-4 pb-2 pt-1 w-full" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                  {spotlightProducts.slice(0, 8).map(item => {
                    const sTotals = calculateProductTotals(item);
                    const sPercent =
                      sTotals.originalBase > sTotals.basePrice
                        ? Math.round(
                            ((sTotals.originalBase - sTotals.basePrice) / sTotals.originalBase) * 100
                          )
                        : 0;
                    const caption =
                      item.tag?.trim() || (sPercent > 0 ? `Up to ${sPercent}% Off` : '');
                    return (
                      <div
                        key={item.id}
                        className={
                          spotlightProducts.length === 1 ? 'w-full max-w-xs sm:max-w-sm' : 'w-[calc(50%-0.375rem)] sm:w-[calc(33.333%-0.66rem)] shrink-0 h-full'
                        }
                      >
                        <Link
                          to={`/product/${item.id}`}
                          className="theme-card rounded-2xl border overflow-hidden shadow-2xs hover:shadow-md transition group flex flex-col h-full"
                        >
                          <div className="relative aspect-[4/5] w-full bg-transparent overflow-hidden shrink-0">
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-center group-hover:scale-105 transition duration-300"
                            />
                            {caption && (
                              <span className="absolute top-2.5 left-2.5 theme-cta-btn text-[10px] font-extrabold px-2.5 py-0.5 rounded-md shadow-xs uppercase tracking-wider truncate max-w-[85%] pointer-events-none">
                                {caption}
                              </span>
                            )}
                          </div>
                          <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between gap-1.5">
                            <p className="text-xs sm:text-sm font-bold leading-snug line-clamp-2 min-h-[2.3rem]">
                              {item.name}
                            </p>
                            <div className="flex items-baseline gap-1.5 tabular-nums flex-wrap">
                              <span className="font-display text-sm sm:text-base font-extrabold">
                                ₹{sTotals.finalTotal}
                              </span>
                              {sTotals.originalTotal > sTotals.finalTotal && (
                                <span className="text-[11px] opacity-50 line-through">
                                  ₹{sTotals.originalTotal}
                                </span>
                              )}
                              {sPercent > 0 && (
                                <span className="text-[10.5px] font-bold text-emerald-500">
                                  {sPercent}% off
                                </span>
                              )}
                            </div>
                          </div>
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 4. Section 4 Complete Catalog Grid */}
            {paymentSettings.enableSuggestedGrid !== false && (
              <main className="space-y-3.5">
                <div className={`flex items-center gap-2 ${gridHeading ? 'justify-between' : 'justify-end'}`}>
                  {gridHeading && (
                    <h2 className="font-display font-extrabold text-base sm:text-xl tracking-tight">
                      {gridHeading}
                    </h2>
                  )}
                  <span className="text-xs opacity-65 font-semibold tabular-nums whitespace-nowrap shrink-0">
                    {visibleProducts.length} {t('productsCount')}
                  </span>
                </div>

                <StoreProductGrid
                  products={visibleProducts}
                  wishlist={wishlist}
                  onToggleWishlist={toggleWishlist}
                  defaultDeliveryDays={paymentSettings.defaultDeliveryDays}
                  showOrderNow={showOrderNowButton}
                  showActionControls={showCardActionButtons}
                  t={t}
                />
              </main>
            )}
          </>
        )}
          </>
        )}
      </div>

      {/* Storefront Brand Details Section */}
      <section
        id="our-story"
        aria-label="Amal Coolguard Brand Details"
        className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-8"
      >
        <div className="theme-card border rounded-2xl p-4 sm:p-6 shadow-2xs">
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs sm:text-[13px]">
            <div className="space-y-0.5">
              <dt className="text-[11px] font-semibold opacity-65">
                {lang === 'ml' ? 'ബ്രാൻഡ്' : 'Brand'}
              </dt>
              <dd className="font-display font-bold text-sm">
                {paymentSettings.brandInfoTitle?.trim() ||
                  (lang === 'ml' ? DEFAULT_BRAND_DETAILS.ml.title : DEFAULT_BRAND_DETAILS.en.title)}
              </dd>
            </div>

            <div className="space-y-0.5">
              <dt className="text-[11px] font-semibold opacity-65">
                {lang === 'ml' ? 'ഉപജ്ഞാതാവും സ്ഥലവും' : 'Inventor & Location'}
              </dt>
              <dd className="font-display font-bold text-sm">
                {paymentSettings.brandInfoFounder?.trim() ||
                  (lang === 'ml'
                    ? DEFAULT_BRAND_DETAILS.ml.founder
                    : DEFAULT_BRAND_DETAILS.en.founder)}
              </dd>
            </div>

            <div className="space-y-0.5">
              <dt className="text-[11px] font-semibold opacity-65">
                {lang === 'ml' ? 'പ്രധാന ഉൽപ്പന്നം' : 'Main Product'}
              </dt>
              <dd className="font-semibold opacity-90 leading-snug">
                {paymentSettings.brandInfoMainProduct?.trim() ||
                  (lang === 'ml'
                    ? DEFAULT_BRAND_DETAILS.ml.mainProduct
                    : DEFAULT_BRAND_DETAILS.en.mainProduct)}
              </dd>
            </div>

            <div className="space-y-0.5 sm:col-span-2 lg:col-span-2">
              <dt className="text-[11px] font-semibold opacity-65">
                {lang === 'ml' ? 'മറ്റ് ഉൽപ്പന്നങ്ങൾ' : 'Other Items'}
              </dt>
              <dd className="font-semibold opacity-90 leading-snug">
                {paymentSettings.brandInfoOtherItems?.trim() ||
                  (lang === 'ml'
                    ? DEFAULT_BRAND_DETAILS.ml.otherItems
                    : DEFAULT_BRAND_DETAILS.en.otherItems)}
              </dd>
            </div>

            <div className="space-y-0.5">
              <dt className="text-[11px] font-semibold opacity-65">
                {lang === 'ml' ? 'പിന്നീട് വരുന്നത്' : 'Coming Later'}
              </dt>
              <dd className="font-semibold opacity-90 leading-snug">
                {paymentSettings.brandInfoComingLater?.trim() ||
                  (lang === 'ml'
                    ? DEFAULT_BRAND_DETAILS.ml.comingLater
                    : DEFAULT_BRAND_DETAILS.en.comingLater)}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Discreet Store Footer */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-6 border-t border-[var(--border-subtle)] mt-6 flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-70">
        <span>© {new Date().getFullYear()} Amal Coolguard · Kenichira, Wayanad, Kerala</span>
        <span>www.amalcoolguard.in · Official Launch in February</span>
      </footer>

      {/* Interactive Live GPS & Google Maps Location Modal */}
      <LocationPickerModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        onSaved={loc => {
          setSelectedLocation(loc.displayName);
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

interface StoreProductGridProps {
  products: Product[];
  wishlist: Record<string, boolean>;
  brokenImages?: Record<string, boolean>;
  onToggleWishlist: (e: React.MouseEvent, id: string) => void;
  onImageError?: (id: string) => void;
  defaultDeliveryDays?: string;
  showOrderNow?: boolean;
  showActionControls?: boolean;
  t: (key: any) => string;
}

function StoreProductCard({
  product,
  index,
  isSavedInWishlist,
  onToggleWishlist,
  defaultDeliveryDays,
  showOrderNow = true,
  showActionControls = true,
  t,
}: {
  product: Product;
  index: number;
  isSavedInWishlist: boolean;
  onToggleWishlist: (e: React.MouseEvent, id: string) => void;
  defaultDeliveryDays?: string;
  showOrderNow?: boolean;
  showActionControls?: boolean;
  t: (key: any) => string;
}) {
  const [slideIndex, setSlideIndex] = useState(0);
  const totals = calculateProductTotals(product);
  const totalWithExtras = totals.finalTotal;
  const discountPercent =
    totals.originalBase > totals.basePrice
      ? Math.round(((totals.originalBase - totals.basePrice) / totals.originalBase) * 100)
      : 0;
  const fallbackImg = getCategoryAutoImage(product.category || 'Coats');
  const slides =
    product.galleryImages && product.galleryImages.length > 0
      ? product.galleryImages.filter(Boolean)
      : product.imageUrl
      ? [product.imageUrl]
      : [fallbackImg];
  const destLink = `/product/${product.id}`;
  const offerLabel =
    product.tag ||
    product.sectionLabel ||
    (discountPercent > 0 ? `${discountPercent}% OFF` : '');
  const deliveryText = formatDeliveryTimeLabel(product.estimatedDeliveryDays || defaultDeliveryDays);

  return (
    <div className="flex flex-col h-full">
      <div className="theme-card rounded-xl sm:rounded-2xl border fk-card-shadow hover:shadow-md hover:-translate-y-0.5 transition duration-150 h-full flex-1 flex flex-col justify-between overflow-hidden group">
        <div className="flex-1 flex flex-col">
          <div className="relative shrink-0">
            <MultiSlideCardMedia
              images={slides}
              alt={product.name}
              linkTo={destLink}
              fallbackImage={fallbackImg}
              aspectClass="h-28 sm:h-32 md:h-40 w-full"
              className="bg-slate-50/80 dark:bg-slate-900/40"
              autoScrollMs={4700}
              staggerDelayMs={(index % 5) * 650}
              activeIndex={slideIndex}
              onIndexChange={setSlideIndex}
            >
              {offerLabel && (
                <span className="absolute top-1.5 left-1.5 theme-cta-btn text-[8.5px] sm:text-[9.5px] font-extrabold px-1.5 py-0.5 rounded shadow-xs uppercase tracking-wider truncate max-w-[70%] pointer-events-none z-10">
                  {offerLabel}
                </span>
              )}

              {showActionControls && (
                <button
                  type="button"
                  onClick={e => onToggleWishlist(e, product.id)}
                  title={isSavedInWishlist ? 'Remove from Wishlist' : 'Save to Wishlist'}
                  aria-label={isSavedInWishlist ? 'Remove from Wishlist' : 'Save to Wishlist'}
                  className={`absolute top-1.5 right-1.5 w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs sm:text-sm shadow-xs z-10 transition active:scale-110 border cursor-pointer ${
                    isSavedInWishlist
                      ? 'bg-rose-50 text-rose-600 border-rose-200'
                      : 'theme-card hover:text-rose-500'
                  }`}
                >
                  {isSavedInWishlist ? '♥' : '♡'}
                </button>
              )}

              {slides.length > 1 && (
                <span className="absolute bottom-1.5 left-1.5 bg-slate-950/75 text-white text-[8.5px] sm:text-[9.5px] font-bold px-1.5 py-0.2 rounded backdrop-blur-xs tabular-nums pointer-events-none z-10">
                  {slideIndex + 1}/{slides.length}
                </span>
              )}
            </MultiSlideCardMedia>
          </div>

          <Link to={destLink} className="flex-1 flex flex-col justify-between p-2 sm:p-2.5 gap-1">
            <div className="space-y-1">
              <div className="h-4 flex items-center justify-between gap-1 text-[9px] sm:text-[10px] font-bold uppercase tracking-wider theme-accent-text overflow-hidden">
                <span className="truncate">{product.category}</span>
                {totals.deliveryFee === 0 && (
                  <span className="text-[8.5px] sm:text-[9.5px] font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0 whitespace-nowrap">
                    {t('freeDelivery')}
                  </span>
                )}
              </div>

              <h3
                className="font-extrabold text-xs sm:text-sm leading-tight line-clamp-2 h-[1.95rem] sm:h-[2.25rem] overflow-hidden"
                title={product.name}
              >
                {product.name}
              </h3>

              {/* Combined compact secondary details line (rating · reviews · delivery) */}
              <div className="h-4 flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] tabular-nums opacity-85 whitespace-nowrap overflow-hidden">
                <span className="inline-flex items-center gap-0.5 bg-emerald-600 text-white font-extrabold px-1 py-0.2 rounded text-[8.5px] sm:text-[9.5px] shrink-0">
                  {product.rating || 4.8} ★
                </span>
                {product.reviewsCount && (
                  <span className="opacity-60 text-[9px] sm:text-[10px] shrink-0">({product.reviewsCount})</span>
                )}
                {deliveryText && (
                  <>
                    <span aria-hidden="true" className="opacity-40 shrink-0">·</span>
                    <span className="opacity-75 truncate text-[9px] sm:text-[10px]">
                      {deliveryText}
                    </span>
                  </>
                )}
                {totals.deliveryFee > 0 && (
                  <>
                    <span aria-hidden="true" className="opacity-40 shrink-0">·</span>
                    <span className="opacity-75 text-[9px] sm:text-[10px] shrink-0">
                      +₹{totals.deliveryFee}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="h-6 flex items-baseline gap-1 sm:gap-1.5 pt-0.5 whitespace-nowrap overflow-hidden tabular-nums shrink-0">
              <span className="font-display text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                ₹{totalWithExtras}
              </span>
              {totals.originalTotal > totalWithExtras && (
                <span className="text-[10px] sm:text-xs opacity-50 line-through">
                  ₹{totals.originalTotal}
                </span>
              )}
              {discountPercent > 0 && (
                <span className="text-[10px] sm:text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  {discountPercent}% off
                </span>
              )}
            </div>
          </Link>
        </div>

        {showOrderNow && (
          <Link to={destLink} className="block px-2 pb-2 sm:px-2.5 sm:pb-2.5 pt-0 shrink-0">
            <span className="h-7 sm:h-8 w-full theme-cta-btn font-extrabold text-[11px] sm:text-xs rounded-lg sm:rounded-xl shadow-2xs flex items-center justify-center whitespace-nowrap cursor-pointer">
              {t('orderNow')}
            </span>
          </Link>
        )}
      </div>

      {/* Fixed-height dot slot so single-slide and multi-slide cards keep uniform row height */}
      <div className="h-4 flex items-center justify-center shrink-0">
        <CardPaginationDots
          total={slides.length}
          activeIndex={slideIndex}
          onSelect={setSlideIndex}
          className="py-0"
        />
      </div>
    </div>
  );
}

function StoreProductGrid({
  products,
  wishlist,
  onToggleWishlist,
  defaultDeliveryDays,
  showOrderNow = true,
  showActionControls = true,
  t,
}: StoreProductGridProps) {
  const containerClass =
    products.length === 1
      ? 'flex justify-center'
      : products.length === 2
      ? 'grid grid-cols-2 max-w-xl sm:max-w-2xl mx-auto gap-2 sm:gap-4 lg:gap-5 w-full'
      : products.length === 3
      ? 'grid grid-cols-2 md:grid-cols-3 max-w-4xl mx-auto gap-2 sm:gap-4 lg:gap-5 w-full'
      : 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4 lg:gap-5 w-full';

  return (
    <div className={containerClass}>
      {products.map((product, idx) => (
        <div
          key={product.id}
          className={
            products.length === 1
              ? 'w-full max-w-xs sm:max-w-sm'
              : 'w-full h-full flex flex-col'
          }
        >
          <StoreProductCard
            product={product}
            index={idx}
            isSavedInWishlist={Boolean(wishlist[product.id])}
            onToggleWishlist={onToggleWishlist}
            defaultDeliveryDays={defaultDeliveryDays}
            showOrderNow={showOrderNow}
            showActionControls={showActionControls}
            t={t}
          />
        </div>
      ))}
    </div>
  );
}
