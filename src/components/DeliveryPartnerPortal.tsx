import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, limit, updateDoc } from 'firebase/firestore';
import { db, mapBookingFromDb } from '../firebase';
import { parseGrocerySummaryToBillItems } from './GroceryBillReceipt';
import {
  DEFAULT_LOCAL_DELIVERY_BOYS,
  type LocalDeliveryBoy,
} from '../utils/groceryStore';
import {
  getDeletedOrderIds,
  getLocalOrders,
  getPaymentSettings,
  isPaymentSettingsDirty,
  mergeRemotePaymentSettings,
  saveAllOrders,
  type DeliveryBannerCard,
  type StorePaymentSettings,
} from '../utils/storeSync';

type PartnerTab = 'home' | 'orders' | 'earnings' | 'history';

const ACTIVE_PARTNER_KEY = 'amal_active_delivery_partner_id';
const DUTY_ONLINE_KEY = 'amal_delivery_partner_duty_online_v1';

export function isDailyMartGroceryOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  return order.orderType === 'grocery' || order.isLocalGroceryOrder === true;
}

const CARD_THEMES: Record<
  NonNullable<DeliveryBannerCard['theme']>,
  { bg: string; badgeBg: string }
> = {
  teal: {
    bg: 'from-[#007f66] via-[#009578] to-[#005f4c]',
    badgeBg: 'bg-amber-300 text-slate-950',
  },
  emerald: {
    bg: 'from-emerald-700 via-emerald-600 to-teal-700',
    badgeBg: 'bg-white text-emerald-900',
  },
  amber: {
    bg: 'from-amber-600 via-orange-500 to-amber-700',
    badgeBg: 'bg-slate-950 text-amber-300',
  },
  sky: {
    bg: 'from-sky-700 via-blue-600 to-indigo-700',
    badgeBg: 'bg-amber-300 text-slate-950',
  },
  slate: {
    bg: 'from-slate-900 via-slate-800 to-slate-700',
    badgeBg: 'bg-emerald-400 text-slate-950',
  },
};

function resolveOrderStage(
  o: any
): 'pending' | 'picked_up' | 'out_for_delivery' | 'delivered' {
  if (o.deliveryBoyStatus === 'delivered' || o.deliveryStatus === 'delivered') {
    return 'delivered';
  }
  if (o.deliveryBoyStatus === 'out_for_delivery') return 'out_for_delivery';
  if (o.deliveryBoyStatus === 'picked_up' || o.deliveryStatus === 'shipped') {
    return 'picked_up';
  }
  return 'pending';
}

