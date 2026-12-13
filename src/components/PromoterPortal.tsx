import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore';
import { db, mapCategoryFromDb, mapProductFromDb } from '../firebase';
import { type Product } from '../data/mockProducts';
import { type CategoryItem } from '../utils/categoryArt';
import {
  DEFAULT_STORE_BASE_URL,
  calculateProductTotals,
  findCategoryCommissionRule,
  getCatalogProducts,
  getCategoryItems,
  getPaymentSettings,
  getPromoterShareLink,
  isPaymentSettingsDirty,
  mergeRemoteCatalogProducts,
  mergeRemoteCategoryItems,
  normalizeCommissionRule,
  resolveCommissionForProduct,
  savePaymentSettingsSync,
  syncDeletedCategoryIds,
  syncDeletedProductIds,
  type StorePaymentSettings,
} from '../utils/storeSync';
import { ThemeSwitcher } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

export default function PromoterPortal() {
  const {
    user,
    authReady,
    profile,
    myPromoter,
    myPromoterSales,
    loadingPromoter,
    signingIn,
    signInWithGoogle,
    logout,
    refreshMyPromoter,
    registerMyPromoter,
    updateMyPromoter,
  } = useAuth();

  // Registration Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [channelName, setChannelName] = useState('');
  const [paymentType, setPaymentType] = useState<'upi' | 'bank'>('upi');
  const [upiId, setUpiId] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit Existing Promoter Details state
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editChannelName, setEditChannelName] = useState('');
  const [editPaymentType, setEditPaymentType] = useState<'upi' | 'bank'>('upi');
  const [editUpiId, setEditUpiId] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editAccountNumber, setEditAccountNumber] = useState('');
  const [editIfscCode, setEditIfscCode] = useState('');
  const [editAccountHolderName, setEditAccountHolderName] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [editSuccessMsg, setEditSuccessMsg] = useState('');

  // Copy states
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedId, setCopiedId] = useState(false);

  // Store Categories, Products & Category Cash commission settings
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [categoryItems, setCategoryItems] = useState<CategoryItem[]>(() => getCategoryItems());
  const [settingsCategoryNames, setSettingsCategoryNames] = useState<string[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(() => getCatalogProducts());
  const [selectedCashCategory, setSelectedCashCategory] = useState<string>('ALL');
  const [salesCategoryFilter, setSalesCategoryFilter] = useState<string>('ALL');

  useEffect(() => {
    let isMounted = true;
    const syncLocal = () => {
      if (!isMounted) return;
      setPaymentSettings(getPaymentSettings());
      setCategoryItems(getCategoryItems());
      setCatalogProducts(getCatalogProducts());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const loadInitial = async () => {
      try {
        const [paySnap, catSettingsSnap, catalogSettingsSnap, catSnap, prodSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'payment')),
          getDoc(doc(db, 'settings', 'categories')),
          getDoc(doc(db, 'settings', 'catalog')),
          getDocs(collection(db, 'categories')),
          getDocs(collection(db, 'products')),
        ]);
        if (!isMounted) return;
        if (paySnap.exists() && !isPaymentSettingsDirty()) {
          setPaymentSettings(
            savePaymentSettingsSync({
              ...getPaymentSettings(),
              ...(paySnap.data() as Partial<StorePaymentSettings>),
            })
          );
        }
        if (catSettingsSnap.exists()) {
          const catSetData = catSettingsSnap.data();
          if (Array.isArray(catSetData?.deletedCategoryIds)) {
            syncDeletedCategoryIds(catSetData.deletedCategoryIds);
          }
          if (Array.isArray(catSetData?.list)) {
            setSettingsCategoryNames(catSetData.list.map((s: any) => String(s || '').trim()).filter(Boolean));
          }
        }
        if (catalogSettingsSnap.exists()) {
          const catalogSetData = catalogSettingsSnap.data();
          if (Array.isArray(catalogSetData?.deletedIds)) {
            syncDeletedProductIds(catalogSetData.deletedIds);
          }
        }
        if (!catSnap.empty) {
          setCategoryItems(
            mergeRemoteCategoryItems(catSnap.docs.map(d => mapCategoryFromDb(d.data(), d.id)))
          );
        }
        if (!prodSnap.empty) {
          setCatalogProducts(
            mergeRemoteCatalogProducts(prodSnap.docs.map(d => mapProductFromDb(d.data(), d.id)))
          );
        }
      } catch {
        // fallback to local cache
      }
    };
    loadInitial();

    const unsubPay = onSnapshot(doc(db, 'settings', 'payment'), snap => {
      if (!isMounted || !snap.exists() || isPaymentSettingsDirty()) return;
      setPaymentSettings(
        savePaymentSettingsSync({
          ...getPaymentSettings(),
          ...(snap.data() as Partial<StorePaymentSettings>),
        })
      );
    });
    const unsubCatSettings = onSnapshot(doc(db, 'settings', 'categories'), snap => {
      if (!isMounted || !snap.exists()) return;
      const data = snap.data();
      if (Array.isArray(data?.deletedCategoryIds)) {
        syncDeletedCategoryIds(data.deletedCategoryIds);
      }
      if (Array.isArray(data?.list)) {
        setSettingsCategoryNames(data.list.map((s: any) => String(s || '').trim()).filter(Boolean));
      }
    });
    const unsubCatalogSettings = onSnapshot(doc(db, 'settings', 'catalog'), snap => {
      if (!isMounted || !snap.exists()) return;
      const data = snap.data();
      if (Array.isArray(data?.deletedIds)) {
        syncDeletedProductIds(data.deletedIds);
      }
    });
    const unsubCats = onSnapshot(collection(db, 'categories'), snap => {
      if (!isMounted) return;
      if (!snap.empty) {
        setCategoryItems(
          mergeRemoteCategoryItems(snap.docs.map(d => mapCategoryFromDb(d.data(), d.id)))
        );
      }
    });
    const unsubProds = onSnapshot(collection(db, 'products'), snap => {
      if (!isMounted) return;
      if (!snap.empty) {
        setCatalogProducts(
          mergeRemoteCatalogProducts(snap.docs.map(d => mapProductFromDb(d.data(), d.id)))
        );
      }
    });

    return () => {
      isMounted = false;
      unsubPay();
      unsubCatSettings();
      unsubCatalogSettings();
      unsubCats();
      unsubProds();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const allCategoryNames = useMemo(() => {
    const map = new Map<string, string>();
    const addName = (raw?: string | null) => {
      const name = String(raw || '').trim();
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), name);
      }
    };
    categoryItems.forEach(c => addName(c.name));
    settingsCategoryNames.forEach(addName);
    catalogProducts.forEach(p => addName(p.category));
    Object.keys(paymentSettings.categoryCommissions || {}).forEach(addName);
    myPromoterSales.forEach(s => addName(s.productCategory));
    return Array.from(map.values());
  }, [categoryItems, settingsCategoryNames, catalogProducts, paymentSettings.categoryCommissions, myPromoterSales]);

  // Pre-fill Name & Mobile from authenticated user's profile
  useEffect(() => {
    if (user) {
      setName(prev => prev || profile?.name || user.displayName || '');
      setPhone(prev => prev || profile?.mobile || '');
    }
  }, [user, profile]);

  const openEditDetails = () => {
    if (!myPromoter) return;
    setEditName(myPromoter.name || '');
    setEditPhone(myPromoter.phone || '');
    setEditChannelName(myPromoter.channelName || '');
    setEditPaymentType(myPromoter.paymentType === 'bank' ? 'bank' : 'upi');
    setEditUpiId(myPromoter.upiId || '');
    setEditBankName(myPromoter.bankName || '');
    setEditAccountNumber(myPromoter.accountNumber || '');
    setEditIfscCode(myPromoter.ifscCode || '');
    setEditAccountHolderName(myPromoter.accountHolderName || myPromoter.name || '');
    setEditError('');
    setEditSuccessMsg('');
    setIsEditingDetails(true);
  };

  const handleSaveEditedDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError('');
    setEditSuccessMsg('');

    if (!editName.trim() || !editPhone.trim()) {
      setEditError('Please enter your Full Name and Mobile Number.');
      return;
    }

    if (editPaymentType === 'upi' && !editUpiId.trim()) {
      setEditError('Please enter your UPI ID.');
      return;
    }

    if (editPaymentType === 'bank' && (!editAccountNumber.trim() || !editIfscCode.trim())) {
      setEditError('Please enter your Bank Account Number and IFSC Code.');
      return;
    }

    setSavingEdit(true);
    try {
      const updated = await updateMyPromoter({
        name: editName.trim(),
        phone: editPhone.trim(),
        channelName: editChannelName.trim() || 'YouTuber / Influencer',
        paymentType: editPaymentType,
        upiId: editPaymentType === 'upi' ? editUpiId.trim() : '',
        bankName: editPaymentType === 'bank' ? editBankName.trim() : '',
        accountNumber: editPaymentType === 'bank' ? editAccountNumber.trim() : '',
        ifscCode: editPaymentType === 'bank' ? editIfscCode.trim().toUpperCase() : '',
        accountHolderName:
          editPaymentType === 'bank' ? editAccountHolderName.trim() || editName.trim() : '',
      });

      if (updated) {
        setIsEditingDetails(false);
        setEditSuccessMsg('✓ Account & Payout details updated successfully!');
        setTimeout(() => setEditSuccessMsg(''), 3500);
      } else {
        setEditError('Unable to save changes. Please sign in again.');
      }
    } catch {
      setEditError('Could not update details. Please try again.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user) {
      setErrorMsg('Please sign in with your Gmail account first.');
      return;
    }

    if (!name.trim() || !phone.trim()) {
      setErrorMsg('Please enter your Full Name and WhatsApp Mobile Number.');
      return;
    }

    if (paymentType === 'upi' && !upiId.trim()) {
      setErrorMsg('Please enter your UPI ID (e.g. name@okaxis) to receive payouts.');
      return;
    }

    if (paymentType === 'bank' && (!accountNumber.trim() || !ifscCode.trim())) {
      setErrorMsg('Please enter Bank Account Number and IFSC code.');
      return;
    }

    setSubmitting(true);
    try {
      await registerMyPromoter({
        name: name.trim(),
        phone: phone.trim(),
        channelName: channelName.trim() || 'YouTuber / Influencer',
        paymentType,
        upiId: paymentType === 'upi' ? upiId.trim() : undefined,
        bankName: paymentType === 'bank' ? bankName.trim() : undefined,
        accountNumber: paymentType === 'bank' ? accountNumber.trim() : undefined,
        ifscCode: paymentType === 'bank' ? ifscCode.trim().toUpperCase() : undefined,
        accountHolderName: paymentType === 'bank' ? accountHolderName.trim() || name.trim() : undefined,
      });
    } catch {
      setErrorMsg('Could not complete registration. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Strictly enforce official https://amalcoolguard.in domain (never vercel/mersal)
  const fullReferralLink = myPromoter
    ? getPromoterShareLink(myPromoter.id, DEFAULT_STORE_BASE_URL)
    : '';
  const whatsappShareUrl = myPromoter
    ? `https://wa.me/?text=${encodeURIComponent(fullReferralLink)}`
    : '#';

  const copyReferralLink = () => {
    if (!myPromoter || !fullReferralLink) return;
    navigator.clipboard.writeText(fullReferralLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const copyPromoterCode = () => {
    if (!myPromoter?.id) return;
    navigator.clipboard.writeText(myPromoter.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  // Commission & Delivery calculations (summing exact per-sale commissions)
  const commissionRate = myPromoter?.commissionPerSale || 100;

  const resolveSaleCategory = (ord: any): string => {
    const directCat = String(ord?.productCategory || '').trim();
    if (directCat) return directCat;
    const matchedProd = catalogProducts.find(
      p =>
        (ord?.productId && p.id === String(ord.productId)) ||
        (ord?.productName &&
          p.name.trim().toLowerCase() === String(ord.productName).trim().toLowerCase())
    );
    return matchedProd?.category?.trim() || 'General';
  };

  const resolveSaleCommission = (ord: any): number => {
    if (typeof ord?.commission === 'number' && !Number.isNaN(ord.commission) && ord.commission >= 0) {
      return ord.commission;
    }
    const matchedProd = catalogProducts.find(
      p =>
        (ord?.productId && p.id === String(ord.productId)) ||
        (ord?.productName &&
          p.name.trim().toLowerCase() === String(ord.productName).trim().toLowerCase())
    );
    if (matchedProd) {
      return resolveCommissionForProduct({
        product: matchedProd,
        promoterCommissionPerSale: commissionRate,
        paymentSettings,
      }).commissionAmount;
    }
    return commissionRate;
  };

  const confirmedOrders = myPromoterSales.filter(
    o => o.status === 'confirmed' || o.status === 'completed'
  );
  const pendingOrders = myPromoterSales.filter(
    o => !o.status || o.status === 'pending' || o.status === 'pending_verification'
  );
  const confirmedSales = confirmedOrders.length;
  const pendingSales = pendingOrders.length;
  const dispatchedSalesCount = myPromoterSales.filter(
    o => o.deliveryStatus === 'shipped'
  ).length;
  const deliveredSalesCount = myPromoterSales.filter(
    o => o.deliveryStatus === 'delivered'
  ).length;
  const totalEarnedCommission = confirmedOrders.reduce(
    (sum, o) => sum + resolveSaleCommission(o),
    0
  );
  const pendingCommission = pendingOrders.reduce(
    (sum, o) => sum + resolveSaleCommission(o),
    0
  );
  const paidOutCommission = myPromoter?.paidAmount || 0;
  const balancePayable = Math.max(0, totalEarnedCommission - paidOutCommission);

  const filteredSalesList =
    salesCategoryFilter === 'ALL'
      ? myPromoterSales
      : myPromoterSales.filter(
          ord => resolveSaleCategory(ord).toLowerCase() === salesCategoryFilter.toLowerCase()
        );

  return (
    <div className="min-h-screen bg-slate-950 text-white pb-24">
      {/* Clean Compact Header */}
      <header className="bg-slate-950/90 backdrop-blur border-b border-slate-800 px-3 sm:px-5 h-14 sticky top-0 z-40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            to="/"
            className="h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-bold text-slate-300 hover:text-white flex items-center gap-1 shrink-0 transition"
          >
            <span>←</span>
            <span>Store</span>
          </Link>
          <span className="font-extrabold text-sm tracking-tight text-white truncate">
            Promoter
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ThemeSwitcher compact />
          {user && (
            <>
              <Link
                to="/account"
                title="My Profile"
                className="h-8 px-2.5 text-[11px] font-bold text-blue-300 bg-blue-950/60 border border-blue-800/80 rounded-lg flex items-center gap-1 hover:bg-blue-900/60 transition whitespace-nowrap"
              >
                <span>👤</span>
                <span>Profile</span>
              </Link>
              <button
                type="button"
                onClick={() => logout()}
                className="h-8 px-2.5 text-[11px] font-extrabold text-red-400 hover:text-red-300 bg-red-950/50 border border-red-800/60 rounded-lg transition whitespace-nowrap"
              >
                Logout
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-2xl mx-auto p-4 space-y-4">
        {!authReady || (user && loadingPromoter && !myPromoter) ? (
          <div className="bg-slate-900 border border-slate-800 p-10 rounded-2xl text-center space-y-3">
            <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs font-bold text-slate-300">Checking Gmail promoter status...</p>
          </div>
        ) : !user ? (
          /* Step 1: Must sign in with Google/Gmail before accessing Promoter Sign-Up or Dashboard */
          <div className="bg-slate-900 border border-slate-800 p-6 md:p-8 rounded-2xl shadow-xl space-y-5 text-center">
            <div className="w-14 h-14 bg-gradient-to-tr from-blue-600 to-indigo-500 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-lg shadow-blue-500/20">
              ✉️
            </div>
            <div className="space-y-1.5">
              <h1 className="text-xl font-black text-white">
                Promoter Login &amp; Sign Up
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                നിങ്ങളുടെ സ്വന്തം പ്രൊമോഷൻ ലിങ്ക് എടുക്കാനും, ആ ലിങ്ക് വഴി എത്ര പേർ വാങ്ങി എന്ന് കാണാനും നിങ്ങളുടെ സ്വന്തം Gmail അക്കൗണ്ട് ഉപയോഗിച്ച് ലോഗിൻ ചെയ്യുക.
              </p>
              <p className="text-[11px] text-slate-400">
                Sign in with your Google / Gmail account to open your Promoter Dashboard.
              </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                setErrorMsg('');
                const res = await signInWithGoogle();
                if (res.error) setErrorMsg(res.error);
              }}
              disabled={signingIn}
              className="w-full bg-white hover:bg-slate-100 text-slate-900 font-black py-3.5 px-4 rounded-xl shadow-lg transition flex items-center justify-center gap-3 text-xs disabled:opacity-60"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>
                {signingIn
                  ? 'Signing in with Google...'
                  : 'Continue with Google / Gmail (ലോഗിൻ ചെയ്യുക)'}
              </span>
            </button>

            {errorMsg && (
              <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-xl text-red-300 font-bold text-xs">
                {errorMsg}
              </div>
            )}
          </div>
        ) : !myPromoter ? (
          /* Step 2: Signed in with Gmail, not yet registered as a Promoter -> Show Sign-Up Form */
          <div className="bg-slate-900 border border-slate-800 p-6 md:p-8 rounded-2xl shadow-xl space-y-5">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 bg-gradient-to-tr from-blue-600 to-indigo-500 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-lg shadow-blue-500/20">
                💰
              </div>
              <h1 className="text-xl font-black text-white">
                Promoter Sign Up (പ്രൊമോഷൻ അക്കൗണ്ട് തുടങ്ങാം)
              </h1>
              <p className="text-xs text-slate-300">
                Register with your verified Gmail & Phone Number to get your unique{' '}
                <span className="font-mono text-amber-400">amalcoolguard.in</span> link and earn{' '}
                <strong className="text-amber-400 font-extrabold">₹100 commission</strong> per order.
              </p>
            </div>

            {/* Verified Gmail Banner */}
            <div className="bg-blue-950/50 border border-blue-800/70 p-3 rounded-xl flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-blue-300 uppercase">Verified Gmail Account</p>
                <p className="text-xs font-extrabold text-white truncate">✉️ {user.email}</p>
              </div>
              <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-full border border-emerald-500/30 shrink-0">
                ✓ Linked
              </span>
            </div>

            <form onSubmit={handleRegister} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">Your Full Name (പേര്) *</label>
                <input
                  type="text"
                  placeholder="e.g. Rahul V."
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">WhatsApp Mobile Number (മൊബൈൽ നമ്പർ) *</label>
                <input
                  type="tel"
                  placeholder="e.g. 9876543210"
                  required
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-300 mb-1">YouTube Channel / Instagram Page Name</label>
                <input
                  type="text"
                  placeholder="e.g. Kerala Moto Vlogs / MotoTraveller"
                  value={channelName}
                  onChange={e => setChannelName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Payment Receiving Method: UPI or Bank Account */}
              <div className="bg-slate-950/70 border border-slate-800 p-3.5 rounded-xl space-y-3">
                <label className="block font-bold text-slate-200">
                  Commission Payout Method (കമ്മീഷൻ സ്വീകരിക്കേണ്ട രീതി) *
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentType('upi')}
                    className={`py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition ${
                      paymentType === 'upi'
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
                    }`}
                  >
                    <span>📱</span> UPI ID
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentType('bank')}
                    className={`py-2 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition ${
                      paymentType === 'bank'
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
                    }`}
                  >
                    <span>🏦</span> Bank Account
                  </button>
                </div>

                {paymentType === 'upi' ? (
                  <div className="pt-1">
                    <label className="block font-bold text-slate-300 mb-1">
                      UPI ID for Payouts (UPI ഐഡി) *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. name@okicici / 9876543210@paytm"
                      required={paymentType === 'upi'}
                      value={upiId}
                      onChange={e => setUpiId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl p-3 text-white font-mono placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5 pt-1">
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">Account Holder Name *</label>
                      <input
                        type="text"
                        placeholder="Name as per bank passbook"
                        required={paymentType === 'bank'}
                        value={accountHolderName}
                        onChange={e => setAccountHolderName(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">Bank Name</label>
                        <input
                          type="text"
                          placeholder="e.g. SBI, Federal, HDFC"
                          value={bankName}
                          onChange={e => setBankName(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">IFSC Code *</label>
                        <input
                          type="text"
                          placeholder="e.g. SBIN0001234"
                          required={paymentType === 'bank'}
                          value={ifscCode}
                          onChange={e => setIfscCode(e.target.value.toUpperCase())}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-mono uppercase placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">Bank Account Number *</label>
                      <input
                        type="text"
                        placeholder="Enter bank account number"
                        required={paymentType === 'bank'}
                        value={accountNumber}
                        onChange={e => setAccountNumber(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-white font-mono placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Auto-generated Referral Code Notice */}
              <div className="bg-blue-950/40 border border-blue-800/60 p-3.5 rounded-xl flex items-center justify-between">
                <div>
                  <p className="text-[10px] text-blue-300 font-extrabold uppercase tracking-wider">
                    Auto-Generated Promoter Code
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {name.trim() ? (
                      <>
                        Preview ID:{' '}
                        <span className="font-mono font-black text-amber-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                          {name.trim().charAt(0).toUpperCase()}01{name.trim().charAt(name.trim().length - 1).toUpperCase()}
                        </span>
                      </>
                    ) : (
                      'Your unique ID (e.g. L01N) will be automatically created!'
                    )}
                  </p>
                </div>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2.5 py-1 rounded-full border border-emerald-500/30">
                  ⚡ Auto ID
                </span>
              </div>

              {errorMsg && (
                <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-xl text-red-300 font-bold text-center text-xs">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-110 active:scale-98 text-white font-black py-3.5 rounded-xl shadow-lg shadow-blue-500/20 text-xs transition disabled:opacity-60"
              >
                {submitting
                  ? 'Creating Your Promoter Link...'
                  : 'Create Promoter Account & Get Link (തുടങ്ങാം)'}
              </button>
            </form>
          </div>
        ) : (
          /* Step 3: Logged-in Registered Promoter Dashboard (Professional Layout) */
          <div className="space-y-4">
            {editSuccessMsg && (
              <div className="p-3 bg-emerald-950/80 border border-emerald-700/70 rounded-xl text-emerald-300 text-xs font-bold text-center">
                {editSuccessMsg}
              </div>
            )}

            {/* Promoter Profile & Payout Card */}
            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl shadow-lg space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold text-blue-300 uppercase tracking-wider bg-blue-950/80 border border-blue-800/70 px-2 py-0.5 rounded-md">
                      Verified • {user.email}
                    </span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-black text-white truncate">{myPromoter.name}</h2>
                  <p className="text-xs text-slate-400">
                    {myPromoter.channelName || 'Affiliate Partner'} · 📱 {myPromoter.phone}
                  </p>
                </div>

                <div className="text-right shrink-0 bg-slate-950 border border-slate-800 px-3 py-2 rounded-xl">
                  <span className="text-[9.5px] text-slate-400 block uppercase font-bold tracking-wider">Commission</span>
                  <span className="text-lg font-black text-amber-400 tabular-nums">₹{commissionRate}</span>
                  <span className="text-[9.5px] text-slate-400 block">per sale</span>
                </div>
              </div>

              {/* Current Payout Summary + Edit Details Trigger */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0 text-xs">
                  {myPromoter.paymentType === 'bank' ? (
                    <div className="space-y-0.5">
                      <p className="font-bold text-emerald-400 flex items-center gap-1.5">
                        <span>🏦</span>
                        <span>Bank Payout: {myPromoter.bankName || 'Bank Account'}</span>
                      </p>
                      <p className="text-[11px] text-slate-300 font-mono truncate">
                        A/C: {myPromoter.accountNumber || '-'} · IFSC: {myPromoter.ifscCode || '-'}
                      </p>
                      {myPromoter.accountHolderName && (
                        <p className="text-[11px] text-slate-400 truncate">
                          Holder: {myPromoter.accountHolderName}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="font-bold text-emerald-400 font-mono truncate">
                      📱 UPI Payout: {myPromoter.upiId || 'Not set'}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => (isEditingDetails ? setIsEditingDetails(false) : openEditDetails())}
                  className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-[11px] transition shrink-0 self-start sm:self-center"
                >
                  {isEditingDetails ? '✕ Close Editor' : '✏️ Edit Name / Bank / IFSC'}
                </button>
              </div>

              {/* Inline Edit Promoter Details Form (Name, Phone, Bank Account, IFSC, UPI) */}
              {isEditingDetails && (
                <form
                  onSubmit={handleSaveEditedDetails}
                  className="bg-slate-950 border border-blue-800/60 p-4 rounded-xl space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h3 className="font-extrabold text-blue-300">
                      Edit Promoter & Bank Payout Details
                    </h3>
                    <span className="text-[10px] font-mono text-amber-400 font-bold">
                      ID: {myPromoter.id}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">Full Name (പേര്) *</label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={e => setEditName(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">WhatsApp Mobile *</label>
                      <input
                        type="tel"
                        required
                        value={editPhone}
                        onChange={e => setEditPhone(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-300 mb-1">Channel / Page Name</label>
                    <input
                      type="text"
                      value={editChannelName}
                      onChange={e => setEditChannelName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <label className="block font-bold text-slate-300">Payout Method</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setEditPaymentType('upi')}
                        className={`py-2 px-3 rounded-lg font-bold transition ${
                          editPaymentType === 'upi'
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-900 text-slate-400 border border-slate-700'
                        }`}
                      >
                        📱 UPI ID
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPaymentType('bank')}
                        className={`py-2 px-3 rounded-lg font-bold transition ${
                          editPaymentType === 'bank'
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-900 text-slate-400 border border-slate-700'
                        }`}
                      >
                        🏦 Bank Account
                      </button>
                    </div>

                    {editPaymentType === 'upi' ? (
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">UPI ID *</label>
                        <input
                          type="text"
                          required={editPaymentType === 'upi'}
                          placeholder="e.g. name@okaxis"
                          value={editUpiId}
                          onChange={e => setEditUpiId(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block font-bold text-slate-300 mb-1">Account Holder Name *</label>
                          <input
                            type="text"
                            required={editPaymentType === 'bank'}
                            placeholder="Name as per bank passbook"
                            value={editAccountHolderName}
                            onChange={e => setEditAccountHolderName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block font-bold text-slate-300 mb-1">Bank Name</label>
                            <input
                              type="text"
                              placeholder="e.g. SBI, Federal"
                              value={editBankName}
                              onChange={e => setEditBankName(e.target.value)}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                          <div>
                            <label className="block font-bold text-slate-300 mb-1">IFSC Code *</label>
                            <input
                              type="text"
                              required={editPaymentType === 'bank'}
                              placeholder="e.g. SBIN0001234"
                              value={editIfscCode}
                              onChange={e => setEditIfscCode(e.target.value.toUpperCase())}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block font-bold text-slate-300 mb-1">Bank Account Number *</label>
                          <input
                            type="text"
                            required={editPaymentType === 'bank'}
                            placeholder="Enter bank account number"
                            value={editAccountNumber}
                            onChange={e => setEditAccountNumber(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2.5 text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {editError && (
                    <p className="text-red-400 font-bold text-[11px]">{editError}</p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="flex-1 h-9 bg-blue-600 hover:bg-blue-500 text-white font-extrabold rounded-lg transition disabled:opacity-50"
                    >
                      {savingEdit ? 'Saving...' : '✓ Save Details'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingDetails(false)}
                      className="h-9 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg transition"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Clean Shareable Store Link Card (Strictly https://amalcoolguard.in/?<ID>) */}
            <div className="bg-slate-900 border border-blue-800/60 p-5 rounded-2xl shadow-lg space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                  <span>🔗</span>
                  <span>Your Shareable Store Link</span>
                </span>
                <button
                  type="button"
                  onClick={copyPromoterCode}
                  title="Tap to copy promoter code"
                  className="text-xs font-mono font-black text-amber-400 bg-slate-950 hover:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 transition shrink-0"
                >
                  {copiedId ? `✓ ${myPromoter.id}` : `ID: ${myPromoter.id}`}
                </button>
              </div>

              <div className="bg-slate-950 border border-slate-800 p-2.5 pl-3 rounded-xl flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm text-amber-400 font-mono font-bold break-all">
                  {fullReferralLink}
                </span>
                <button
                  type="button"
                  onClick={copyReferralLink}
                  className="bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs px-3.5 h-8 rounded-lg shadow shrink-0 transition whitespace-nowrap"
                >
                  {copiedLink ? '✓ Copied' : 'Copy Link'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-10 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs px-3 rounded-xl shadow flex items-center justify-center gap-1.5 transition"
                >
                  <span>💬</span>
                  <span>Share on WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={copyReferralLink}
                  className="h-10 bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xs px-3 rounded-xl border border-slate-700 shadow flex items-center justify-center gap-1.5 transition"
                >
                  <span>📋</span>
                  <span>{copiedLink ? '✓ Copied!' : 'Copy Full Link'}</span>
                </button>
              </div>
            </div>

            {/* Commission Analytics Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
              <div className="bg-slate-900 border border-slate-800 p-4 rounded-2xl">
                <p className="text-[11px] font-bold text-slate-400">Total Products Sold</p>
                <p className="text-2xl font-black text-white mt-1">{myPromoterSales.length}</p>
                <span className="text-[10px] text-slate-500">Orders via your link</span>
              </div>

              <div className="bg-slate-900 border border-amber-800/50 p-4 rounded-2xl">
                <p className="text-[11px] font-bold text-amber-300">Pending Verification</p>
                <p className="text-2xl font-black text-amber-400 mt-1">{pendingSales}</p>
                <span className="text-[10px] text-amber-300/70">₹{pendingCommission} pending</span>
              </div>

              <div className="bg-slate-900 border border-emerald-800/50 p-4 rounded-2xl">
                <p className="text-[11px] font-bold text-emerald-300">Confirmed Sales</p>
                <p className="text-2xl font-black text-emerald-400 mt-1">{confirmedSales}</p>
                <span className="text-[10px] text-emerald-300/70">Approved by Admin</span>
              </div>

              <div className="bg-slate-900 border border-indigo-800/50 p-4 rounded-2xl">
                <p className="text-[11px] font-bold text-indigo-300">Total Earned</p>
                <p className="text-2xl font-black text-indigo-400 mt-1">₹{totalEarnedCommission}</p>
                <span className="text-[10px] text-indigo-300/70">
                  Paid: ₹{paidOutCommission} · Bal: ₹{balancePayable}
                </span>
              </div>
            </div>

            {/* Category Cash Selector & Live Admin Commission Rates */}
            <div className="bg-slate-900 border border-emerald-800/50 p-5 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
                <div>
                  <h3 className="font-black text-sm text-white flex items-center gap-1.5">
                    <span>💰</span> Category Cash
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Select any category to check the exact ₹ or % commission configured in Admin
                  </p>
                </div>
                <span className="text-[10px] font-bold bg-slate-950 border border-slate-700 text-slate-300 px-2.5 py-1 rounded-full">
                  Default Base: ₹{commissionRate}/sale
                </span>
              </div>

              {allCategoryNames.length === 0 ? (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 text-center">
                  No categories configured yet. Default commission rate is ₹{commissionRate}/sale.
                </div>
              ) : (
                <>
                  {/* Category Cash Dropdown Selector */}
                  <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl space-y-2">
                    <label
                      htmlFor="promoter-category-cash-select"
                      className="block text-[11px] font-extrabold text-emerald-300 uppercase tracking-wider"
                    >
                      Category Cash Selector (വിഭാഗം തിരഞ്ഞെടുക്കുക)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        id="promoter-category-cash-select"
                        value={selectedCashCategory}
                        onChange={e => {
                          const nextVal = e.target.value;
                          setSelectedCashCategory(nextVal);
                          setSalesCategoryFilter(nextVal);
                        }}
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="ALL">
                          All Categories ({allCategoryNames.length}) — Show All Rates &amp; Sales
                        </option>
                        {allCategoryNames.map(catName => {
                          const rule = findCategoryCommissionRule(
                            catName,
                            paymentSettings.categoryCommissions
                          );
                          const rateText = rule
                            ? rule.type === 'percent'
                              ? `${rule.value}% Commission`
                              : `₹${rule.value} Cash`
                            : `₹${commissionRate} (Default)`;
                          return (
                            <option key={catName} value={catName}>
                              {catName} — {rateText}
                            </option>
                          );
                        })}
                      </select>
                      {selectedCashCategory !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCashCategory('ALL');
                            setSalesCategoryFilter('ALL');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700 shrink-0 transition"
                        >
                          Show All
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Clickable Category Cash Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {allCategoryNames.map(catName => {
                      const rule = findCategoryCommissionRule(
                        catName,
                        paymentSettings.categoryCommissions
                      );
                      const isSelected =
                        selectedCashCategory.toLowerCase() === catName.toLowerCase();
                      const catSalesCount = myPromoterSales.filter(
                        s => resolveSaleCategory(s).toLowerCase() === catName.toLowerCase()
                      ).length;

                      return (
                        <button
                          key={catName}
                          type="button"
                          onClick={() => {
                            const nextVal = isSelected ? 'ALL' : catName;
                            setSelectedCashCategory(nextVal);
                            setSalesCategoryFilter(nextVal);
                          }}
                          className={`text-left px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 transition ${
                            isSelected
                              ? 'bg-emerald-950/60 border-emerald-500 ring-1 ring-emerald-500/40'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-100 truncate block">
                              {catName}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {rule ? 'Admin Category Cash' : 'Base Commission'}
                              {catSalesCount > 0 ? ` · ${catSalesCount} sold` : ''}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-black px-2.5 py-1 rounded-lg tabular-nums shrink-0 ${
                              rule
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : 'bg-slate-800 text-slate-300 border border-slate-700'
                            }`}
                          >
                            {rule
                              ? rule.type === 'percent'
                                ? `${rule.value}%`
                                : `₹${rule.value}`
                              : `₹${commissionRate}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Category Live Commission & Product Preview */}
                  {selectedCashCategory !== 'ALL' && (() => {
                    const activeRule = findCategoryCommissionRule(
                      selectedCashCategory,
                      paymentSettings.categoryCommissions
                    );
                    const catProducts = catalogProducts.filter(
                      p =>
                        p.visible !== false &&
                        String(p.category || '').trim().toLowerCase() ===
                          selectedCashCategory.toLowerCase()
                    );
                    const catSales = myPromoterSales.filter(
                      s =>
                        resolveSaleCategory(s).toLowerCase() ===
                        selectedCashCategory.toLowerCase()
                    );
                    const catEarned = catSales
                      .filter(s => s.status === 'confirmed' || s.status === 'completed')
                      .reduce((sum, s) => sum + resolveSaleCommission(s), 0);

                    return (
                      <div className="bg-emerald-950/30 border border-emerald-700/50 rounded-xl p-4 space-y-3 text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div>
                            <p className="text-[10px] font-extrabold text-emerald-300 uppercase tracking-wider">
                              Selected Category Rate
                            </p>
                            <h4 className="font-black text-sm text-white">
                              {selectedCashCategory}
                            </h4>
                          </div>
                          <div className="text-right tabular-nums">
                            <span className="text-base font-black text-emerald-300 block">
                              {activeRule
                                ? activeRule.type === 'percent'
                                  ? `${activeRule.value}% per sale`
                                  : `₹${activeRule.value} per sale`
                                : `₹${commissionRate} per sale`}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {catSales.length} {catSales.length === 1 ? 'order' : 'orders'} · ₹{catEarned} earned
                            </span>
                          </div>
                        </div>

                        {catProducts.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-emerald-800/40">
                            <p className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                              Products &amp; Commission Payout in {selectedCashCategory}
                            </p>
                            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                              {catProducts.map(prod => {
                                const resolved = resolveCommissionForProduct({
                                  product: prod,
                                  promoterCommissionPerSale: commissionRate,
                                  paymentSettings,
                                });
                                const prodTotal = calculateProductTotals(prod).finalTotal;
                                return (
                                  <div
                                    key={prod.id}
                                    className="bg-slate-950/90 border border-slate-800 px-3 py-2 rounded-lg flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="font-bold text-slate-100 truncate">{prod.name}</p>
                                      <p className="text-[10px] text-slate-400">
                                        Store Price: ₹{prodTotal}
                                      </p>
                                    </div>
                                    <span className="font-black text-emerald-300 tabular-nums shrink-0">
                                      +₹{resolved.commissionAmount}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}

              {(() => {
                const customProdEntries = Object.entries(paymentSettings.productCommissions || {})
                  .map(([pid, rawRule]) => {
                    const prod = catalogProducts.find(p => p.id === pid);
                    const rule = normalizeCommissionRule(rawRule);
                    if (!prod || !rule) return null;
                    const estRupees =
                      rule.type === 'percent'
                        ? Math.round((calculateProductTotals(prod).finalTotal * rule.value) / 100)
                        : Math.round(rule.value);
                    return { prod, rule, estRupees };
                  })
                  .filter(Boolean) as Array<{
                  prod: Product;
                  rule: { type: 'amount' | 'percent'; value: number };
                  estRupees: number;
                }>;
                if (customProdEntries.length === 0) return null;
                return (
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <p className="text-[11px] font-bold text-amber-300 uppercase tracking-wider">
                      Special Product Commission Rates
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {customProdEntries.map(({ prod, rule, estRupees }) => (
                        <div
                          key={prod.id}
                          className="bg-slate-950 border border-amber-700/40 px-3 py-2 rounded-xl flex items-center justify-between gap-2"
                        >
                          <span className="font-bold text-slate-200 truncate">{prod.name}</span>
                          <span className="text-[11px] font-black text-amber-300 tabular-nums shrink-0">
                            {rule.type === 'percent'
                              ? `${rule.value}% (~₹${estRupees})`
                              : `₹${rule.value}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Referred Orders Breakdown ("Products Sold via Your Link") */}
            <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
                <div>
                  <h3 className="font-black text-sm text-white">Products Sold via Your Link</h3>
                  <p className="text-[11px] text-slate-400">
                    Code: {myPromoter.id} · {user.email}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {allCategoryNames.length > 0 && (
                    <select
                      aria-label="Filter sold products by category"
                      value={salesCategoryFilter}
                      onChange={e => {
                        setSalesCategoryFilter(e.target.value);
                        setSelectedCashCategory(e.target.value);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-700 text-[11px] font-bold text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="ALL">All Categories ({myPromoterSales.length})</option>
                      {allCategoryNames.map(catName => (
                        <option key={catName} value={catName}>
                          {catName}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => refreshMyPromoter()}
                    className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-blue-300 flex items-center gap-1 transition"
                  >
                    <span>🔄</span>
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Live Delivery Overview Bar */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="bg-sky-950/50 border border-sky-800/60 px-3.5 py-2.5 rounded-xl flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-sky-300 uppercase">Courier Dispatched</p>
                    <p className="text-[10px] text-sky-400/80">കൊറിയർ അയച്ചവ</p>
                  </div>
                  <span className="text-lg font-black text-sky-300 tabular-nums">{dispatchedSalesCount}</span>
                </div>
                <div className="bg-emerald-950/50 border border-emerald-800/60 px-3.5 py-2.5 rounded-xl flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold text-emerald-300 uppercase">Delivered</p>
                    <p className="text-[10px] text-emerald-400/80">ഡെലിവറി ചെയ്തവ</p>
                  </div>
                  <span className="text-lg font-black text-emerald-300 tabular-nums">{deliveredSalesCount}</span>
                </div>
              </div>

              {loadingPromoter ? (
                <div className="p-8 text-center text-xs text-slate-400">Updating sales...</div>
              ) : filteredSalesList.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl space-y-2">
                  <span className="text-3xl block">📦</span>
                  <p className="font-bold text-slate-200">
                    {salesCategoryFilter === 'ALL'
                      ? 'No products bought via your link yet'
                      : `No products sold in "${salesCategoryFilter}" yet`}
                  </p>
                  <p className="text-slate-400">
                    {salesCategoryFilter === 'ALL'
                      ? `Share ${fullReferralLink} to earn commissions on every verified order.`
                      : 'Select "All Categories" to view your other referred orders.'}
                  </p>
                  {salesCategoryFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSalesCategoryFilter('ALL');
                        setSelectedCashCategory('ALL');
                      }}
                      className="mt-2 px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
                    >
                      Show All Categories
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredSalesList.map((ord, idx) => {
                    const isConfirmed = ord.status === 'confirmed' || ord.status === 'completed';
                    const isCancelled = ord.status === 'cancelled' || ord.status === 'rejected';
                    const itemComm = resolveSaleCommission(ord);
                    const saleCategory = resolveSaleCategory(ord);
                    const isShipped = ord.deliveryStatus === 'shipped';
                    const isDelivered = ord.deliveryStatus === 'delivered';
                    const isDispatchedOrDelivered = isShipped || isDelivered;

                    const orderDateObj = ord.createdAt?.seconds
                      ? new Date(ord.createdAt.seconds * 1000)
                      : ord.createdAt
                      ? new Date(ord.createdAt)
                      : null;
                    const formattedOrderDate =
                      orderDateObj && !Number.isNaN(orderDateObj.getTime())
                        ? orderDateObj.toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })
                        : 'Recent';
                    const formattedOrderTime =
                      orderDateObj && !Number.isNaN(orderDateObj.getTime())
                        ? orderDateObj.toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '';

                    const deliveryLabel = isCancelled
                      ? 'Cancelled'
                      : isDelivered
                      ? 'Delivered'
                      : isShipped
                      ? 'Dispatched'
                      : 'Pending';

                    const approvalLabel = isConfirmed
                      ? 'Confirmed'
                      : isCancelled
                      ? 'Cancelled'
                      : 'Pending Approval';

                    return (
                      <div
                        key={ord.orderId || ord.id || idx}
                        className="bg-slate-950 border border-slate-800 p-4 rounded-xl space-y-3 text-xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1.5">
                            {/* Top Status & Category Badges */}
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-black text-white text-xs bg-slate-900 border border-slate-700 px-2 py-0.5 rounded-md">
                                #{ord.orderId || ord.id}
                              </span>
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                {saleCategory}
                              </span>
                              <span
                                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                                  isConfirmed
                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                    : isCancelled
                                    ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                }`}
                              >
                                {isConfirmed ? '✓ ' : isCancelled ? '✕ ' : '⏳ '}
                                {approvalLabel}
                              </span>
                              {!isCancelled && (
                                <span
                                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                                    isDelivered
                                      ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40'
                                      : isShipped
                                      ? 'bg-sky-600/30 text-sky-300 border border-sky-500/40'
                                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                                  }`}
                                >
                                  {isDelivered ? '📦 ' : isShipped ? '🚚 ' : '⏳ '}
                                  Delivery: {deliveryLabel}
                                </span>
                              )}
                            </div>

                            {/* Exact Product Name */}
                            <p className="text-sm text-white font-black leading-snug">
                              {ord.productName || 'Amal Coolguard Product'}
                            </p>

                            {/* Structured Meta Row: Category, Order Date & Order Value */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px] text-slate-300 pt-0.5">
                              <div className="bg-slate-900/80 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                                <span className="text-[9.5px] uppercase text-slate-400 block font-bold">
                                  Category
                                </span>
                                <span className="font-bold text-indigo-300 truncate block">
                                  {saleCategory}
                                </span>
                              </div>
                              <div className="bg-slate-900/80 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                                <span className="text-[9.5px] uppercase text-slate-400 block font-bold">
                                  Booking Date
                                </span>
                                <span className="font-bold text-slate-200">
                                  {formattedOrderDate}
                                  {formattedOrderTime ? ` · ${formattedOrderTime}` : ''}
                                </span>
                              </div>
                              <div className="bg-slate-900/80 border border-slate-800/80 rounded-lg px-2.5 py-1.5">
                                <span className="text-[9.5px] uppercase text-slate-400 block font-bold">
                                  Order Value
                                </span>
                                <span className="font-bold text-slate-200 tabular-nums">
                                  ₹{ord.price || '-'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Exact Commission Earned Box */}
                          <div className="text-right tabular-nums shrink-0 bg-slate-900 border border-slate-800 px-3 py-2 rounded-xl">
                            <span className="text-[9.5px] text-slate-400 block uppercase font-bold">
                              Commission
                            </span>
                            <span
                              className={`font-black text-base block ${
                                isCancelled
                                  ? 'text-slate-500 line-through'
                                  : isConfirmed
                                  ? 'text-emerald-400'
                                  : 'text-amber-400'
                              }`}
                            >
                              +₹{itemComm}
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              {isConfirmed
                                ? 'Credited'
                                : isCancelled
                                ? 'Cancelled'
                                : 'Pending'}
                            </span>
                          </div>
                        </div>

                        {/* Automatic Live Delivery & Courier Stepper for Promoter */}
                        {!isCancelled && (
                          <div className="bg-slate-900/90 border border-slate-800 p-2.5 rounded-lg space-y-1.5">
                            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] font-bold">
                              <div
                                className={`py-1.5 px-1 rounded-md border ${
                                  isConfirmed || isDispatchedOrDelivered
                                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                    : 'bg-slate-950 border-slate-800 text-slate-300'
                                }`}
                              >
                                {isConfirmed || isDispatchedOrDelivered ? '✓ Confirmed' : '⏳ Pending'}
                              </div>
                              <div
                                className={`py-1.5 px-1 rounded-md border ${
                                  isDispatchedOrDelivered
                                    ? 'bg-sky-600/30 border-sky-500/50 text-sky-200'
                                    : 'bg-slate-950 border-slate-800 text-slate-500'
                                }`}
                              >
                                🚚 Dispatched
                              </div>
                              <div
                                className={`py-1.5 px-1 rounded-md border ${
                                  isDelivered
                                    ? 'bg-emerald-600/30 border-emerald-500/50 text-emerald-200'
                                    : 'bg-slate-950 border-slate-800 text-slate-500'
                                }`}
                              >
                                📦 Delivered
                              </div>
                            </div>
                            {(ord.courierName || ord.trackingId || ord.dispatchedAt || ord.deliveredAt) && (
                              <p className="text-[10px] text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
                                {ord.courierName && <span>Courier: {ord.courierName}</span>}
                                {ord.trackingId && <span className="font-mono text-sky-300">ID: {ord.trackingId}</span>}
                                {ord.dispatchedAt && (
                                  <span>Dispatched: {new Date(ord.dispatchedAt).toLocaleDateString()}</span>
                                )}
                                {ord.deliveredAt && (
                                  <span>Delivered: {new Date(ord.deliveredAt).toLocaleDateString()}</span>
                                )}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
