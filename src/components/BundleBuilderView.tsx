import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { collection, onSnapshot, doc, getDoc, getDocFromServer } from 'firebase/firestore';
import { db, mapGroceryPackageFromDb } from '../firebase';
import {
  GROCERY_EXPRESS_HERO_IMAGE,
  getDeletedGroceryPackageIds,
  getGroceryCart,
  getLocalGroceryPackages,
  getPackagePackItems,
  mergeRemoteGroceryPackages,
  saveGroceryCart,
  type GroceryCartEntry,
  type GroceryPackage,
} from '../utils/groceryStore';
import {
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isGrocerySectionEnabled,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';

export default function BundleBuilderView() {
  const navigate = useNavigate();
  const [packages, setPackages] = useState<GroceryPackage[]>(() =>
    getLocalGroceryPackages().filter(p => p.visible !== false)
  );
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [cart, setCart] = useState<GroceryCartEntry[]>(() => getGroceryCart());
  const [toast, setToast] = useState<string | null>(null);
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(prev => (prev === text ? null : prev)), 3500);
  };

  useEffect(() => {
    let isMounted = true;
    const unsubPackages = onSnapshot(
      collection(db, 'grocery_packages'),
      snap => {
        if (!isMounted) return;
        const remote = snap.docs.map(d => mapGroceryPackageFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedGroceryPackageIds().length > 0) ||
          localStorage.getItem('amal_grocery_packages_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setPackages(
            mergeRemoteGroceryPackages(remote, hasClearedHistory).filter(p => p.visible !== false)
          );
        } else {
          setPackages(getLocalGroceryPackages().filter(p => p.visible !== false));
        }
      },
      () => {
        if (isMounted) {
          setPackages(getLocalGroceryPackages().filter(p => p.visible !== false));
        }
      }
    );

    const safetyTimer = window.setTimeout(() => {
      if (isMounted) {
        markRemotePaymentSettingsConfirmed();
        setRemoteReady(true);
      }
    }, 1500);

    const paymentDocRef = doc(db, 'settings', 'payment');

    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        }
        markRemotePaymentSettingsConfirmed();
        setRemoteReady(true);
      })
      .catch(() => {
        if (!isMounted) return;
        markRemotePaymentSettingsConfirmed();
        setRemoteReady(true);
      });

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        setRemoteReady(true);
      },
      () => {}
    );

    const syncCartAndSettings = () => {
      setCart(getGroceryCart());
      setPaymentSettings(getPaymentSettings());
      if (hasConfirmedRemotePaymentSettings()) setRemoteReady(true);
    };
    window.addEventListener('storage', syncCartAndSettings);
    window.addEventListener('amal_store_updated', syncCartAndSettings);

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubPackages();
      unsubPayment();
      window.removeEventListener('storage', syncCartAndSettings);
      window.removeEventListener('amal_store_updated', syncCartAndSettings);
    };
  }, []);

  const getPackageCartQuantity = (pkgId: string): number => {
    const key = `pkg::${pkgId}`;
    return cart.find(c => c.key === key)?.quantity || 0;
  };

  const updateCartPackage = (pkg: GroceryPackage, delta: number) => {
    const key = `pkg::${pkg.id}`;
    const existing = cart.find(c => c.key === key);
    let nextCart: GroceryCartEntry[];

    const finalPrice = Number(pkg.packagePrice ?? pkg.price ?? 0);
    const originalPrice = Math.max(finalPrice, Number(pkg.originalPrice ?? finalPrice));
    const pkgStock = Number(pkg.stock ?? 30);

    if (!existing && delta > 0) {
      nextCart = [
        ...cart,
        {
          key,
          itemId: pkg.id,
          name: pkg.title,
          malayalamName: pkg.malayalamTitle,
          category: 'Grocery Combo',
          unitLabel: 'Combo Pack',
          price: finalPrice,
          originalPrice,
          quantity: 1,
          imageUrl: pkg.imageUrl || GROCERY_EXPRESS_HERO_IMAGE,
          isPackage: true,
          itemsList: pkg.itemsList,
        },
      ];
      showToast(`✓ Added "${pkg.title}" to your grocery cart!`);
    } else if (existing) {
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        nextCart = cart.filter(c => c.key !== key);
      } else {
        const capped = pkgStock > 0 ? Math.min(pkgStock, nextQty) : nextQty;
        nextCart = cart.map(c => (c.key === key ? { ...c, quantity: capped } : c));
      }
    } else {
      nextCart = cart;
    }
    setCart(saveGroceryCart(nextCart));
  };

  const isEnabled =
    isGrocerySectionEnabled(paymentSettings) && paymentSettings.enableBundleBuilder !== false;

  useEffect(() => {
    if (remoteReady && !isEnabled) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, isEnabled, navigate]);

  if (!remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isEnabled) {
    return null;
  }

  return (
    <div className="max-w-5xl mx-auto px-3.5 py-6 space-y-6">
      {toast && (
        <div className="fixed top-20 right-4 z-[300] bg-gray-900 text-white px-4 py-3 rounded-2xl shadow-xl font-extrabold text-xs">
          {toast}
        </div>
      )}

      {/* Navigation bar */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <Link
          to="/grocery"
          className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 hover:text-emerald-800"
        >
          <span>←</span> Back to Fresh Grocery Store
        </Link>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={() => navigate('/grocery')}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-black shadow-xs cursor-pointer hover:bg-emerald-700"
          >
            <span>🧺 View Grocery Cart ({cart.reduce((s, c) => s + c.quantity, 0)})</span>
            <span>→</span>
          </button>
        )}
      </div>

      {/* Hero Banner */}
      <div className="bg-gradient-to-r from-emerald-800 via-teal-800 to-green-700 rounded-3xl p-6 sm:p-8 text-white shadow-md space-y-3">
        <div className="flex items-center gap-2">
          <span className="bg-white/20 text-white text-[11px] font-black px-3 py-1 rounded-full uppercase tracking-wider">
            🎁 Supermarket Value Packs
          </span>
          <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-2.5 py-0.5 rounded-full">
            Direct to Cart
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black">Pre-Made Grocery Combo Packages</h1>
        <p className="text-xs sm:text-sm text-emerald-100 max-w-2xl leading-relaxed">
          Curated family essentials and kitchen kits created in the Admin Panel with instant bulk bundle savings. Pick any package to add straight to your grocery delivery cart!
        </p>
      </div>

      {!isEnabled ? (
        <div className="bg-white p-8 rounded-3xl border border-gray-200 text-center space-y-3">
          <p className="text-3xl">🎁</p>
          <h2 className="font-extrabold text-base text-gray-900">Combo Packages Currently Inactive</h2>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Grocery combo packages are temporarily hidden by the administrator. Browse our full fresh grocery catalog below.
          </p>
          <Link
            to="/grocery"
            className="inline-block px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-extrabold text-xs"
          >
            Shop All Fresh Groceries
          </Link>
        </div>
      ) : packages.length === 0 ? (
        <div className="bg-white p-8 rounded-3xl border border-gray-200 text-center space-y-3">
          <p className="text-3xl">📦</p>
          <h2 className="font-extrabold text-base text-gray-900">No Combo Packages Found</h2>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Packages can be created and managed in the Admin Panel under <b>Grocery &amp; Fresh &gt; 🎁 Combo Packages</b>.
          </p>
          <Link
            to="/grocery"
            className="inline-block px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-extrabold text-xs"
          >
            Browse Individual Items
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {packages.map(pkg => {
            const pkgFinalPrice = Number(pkg.packagePrice ?? pkg.price ?? 0);
            const pkgOriginalPrice = Math.max(
              pkgFinalPrice,
              Number(pkg.originalPrice ?? pkgFinalPrice)
            );
            const discountPct =
              pkgOriginalPrice > pkgFinalPrice
                ? Math.round(((pkgOriginalPrice - pkgFinalPrice) / pkgOriginalPrice) * 100)
                : pkg.discountPercent || 0;
            const savings = Math.max(0, pkgOriginalPrice - pkgFinalPrice);
            const inCartQty = getPackageCartQuantity(pkg.id);
            const isOutOfStock = Number(pkg.stock ?? 30) <= 0;
            const packItemsList = getPackagePackItems(pkg);

            return (
              <article
                key={pkg.id}
                className="bg-white rounded-2xl border border-emerald-200 overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md transition group"
              >
                <div>
                  <div className="aspect-[16/9] bg-emerald-900/10 relative overflow-hidden">
                    <img
                      src={pkg.imageUrl || GROCERY_EXPRESS_HERO_IMAGE}
                      alt={pkg.title}
                      onError={e => {
                        (e.currentTarget as HTMLImageElement).src = GROCERY_EXPRESS_HERO_IMAGE;
                      }}
                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                    />
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1.5">
                      {pkg.badge && (
                        <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs uppercase tracking-wider">
                          {pkg.badge}
                        </span>
                      )}
                      {discountPct > 0 && (
                        <span className="bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs tabular-nums">
                          {discountPct}% OFF
                        </span>
                      )}
                    </div>
                    {isOutOfStock && (
                      <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                        <span className="bg-white text-slate-900 text-xs font-black px-3 py-1 rounded-lg">
                          Out of Stock
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="font-extrabold text-base text-gray-900 leading-tight">
                        {pkg.title}
                      </h3>
                      {pkg.malayalamTitle && (
                        <p className="text-xs font-bold text-emerald-700 mt-0.5">
                          {pkg.malayalamTitle}
                        </p>
                      )}
                    </div>

                    <div className="bg-emerald-50/70 rounded-xl p-3 border border-emerald-100 space-y-1.5">
                      <p className="text-[10px] font-black uppercase tracking-wider text-emerald-950 flex items-center gap-1">
                        <span>📦</span> Included Inside ({packItemsList.length}):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {packItemsList.map((item, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 text-[10.5px] font-medium bg-white text-slate-800 px-2 py-0.5 rounded-md border border-emerald-200"
                          >
                            <span>✓ {item.name}</span>
                            {item.weight && (
                              <span className="font-black text-emerald-700">· {item.weight}</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="p-4 pt-0 space-y-3">
                  <div className="flex items-baseline justify-between pt-2 border-t border-gray-100">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-lg font-black text-emerald-700 tabular-nums">
                          ₹{pkgFinalPrice}
                        </span>
                        {pkgOriginalPrice > pkgFinalPrice && (
                          <span className="text-xs text-gray-400 line-through tabular-nums">
                            ₹{pkgOriginalPrice}
                          </span>
                        )}
                      </div>
                      {savings > 0 && (
                        <p className="text-[10.5px] font-extrabold text-emerald-700">
                          You save ₹{savings} on this box
                        </p>
                      )}
                    </div>

                    <div>
                      {inCartQty > 0 ? (
                        <div className="inline-flex items-center rounded-xl bg-emerald-600 text-white text-xs font-extrabold shadow-xs">
                          <button
                            type="button"
                            onClick={() => updateCartPackage(pkg, -1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-emerald-700 rounded-l-xl cursor-pointer"
                          >
                            −
                          </button>
                          <span className="w-7 text-center font-black tabular-nums">{inCartQty}</span>
                          <button
                            type="button"
                            disabled={pkg.stock > 0 && inCartQty >= pkg.stock}
                            onClick={() => updateCartPackage(pkg, 1)}
                            className="w-8 h-8 flex items-center justify-center hover:bg-emerald-700 rounded-r-xl cursor-pointer disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isOutOfStock}
                          onClick={() => updateCartPackage(pkg, 1)}
                          className="h-8 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
                        >
                          <span>+ Add to Cart</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
