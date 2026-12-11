import { useState, useEffect, useMemo } from 'react';
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore';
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
  mergeRemoteCatalogProducts,
  mergeRemoteCategoryItems,
  syncDeletedProductIds,
  syncDeletedCategoryIds,
  calculateProductTotals,
} from '../utils/storeSync';
import { CardPaginationDots, MultiSlideCardMedia } from './MultiSlideCardMedia';

const FOR_YOU_ID = '__FOR_YOU__';

export default function CategoriesView() {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [products, setProducts] = useState<Product[]>(() => getCatalogProducts());
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(FOR_YOU_ID);
  const [selectedSubTag, setSelectedSubTag] = useState<string>('All');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let isMounted = true;

    const handleStoreSync = () => {
      if (!isMounted) return;
      setProducts(getCatalogProducts());
      setCategoryItems(getCategoryItems());
    };
    window.addEventListener('amal_store_updated', handleStoreSync);
    window.addEventListener('storage', handleStoreSync);

    const loadData = async () => {
      try {
        const [catSettingsSnap, catalogSnap, catCollSnap, prodSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'categories')),
          getDoc(doc(db, 'settings', 'catalog')),
          getDocs(collection(db, 'categories')),
          getDocs(collection(db, 'products')),
        ]);

        if (!isMounted) return;

        if (catalogSnap.exists()) {
          const catalogData = catalogSnap.data();
          if (Array.isArray(catalogData?.deletedIds)) {
            syncDeletedProductIds(catalogData.deletedIds);
          }
        }

        if (catSettingsSnap.exists()) {
          const catSettingsData = catSettingsSnap.data();
          if (Array.isArray(catSettingsData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(catSettingsData.deletedCategoryIds);
          }
        }

        if (!catCollSnap.empty) {
          const fetchedCats = catCollSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
          setCategoryItems(mergeRemoteCategoryItems(fetchedCats));
        } else {
          setCategoryItems(getCategoryItems());
        }

        const fetchedProds: Product[] = prodSnap.docs.map(d => mapProductFromDb(d.data(), d.id));
        setProducts(mergeRemoteCatalogProducts(fetchedProds));
      } catch (err) {
        console.warn('Categories load warning:', err);
      }
    };

    loadData();

    const unsubCategories = onSnapshot(
      collection(db, 'categories'),
      snap => {
        if (!isMounted) return;
        if (!snap.empty) {
          const fetchedCats = snap.docs.map(d => mapCategoryFromDb(d.data(), d.id));
          setCategoryItems(mergeRemoteCategoryItems(fetchedCats));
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
        setProducts(mergeRemoteCatalogProducts(fetched));
      },
      err => handleFirestoreError(err, OperationType.LIST, 'products')
    );

    const unsubCatSettings = onSnapshot(
      doc(db, 'settings', 'categories'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const data = snap.data();
        if (Array.isArray(data?.deletedCategoryIds)) {
          syncDeletedCategoryIds(data.deletedCategoryIds);
          setCategoryItems(getCategoryItems());
        }
      },
      err => handleFirestoreError(err, OperationType.GET, 'settings/categories')
    );

    return () => {
      isMounted = false;
      unsubCategories();
      unsubProducts();
      unsubCatSettings();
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

  const matchingCategoriesInSearch = useMemo(() => {
    if (!trimmedQuery) return [];
    return visibleCategories.filter(
      c =>
        c.name.toLowerCase().includes(trimmedQuery) ||
        (c.subTags || []).some(st => st.toLowerCase().includes(trimmedQuery))
    );
  }, [trimmedQuery, visibleCategories]);

  return (
    <div className="h-[calc(100vh-56px)] flex flex-col theme-page overflow-hidden">
      {/* Split Categories Top Header */}
      <header
        className="theme-header border-b px-3 sm:px-5 h-14 flex items-center justify-between gap-2 shrink-0 z-30"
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
                className="absolute right-2 text-xs font-bold opacity-60 hover:opacity-100 px-1"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      )}

      {/* Split Left-Sidebar + Right-Panel Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden max-w-7xl w-full mx-auto">
        {/* LEFT VERTICAL SCROLLABLE SIDEBAR — THEME-SYNCHRONIZED CATEGORY CARDS */}
        <aside
          aria-label="Category list"
          className="w-[90px] sm:w-28 md:w-36 theme-rail border-r overflow-y-auto no-scrollbar shrink-0 py-2.5 px-2 space-y-2"
        >
          {/* "For You" Compact Small Card */}
          <button
            type="button"
            onClick={() => {
              handleSelectCategory(FOR_YOU_ID);
              setSearchQuery('');
            }}
            className={`w-full flex flex-col items-center gap-1.5 p-2 rounded-xl border transition cursor-pointer ${
              selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                ? 'theme-rail-card-active font-extrabold'
                : 'theme-rail-card font-semibold'
            }`}
          >
            <div
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center border shrink-0 transition ${
                selectedCategoryId === FOR_YOU_ID && !trimmedQuery
                  ? 'theme-cta-btn border-transparent'
                  : 'theme-alt'
              }`}
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                <path d="M3 6h18" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </div>
            <span className="text-[10.5px] sm:text-[11px] text-center leading-tight line-clamp-2">
              For You
            </span>
          </button>

          {/* Dynamic Visible Compact Small Category Cards */}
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
                className={`w-full flex flex-col items-center gap-1.5 p-2 rounded-xl border transition cursor-pointer ${
                  active ? 'theme-rail-card-active font-extrabold' : 'theme-rail-card font-semibold'
                }`}
              >
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl overflow-hidden theme-alt border shrink-0">
                  <img
                    src={imgSrc}
                    alt={cat.name}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenImages(prev => ({ ...prev, [cat.id]: true }))}
                    className="w-full h-full object-cover object-center"
                  />
                </div>
                <span className="text-[10.5px] sm:text-[11px] text-center leading-tight line-clamp-2">
                  {cat.name}
                </span>
              </button>
            );
          })}
        </aside>

        {/* RIGHT VERTICAL SCROLLABLE PANEL */}
        <main className="flex-1 theme-page overflow-y-auto p-3 sm:p-5 space-y-6">
          {/* Case 1: Active Search Results */}
          {trimmedQuery ? (
            <div className="space-y-5">
              <div
                className="flex items-center justify-between border-b pb-2"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <h2 className="font-display text-sm sm:text-base font-extrabold">
                  Search: &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
                <span className="text-xs opacity-70 font-semibold tabular-nums">
                  {categoryProducts.length} {t('productsCount')}
                </span>
              </div>

              {matchingCategoriesInSearch.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-bold opacity-65 uppercase tracking-wider">
                    Matching Categories
                  </h3>
                  <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
                    {matchingCategoriesInSearch.map(cat => {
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
                          className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl theme-card border shadow-2xs transition text-center cursor-pointer hover:shadow-sm"
                        >
                          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden theme-alt border shrink-0">
                            <img
                              src={imgSrc}
                              alt={cat.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenImages(prev => ({ ...prev, [cat.id]: true }))
                              }
                              className="w-full h-full object-cover object-center"
                            />
                          </div>
                          <span className="text-[10.5px] sm:text-[11px] font-bold text-center leading-tight line-clamp-2">
                            {cat.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <ProductResultGrid
                products={categoryProducts}
                brokenImages={brokenImages}
                onImageError={id => setBrokenImages(prev => ({ ...prev, [id]: true }))}
                emptyTitle="No matching items found"
                emptyBody="Try a different keyword or select a category on the left."
              />
            </div>
          ) : selectedCategory ? (
            /* Case 2: Specific Category Selected */
            <div className="space-y-5">
              {/* Single Selected Category Showcase Header */}
              <div className="theme-card border rounded-2xl p-3.5 sm:p-4 flex items-center gap-3.5 sm:gap-4 shadow-2xs">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl theme-alt border overflow-hidden shrink-0">
                  <img
                    src={
                      brokenImages[selectedCategory.id]
                        ? getCategoryAutoImage(selectedCategory.name)
                        : selectedCategory.imageUrl || getCategoryAutoImage(selectedCategory.name)
                    }
                    alt={selectedCategory.name}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setBrokenImages(prev => ({ ...prev, [selectedCategory.id]: true }))
                    }
                    className="w-full h-full object-cover object-center"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-base sm:text-xl font-extrabold truncate">
                    {selectedCategory.name}
                  </h2>
                  <p className="text-xs theme-accent-text font-semibold tabular-nums mt-0.5">
                    {categoryProducts.length}{' '}
                    {categoryProducts.length === 1 ? 'Product' : 'Products'} available
                  </p>
                </div>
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
            /* Case 3: "For You" Selected */
            <div className="space-y-6">
              {visibleCategories.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight">
                      Popular Categories
                    </h2>
                    <span className="text-xs opacity-65 font-semibold tabular-nums">
                      {visibleCategories.length} Categories
                    </span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
                    {visibleCategories.map(cat => {
                      const imgSrc = brokenImages[cat.id]
                        ? getCategoryAutoImage(cat.name)
                        : cat.imageUrl || getCategoryAutoImage(cat.name);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => handleSelectCategory(cat.id)}
                          className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl theme-card border shadow-2xs transition group cursor-pointer hover:shadow-sm"
                        >
                          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl theme-alt border overflow-hidden shrink-0">
                            <img
                              src={imgSrc}
                              alt={cat.name}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenImages(prev => ({ ...prev, [cat.id]: true }))
                              }
                              className="w-full h-full object-cover object-center group-hover:scale-105 transition duration-200"
                            />
                          </div>
                          <span className="text-[10.5px] sm:text-[11px] font-bold text-center leading-tight line-clamp-2">
                            {cat.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight">
                    Featured &amp; Trending
                  </h2>
                  <span className="text-xs opacity-65 font-semibold tabular-nums">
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
    <div className="flex flex-col h-full">
      <div className="theme-card rounded-xl border hover:shadow-md transition flex-1 flex flex-col justify-between overflow-hidden group">
        <div>
          <MultiSlideCardMedia
            images={slides}
            alt={product.name}
            linkTo={destLink}
            fallbackImage={fallbackImg}
            aspectClass="aspect-[4/5] sm:aspect-square"
            autoScrollMs={4600}
            staggerDelayMs={(index % 5) * 650}
            activeIndex={slideIndex}
            onIndexChange={setSlideIndex}
          >
            {product.tag && (
              <span className="absolute top-2 left-2 theme-cta-btn text-[9.5px] font-bold px-2 py-0.5 rounded shadow-xs uppercase tracking-wider truncate max-w-[85%] pointer-events-none z-10">
                {product.tag}
              </span>
            )}
          </MultiSlideCardMedia>

          <Link to={destLink} className="block p-3 space-y-1">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold opacity-65">
              <span className="uppercase tracking-wider truncate">
                {product.sectionLabel ? `${product.category} · ${product.sectionLabel}` : product.category}
              </span>
              {slides.length > 1 && (
                <span className="shrink-0 tabular-nums">{slides.length} photos</span>
              )}
            </div>

            <h3 className="font-bold text-xs sm:text-sm leading-snug line-clamp-2 min-h-[2.1rem]">
              {product.name}
            </h3>

            <div className="flex items-baseline gap-1.5 pt-0.5 flex-wrap tabular-nums">
              <span className="font-display text-sm sm:text-base font-extrabold">₹{totalWithExtras}</span>
              {totals.originalTotal > totalWithExtras && (
                <span className="text-[11px] opacity-50 line-through">
                  ₹{totals.originalTotal}
                </span>
              )}
              {discountPercent > 0 && (
                <span className="text-[10.5px] font-bold text-emerald-500">
                  {discountPercent}% off
                </span>
              )}
            </div>
          </Link>
        </div>
      </div>

      <CardPaginationDots
        total={slides.length}
        activeIndex={slideIndex}
        onSelect={setSlideIndex}
      />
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
      ? 'flex justify-center'
      : products.length === 2
      ? 'grid grid-cols-2 max-w-xl sm:max-w-2xl mx-auto gap-2.5 sm:gap-4 w-full'
      : products.length === 3
      ? 'grid grid-cols-2 sm:grid-cols-3 max-w-4xl mx-auto gap-2.5 sm:gap-4 w-full'
      : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4 w-full';

  return (
    <div className={gridClass}>
      {products.map((product, idx) => (
        <div
          key={product.id}
          className={
            products.length === 1
              ? 'w-full max-w-xs sm:max-w-sm'
              : 'w-full h-full flex flex-col'
          }
        >
          <CategoryResultCard product={product} index={idx} />
        </div>
      ))}
    </div>
  );
}
