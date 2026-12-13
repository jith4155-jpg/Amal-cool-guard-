import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, mapGroceryItemFromDb, mapGroceryPackageFromDb, toAppUser } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ThemeSwitcher } from '../context/ThemeContext';
import { LanguageSelector } from '../context/LanguageContext';
import LocationPickerModal from './LocationPickerModal';
import {
  GROCERY_CATEGORIES,
  GROCERY_EXPRESS_HERO_IMAGE,
  getGroceryCart,
  getGroceryCategoryImage,
  getLocalGroceryItems,
  getLocalGroceryPackages,
  mergeRemoteGroceryItems,
  mergeRemoteGroceryPackages,
  saveGroceryCart,
  type GroceryCartEntry,
  type GroceryCategory,
  type GroceryItem,
  type GroceryPackage,
  type GroceryUnitOption,
} from '../utils/groceryStore';
import {
  DEFAULT_PAYMENT_SETTINGS,
  getLocalOrders,
  getPaymentSettings,
  isPaymentSettingsDirty,
  saveAllOrders,
  savePaymentSettingsSync,
  type StorePaymentSettings,
} from '../utils/storeSync';
import {
  getSavedDeliveryLocation,
  type SavedDeliveryLocation,
} from '../utils/locationSync';
import {
  parseGatewayMetaFromSettings,
  runPaymentGatewaySdkCheckout,
  type GatewayFailurePayload,
} from '../utils/paymentGateway';

