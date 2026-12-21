import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  handleFirestoreError,
  mapCategoryFromDb,
  mapLiveConfigFromDb,
  mapLiveItemFromDb,
  mapProductFromDb,
  OperationType,
} from '../firebase';
import { type Product } from '../data/mockProducts';
import { type CategoryItem, getCategoryAutoImage } from '../utils/categoryArt';
import {
  type LiveBoxTheme,
  type LiveSaleConfig,
  type LiveSaleItem,
  type StorePaymentSettings,
  catalogProductToLiveItem,
  formatRemainingLiveTime,
  getCatalogProducts,
  getCategoryItems,
  getLiveConfig,
  getLiveItems,
  getPaymentSettings,
  getYoutubeEmbedUrl,
  hasConfirmedRemotePaymentSettings,
  isLiveConfigCurrentlyActive,
  markRemotePaymentSettingsConfirmed,
  mergeRemoteCatalogProducts,
  mergeRemoteCategoryItems,
  mergeRemoteLiveItems,
  mergeRemotePaymentSettings,
  saveLiveConfig,
  shouldSkipRemotePaymentSnapshot,
  syncDeletedCategoryIds,
  syncDeletedLiveItemIds,
  syncDeletedProductIds,
} from '../utils/storeSync';
import { useLanguage, LanguageSelector } from '../context/LanguageContext';
import { ThemeSwitcher } from '../context/ThemeContext';
import { CardPaginationDots, MultiSlideCardMedia } from './MultiSlideCardMedia';

const BOX_THEME_STYLES: Record<LiveBoxTheme, string> = {
  crimson: 'from-rose-700 to-red-800 border-rose-500/40 text-white',
  amber: 'from-amber-400 to-yellow-400 border-amber-500 text-slate-950',
  blue: 'from-blue-700 to-indigo-800 border-blue-500/40 text-white',
  emerald: 'from-emerald-700 to-teal-800 border-emerald-500/40 text-white',
};

function LiveGridCard({
  item,
  index,
  headerLabel,
  sectionBadge,
  isPlayingVideo,
  showOrderNow = true,
  onToggleVideo,
}: {
  item: LiveSaleItem;
  index: number;
  headerLabel: string;
  sectionBadge?: string;
  isPlayingVideo: boolean;
  showOrderNow?: boolean;
  onToggleVideo: () => void;
}) {
  const [slideIndex, setSlideIndex] = useState(0);
  const fallbackImg = getCategoryAutoImage(item.category || 'Coats');
  const slides =
    item.images && item.images.length > 0 ? item.images.filter(Boolean) : [fallbackImg];
  const hasVideos = (item.videos || []).length > 0;
  const firstVideo = item.videos?.[0] || '';
  const ytEmbed = hasVideos ? getYoutubeEmbedUrl(firstVideo) : null;
  const destLink =
    item.isCatalogProduct && item.linkedProductId
      ? `/product/${item.linkedProductId}`
      : `/product/live_${item.id}`;

  const videoNode =
    isPlayingVideo && hasVideos ? (
      ytEmbed ? (
        <iframe
          src={`${ytEmbed}?autoplay=1`}
          title={item.title}
          allow="autoplay; encrypted-media"
          allowFullScreen
          className="w-full h-full border-0"
        />
      ) : (
        <video
          src={firstVideo}
          controls
          autoPlay
          playsInline
          className="w-full h-full object-cover object-center bg-black"
        />
      )
    ) : undefined;

  return (
    <div className="flex flex-col">
      <div className="theme-card rounded-2xl border overflow-hidden shadow-2xs hover:shadow-md transition flex-1 flex flex-col justify-between group">
        <div>
          <MultiSlideCardMedia
            images={slides}
            alt={item.title}
            linkTo={destLink}
            fallbackImage={fallbackImg}
            aspectClass="aspect-[4/5] sm:aspect-square"
            autoScrollMs={4500}
            staggerDelayMs={(index % 5) * 650}
            activeIndex={slideIndex}
            onIndexChange={setSlideIndex}
            paused={isPlayingVideo}
            videoNode={videoNode}
          >
            {item.discountPercent > 0 && (
              <span className="absolute top-2.5 left-2.5 bg-rose-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs tabular-nums pointer-events-none z-10">
                {item.discountPercent}% OFF
              </span>
            )}

            {hasVideos && (
              <button
                type="button"
                onClick={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleVideo();
                }}
                className="absolute bottom-2.5 right-2.5 bg-slate-900/90 hover:bg-black text-white text-[10px] font-extrabold px-2 py-1 rounded-lg shadow flex items-center gap-1 z-10 cursor-pointer"
              >
                <span>{isPlayingVideo ? '✕ Photo' : '▶ Video'}</span>
              </button>
            )}

            {slides.length > 1 && !isPlayingVideo && (
              <span className="absolute bottom-2.5 left-2.5 bg-black/75 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md border border-white/15 tabular-nums pointer-events-none z-10">
                {slideIndex + 1}/{slides.length}
              </span>
            )}
          </MultiSlideCardMedia>

          <Link to={destLink} className="block p-3 space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-bold text-rose-500 truncate">
              <span className="uppercase shrink-0">{headerLabel || 'LIVE'}</span>
              {(sectionBadge || item.modelName) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="theme-accent-text truncate">
                    {sectionBadge || item.modelName}
                  </span>
                </>
              )}
            </div>

            <h3 className="font-bold text-xs sm:text-sm text-[var(--text-primary)] leading-snug line-clamp-2 min-h-[2.2rem]">
              {item.title}
            </h3>

            <div className="flex items-baseline gap-1.5 pt-0.5 flex-wrap tabular-nums">
              <span className="text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                ₹{item.offerPrice}
              </span>
              {item.originalPrice > item.offerPrice && (
                <span className="text-[11px] text-[var(--text-muted)] line-through">
                  ₹{item.originalPrice}
                </span>
              )}
              {item.offerAmount > 0 && (
                <span className="text-[10px] font-extrabold text-emerald-600">
                  Save ₹{item.offerAmount}
                </span>
              )}
            </div>
          </Link>
        </div>

        {showOrderNow && (
          <div className="px-3 pb-3">
            <Link
              to={destLink}
              className="theme-cta-btn h-9 w-full text-xs font-extrabold rounded-xl transition flex items-center justify-center whitespace-nowrap shadow-2xs"
            >
              Order Live Deal →
            </Link>
          </div>
        )}
      </div>

      {/* Pagination Dots Directly Underneath Single Multi-Slide Card */}
      <CardPaginationDots
        total={slides.length}
        activeIndex={slideIndex}
        onSelect={setSlideIndex}
      />
    </div>
  );
}

