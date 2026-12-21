import { useNavigate, Link } from 'react-router-dom';
import { useState, useEffect, useCallback, useMemo } from 'react';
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
  mapCategoryFromDb,
  mapLiveConfigFromDb,
  mapLiveItemFromDb,
  mapProductFromDb,
} from '../firebase';
import { Product } from '../data/mockProducts';
import { type CategoryItem } from '../utils/categoryArt';
import LiveShowcaseSection from './LiveShowcaseSection';
import {
  getCatalogProducts,
  getCategoryItems,
  mergeRemoteCatalogProducts,
  mergeRemoteCategoryItems,
  syncDeletedCategoryIds,
  syncDeletedProductIds,
  catalogProductToLiveItem,
  getPromoterShareLink,
  getLocalOrders,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  safeJsonParse,
  getLiveConfig,
  saveLiveConfig,
  getLiveItems,
  isLiveConfigCurrentlyActive,
  mergeRemoteLiveItems,
  syncDeletedLiveItemIds,
  type LiveSaleConfig,
  type LiveSaleItem,
  type StorePaymentSettings,
} from '../utils/storeSync';
import { ThemeSwitcher } from '../context/ThemeContext';
import { useLanguage, LanguageSelector } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

export default function AccountDashboard() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const {
    user,
    authReady,
    profile,
    myOrders,
    myOrdersCount,
    myPromoter,
    myPromoterSales,
    signingIn,
    signInWithGoogle,
    logout,
    updateUserProfile,
    refreshMyOrders,
  } = useAuth();

  const [activeModal, setActiveModal] = useState<string | null>(null);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [savedProducts, setSavedProducts] = useState<Product[]>([]);
  const [loginError, setLoginError] = useState('');
  const [copiedPromLink, setCopiedPromLink] = useState(false);
  const [liveConfig, setLiveConfig] = useState<LiveSaleConfig>(() => getLiveConfig());
  const [liveItems, setLiveItems] = useState<LiveSaleItem[]>(() => getLiveItems());
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(false);
  const [showProfileLiveTab, setShowProfileLiveTab] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const wishlistKey = user ? `amal_wishlist_${user.uid}` : '';
  const cleanStoreBase = 'https://amalcoolguard.in';
  const promoterPortalDisplayUrl = `amalcoolguard.in/promoter`;

  const hiddenCategoryNames = useMemo(
    () =>
      new Set(
        categoryItems
          .filter(c => c.visible === false)
          .map(c => c.name.trim().toLowerCase())
      ),
    [categoryItems]
  );

  const loadWishlistData = useCallback(() => {
    if (!wishlistKey) {
      setWishlistCount(0);
      setSavedProducts([]);
      return;
    }
    const savedIds: string[] = safeJsonParse<string[]>(localStorage.getItem(wishlistKey), []);
    const catalog = getCatalogProducts();
    const items = catalog.filter(
      p =>
        savedIds.includes(p.id) &&
        p.visible !== false &&
        !hiddenCategoryNames.has((p.category || '').trim().toLowerCase())
    );
    setWishlistCount(items.length);
    setSavedProducts(items);
  }, [wishlistKey, hiddenCategoryNames]);

  useEffect(() => {
    loadWishlistData();
  }, [loadWishlistData]);

  useEffect(() => {
    if (authReady && user) {
      refreshMyOrders();
    }
  }, [authReady, user, refreshMyOrders]);

  useEffect(() => {
    let isMounted = true;
    let categoriesInitConfirmed = localStorage.getItem('amal_categories_initialized') === 'true';
    let catalogInitConfirmed = localStorage.getItem('amal_catalog_initialized') === 'true';

    const syncLocal = () => {
      if (!isMounted) return;
      setLiveConfig(getLiveConfig());
      setLiveItems(getLiveItems());
      setCatalogProducts(getCatalogProducts());
      setCategoryItems(getCategoryItems());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted && localStorage.getItem('amal_payment_settings')) {
        setRemoteReady(true);
      }
    }, 4500);

    const paymentDocRef = doc(db, 'settings', 'payment');

    const loadInitialLive = async () => {
      try {
        const [
          cfgSnap,
          itemsSnap,
          catSettingsSnap,
          catalogMetaSnap,
          catsSnap,
          prodsSnap,
          paySnap,
        ] = await Promise.all([
          getDoc(doc(db, 'settings', 'live')),
          getDocs(collection(db, 'live_items')),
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
          getDocFromServer(paymentDocRef).catch(() => getDoc(paymentDocRef)),
        ]);
        if (!isMounted) return;
        if (cfgSnap.exists()) {
          const d = cfgSnap.data();
          if (Array.isArray(d?.deletedLiveIds)) syncDeletedLiveItemIds(d.deletedLiveIds);
          setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(d), false));
        }
        setLiveItems(
          mergeRemoteLiveItems(itemsSnap.docs.map(d => mapLiveItemFromDb(d.data(), d.id)))
        );
        if (catSettingsSnap.exists()) {
          const cData = catSettingsSnap.data();
          if (cData?.initialized) categoriesInitConfirmed = true;
          if (Array.isArray(cData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(cData.deletedCategoryIds);
          }
        }
        if (catalogMetaSnap.exists()) {
          const mData = catalogMetaSnap.data();
          if (mData?.initialized) catalogInitConfirmed = true;
          if (Array.isArray(mData?.deletedIds)) {
            syncDeletedProductIds(mData.deletedIds);
          }
        }
        setCategoryItems(
          mergeRemoteCategoryItems(
            catsSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id)),
            { authoritative: categoriesInitConfirmed }
          )
        );
        setCatalogProducts(
          mergeRemoteCatalogProducts(
            prodsSnap.docs.map(d => mapProductFromDb(d.data(), d.id)),
            { authoritative: catalogInitConfirmed }
          )
        );
        if (paySnap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(paySnap.data() as Partial<StorePaymentSettings>));
          markRemotePaymentSettingsConfirmed();
        }
      } catch {
        // ignore
      } finally {
        if (isMounted && (hasConfirmedRemotePaymentSettings() || localStorage.getItem('amal_payment_settings'))) {
          setRemoteReady(true);
        }
      }
    };
    loadInitialLive();

    const unsubCfg = onSnapshot(doc(db, 'settings', 'live'), snap => {
      if (!isMounted || !snap.exists()) return;
      const d = snap.data();
      if (Array.isArray(d?.deletedLiveIds)) syncDeletedLiveItemIds(d.deletedLiveIds);
      setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(d), false));
      setLiveItems(getLiveItems());
    });
    const unsubItems = onSnapshot(collection(db, 'live_items'), snap => {
      if (!isMounted) return;
      setLiveItems(mergeRemoteLiveItems(snap.docs.map(d => mapLiveItemFromDb(d.data(), d.id))));
    });
    const unsubCats = onSnapshot(collection(db, 'categories'), snap => {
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
    });
    const unsubProducts = onSnapshot(collection(db, 'products'), snap => {
      if (!isMounted) return;
      const isInit =
        catalogInitConfirmed || localStorage.getItem('amal_catalog_initialized') === 'true';
      setCatalogProducts(
        mergeRemoteCatalogProducts(
          snap.docs.map(d => mapProductFromDb(d.data(), d.id)),
          { authoritative: !snap.metadata.fromCache && isInit }
        )
      );
    });
    const unsubPayment = onSnapshot(paymentDocRef, snap => {
      if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
      setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
      setRemoteReady(true);
    });

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubCfg();
      unsubItems();
      unsubCats();
      unsubProducts();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  useEffect(() => {
    if (!liveConfig.active) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveConfig.active]);

  const hiddenProductIdSet = useMemo(
    () => new Set(catalogProducts.filter(p => p.visible === false).map(p => p.id)),
    [catalogProducts]
  );

  const sessionLiveActive = isLiveConfigCurrentlyActive(liveConfig, nowMs);
  const catalogLiveItems = catalogProducts
    .filter(
      p =>
        p.visible !== false &&
        p.isLive &&
        !hiddenCategoryNames.has((p.category || '').trim().toLowerCase())
    )
    .map(catalogProductToLiveItem);
  const combinedLiveItems = [
    ...catalogLiveItems,
    ...(sessionLiveActive
      ? liveItems.filter(
          i =>
            i.visible !== false &&
            !hiddenCategoryNames.has((i.category || '').trim().toLowerCase()) &&
            (!i.linkedProductId || !hiddenProductIdSet.has(i.linkedProductId))
        )
      : []),
  ];
  const hasAnyLive = sessionLiveActive || catalogLiveItems.length > 0;

  const removeFromWishlist = (productId: string) => {
    if (!wishlistKey) return;
    const savedIds: string[] = safeJsonParse<string[]>(localStorage.getItem(wishlistKey), []);
    const updated = savedIds.filter(id => id !== productId);
    localStorage.setItem(wishlistKey, JSON.stringify(updated));
    setWishlistCount(updated.length);
    setSavedProducts(prev => prev.filter(p => p.id !== productId));
  };

  const handleItemClick = (label: string) => {
    if (label === 'Orders') {
      navigate('/orders');
    } else {
      loadWishlistData();
      setActiveModal(label);
    }
  };

  const handleQuickLogin = async () => {
    setLoginError('');
    const res = await signInWithGoogle();
    if (res.error) setLoginError(res.error);
  };

  const savedSettings = paymentSettings;
  const whatsappNum = savedSettings.whatsappNumber || '6238113451';
  const isOrdersBlocked = Boolean(savedSettings.blockAccountOrders);
  const showLiveOffers =
    savedSettings.enableStorefrontButtons !== false &&
    savedSettings.enableLiveShowcase !== false;
  const showOrderNowButton =
    savedSettings.enableStorefrontButtons !== false &&
    savedSettings.enableOrderNowButton !== false;

  useEffect(() => {
    if (
      (activeModal === 'Wishlist' && savedSettings.blockAccountWishlist) ||
      (activeModal === 'Coupons' && savedSettings.blockAccountCoupons) ||
      (activeModal === 'Help Center' && savedSettings.blockAccountHelp)
    ) {
      setActiveModal(null);
    }
  }, [
    activeModal,
    savedSettings.blockAccountWishlist,
    savedSettings.blockAccountCoupons,
    savedSettings.blockAccountHelp,
  ]);

  if (!authReady || !remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-xs font-bold text-[var(--text-muted)]">Loading account...</p>
        </div>
      </div>
    );
  }

  // Optional Profile Sign-In: shopping & checkout never require login
  if (!user) {
    return (
      <div className="theme-page min-h-screen pb-24 pt-5 px-4">
        <div className="max-w-xl mx-auto">
          <div className="mb-5 flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-extrabold text-[var(--text-primary)]">{t('myAccount')}</h1>
              <p className="text-xs text-[var(--text-muted)]">
                Optional account — shopping &amp; ordering work without login
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <ThemeSwitcher compact />
              <LanguageSelector />
            </div>
          </div>

          <div className="theme-card p-6 rounded-2xl shadow-sm border text-center space-y-4">
            <div className="w-14 h-14 theme-accent-soft border text-2xl rounded-2xl flex items-center justify-center mx-auto">
              🛍️
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-[var(--text-primary)]">
                Shop &amp; Order Without Login
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">
                No login is required to browse products, place orders, or track your deliveries. Sign in only if you want to save your address and sync orders across devices.
              </p>
            </div>

            <div className={`grid grid-cols-1 ${!isOrdersBlocked ? 'sm:grid-cols-2' : ''} gap-2.5`}>
              <Link
                to="/"
                className="theme-cta-btn h-11 font-bold px-4 rounded-xl shadow-xs transition flex items-center justify-center text-xs sm:text-sm"
              >
                Browse &amp; Order Now →
              </Link>
              {!isOrdersBlocked && (
                <Link
                  to="/orders"
                  className="theme-alt h-11 border font-bold px-4 rounded-xl transition flex items-center justify-center text-xs sm:text-sm hover:opacity-90"
                >
                  📦 Track Guest Orders
                </Link>
              )}
            </div>

            {savedSettings.enableLoginButton !== false && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Optional Account Sync
                </p>
                <button
                  type="button"
                  onClick={handleQuickLogin}
                  disabled={signingIn}
                  className="w-full h-11 theme-accent-soft border hover:opacity-90 font-bold px-4 rounded-xl transition flex items-center justify-center gap-2 text-xs sm:text-sm disabled:opacity-60 cursor-pointer"
                >
                  <span>
                    {signingIn ? 'Signing in...' : 'Continue with Google / Gmail (Optional)'}
                  </span>
                </button>

                {loginError && (
                  <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 p-2.5 rounded-xl">
                    {loginError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="w-full h-10 theme-alt border font-bold rounded-xl text-xs transition cursor-pointer hover:opacity-90"
                >
                  Open Sign-In Options
                </button>
              </div>
            )}
          </div>

          {/* Guest Active Shipment & Tracking Preview in Profile */}
          {!isOrdersBlocked && (() => {
            const guestActiveOrders = getLocalOrders().filter(
              o =>
                o.status?.toLowerCase() !== 'cancelled' &&
                o.status?.toLowerCase() !== 'rejected' &&
                (o.trackingId || o.status?.toLowerCase() === 'confirmed')
            );
            if (guestActiveOrders.length === 0) return null;
            return (
              <div className="mt-4 theme-card p-4 rounded-2xl border space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[var(--text-primary)] flex items-center gap-1.5">
                    <span>🚚</span> Active Shipment &amp; AWB Tracking
                  </span>
                  <Link to="/orders" className="text-[11px] font-bold theme-accent-text hover:underline">
                    View All →
                  </Link>
                </div>
                {guestActiveOrders.slice(0, 2).map(ord => (
                  <div
                    key={ord.orderId || ord.id}
                    className="theme-alt p-2.5 rounded-xl border text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">
                        #{ord.orderId || ord.id} • {ord.productName || 'Order'}
                      </span>
                      <span className="text-[10px] font-extrabold bg-sky-600 text-white px-2 py-0.5 rounded-full shrink-0">
                        {ord.shipmentStatus || (ord.deliveryStatus === 'delivered' ? 'Delivered' : 'Booked')}
                      </span>
                    </div>
                    {ord.trackingId && (
                      <p className="text-[11px] font-mono font-bold text-blue-700">
                        {ord.courierName || 'Courier'} • AWB: {ord.trackingId}
                      </p>
                    )}
                    {ord.currentLocation && (
                      <p className="text-[10.5px] text-emerald-700 font-semibold">
                        📍 {ord.currentLocation}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            );
          })()}

          {/* Clean Promoter Page Link ONLY */}
          <div className="mt-4">
            <Link
              to="/promoter"
              className="flex items-center justify-between p-4 bg-purple-50 rounded-xl border border-purple-200 transition hover:bg-purple-100"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xl shrink-0">🤝</span>
                <div className="min-w-0">
                  <p className="font-extrabold text-xs text-purple-900">Promoter Link</p>
                  <p className="text-[11px] font-mono text-purple-700 truncate">{promoterPortalDisplayUrl}</p>
                </div>
              </div>
              <span className="text-purple-700 font-bold shrink-0">›</span>
            </Link>
          </div>

          {/* Lower Profile Section: Live Option & Active Live Offers */}
          {showLiveOffers && hasAnyLive && (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={() => setShowProfileLiveTab(prev => !prev)}
                className="theme-card w-full flex items-center justify-between p-4 rounded-2xl border border-rose-500/30 shadow-xs hover:opacity-95 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase px-2 py-0.5 rounded bg-rose-600 text-white">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                    {liveConfig.headerLabel || 'LIVE'}
                  </span>
                  <div className="text-left">
                    <p className="font-extrabold text-xs text-[var(--text-primary)]">Live Offers &amp; Sale Deals</p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {combinedLiveItems.length} Live items
                      {sessionLiveActive && liveConfig.defaultDiscountPercent
                        ? ` • ${liveConfig.defaultDiscountPercent}% Offer`
                        : ''}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-rose-500">
                  {showProfileLiveTab ? 'Hide ▴' : 'View Live ▾'}
                </span>
              </button>

              {showProfileLiveTab && (
                <LiveShowcaseSection
                  config={liveConfig}
                  items={combinedLiveItems}
                  variant="profile"
                  showOrderNow={showOrderNowButton}
                />
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const confirmedCount = myOrders.filter(
    o => o.status?.toLowerCase() === 'confirmed' || o.status?.toLowerCase() === 'approved'
  ).length;
  const pendingCount = myOrders.filter(
    o => !o.status || o.status === 'pending' || o.status === 'pending_verification'
  ).length;
  const shippedOrdersCount = myOrders.filter(
    o => o.deliveryStatus === 'shipped'
  ).length;
  const deliveredOrdersCount = myOrders.filter(
    o => o.deliveryStatus === 'delivered'
  ).length;
  const latestActiveOrder = myOrders.find(
    o => o.status?.toLowerCase() !== 'cancelled' && o.status?.toLowerCase() !== 'rejected'
  );

  const myPromoterShareUrl = myPromoter ? getPromoterShareLink(myPromoter.id, cleanStoreBase) : '';
  const promConfirmedOrders = myPromoterSales.filter(o => o.status === 'confirmed');
  const promConfirmedSales = promConfirmedOrders.length;
  const promShippedSales = myPromoterSales.filter(o => o.deliveryStatus === 'shipped').length;
  const promDeliveredSales = myPromoterSales.filter(o => o.deliveryStatus === 'delivered').length;
  const promRate = myPromoter?.commissionPerSale || 100;
  const promEarned = promConfirmedOrders.reduce(
    (sum, s) => sum + (typeof s.commission === 'number' && !Number.isNaN(s.commission) ? s.commission : promRate),
    0
  );

  const allShortcuts = [
    {
      label: 'Orders',
      icon: '📦',
      badge: `${myOrdersCount} ${myOrdersCount === 1 ? 'Order' : 'Orders'}`,
      blocked: !!savedSettings.blockAccountOrders,
    },
    {
      label: 'Wishlist',
      icon: '❤️',
      badge: wishlistCount > 0 ? `${wishlistCount} Saved` : '0 Saved',
      blocked: !!savedSettings.blockAccountWishlist,
    },
    { label: 'Coupons', icon: '🎁', badge: '2 Active', blocked: !!savedSettings.blockAccountCoupons },
    { label: 'Help Center', icon: '🎧', badge: 'WhatsApp', blocked: !!savedSettings.blockAccountHelp },
  ];

  const activeShortcuts = allShortcuts.filter(item => !item.blocked);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-gray-100 pb-24 pt-5">
      <div className="w-full max-w-3xl lg:max-w-4xl mx-auto">
      {/* Header */}
      <div className="px-4 mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-extrabold text-gray-900 mb-0.5 truncate">{t('myAccount')}</h1>
          <p className="text-xs text-gray-500 truncate">
            {user.email}
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <ThemeSwitcher compact />
          <LanguageSelector />
          <button
            onClick={() => logout()}
            className="h-9 bg-red-50 text-red-600 border border-red-200 text-xs font-bold px-3 rounded-lg shadow-xs hover:bg-red-100 transition whitespace-nowrap"
          >
            {t('logout')}
          </button>
        </div>
      </div>

      {/* Verified Gmail User Profile Summary Card */}
      <div className="mx-4 mb-4 bg-white p-4 rounded-2xl shadow-sm border border-blue-100 space-y-3">
        <div className="flex items-center gap-3">
          {profile?.photoURL || user.photoURL ? (
            <img
              src={profile?.photoURL || user.photoURL || ''}
              alt={profile?.name || user.displayName || 'Profile'}
              className="w-14 h-14 rounded-full border-2 border-blue-200 object-cover shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-blue-600 text-white font-black text-xl flex items-center justify-center shrink-0">
              {(user.email || 'U').charAt(0).toUpperCase()}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h2 className="font-black text-base text-gray-900 truncate">
              {profile?.name || user.displayName || 'Customer'}
            </h2>
            <p className="text-xs font-bold text-blue-700 truncate">✉️ {user.email}</p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {profile?.mobile ? `📱 ${profile.mobile}` : '📱 Mobile not saved yet'}
            </p>
          </div>
        </div>

        {/* Exact Order Count Stats for this Gmail */}
        {!isOrdersBlocked && (
          <div className="grid grid-cols-3 gap-2 pt-2 border-t text-center">
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="bg-blue-50 hover:bg-blue-100 p-2 rounded-xl border border-blue-100 transition cursor-pointer"
            >
              <p className="text-[10px] font-bold text-blue-700 uppercase">Total Orders</p>
              <p className="text-base font-black text-blue-900">{myOrdersCount}</p>
            </button>
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="bg-amber-50 hover:bg-amber-100 p-2 rounded-xl border border-amber-100 transition cursor-pointer"
            >
              <p className="text-[10px] font-bold text-amber-700 uppercase">Pending</p>
              <p className="text-base font-black text-amber-900">{pendingCount}</p>
            </button>
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="bg-emerald-50 hover:bg-emerald-100 p-2 rounded-xl border border-emerald-100 transition cursor-pointer"
            >
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Approved</p>
              <p className="text-base font-black text-emerald-900">{confirmedCount}</p>
            </button>
          </div>
        )}

        {/* Live Courier & Delivery Section inside Customer Profile */}
        {!isOrdersBlocked && myOrders.length > 0 && (
          <div className="w-full bg-sky-50 border border-sky-200 p-3 rounded-xl space-y-2">
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="w-full text-left flex items-center justify-between gap-2 flex-wrap cursor-pointer"
            >
              <span className="text-[10px] font-extrabold text-sky-900 uppercase tracking-wider flex items-center gap-1">
                <span>🚚</span> Delivery &amp; Live AWB Tracking
              </span>
              {latestActiveOrder?.shipmentStatus ? (
                <span className="text-[10px] font-black bg-sky-600 text-white px-2 py-0.5 rounded-full">
                  {latestActiveOrder.shipmentStatus}
                </span>
              ) : latestActiveOrder?.deliveryStatus === 'delivered' ? (
                <span className="text-[10px] font-black bg-emerald-600 text-white px-2 py-0.5 rounded-full">
                  📦 Delivered
                </span>
              ) : latestActiveOrder?.deliveryStatus === 'shipped' ? (
                <span className="text-[10px] font-black bg-sky-600 text-white px-2 py-0.5 rounded-full">
                  🚚 Courier Dispatched
                </span>
              ) : (
                <span className="text-[10px] font-bold bg-white text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full">
                  ⏳ Processing
                </span>
              )}
            </button>

            {myOrders
              .filter(
                o =>
                  o.status?.toLowerCase() !== 'cancelled' &&
                  o.status?.toLowerCase() !== 'rejected' &&
                  (o.trackingId || o.status?.toLowerCase() === 'confirmed')
              )
              .slice(0, 2)
              .map(ord => (
                <div
                  key={ord.orderId || ord.id}
                  className="bg-white border border-sky-200 rounded-lg p-2.5 text-[11px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900 truncate">
                      #{ord.orderId || ord.id} • {ord.productName || 'Coolguard Product'}
                    </span>
                    <span className="text-[10px] font-bold text-sky-700 shrink-0">
                      {ord.courierName || 'Assigned Courier'}
                    </span>
                  </div>
                  {ord.trackingId && (
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono font-black text-blue-700">
                        AWB: {ord.trackingId}
                      </span>
                      {ord.trackingUrl && (
                        <a
                          href={ord.trackingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] font-extrabold text-blue-600 underline"
                        >
                          Live Courier Link ↗
                        </a>
                      )}
                    </div>
                  )}
                  {ord.currentLocation && (
                    <p className="text-[10px] font-semibold text-emerald-800">
                      📍 {ord.currentLocation}
                    </p>
                  )}
                </div>
              ))}

            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="w-full flex items-center justify-between text-[11px] text-sky-900 font-bold gap-2 flex-wrap pt-0.5 cursor-pointer"
            >
              <span>🚚 Courier Sent: {shippedOrdersCount}</span>
              <span>📦 Delivered: {deliveredOrdersCount}</span>
              <span className="text-blue-700 underline ml-auto">Track All Orders →</span>
            </button>
          </div>
        )}
      </div>

      {/* PROMOTER SECTION INSIDE PROFILE:
          ONLY shown if THIS logged-in Gmail has registered as a Promoter! */}
      {myPromoter && (
        <div className="mx-4 mb-4 bg-white p-4 rounded-2xl shadow-sm border border-purple-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-extrabold text-purple-700 uppercase tracking-wider block">
                🤝 My Promoter Link & Live Sales
              </span>
              <h3 className="font-black text-sm text-gray-900">
                ID: {myPromoter.id} • {myPromoter.name}
              </h3>
            </div>
            <span className="bg-purple-600 text-white text-[10px] font-black px-2.5 py-1 rounded-full shrink-0">
              ₹{promRate} / Sale
            </span>
          </div>

          <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-200 flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono font-bold text-blue-700 truncate">
              {myPromoterShareUrl}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(myPromoterShareUrl);
                setCopiedPromLink(true);
                setTimeout(() => setCopiedPromLink(false), 2000);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-extrabold px-2.5 py-1.5 rounded-lg shrink-0"
            >
              {copiedPromLink ? '✓ Copied' : '📋 Copy'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="bg-purple-50 p-2 rounded-xl border border-purple-100">
              <p className="text-[10px] font-bold text-purple-700 uppercase">Products Bought</p>
              <p className="text-sm font-black text-purple-900">{myPromoterSales.length}</p>
            </div>
            <div className="bg-emerald-50 p-2 rounded-xl border border-emerald-100">
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Approved</p>
              <p className="text-sm font-black text-emerald-900">{promConfirmedSales}</p>
            </div>
            <div className="bg-amber-50 p-2 rounded-xl border border-amber-100">
              <p className="text-[10px] font-bold text-amber-700 uppercase">Earned</p>
              <p className="text-sm font-black text-amber-900">₹{promEarned}</p>
            </div>
          </div>

          {/* Live Courier & Delivery Progress for Promoter's Referred Orders */}
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="bg-sky-50 p-2 rounded-xl border border-sky-200 flex items-center justify-between px-3">
              <span className="text-[10px] font-bold text-sky-800">🚚 Courier Sent</span>
              <span className="text-sm font-black text-sky-950">{promShippedSales}</span>
            </div>
            <div className="bg-emerald-50 p-2 rounded-xl border border-emerald-200 flex items-center justify-between px-3">
              <span className="text-[10px] font-bold text-emerald-800">📦 Delivered</span>
              <span className="text-sm font-black text-emerald-950">{promDeliveredSales}</span>
            </div>
          </div>

          <Link
            to="/promoter"
            className="block w-full text-center bg-purple-600 hover:bg-purple-700 text-white font-extrabold py-2.5 rounded-xl text-xs shadow transition"
          >
            📊 Open My Promoter Dashboard →
          </Link>
        </div>
      )}

      {activeShortcuts.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 px-4 mb-6">
          {activeShortcuts.map(item => (
            <button
              key={item.label}
              onClick={() => handleItemClick(item.label)}
              className="bg-white p-4 rounded-2xl shadow-sm hover:shadow-md border border-gray-100 flex flex-col justify-between items-start text-left transition active:scale-98 relative group"
            >
              <span className="text-3xl mb-2 group-hover:scale-110 transition">{item.icon}</span>
              <div>
                <span className="font-extrabold text-sm text-gray-900 block">{item.label}</span>
                <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-2.5 py-0.5 rounded-full inline-block mt-1">
                  {item.badge}
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="mx-4 mb-6 p-4 bg-white rounded-2xl text-center text-xs text-gray-500 border">
          No shortcuts active at this time.
        </div>
      )}

      {/* Additional Settings & Customer Support Box */}
      <div className="mx-4 bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
        <h3 className="font-bold text-sm text-gray-800 uppercase tracking-wider">Account Info</h3>
        <div className="space-y-3 text-xs text-gray-700">
          {!savedSettings.blockAccountOrders && (
            <div
              onClick={() => navigate('/orders')}
              className="flex items-center justify-between p-3 bg-gray-50 rounded-xl cursor-pointer hover:bg-blue-50 transition"
            >
              <div className="flex items-center gap-3">
                <span className="text-lg">📦</span>
                <div>
                  <p className="font-bold text-gray-900">
                    My Orders History ({myOrdersCount} {myOrdersCount === 1 ? 'Order' : 'Orders'})
                  </p>
                  <p className="text-[11px] text-gray-500">
                    View, track, cancel or delete orders placed with {user.email}
                  </p>
                </div>
              </div>
              <span className="text-gray-400 font-bold">›</span>
            </div>
          )}

          {!savedSettings.blockAccountWishlist && (
            <div
              onClick={() => {
                loadWishlistData();
                setActiveModal('Wishlist');
              }}
              className="flex items-center justify-between p-3 bg-gray-50 rounded-xl cursor-pointer hover:bg-red-50 transition"
            >
              <div className="flex items-center gap-3">
                <span className="text-lg text-red-500">❤️</span>
                <div>
                  <p className="font-bold text-gray-900">Saved Wishlist ({wishlistCount})</p>
                  <p className="text-[11px] text-gray-500">View items saved for later</p>
                </div>
              </div>
              <span className="text-gray-400 font-bold">›</span>
            </div>
          )}

          {/* Clean Promoter Link ONLY (Routes straight to /promoter) */}
          <Link
            to="/promoter"
            className="flex items-center justify-between p-3 bg-purple-50 rounded-xl cursor-pointer border border-purple-200 transition hover:bg-purple-100"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="text-xl shrink-0">🤝</span>
              <div className="min-w-0">
                <p className="font-extrabold text-purple-900 flex items-center gap-1.5 flex-wrap">
                  <span>{myPromoter ? 'My Promoter Dashboard' : 'Promoter Link'}</span>
                  <span className="bg-purple-600 text-white text-[9.5px] font-black px-2 py-0.5 rounded-full">
                    {myPromoter ? `ID: ${myPromoter.id}` : 'Join & Earn ₹100'}
                  </span>
                </p>
                <p className="text-[11px] font-mono text-purple-700 truncate">
                  {promoterPortalDisplayUrl}
                </p>
              </div>
            </div>
            <span className="text-purple-700 font-bold shrink-0">›</span>
          </Link>
        </div>
      </div>

      {/* Saved Delivery Address Management Section (Scoped to logged-in user UID) */}
      <div className="mx-4 mt-4 bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-base">📍</span>
            <h3 className="font-bold text-sm text-gray-800 uppercase tracking-wider">My Profile & Delivery Address</h3>
          </div>
          <button
            onClick={() => setActiveModal('Address')}
            className="text-xs text-blue-600 font-extrabold hover:underline"
          >
            {profile?.address ? 'Edit ✏️' : '+ Add Address'}
          </button>
        </div>

        {profile?.address ? (
          <div className="bg-gray-50 p-3.5 rounded-xl text-xs space-y-1 border border-gray-100">
            <p className="font-bold text-gray-900">{profile.name}</p>
            {profile.mobile && <p className="text-blue-700 font-bold">📱 {profile.mobile}</p>}
            <p className="text-gray-700 font-medium">{profile.address}</p>
            <p className="text-gray-500 font-semibold">PIN: {profile.pincode || 'N/A'}</p>
          </div>
        ) : (
          <p className="text-xs text-gray-400 italic">
            No delivery address saved for {user.email} yet. Save an address for faster checkout.
          </p>
        )}
      </div>

      {/* Lower Profile Section: "Live" Tab / Option + Active Live Items & Offers */}
      {showLiveOffers && hasAnyLive && (
        <div className="mx-4 mt-4 space-y-3">
          <button
            type="button"
            onClick={() => setShowProfileLiveTab(prev => !prev)}
            className="w-full flex items-center justify-between p-4 bg-white rounded-2xl border border-rose-200 shadow-sm hover:bg-rose-50/40 transition"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase px-2.5 py-1 rounded-md shrink-0 bg-rose-600 text-white">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                <span>{liveConfig.headerLabel || 'LIVE'}</span>
              </span>
              <div className="text-left min-w-0">
                <p className="font-extrabold text-sm text-gray-900 truncate">
                  Live Offers &amp; Percentage Deals
                </p>
                <p className="text-[11px] text-gray-500 truncate">
                  {combinedLiveItems.length} active live deals
                  {sessionLiveActive && liveConfig.defaultDiscountPercent
                    ? ` • ${liveConfig.defaultDiscountPercent}% Off`
                    : ''}
                </p>
              </div>
            </div>
            <span className="text-xs font-extrabold text-rose-700 shrink-0 whitespace-nowrap">
              {showProfileLiveTab ? 'Hide ▴' : 'Open Live ▾'}
            </span>
          </button>

          {showProfileLiveTab && (
            <LiveShowcaseSection
              config={liveConfig}
              items={combinedLiveItems}
              variant="profile"
              showOrderNow={showOrderNowButton}
            />
          )}
        </div>
      )}

      {/* Info & Wishlist Modals */}
      {activeModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-[200] p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150 text-center max-h-[85vh] overflow-y-auto">
            {activeModal === 'Wishlist' && (
              <div className="text-left space-y-3">
                <div className="flex justify-between items-center border-b pb-2">
                  <h3 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                    <span className="text-red-500">❤️</span> My Saved Wishlist ({savedProducts.length})
                  </h3>
                  <button onClick={() => setActiveModal(null)} className="text-gray-400 font-bold text-xl">✕</button>
                </div>

                {savedProducts.length === 0 ? (
                  <div className="py-8 text-center text-gray-500 space-y-2">
                    <span className="text-4xl block mb-2">♡</span>
                    <p className="font-bold text-sm text-gray-800">Your Wishlist is Empty</p>
                    <p className="text-xs text-gray-500">Explore products on homepage and tap the ❤️ icon to save items here.</p>
                    <button
                      onClick={() => {
                        setActiveModal(null);
                        navigate('/');
                      }}
                      className="bg-blue-600 text-white font-bold text-xs px-5 py-2.5 rounded-full mt-2 inline-block shadow"
                    >
                      Browse Products
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 py-2">
                    {savedProducts.map(p => (
                      <div key={p.id} className="p-3 bg-gray-50 rounded-2xl border border-gray-100 flex items-center gap-3">
                        <img src={p.imageUrl} alt={p.name} className="w-14 h-14 object-cover rounded-xl flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-xs text-gray-900 truncate">{p.name}</p>
                          <p className="text-xs font-extrabold text-blue-700">₹{p.discountPrice || p.price}</p>
                          <div className="flex gap-2 mt-2">
                            {showOrderNowButton && (
                              <Link
                                to={`/product/${p.id}`}
                                onClick={() => setActiveModal(null)}
                                className="bg-orange-500 text-white font-bold text-[10px] px-3 py-1 rounded-lg"
                              >
                                Order Now
                              </Link>
                            )}
                            <button
                              onClick={() => removeFromWishlist(p.id)}
                              className="text-red-600 font-bold text-[10px] underline"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeModal === 'Coupons' && (
              <>
                <span className="text-4xl">🎁</span>
                <h3 className="text-xl font-extrabold text-gray-900">Active Coupons</h3>
                <div className="bg-blue-50 p-4 rounded-2xl text-left border border-blue-200 space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-extrabold text-blue-900 bg-white px-2 py-1 rounded border">COOL20</span>
                    <span className="text-green-700 font-bold">₹500 OFF</span>
                  </div>
                  <p className="text-gray-600">Valid on Amal Heat-Reflective Overcoats & Vests.</p>
                </div>
              </>
            )}

            {activeModal === 'Address' && (
              <div className="text-left space-y-3">
                <div className="flex justify-between items-center border-b pb-2">
                  <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                    <span>📍</span> Manage Profile & Address
                  </h3>
                  <button onClick={() => setActiveModal(null)} className="text-gray-400 font-bold text-xl">✕</button>
                </div>

                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const target = e.target as any;
                    await updateUserProfile({
                      name: target.fullName.value.trim(),
                      mobile: target.mobile.value.trim(),
                      address: target.address.value.trim(),
                      pincode: target.pincode.value.trim(),
                    });
                    setActiveModal(null);
                  }}
                  className="space-y-3 text-xs"
                >
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Full Name *</label>
                    <input
                      type="text"
                      name="fullName"
                      defaultValue={profile?.name || user.displayName || ''}
                      required
                      className="w-full p-2.5 border rounded-xl font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Mobile Number *</label>
                    <input
                      type="tel"
                      name="mobile"
                      defaultValue={profile?.mobile || ''}
                      required
                      placeholder="10-digit WhatsApp / Mobile number"
                      className="w-full p-2.5 border rounded-xl font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">House / Shop / Delivery Address *</label>
                    <textarea
                      name="address"
                      defaultValue={profile?.address || ''}
                      required
                      placeholder="e.g. Vengakkal House, Near Town Hall, Kozhikode, Kerala"
                      className="w-full p-2.5 border rounded-xl font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                      rows={3}
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Pincode *</label>
                    <input
                      type="text"
                      name="pincode"
                      defaultValue={profile?.pincode || ''}
                      required
                      placeholder="6-digit Pincode"
                      className="w-full p-2.5 border rounded-xl font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-xs transition"
                  >
                    Save Profile & Address
                  </button>
                </form>
              </div>
            )}

            {activeModal === 'Help Center' && (
              <>
                <span className="text-4xl">🎧</span>
                <h3 className="text-xl font-extrabold text-gray-900">Help Center</h3>
                <p className="text-xs text-gray-600">
                  {savedSettings.enableWhatsAppWidget !== false
                    ? 'Need help with your order? Contact us on WhatsApp or Call.'
                    : 'Support helpline is available inside your account orders history.'}
                </p>
                {savedSettings.enableWhatsAppWidget !== false && (
                  <a
                    href={`https://wa.me/91${whatsappNum}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block w-full bg-green-600 text-white font-extrabold py-3 rounded-xl text-xs shadow"
                  >
                    Open WhatsApp Helpline
                  </a>
                )}
              </>
            )}

            <button
              onClick={() => setActiveModal(null)}
              className="w-full h-10 bg-gray-200 text-gray-800 font-bold rounded-xl text-xs mt-2"
            >
              Close
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