function formatDateTime(value: any): string {
  if (!value) return '';
  const d =
    typeof value === 'object' && typeof value.seconds === 'number'
      ? new Date(value.seconds * 1000)
      : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isSameDay(value: any, refDate: Date): boolean {
  if (!value) return false;
  const d =
    typeof value === 'object' && typeof value.seconds === 'number'
      ? new Date(value.seconds * 1000)
      : new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

interface SwipeOnlineBarProps {
  isOnline: boolean;
  onChange: (next: boolean) => void;
}

function SwipeOnlineBar({ isOnline, onChange }: SwipeOnlineBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);
  const [dragOffset, setDragOffset] = useState(0);

  const getMaxTravel = () => {
    const w = trackRef.current?.clientWidth || 320;
    return Math.max(120, w - 72);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    movedRef.current = false;
    startXRef.current = e.clientX;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 6) movedRef.current = true;
    const limit = getMaxTravel();
    const clamped = isOnline
      ? Math.max(-limit, Math.min(0, dx))
      : Math.max(0, Math.min(limit, dx));
    setDragOffset(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    const limit = getMaxTravel();
    if (!movedRef.current) {
      setDragOffset(0);
      onChange(!isOnline);
      return;
    }
    if (!isOnline && dragOffset >= limit * 0.48) {
      onChange(true);
    } else if (isOnline && dragOffset <= -limit * 0.48) {
      onChange(false);
    }
    setDragOffset(0);
  };

  const knobLeft = isOnline
    ? `calc(100% - 62px + ${Math.min(0, dragOffset)}px)`
    : `${8 + Math.max(0, dragOffset)}px`;

  return (
    <div className="px-4 py-2.5 bg-white border-t border-slate-100">
      <div
        ref={trackRef}
        role="switch"
        aria-checked={isOnline}
        aria-label={isOnline ? 'Online — slide left to go offline' : 'Offline — slide right to go online'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative h-14 rounded-full select-none touch-none flex items-center justify-center overflow-hidden shadow-md transition-colors cursor-grab active:cursor-grabbing ${
          isOnline
            ? 'bg-[#007f66] text-white'
            : 'bg-slate-800 text-white'
        }`}
      >
        <div
          style={{ left: knobLeft }}
          className="absolute top-1.5 bottom-1.5 w-[54px] rounded-full bg-white shadow-sm flex items-center justify-center transition-[left] duration-100 pointer-events-none"
        >
          <span
            className={`inline-flex items-center justify-center w-9 h-6 rounded-full border-2 ${
              isOnline
                ? 'border-[#007f66] bg-[#007f66]/10 justify-end pr-0.5'
                : 'border-slate-500 bg-slate-100 justify-start pl-0.5'
            }`}
          >
            <span
              className={`w-3.5 h-3.5 rounded-full ${
                isOnline ? 'bg-[#007f66]' : 'bg-slate-600'
              }`}
            />
          </span>
        </div>

        <span className="text-[15px] font-black tracking-wider uppercase pointer-events-none">
          {isOnline ? 'ONLINE · GO OFFLINE' : 'OFFLINE · GO ONLINE'}
        </span>
      </div>
    </div>
  );
}

export default function DeliveryPartnerPortal() {
  const [activeTab, setActiveTab] = useState<PartnerTab>('home');
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(DUTY_ONLINE_KEY) === 'true';
  });
  const [orders, setOrders] = useState<any[]>(() => getLocalOrders());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [selectedRiderId, setSelectedRiderId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(ACTIVE_PARTNER_KEY) || '';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [supportOpen, setSupportOpen] = useState(false);
  const [busyOrderKey, setBusyOrderKey] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [cardIndex, setCardIndex] = useState(0);
  const [liveAlertOrder, setLiveAlertOrder] = useState<any | null>(null);
  const seenPendingIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);
  const swipeStartXRef = useRef<number | null>(null);

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3200);
  };

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Daily Mart Delivery Partner';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    const syncLocal = () => {
      setOrders(getLocalOrders());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const unsubBookings = onSnapshot(
      query(collection(db, 'bookings'), limit(120)),
      snap => {
        const deletedSet = new Set(getDeletedOrderIds());
        const remote = snap.docs
          .map(d => mapBookingFromDb(d.data(), d.id))
          .filter(
            o =>
              !deletedSet.has(String(o.orderId || '')) &&
              !deletedSet.has(String(o.docId || o.id || ''))
          );

        const localOnly = getLocalOrders().filter(loc => {
          const oid = String(loc.orderId || '');
          const did = String(loc.docId || loc.id || '');
          if (deletedSet.has(oid) || deletedSet.has(did)) return false;
          return !remote.some(r => r.orderId === oid || r.docId === did);
        });

        const merged = [...remote, ...localOnly].sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setOrders(saveAllOrders(merged));
      },
      () => {
        // Keep local cache if offline
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists() || isPaymentSettingsDirty()) return;
        setPaymentSettings(
          mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>)
        );
      },
      () => {
        // Keep local cache if offline
      }
    );

    return () => {
      unsubBookings();
      unsubSettings();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const riders: LocalDeliveryBoy[] = useMemo(() => {
    return Array.isArray(paymentSettings.localDeliveryBoys) &&
      paymentSettings.localDeliveryBoys.length > 0
      ? paymentSettings.localDeliveryBoys
      : DEFAULT_LOCAL_DELIVERY_BOYS;
  }, [paymentSettings.localDeliveryBoys]);

  const activeRider: LocalDeliveryBoy = useMemo(() => {
    return riders.find(r => r.id === selectedRiderId) || riders[0];
  }, [riders, selectedRiderId]);

  const visibleCards: DeliveryBannerCard[] = useMemo(() => {
    const raw = Array.isArray(paymentSettings.deliveryCards)
      ? paymentSettings.deliveryCards.filter(c => c && c.title && c.visible !== false)
      : [];
    if (raw.length > 0) return raw;
    return [
      {
        id: 'default_grocery_card',
        badge: 'DAILY MART',
        title: 'Grocery Express Dispatch',
        subtitle: 'Slide GO ONLINE below to receive live Daily Mart grocery orders.',
        highlight: 'LIVE',
        theme: 'teal',
        visible: true,
      },
    ];
  }, [paymentSettings.deliveryCards]);

  useEffect(() => {
    if (cardIndex >= visibleCards.length) {
      setCardIndex(0);
    }
  }, [cardIndex, visibleCards.length]);

  // STRICTLY Grocery / Daily Mart orders only (zero food, zero store apparel, zero quick_list)
  const groceryOrders = useMemo(
    () =>
      orders.filter(
        o =>
          isDailyMartGroceryOrder(o) &&
          o.status !== 'cancelled' &&
          o.status !== 'rejected'
      ),
    [orders]
  );

  const openGroceryOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groceryOrders.filter(o => {
      if (resolveOrderStage(o) === 'delivered') return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.phoneNumber || '').toLowerCase().includes(q) ||
        String(o.address || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q)
      );
    });
  }, [groceryOrders, searchQuery]);

  const pendingCount = useMemo(
    () => openGroceryOrders.filter(o => resolveOrderStage(o) === 'pending').length,
    [openGroceryOrders]
  );

  const deliveredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groceryOrders.filter(o => {
      if (resolveOrderStage(o) !== 'delivered') return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q)
      );
    });
  }, [groceryOrders, searchQuery]);

  // Live notification banner when a new grocery order arrives while ONLINE
  useEffect(() => {
    const pendingList = groceryOrders.filter(o => resolveOrderStage(o) === 'pending');
    if (!initialLoadDoneRef.current) {
      pendingList.forEach(o =>
        seenPendingIdsRef.current.add(String(o.orderId || o.docId || o.id))
      );
      initialLoadDoneRef.current = true;
      return;
    }
    const newlyArrived = pendingList.find(
      o => !seenPendingIdsRef.current.has(String(o.orderId || o.docId || o.id))
    );
    pendingList.forEach(o =>
      seenPendingIdsRef.current.add(String(o.orderId || o.docId || o.id))
    );
    if (newlyArrived && isOnline) {
      setLiveAlertOrder(newlyArrived);
    }
  }, [groceryOrders, isOnline]);

  // Real earnings computed strictly from delivered Grocery orders (starts at ₹0)
  const earningsStats = useMemo(() => {
    const now = new Date();
    let totalEarnings = 0;
    let todayEarnings = 0;
    let todayTrips = 0;
    let codCollectedTotal = 0;
    let onlinePaidTotal = 0;

    for (const o of groceryOrders) {
      if (resolveOrderStage(o) !== 'delivered') continue;
      const charge = Number(o.deliveryCharge || 0);
      const safeCharge = Number.isFinite(charge) && charge > 0 ? charge : 0;
      totalEarnings += safeCharge;
      if (isSameDay(o.deliveredAt || o.createdAt, now)) {
        todayEarnings += safeCharge;
        todayTrips += 1;
      }
      const billAmt = Number(o.price || o.productPrice || 0);
      if (Number.isFinite(billAmt) && billAmt > 0) {
        if (o.paymentMethod === 'COD') {
          codCollectedTotal += billAmt;
        } else {
          onlinePaidTotal += billAmt;
        }
      }
    }

    return {
      totalEarnings,
      todayEarnings,
      todayTrips,
      totalTrips: groceryOrders.filter(o => resolveOrderStage(o) === 'delivered').length,
      codCollectedTotal,
      onlinePaidTotal,
    };
  }, [groceryOrders]);

  const handleToggleOnline = (next: boolean) => {
    setIsOnline(next);
    try {
      localStorage.setItem(DUTY_ONLINE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    if (!next) {
      setLiveAlertOrder(null);
      showNotice('You are now OFFLINE');
    } else {
      showNotice('You are now ONLINE · Ready for Grocery orders');
    }
  };

  const handleSelectRider = (id: string) => {
    setSelectedRiderId(id);
    try {
      localStorage.setItem(ACTIVE_PARTNER_KEY, id);
    } catch {
      // ignore
    }
    setMenuOpen(false);
    const chosen = riders.find(r => r.id === id);
    if (chosen) showNotice(`Active Partner: ${chosen.name}`);
  };

  const handleOrderUpdate = async (
    order: any,
    patch: Record<string, any>,
    successText: string
  ) => {
    const orderKey = String(order.orderId || order.id);
    const docId = String(order.docId || order.id || order.orderId);
    setBusyOrderKey(orderKey);
    try {
      await updateDoc(doc(db, 'bookings', docId), patch);
      const updated = orders.map(o =>
        String(o.orderId || o.id) === orderKey ? { ...o, ...patch } : o
      );
      setOrders(saveAllOrders(updated));
      if (liveAlertOrder && String(liveAlertOrder.orderId || liveAlertOrder.id) === orderKey) {
        setLiveAlertOrder(null);
      }
      showNotice(successText);
    } catch {
      showNotice('Could not update order. Please check connection.');
    } finally {
      setBusyOrderKey(null);
    }
  };

  const supportPhone = String(paymentSettings.whatsappNumber || '6238113451').replace(/\D/g, '');
  const cleanWaPhone = supportPhone.length === 10 ? `91${supportPhone}` : supportPhone;

  const currentCard = visibleCards[cardIndex] || visibleCards[0];
  const currentCardTheme = CARD_THEMES[currentCard?.theme || 'teal'] || CARD_THEMES.teal;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#f6f7f9] text-slate-900 flex flex-col">
      {/* Top Header Bar: Hamburger (left) · Live Wallet Pill ₹0 (center) · Search + Support (right) */}
      <header className="sticky top-0 z-40 w-full bg-white border-b border-slate-100 px-3.5 h-14 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="w-10 h-10 rounded-full hover:bg-slate-100 flex flex-col items-center justify-center gap-1.5 cursor-pointer shrink-0"
        >
          <span className="w-5 h-0.5 bg-slate-800 rounded-full" />
          <span className="w-5 h-0.5 bg-slate-800 rounded-full" />
          <span className="w-5 h-0.5 bg-slate-800 rounded-full" />
        </button>

        {/* Center Wallet Pill */}
        <button
          type="button"
          onClick={() => setActiveTab('earnings')}
          className="h-9 px-3.5 rounded-full bg-emerald-50 border border-emerald-100 flex items-center gap-2 cursor-pointer hover:bg-emerald-100/70 transition shrink-0"
        >
          <span className="w-6 h-6 rounded-full bg-[#007f66] text-white flex items-center justify-center text-xs">
            ₹
          </span>
          <span className="font-black text-sm text-slate-900 tabular-nums">
            ₹{earningsStats.totalEarnings.toLocaleString('en-IN')}
          </span>
        </button>

        {/* Right Icons: Search + Support */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSearchOpen(v => !v);
              if (!searchOpen) setActiveTab('orders');
            }}
            aria-label="Search grocery orders"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800 cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.1">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setSupportOpen(true)}
            aria-label="Support"
            className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-800 cursor-pointer"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 13a8 8 0 0116 0" strokeLinecap="round" />
              <rect x="3" y="13" width="4" height="6" rx="2" />
              <rect x="17" y="13" width="4" height="6" rx="2" />
              <path d="M19 19a3 3 0 01-3 3h-3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      {/* Expandable Search Bar */}
      {searchOpen && (
        <div className="bg-white border-b border-slate-200 px-4 py-2.5">
          <div className="max-w-xl mx-auto flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search grocery order ID, customer, item or address..."
              className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-100 text-xs font-semibold outline-none focus:ring-2 focus:ring-[#007f66]"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-bold text-slate-500 px-2 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Incoming Grocery Order Notification */}
      {liveAlertOrder && isOnline && (
        <div className="px-4 pt-3 max-w-xl w-full mx-auto">
          <div className="rounded-2xl bg-[#007f66] text-white p-3.5 shadow-lg flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                New Grocery Order
              </p>
              <p className="text-sm font-black truncate">
                #{liveAlertOrder.orderId || liveAlertOrder.id} ·{' '}
                {liveAlertOrder.customerName || 'Customer'}
              </p>
              <p className="text-[11px] text-white/90 truncate">
                ₹{Number(liveAlertOrder.price || 0).toLocaleString('en-IN')} · Delivery ₹
                {Number(liveAlertOrder.deliveryCharge || 0)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('orders');
                  setLiveAlertOrder(null);
                }}
                className="h-8 px-3 rounded-lg bg-white text-[#007f66] text-xs font-black cursor-pointer"
              >
                View
              </button>
              <button
                type="button"
                onClick={() => setLiveAlertOrder(null)}
                aria-label="Dismiss alert"
                className="w-8 h-8 rounded-lg bg-white/15 text-white text-xs font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notice */}
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold shadow-lg max-w-[90vw] truncate">
          {toastMsg}
        </div>
      )}

      {/* Main Content Area (padded above sticky swipe bar + 4-tab bottom nav) */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-4 pb-40">
        {/* TAB 1: HOME — ONLY clean swipeable Admin-managed Banner Card Carousel */}
        {activeTab === 'home' && (
          <div className="space-y-4">
            <div
              onTouchStart={e => {
                swipeStartXRef.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={e => {
                if (swipeStartXRef.current === null || visibleCards.length <= 1) return;
                const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
                const dx = endX - swipeStartXRef.current;
                swipeStartXRef.current = null;
                if (dx < -40) {
                  setCardIndex(i => (i + 1) % visibleCards.length);
                } else if (dx > 40) {
                  setCardIndex(i => (i - 1 + visibleCards.length) % visibleCards.length);
                }
              }}
              className="relative"
            >
              <div
                className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${currentCardTheme.bg} text-white p-5 min-h-[148px] flex items-center justify-between gap-3 shadow-md`}
              >
                {currentCard?.imageUrl && (
                  <img
                    src={currentCard.imageUrl}
                    alt={currentCard.title}
                    className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
                  />
                )}
                <div className="relative z-10 min-w-0 space-y-1.5">
                  {currentCard?.badge && (
                    <span
                      className={`inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md ${currentCardTheme.badgeBg}`}
                    >
                      {currentCard.badge}
                    </span>
                  )}
                  <h2 className="text-xl font-black leading-tight break-words">
                    {currentCard?.title}
                  </h2>
                  {currentCard?.subtitle && (
                    <p className="text-xs text-white/90 leading-relaxed break-words">
                      {currentCard.subtitle}
                    </p>
                  )}
                </div>
                {currentCard?.highlight && (
                  <div className="relative z-10 shrink-0 bg-white text-slate-950 rounded-xl px-3.5 py-2.5 text-center shadow-sm">
                    <span className="font-black text-lg leading-none whitespace-nowrap">
                      {currentCard.highlight}
                    </span>
                  </div>
                )}
              </div>

              {/* Pagination Dots */}
              {visibleCards.length > 1 && (
                <div className="flex items-center justify-center gap-1.5 mt-3">
                  {visibleCards.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`Show card ${idx + 1}`}
                      onClick={() => setCardIndex(idx)}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === cardIndex ? 'w-5 bg-[#007f66]' : 'w-1.5 bg-slate-300'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: GROCERY ORDERS ONLY */}
        {activeTab === 'orders' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-black text-slate-900">
                Grocery Orders ({openGroceryOrders.length})
              </h1>
              <span
                className={`text-[10.5px] font-black px-2.5 py-1 rounded-full ${
                  isOnline
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>

            {!isOnline && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 font-semibold">
                You are currently <strong>OFFLINE</strong>. Slide <strong>GO ONLINE</strong> below
                to accept and receive live Daily Mart grocery orders.
              </div>
            )}

            {openGroceryOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-1.5">
                <p className="text-3xl">🛒</p>
                <p className="text-sm font-black text-slate-800">No Active Grocery Orders</p>
                <p className="text-xs text-slate-500">
                  New Daily Mart grocery orders will appear here automatically.
                </p>
              </div>
            ) : (
              openGroceryOrders.map(order => {
                const orderKey = String(order.orderId || order.id);
                const stage = resolveOrderStage(order);
                const items = parseGrocerySummaryToBillItems(
                  order.groceryItemsSummary,
                  order.productName,
                  Number(order.productPrice || order.price || 0),
                  Number(order.quantity || 1)
                );
                const deliveryCharge = Number(order.deliveryCharge || 0);
                const grandTotal = Number(order.price || order.productPrice || 0);
                const isCod = order.paymentMethod === 'COD';
                const isCodCollected =
                  order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid';
                const busy = busyOrderKey === orderKey;
                const cleanPhone = String(order.phoneNumber || '').replace(/\D/g, '');

                return (
                  <div
                    key={orderKey}
                    className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-black text-sm text-slate-900">Order #{orderKey}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTime(order.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                          stage === 'out_for_delivery'
                            ? 'bg-sky-100 text-sky-800'
                            : stage === 'picked_up'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {stage.replace(/_/g, ' ')}
                      </span>
                    </div>

                    <div className="p-4 space-y-3 text-xs">
                      {/* Grocery Items & Weights */}
                      <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-1.5">
                        <p className="text-[10.5px] font-black uppercase tracking-wider text-slate-500">
                          Grocery Items ({items.length})
                        </p>
                        {items.map((item, idx) => (
                          <div
                            key={`${orderKey}_item_${idx}`}
                            className="flex items-start justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-slate-800 break-words">
                              {item.name}
                              {item.unitLabel ? ` (${item.unitLabel})` : ''}
                              {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                            </span>
                            <span className="font-black text-slate-900 shrink-0 tabular-nums">
                              ₹{Number(item.amount || 0).toLocaleString('en-IN')}
                            </span>
                          </div>
                        ))}
                        <div className="pt-1.5 mt-1 border-t border-slate-200 flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-600">Delivery Charge</span>
                          <span className="font-black text-[#007f66] tabular-nums">
                            {deliveryCharge > 0 ? `₹${deliveryCharge}` : 'FREE'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs font-black">
                          <span>Total Bill</span>
                          <span className="tabular-nums">
                            ₹{grandTotal.toLocaleString('en-IN')} ·{' '}
                            <span className={isCod ? 'text-amber-700' : 'text-emerald-700'}>
                              {isCod ? (isCodCollected ? 'COD Paid' : 'COD Collect') : 'Paid'}
                            </span>
                          </span>
                        </div>
                      </div>

                      {/* Customer Address & Call */}
                      <div className="rounded-xl bg-sky-50/70 border border-sky-100 p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-black text-slate-900">
                            {order.customerName || 'Customer'}
                          </p>
                          {cleanPhone && (
                            <a
                              href={`tel:${cleanPhone}`}
                              className="px-2.5 py-1 rounded-lg bg-[#007f66] text-white text-[11px] font-bold shrink-0"
                            >
                              Call
                            </a>
                          )}
                        </div>
                        <p className="text-slate-700 leading-snug break-words">
                          {order.address || 'No address provided'}
                          {order.pincode ? ` - ${order.pincode}` : ''}
                        </p>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-wrap gap-2">
                        {stage === 'pending' && (
                          <button
                            type="button"
                            disabled={busy || !isOnline}
                            onClick={() =>
                              handleOrderUpdate(
                                order,
                                {
                                  deliveryPartnerName: activeRider.name,
                                  deliveryPartnerPhone: activeRider.phone,
                                  deliveryBoyStatus: 'picked_up',
                                  deliveryStatus: 'shipped',
                                  pickedUpAt: new Date().toISOString(),
                                },
                                `Order #${orderKey} picked up!`
                              )
                            }
                            className="flex-1 h-10 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-50 text-white font-black text-xs cursor-pointer"
                          >
                            {busy ? 'Updating...' : 'Accept & Pick Up'}
                          </button>
                        )}
                        {stage === 'picked_up' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleOrderUpdate(
                                order,
                                {
                                  deliveryBoyStatus: 'out_for_delivery',
                                  deliveryStatus: 'shipped',
                                },
                                `Order #${orderKey} out for delivery!`
                              )
                            }
                            className="flex-1 h-10 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-black text-xs cursor-pointer"
                          >
                            {busy ? 'Updating...' : 'Out for Delivery'}
                          </button>
                        )}
                        {stage === 'out_for_delivery' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleOrderUpdate(
                                order,
                                {
                                  deliveryBoyStatus: 'delivered',
                                  deliveryStatus: 'delivered',
                                  status: 'completed',
                                  deliveredAt: new Date().toISOString(),
                                  ...(isCod ? { paymentStatus: 'COD Collected / Paid' } : {}),
                                },
                                `Order #${orderKey} delivered!`
                              )
                            }
                            className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs cursor-pointer"
                          >
                            {busy ? 'Updating...' : isCod ? 'Mark Delivered & COD Paid' : 'Mark Delivered'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: EARNINGS (Strictly live from delivered Grocery orders — starts at ₹0) */}
        {activeTab === 'earnings' && (
          <div className="space-y-3">
            <h1 className="text-base font-black text-slate-900">Earnings Summary</h1>

            <div className="rounded-2xl bg-gradient-to-r from-[#007f66] to-[#005f4c] text-white p-5 shadow-md">
              <p className="text-xs font-bold text-white/80 uppercase tracking-wider">
                Total Delivery Earnings
              </p>
              <p className="text-3xl font-black mt-1 tabular-nums">
                ₹{earningsStats.totalEarnings.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-white/85 mt-1">
                From {earningsStats.totalTrips} delivered grocery{' '}
                {earningsStats.totalTrips === 1 ? 'order' : 'orders'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold text-slate-500">Today&apos;s Earnings</p>
                <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
                  ₹{earningsStats.todayEarnings.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold text-slate-500">Today&apos;s Trips</p>
                <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
                  {earningsStats.todayTrips}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold text-slate-500">COD Collected</p>
                <p className="text-lg font-black text-amber-700 mt-1 tabular-nums">
                  ₹{earningsStats.codCollectedTotal.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <p className="text-[11px] font-bold text-slate-500">Online Paid Orders</p>
                <p className="text-lg font-black text-emerald-700 mt-1 tabular-nums">
                  ₹{earningsStats.onlinePaidTotal.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: HISTORY (Completed Grocery orders) */}
        {activeTab === 'history' && (
          <div className="space-y-3">
            <h1 className="text-base font-black text-slate-900">
              Delivery History ({deliveredOrders.length})
            </h1>

            {deliveredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-1.5">
                <p className="text-3xl">📋</p>
                <p className="text-sm font-black text-slate-800">No Completed Deliveries Yet</p>
                <p className="text-xs text-slate-500">
                  Delivered Daily Mart grocery orders will appear here.
                </p>
              </div>
            ) : (
              deliveredOrders.map(order => {
                const orderKey = String(order.orderId || order.id);
                const deliveryCharge = Number(order.deliveryCharge || 0);
                const grandTotal = Number(order.price || order.productPrice || 0);
                return (
                  <div
                    key={orderKey}
                    className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-black text-sm text-slate-900 truncate">
                        #{orderKey} · {order.customerName || 'Customer'}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatDateTime(order.deliveredAt || order.createdAt)} ·{' '}
                        {order.paymentMethod || 'Paid'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-sm text-[#007f66] tabular-nums">
                        +₹{deliveryCharge}
                      </p>
                      <p className="text-[10.5px] font-semibold text-slate-500 tabular-nums">
                        Bill ₹{grandTotal.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* Fixed Bottom Controls: Swipe-to-Go-Online right above 4-Tab Navigation Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-40 max-w-xl mx-auto">
        <SwipeOnlineBar isOnline={isOnline} onChange={handleToggleOnline} />

        <nav
          aria-label="Partner navigation"
          className="h-16 bg-white border-t border-slate-200 grid grid-cols-4 items-center"
        >
          {(
            [
              {
                id: 'home' as const,
                label: 'Home',
                icon: (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5.5v-6h-5v6H4a1 1 0 01-1-1v-9.5z" strokeLinejoin="round" />
                  </svg>
                ),
              },
              {
                id: 'orders' as const,
                label: 'Orders',
                badge: isOnline ? pendingCount : 0,
                icon: (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M6 7h12l1 13H5L6 7z" strokeLinejoin="round" />
                    <path d="M9 7a3 3 0 016 0" strokeLinecap="round" />
                  </svg>
                ),
              },
              {
                id: 'earnings' as const,
                label: 'Earnings',
                icon: (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M9 8h6M9 11h6M12 8c2 0 2 3 0 3h-3l4.5 5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
              {
                id: 'history' as const,
                label: 'History',
                icon: (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 8v4l3 2" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M3.5 12a8.5 8.5 0 102.5-6L3 9m0 0V4m0 5h5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ),
              },
            ]
          ).map(tab => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold cursor-pointer transition ${
                  active ? 'text-[#007f66]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="relative">
                  {tab.icon}
                  {Boolean(tab.badge && tab.badge > 0) && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9.5px] font-black flex items-center justify-center">
                      {tab.badge}
                    </span>
                  )}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Hamburger Slide-Over Menu (ZERO Admin Panel or main website links) */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="flex-1 bg-black/45"
            onClick={() => setMenuOpen(false)}
          />
          <div className="w-72 max-w-[82vw] bg-white h-full shadow-2xl flex flex-col order-first">
            <div className="bg-[#007f66] text-white p-5 space-y-1">
              <p className="text-[10.5px] font-black uppercase tracking-wider text-amber-300">
                Daily Mart Grocery Dispatch
              </p>
              <p className="text-lg font-black truncate">{activeRider?.name || 'Partner'}</p>
              <p className="text-xs text-white/85 truncate">
                {activeRider?.phone || ''} · {activeRider?.vehicle || 'Bike'}
              </p>
            </div>
            <div className="p-4 space-y-4 flex-1 overflow-y-auto">
              <div className="space-y-1.5">
                <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                  Switch Rider Profile
                </p>
                {riders.map(r => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleSelectRider(r.id)}
                    className={`w-full text-left p-2.5 rounded-xl border text-xs cursor-pointer ${
                      r.id === activeRider?.id
                        ? 'border-[#007f66] bg-emerald-50 text-[#007f66] font-black'
                        : 'border-slate-200 text-slate-800 font-semibold hover:bg-slate-50'
                    }`}
                  >
                    <p>{r.name}</p>
                    <p className="text-[10.5px] opacity-75">{r.phone}</p>
                  </button>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-100 text-xs space-y-1">
                <p className="font-bold text-slate-700">
                  Status: {isOnline ? 'ONLINE' : 'OFFLINE'}
                </p>
                <p className="text-slate-500">
                  Only Daily Mart Grocery orders are shown in this dispatch view.
                </p>
              </div>
            </div>
            <div className="p-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="w-full h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer"
              >
                Close Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Support Modal */}
      {supportOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSupportOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-xs p-5 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-black text-base text-slate-900">Dispatch Support</h2>
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Need help with a Daily Mart grocery order or delivery? Reach dispatch support directly.
            </p>
            <div className="space-y-2">
              <a
                href={`tel:${supportPhone}`}
                className="w-full h-10 rounded-xl bg-[#007f66] text-white font-black text-xs flex items-center justify-center"
              >
                Call Support ({supportPhone})
              </a>
              <a
                href={`https://wa.me/${cleanWaPhone}?text=${encodeURIComponent(
                  `Hi, I need support regarding Daily Mart grocery delivery (Partner: ${activeRider?.name || ''}).`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-black text-xs flex items-center justify-center"
              >
                WhatsApp Support
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
