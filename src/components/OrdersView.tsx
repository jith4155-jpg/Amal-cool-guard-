import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { ThemeSwitcher } from '../context/ThemeContext';
import { useLanguage, LanguageSelector } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import {
  db,
  mapBookingFromDb,
  mapProductFromDb,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { Product } from '../data/mockProducts';
import {
  formatDeliveryTimeLabel,
  getCatalogProducts,
  getDeletedOrderIds,
  getLocalOrders,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  markRemotePaymentSettingsConfirmed,
  mergeRemoteCatalogProducts,
  mergeRemotePaymentSettings,
  resolveOrderProductImage,
  resolveShipmentStageIndex,
  saveAllOrders,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';
import PorterRouteCard from './PorterRouteCard';
import GroceryBillReceipt, { parseGrocerySummaryToBillItems } from './GroceryBillReceipt';

export default function OrdersView() {
  const navigate = useNavigate();
  const { t, lang } = useLanguage();
  const {
    user,
    authReady,
    myOrders,
    loadingOrders,
    signingIn,
    signInWithGoogle,
    refreshMyOrders,
    cancelMyOrder,
    deleteMyOrder,
  } = useAuth();

  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmCancelModal, setConfirmCancelModal] = useState<any | null>(null);
  const [confirmDeleteModal, setConfirmDeleteModal] = useState<any | null>(null);
  const [copiedTrackingId, setCopiedTrackingId] = useState<string | null>(null);
  const [loginError, setLoginError] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(() => getCatalogProducts());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const [brokenOrderThumbs, setBrokenOrderThumbs] = useState<Record<string, boolean>>({});
  const [localOrdersState, setLocalOrdersState] = useState<any[]>(() => getLocalOrders());
  const [trackInput, setTrackInput] = useState('');
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackFeedback, setTrackFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [refreshingGuest, setRefreshingGuest] = useState(false);
  const [refreshingTrackingId, setRefreshingTrackingId] = useState<string | null>(null);
  const [trackingRefreshedMsg, setTrackingRefreshedMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const syncLocal = () => {
      if (!isMounted) return;
      setCatalogProducts(getCatalogProducts());
      setLocalOrdersState(getLocalOrders());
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

    const paymentDocRef = doc(db, 'settings', 'payment');
    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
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

    const loadProducts = async () => {
      try {
        const snap = await getDocs(collection(db, 'products'));
        if (!isMounted) return;
        if (!snap.empty) {
          const fetched = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
          const merged = mergeRemoteCatalogProducts(fetched);
          setCatalogProducts(merged);
          setBrokenOrderThumbs({});
        }
      } catch {
        // Keep local catalog silently if offline
      }
    };

    loadProducts();

    const unsubProducts = onSnapshot(
      collection(db, 'products'),
      snap => {
        if (!isMounted) return;
        if (!snap.empty) {
          const fetched = snap.docs.map(d => mapProductFromDb(d.data(), d.id));
          const merged = mergeRemoteCatalogProducts(fetched);
          setCatalogProducts(merged);
          setBrokenOrderThumbs({});
        }
      },
      error => {
        handleFirestoreError(error, OperationType.LIST, 'products');
      }
    );

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        setRemoteReady(true);
      },
      () => {}
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubProducts();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  useEffect(() => {
    if (remoteReady && paymentSettings.blockAccountOrders) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, paymentSettings.blockAccountOrders, navigate]);

  const refreshGuestLocalOrders = useCallback(async () => {
    const current = getLocalOrders();
    if (current.length === 0) return;
    setRefreshingGuest(true);
    try {
      const deletedSet = new Set(getDeletedOrderIds());
      const updatedList = [...current];
      await Promise.all(
        current.slice(0, 15).map(async ord => {
          const docKey = String(ord.docId || ord.id || '');
          let mapped: any = null;
          if (docKey && docKey !== ord.orderId) {
            try {
              const snap = await getDoc(doc(db, 'bookings', docKey));
              if (snap.exists()) mapped = mapBookingFromDb(snap.data(), snap.id);
            } catch {
              // ignore
            }
          }
          if (!mapped && ord.orderId) {
            try {
              const q = query(collection(db, 'bookings'), where('orderId', '==', String(ord.orderId)));
              const snaps = await getDocs(q);
              if (!snaps.empty) {
                mapped = mapBookingFromDb(snaps.docs[0].data(), snaps.docs[0].id);
              }
            } catch {
              // ignore
            }
          }
          if (mapped && !deletedSet.has(String(mapped.orderId || '')) && !deletedSet.has(String(mapped.id || ''))) {
            const idx = updatedList.findIndex(
              o => (o.orderId && o.orderId === mapped.orderId) || (o.id && o.id === mapped.id)
            );
            if (idx >= 0) {
              updatedList[idx] = { ...updatedList[idx], ...mapped };
            }
          }
        })
      );
      saveAllOrders(updatedList);
      setLocalOrdersState(updatedList);
    } finally {
      setRefreshingGuest(false);
    }
  }, []);

  const handleRefreshSingleOrderTracking = useCallback(
    async (order: any) => {
      const targetKey = String(order.orderId || order.id || '');
      if (!targetKey) return;
      setRefreshingTrackingId(targetKey);
      try {
        let mapped: any = null;
        const docKey = String(order.docId || order.id || '');
        if (docKey && docKey !== order.orderId) {
          try {
            const snap = await getDoc(doc(db, 'bookings', docKey));
            if (snap.exists()) mapped = mapBookingFromDb(snap.data(), snap.id);
          } catch {
            // fallback to orderId query
          }
        }
        if (!mapped && order.orderId) {
          try {
            const q = query(collection(db, 'bookings'), where('orderId', '==', String(order.orderId)));
            const snaps = await getDocs(q);
            if (!snaps.empty) {
              mapped = mapBookingFromDb(snaps.docs[0].data(), snaps.docs[0].id);
            }
          } catch {
            // ignore
          }
        }

        if (mapped) {
          const existing = getLocalOrders();
          const idx = existing.findIndex(
            o => (o.orderId && o.orderId === mapped.orderId) || (o.id && o.id === mapped.id)
          );
          if (idx >= 0) existing[idx] = { ...existing[idx], ...mapped };
          else existing.unshift(mapped);
          saveAllOrders(existing);
          setLocalOrdersState(existing);
        }

        if (user) {
          await refreshMyOrders();
        }
        setTrackingRefreshedMsg(targetKey);
        setTimeout(() => setTrackingRefreshedMsg(prev => (prev === targetKey ? null : prev)), 3000);
      } finally {
        setRefreshingTrackingId(null);
      }
    },
    [user, refreshMyOrders]
  );

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      refreshMyOrders();
    } else {
      refreshGuestLocalOrders();
    }
  }, [authReady, user, refreshMyOrders, refreshGuestLocalOrders]);

  const handleGuestTrackOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = trackInput.trim();
    if (!raw) {
      setTrackFeedback({ type: 'err', msg: 'Enter your 10-digit mobile number or Order ID (e.g. A000012).' });
      return;
    }
    setTrackingLoading(true);
    setTrackFeedback(null);

    try {
      const deletedSet = new Set(getDeletedOrderIds());
      const foundMap = new Map<string, any>();

      const cleanOrderCandidate = raw.replace(/^#/, '').trim().toUpperCase();
      if (cleanOrderCandidate) {
        const orderSnap = await getDocs(
          query(collection(db, 'bookings'), where('orderId', '==', cleanOrderCandidate))
        );
        orderSnap.docs.forEach(d => {
          const mapped = mapBookingFromDb(d.data(), d.id);
          if (!deletedSet.has(mapped.orderId) && !deletedSet.has(mapped.id)) {
            foundMap.set(mapped.orderId || mapped.id, mapped);
          }
        });
      }

      const digits = raw.replace(/\D/g, '');
      const phoneCandidates = Array.from(
        new Set([raw, digits, digits.length > 10 ? digits.slice(-10) : digits].filter(Boolean))
      );
      await Promise.all(
        phoneCandidates.map(async ph => {
          const phoneSnap = await getDocs(
            query(collection(db, 'bookings'), where('phoneNumber', '==', ph))
          );
          phoneSnap.docs.forEach(d => {
            const mapped = mapBookingFromDb(d.data(), d.id);
            if (!deletedSet.has(mapped.orderId) && !deletedSet.has(mapped.id)) {
              foundMap.set(mapped.orderId || mapped.id, mapped);
            }
          });
        })
      );

      const matched = Array.from(foundMap.values());
      if (matched.length === 0) {
        setTrackFeedback({
          type: 'err',
          msg: 'No active order found matching that Order ID or phone number.',
        });
      } else {
        const existing = getLocalOrders();
        const merged = [...existing];
        for (const item of matched) {
          const idx = merged.findIndex(
            o => (o.orderId && o.orderId === item.orderId) || (o.id && o.id === item.id)
          );
          if (idx >= 0) merged[idx] = { ...merged[idx], ...item };
          else merged.unshift(item);
        }
        saveAllOrders(merged);
        setLocalOrdersState(merged);
        setTrackInput('');
        setTrackFeedback({
          type: 'ok',
          msg: `Found ${matched.length} ${matched.length === 1 ? 'order' : 'orders'} and synced live status.`,
        });
      }
    } catch {
      setTrackFeedback({
        type: 'err',
        msg: 'Could not look up orders right now. Please check your connection and try again.',
      });
    } finally {
      setTrackingLoading(false);
    }
  };

  const handleConfirmCancel = async (order: any) => {
    const targetOrderId = String(order.orderId || order.id);
    setCancellingId(targetOrderId);
    await cancelMyOrder(order);
    setLocalOrdersState(getLocalOrders());
    setCancellingId(null);
    setConfirmCancelModal(null);
  };

  const handleConfirmDelete = async (order: any) => {
    const targetOrderId = String(order.orderId || order.id);
    setDeletingId(targetOrderId);
    await deleteMyOrder(order);
    setLocalOrdersState(getLocalOrders());
    setDeletingId(null);
    setConfirmDeleteModal(null);
  };

  if (!authReady || !remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-xs font-bold text-[var(--text-muted)]">Loading orders...</p>
        </div>
      </div>
    );
  }
  if (paymentSettings.blockAccountOrders) {
    return null;
  }

  const displayOrders = user ? myOrders : localOrdersState;

  // Welcoming Guest Order Tracker & Storefront CTA when no orders exist locally yet (NO login gate)
  if (!user && displayOrders.length === 0) {
    return (
      <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-24">
        <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
          <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
            <h1 className="font-display text-lg font-extrabold text-[var(--text-primary)]">{t('myOrders')}</h1>
            <div className="flex items-center gap-1.5 shrink-0">
              <ThemeSwitcher compact />
              <LanguageSelector />
            </div>
          </div>
        </header>

        <div className="p-4 max-w-xl mx-auto mt-3 space-y-4">
          {/* Guest Order Lookup Card */}
          <div className="theme-card p-5 sm:p-6 rounded-2xl shadow-sm border space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 theme-accent-soft border text-xl rounded-xl flex items-center justify-center shrink-0">
                📦
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
                  Track Your Order (No Login Needed)
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  Orders placed on this device appear here automatically. Ordered from another phone? Enter your Mobile Number or Order ID below.
                </p>
              </div>
            </div>

            <form onSubmit={handleGuestTrackOrder} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={trackInput}
                onChange={e => setTrackInput(e.target.value)}
                placeholder="Mobile Number or Order ID (e.g. A000012)"
                className="flex-1 h-11 px-3.5 rounded-xl border text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={trackingLoading}
                className="theme-cta-btn h-11 px-5 rounded-xl font-extrabold text-xs sm:text-sm whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                {trackingLoading ? 'Searching...' : 'Track Order'}
              </button>
            </form>

            {trackFeedback && (
              <p
                className={`text-xs font-bold p-3 rounded-xl border ${
                  trackFeedback.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {trackFeedback.msg}
              </p>
            )}

            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-[var(--text-muted)]">
                Ready to place a new order without logging in?
              </p>
              <Link
                to="/"
                className="theme-cta-btn h-10 px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center whitespace-nowrap"
              >
                Browse Products →
              </Link>
            </div>
          </div>

          {/* Strictly Optional Cross-Device Sign-In */}
          {paymentSettings.enableLoginButton !== false && (
            <div className="theme-card p-5 rounded-2xl border space-y-3 text-center">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Optional: Sign in to sync orders across devices
              </p>
              <button
                type="button"
                onClick={async () => {
                  setLoginError('');
                  const res = await signInWithGoogle();
                  if (res.error) setLoginError(res.error);
                }}
                disabled={signingIn}
                className="w-full h-10 theme-accent-soft border hover:opacity-90 font-bold px-4 rounded-xl transition text-xs disabled:opacity-60 cursor-pointer"
              >
                {signingIn ? 'Signing in...' : 'Continue with Google / Gmail (Optional)'}
              </button>

              {loginError && (
                <p className="text-[11px] font-bold text-red-600 bg-red-50 border border-red-200 p-2.5 rounded-xl">
                  {loginError}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const getStatusBadge = (status: string) => {
    switch (status?.toLowerCase()) {
      case 'confirmed':
      case 'approved':
        return <span className="bg-green-100 text-green-800 text-[11px] font-extrabold px-2.5 py-1 rounded-md">APPROVED</span>;
      case 'cancelled':
      case 'canceled':
        return <span className="bg-red-100 text-red-800 text-[11px] font-extrabold px-2.5 py-1 rounded-md">CANCELLED</span>;
      case 'rejected':
        return <span className="bg-red-100 text-red-800 text-[11px] font-extrabold px-2.5 py-1 rounded-md">REJECTED</span>;
      case 'pending':
      case 'pending_verification':
      default:
        return <span className="bg-amber-100 text-amber-800 text-[11px] font-extrabold px-2.5 py-1 rounded-md">PENDING VERIFICATION</span>;
    }
  };

  const approvedCount = displayOrders.filter(
    o => o.status?.toLowerCase() === 'confirmed' || o.status?.toLowerCase() === 'approved'
  ).length;
  const pendingCount = displayOrders.filter(
    o => !o.status || o.status === 'pending' || o.status === 'pending_verification'
  ).length;

  return (
    <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-24">
      {/* Header */}
      <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-extrabold text-[var(--text-primary)] leading-tight">{t('myOrders')}</h1>
            <p className="text-[11px] font-semibold theme-accent-text truncate">
              {user ? user.email : 'Guest & Device Orders (No login required)'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => (user ? refreshMyOrders() : refreshGuestLocalOrders())}
              disabled={refreshingGuest}
              className="h-9 px-2.5 theme-accent-soft border rounded-lg text-[11px] font-extrabold transition cursor-pointer disabled:opacity-60"
              title="Refresh Order Status"
            >
              {refreshingGuest ? '...' : '🔄 Refresh'}
            </button>
            <ThemeSwitcher compact />
            <LanguageSelector />
          </div>
        </div>
      </header>

      <div className="max-w-3xl mx-auto p-4 space-y-4">
        {/* Inline Track Order by Phone / Order ID bar for Guests */}
        {!user && (
          <form
            onSubmit={handleGuestTrackOrder}
            className="theme-card p-3 rounded-2xl border flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
          >
            <input
              type="text"
              value={trackInput}
              onChange={e => setTrackInput(e.target.value)}
              placeholder="Track another order by Phone or Order ID..."
              className="flex-1 h-9.5 px-3 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={trackingLoading}
              className="theme-cta-btn h-9.5 px-4 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {trackingLoading ? 'Tracking...' : 'Track Order'}
            </button>
          </form>
        )}

        {trackFeedback && !user && (
          <p
            className={`text-xs font-bold p-2.5 rounded-xl border ${
              trackFeedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {trackFeedback.msg}
          </p>
        )}

        {/* Exact Order Count Summary Banner */}
        <div className="theme-card p-3.5 rounded-2xl shadow-xs border grid grid-cols-3 gap-2 text-center">
          <div className="bg-blue-50 p-2 rounded-xl">
            <p className="text-[10px] font-bold text-blue-700 uppercase">Total Orders</p>
            <p className="text-base font-black text-blue-900">{displayOrders.length}</p>
          </div>
          <div className="bg-amber-50 p-2 rounded-xl">
            <p className="text-[10px] font-bold text-amber-700 uppercase">Pending</p>
            <p className="text-base font-black text-amber-900">{pendingCount}</p>
          </div>
          <div className="bg-emerald-50 p-2 rounded-xl">
            <p className="text-[10px] font-bold text-emerald-700 uppercase">Approved</p>
            <p className="text-base font-black text-emerald-900">{approvedCount}</p>
          </div>
        </div>

        {loadingOrders && displayOrders.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl text-center shadow-sm">
            <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
            <p className="text-xs font-bold text-gray-500">Loading orders...</p>
          </div>
        ) : displayOrders.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl text-center shadow-sm my-4">
            <p className="text-4xl mb-3">📦</p>
            <h3 className="font-bold text-lg text-gray-800 mb-1">No Orders Placed Yet</h3>
            <p className="text-xs text-gray-500 mb-4">
              Explore products to place your first booking without any login hassle.
            </p>
            <Link to="/" className="inline-block bg-blue-600 text-white font-bold text-xs px-6 py-3 rounded-full shadow">
              Explore Products
            </Link>
          </div>
        ) : (
          displayOrders.map((order, idx) => {
            const isCancelled = order.status?.toLowerCase() === 'cancelled';
            const targetId = String(order.orderId || order.id || `AC-${idx}`);

            return (
              <div
                key={targetId}
                className={`bg-white p-4 rounded-2xl shadow-sm border transition relative ${
                  isCancelled ? 'border-red-200 bg-gray-50/50 opacity-95' : 'border-gray-100'
                }`}
              >
                {/* Header info */}
                <div className="flex items-center justify-between gap-2 border-b pb-2 mb-3 flex-wrap">
                  <div>
                    <p className="text-xs font-bold text-gray-500">ORDER #{targetId}</p>
                    <p className="text-[11px] text-gray-400">
                      {order.createdAt?.seconds
                        ? new Date(order.createdAt.seconds * 1000).toLocaleDateString()
                        : order.createdAt
                        ? new Date(order.createdAt).toLocaleDateString()
                        : 'Recently'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {!isCancelled && order.status?.toLowerCase() !== 'rejected' && (
                      order.deliveryStatus === 'delivered' ? (
                        <span className="bg-emerald-600 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-md">
                          📦 DELIVERED
                        </span>
                      ) : order.deliveryStatus === 'shipped' ? (
                        <span className="bg-sky-600 text-white text-[10px] font-extrabold px-2.5 py-1 rounded-md">
                          🚚 COURIER DISPATCHED
                        </span>
                      ) : null
                    )}
                    {order.paymentStatus === 'Paid' || order.paymentStatus === 'COD Collected / Paid' ? (
                      <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-black px-2 py-1 rounded-md">
                        ✓ {order.paymentStatus === 'COD Collected / Paid' ? 'COD COLLECTED / PAID' : 'PAID'}
                      </span>
                    ) : order.paymentMethod === 'COD' ? (
                      <span className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-1 rounded-md">
                        💵 {order.paymentStatus || 'COD PENDING'}
                      </span>
                    ) : null}
                    {getStatusBadge(order.status)}
                  </div>
                </div>

                {/* Product details */}
                <div className="flex items-center gap-3 relative">
                  <div className="w-16 h-16 bg-gray-100 rounded-xl overflow-hidden flex-shrink-0 relative flex items-center justify-center border border-gray-200">
                    {(() => {
                      const productThumb = resolveOrderProductImage(order, catalogProducts);
                      if (productThumb && !brokenOrderThumbs[targetId]) {
                        return (
                          <img
                            src={productThumb}
                            alt={order.productName || 'product'}
                            onError={() => setBrokenOrderThumbs(prev => ({ ...prev, [targetId]: true }))}
                            className="w-full h-full object-cover"
                          />
                        );
                      }
                      return <span className="text-xl text-gray-400">📦</span>;
                    })()}
                  </div>

                  <div className="flex-1 min-w-0 pr-2">
                    <h4 className="font-bold text-sm text-gray-900 truncate">
                      {order.productName || 'Amal Coolguard Vest'}
                      {Number(order.quantity || 1) > 1 && (
                        <span className="ml-1.5 text-xs font-extrabold text-blue-700 tabular-nums">
                          ×{Number(order.quantity)}
                        </span>
                      )}
                    </h4>
                    {(order.selectedColor || order.selectedSize) && (
                      <p className="text-[11px] font-bold text-indigo-700 truncate">
                        {[
                          order.selectedColor ? `Color: ${order.selectedColor}` : '',
                          order.selectedSize ? `Size: ${order.selectedSize}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 truncate">Customer: {order.customerName}</p>
                    <p className="text-sm font-extrabold text-blue-700 mt-0.5">
                      ₹{order.price || 2499}
                      {Number(order.gstPercent || 0) > 0 && (
                        <span className="text-[10px] font-bold text-amber-700 ml-1">
                          (+{order.gstPercent}% GST)
                        </span>
                      )}
                      {Number(order.deliveryCharge || 0) > 0 && (
                        <span className="text-[10px] font-bold text-gray-500 ml-1">
                          (Incl. ₹{order.deliveryCharge} Delivery)
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {order.isLocalGroceryOrder && (
                  <div className="mt-3 space-y-2">
                    <GroceryBillReceipt
                      storeName={lang === 'ml' ? 'അമൽ ഡെയ്‌ലി മാർട്ട്' : 'AMAL DAILY MART'}
                      billNumber={targetId}
                      dateText={
                        order.createdAt?.seconds
                          ? new Date(order.createdAt.seconds * 1000).toLocaleString(lang === 'ml' ? 'ml-IN' : 'en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : order.createdAt
                            ? new Date(order.createdAt).toLocaleString(lang === 'ml' ? 'ml-IN' : 'en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : undefined
                      }
                      paymentLabel={
                        order.paymentStatus === 'Paid' || order.paymentStatus === 'COD Collected / Paid'
                          ? lang === 'ml'
                            ? 'പണമടച്ചു (PAID)'
                            : order.paymentStatus
                          : order.paymentMethod === 'COD'
                            ? lang === 'ml'
                              ? 'ക്യാഷ് ഓൺ ഡെലിവറി (COD)'
                              : 'Cash on Delivery (COD)'
                            : order.paymentMethod || 'Pending'
                      }
                      paymentRef={order.payment_id || undefined}
                      items={parseGrocerySummaryToBillItems(
                        order.groceryItemsSummary,
                        order.productName,
                        Number(order.productPrice || order.price || 0),
                        Number(order.quantity || 1)
                      )}
                      subtotal={
                        typeof order.productPrice === 'number' && order.productPrice > 0
                          ? order.productPrice
                          : undefined
                      }
                      deliveryCharge={
                        typeof order.deliveryCharge === 'number' ? order.deliveryCharge : 0
                      }
                      deliveryDistanceKm={
                        typeof order.deliveryDistanceKm === 'number' && order.deliveryDistanceKm > 0
                          ? order.deliveryDistanceKm
                          : undefined
                      }
                      grandTotal={Number(order.price || order.productPrice || 0)}
                      isMl={lang === 'ml'}
                      showPrintButton
                    />

                    {order.deliveryPartnerName && (
                      <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs text-emerald-950 flex-wrap">
                        <span className="font-bold">
                          🛵 {lang === 'ml' ? 'ഡെലിവറി പാർട്ണർ' : 'Delivery Partner'}: {order.deliveryPartnerName}
                        </span>
                        {order.deliveryPartnerPhone && (
                          <a
                            href={`tel:${order.deliveryPartnerPhone}`}
                            className="font-extrabold text-emerald-700 underline"
                          >
                            📞 {lang === 'ml' ? 'വിളിക്കുക' : 'Call'}
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Live Courier & Delivery Progress Section (Non-grocery orders only — grocery shows clean bill only) */}
                {!order.isLocalGroceryOrder && !isCancelled && order.status?.toLowerCase() !== 'rejected' && (() => {
                  const isConfirmed =
                    order.status?.toLowerCase() === 'confirmed' ||
                    order.status?.toLowerCase() === 'approved';
                  const isDispatched =
                    order.deliveryStatus === 'shipped' || order.deliveryStatus === 'delivered';
                  const isDelivered = order.deliveryStatus === 'delivered';
                  const stageIdx = resolveShipmentStageIndex(order);
                  const liveStageLabel =
                    order.shipmentStatus ||
                    (isDelivered
                      ? 'Delivered'
                      : isDispatched
                      ? 'Picked Up & In Transit'
                      : isConfirmed
                      ? 'Confirmed • Preparing Dispatch'
                      : 'Awaiting Confirmation');
                  const isRefreshingThis = refreshingTrackingId === targetId;

                  return (
                    <div className="bg-sky-50/80 border border-sky-200 p-3.5 rounded-2xl mt-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-extrabold text-sky-950 flex items-center gap-1.5">
                          <span>🚚</span> Live Delivery &amp; AWB Tracking
                        </span>
                        <span
                          className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                            isDelivered
                              ? 'bg-emerald-600 text-white'
                              : isDispatched
                              ? 'bg-sky-600 text-white'
                              : isConfirmed
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : 'bg-white text-gray-600 border border-gray-200'
                          }`}
                        >
                          {liveStageLabel}
                        </span>
                      </div>

                      {/* 4-Step Live Shipment Timeline */}
                      <div className="grid grid-cols-4 gap-1 text-center text-[9.5px] font-bold">
                        <div
                          className={`p-1.5 rounded-lg border ${
                            isConfirmed || stageIdx >= 0
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-white border-gray-200 text-gray-500'
                          }`}
                        >
                          <p>{isConfirmed || stageIdx >= 0 ? '✓ Booked' : '1. Ordered'}</p>
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            stageIdx >= 1 || isDispatched
                              ? 'bg-sky-600 border-sky-700 text-white'
                              : 'bg-white border-gray-200 text-gray-500'
                          }`}
                        >
                          <p>Picked Up</p>
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            stageIdx >= 2 || isDelivered
                              ? 'bg-indigo-600 border-indigo-700 text-white'
                              : 'bg-white border-gray-200 text-gray-500'
                          }`}
                        >
                          <p>{stageIdx === 3 ? 'Out for Del.' : 'In Transit'}</p>
                        </div>
                        <div
                          className={`p-1.5 rounded-lg border ${
                            isDelivered || stageIdx >= 4
                              ? 'bg-emerald-600 border-emerald-700 text-white'
                              : 'bg-white border-gray-200 text-gray-500'
                          }`}
                        >
                          <p>Delivered</p>
                        </div>
                      </div>

                      {(order.currentLocation || order.courierName || order.dispatchedAt || order.lastTrackedAt) && (
                        <div className="bg-white/90 border border-sky-200 rounded-xl p-2.5 text-[10.5px] text-sky-950 space-y-1">
                          {order.currentLocation && (
                            <p className="font-bold text-emerald-800">
                              📍 Current Hub: {order.currentLocation}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sky-900 font-semibold">
                            {order.courierName && <span>Courier: {order.courierName}</span>}
                            {order.dispatchedAt && (
                              <span>Booked: {new Date(order.dispatchedAt).toLocaleDateString()}</span>
                            )}
                            {order.lastTrackedAt && (
                              <span>
                                Synced: {new Date(order.lastTrackedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            )}
                            {order.deliveredAt && (
                              <span>Delivered: {new Date(order.deliveredAt).toLocaleDateString()}</span>
                            )}
                          </div>
                        </div>
                      )}

                      {(isDispatched || order.pickedUpAt) && (
                        <PorterRouteCard
                          mode="delivery"
                          stage={
                            isDelivered
                              ? 'delivered'
                              : order.deliveryBoyStatus === 'out_for_delivery'
                                ? 'on_the_way'
                                : order.deliveryBoyStatus === 'picked_up' || isDispatched
                                  ? 'picked_up'
                                  : 'pending'
                          }
                          pickupLabel={lang === 'ml' ? 'പിക്കപ്പ് ഹബ്' : 'Store / Hub Pickup'}
                          pickupAddress={order.pickupAddress || 'Amal Daily Mart Hub'}
                          pickupLat={order.pickupLat}
                          pickupLng={order.pickupLng}
                          dropLabel={lang === 'ml' ? 'നിങ്ങളുടെ വിലാസം' : 'Delivery Drop Address'}
                          dropAddress={order.address || 'Customer Address'}
                          dropPincode={order.pincode}
                          dropLat={order.dropLat}
                          dropLng={order.dropLng}
                          partnerLat={order.partnerLat}
                          partnerLng={order.partnerLng}
                          pickedUpAt={order.pickedUpAt}
                          lastTrackedAt={order.lastTrackedAt}
                          isMl={lang === 'ml'}
                          compact
                        />
                      )}

                      {(isConfirmed || order.trackingId) && (
                        <button
                          type="button"
                          onClick={() => handleRefreshSingleOrderTracking(order)}
                          disabled={isRefreshingThis}
                          className="w-full bg-white hover:bg-sky-100 text-sky-900 border border-sky-300 font-extrabold text-[11px] py-1.5 px-3 rounded-xl transition cursor-pointer disabled:opacity-60"
                        >
                          {isRefreshingThis
                            ? '⏳ Refreshing Shipment Status...'
                            : trackingRefreshedMsg === targetId
                            ? '✓ Live Status Synced!'
                            : '🔄 Refresh Live Tracking Status'}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Estimated Delivery Time Banner (Set by Admin) */}
                {order.estimatedDeliveryDays && (
                  <div className="bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 rounded-2xl mt-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                      <span>⏱️</span> Estimated Delivery Time:
                    </span>
                    <span className="text-xs font-black text-emerald-900 bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200">
                      {formatDeliveryTimeLabel(order.estimatedDeliveryDays)}
                    </span>
                  </div>
                )}

                {/* Live Tracking ID Card (Auto-assigned on approval) */}
                {order.trackingId && (
                  <div className="bg-blue-50 border border-blue-200 p-3.5 rounded-2xl mt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-extrabold text-blue-800 uppercase tracking-wider">
                          🚚 AWB Tracking ID {order.courierName ? `(${order.courierName})` : ''}
                        </p>
                        <a
                          href={
                            order.trackingUrl?.trim()
                              ? order.trackingUrl
                              : `https://www.google.com/search?q=${encodeURIComponent(`${order.trackingId} tracking`)}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono font-black text-sm text-blue-700 underline hover:text-blue-900 inline-flex items-center gap-1 mt-0.5"
                        >
                          <span>{order.trackingId}</span>
                          <span className="text-xs">↗</span>
                        </a>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(String(order.trackingId));
                          setCopiedTrackingId(targetId);
                          setTimeout(() => setCopiedTrackingId(prev => (prev === targetId ? null : prev)), 2500);
                        }}
                        className="bg-white hover:bg-blue-100 text-blue-800 border border-blue-300 font-extrabold text-[11px] px-3 py-1.5 rounded-xl shadow-xs shrink-0 transition"
                      >
                        {copiedTrackingId === targetId ? '✓ Copied!' : '📋 Copy AWB'}
                      </button>
                    </div>

                    <a
                      href={
                        order.trackingUrl?.trim()
                          ? order.trackingUrl
                          : `https://www.google.com/search?q=${encodeURIComponent(`${order.trackingId} tracking`)}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white font-extrabold py-2 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition"
                    >
                      <span>🌐</span>
                      <span>Track on {order.courierName || 'Courier'} Website</span>
                    </a>
                  </div>
                )}

                {/* Address & Payment Info (Non-grocery orders — grocery displays clean bill receipt above) */}
                {!order.isLocalGroceryOrder && (
                  <div className="bg-gray-50 p-3 rounded-xl text-xs text-gray-600 space-y-1 mt-3">
                    <p><span className="font-bold">Phone:</span> {order.phoneNumber}</p>
                    {order.address && <p><span className="font-bold">Address:</span> {order.address}, {order.pincode}</p>}
                    <p>
                      <span className="font-bold">Payment Mode:</span>{' '}
                      {order.paymentMethod === 'COD'
                        ? 'Cash on Delivery (COD)'
                        : order.paymentMethod || 'Cash on Delivery (COD)'}
                    </p>
                    {(order.paymentStatus || order.paymentMethod === 'COD') && (
                      <p>
                        <span className="font-bold">Payment Status:</span>{' '}
                        <span
                          className={
                            order.paymentStatus === 'Paid' || order.paymentStatus === 'COD Collected / Paid'
                              ? 'font-extrabold text-emerald-700'
                              : 'font-bold text-amber-700'
                          }
                        >
                          {order.paymentStatus || (order.paymentMethod === 'COD' ? 'COD Pending' : 'Pending')}
                        </span>
                      </p>
                    )}
                    {order.payment_id && (
                      <p>
                        <span className="font-bold">Payment ID:</span>{' '}
                        <span className="font-mono font-semibold text-gray-800">{order.payment_id}</span>
                      </p>
                    )}
                    {Number(order.gstPercent || 0) > 0 && (
                      <p>
                        <span className="font-bold">GST ({order.gstPercent}%):</span> ₹{order.gstAmount || 0}
                        {order.gstNumber ? ` • GSTIN: ${order.gstNumber}` : ''}
                      </p>
                    )}
                    <p>
                      <span className="font-bold">Delivery Charge:</span>{' '}
                      {Number(order.deliveryCharge || 0) > 0 ? `₹${order.deliveryCharge}` : 'Free Delivery'}
                    </p>
                  </div>
                )}

                {/* Payment Screenshot Preview if present */}
                {(order.screenshot || order.paymentScreenshot) && (
                  <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-200 mt-3">
                    <p className="text-[11px] font-bold text-amber-900 mb-1.5 flex items-center gap-1">
                      <span>📷</span> Payment Screenshot Uploaded:
                    </p>
                    <div className="w-full h-36 bg-gray-900 rounded-lg overflow-hidden">
                      <img
                        src={order.screenshot || order.paymentScreenshot}
                        alt="Payment screenshot"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </div>
                )}

                {order.paymentStatus === 'Paid' || order.paymentStatus === 'COD Collected / Paid' ? (
                  <div className="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 text-center mt-3">
                    <p className="font-bold">
                      ✓ {order.paymentStatus === 'COD Collected / Paid' ? 'COD Collected / Paid' : 'Payment Verified (Paid)'}
                    </p>
                    {order.payment_id && (
                      <p className="text-[11px] font-mono text-emerald-800 mt-0.5">
                        Payment ID: {order.payment_id}
                      </p>
                    )}
                  </div>
                ) : order.paymentMethod === 'COD' && !isCancelled && order.status?.toLowerCase() !== 'rejected' ? (
                  <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 text-center mt-3">
                    <p className="font-bold">💵 Cash on Delivery (COD) — Pay on Delivery</p>
                    <p className="text-[11px] text-amber-800">
                      Pay ₹{order.price || 0} in cash or UPI when your order is delivered.
                    </p>
                  </div>
                ) : (!order.status || order.status === 'pending' || order.status === 'pending_verification') && (
                  <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 text-center mt-3">
                    <p className="font-bold">⏳ Verification Pending</p>
                    <p className="text-[11px] text-amber-800">Admin is verifying your order & payment.</p>
                  </div>
                )}

                {/* Customer Cancel & Delete Actions */}
                <div className="flex gap-2 mt-3">
                  {!isCancelled && (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelModal(order)}
                      disabled={cancellingId === targetId}
                      className="flex-1 bg-amber-50 text-amber-700 hover:bg-amber-600 hover:text-white border border-amber-200 font-extrabold text-xs py-2.5 rounded-xl transition shadow-xs"
                    >
                      {cancellingId === targetId ? 'Cancelling...' : '🚫 Cancel Order'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteModal(order)}
                    disabled={deletingId === targetId}
                    className="flex-1 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white border border-red-200 font-extrabold text-xs py-2.5 rounded-xl transition shadow-xs"
                  >
                    {deletingId === targetId ? 'Deleting...' : '🗑️ Delete Order (ഡിലീറ്റ്)'}
                  </button>
                </div>

                {/* Direct WhatsApp Contact Button for this order */}
                {paymentSettings.enableWhatsAppWidget !== false && (() => {
                  const whatsappNum = paymentSettings.whatsappNumber || '6238113451';
                  return (
                    <a
                      href={`https://wa.me/91${whatsappNum}?text=${encodeURIComponent(
                        `Hello Amal Coolguard Customer Support,\nI have a question about my booking:\n\nOrder ID: #${targetId}\nProduct: ${order.productName || 'Cooling Coat'}\nAmount: ₹${order.price || 2499}\nCustomer: ${order.customerName}\nPhone: ${order.phoneNumber}`
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition mt-2.5"
                    >
                      <span className="text-base">💬</span>
                      <span>Send Order details to Customer Care WhatsApp ({whatsappNum})</span>
                    </a>
                  );
                })()}

                {isCancelled && (
                  <div className="p-2.5 bg-red-50 rounded-xl border border-red-200 text-xs text-red-800 text-center font-bold mt-3">
                    🚫 Order Cancelled By You
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Confirmation Modal for Cancel Order */}
      {confirmCancelModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[200] p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150 text-center">
            <div className="w-14 h-14 bg-amber-100 text-amber-600 text-2xl rounded-full flex items-center justify-center mx-auto">
              🚫
            </div>
            <div>
              <h3 className="text-xl font-extrabold text-gray-900">Cancel Order?</h3>
              <p className="text-xs text-gray-600 mt-1">
                Are you sure you want to cancel order{' '}
                <span className="font-bold">#{confirmCancelModal.orderId || confirmCancelModal.id}</span> for{' '}
                <span className="font-bold">{confirmCancelModal.productName || 'Cooling Vest'}</span>?
              </p>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => handleConfirmCancel(confirmCancelModal)}
                className="flex-1 bg-amber-600 text-white font-extrabold py-3 rounded-xl text-xs shadow hover:bg-amber-700"
              >
                Yes, Cancel Order
              </button>
              <button
                onClick={() => setConfirmCancelModal(null)}
                className="flex-1 bg-gray-100 text-gray-800 font-bold py-3 rounded-xl text-xs hover:bg-gray-200"
              >
                Keep Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Permanently Deleting Customer Order */}
      {confirmDeleteModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[200] p-4">
          <div className="bg-white rounded-3xl p-6 shadow-2xl max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150 text-center">
            <div className="w-14 h-14 bg-red-100 text-red-600 text-2xl rounded-full flex items-center justify-center mx-auto">
              🗑️
            </div>
            <div>
              <h3 className="text-xl font-extrabold text-gray-900">Delete Order? (ഓർഡർ ഡിലീറ്റ് ചെയ്യുക)</h3>
              <p className="text-xs text-gray-600 mt-1">
                നിങ്ങളുടെ ഓർഡർ <span className="font-bold">#{confirmDeleteModal.orderId || confirmDeleteModal.id}</span> ({confirmDeleteModal.productName || 'Product'}) സ്ഥിരമായി ഡിലീറ്റ് ചെയ്യണോ?
              </p>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => handleConfirmDelete(confirmDeleteModal)}
                className="flex-1 bg-red-600 text-white font-extrabold py-3 rounded-xl text-xs shadow hover:bg-red-700"
              >
                Yes, Delete Permanently
              </button>
              <button
                onClick={() => setConfirmDeleteModal(null)}
                className="flex-1 bg-gray-100 text-gray-800 font-bold py-3 rounded-xl text-xs hover:bg-gray-200"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
