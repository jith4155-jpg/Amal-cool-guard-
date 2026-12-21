import { useState, useEffect, useMemo } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
} from 'firebase/firestore';
import { Link, useNavigate } from 'react-router-dom';
import {
  db,
  mapProductFromDb,
  mapCategoryFromDb,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { Product } from '../data/mockProducts';
import { useLanguage } from '../context/LanguageContext';
import { type CategoryItem, getCategoryAutoImage } from '../utils/categoryArt';
import {
  getCatalogProducts,
  getCategoryItems,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  markRemotePaymentSettingsConfirmed,
  mergeRemoteCatalogProducts,
  mergeRemoteCategoryItems,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  syncDeletedProductIds,
  syncDeletedCategoryIds,
  calculateProductTotals,
  type StorePaymentSettings,
} from '../utils/storeSync';
import { CardPaginationDots, MultiSlideCardMedia } from './MultiSlideCardMedia';

const FOR_YOU_ID = '__FOR_YOU__';

export default function CategoriesView() {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [products, setProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(FOR_YOU_ID);
  const [selectedSubTag, setSelectedSubTag] = useState<string>('All');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let isMounted = true;
    let categoriesInitConfirmed = localStorage.getItem('amal_categories_initialized') === 'true';
    let catalogInitConfirmed = localStorage.getItem('amal_catalog_initialized') === 'true';

    const handleStoreSync = () => {
      if (!isMounted) return;
      setProducts(getCatalogProducts());
      setCategoryItems(getCategoryItems());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', handleStoreSync);
    window.addEventListener('storage', handleStoreSync);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted && localStorage.getItem('amal_payment_settings')) setRemoteReady(true);
    }, 4500);

    const loadData = async () => {
      try {
        const [catSettingsSnap, catalogSnap, catCollSnap, prodSnap, paySnap] = await Promise.all([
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
          hasConfirmedRemotePaymentSettings()
            ? Promise.resolve(null)
            : getDocFromServer(doc(db, 'settings', 'payment')).catch(() =>
                getDoc(doc(db, 'settings', 'payment'))
              ),
        ]);

        if (!isMounted) return;

        if (paySnap && paySnap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(paySnap.data() as Partial<StorePaymentSettings>));
          markRemotePaymentSettingsConfirmed();
        }

        if (catalogSnap.exists()) {
          const catalogData = catalogSnap.data();
          if (catalogData?.initialized) catalogInitConfirmed = true;
          if (Array.isArray(catalogData?.deletedIds)) {
            syncDeletedProductIds(catalogData.deletedIds);
          }
        }

        if (catSettingsSnap.exists()) {
          const catSettingsData = catSettingsSnap.data();
          if (catSettingsData?.initialized) categoriesInitConfirmed = true;
          if (Array.isArray(catSettingsData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(catSettingsData.deletedCategoryIds);
          }
        }

        const fetchedCats = catCollSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
        setCategoryItems(
          mergeRemoteCategoryItems(fetchedCats, { authoritative: categoriesInitConfirmed })
        );

        const fetchedProds: Product[] = prodSnap.docs.map(d => mapProductFromDb(d.data(), d.id));
        setProducts(
          mergeRemoteCatalogProducts(fetchedProds, { authoritative: catalogInitConfirmed })
        );
      } catch (err) {
        console.warn('Categories load warning:', err);
      } finally {
        if (isMounted) setRemoteReady(true);
      }
    };

    loadData();

    const unsubCategories = onSnapshot(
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
      err => handleFirestoreError(err, OperationType.LIST, 'categories')
    );

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snap => {
        if (!isMounted) return;
        const fetched = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
        const isInit =
          catalogInitConfirmed || localStorage.getItem('amal_catalog_initialized') === 'true';
        setProducts(
          mergeRemoteCatalogProducts(fetched, {
            authoritative: !snap.metadata.fromCache && isInit,
          })
        );
      },
      err => handleFirestoreError(err, OperationType.LIST, 'products')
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
      err => handleFirestoreError(err, OperationType.GET, 'settings/catalog')
    );

    const unsubPayment = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
      },
      () => {
        // ignore offline fallback
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubCategories();
      unsubProducts();
      unsubCatSettings();
      unsubCatalog();
      unsubPayment();
      window.removeEventListener('amal_store_updated', handleStoreSync);
      window.removeEventListener('storage', handleStoreSync);
    };
  }, []);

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

  const visibleProducts = useMemo(
    () =>
      products.filter(
        p =>
          p.visible !== false &&
          !hiddenCategoryNames.has((p.category || '').trim().toLowerCase())
      ),
    [products, hiddenCategoryNames]
  );

  // If currently selected category got hidden or deleted, revert cleanly to For You
  useEffect(() => {
    if (
      selectedCategoryId !== FOR_YOU_ID &&
      !visibleCategories.some(c => c.id === selectedCategoryId)
    ) {
      setSelectedCategoryId(FOR_YOU_ID);
      setSelectedSubTag('All');
    }
  }, [selectedCategoryId, visibleCategories]);

  const selectedCategory = useMemo(
    () =>
      selectedCategoryId === FOR_YOU_ID
        ? null
        : visibleCategories.find(c => c.id === selectedCategoryId) || null,
    [selectedCategoryId, visibleCategories]
  );

  const handleSelectCategory = (catId: string) => {
    setSelectedCategoryId(catId);
    setSelectedSubTag('All');
  };

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const categoryProducts = useMemo(() => {
    if (trimmedQuery) {
      return visibleProducts.filter(
        p =>
          p.name?.toLowerCase().includes(trimmedQuery) ||
          p.category?.toLowerCase().includes(trimmedQuery) ||
          p.tag?.toLowerCase().includes(trimmedQuery) ||
          p.description?.toLowerCase().includes(trimmedQuery)
      );
    }

    if (!selectedCategory) {
      return visibleProducts;
    }

    const catLower = selectedCategory.name.trim().toLowerCase();
    return visibleProducts.filter(p => {
      const matchesCat = (p.category || '').trim().toLowerCase() === catLower;
      if (!matchesCat) return false;
      if (selectedSubTag === 'All') return true;
      const subLower = selectedSubTag.toLowerCase();
      return (
        p.name?.toLowerCase().includes(subLower) ||
        p.description?.toLowerCase().includes(subLower) ||
        p.tag?.toLowerCase().includes(subLower)
      );
    });
  }, [trimmedQuery, visibleProducts, selectedCategory, selectedSubTag]);

  return (
    <div className="h-[calc(100dvh-56px)] flex flex-col theme-page overflow-hidden">
      {/* Flipkart-Inspired Categories Top Header */}
      <header
        className="theme-header border-b px-3 sm:px-5 h-14 flex items-center justify-between gap-2 shrink-0 z-30 fk-card-shadow"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="Back to Home"
            className="w-9 h-9 rounded-lg flex items-center justify-center hover:opacity-75 transition shrink-0 cursor-pointer"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
          </button>
          <h1 className="font-display text-base sm:text-lg font-extrabold tracking-tight truncate">
            {t('categories') || 'All Categories'}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen(prev => !prev);
              if (searchOpen) setSearchQuery('');
            }}
            aria-label="Search categories or products"
            className={`w-9 h-9 rounded-lg flex items-center justify-center transition cursor-pointer ${
              searchOpen ? 'theme-accent-soft border' : 'hover:opacity-75'
            }`}
          >
            <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
          </button>

          {remoteReady && !paymentSettings.blockAccountOrders && (
            <Link
              to="/orders"
              aria-label="My Orders"
              className="w-9 h-9 rounded-lg flex items-center justify-center hover:opacity-75 transition"
            >
              <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                <path d="M3 6h18" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </Link>
          )}
        </div>
      </header>

      {/* Optional Expandable Search Strip */}
      {searchOpen && (
        <div
          className="theme-header border-b px-3 sm:px-5 py-2 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="max-w-7xl mx-auto relative flex items-center">
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search categories or products..."
              className="w-full h-9 theme-alt border rounded-lg pl-3 pr-8 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-xs font-bold opacity-60 hover:opacity-100 px-1 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {/* Strict Side-by-Side Split Layout (Left Category Rail + Right Content Grid) */}
      {!remoteReady ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
      <div className="flex-1 flex flex-row flex-nowrap min-h-0 overflow-hidden max-w-7xl w-full mx-auto">
        {/* LEFT VERTICAL SMOOTH-SCROLLING CATEGORY RAIL */}
        <aside
          aria-label="Category list"
          className="w-[84px] sm:w-28 md:w-32 theme-rail border-r overflow-y-auto overscroll-contain scroll-smooth no-scrollbar shrink-0 py-3 px-1.5 sm:px-2 space-y-3"
        >
          {/* "For You" Circular Rail Item */}
          <button
            type="button"
            onClick={() => {
              handleSelectCategory(FOR_YOU_ID);
              setSearchQuery('');
            }}
            className={`w-full flex flex-col items-center gap-1.5 bg-transparent border-0 p-0 transition cursor-pointer group ${
              selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                ? 'font-extrabold theme-accent-text'
                : 'font-semibold'
            }`}
          >
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden flex items-center justify-center border shrink-0 transition duration-150 group-hover:scale-105 ${
                selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                  ? 'theme-cta-btn shadow-sm'
                  : 'theme-alt'
              }`}
              style={{
                borderColor:
                  selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                    ? 'var(--accent)'
                    : 'var(--border-subtle)',
                boxShadow:
                  selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                    ? '0 4px 12px var(--accent-soft)'
                    : undefined,
              }}
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                <path d="M3 6h18" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </div>
            <span className="text-[10.5px] sm:text-[11px] text-center leading-tight line-clamp-2 w-full">
              For You
            </span>
          </button>

          {/* Dynamic Visible Circular Category Items (All Rotate 360° Continuously) */}
          {visibleCategories.map(cat => {
            const active = selectedCategoryId === cat.id && !trimmedQuery;
            const imgSrc = brokenImages[cat.id]
              ? getCategoryAutoImage(cat.name)
              : cat.imageUrl || getCategoryAutoImage(cat.name);

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  handleSelectCategory(cat.id);
                  setSearchQuery('');
                }}
                className={`w-full flex flex-col items-center gap-1.5 bg-transparent border-0 p-0 transition cursor-pointer group ${
                  active ? 'font-extrabold theme-accent-text' : 'font-semibold'
                }`}
              >
                <div
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden theme-alt border shrink-0 transition duration-150 group-hover:scale-105 ${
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
                <span className="text-[10.5px] sm:text-[11px] text-center leading-tight line-clamp-2 w-full">
                  {cat.name}
                </span>
              </button>
            );
          })}
        </aside>

        {/* RIGHT SCROLLABLE CATEGORY & PRODUCT CONTENT PANEL */}
        <main className="flex-1 min-w-0 theme-page overflow-y-auto overscroll-contain scroll-smooth p-2.5 sm:p-5 space-y-5">
          {/* Case 1: Active Search Results */}
          {trimmedQuery ? (
            <div className="space-y-5">
              <div
                className="flex items-center justify-between border-b pb-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <h2 className="font-display text-sm sm:text-base font-extrabold truncate">
                  Search: &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
                <span className="text-xs opacity-70 font-semibold tabular-nums shrink-0">
                  {categoryProducts.length} {t('productsCount')}
                </span>
              </div>

              <ProductResultGrid
                products={categoryProducts}
                brokenImages={brokenImages}
                onImageError={id => setBrokenImages(prev => ({ ...prev, [id]: true }))}
                emptyTitle="No matching items found"
                emptyBody="Try a different keyword or select a category on the left."
              />
            </div>
          ) : selectedCategory ? (
            /* Case 2: Specific Category Selected — Clean Product Grid Only */
            <div className="space-y-4">
              <div
                className="flex items-center justify-between gap-2 border-b pb-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight truncate">
                  {selectedCategory.name}
                </h2>
                <span className="text-[11px] opacity-70 font-bold tabular-nums shrink-0">
                  {categoryProducts.length}{' '}
                  {categoryProducts.length === 1 ? 'Product' : 'Products'}
                </span>
              </div>

              {/* Interactive Sub-Tag Filter Buttons */}
              {selectedCategory.subTags && selectedCategory.subTags.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {['All', ...selectedCategory.subTags].map(sub => {
                    const active = selectedSubTag === sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setSelectedSubTag(sub)}
                        className={`h-8 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition cursor-pointer ${
                          active ? 'theme-cta-btn border-transparent shadow-xs' : 'theme-card'
                        }`}
                      >
                        {sub}
                      </button>
                    );
                  })}
                </div>
              )}

              <ProductResultGrid
                products={categoryProducts}
                brokenImages={brokenImages}
                onImageError={id => setBrokenImages(prev => ({ ...prev, [id]: true }))}
                emptyTitle={`No products in ${selectedCategory.name} yet`}
                emptyBody="Add products to this category from the Admin Panel or browse other categories."
                onBrowseAll={() => handleSelectCategory(FOR_YOU_ID)}
              />
            </div>
          ) : (
            /* Case 3: "For You" Selected — Featured & Trending Products Directly (No Popular Categories Box) */
            <div className="space-y-4">
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight">
                    Featured &amp; Trending
                  </h2>
                  <span className="text-[11px] opacity-70 font-bold tabular-nums">
                    {visibleProducts.length} {t('productsCount')}
                  </span>
                </div>

                <ProductResultGrid
                  products={visibleProducts}
                  brokenImages={brokenImages}
                  onImageError={id => setBrokenImages(prev => ({ ...prev, [id]: true }))}
                  emptyTitle="No products available yet"
                  emptyBody="Products added in the Admin Panel will appear here automatically."
                />
              </section>
            </div>
          )}
        </main>
      </div>
      )}
    </div>
  );
}

interface ProductResultGridProps {
  products: Product[];
  brokenImages: Record<string, boolean>;
  onImageError: (id: string) => void;
  emptyTitle: string;
  emptyBody: string;
  onBrowseAll?: () => void;
}

function CategoryResultCard({ product, index }: { product: Product; index: number }) {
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

  return (
    <div className="flex flex-col h-full w-full min-w-0">
      <div className="theme-card rounded-xl sm:rounded-2xl border fk-card-shadow hover:shadow-md hover:-translate-y-0.5 transition h-full w-full min-w-0 flex-1 flex flex-col justify-between overflow-hidden group">
        <div className="flex-1 flex flex-col min-w-0">
          <MultiSlideCardMedia
            images={slides}
            alt={product.name}
            linkTo={destLink}
            fallbackImage={fallbackImg}
            aspectClass="h-28 sm:h-32 md:h-40 w-full"
            className="bg-slate-50/80 dark:bg-slate-900/40 shrink-0"
            autoScrollMs={4600}
            staggerDelayMs={(index % 5) * 650}
            activeIndex={slideIndex}
            onIndexChange={setSlideIndex}
          >
            {product.tag && (
              <span className="absolute top-1.5 left-1.5 theme-cta-btn text-[8.5px] sm:text-[9.5px] font-extrabold px-1.5 py-0.5 rounded shadow-xs uppercase tracking-wider truncate max-w-[85%] pointer-events-none z-10">
                {product.tag}
              </span>
            )}
            {slides.length > 1 && (
              <span className="absolute bottom-1.5 left-1.5 bg-slate-950/75 text-white text-[8.5px] sm:text-[9.5px] font-bold px-1.5 py-0.2 rounded backdrop-blur-xs tabular-nums pointer-events-none z-10">
                {slideIndex + 1}/{slides.length}
              </span>
            )}
          </MultiSlideCardMedia>

          <Link to={destLink} className="flex-1 flex flex-col justify-between p-2 sm:p-2.5 gap-1">
            <div className="space-y-1">
              <div className="h-4 flex items-center justify-between gap-1 text-[9px] sm:text-[10px] font-bold opacity-65 overflow-hidden">
                <span className="uppercase tracking-wider truncate">
                  {product.sectionLabel ? `${product.category} · ${product.sectionLabel}` : product.category}
                </span>
              </div>

              <h3
                className="font-extrabold text-xs sm:text-[13px] leading-tight line-clamp-2 h-[1.95rem] sm:h-[2.1rem] overflow-hidden"
                title={product.name}
              >
                {product.name}
              </h3>

              <div className="h-4 flex items-center gap-1.5 text-[10px] sm:text-[10.5px] tabular-nums whitespace-nowrap overflow-hidden">
                <span className="inline-flex items-center gap-0.5 bg-emerald-600 text-white font-extrabold px-1 py-0.2 rounded text-[8.5px] sm:text-[9.5px] shrink-0">
                  {product.rating || 4.8} ★
                </span>
                <span className="opacity-65 font-semibold text-[9px] sm:text-[10px] shrink-0">
                  ({product.reviewsCount || 45})
                </span>
              </div>
            </div>

            <div className="h-6 flex items-baseline gap-1 sm:gap-1.5 pt-0.5 whitespace-nowrap overflow-hidden tabular-nums shrink-0">
              <span className="font-display text-sm sm:text-base font-extrabold">₹{totalWithExtras}</span>
              {totals.originalTotal > totalWithExtras && (
                <span className="text-[10px] sm:text-[11px] opacity-50 line-through">
                  ₹{totals.originalTotal}
                </span>
              )}
              {discountPercent > 0 && (
                <span className="text-[10px] sm:text-[10.5px] font-bold text-emerald-500">
                  {discountPercent}% off
                </span>
              )}
            </div>
          </Link>
        </div>
      </div>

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

function ProductResultGrid({
  products,
  emptyTitle,
  emptyBody,
  onBrowseAll,
}: ProductResultGridProps) {
  if (products.length === 0) {
    return (
      <div className="py-12 px-4 text-center theme-alt rounded-2xl border border-dashed space-y-3">
        <h3 className="font-extrabold text-sm">{emptyTitle}</h3>
        <p className="text-xs opacity-65 max-w-xs mx-auto">{emptyBody}</p>
        {onBrowseAll && (
          <button
            type="button"
            onClick={onBrowseAll}
            className="h-9 px-4 theme-cta-btn text-xs font-bold rounded-lg transition whitespace-nowrap cursor-pointer"
          >
            View All Products
          </button>
        )}
      </div>
    );
  }

  const gridClass =
    products.length === 1
      ? 'flex justify-center w-full min-w-0'
      : products.length === 2
      ? 'grid grid-cols-2 max-w-xl sm:max-w-2xl mx-auto gap-2 sm:gap-4 w-full min-w-0'
      : products.length === 3
      ? 'grid grid-cols-2 sm:grid-cols-3 max-w-4xl mx-auto gap-2 sm:gap-4 w-full min-w-0'
      : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4 w-full min-w-0';

  return (
    <div className={gridClass}>
      {products.map((product, idx) => (
        <div
          key={product.id}
          className={
            products.length === 1
              ? 'w-full max-w-xs sm:max-w-sm min-w-0'
              : 'w-full h-full min-w-0 flex flex-col'
          }
        >
          <CategoryResultCard product={product} index={idx} />
        </div>
      ))}
    </div>
  );
}