export default function GroceryView() {
  const { user, profile } = useAuth();
  const [items, setItems] = useState<GroceryItem[]>(() => getLocalGroceryItems());
  const [packages, setPackages] = useState<GroceryPackage[]>(() => getLocalGroceryPackages());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const latestSettingsRef = useRef<StorePaymentSettings>(paymentSettings);
  latestSettingsRef.current = paymentSettings;

  const [selectedCategory, setSelectedCategory] = useState<'all' | GroceryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUnits, setSelectedUnits] = useState<Record<string, string>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [cart, setCart] = useState<GroceryCartEntry[]>(() => getGroceryCart());

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [savedLocation, setSavedLocation] = useState<SavedDeliveryLocation | null>(() =>
    getSavedDeliveryLocation()
  );

  const [showCartDrawer, setShowCartDrawer] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState(() => ({
    customerName: profile?.name || user?.displayName || '',
    phoneNumber: profile?.mobile || '',
    address: profile?.address || savedLocation?.fullAddress || '',
    pincode: profile?.pincode || savedLocation?.pincode || '',
    paymentMethod: 'COD' as 'COD' | 'ONLINE',
  }));

  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [processingGateway, setProcessingGateway] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [gatewayFailure, setGatewayFailure] = useState<GatewayFailurePayload | null>(null);
  const [confirmedOrder, setConfirmedOrder] = useState<{
    orderId: string;
    total: number;
    paymentMethod: 'COD' | 'ONLINE';
    paymentId?: string;
    itemsCount: number;
    summary: string;
    eta: string;
  } | null>(null);

  useEffect(() => {
    setCheckoutForm(prev => ({
      ...prev,
      customerName: prev.customerName || profile?.name || user?.displayName || '',
      phoneNumber: prev.phoneNumber || profile?.mobile || '',
      address: prev.address || profile?.address || savedLocation?.fullAddress || '',
      pincode: prev.pincode || profile?.pincode || savedLocation?.pincode || '',
    }));
  }, [profile, user, savedLocation]);

  useEffect(() => {
    const syncLocal = () => {
      setItems(getLocalGroceryItems());
      setPackages(getLocalGroceryPackages());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const unsubItems = onSnapshot(
      collection(db, 'grocery_items'),
      snap => {
        if (!snap.empty) {
          const fetched = snap.docs.map(d => mapGroceryItemFromDb(d.data(), d.id));
          setItems(mergeRemoteGroceryItems(fetched));
        } else {
          setItems(getLocalGroceryItems());
        }
      },
      () => {
        setItems(getLocalGroceryItems());
      }
    );

    const unsubPackages = onSnapshot(
      collection(db, 'grocery_packages'),
      snap => {
        if (!snap.empty) {
          const fetched = snap.docs.map(d => mapGroceryPackageFromDb(d.data(), d.id));
          setPackages(mergeRemoteGroceryPackages(fetched));
        } else {
          setPackages(getLocalGroceryPackages());
        }
      },
      () => {
        setPackages(getLocalGroceryPackages());
      }
    );

    const unsubPayment = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists() || isPaymentSettingsDirty()) return;
        const merged = savePaymentSettingsSync({
          ...DEFAULT_PAYMENT_SETTINGS,
          ...(snap.data() as Partial<StorePaymentSettings>),
        });
        latestSettingsRef.current = merged;
        setPaymentSettings(merged);
      },
      () => {
        // Keep local settings gracefully
      }
    );

    return () => {
      unsubItems();
      unsubPackages();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const isGroceryEnabled = paymentSettings.enableGroceryTab !== false;
  const visibleItems = useMemo(
    () => items.filter(it => it.visible !== false),
    [items]
  );

  const visiblePackages = useMemo(
    () => packages.filter(pkg => pkg.visible !== false),
    [packages]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleItems.filter(it => {
      if (selectedCategory !== 'all' && it.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.malayalamName || '').toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
      );
    });
  }, [visibleItems, selectedCategory, searchQuery]);

  const getActiveUnitOption = (item: GroceryItem): GroceryUnitOption => {
    const opts =
      item.unitOptions && item.unitOptions.length > 0
        ? item.unitOptions
        : [{ label: item.unit || '1kg', price: item.price, discountPrice: item.discountPrice }];
    const chosenLabel = selectedUnits[item.id];
    return opts.find(o => o.label === chosenLabel) || opts[0];
  };

  const getCartQuantity = (itemId: string, unitLabel: string): number => {
    const key = `${itemId}::${unitLabel}`;
    return cart.find(c => c.key === key)?.quantity || 0;
  };

  const getPackageCartQuantity = (pkgId: string): number => {
    const key = `pkg::${pkgId}`;
    return cart.find(c => c.key === key)?.quantity || 0;
  };

  const updateCartItem = (item: GroceryItem, unitOpt: GroceryUnitOption, delta: number) => {
    const key = `${item.id}::${unitOpt.label}`;
    const existing = cart.find(c => c.key === key);
    let nextCart: GroceryCartEntry[];

    if (!existing && delta > 0) {
      nextCart = [
        ...cart,
        {
          key,
          itemId: item.id,
          name: item.name,
          malayalamName: item.malayalamName,
          category: item.category,
          unitLabel: unitOpt.label,
          price: unitOpt.discountPrice > 0 ? unitOpt.discountPrice : unitOpt.price,
          originalPrice: unitOpt.price,
          quantity: 1,
          imageUrl: item.imageUrl || getGroceryCategoryImage(item.category),
        },
      ];
    } else if (existing) {
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        nextCart = cart.filter(c => c.key !== key);
      } else {
        const capped = item.stock > 0 ? Math.min(item.stock, nextQty) : nextQty;
        nextCart = cart.map(c => (c.key === key ? { ...c, quantity: capped } : c));
      }
    } else {
      nextCart = cart;
    }
    setCart(saveGroceryCart(nextCart));
  };

  const updateCartPackage = (pkg: GroceryPackage, delta: number) => {
    const key = `pkg::${pkg.id}`;
    const existing = cart.find(c => c.key === key);
    let nextCart: GroceryCartEntry[];

    const finalPrice = Number(pkg.packagePrice ?? pkg.price ?? 0);
    const originalPrice = Math.max(finalPrice, Number(pkg.originalPrice ?? finalPrice));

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
          originalPrice: originalPrice,
          quantity: 1,
          imageUrl: pkg.imageUrl || GROCERY_EXPRESS_HERO_IMAGE,
          isPackage: true,
          itemsList: pkg.itemsList,
        },
      ];
    } else if (existing) {
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        nextCart = cart.filter(c => c.key !== key);
      } else {
        const capped = pkg.stock > 0 ? Math.min(pkg.stock, nextQty) : nextQty;
        nextCart = cart.map(c => (c.key === key ? { ...c, quantity: capped } : c));
      }
    } else {
      nextCart = cart;
    }
    setCart(saveGroceryCart(nextCart));
  };

  const cartSummary = useMemo(() => {
    let totalItems = 0;
    let totalAmount = 0;
    let totalMrp = 0;
    cart.forEach(entry => {
      totalItems += entry.quantity;
      totalAmount += entry.price * entry.quantity;
      totalMrp += Math.max(entry.price, entry.originalPrice) * entry.quantity;
    });
    return {
      totalItems,
      totalAmount: Math.round(totalAmount),
      totalSavings: Math.max(0, Math.round(totalMrp - totalAmount)),
    };
  }, [cart]);

  const codAllowed = paymentSettings.enableCOD !== false;
  const onlineAllowed =
    paymentSettings.enableUPI !== false ||
    paymentSettings.enableCard !== false ||
    Boolean(paymentSettings.enablePaymentGateway);

  useEffect(() => {
    setCheckoutForm(prev => {
      if (prev.paymentMethod === 'COD' && !codAllowed && onlineAllowed) {
        return { ...prev, paymentMethod: 'ONLINE' };
      }
      if (prev.paymentMethod === 'ONLINE' && !onlineAllowed && codAllowed) {
        return { ...prev, paymentMethod: 'COD' };
      }
      return prev;
    });
  }, [codAllowed, onlineAllowed]);

  const submitGroceryBooking = async (options?: {
    paymentMethod: 'COD' | 'ONLINE';
    gatewayVerified?: boolean;
    paymentId?: string;
  }) => {
    if (cart.length === 0 || submittingOrder) return;
    const method = options?.paymentMethod || checkoutForm.paymentMethod;
    const verifiedPaymentId = String(options?.paymentId || '').trim();

    if (method === 'ONLINE' && (!options?.gatewayVerified || !verifiedPaymentId)) {
      setGatewayFailure({
        code: 'UNVERIFIED_PAYMENT',
        message: 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    const cleanName = checkoutForm.customerName.trim();
    const cleanPhone = checkoutForm.phoneNumber.trim();
    const cleanAddress = checkoutForm.address.trim();
    const cleanPincode = checkoutForm.pincode.trim();

    if (!cleanName || cleanPhone.length < 8 || !cleanAddress) {
      setCheckoutError('Please enter your name, mobile number, and local delivery address.');
      return;
    }

    setCheckoutError('');
    setSubmittingOrder(true);

    try {
      await auth.authStateReady();
    } catch {
      // ignore offline auth check
    }

    const fbUser = auth.currentUser;
    if (fbUser) {
      try {
        await fbUser.getIdToken();
      } catch {
        // continue
      }
    }
    const appUser = toAppUser(fbUser) || user;
    let guestUid = localStorage.getItem('amal_guest_uid');
    if (!guestUid || !/^guest_[a-zA-Z0-9_]+$/.test(guestUid)) {
      guestUid = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('amal_guest_uid', guestUid);
    }
    const currentUid = (fbUser?.uid || guestUid).slice(0, 128);
    const currentEmail =
      appUser?.email || `${cleanPhone.replace(/\D/g, '') || 'guest'}@guest.amalcoolguard.in`;

    let orderId = '';
    try {
      const nextNum = await runTransaction(db, async tx => {
        const counterRef = doc(db, 'settings', 'order_counter');
        const counterSnap = await tx.get(counterRef);
        const rawNext = counterSnap.exists() ? Number(counterSnap.data()?.nextVal || 1) : 1;
        const currentVal = Math.max(1, Math.floor(Number.isFinite(rawNext) ? rawNext : 1));
        tx.set(counterRef, { nextVal: currentVal + 1 });
        return currentVal;
      });
      orderId = 'G' + String(nextNum).padStart(6, '0');
    } catch {
      orderId = `G${String(Date.now()).slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    }

    const itemsSummaryText = cart
      .map(c =>
        c.isPackage
          ? `🎁 ${c.name} [Combo Pack] (Qty: ${c.quantity}) [${c.itemsList || ''}] ₹${c.price * c.quantity}`
          : `${c.name} (${c.unitLabel} × ${c.quantity}) ₹${c.price * c.quantity}`
      )
      .join(', ')
      .slice(0, 2000);
    const headlineTitle =
      cart.length === 1
        ? `${cart[0].name} (${cart[0].unitLabel})`
        : `${cart.length} Fresh Items: ${cart[0].name} + ${cart.length - 1} more`;
    const firstImg = cart[0]?.imageUrl || GROCERY_EXPRESS_HERO_IMAGE;
    const safeImg = typeof firstImg === 'string' && firstImg.length <= 800000 ? firstImg : '';

    const isPaidOnline = method === 'ONLINE' && options?.gatewayVerified && verifiedPaymentId;
    const bookingPayload = {
      orderId: orderId.slice(0, 64),
      userId: currentUid,
      userEmail: currentEmail.slice(0, 200),
      userName: (appUser?.displayName || cleanName).slice(0, 120),
      userPhoto: (appUser?.photoURL || '').slice(0, 1000),
      productId: String(cart[0]?.itemId || 'grocery_basket').slice(0, 128),
      productName: headlineTitle.slice(0, 200),
      productCategory: String(cart[0]?.category || 'Grocery').slice(0, 100),
      productImage: safeImg,
      productPrice: cartSummary.totalAmount,
      quantity: cartSummary.totalItems,
      selectedColor: '',
      selectedSize: '',
      gstPercent: 0,
      gstAmount: 0,
      gstNumber: '',
      deliveryCharge: 0,
      estimatedDeliveryDays: '30–45 Mins Local Delivery',
      price: cartSummary.totalAmount,
      customerName: cleanName.slice(0, 120),
      phoneNumber: cleanPhone.slice(0, 30),
      address: cleanAddress.slice(0, 500),
      pincode: cleanPincode.slice(0, 20),
      paymentMethod: isPaidOnline ? 'Gateway' : 'COD',
      paymentStatus: isPaidOnline ? 'Paid' : 'COD Pending',
      payment_id: isPaidOnline ? verifiedPaymentId.slice(0, 128) : null,
      referralCode: null,
      promoterId: null,
      promoterUserId: '',
      promoterEmail: '',
      promoterCommission: 0,
      deliveryStatus: 'pending',
      status: isPaidOnline ? 'confirmed' : 'pending',
      paymentScreenshot: null,
      isLocalGroceryOrder: true,
      orderType: 'grocery',
      groceryItemsSummary: itemsSummaryText,
      unitLabel: cart
        .map(c => (c.isPackage ? `ComboPack×${c.quantity}` : `${c.unitLabel}×${c.quantity}`))
        .join(', ')
        .slice(0, 80),
      deliveryPartnerName: '',
      deliveryPartnerPhone: '',
      deliveryBoyStatus: 'unassigned',
      createdAt: serverTimestamp(),
    };

    try {
      const ref = await addDoc(collection(db, 'bookings'), bookingPayload);
      const localOrderEntry = {
        ...bookingPayload,
        id: ref.id,
        docId: ref.id,
        createdAt: new Date().toISOString(),
      };
      const existingOrders = getLocalOrders();
      saveAllOrders([localOrderEntry, ...existingOrders]);

      setConfirmedOrder({
        orderId,
        total: cartSummary.totalAmount,
        paymentMethod: method,
        paymentId: isPaidOnline ? verifiedPaymentId : undefined,
        itemsCount: cartSummary.totalItems,
        summary: itemsSummaryText,
        eta: '30–45 Mins Local Delivery',
      });
      setCart(saveGroceryCart([]));
      setShowCartDrawer(false);
    } catch (err: any) {
      console.error('[Grocery Checkout] Failed saving order to collection "bookings":', {
        collection: 'bookings',
        code: err?.code,
        message: err?.message,
      });
      setCheckoutError(
        err?.message
          ? `Order could not be placed: ${err.message}`
          : 'Unable to send grocery order right now. Please try again.'
      );
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    setGatewayFailure(null);

    if (cart.length === 0) return;
    if (
      !checkoutForm.customerName.trim() ||
      checkoutForm.phoneNumber.trim().length < 8 ||
      !checkoutForm.address.trim()
    ) {
      setCheckoutError('Please enter your Name, Phone Number, and Local Delivery Address.');
      return;
    }

    if (checkoutForm.paymentMethod === 'COD') {
      await submitGroceryBooking({ paymentMethod: 'COD' });
      return;
    }

    setProcessingGateway(true);
    await runPaymentGatewaySdkCheckout({
      settings: latestSettingsRef.current,
      payableAmount: cartSummary.totalAmount,
      description: `Fresh Grocery Order (${cartSummary.totalItems} items)`,
      customerName: checkoutForm.customerName,
      phoneNumber: checkoutForm.phoneNumber,
      email: user?.email || '',
      productId: cart[0]?.itemId || 'grocery_basket',
      productName: `Grocery Basket (${cartSummary.totalItems} items)`,
      methodChannel: 'Gateway',
      themeColor: '#059669',
      onSuccess: async paymentId => {
        setProcessingGateway(false);
        await submitGroceryBooking({
          paymentMethod: 'ONLINE',
          gatewayVerified: true,
          paymentId,
        });
      },
      onFailure: failure => {
        setProcessingGateway(false);
        setGatewayFailure(failure);
      },
    });
  };

  if (!isGroceryEnabled) {
    return (
      <div className="theme-page min-h-screen pb-24">
        <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
            <h1 className="font-display text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
              Amal Fresh &amp; Grocery
            </h1>
            <div className="flex items-center gap-1.5">
              <ThemeSwitcher compact />
              <LanguageSelector compact />
            </div>
          </div>
        </header>
        <div className="max-w-lg mx-auto p-6 mt-8">
          <div className="theme-card rounded-2xl border p-8 text-center space-y-3">
            <p className="text-3xl">🛒</p>
            <h2 className="font-display text-lg font-extrabold text-[var(--text-primary)]">
              Grocery &amp; Daily Essentials Paused
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Our local express grocery section is currently hidden by the store admin. Browse our main cooling gear storefront anytime.
            </p>
            <Link
              to="/"
              className="inline-flex items-center justify-center theme-cta-btn h-10 px-5 rounded-xl text-xs font-extrabold"
            >
              Go to Store Home →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const gatewayMeta = parseGatewayMetaFromSettings(paymentSettings);

  return (
    <div className="theme-page min-h-screen pb-28">
      {/* Top Bar */}
      <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M5 10h14l-1.5 9h-11L5 10Z" />
                <path d="M9 10V7a3 3 0 0 1 6 0v3" />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-extrabold text-[var(--text-primary)] truncate leading-tight">
                Amal Fresh &amp; Mart
              </h1>
              <p className="text-[11px] font-bold text-emerald-600 truncate">
                30–45 Mins Local Delivery · Our Delivery Partner
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowLocationModal(true)}
              className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border theme-card text-[11px] font-bold max-w-[170px] truncate cursor-pointer"
            >
              <span>📍</span>
              <span className="truncate">
                {savedLocation?.displayName || 'Set Local Area'}
              </span>
            </button>
            <ThemeSwitcher compact />
            <LanguageSelector compact />
            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="h-8 sm:h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer tabular-nums shadow-2xs"
            >
              <span>🧺</span>
              <span>{cartSummary.totalItems}</span>
              {cartSummary.totalAmount > 0 && (
                <span className="hidden xs:inline">· ₹{cartSummary.totalAmount}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-4 pt-3 space-y-5">
        {/* Mobile Location Strip */}
        <button
          type="button"
          onClick={() => setShowLocationModal(true)}
          className="sm:hidden w-full theme-card border rounded-xl px-3 py-2 flex items-center justify-between text-xs cursor-pointer"
        >
          <span className="font-bold text-[var(--text-primary)] truncate">
            📍 Deliver to: {savedLocation?.displayName || 'Tap to choose local area'}
          </span>
          <span className="text-emerald-600 font-extrabold shrink-0 ml-2">Change</span>
        </button>

        {/* Order Confirmed Screen (if just placed) */}
        {confirmedOrder && (
          <section className="theme-card border border-emerald-300 bg-emerald-50/90 text-emerald-950 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-emerald-700">
                  {confirmedOrder.paymentMethod === 'COD'
                    ? '✓ Local COD Grocery Order Placed'
                    : '✓ Payment Successful & Grocery Order Confirmed'}
                </p>
                <h2 className="font-display text-lg font-extrabold mt-0.5">
                  Order #{confirmedOrder.orderId} · ₹{confirmedOrder.total}
                </h2>
                <p className="text-xs font-semibold text-emerald-900 mt-1">
                  {confirmedOrder.paymentMethod === 'COD'
                    ? `Cash on Delivery: Pay ₹${confirmedOrder.total} when our local delivery boy delivers your items (${confirmedOrder.eta}).`
                    : `Paid Online (${confirmedOrder.paymentId}). Being packed now for ${confirmedOrder.eta}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="text-xs font-bold text-emerald-800 hover:underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <p className="text-[11px] bg-white/80 rounded-xl p-2.5 border border-emerald-200 text-emerald-900">
              {confirmedOrder.summary}
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                to="/orders"
                className="inline-flex items-center justify-center h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
              >
                Track in My Orders →
              </Link>
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="h-9 px-4 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold cursor-pointer"
              >
                Order More Groceries
              </button>
            </div>
          </section>
        )}

        {/* Express Local Delivery Hero Banner */}
        <section className="relative rounded-2xl overflow-hidden border shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-12 bg-slate-900 text-white">
            <div className="md:col-span-7 p-5 sm:p-6 flex flex-col justify-center space-y-2.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                Express Delivery by Our Delivery Partner · 30–45 Mins
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold leading-tight">
                Fresh Groceries, Coastal Fish &amp; Daily Home Essentials
              </h2>
              <p className="text-xs sm:text-sm text-slate-200 max-w-xl">
                Handpicked daily essentials delivered directly from our store by our own trusted local delivery boys — pay online or Cash on Delivery.
              </p>
              <div className="pt-1 flex items-center gap-2 text-[11px] font-bold text-emerald-200">
                <span>⚡ 30–45 Mins Local Dispatch</span>
                <span>·</span>
                <span>💵 Cash on Delivery &amp; UPI Accepted</span>
              </div>
            </div>
            <div className="md:col-span-5 h-44 md:h-56 relative">
              <img
                src={GROCERY_EXPRESS_HERO_IMAGE}
                alt="Local delivery partner handing fresh grocery bag"
                className="w-full h-full object-cover"
              />
              <div className="hidden md:block absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-slate-900 to-transparent" />
            </div>
          </div>
        </section>

        {/* Search + Quick Category Cards */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search vegetables, fish, rice, dishwash..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border theme-card text-xs sm:text-sm outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <svg
                className="w-4 h-4 absolute left-3 top-3 opacity-50"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </div>
            <p className="text-xs font-bold text-[var(--text-muted)] tabular-nums">
              Showing {filteredItems.length} local items
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`rounded-2xl border p-3 text-left transition cursor-pointer flex flex-col justify-between ${
                selectedCategory === 'all'
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                  : 'theme-card hover:border-emerald-400'
              }`}
            >
              <span className="text-xs font-extrabold">All Daily Essentials</span>
              <span
                className={`text-[10.5px] font-semibold mt-1 ${
                  selectedCategory === 'all' ? 'text-emerald-100' : 'text-[var(--text-muted)]'
                }`}
              >
                {visibleItems.length} items ready
              </span>
            </button>

            {GROCERY_CATEGORIES.map(cat => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-2xl border p-2.5 text-left transition cursor-pointer flex items-center gap-2.5 ${
                    active
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/30'
                      : 'theme-card hover:border-emerald-400'
                  }`}
                >
                  <img
                    src={cat.imageUrl}
                    alt={cat.title}
                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-black/5"
                  />
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-extrabold leading-tight line-clamp-2">
                      {cat.title}
                    </p>
                    <p className="text-[10px] font-semibold text-emerald-700 truncate mt-0.5">
                      {cat.mlTitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Admin-Created Pre-Made Grocery Combo Packages / Family Boxes */}
        {paymentSettings.enableBundleBuilder !== false && visiblePackages.length > 0 && (
          <section className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <h2 className="font-display text-base sm:text-lg font-black text-[var(--text-primary)]">
                    🎁 Supermarket Combo Packs &amp; Family Boxes
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-muted)] font-medium">
                  Curated all-in-one grocery packs with maximum savings · Added directly to basket
                </p>
              </div>
              <span className="text-[11px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 px-2.5 py-1 rounded-full border border-emerald-300">
                {visiblePackages.length} Combo Packs Ready
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visiblePackages.map(pkg => {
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
                const itemsArray = pkg.itemsList
                  ? pkg.itemsList
                      .split(/[,;\n]+/)
                      .map(s => s.trim())
                      .filter(Boolean)
                  : [];

                return (
                  <article
                    key={pkg.id}
                    className="theme-card rounded-2xl border border-emerald-200/90 dark:border-emerald-800/40 overflow-hidden flex flex-col justify-between shadow-2xs hover:shadow-md transition group"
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

                      <div className="p-3.5 space-y-2.5">
                        <div>
                          <h3 className="font-display font-extrabold text-sm sm:text-base text-[var(--text-primary)] leading-tight">
                            {pkg.title}
                          </h3>
                          {pkg.malayalamTitle && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {pkg.malayalamTitle}
                            </p>
                          )}
                        </div>

                        {/* Included Items Pills/List */}
                        <div className="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl p-2.5 border border-emerald-100 dark:border-emerald-900/40 space-y-1.5">
                          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-300 flex items-center gap-1">
                            <span>📦</span> Included Inside:
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {itemsArray.slice(0, 5).map((item, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center text-[10px] font-medium bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 px-2 py-0.5 rounded-md border border-emerald-200/60 dark:border-emerald-800/60"
                              >
                                ✓ {item}
                              </span>
                            ))}
                            {itemsArray.length > 5 && (
                              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 px-1 py-0.5">
                                +{itemsArray.length - 5} more items
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 pt-0 space-y-2.5">
                      <div className="flex items-baseline justify-between pt-2 border-t border-[var(--border-subtle)]">
                        <div>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                              ₹{pkgFinalPrice}
                            </span>
                            {pkgOriginalPrice > pkgFinalPrice && (
                              <span className="text-xs text-[var(--text-muted)] line-through tabular-nums">
                                ₹{pkgOriginalPrice}
                              </span>
                            )}
                          </div>
                          {savings > 0 && (
                            <p className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400">
                              You save ₹{savings} on this box
                            </p>
                          )}
                        </div>

                        {/* Add to Cart / Quantity controls */}
                        <div>
                          {inCartQty > 0 ? (
                            <div className="inline-flex items-center rounded-xl bg-emerald-600 text-white text-xs font-extrabold shadow-xs">
                              <button
                                type="button"
                                onClick={() => updateCartPackage(pkg, -1)}
                                className="w-8 h-8 flex items-center justify-center hover:bg-emerald-700 rounded-l-xl cursor-pointer"
                                title="Decrease quantity"
                              >
                                −
                              </button>
                              <span className="w-7 text-center font-black tabular-nums">
                                {inCartQty}
                              </span>
                              <button
                                type="button"
                                disabled={pkg.stock > 0 && inCartQty >= pkg.stock}
                                onClick={() => updateCartPackage(pkg, 1)}
                                className="w-8 h-8 flex items-center justify-center hover:bg-emerald-700 rounded-r-xl cursor-pointer disabled:opacity-40"
                                title="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isOutOfStock}
                              onClick={() => updateCartPackage(pkg, 1)}
                              className="h-8 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
                            >
                              <span>+ Add Pack</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Quick List / Note Order Option */}
        {paymentSettings.enableQuickList !== false && (
          <Link
            to="/quick-list"
            className="bg-gradient-to-r from-teal-600 to-emerald-600 text-white p-3.5 sm:p-4 rounded-2xl shadow-xs hover:shadow-md transition flex items-center justify-between gap-3 group"
          >
            <div className="space-y-0.5">
              <span className="text-[9.5px] font-black uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded">
                📝 Quick Note Order
              </span>
              <h3 className="font-black text-sm sm:text-base leading-tight">
                Type Daily Grocery List (Malayalam / English)
              </h3>
              <p className="text-[11px] text-emerald-100">
                Type your daily essentials in simple text — our team packs and delivers!
              </p>
            </div>
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/20 group-hover:bg-white/30 flex items-center justify-center font-black text-sm sm:text-base shrink-0 transition">
              →
            </span>
          </Link>
        )}

        {/* Product Grid */}
        {filteredItems.length === 0 ? (
          <div className="theme-card rounded-2xl border p-8 text-center space-y-2">
            <p className="text-2xl">🧺</p>
            <p className="text-sm font-extrabold text-[var(--text-primary)]">
              No matching grocery items found
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Try another category or clear your search filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
              }}
              className="mt-2 h-9 px-4 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
            >
              Show All Groceries
            </button>
          </div>
        ) : (
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredItems.map(item => {
              const unitOpts =
                item.unitOptions && item.unitOptions.length > 0
                  ? item.unitOptions
                  : [
                      {
                        label: item.unit || '1kg',
                        price: item.price,
                        discountPrice: item.discountPrice,
                      },
                    ];
              const activeUnit = getActiveUnitOption(item);
              const salePrice =
                activeUnit.discountPrice > 0 ? activeUnit.discountPrice : activeUnit.price;
              const mrpPrice = Math.max(salePrice, activeUnit.price);
              const discountPct =
                mrpPrice > salePrice
                  ? Math.round(((mrpPrice - salePrice) / mrpPrice) * 100)
                  : 0;
              const inCartQty = getCartQuantity(item.id, activeUnit.label);
              const outOfStock = item.stock <= 0;
              const imgSrc = brokenImages[item.id]
                ? getGroceryCategoryImage(item.category)
                : item.imageUrl || getGroceryCategoryImage(item.category);

              return (
                <article
                  key={item.id}
                  className="theme-card rounded-2xl border overflow-hidden flex flex-col justify-between shadow-2xs"
                >
                  <div>
                    <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                      <img
                        src={imgSrc}
                        alt={item.name}
                        onError={() =>
                          setBrokenImages(prev => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                      {discountPct > 0 && (
                        <span className="absolute top-2 left-2 bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-md shadow-xs tabular-nums">
                          {discountPct}% OFF
                        </span>
                      )}
                      {outOfStock && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <span className="bg-white text-slate-900 text-[11px] font-black px-2.5 py-1 rounded-lg">
                            Out of Stock
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3 space-y-2">
                      <p className="text-[10.5px] font-bold text-emerald-700 truncate">
                        ⚡ {item.deliveryEta || '30–45 Mins Local Delivery'}
                      </p>
                      <div>
                        <h3 className="text-xs sm:text-[13px] font-extrabold text-[var(--text-primary)] leading-snug line-clamp-2">
                          {item.name}
                        </h3>
                        {item.malayalamName && (
                          <p className="text-[11px] font-semibold text-[var(--text-muted)] truncate mt-0.5">
                            {item.malayalamName}
                          </p>
                        )}
                      </div>

                      {/* Weight / Unit Options */}
                      <div className="flex flex-wrap gap-1">
                        {unitOpts.map(opt => {
                          const isSelected = opt.label === activeUnit.label;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setSelectedUnits(prev => ({ ...prev, [item.id]: opt.label }))
                              }
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition cursor-pointer tabular-nums ${
                                isSelected
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-emerald-400'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2">
                    <div className="tabular-nums">
                      <span className="text-sm sm:text-base font-black text-[var(--text-primary)]">
                        ₹{salePrice}
                      </span>
                      {mrpPrice > salePrice && (
                        <span className="text-[11px] line-through text-[var(--text-muted)] ml-1">
                          ₹{mrpPrice}
                        </span>
                      )}
                    </div>

                    {outOfStock ? (
                      <span className="text-[11px] font-bold text-rose-600">Sold Out</span>
                    ) : inCartQty > 0 ? (
                      <div className="inline-flex items-center rounded-xl bg-emerald-600 text-white font-extrabold text-xs overflow-hidden shadow-xs">
                        <button
                          type="button"
                          onClick={() => updateCartItem(item, activeUnit, -1)}
                          className="w-7 h-8 hover:bg-emerald-700 flex items-center justify-center cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          −
                        </button>
                        <span className="w-6 text-center tabular-nums">{inCartQty}</span>
                        <button
                          type="button"
                          onClick={() => updateCartItem(item, activeUnit, 1)}
                          className="w-7 h-8 hover:bg-emerald-700 flex items-center justify-center cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateCartItem(item, activeUnit, 1)}
                        className="h-8 px-3.5 rounded-xl border border-emerald-600 text-emerald-700 hover:bg-emerald-600 hover:text-white font-extrabold text-xs transition cursor-pointer"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {/* Sticky Floating Basket Bar above Bottom Nav */}
      {cartSummary.totalItems > 0 && !showCartDrawer && (
        <div className="fixed bottom-16 left-0 right-0 px-3 z-40 pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl px-4 py-3 shadow-xl flex items-center justify-between gap-3 transition cursor-pointer"
            >
              <div className="text-left">
                <p className="text-xs font-extrabold tabular-nums">
                  {cartSummary.totalItems} {cartSummary.totalItems === 1 ? 'Item' : 'Items'} · ₹
                  {cartSummary.totalAmount}
                  {cartSummary.totalSavings > 0 && (
                    <span className="text-emerald-200 font-bold ml-1.5">
                      (Save ₹{cartSummary.totalSavings})
                    </span>
                  )}
                </p>
                <p className="text-[10.5px] text-emerald-100 font-semibold">
                  30–45 Mins Local Delivery by Our Delivery Partner
                </p>
              </div>
              <span className="bg-white text-emerald-800 text-xs font-black px-3.5 py-1.5 rounded-xl shrink-0">
                Checkout →
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Grocery Basket & Express Checkout Drawer */}
      {showCartDrawer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[150] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="theme-card w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-base font-extrabold text-[var(--text-primary)]">
                  🧺 Fresh Grocery Basket ({cartSummary.totalItems})
                </h2>
                <p className="text-[11px] font-bold text-emerald-600">
                  Express 30–45 Mins Local Delivery · Free Doorstep Delivery
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCartDrawer(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-3xl">🧺</p>
                <p className="text-xs font-bold text-[var(--text-muted)]">
                  Your grocery basket is empty. Add fresh vegetables, fish, rice, or essentials first.
                </p>
              </div>
            ) : (
              <form onSubmit={handleCheckoutSubmit} className="space-y-4">
                {/* Itemized List */}
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {cart.map(entry => {
                    const matchedItem = items.find(i => i.id === entry.itemId);
                    const matchedPkg = packages.find(p => p.id === entry.itemId);
                    return (
                      <div
                        key={entry.key}
                        className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-[var(--border-subtle)]"
                      >
                        <img
                          src={entry.imageUrl}
                          alt={entry.name}
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                            {entry.isPackage ? `🎁 ${entry.name}` : entry.name}
                          </p>
                          {entry.isPackage && entry.itemsList && (
                            <p className="text-[10px] text-emerald-700 dark:text-emerald-400 line-clamp-1">
                              Includes: {entry.itemsList}
                            </p>
                          )}
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {entry.unitLabel} · ₹{entry.price} each{' '}
                            {entry.originalPrice > entry.price && (
                              <span className="line-through text-slate-400">
                                ₹{entry.originalPrice}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="inline-flex items-center rounded-lg bg-emerald-600 text-white text-xs font-extrabold">
                          <button
                            type="button"
                            onClick={() => {
                              if (entry.isPackage) {
                                if (matchedPkg) {
                                  updateCartPackage(matchedPkg, -1);
                                } else {
                                  const next = cart
                                    .map(c =>
                                      c.key === entry.key ? { ...c, quantity: c.quantity - 1 } : c
                                    )
                                    .filter(c => c.quantity > 0);
                                  setCart(saveGroceryCart(next));
                                }
                              } else if (matchedItem) {
                                updateCartItem(
                                  matchedItem,
                                  {
                                    label: entry.unitLabel,
                                    price: entry.originalPrice,
                                    discountPrice: entry.price,
                                  },
                                  -1
                                );
                              } else {
                                const next = cart
                                  .map(c =>
                                    c.key === entry.key ? { ...c, quantity: c.quantity - 1 } : c
                                  )
                                  .filter(c => c.quantity > 0);
                                setCart(saveGroceryCart(next));
                              }
                            }}
                            className="w-6 h-7 hover:bg-emerald-700 cursor-pointer"
                          >
                            −
                          </button>
                          <span className="w-6 text-center tabular-nums">{entry.quantity}</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (entry.isPackage) {
                                if (matchedPkg) {
                                  updateCartPackage(matchedPkg, 1);
                                } else {
                                  const next = cart.map(c =>
                                    c.key === entry.key ? { ...c, quantity: c.quantity + 1 } : c
                                  );
                                  setCart(saveGroceryCart(next));
                                }
                              } else if (matchedItem) {
                                updateCartItem(
                                  matchedItem,
                                  {
                                    label: entry.unitLabel,
                                    price: entry.originalPrice,
                                    discountPrice: entry.price,
                                  },
                                  1
                                );
                              } else {
                                const next = cart.map(c =>
                                  c.key === entry.key ? { ...c, quantity: c.quantity + 1 } : c
                                );
                                setCart(saveGroceryCart(next));
                              }
                            }}
                            className="w-6 h-7 hover:bg-emerald-700 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Delivery Address Form */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[var(--text-primary)]">
                      Local Delivery Address
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="text-emerald-600 font-extrabold hover:underline cursor-pointer"
                    >
                      📍 Pick GPS Location
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Full Name"
                      value={checkoutForm.customerName}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, customerName: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                      type="tel"
                      required
                      placeholder="Mobile Number (10 digits)"
                      value={checkoutForm.phoneNumber}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, phoneNumber: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="House / Landmark / Street"
                      value={checkoutForm.address}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, address: e.target.value }))
                      }
                      className="col-span-2 h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                      type="text"
                      placeholder="Pincode"
                      value={checkoutForm.pincode}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, pincode: e.target.value }))
                      }
                      className="h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* Payment Method Selection */}
                <div className="space-y-2 text-xs">
                  <p className="font-extrabold text-[var(--text-primary)]">Payment Method</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {codAllowed && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutForm(prev => ({ ...prev, paymentMethod: 'COD' }));
                          setGatewayFailure(null);
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          checkoutForm.paymentMethod === 'COD'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/30'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        <p className="font-extrabold">💵 Cash on Delivery (COD)</p>
                        <p className="text-[10.5px] opacity-80 mt-0.5">
                          Pay our local delivery boy on delivery
                        </p>
                      </button>
                    )}

                    {onlineAllowed && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutForm(prev => ({ ...prev, paymentMethod: 'ONLINE' }));
                          setGatewayFailure(null);
                        }}
                        className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                          checkoutForm.paymentMethod === 'ONLINE'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/30'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        <p className="font-extrabold">💳 Online Pay (UPI / Card)</p>
                        <p className="text-[10.5px] opacity-80 mt-0.5">
                          {gatewayMeta.hasApiKey
                            ? 'Instant gateway checkout'
                            : 'Requires Admin API Key'}
                        </p>
                      </button>
                    )}
                  </div>

                  {checkoutForm.paymentMethod === 'ONLINE' && !gatewayMeta.hasApiKey && (
                    <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                      Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel, or select Cash on Delivery (COD).
                    </p>
                  )}
                </div>

                {gatewayFailure && (
                  <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                    {gatewayFailure.message}
                  </p>
                )}

                {checkoutError && (
                  <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                    {checkoutError}
                  </p>
                )}

                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-sm font-black tabular-nums">
                    <span>Payable Total</span>
                    <span className="text-emerald-700">₹{cartSummary.totalAmount}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingOrder || processingGateway || (!codAllowed && !onlineAllowed)}
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-md transition disabled:opacity-60 cursor-pointer tabular-nums"
                  >
                    {processingGateway
                      ? 'Opening Payment Gateway...'
                      : submittingOrder
                        ? 'Placing Local Grocery Order...'
                        : checkoutForm.paymentMethod === 'ONLINE'
                          ? `Pay ₹${cartSummary.totalAmount}`
                          : `Confirm COD Order · ₹${cartSummary.totalAmount}`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <LocationPickerModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
        onSaved={loc => {
          setSavedLocation(loc);
          setCheckoutForm(prev => ({
            ...prev,
            address: loc.fullAddress || prev.address,
            pincode: loc.pincode || prev.pincode,
          }));
        }}
        title="Set Local Grocery Delivery Location"
      />
    </div>
  );
}
