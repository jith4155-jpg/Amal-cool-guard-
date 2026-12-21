import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, mapGroceryItemFromDb, mapGroceryPackageFromDb, toAppUser } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ThemeSwitcher } from '../context/ThemeContext';
import { LanguageSelector, useLanguage } from '../context/LanguageContext';
import LocationPickerModal from './LocationPickerModal';
import {
  GROCERY_CATEGORIES,
  GROCERY_EXPRESS_HERO_IMAGE,
  calculateGroceryDeliveryFee,
  calculateProportionalPrice,
  getCompatibleUnits,
  getDeletedGroceryIds,
  getDeletedGroceryPackageIds,
  getGroceryCart,
  getGroceryCategoryImage,
  getItemBaseRate,
  getLocalGroceryItems,
  getLocalGroceryPackages,
  getPackagePackItems,
  mergeRemoteGroceryItems,
  mergeRemoteGroceryPackages,
  parseWeightExpression,
  saveGroceryCart,
  syncDeletedGroceryIds,
  syncDeletedGroceryPackageIds,
  type GroceryCartEntry,
  type GroceryCategory,
  type GroceryItem,
  type GroceryPackage,
  type GroceryUnitKind,
  type GroceryUnitOption,
} from '../utils/groceryStore';
import {
  getLocalOrders,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isGrocerySectionEnabled,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  saveAllOrders,
  shouldSkipRemotePaymentSnapshot,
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

const ORDERED_CATEGORY_IDS: GroceryCategory[] = [
  'Rice, Grains & Staples',
  'Vegetables & Fruits',
  'Fresh Fish & Meat',
  'Oil & Masala',
  'Household & Daily Essentials',
];

export default function GroceryView() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { lang } = useLanguage();
  const isMl = lang === 'ml';

  const [items, setItems] = useState<GroceryItem[]>(() => getLocalGroceryItems());
  const [packages, setPackages] = useState<GroceryPackage[]>(() => getLocalGroceryPackages());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const latestSettingsRef = useRef<StorePaymentSettings>(paymentSettings);
  latestSettingsRef.current = paymentSettings;

  const [selectedCategory, setSelectedCategory] = useState<'all' | GroceryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [itemSelections, setItemSelections] = useState<
    Record<
      string,
      {
        mode: 'preset' | 'custom';
        presetLabel: string;
        customAmount: string;
        customUnit: GroceryUnitKind;
      }
    >
  >({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [cart, setCart] = useState<GroceryCartEntry[]>(() => getGroceryCart());

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [savedLocation, setSavedLocation] = useState<SavedDeliveryLocation | null>(() =>
    getSavedDeliveryLocation()
  );

  const [showCartDrawer, setShowCartDrawer] = useState(false);
  const [showLiveBill, setShowLiveBill] = useState(false);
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
    deliveryCharge: number;
    paymentMethod: 'COD' | 'ONLINE';
    paymentId?: string;
    itemsCount: number;
    summary: string;
    eta: string;
  } | null>(null);

  const storeBrandName = isMl ? 'അമൽ ഡെയ്‌ലി മാർട്ട്' : 'Amal Daily Mart';

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMl
      ? 'അമൽ ഡെയ്‌ലി മാർട്ട് — ഹൈപ്പർലോക്കൽ ഗ്രോസറി & നിത്യോപയോഗ സാധനങ്ങൾ'
      : 'Amal Daily Mart — Hyperlocal Grocery & Daily Essentials';
    return () => {
      document.title = prevTitle;
    };
  }, [isMl]);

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
    let isMounted = true;
    const syncLocal = () => {
      if (!isMounted) return;
      setItems(getLocalGroceryItems());
      setPackages(getLocalGroceryPackages());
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

    const unsubItems = onSnapshot(
      collection(db, 'grocery_items'),
      snap => {
        const fetched = snap.docs.map(d => mapGroceryItemFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedGroceryIds().length > 0) ||
          localStorage.getItem('amal_grocery_items_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setItems(mergeRemoteGroceryItems(fetched, hasClearedHistory));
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
        const fetched = snap.docs.map(d => mapGroceryPackageFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedGroceryPackageIds().length > 0) ||
          localStorage.getItem('amal_grocery_packages_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setPackages(mergeRemoteGroceryPackages(fetched, hasClearedHistory));
        } else {
          setPackages(getLocalGroceryPackages());
        }
      },
      () => {
        setPackages(getLocalGroceryPackages());
      }
    );

    const paymentDocRef = doc(db, 'settings', 'payment');

    const applyRemotePaymentData = (remoteData: Partial<StorePaymentSettings>) => {
      if (Array.isArray(remoteData.deletedGroceryIds)) {
        syncDeletedGroceryIds(remoteData.deletedGroceryIds);
        setItems(getLocalGroceryItems());
      }
      if (Array.isArray(remoteData.deletedGroceryPackageIds)) {
        syncDeletedGroceryPackageIds(remoteData.deletedGroceryPackageIds);
        setPackages(getLocalGroceryPackages());
      }
      const merged = mergeRemotePaymentSettings(remoteData);
      latestSettingsRef.current = merged;
      setPaymentSettings(merged);
    };

    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          applyRemotePaymentData(snap.data() as Partial<StorePaymentSettings>);
          markRemotePaymentSettingsConfirmed();
          setRemoteReady(true);
        } else if (localStorage.getItem('amal_payment_settings')) {
          setRemoteReady(true);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        if (localStorage.getItem('amal_payment_settings')) {
          setRemoteReady(true);
        }
      });

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        applyRemotePaymentData(snap.data() as Partial<StorePaymentSettings>);
        setRemoteReady(true);
      },
      () => {
        // Keep local settings gracefully
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubItems();
      unsubPackages();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const orderedCategories = useMemo(() => {
    const byId = new Map(GROCERY_CATEGORIES.map(c => [c.id, c]));
    return ORDERED_CATEGORY_IDS.map(id => byId.get(id)).filter(
      (c): c is (typeof GROCERY_CATEGORIES)[number] => Boolean(c)
    );
  }, []);

  const isGroceryEnabled = isGrocerySectionEnabled(paymentSettings);

  useEffect(() => {
    if (remoteReady && !isGroceryEnabled) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, isGroceryEnabled, navigate]);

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
      const catMeta = GROCERY_CATEGORIES.find(c => c.id === it.category);
      return (
        it.name.toLowerCase().includes(q) ||
        (it.malayalamName || '').toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (catMeta?.title || '').toLowerCase().includes(q) ||
        (catMeta?.mlTitle || '').toLowerCase().includes(q) ||
        (it.unitOptions || []).some(u => u.label.toLowerCase().includes(q))
      );
    });
  }, [visibleItems, selectedCategory, searchQuery]);

  const getItemPrimaryName = (item: { name: string; malayalamName?: string }) =>
    isMl ? item.malayalamName?.trim() || item.name : item.name;

  const getItemSecondaryName = (item: { name: string; malayalamName?: string }) => {
    const ml = item.malayalamName?.trim() || '';
    if (isMl) return ml && ml !== item.name ? item.name : '';
    return ml && ml !== item.name ? ml : '';
  };

  const getPkgPrimaryTitle = (pkg: GroceryPackage) =>
    isMl ? pkg.malayalamTitle?.trim() || pkg.title : pkg.title;

  const resolveItemSelection = (item: GroceryItem) => {
    const baseRate = getItemBaseRate(item);
    const opts =
      item.unitOptions && item.unitOptions.length > 0
        ? item.unitOptions
        : [
            {
              label: item.unit || baseRate.unitLabel || '1kg',
              price: item.price,
              discountPrice: item.discountPrice,
            },
          ];
    const existingCartEntry = cart.find(c => !c.isPackage && c.itemId === item.id);
    const saved = itemSelections[item.id];

    let sel = saved;
    if (!sel) {
      if (existingCartEntry) {
        const matchedPreset = opts.find(
          o => o.label.toLowerCase() === existingCartEntry.unitLabel.toLowerCase()
        );
        if (matchedPreset) {
          const parsed = parseWeightExpression(matchedPreset.label);
          sel = {
            mode: 'preset',
            presetLabel: matchedPreset.label,
            customAmount: parsed ? String(parsed.amount) : '1',
            customUnit: parsed ? parsed.unit : baseRate.parsed.unit,
          };
        } else {
          const parsed = parseWeightExpression(existingCartEntry.unitLabel);
          sel = {
            mode: 'custom',
            presetLabel: opts[0].label,
            customAmount: parsed ? String(parsed.amount) : '1',
            customUnit: parsed ? parsed.unit : baseRate.parsed.unit,
          };
        }
      } else {
        const firstOpt = opts[0];
        const parsed = parseWeightExpression(firstOpt.label);
        sel = {
          mode: 'preset',
          presetLabel: firstOpt.label,
          customAmount: parsed ? String(parsed.amount) : '1',
          customUnit: parsed ? parsed.unit : baseRate.parsed.unit,
        };
      }
    }

    if (sel.mode === 'custom') {
      const num = Number(sel.customAmount);
      if (!Number.isFinite(num) || num <= 0) {
        return {
          selection: sel,
          unitOpts: opts,
          unitLabel: `${sel.customAmount || '0'} ${sel.customUnit}`,
          salePrice: 0,
          mrpPrice: 0,
          isValidWeight: false,
        };
      }
      const calc = calculateProportionalPrice(item, num, sel.customUnit);
      return {
        selection: sel,
        unitOpts: opts,
        unitLabel: calc.unitLabel,
        salePrice: calc.salePrice,
        mrpPrice: calc.mrpPrice,
        isValidWeight: true,
      };
    }

    const activePreset = opts.find(o => o.label === sel.presetLabel) || opts[0];
    const salePrice =
      activePreset.discountPrice > 0 ? activePreset.discountPrice : activePreset.price;
    const mrpPrice = Math.max(salePrice, activePreset.price);
    return {
      selection: sel,
      unitOpts: opts,
      unitLabel: activePreset.label,
      salePrice,
      mrpPrice,
      isValidWeight: true,
    };
  };

  const getItemCartQuantity = (itemId: string): number => {
    return cart.find(c => !c.isPackage && c.itemId === itemId)?.quantity || 0;
  };

  const getPackageCartQuantity = (pkgId: string): number => {
    const key = `pkg::${pkgId}`;
    return cart.find(c => c.key === key)?.quantity || 0;
  };

  const syncCartVariantInPlace = (
    item: GroceryItem,
    unitLabel: string,
    salePrice: number,
    mrpPrice: number
  ) => {
    const existing = cart.find(c => !c.isPackage && c.itemId === item.id);
    if (!existing) return;
    const canonicalKey = `item::${item.id}`;
    const nextCart = cart.map(c =>
      !c.isPackage && c.itemId === item.id
        ? {
            ...c,
            key: canonicalKey,
            unitLabel,
            price: salePrice,
            originalPrice: Math.max(salePrice, mrpPrice),
          }
        : c
    );
    setCart(saveGroceryCart(nextCart));
  };

  const handleSelectPreset = (item: GroceryItem, opt: GroceryUnitOption) => {
    const parsed = parseWeightExpression(opt.label);
    const fallbackUnit = getItemBaseRate(item).parsed.unit;
    const salePrice = opt.discountPrice > 0 ? opt.discountPrice : opt.price;
    const mrpPrice = Math.max(salePrice, opt.price);
    setItemSelections(prev => ({
      ...prev,
      [item.id]: {
        mode: 'preset',
        presetLabel: opt.label,
        customAmount: parsed ? String(parsed.amount) : '1',
        customUnit: parsed ? parsed.unit : fallbackUnit,
      },
    }));
    syncCartVariantInPlace(item, opt.label, salePrice, mrpPrice);
  };

  const handleCustomAmountChange = (item: GroceryItem, rawAmount: string) => {
    const current = resolveItemSelection(item).selection;
    const nextSel = {
      ...current,
      mode: 'custom' as const,
      customAmount: rawAmount,
    };
    setItemSelections(prev => ({ ...prev, [item.id]: nextSel }));
    const parsedNum = Number(rawAmount);
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      const calc = calculateProportionalPrice(item, parsedNum, nextSel.customUnit);
      syncCartVariantInPlace(item, calc.unitLabel, calc.salePrice, calc.mrpPrice);
    }
  };

  const handleCustomUnitChange = (item: GroceryItem, nextUnit: GroceryUnitKind) => {
    const current = resolveItemSelection(item).selection;
    const nextSel = {
      ...current,
      mode: 'custom' as const,
      customUnit: nextUnit,
    };
    setItemSelections(prev => ({ ...prev, [item.id]: nextSel }));
    const parsedNum = Number(nextSel.customAmount);
    if (Number.isFinite(parsedNum) && parsedNum > 0) {
      const calc = calculateProportionalPrice(item, parsedNum, nextUnit);
      syncCartVariantInPlace(item, calc.unitLabel, calc.salePrice, calc.mrpPrice);
    }
  };

  const updateCartItem = (item: GroceryItem, unitOpt: GroceryUnitOption, delta: number) => {
    const canonicalKey = `item::${item.id}`;
    const existing = cart.find(c => !c.isPackage && c.itemId === item.id);
    const salePrice = unitOpt.discountPrice > 0 ? unitOpt.discountPrice : unitOpt.price;
    const mrpPrice = Math.max(salePrice, unitOpt.price);
    let nextCart: GroceryCartEntry[];

    if (!existing && delta > 0) {
      nextCart = [
        ...cart,
        {
          key: canonicalKey,
          itemId: item.id,
          name: item.name,
          malayalamName: item.malayalamName,
          category: item.category,
          unitLabel: unitOpt.label,
          price: salePrice,
          originalPrice: mrpPrice,
          quantity: 1,
          imageUrl: item.imageUrl || getGroceryCategoryImage(item.category),
        },
      ];
    } else if (existing) {
      const nextQty = existing.quantity + delta;
      if (nextQty <= 0) {
        nextCart = cart.filter(c => !(!c.isPackage && c.itemId === item.id));
      } else {
        const capped = item.stock > 0 ? Math.min(item.stock, nextQty) : nextQty;
        nextCart = cart.map(c =>
          !c.isPackage && c.itemId === item.id
            ? {
                ...c,
                key: canonicalKey,
                unitLabel: unitOpt.label,
                price: salePrice,
                originalPrice: mrpPrice,
                quantity: capped,
              }
            : c
        );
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

  const adjustEntryQuantity = (entry: GroceryCartEntry, delta: number) => {
    const matchedItem = items.find(i => i.id === entry.itemId);
    const matchedPkg = packages.find(p => p.id === entry.itemId);
    if (entry.isPackage) {
      if (matchedPkg) {
        updateCartPackage(matchedPkg, delta);
        return;
      }
    } else if (matchedItem) {
      updateCartItem(
        matchedItem,
        {
          label: entry.unitLabel,
          price: entry.originalPrice,
          discountPrice: entry.price,
        },
        delta
      );
      return;
    }
    const next = cart
      .map(c => (c.key === entry.key ? { ...c, quantity: c.quantity + delta } : c))
      .filter(c => c.quantity > 0);
    setCart(saveGroceryCart(next));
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

  const deliveryInfo = useMemo(
    () => calculateGroceryDeliveryFee(cartSummary.totalAmount, paymentSettings),
    [cartSummary.totalAmount, paymentSettings]
  );

  const deliveryPolicyLabel = useMemo(() => {
    if (deliveryInfo.mode === 'free' || (deliveryInfo.mode === 'fixed' && deliveryInfo.configuredFee === 0)) {
      return isMl ? 'സൗജന്യ ലോക്കൽ ഡെലിവറി' : 'FREE Local Delivery';
    }
    if (deliveryInfo.mode === 'fixed') {
      return isMl
        ? `ഡെലിവറി ചാർജ്: ₹${deliveryInfo.configuredFee}`
        : `Delivery Charge: ₹${deliveryInfo.configuredFee}`;
    }
    if (deliveryInfo.isFree) {
      return isMl
        ? `സൗജന്യ ഡെലിവറി (₹${deliveryInfo.freeThreshold}+ ഓർഡറുകൾക്ക്)`
        : `FREE Delivery (Orders ₹${deliveryInfo.freeThreshold}+)`;
    }
    return isMl
      ? `₹${deliveryInfo.freeThreshold}-ന് മുകളിൽ സൗജന്യം (അല്ലെങ്കിൽ ₹${deliveryInfo.configuredFee})`
      : `FREE above ₹${deliveryInfo.freeThreshold} (else ₹${deliveryInfo.configuredFee})`;
  }, [deliveryInfo, isMl]);

  const grandTotal = cartSummary.totalAmount + deliveryInfo.deliveryFee;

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
        message: isMl
          ? 'പേയ്‌മെന്റ് പരാജയപ്പെട്ടു അല്ലെങ്കിൽ റദ്ദാക്കി — ഓർഡർ നൽകിയിട്ടില്ല'
          : 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    const cleanName = checkoutForm.customerName.trim();
    const cleanPhone = checkoutForm.phoneNumber.trim();
    const cleanAddress = checkoutForm.address.trim();
    const cleanPincode = checkoutForm.pincode.trim();

    if (!cleanName || cleanPhone.length < 8 || !cleanAddress) {
      setCheckoutError(
        isMl
          ? 'ദയവായി നിങ്ങളുടെ പേര്, മൊബൈൽ നമ്പർ, ഡെലിവറി വിലാസം എന്നിവ നൽകുക.'
          : 'Please enter your name, mobile number, and local delivery address.'
      );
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
          : `${getItemPrimaryName(c)} (${c.unitLabel} × ${c.quantity}) ₹${c.price * c.quantity}`
      )
      .join(', ')
      .slice(0, 2000);
    const headlineTitle =
      cart.length === 1
        ? `${getItemPrimaryName(cart[0])} (${cart[0].unitLabel})`
        : `${cart.length} ${isMl ? 'സാധനങ്ങൾ' : 'Items'}: ${getItemPrimaryName(cart[0])} + ${cart.length - 1} ${isMl ? 'കൂടുതൽ' : 'more'}`;
    const firstImg = cart[0]?.imageUrl || GROCERY_EXPRESS_HERO_IMAGE;
    const safeImg = typeof firstImg === 'string' && firstImg.length <= 800000 ? firstImg : '';

    const isPaidOnline = method === 'ONLINE' && options?.gatewayVerified && verifiedPaymentId;
    const latestDeliveryCalc = calculateGroceryDeliveryFee(
      cartSummary.totalAmount,
      latestSettingsRef.current
    );
    const finalPayableTotal = cartSummary.totalAmount + latestDeliveryCalc.deliveryFee;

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
      deliveryCharge: latestDeliveryCalc.deliveryFee,
      estimatedDeliveryDays: isMl ? '30–45 മിനിറ്റ് ലോക്കൽ ഡെലിവറി' : '30–45 Mins Local Delivery',
      price: finalPayableTotal,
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
      pickupAddress: latestSettingsRef.current.pickupAddress || latestSettingsRef.current.pickupName || 'Amal Daily Mart Hub',
      pickupLat: latestSettingsRef.current.pickupLat ?? 11.2588,
      pickupLng: latestSettingsRef.current.pickupLng ?? 75.7804,
      ...(savedLocation?.lat != null ? { dropLat: savedLocation.lat } : {}),
      ...(savedLocation?.lng != null ? { dropLng: savedLocation.lng } : {}),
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
        total: finalPayableTotal,
        deliveryCharge: latestDeliveryCalc.deliveryFee,
        paymentMethod: method,
        paymentId: isPaidOnline ? verifiedPaymentId : undefined,
        itemsCount: cartSummary.totalItems,
        summary: itemsSummaryText,
        eta: isMl ? '30–45 മിനിറ്റിൽ ലോക്കൽ ഡെലിവറി' : '30–45 Mins Local Delivery',
      });
      setCart(saveGroceryCart([]));
      setShowCartDrawer(false);
      setShowLiveBill(false);
    } catch (err: any) {
      console.error('[Amal Daily Mart Checkout] Failed saving order to collection "bookings":', {
        collection: 'bookings',
        code: err?.code,
        message: err?.message,
      });
      setCheckoutError(
        err?.message
          ? `Order could not be placed: ${err.message}`
          : isMl
            ? 'ഓർഡർ നൽകാൻ സാധിച്ചില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.'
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
      setCheckoutError(
        isMl
          ? 'ദയവായി നിങ്ങളുടെ പേര്, മൊബൈൽ നമ്പർ, ഡെലിവറി വിലാസം എന്നിവ നൽകുക.'
          : 'Please enter your Name, Phone Number, and Local Delivery Address.'
      );
      return;
    }

    if (checkoutForm.paymentMethod === 'COD') {
      await submitGroceryBooking({ paymentMethod: 'COD' });
      return;
    }

    let freshSettings = latestSettingsRef.current;
    try {
      const paymentDocRef = doc(db, 'settings', 'payment');
      const snap = await getDocFromServer(paymentDocRef).catch(() => getDoc(paymentDocRef));
      if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
        freshSettings = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        setPaymentSettings(freshSettings);
        latestSettingsRef.current = freshSettings;
      }
    } catch {
      // fall back to latest loaded settings
    }

    const latestDeliveryCalc = calculateGroceryDeliveryFee(
      cartSummary.totalAmount,
      freshSettings
    );
    const payableGrandTotal = cartSummary.totalAmount + latestDeliveryCalc.deliveryFee;

    const freshGatewayMeta = parseGatewayMetaFromSettings(freshSettings);
    if (!freshGatewayMeta.hasApiKey) {
      setGatewayFailure({
        code: 'API_KEY_MISSING',
        message: isMl
          ? 'ഓൺലൈൻ പേയ്‌മെന്റ് ഗേറ്റ്‌വേ ഇപ്പോൾ സജീവമല്ല. ക്യാഷ് ഓൺ ഡെലിവറി (COD) തിരഞ്ഞെടുക്കുക.'
          : 'Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel, or select Cash on Delivery (COD).',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    setProcessingGateway(true);
    await runPaymentGatewaySdkCheckout({
      settings: freshSettings,
      payableAmount: payableGrandTotal,
      description: `${storeBrandName} (${cartSummary.totalItems} ${isMl ? 'സാധനങ്ങൾ' : 'items'})`,
      customerName: checkoutForm.customerName,
      phoneNumber: checkoutForm.phoneNumber,
      email: user?.email || '',
      productId: cart[0]?.itemId || 'grocery_basket',
      productName: `${storeBrandName} (${cartSummary.totalItems} items)`,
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

  const gatewayMeta = parseGatewayMetaFromSettings(paymentSettings);
  const quickSearchChips = isMl
    ? [
        { label: 'മട്ട അരി', query: 'മട്ട അരി' },
        { label: 'ജയ അരി', query: 'ജയ അരി' },
        { label: 'പഞ്ചസാര', query: 'പഞ്ചസാര' },
        { label: 'തക്കാളി', query: 'തക്കാളി' },
        { label: 'വെളിച്ചെണ്ണ', query: 'വെളിച്ചെണ്ണ' },
        { label: 'ചിക്കൻ', query: 'ചിക്കൻ' },
        { label: 'മത്തി', query: 'മത്തി' },
      ]
    : [
        { label: 'Matta Rice', query: 'Matta Rice' },
        { label: 'Jaya Rice', query: 'Jaya Rice' },
        { label: 'Sugar', query: 'Sugar' },
        { label: 'Tomato', query: 'Tomato' },
        { label: 'Coconut Oil', query: 'Coconut Oil' },
        { label: 'Chicken', query: 'Chicken' },
        { label: 'Sardines', query: 'Sardines' },
      ];

  if (!remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isGroceryEnabled) {
    return null;
  }

  return (
    <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-32">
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
                {storeBrandName}
              </h1>
              <p className="text-[11px] font-bold text-emerald-600 truncate">
                {isMl
                  ? '30–45 മിനിറ്റിനുള്ളിൽ ഡെലിവറി'
                  : '30–45 Mins Local Delivery'}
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
                {savedLocation?.displayName || (isMl ? 'സ്ഥലം തിരഞ്ഞെടുക്കുക' : 'Set Local Area')}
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
                <span className="hidden xs:inline">· ₹{grandTotal}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-4 pt-3 space-y-4">
        {/* Mobile Location Strip */}
        <button
          type="button"
          onClick={() => setShowLocationModal(true)}
          className="sm:hidden w-full theme-card border rounded-xl px-3 py-2 flex items-center justify-between text-xs cursor-pointer"
        >
          <span className="font-bold text-[var(--text-primary)] truncate">
            📍 {isMl ? 'ഡെലിവറി സ്ഥലം' : 'Deliver to'}:{' '}
            {savedLocation?.displayName ||
              (isMl ? 'സ്ഥലം തിരഞ്ഞെടുക്കാൻ ടാപ്പ് ചെയ്യുക' : 'Tap to choose local area')}
          </span>
          <span className="text-emerald-600 font-extrabold shrink-0 ml-2">
            {isMl ? 'മാറ്റുക' : 'Change'}
          </span>
        </button>

        {/* Order Confirmed Screen (if just placed) */}
        {confirmedOrder && (
          <section className="theme-card border border-emerald-300 bg-emerald-50/90 text-emerald-950 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-black uppercase tracking-wider text-emerald-700">
                  {confirmedOrder.paymentMethod === 'COD'
                    ? isMl
                      ? `✓ ${storeBrandName} COD ഓർഡർ നൽകി`
                      : `✓ ${storeBrandName} COD Order Placed`
                    : isMl
                      ? `✓ പേയ്‌മെന്റ് വിജയിച്ചു & ${storeBrandName} ഓർഡർ ഉറപ്പാക്കി`
                      : `✓ Payment Successful & ${storeBrandName} Order Confirmed`}
                </p>
                <h2 className="font-display text-lg font-extrabold mt-0.5">
                  {isMl ? 'ഓർഡർ' : 'Order'} #{confirmedOrder.orderId} · ₹{confirmedOrder.total}
                </h2>
                <p className="text-xs font-semibold text-emerald-900 mt-1">
                  {confirmedOrder.paymentMethod === 'COD'
                    ? isMl
                      ? `ക്യാഷ് ഓൺ ഡെലിവറി: സാധനങ്ങൾ എത്തുമ്പോൾ ₹${confirmedOrder.total} നൽകുക (${confirmedOrder.eta}).`
                      : `Cash on Delivery: Pay ₹${confirmedOrder.total} when our local delivery boy delivers your items (${confirmedOrder.eta}).`
                    : isMl
                      ? `ഓൺലൈൻ വഴി അടച്ചു (${confirmedOrder.paymentId}). ${confirmedOrder.eta}-നായി പായ്ക്ക് ചെയ്യുന്നു.`
                      : `Paid Online (${confirmedOrder.paymentId}). Being packed now for ${confirmedOrder.eta}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="text-xs font-bold text-emerald-800 hover:underline shrink-0 cursor-pointer"
              >
                {isMl ? 'അടയ്ക്കുക' : 'Dismiss'}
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
                {isMl ? 'എന്റെ ഓർഡറുകൾ കാണുക →' : 'Track in My Orders →'}
              </Link>
              <button
                type="button"
                onClick={() => setConfirmedOrder(null)}
                className="h-9 px-4 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold cursor-pointer"
              >
                {isMl ? 'കൂടുതൽ സാധനങ്ങൾ വാങ്ങുക' : 'Order More'}
              </button>
            </div>
          </section>
        )}

        {/* Prominent Top Search Bar & Category Filter */}
        <section className="space-y-3">
          <div className="theme-card border rounded-2xl p-3 space-y-2.5 shadow-2xs">
            <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
              <div className="relative flex-1">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={
                    isMl
                      ? 'മട്ട അരി, പഞ്ചസാര, തക്കാളി, വെളിച്ചെണ്ണ എന്നിവ തിരയുക...'
                      : 'Search Matta Rice, Jaya Rice, Sugar, Tomato, Coconut Oil...'
                  }
                  className="w-full h-11 pl-10 pr-9 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-slate-900/60 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <svg
                  className="w-4 h-4 absolute left-3.5 top-3.5 text-emerald-600"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={isMl ? 'തിരയൽ മായ്ക്കുക' : 'Clear search'}
                    className="absolute right-2.5 top-2.5 w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold flex items-center justify-center cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <span>🚚</span>
                  <span>{deliveryPolicyLabel}</span>
                </span>
                <p className="text-xs font-bold text-[var(--text-muted)] tabular-nums">
                  {filteredItems.length} {isMl ? 'ഇനങ്ങൾ' : 'items'}
                </p>
              </div>
            </div>

            {/* Quick Shop Typing Chips */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10.5px] font-bold text-[var(--text-muted)]">
                {isMl ? 'വേഗത്തിൽ തിരയാൻ:' : 'Quick Search:'}
              </span>
              {quickSearchChips.map(chip => (
                <button
                  key={chip.query}
                  type="button"
                  onClick={() =>
                    setSearchQuery(prev =>
                      prev.toLowerCase() === chip.query.toLowerCase() ? '' : chip.query
                    )
                  }
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition cursor-pointer ${
                    searchQuery.toLowerCase() === chip.query.toLowerCase()
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-emerald-400'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Category Filter Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`rounded-2xl border p-2.5 text-left transition cursor-pointer flex flex-col justify-between ${
                selectedCategory === 'all'
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                  : 'theme-card hover:border-emerald-400'
              }`}
            >
              <span className="text-xs font-extrabold">{isMl ? 'എല്ലാം (All)' : 'All Items'}</span>
              <span
                className={`text-[10.5px] font-semibold mt-1 ${
                  selectedCategory === 'all' ? 'text-emerald-100' : 'text-[var(--text-muted)]'
                }`}
              >
                {visibleItems.length} {isMl ? 'ലഭ്യമാണ്' : 'ready'}
              </span>
            </button>

            {orderedCategories.map(cat => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-2xl border p-2 text-left transition cursor-pointer flex items-center gap-2 ${
                    active
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/30'
                      : 'theme-card hover:border-emerald-400'
                  }`}
                >
                  <img
                    src={cat.imageUrl}
                    alt={isMl ? cat.mlTitle : cat.title}
                    className="w-9 h-9 rounded-xl object-cover shrink-0 border border-black/5"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-extrabold leading-tight line-clamp-2">
                      {isMl ? cat.mlTitle : cat.title}
                    </p>
                    <p className="text-[9.5px] font-semibold text-emerald-700 truncate mt-0.5">
                      {isMl ? cat.title : cat.mlTitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Express Local Delivery Store Banner */}
        <section className="relative rounded-2xl overflow-hidden border shadow-xs">
          <div className="grid grid-cols-1 md:grid-cols-12 bg-slate-900 text-white">
            <div className="md:col-span-8 p-4 sm:p-5 flex flex-col justify-center space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                {storeBrandName} · {isMl ? '30–45 മിനിറ്റ് ലോക്കൽ ഡെലിവറി' : '30–45 Mins Express Delivery'}
              </p>
              <h2 className="font-display text-lg sm:text-xl font-extrabold leading-tight">
                {isMl
                  ? 'അരി, പലവ്യഞ്ജനങ്ങൾ, പച്ചക്കറി, മീൻ & നിത്യോപയോഗ സാധനങ്ങൾ'
                  : 'Rice, Groceries, Fresh Veggies, Coastal Fish & Daily Essentials'}
              </h2>
              <p className="text-xs text-slate-200 max-w-xl">
                {isMl
                  ? 'ഓരോ സാധനത്തിനും ആവശ്യമായ തൂക്കം തിരഞ്ഞെടുത്ത് തത്സമയ വില കണ്ട് ഓർഡർ ചെയ്യാം — ക്യാഷ് ഓൺ ഡെലിവറിയും UPI-യും ലഭ്യമാണ്.'
                  : 'Pick your exact weight or pack size, check live pricing side-by-side, and order directly with Cash on Delivery or Online Pay.'}
              </p>
            </div>
            <div className="md:col-span-4 h-32 md:h-40 relative">
              <img
                src={GROCERY_EXPRESS_HERO_IMAGE}
                alt={storeBrandName}
                className="w-full h-full object-cover"
              />
              <div className="hidden md:block absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-slate-900 to-transparent" />
            </div>
          </div>
        </section>

        {/* Compact Product Search Bar Right Above Product List */}
        <section className="theme-card border rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center gap-2 shadow-2xs">
          <div className="relative flex-1">
            <input
              type="search"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={
                isMl
                  ? 'ഉൽപ്പന്നങ്ങൾ തിരയുക (മട്ട അരി, ജയ അരി, പഞ്ചസാര, തക്കാളി)...'
                  : 'Search products right here (Matta Rice, Sugar, Tomato, Coconut Oil)...'
              }
              className="w-full h-10 pl-9 pr-8 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-slate-900/60 text-xs sm:text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <svg
              className="w-4 h-4 absolute left-3 top-3 text-emerald-600"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isMl ? 'തിരയൽ മായ്ക്കുക' : 'Clear search'}
                className="absolute right-2 top-2 w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-xs font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 px-1">
            <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {filteredItems.length} {isMl ? 'ഉൽപ്പന്നങ്ങൾ കാണിക്കുന്നു' : 'products shown'}
            </span>
          </div>
        </section>

        {/* Individual Products — Side-by-Side Weight Selection & Instant Price Column */}
        {filteredItems.length === 0 ? (
          <div className="theme-card rounded-2xl border p-8 text-center space-y-2">
            <p className="text-2xl">🧺</p>
            <p className="text-sm font-extrabold text-[var(--text-primary)]">
              {isMl ? 'അനുയോജ്യമായ സാധനങ്ങൾ കണ്ടെത്തിയില്ല' : 'No matching items found'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {isMl
                ? 'മറ്റൊരു വിഭാഗം തിരഞ്ഞെടുക്കുകയോ തിരയൽ മാറ്റുകയോ ചെയ്യുക.'
                : 'Try another category or clear your search filter.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
              }}
              className="mt-2 h-9 px-4 rounded-xl bg-emerald-600 text-white text-xs font-extrabold cursor-pointer"
            >
              {isMl ? 'എല്ലാ സാധനങ്ങളും കാണുക' : 'Show All Items'}
            </button>
          </div>
        ) : (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between text-xs px-1">
              <h2 className="font-display font-extrabold text-sm sm:text-base text-[var(--text-primary)]">
                {isMl ? 'സാധനങ്ങൾ & അളവ് / എണ്ണം അനുസരിച്ചുള്ള വില' : 'Products · Weight / Qty & Live Rate'}
              </h2>
              <span className="text-[11px] font-bold text-[var(--text-muted)]">
                {isMl ? 'തൂക്കമോ എണ്ണമോ തിരഞ്ഞെടുക്കാം' : 'Tap preset or type custom qty'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
              {filteredItems.map(item => {
                const resolved = resolveItemSelection(item);
                const { selection, unitOpts, unitLabel, salePrice, mrpPrice, isValidWeight } =
                  resolved;
                const activeUnit: GroceryUnitOption = {
                  label: unitLabel,
                  price: mrpPrice,
                  discountPrice: salePrice,
                };
                const baseRate = getItemBaseRate(item);
                const isCountItem = baseRate.parsed.family === 'count';
                const compatibleUnits = getCompatibleUnits(item);
                const discountPct =
                  mrpPrice > salePrice && salePrice > 0
                    ? Math.round(((mrpPrice - salePrice) / mrpPrice) * 100)
                    : 0;
                const inCartQty = getItemCartQuantity(item.id);
                const outOfStock = item.stock <= 0;
                const imgSrc = brokenImages[item.id]
                  ? getGroceryCategoryImage(item.category)
                  : item.imageUrl || getGroceryCategoryImage(item.category);
                const primaryName = getItemPrimaryName(item);
                const secondaryName = getItemSecondaryName(item);

                return (
                  <article
                    key={item.id}
                    className={`theme-card rounded-xl sm:rounded-2xl border p-2 sm:p-2.5 flex flex-col justify-between gap-1.5 sm:gap-2 shadow-2xs transition ${
                      outOfStock ? 'opacity-75' : 'hover:border-emerald-400'
                    }`}
                  >
                    {/* Top: Compact Image + Badges */}
                    <div className="relative w-full h-20 sm:h-24 rounded-lg sm:rounded-xl bg-slate-100 overflow-hidden border border-black/5">
                      <img
                        src={imgSrc}
                        alt={primaryName}
                        onError={() =>
                          setBrokenImages(prev => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute top-1 left-1 flex items-center gap-1 flex-wrap">
                        {outOfStock ? (
                          <span className="bg-rose-100 text-rose-700 text-[8.5px] font-black px-1.5 py-0.5 rounded shadow-xs">
                            {isMl ? 'സ്റ്റോക്കില്ല' : 'Out'}
                          </span>
                        ) : discountPct > 0 ? (
                          <span className="bg-emerald-600 text-white text-[8.5px] font-black px-1.5 py-0.5 rounded tabular-nums shadow-xs">
                            {discountPct}% OFF
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Middle: Title & Compact Weight/Qty Strip */}
                    <div className="space-y-1 sm:space-y-1.5 flex-1 min-w-0">
                      <div>
                        <h3
                          className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] leading-tight line-clamp-1 sm:line-clamp-2"
                          title={primaryName}
                        >
                          {primaryName}
                        </h3>
                        {secondaryName && (
                          <p className="text-[10px] font-semibold text-[var(--text-muted)] truncate">
                            {secondaryName}
                          </p>
                        )}
                      </div>

                      {/* Compact Weight / Count Strip: Quick Pills + Slim Custom Input in One Row */}
                      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
                        {unitOpts.map(opt => {
                          const isSelected =
                            selection.mode === 'preset' &&
                            opt.label.toLowerCase() === unitLabel.toLowerCase();
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => handleSelectPreset(item, opt)}
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border transition shrink-0 cursor-pointer tabular-nums ${
                                isSelected
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-emerald-400'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}

                        {/* Inline Custom Weight / Count Input */}
                        <div
                          className={`inline-flex items-center rounded-lg border overflow-hidden shrink-0 transition ${
                            selection.mode === 'custom'
                              ? 'border-emerald-600 ring-1 ring-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40'
                              : 'border-[var(--border-subtle)] bg-transparent'
                          }`}
                        >
                          <input
                            type="number"
                            inputMode={
                              isCountItem && selection.customUnit === 'pcs' ? 'numeric' : 'decimal'
                            }
                            step={isCountItem && selection.customUnit === 'pcs' ? '1' : 'any'}
                            min={isCountItem ? '1' : '0.05'}
                            value={selection.customAmount}
                            onFocus={() => {
                              if (selection.mode !== 'custom') {
                                setItemSelections(prev => ({
                                  ...prev,
                                  [item.id]: { ...selection, mode: 'custom' },
                                }));
                              }
                            }}
                            onChange={e => handleCustomAmountChange(item, e.target.value)}
                            placeholder={isCountItem ? '1' : 'Qty'}
                            aria-label={
                              isMl
                                ? `${primaryName} അളവ് / എണ്ണം`
                                : `Custom ${isCountItem ? 'count' : 'weight'} for ${primaryName}`
                            }
                            className="w-12 sm:w-14 h-6 px-1 text-[10.5px] font-extrabold bg-transparent text-[var(--text-primary)] outline-none tabular-nums"
                          />
                          <select
                            value={selection.customUnit}
                            onChange={e =>
                              handleCustomUnitChange(item, e.target.value as GroceryUnitKind)
                            }
                            aria-label={isMl ? 'യൂണിറ്റ്' : 'Unit'}
                            className="h-6 px-1 border-l border-[var(--border-subtle)] text-[10px] font-extrabold bg-emerald-50/80 dark:bg-slate-800 text-emerald-900 dark:text-emerald-200 outline-none cursor-pointer"
                          >
                            {compatibleUnits.map(u => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Bottom: Live Price & Add Button Row */}
                    <div className="pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1.5">
                      <div className="min-w-0 tabular-nums">
                        <div className="flex items-baseline gap-1">
                          <span className="text-xs sm:text-sm font-black text-emerald-700 dark:text-emerald-400 leading-none">
                            {isValidWeight ? `₹${salePrice}` : '₹--'}
                          </span>
                          {isValidWeight && mrpPrice > salePrice && (
                            <span className="text-[9.5px] line-through text-[var(--text-muted)]">
                              ₹{mrpPrice}
                            </span>
                          )}
                        </div>
                        <span className="block text-[9px] font-semibold text-[var(--text-muted)] truncate">
                          {unitLabel}
                        </span>
                      </div>

                      <div className="shrink-0">
                        {outOfStock ? (
                          <span className="text-[10px] font-extrabold text-rose-600">
                            {isMl ? 'സ്റ്റോക്കില്ല' : 'Out'}
                          </span>
                        ) : inCartQty > 0 ? (
                          <div className="inline-flex items-center rounded-lg bg-emerald-600 text-white font-extrabold text-xs overflow-hidden shadow-xs">
                            <button
                              type="button"
                              onClick={() => updateCartItem(item, activeUnit, -1)}
                              className="w-5 h-7 hover:bg-emerald-700 flex items-center justify-center cursor-pointer text-xs"
                              aria-label="Decrease quantity"
                            >
                              −
                            </button>
                            <span className="w-4 text-center text-[11px] tabular-nums">{inCartQty}</span>
                            <button
                              type="button"
                              onClick={() => updateCartItem(item, activeUnit, 1)}
                              disabled={!isValidWeight}
                              className="w-5 h-7 hover:bg-emerald-700 flex items-center justify-center cursor-pointer disabled:opacity-40 text-xs"
                              aria-label="Increase quantity"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!isValidWeight}
                            onClick={() => updateCartItem(item, activeUnit, 1)}
                            className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-[11px] transition cursor-pointer shadow-xs whitespace-nowrap"
                          >
                            {isMl ? '+ ചേർക്കുക' : '+ Add'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Live Itemized Running Total Section (Inline when items are in basket) */}
        {cart.length > 0 && (
          <section
            id="daily-mart-live-bill"
            className="theme-card rounded-2xl border-2 border-emerald-500/60 p-4 space-y-3 shadow-sm"
          >
            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-[var(--border-subtle)] pb-2.5">
              <div>
                <h2 className="font-display text-sm sm:text-base font-black text-[var(--text-primary)]">
                  🧾 {isMl ? `${storeBrandName} — തത്സമയ ബിൽ` : `${storeBrandName} — Live Itemized Bill`}
                </h2>
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {cartSummary.totalItems} {isMl ? 'സാധനങ്ങൾ തിരഞ്ഞെടുത്തു' : 'items added'} ·{' '}
                  {deliveryPolicyLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCartDrawer(true)}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer shadow-xs"
              >
                {isMl ? 'തുടരുക →' : 'Continue →'}
              </button>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] text-xs tabular-nums">
              {cart.map(entry => (
                <div
                  key={entry.key}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-[var(--text-primary)] truncate">
                      {getItemPrimaryName(entry)} - {entry.unitLabel}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      ₹{entry.price} × {entry.quantity}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-emerald-500/50 text-xs font-extrabold">
                      <button
                        type="button"
                        onClick={() => adjustEntryQuantity(entry, -1)}
                        className="w-6 h-6 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                      >
                        −
                      </button>
                      <span className="w-6 text-center">{entry.quantity}</span>
                      <button
                        type="button"
                        onClick={() => adjustEntryQuantity(entry, 1)}
                        className="w-6 h-6 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    <span className="font-black text-[var(--text-primary)] w-16 text-right">
                      ₹{entry.price * entry.quantity}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl p-3 space-y-1.5 text-xs tabular-nums border border-emerald-200 dark:border-emerald-800/50">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>{isMl ? 'സാധനങ്ങളുടെ ആകെ തുക (Subtotal)' : 'Items Subtotal'}</span>
                <span className="font-bold text-[var(--text-primary)]">
                  ₹{cartSummary.totalAmount}
                </span>
              </div>
              <div className="flex justify-between items-center text-[var(--text-muted)]">
                <span>{isMl ? 'ഡെലിവറി ചാർജ്' : 'Delivery Charge'}</span>
                {deliveryInfo.deliveryFee === 0 ? (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10.5px] font-black">
                    {isMl ? 'സൗജന്യം (FREE)' : 'FREE'}
                  </span>
                ) : (
                  <span className="font-extrabold text-[var(--text-primary)]">
                    ₹{deliveryInfo.deliveryFee}
                  </span>
                )}
              </div>
              {deliveryInfo.mode === 'min_order' && deliveryInfo.amountToFree > 0 && (
                <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/40 px-2.5 py-1 rounded-lg">
                  {isMl
                    ? `സൗജന്യ ഡെലിവറി ലഭിക്കാൻ ₹${deliveryInfo.amountToFree} കൂടി ചേർക്കുക!`
                    : `Add ₹${deliveryInfo.amountToFree} more for FREE delivery!`}
                </p>
              )}
              <div className="flex justify-between items-center font-black text-sm pt-1.5 border-t border-emerald-200 dark:border-emerald-800/60">
                <span>{isMl ? 'ആകെ നൽകേണ്ട തുക (Grand Total)' : 'Grand Total'}</span>
                <span className="text-emerald-700 dark:text-emerald-400 text-base">
                  ₹{grandTotal}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowCartDrawer(true)}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-sm cursor-pointer tabular-nums"
            >
              {isMl
                ? `തുടരുക · ₹${grandTotal} →`
                : `Continue to Order Confirmation · ₹${grandTotal} →`}
            </button>
          </section>
        )}

        {/* Admin-Created Pre-Made Combo Packages / Family Boxes */}
        {paymentSettings.enableBundleBuilder !== false && visiblePackages.length > 0 && (
          <section className="space-y-3 pt-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  <h2 className="font-display text-base sm:text-lg font-black text-[var(--text-primary)]">
                    🎁 {isMl ? 'സൂപ്പർമാർക്കറ്റ് കോംബോ പായ്ക്കുകൾ' : 'Supermarket Combo Packs & Family Boxes'}
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-muted)] font-medium">
                  {isMl
                    ? 'കുടുംബത്തിന് ആവശ്യമായ സാധനങ്ങൾ ഉൾപ്പെടുന്ന പ്രത്യേക കോംബോ പായ്ക്കുകൾ'
                    : 'Curated all-in-one grocery packs with maximum savings · Added directly to basket'}
                </p>
              </div>
              <span className="text-[11px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 px-2.5 py-1 rounded-full border border-emerald-300 tabular-nums">
                {visiblePackages.length} {isMl ? 'കോംബോ പായ്ക്കുകൾ ലഭ്യമാണ്' : 'Combo Packs Ready'}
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
                const packItemsList = getPackagePackItems(pkg);
                const pkgTitle = getPkgPrimaryTitle(pkg);

                return (
                  <article
                    key={pkg.id}
                    className="theme-card rounded-2xl border border-emerald-200/90 dark:border-emerald-800/40 overflow-hidden flex flex-col justify-between shadow-2xs hover:shadow-md transition group"
                  >
                    <div>
                      <div className="aspect-[16/9] bg-emerald-900/10 relative overflow-hidden">
                        <img
                          src={pkg.imageUrl || GROCERY_EXPRESS_HERO_IMAGE}
                          alt={pkgTitle}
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
                              {isMl ? 'സ്റ്റോക്കില്ല' : 'Out of Stock'}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-3.5 space-y-2.5">
                        <div>
                          <h3 className="font-display font-extrabold text-sm sm:text-base text-[var(--text-primary)] leading-tight">
                            {pkgTitle}
                          </h3>
                          {!isMl && pkg.malayalamTitle && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {pkg.malayalamTitle}
                            </p>
                          )}
                        </div>

                        <div className="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl p-2.5 border border-emerald-100 dark:border-emerald-900/40 space-y-1.5">
                          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-300 flex items-center gap-1">
                            <span>📦</span> {isMl ? `പായ്ക്കിലുള്ള സാധനങ്ങൾ (${packItemsList.length}):` : `Included Inside (${packItemsList.length}):`}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {packItemsList.map((packItem, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 text-[10.5px] font-semibold bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 px-2 py-0.5 rounded-md border border-emerald-200/70 dark:border-emerald-800/60"
                              >
                                <span>✓ {packItem.name}</span>
                                {packItem.weight && (
                                  <span className="font-black text-emerald-700 dark:text-emerald-400">
                                    · {packItem.weight}
                                  </span>
                                )}
                              </span>
                            ))}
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
                              {isMl ? `₹${savings} ലാഭം` : `You save ₹${savings} on this box`}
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
                              <span>{isMl ? '+ പായ്ക്ക് ചേർക്കുക' : '+ Add Pack'}</span>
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
      </main>

      {/* Sticky Floating Live Bill & Continue Bar above Bottom Nav */}
      {cartSummary.totalItems > 0 && !showCartDrawer && (
        <div className="fixed bottom-16 left-0 right-0 px-3 z-40 pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto space-y-1.5">
            {showLiveBill && (
              <div className="theme-card border border-emerald-300 dark:border-emerald-700 rounded-2xl p-3.5 shadow-2xl space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <span className="font-black text-[var(--text-primary)]">
                    🧾 {isMl ? `${storeBrandName} തത്സമയ ബിൽ` : `${storeBrandName} Live Bill`} ({cartSummary.totalItems})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLiveBill(false)}
                    className="text-[11px] font-bold text-[var(--text-muted)] hover:underline cursor-pointer"
                  >
                    {isMl ? 'മറയ്ക്കുക ▼' : 'Hide ▼'}
                  </button>
                </div>
                <div className="space-y-1 max-h-40 overflow-y-auto pr-1 tabular-nums">
                  {cart.map(c => (
                    <div key={c.key} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--text-primary)] font-semibold">
                        {getItemPrimaryName(c)}{' '}
                        <span className="text-[var(--text-muted)]">
                          ({c.unitLabel} × {c.quantity})
                        </span>
                      </span>
                      <span className="font-extrabold text-[var(--text-primary)] shrink-0">
                        ₹{c.price * c.quantity}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-[var(--border-subtle)] pt-2 space-y-1 tabular-nums">
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>{isMl ? 'സാധനങ്ങളുടെ തുക' : 'Items Subtotal'}</span>
                    <span className="font-bold text-[var(--text-primary)]">
                      ₹{cartSummary.totalAmount}
                    </span>
                  </div>
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>{isMl ? 'ഡെലിവറി ചാർജ്' : 'Delivery Charge'}</span>
                    <span
                      className={`font-black ${
                        deliveryInfo.deliveryFee === 0 ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {deliveryInfo.deliveryFee === 0
                        ? isMl
                          ? 'സൗജന്യം (FREE)'
                          : 'FREE'
                        : `₹${deliveryInfo.deliveryFee}`}
                    </span>
                  </div>
                  <div className="flex justify-between font-black text-sm text-[var(--text-primary)] pt-1 border-t border-[var(--border-subtle)]">
                    <span>{isMl ? 'ആകെ തുക' : 'Grand Total'}</span>
                    <span className="text-emerald-600">₹{grandTotal}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="bg-emerald-600 text-white rounded-2xl px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowLiveBill(prev => !prev)}
                className="text-left flex-1 min-w-0 cursor-pointer"
              >
                <p className="text-xs font-extrabold tabular-nums truncate">
                  {cartSummary.totalItems} {isMl ? 'ഇനങ്ങൾ' : cartSummary.totalItems === 1 ? 'Item' : 'Items'} ·{' '}
                  {isMl ? 'തുക' : 'Subtotal'} ₹{cartSummary.totalAmount} +{' '}
                  {deliveryInfo.deliveryFee === 0
                    ? isMl
                      ? 'സൗജന്യ ഡെലിവറി'
                      : 'FREE Delivery'
                    : isMl
                      ? `ഡെലിവറി ₹${deliveryInfo.deliveryFee}`
                      : `Delivery ₹${deliveryInfo.deliveryFee}`}{' '}
                  = <span className="underline">₹{grandTotal}</span>
                </p>
                <p className="text-[10.5px] text-emerald-100 font-semibold truncate">
                  {deliveryInfo.mode === 'min_order' && deliveryInfo.amountToFree > 0
                    ? isMl
                      ? `സൗജന്യ ഡെലിവറിക്ക് ₹${deliveryInfo.amountToFree} കൂടി ചേർക്കുക`
                      : `Add ₹${deliveryInfo.amountToFree} more for FREE delivery`
                    : showLiveBill
                      ? isMl
                        ? 'ബിൽ മറയ്ക്കാൻ ടാപ്പ് ചെയ്യുക ▼'
                        : 'Tap to hide live bill ▼'
                      : isMl
                        ? 'ബിൽ വിവരങ്ങൾ കാണാൻ ടാപ്പ് ചെയ്യുക ▲'
                        : 'Tap to view itemized bill ▲'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setShowCartDrawer(true)}
                className="bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-black px-3.5 py-2 rounded-xl shrink-0 cursor-pointer"
              >
                {isMl ? `തുടരുക · ₹${grandTotal} →` : `Continue · ₹${grandTotal} →`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Final Order Confirmation & Checkout Drawer */}
      {showCartDrawer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[150] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="theme-card w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border shadow-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-base font-extrabold text-[var(--text-primary)]">
                  🧺 {storeBrandName} · {isMl ? 'ഓർഡർ സ്ഥിരീകരണം' : 'Order Confirmation'} ({cartSummary.totalItems})
                </h2>
                <p className="text-[11px] font-bold text-emerald-600">
                  {isMl ? '30–45 മിനിറ്റിൽ ലോക്കൽ ഡെലിവറി' : '30–45 Mins Local Delivery'} · {deliveryPolicyLabel}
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
                  {isMl
                    ? 'നിങ്ങളുടെ ബാസ്കറ്റ് ശൂന്യമാണ്. ആദ്യം സാധനങ്ങൾ ചേർക്കുക.'
                    : 'Your basket is empty. Add rice, vegetables, fish, oil, or essentials first.'}
                </p>
              </div>
            ) : (
              <form onSubmit={handleCheckoutSubmit} className="space-y-4">
                {/* Itemized List */}
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {cart.map(entry => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-[var(--border-subtle)]"
                    >
                      <img
                        src={entry.imageUrl}
                        alt={getItemPrimaryName(entry)}
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                          {entry.isPackage ? `🎁 ${getItemPrimaryName(entry)}` : getItemPrimaryName(entry)}
                        </p>
                        {entry.isPackage && entry.itemsList && (
                          <p className="text-[10px] text-emerald-700 dark:text-emerald-400 line-clamp-1">
                            {entry.itemsList}
                          </p>
                        )}
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {entry.unitLabel} · ₹{entry.price} × {entry.quantity} ={' '}
                          <b className="text-[var(--text-primary)]">
                            ₹{entry.price * entry.quantity}
                          </b>
                        </p>
                      </div>
                      <div className="inline-flex items-center rounded-lg bg-emerald-600 text-white text-xs font-extrabold">
                        <button
                          type="button"
                          onClick={() => adjustEntryQuantity(entry, -1)}
                          className="w-6 h-7 hover:bg-emerald-700 cursor-pointer"
                        >
                          −
                        </button>
                        <span className="w-6 text-center tabular-nums">{entry.quantity}</span>
                        <button
                          type="button"
                          onClick={() => adjustEntryQuantity(entry, 1)}
                          className="w-6 h-7 hover:bg-emerald-700 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Delivery Address Form */}
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[var(--text-primary)]">
                      {isMl ? 'ഡെലിവറി വിലാസം' : 'Local Delivery Address'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="text-emerald-600 font-extrabold hover:underline cursor-pointer"
                    >
                      📍 {isMl ? 'GPS വഴി സ്ഥലം തിരഞ്ഞെടുക്കുക' : 'Pick GPS Location'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder={isMl ? 'പേര് (Full Name)' : 'Full Name'}
                      value={checkoutForm.customerName}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, customerName: e.target.value }))
                      }
                      className="w-full h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                      type="tel"
                      required
                      placeholder={isMl ? 'മൊബൈൽ നമ്പർ (10 അക്കങ്ങൾ)' : 'Mobile Number (10 digits)'}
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
                      placeholder={
                        isMl ? 'വീട്ടുപേര് / ലാൻഡ്മാർക്ക് / സ്ഥലം' : 'House / Landmark / Street'
                      }
                      value={checkoutForm.address}
                      onChange={e =>
                        setCheckoutForm(prev => ({ ...prev, address: e.target.value }))
                      }
                      className="col-span-2 h-10 px-3 rounded-xl border outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <input
                      type="text"
                      placeholder={isMl ? 'പിൻകോഡ്' : 'Pincode'}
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
                  <p className="font-extrabold text-[var(--text-primary)]">
                    {isMl ? 'പേയ്‌മെന്റ് രീതി' : 'Payment Method'}
                  </p>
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
                        <p className="font-extrabold">
                          💵 {isMl ? 'ക്യാഷ് ഓൺ ഡെലിവറി (COD)' : 'Cash on Delivery (COD)'}
                        </p>
                        <p className="text-[10.5px] opacity-80 mt-0.5">
                          {isMl
                            ? 'ഡെലിവറി ബോയ് വരുമ്പോൾ പണം നൽകുക'
                            : 'Pay our local delivery boy on delivery'}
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
                        <p className="font-extrabold">
                          💳 {isMl ? 'ഓൺലൈൻ പേയ്‌മെന്റ് (UPI / കാർഡ്)' : 'Online Pay (UPI / Card)'}
                        </p>
                        <p className="text-[10.5px] opacity-80 mt-0.5">
                          {gatewayMeta.hasApiKey
                            ? isMl
                              ? 'വേഗത്തിലുള്ള ഓൺലൈൻ പേയ്‌മെന്റ്'
                              : 'Instant gateway checkout'
                            : isMl
                              ? 'അഡ്മിൻ API കീ ആവശ്യമാണ്'
                              : 'Requires Admin API Key'}
                        </p>
                      </button>
                    )}
                  </div>

                  {checkoutForm.paymentMethod === 'ONLINE' && !gatewayMeta.hasApiKey && (
                    <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                      {isMl
                        ? 'ഓൺലൈൻ പേയ്‌മെന്റ് ഗേറ്റ്‌വേ ഇപ്പോൾ സജീവമല്ല. ക്യാഷ് ഓൺ ഡെലിവറി (COD) തിരഞ്ഞെടുക്കുക.'
                        : 'Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel, or select Cash on Delivery (COD).'}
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

                {/* Complete Itemized Bill & Delivery Breakdown */}
                <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-2xl p-3.5 space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>
                      {isMl
                        ? `സാധനങ്ങളുടെ തുക (${cartSummary.totalItems} എണ്ണം)`
                        : `Items Subtotal (${cartSummary.totalItems} items)`}
                    </span>
                    <span className="font-bold text-[var(--text-primary)]">
                      ₹{cartSummary.totalAmount}
                    </span>
                  </div>
                  {cartSummary.totalSavings > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                      <span>{isMl ? 'ആകെ ലാഭം' : 'Savings'}</span>
                      <span>−₹{cartSummary.totalSavings}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center text-[var(--text-muted)]">
                    <span>{isMl ? 'ഡെലിവറി ചാർജ്' : 'Delivery Charge'}</span>
                    {deliveryInfo.deliveryFee === 0 ? (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10.5px] font-black">
                        {isMl ? 'സൗജന്യം (FREE)' : 'FREE'}
                      </span>
                    ) : (
                      <span className="font-extrabold text-[var(--text-primary)]">
                        ₹{deliveryInfo.deliveryFee}
                      </span>
                    )}
                  </div>
                  {deliveryInfo.mode === 'min_order' && deliveryInfo.amountToFree > 0 && (
                    <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/40 px-2.5 py-1.5 rounded-xl">
                      {isMl
                        ? `₹${deliveryInfo.freeThreshold}-ന് മുകളിൽ സൗജന്യ ഡെലിവറി! (₹${deliveryInfo.amountToFree} കൂടി ചേർക്കൂ)`
                        : `Add ₹${deliveryInfo.amountToFree} more to unlock FREE delivery (above ₹${deliveryInfo.freeThreshold})!`}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-sm font-black pt-2 border-t border-emerald-200 dark:border-emerald-800/60">
                    <span>{isMl ? 'ആകെ നൽകേണ്ട തുക (Grand Total)' : 'Grand Total'}</span>
                    <span className="text-emerald-700 dark:text-emerald-400 text-base">
                      ₹{grandTotal}
                    </span>
                  </div>
                </div>

                <div className="pt-1 space-y-2">
                  <button
                    type="submit"
                    disabled={
                      submittingOrder ||
                      processingGateway ||
                      (!codAllowed && !onlineAllowed) ||
                      (checkoutForm.paymentMethod === 'ONLINE' && !gatewayMeta.hasApiKey)
                    }
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-md transition disabled:opacity-60 cursor-pointer tabular-nums"
                  >
                    {processingGateway
                      ? isMl
                        ? 'പേയ്‌മെന്റ് ഗേറ്റ്‌വേ തുറക്കുന്നു...'
                        : 'Opening Payment Gateway...'
                      : submittingOrder
                        ? isMl
                          ? 'ഓർഡർ നൽകുന്നു...'
                          : 'Placing Order...'
                        : checkoutForm.paymentMethod === 'ONLINE'
                          ? isMl
                            ? `പണമടച്ച് ബുക്കിംഗ് സ്ഥിരീകരിക്കുക · ₹${grandTotal}`
                            : `Pay & Confirm Booking · ₹${grandTotal}`
                          : isMl
                            ? `ബുക്കിംഗ് സ്ഥിരീകരിക്കുക / ഓർഡർ നൽകുക · ₹${grandTotal}`
                            : `Confirm Booking / Place Order · ₹${grandTotal}`}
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
        title={isMl ? `${storeBrandName} — ഡെലിവറി സ്ഥലം` : `${storeBrandName} — Delivery Location`}
      />
    </div>
  );
}