export default function LiveView() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [liveConfig, setLiveConfig] = useState<LiveSaleConfig>(() => getLiveConfig());
  const [liveItems, setLiveItems] = useState<LiveSaleItem[]>(() => getLiveItems());
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [selectedBoxId, setSelectedBoxId] = useState<string>('ALL');
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );

  const showLivePage =
    paymentSettings.enableStorefrontButtons !== false &&
    paymentSettings.enableLiveShowcase !== false;
  const showOrderNowButton =
    paymentSettings.enableStorefrontButtons !== false &&
    paymentSettings.enableOrderNowButton !== false;

  useEffect(() => {
    if (remoteReady && !showLivePage) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, showLivePage, navigate]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    if (!liveConfig.active) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveConfig.active]);

  useEffect(() => {
    let isMounted = true;

    const syncLocal = () => {
      if (!isMounted) return;
      setLiveConfig(getLiveConfig());
      setLiveItems(getLiveItems());
      setCatalogProducts(getCatalogProducts());
      setCategoryItems(getCategoryItems());
      setPaymentSettings(getPaymentSettings());
      if (hasConfirmedRemotePaymentSettings()) setRemoteReady(true);
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted && localStorage.getItem('amal_payment_settings')) {
        setRemoteReady(true);
      }
    }, 4500);

    let categoriesInitConfirmed = localStorage.getItem('amal_categories_initialized') === 'true';
    let catalogInitConfirmed = localStorage.getItem('amal_catalog_initialized') === 'true';

    const paymentDocRef = doc(db, 'settings', 'payment');

    const loadInitialLive = async () => {
      try {
        const [
          cfgSnap,
          itemsSnap,
          catSettingsSnap,
          catalogSnap,
          catsSnap,
          prodSnap,
          paySnap,
        ] = await Promise.all([
          getDoc(doc(db, 'settings', 'live')),
          getDocsFromServer(collection(db, 'live_items')).catch(() =>
            getDocs(collection(db, 'live_items'))
          ),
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
          const data = cfgSnap.data();
          if (Array.isArray(data?.deletedLiveIds)) {
            syncDeletedLiveItemIds(data.deletedLiveIds);
          }
          setLiveConfig(saveLiveConfig(mapLiveConfigFromDb(data), false));
        }
        setLiveItems(
          mergeRemoteLiveItems(itemsSnap.docs.map(d => mapLiveItemFromDb(d.data(), d.id)))
        );
        if (catSettingsSnap.exists()) {
          const csData = catSettingsSnap.data();
          if (csData?.initialized) categoriesInitConfirmed = true;
          if (Array.isArray(csData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(csData.deletedCategoryIds);
          }
        }
        if (catalogSnap.exists()) {
          const catData = catalogSnap.data();
          if (catData?.initialized) catalogInitConfirmed = true;
          if (Array.isArray(catData?.deletedIds)) {
            syncDeletedProductIds(catData.deletedIds);
          }
        }
        setCategoryItems(
          mergeRemoteCategoryItems(
            catsSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id)),
            { authoritative: categoriesInitConfirmed }
          )
        );
        const fetchedProds = prodSnap.docs.map(d => mapProductFromDb(d.data(), d.id));
        setCatalogProducts(
          mergeRemoteCatalogProducts(fetchedProds, { authoritative: catalogInitConfirmed })
        );
        if (paySnap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(paySnap.data() as Partial<StorePaymentSettings>));
          markRemotePaymentSettingsConfirmed();
        }
      } catch (err) {
        console.warn('Live view load warning:', err);
      } finally {
        if (isMounted && (hasConfirmedRemotePaymentSettings() || localStorage.getItem('amal_payment_settings'))) {
          setRemoteReady(true);
        }
      }
    };
    loadInitialLive();

    const unsubCfg = onSnapshot(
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
      err => handleFirestoreError(err, OperationType.GET, 'settings/live')
    );

    const unsubItems = onSnapshot(
      collection(db, 'live_items'),
      snap => {
        if (!isMounted) return;
        setLiveItems(
          mergeRemoteLiveItems(snap.docs.map(d => mapLiveItemFromDb(d.data(), d.id)))
        );
      },
      err => handleFirestoreError(err, OperationType.LIST, 'live_items')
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
      err => handleFirestoreError(err, OperationType.GET, 'settings/categories')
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
      err => handleFirestoreError(err, OperationType.LIST, 'categories')
    );

    const unsubCatalog = onSnapshot(
      doc(db, 'settings', 'catalog'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (data?.initialized) catalogInitConfirmed = true;
        if (Array.isArray(data?.deletedIds)) {
          syncDeletedProductIds(data.deletedIds);
          setCatalogProducts(getCatalogProducts());
        }
      },
      err => handleFirestoreError(err, OperationType.GET, 'settings/catalog')
    );

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snap => {
        if (!isMounted) return;
        const fetchedProds = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
        const isInit =
          catalogInitConfirmed || localStorage.getItem('amal_catalog_initialized') === 'true';
        setCatalogProducts(
          mergeRemoteCatalogProducts(fetchedProds, {
            authoritative: !snap.metadata.fromCache && isInit,
          })
        );
      },
      err => handleFirestoreError(err, OperationType.LIST, 'products')
    );

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        setRemoteReady(true);
      },
      () => {
        // Keep local settings gracefully
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubCfg();
      unsubItems();
      unsubCatSettings();
      unsubCategories();
      unsubCatalog();
      unsubProducts();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const hiddenCategoryNames = useMemo(
    () =>
      new Set(
        categoryItems
          .filter(c => c.visible === false)
          .map(c => c.name.trim().toLowerCase())
      ),
    [categoryItems]
  );

  const hiddenProductIdSet = useMemo(
    () => new Set(catalogProducts.filter(p => p.visible === false).map(p => p.id)),
    [catalogProducts]
  );

  const sessionIsActive = isLiveConfigCurrentlyActive(liveConfig, nowMs);
  const catalogLiveItems = catalogProducts
    .filter(
      p =>
        p.visible !== false &&
        p.isLive &&
        !hiddenCategoryNames.has((p.category || '').trim().toLowerCase())
    )
    .map(catalogProductToLiveItem);
  const sessionVisibleItems = sessionIsActive
    ? liveItems.filter(
        item =>
          item.visible !== false &&
          !hiddenCategoryNames.has((item.category || '').trim().toLowerCase()) &&
          (!item.linkedProductId || !hiddenProductIdSet.has(item.linkedProductId))
      )
    : [];
  const visibleItems = [...catalogLiveItems, ...sessionVisibleItems];
  const liveBoxes = sessionIsActive ? liveConfig.liveBoxes || [] : [];
  const activeBox =
    selectedBoxId === 'ALL' ? null : liveBoxes.find(b => b.id === selectedBoxId) || null;
  const displayedItems = activeBox
    ? visibleItems.filter(
        it =>
          it.boxId === activeBox.id ||
          (activeBox.sectionName &&
            it.sectionName?.trim().toLowerCase() === activeBox.sectionName.trim().toLowerCase())
      )
    : visibleItems;

  const hasLiveShowcase =
    visibleItems.length > 0 ||
    (sessionIsActive &&
      (liveBoxes.length > 0 ||
        liveConfig.defaultDiscountPercent > 0 ||
        liveConfig.defaultOfferAmount > 0));

  const timeInfo = formatRemainingLiveTime(liveConfig, nowMs);

  if (!remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!showLivePage) {
    return null;
  }

  return (
    <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-24">
      {/* Top Bar */}
      <header className="theme-header sticky top-0 z-40 border-b shadow-2xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="Back to Home"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-alt)] transition shrink-0 cursor-pointer"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 bg-rose-600 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded-md shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full bg-white ${
                    hasLiveShowcase ? 'animate-ping' : 'opacity-70'
                  }`}
                />
                <span>{hasLiveShowcase ? liveConfig.headerLabel || 'LIVE' : t('live')}</span>
              </span>
              <h1 className="font-display text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight truncate">
                Live Offers &amp; Sale Deals
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher compact />
            <LanguageSelector />
            <Link
              to="/orders"
              className="h-9 px-3 rounded-lg border theme-alt text-xs font-bold inline-flex items-center whitespace-nowrap transition"
            >
              {t('orders')}
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 space-y-5">
        {hasLiveShowcase && (
          <>
            {/* Active Live Session Hero Banner with Countdown Timer & Percentage/Price Offers */}
            <section className="rounded-2xl overflow-hidden bg-gradient-to-br from-rose-950 via-red-900 to-slate-900 text-white border border-rose-700/40 shadow-sm">
              <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 bg-white text-rose-700 text-[11px] font-black uppercase px-2.5 py-0.5 rounded-md shadow-2xs shrink-0">
                      <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
                      <span>{liveConfig.headerLabel || 'LIVE'}</span>
                    </span>

                    {sessionIsActive && liveConfig.defaultDiscountPercent > 0 && (
                      <span className="bg-amber-400 text-slate-950 text-[11px] font-black px-2.5 py-0.5 rounded-md whitespace-nowrap">
                        Up to {liveConfig.defaultDiscountPercent}% OFF
                      </span>
                    )}

                    {sessionIsActive && liveConfig.defaultOfferAmount > 0 && (
                      <span className="bg-emerald-500 text-white text-[11px] font-black px-2.5 py-0.5 rounded-md whitespace-nowrap">
                        Extra ₹{liveConfig.defaultOfferAmount} Deal
                      </span>
                    )}
                  </div>

                  {liveConfig.subtitle && (
                    <p className="text-xs sm:text-sm text-rose-100 font-medium">
                      {liveConfig.subtitle}
                    </p>
                  )}
                </div>

                {/* Live Countdown Clock */}
                {sessionIsActive && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    {timeInfo.durationSummary && (
                      <span className="text-[11px] font-bold text-rose-100">
                        {timeInfo.durationSummary}
                      </span>
                    )}
                    <div className="bg-slate-950/85 border border-white/20 px-3.5 py-2 rounded-xl flex items-center gap-2 tabular-nums">
                      <span className="text-[10px] font-bold text-rose-300 uppercase">
                        {timeInfo.scheduled ? 'Starts In' : timeInfo.expired ? 'Ended' : 'Ends In'}
                      </span>
                      <span className="text-sm sm:text-base font-black font-mono text-amber-300 tracking-wider">
                        {timeInfo.countdownText}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Side-by-Side Horizontal Live Offer Boxes */}
              {liveBoxes.length > 0 && (
                <div className="px-4 sm:px-5 pb-4 pt-1">
                  <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                    {liveBoxes.map(box => {
                      const themeCls =
                        BOX_THEME_STYLES[box.theme || 'crimson'] || BOX_THEME_STYLES.crimson;
                      const boxLabel = box.sectionName || box.title;
                      const assignedCount = visibleItems.filter(
                        it =>
                          it.boxId === box.id ||
                          (box.sectionName &&
                            it.sectionName?.trim().toLowerCase() ===
                              box.sectionName.trim().toLowerCase())
                      ).length;
                      const isSelected = selectedBoxId === box.id;

                      if (assignedCount > 0) {
                        return (
                          <button
                            key={box.id}
                            type="button"
                            onClick={() =>
                              setSelectedBoxId(prev => (prev === box.id ? 'ALL' : box.id))
                            }
                            className={`min-w-[210px] sm:min-w-[240px] shrink-0 rounded-xl bg-gradient-to-r ${themeCls} border p-3 flex items-center justify-between gap-2.5 shadow-xs hover:opacity-95 transition text-left cursor-pointer ${
                              isSelected ? 'ring-2 ring-white' : ''
                            }`}
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-block text-[10px] font-black uppercase bg-black/25 px-1.5 py-0.5 rounded">
                                  {box.offerBadge}
                                </span>
                                <span className="text-[10px] font-bold opacity-85 truncate">
                                  {boxLabel}
                                </span>
                              </div>
                              <p className="text-xs font-extrabold truncate">{box.title}</p>
                              {box.subtitle && (
                                <p className="text-[10px] opacity-85 truncate">{box.subtitle}</p>
                              )}
                            </div>
                            <span className="text-[11px] font-extrabold bg-white/95 text-slate-900 px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0">
                              {isSelected ? 'Show All' : `${assignedCount} Items`}
                            </span>
                          </button>
                        );
                      }

                      const firstItem = visibleItems[0];
                      const dest = firstItem
                        ? firstItem.isCatalogProduct && firstItem.linkedProductId
                          ? `/product/${firstItem.linkedProductId}`
                          : `/product/live_${firstItem.id}`
                        : '/categories';
                      return (
                        <Link
                          key={box.id}
                          to={dest}
                          className={`min-w-[210px] sm:min-w-[240px] shrink-0 rounded-xl bg-gradient-to-r ${themeCls} border p-3 flex items-center justify-between gap-2.5 shadow-xs hover:opacity-95 transition`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <span className="inline-block text-[10px] font-black uppercase bg-black/25 px-1.5 py-0.5 rounded">
                              {box.offerBadge}
                            </span>
                            <p className="text-xs font-extrabold truncate">{box.title}</p>
                            {box.subtitle && (
                              <p className="text-[10px] opacity-85 truncate">{box.subtitle}</p>
                            )}
                          </div>
                          <span className="text-[11px] font-extrabold bg-white/95 text-slate-900 px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0">
                            {box.ctaText || 'Shop'} →
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Live Models & Product Cards Grid */}
            {visibleItems.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="font-display text-sm sm:text-base font-extrabold text-[var(--text-primary)] tracking-tight truncate">
                      {activeBox
                        ? activeBox.sectionName || activeBox.title
                        : 'Live Deals & Featured Models'}
                    </h2>
                    {activeBox && (
                      <button
                        type="button"
                        onClick={() => setSelectedBoxId('ALL')}
                        className="text-[11px] font-bold theme-accent-text hover:underline shrink-0 cursor-pointer"
                      >
                        Show All
                      </button>
                    )}
                  </div>
                  <span className="text-xs text-[var(--text-muted)] font-semibold tabular-nums shrink-0">
                    {displayedItems.length} {displayedItems.length === 1 ? 'Deal' : 'Deals'}
                  </span>
                </div>

                <div
                  className={
                    displayedItems.length === 1
                      ? 'flex justify-center w-full min-w-0'
                      : displayedItems.length === 2
                      ? 'grid grid-cols-2 max-w-xl sm:max-w-2xl mx-auto gap-2.5 sm:gap-4 w-full min-w-0'
                      : displayedItems.length === 3
                      ? 'grid grid-cols-2 sm:grid-cols-3 max-w-4xl mx-auto gap-2.5 sm:gap-4 w-full min-w-0'
                      : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4 w-full min-w-0'
                  }
                >
                  {displayedItems.map((item, idx) => {
                    const matchedBox = item.boxId
                      ? liveBoxes.find(b => b.id === item.boxId)
                      : undefined;
                    const badge =
                      item.sectionName?.trim() ||
                      matchedBox?.sectionName?.trim() ||
                      matchedBox?.title ||
                      undefined;
                    return (
                      <div
                        key={item.id}
                        className={
                          displayedItems.length === 1
                            ? 'w-full max-w-xs sm:max-w-sm min-w-0'
                            : 'w-full h-full min-w-0 flex flex-col'
                        }
                      >
                        <LiveGridCard
                          item={item}
                          index={idx}
                          headerLabel={liveConfig.headerLabel || 'LIVE'}
                          sectionBadge={badge}
                          isPlayingVideo={playingVideoId === item.id}
                          showOrderNow={showOrderNowButton}
                          onToggleVideo={() =>
                            setPlayingVideoId(prev => (prev === item.id ? null : item.id))
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
