import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { db, mapBookingFromDb } from '../firebase';
import { parseGrocerySummaryToBillItems } from './GroceryBillReceipt';
import ActiveDeliveryExecution from './ActiveDeliveryExecution';
import DeliveryKycOnboarding from './DeliveryKycOnboarding';
import {
  PARTNER_REF_SESSION_KEY,
  getEffectiveDeliveryHubs,
  type DeliveryPartnerRef,
} from '../utils/deliveryPartnerTypes';
import {
  MAX_GROCERY_DELIVERY_RADIUS_KM,
  resolveOrderDeliveryDistanceAndFee,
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
): 'unassigned' | 'assigned' | 'picked_up' | 'out_for_delivery' | 'delivered' {
  if (o.deliveryBoyStatus === 'delivered' || o.deliveryStatus === 'delivered') {
    return 'delivered';
  }
  if (o.deliveryBoyStatus === 'out_for_delivery') return 'out_for_delivery';
  if (o.deliveryBoyStatus === 'picked_up' || o.deliveryStatus === 'shipped') {
    return 'picked_up';
  }
  const hasPartner = Boolean(
    String(o.deliveryPartnerName || '').trim() || String(o.deliveryPartnerPhone || '').trim()
  );
  if (o.deliveryBoyStatus === 'assigned' || hasPartner) return 'assigned';
  return 'unassigned';
}

interface ActivePartnerProfile {
  id: string;
  riderId?: string;
  hubId?: string;
  hubName?: string;
  name: string;
  phone: string;
  vehicle: string;
  profilePhotoUrl?: string;
}

function isAssignedToPartner(order: any, rider: ActivePartnerProfile | null): boolean {
  if (!rider) return false;
  const orderName = String(order.deliveryPartnerName || '').trim().toLowerCase();
  const orderPhone = String(order.deliveryPartnerPhone || '').replace(/\D/g, '');
  const riderName = String(rider.name || '').trim().toLowerCase();
  const riderPhone = String(rider.phone || '').replace(/\D/g, '');
  if (orderPhone && riderPhone && orderPhone === riderPhone) return true;
  if (orderName && riderName && orderName === riderName) return true;
  return false;
}

function isOrderClaimedByAnyone(order: any): boolean {
  const status = String(order.deliveryBoyStatus || '').trim().toLowerCase();
  const hasPartner = Boolean(
    String(order.deliveryPartnerName || '').trim() ||
      String(order.deliveryPartnerPhone || '').trim()
  );
  return (
    hasPartner ||
    status === 'assigned' ||
    status === 'picked_up' ||
    status === 'out_for_delivery' ||
    status === 'delivered'
  );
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
        aria-label={
          isOnline
            ? 'Online — slide left to go offline'
            : 'Offline — slide right to go online'
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative h-14 rounded-full select-none touch-none flex items-center justify-center overflow-hidden shadow-md transition-colors cursor-grab active:cursor-grabbing ${
          isOnline ? 'bg-[#007f66] text-white' : 'bg-slate-800 text-white'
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

/**
 * Clean minimal incoming Grocery order card (NO customer bill/invoice breakdown, NO address/phone):
 * Shows ONLY: Total order value (₹), distance & partner fee, exact grocery item names & quantities, and Accept button.
 */
function IncomingBroadcastCard({
  order,
  busy,
  onAccept,
}: {
  order: any;
  busy: boolean;
  onAccept: (order: any) => void;
}) {
  const orderKey = String(order.orderId || order.id);
  const items = parseGrocerySummaryToBillItems(
    order.groceryItemsSummary,
    order.productName,
    Number(order.productPrice || order.price || 0),
    Number(order.quantity || 1)
  );
  const { distanceKm, deliveryFee } = resolveOrderDeliveryDistanceAndFee(order);
  const totalValue = Math.max(0, Math.round(Number(order.price || order.productPrice || 0)));

  return (
    <div className="bg-white rounded-2xl border-2 border-[#007f66] shadow-sm overflow-hidden">
      <div className="px-4 py-3 bg-emerald-50 border-b border-emerald-100 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-[#007f66]">
            New Daily Mart Order
          </p>
          <p className="text-lg font-black text-slate-900 tabular-nums leading-tight">
            ₹{totalValue.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="text-right shrink-0 tabular-nums">
          <p className="text-xs font-black text-slate-800">{distanceKm} km</p>
          <p className="text-sm font-black text-[#007f66]">Fee ₹{deliveryFee}</p>
        </div>
      </div>

      <div className="p-4 space-y-3">
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-black uppercase tracking-wider text-slate-500">
            Items ({items.length})
          </p>
          <ul className="space-y-1 text-xs">
            {items.map((item, idx) => (
              <li
                key={`${orderKey}_inc_${idx}`}
                className="flex items-start justify-between gap-2 bg-slate-50 rounded-lg px-2.5 py-1.5"
              >
                <span className="font-bold text-slate-900 break-words">{item.name}</span>
                <span className="font-black text-[#007f66] shrink-0 whitespace-nowrap">
                  {item.unitLabel || '1 unit'}
                  {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => onAccept(order)}
          className="w-full h-11 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-50 text-white font-black text-sm shadow-sm cursor-pointer"
        >
          {busy ? 'Accepting...' : 'Accept'}
        </button>
      </div>
    </div>
  );
}

export default function DeliveryPartnerPortal() {
  const [activeRefKey, setActiveRefKey] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(PARTNER_REF_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [partnerRef, setPartnerRef] = useState<DeliveryPartnerRef | null>(null);
  const [loadingPartner, setLoadingPartner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(localStorage.getItem(PARTNER_REF_SESSION_KEY));
    } catch {
      return false;
    }
  });

  const [activeTab, setActiveTab] = useState<PartnerTab>('home');
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(DUTY_ONLINE_KEY) === 'true';
  });
  const [orders, setOrders] = useState<any[]>(() => getLocalOrders());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [activeExecutionOrderKey, setActiveExecutionOrderKey] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [supportOpen, setSupportOpen] = useState(false);
  const [busyOrderKey, setBusyOrderKey] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [cardIndex, setCardIndex] = useState(0);
  const swipeStartXRef = useRef<number | null>(null);

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3600);
  };

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Daily Mart Delivery Partner';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  // Subscribe strictly to PII-free lookup doc keyed by active Mobile/Email ref
  useEffect(() => {
    if (!activeRefKey) {
      setPartnerRef(null);
      setLoadingPartner(false);
      setActiveExecutionOrderKey(null);
      return;
    }

    setLoadingPartner(true);
    const ref = doc(db, 'delivery_partner_refs', activeRefKey);
    const unsub = onSnapshot(
      ref,
      snap => {
        if (snap.exists()) {
          setPartnerRef(snap.data() as DeliveryPartnerRef);
        } else {
          setPartnerRef(null);
          setActiveRefKey('');
          try {
            localStorage.removeItem(PARTNER_REF_SESSION_KEY);
          } catch {
            // ignore
          }
        }
        setLoadingPartner(false);
      },
      () => {
        setLoadingPartner(false);
      }
    );

    return () => unsub();
  }, [activeRefKey]);

  const isApproved = Boolean(
    activeRefKey && !loadingPartner && partnerRef && partnerRef.status === 'APPROVED'
  );

  // Attach live orders & card settings listeners ONLY once manager-approved
  useEffect(() => {
    if (!isApproved) return;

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
  }, [isApproved]);

  const activeRider: ActivePartnerProfile | null = useMemo(() => {
    if (!isApproved || !partnerRef) return null;
    return {
      id: partnerRef.partnerId,
      riderId: partnerRef.riderId || '',
      hubId: partnerRef.hubId || '',
      hubName: partnerRef.hubName || '',
      name: partnerRef.fullName,
      phone: partnerRef.phone,
      vehicle: partnerRef.vehicleType || 'Bike',
      profilePhotoUrl: partnerRef.avatarUrl || '',
    };
  }, [isApproved, partnerRef]);

  // Detect live Hub Transfer pushed from Admin Panel and immediately announce + switch feed
  const prevHubRef = useRef<string>('');
  useEffect(() => {
    if (!activeRider) {
      prevHubRef.current = '';
      return;
    }
    const nextHubId = activeRider.hubId || '';
    if (prevHubRef.current && nextHubId && prevHubRef.current !== nextHubId) {
      showNotice(
        `Hub switched to ${nextHubId}${activeRider.hubName ? ` · ${activeRider.hubName}` : ''}`
      );
    }
    prevHubRef.current = nextHubId;
  }, [activeRider?.hubId, activeRider?.hubName]);

  const effectiveHubs = useMemo(
    () => getEffectiveDeliveryHubs(paymentSettings.deliveryHubs),
    [paymentSettings.deliveryHubs]
  );

  const activeHubConfig = useMemo(() => {
    if (!activeRider?.hubId) return null;
    return effectiveHubs.find(h => h.id === activeRider.hubId) || null;
  }, [activeRider?.hubId, effectiveHubs]);

  const visibleCards: DeliveryBannerCard[] = useMemo(() => {
    const raw = Array.isArray(paymentSettings.deliveryCards)
      ? paymentSettings.deliveryCards.filter(c => c && c.title && c.visible !== false)
      : [];
    if (raw.length > 0) return raw;
    return [
      {
        id: 'default_grocery_card',
        badge: 'DAILY MART · 5 KM',
        title: 'Grocery Express Dispatch',
        subtitle:
          'Slide GO ONLINE below to receive live Daily Mart grocery orders (₹25 up to 2 km + ₹10/extra km).',
        highlight: '₹25+',
        theme: 'teal',
        visible: true,
      },
    ];
  }, [paymentSettings.deliveryCards]);

  useEffect(() => {
    if (cardIndex >= visibleCards.length) setCardIndex(0);
  }, [cardIndex, visibleCards.length]);

  // STRICTLY Grocery / Daily Mart orders only (zero food delivery, zero store apparel)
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

  // Incoming unassigned orders within 5 km — STRICTLY scoped to THIS partner's assigned District/Hub Brand ID
  const broadcastOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const myHubId = String(activeRider?.hubId || '').trim().toUpperCase();
    const hubsConfigured = effectiveHubs.length > 0;

    return groceryOrders.filter(o => {
      if (resolveOrderStage(o) !== 'unassigned') return false;
      const orderHubId = String(o.hubId || '').trim().toUpperCase();
      if (myHubId) {
        // Partner is locked to a District/Hub -> NEVER mix orders from other districts!
        if (orderHubId !== myHubId) return false;
      } else if (hubsConfigured && orderHubId) {
        // District hubs exist, order belongs to a specific district, partner not assigned yet -> hide
        return false;
      }
      const { distanceKm } = resolveOrderDeliveryDistanceAndFee(o);
      if (distanceKm > MAX_GROCERY_DELIVERY_RADIUS_KM) return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q)
      );
    });
  }, [groceryOrders, searchQuery, activeRider?.hubId, effectiveHubs]);

  // Orders exclusively accepted by THIS partner (in progress)
  const myActiveOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groceryOrders.filter(o => {
      const stage = resolveOrderStage(o);
      if (stage === 'unassigned' || stage === 'delivered') return false;
      if (!isAssignedToPartner(o, activeRider)) return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q)
      );
    });
  }, [groceryOrders, activeRider, searchQuery]);

  // Delivered orders strictly for THIS partner
  const myDeliveredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groceryOrders.filter(o => {
      if (resolveOrderStage(o) !== 'delivered') return false;
      if (!isAssignedToPartner(o, activeRider)) return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q)
      );
    });
  }, [groceryOrders, activeRider, searchQuery]);

  const activeExecutionOrder = useMemo(() => {
    if (!activeExecutionOrderKey) return null;
    return (
      myActiveOrders.find(
        o => String(o.orderId || o.id) === activeExecutionOrderKey
      ) || null
    );
  }, [activeExecutionOrderKey, myActiveOrders]);

  // Auto-dismiss execution screen if order is no longer active (completed/cancelled)
  useEffect(() => {
    if (activeExecutionOrderKey && !activeExecutionOrder) {
      setActiveExecutionOrderKey(null);
    }
  }, [activeExecutionOrderKey, activeExecutionOrder]);

  // Real earnings strictly from THIS partner's completed Grocery deliveries (starts at ₹0)
  const earningsStats = useMemo(() => {
    const now = new Date();
    let totalEarnings = 0;
    let todayEarnings = 0;
    let todayTrips = 0;
    let codCollectedTotal = 0;
    let onlinePaidTotal = 0;

    for (const o of myDeliveredOrders) {
      const { deliveryFee } = resolveOrderDeliveryDistanceAndFee(o);
      totalEarnings += deliveryFee;
      if (isSameDay(o.deliveredAt || o.createdAt, now)) {
        todayEarnings += deliveryFee;
        todayTrips += 1;
      }
      const billAmt = Number(o.price || o.productPrice || 0);
      if (Number.isFinite(billAmt) && billAmt > 0) {
        if (o.paymentMethod === 'COD') codCollectedTotal += billAmt;
        else onlinePaidTotal += billAmt;
      }
    }

    return {
      totalEarnings,
      todayEarnings,
      todayTrips,
      totalTrips: myDeliveredOrders.length,
      codCollectedTotal,
      onlinePaidTotal,
    };
  }, [myDeliveredOrders]);

  const handleToggleOnline = (next: boolean) => {
    setIsOnline(next);
    try {
      localStorage.setItem(DUTY_ONLINE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    showNotice(
      next
        ? `ONLINE · Waiting for Grocery orders (${MAX_GROCERY_DELIVERY_RADIUS_KM} km)`
        : 'You are now OFFLINE'
    );
  };

  const handleSessionChange = (refKey: string, refData: DeliveryPartnerRef) => {
    setActiveRefKey(refKey);
    setPartnerRef(refData);
    setLoadingPartner(false);
    try {
      localStorage.setItem(PARTNER_REF_SESSION_KEY, refKey);
    } catch {
      // ignore
    }
  };

  const handleSignOut = () => {
    setMenuOpen(false);
    setActiveExecutionOrderKey(null);
    setIsOnline(false);
    setActiveRefKey('');
    setPartnerRef(null);
    try {
      localStorage.setItem(DUTY_ONLINE_KEY, 'false');
      localStorage.removeItem(PARTNER_REF_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  /**
   * First-come, first-served atomic accept using Firestore runTransaction.
   * Locks the order to the first online partner who taps Accept and immediately opens Execution Screen.
   */
  const handleAcceptOrder = async (order: any) => {
    if (!activeRider) {
      showNotice('Manager approval required before accepting orders.');
      return;
    }
    if (!isOnline) {
      showNotice('Slide GO ONLINE first to accept orders.');
      return;
    }
    const orderKey = String(order.orderId || order.id);
    const docId = String(order.docId || order.id || order.orderId);
    const bookingRef = doc(db, 'bookings', docId);
    setBusyOrderKey(orderKey);

    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(bookingRef);
        if (!snap.exists()) throw new Error('ORDER_MISSING');
        const current = snap.data();
        if (current.status === 'cancelled' || current.status === 'rejected') {
          throw new Error('ORDER_CANCELLED');
        }
        if (
          isOrderClaimedByAnyone(current) &&
          !isAssignedToPartner(current, activeRider)
        ) {
          throw new Error('ALREADY_ACCEPTED');
        }
        tx.update(bookingRef, {
          deliveryPartnerName: activeRider.name,
          deliveryPartnerPhone: activeRider.phone,
          ...(activeRider.riderId ? { deliveryPartnerRiderId: activeRider.riderId } : {}),
          ...(activeRider.hubId ? { hubId: activeRider.hubId } : {}),
          ...(activeRider.hubName ? { hubName: activeRider.hubName } : {}),
          deliveryBoyStatus: 'assigned',
          deliveryStatus: 'pending',
        });
      });

      const patch = {
        deliveryPartnerName: activeRider.name,
        deliveryPartnerPhone: activeRider.phone,
        ...(activeRider.riderId ? { deliveryPartnerRiderId: activeRider.riderId } : {}),
        ...(activeRider.hubId ? { hubId: activeRider.hubId } : {}),
        ...(activeRider.hubName ? { hubName: activeRider.hubName } : {}),
        deliveryBoyStatus: 'assigned',
        deliveryStatus: 'pending',
      };
      setOrders(prev =>
        saveAllOrders(
          prev.map(o => (String(o.orderId || o.id) === orderKey ? { ...o, ...patch } : o))
        )
      );
      setActiveExecutionOrderKey(orderKey);
      showNotice('Order accepted! Check items and complete pickup.');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'ALREADY_ACCEPTED') {
        showNotice('Already Accepted by another partner');
      } else if (msg === 'ORDER_CANCELLED') {
        showNotice('This order was cancelled by the customer.');
      } else {
        showNotice('Could not accept order. Please try again.');
      }
    } finally {
      setBusyOrderKey(null);
    }
  };

  const handleCompletePickup = async () => {
    if (!activeExecutionOrder) return;
    const orderKey = String(activeExecutionOrder.orderId || activeExecutionOrder.id);
    const docId = String(
      activeExecutionOrder.docId || activeExecutionOrder.id || activeExecutionOrder.orderId
    );
    const patch = {
      deliveryBoyStatus: 'picked_up',
      deliveryStatus: 'shipped',
      pickedUpAt: new Date().toISOString(),
    };
    setBusyOrderKey(orderKey);
    try {
      await updateDoc(doc(db, 'bookings', docId), patch);
      setOrders(prev =>
        saveAllOrders(
          prev.map(o => (String(o.orderId || o.id) === orderKey ? { ...o, ...patch } : o))
        )
      );
      showNotice('Pickup complete! Navigate to customer drop location.');
    } catch {
      showNotice('Could not update pickup status. Please retry.');
    } finally {
      setBusyOrderKey(null);
    }
  };

  const handleCompleteDelivery = async (options: {
    collectedVia: 'CASH' | 'UPI' | 'PREPAID';
  }) => {
    if (!activeExecutionOrder) return;
    const orderKey = String(activeExecutionOrder.orderId || activeExecutionOrder.id);
    const docId = String(
      activeExecutionOrder.docId || activeExecutionOrder.id || activeExecutionOrder.orderId
    );
    const { deliveryFee } = resolveOrderDeliveryDistanceAndFee(activeExecutionOrder);
    const patch = {
      deliveryBoyStatus: 'delivered',
      deliveryStatus: 'delivered',
      status: 'completed',
      deliveredAt: new Date().toISOString(),
      ...(options.collectedVia !== 'PREPAID'
        ? { paymentStatus: 'COD Collected / Paid' }
        : {}),
    };
    setBusyOrderKey(orderKey);
    try {
      await updateDoc(doc(db, 'bookings', docId), patch);
      setOrders(prev =>
        saveAllOrders(
          prev.map(o => (String(o.orderId || o.id) === orderKey ? { ...o, ...patch } : o))
        )
      );
      // Immediately clear active order screen and return straight to /delivery Home ready for next order
      setActiveExecutionOrderKey(null);
      setActiveTab('home');
      showNotice(`Delivery complete! +₹${deliveryFee} added to wallet.`);
    } catch {
      showNotice('Could not complete delivery. Please retry.');
    } finally {
      setBusyOrderKey(null);
    }
  };

  const supportPhone = String(paymentSettings.whatsappNumber || '6238113451').replace(/\D/g, '');
  const cleanWaPhone = supportPhone.length === 10 ? `91${supportPhone}` : supportPhone;

  const currentCard = visibleCards[cardIndex] || visibleCards[0];
  const currentCardTheme = CARD_THEMES[currentCard?.theme || 'teal'] || CARD_THEMES.teal;
  const totalBadgeCount = isOnline
    ? broadcastOrders.length + myActiveOrders.length
    : myActiveOrders.length;

  // STRICT GATE: Block entire dashboard, live orders, earnings, and Swipe Online bar until KYC APPROVED
  if (!isApproved || !activeRider) {
    return (
      <DeliveryKycOnboarding
        partnerRef={partnerRef}
        loadingPartner={loadingPartner}
        onSessionChange={handleSessionChange}
        onSignOut={handleSignOut}
      />
    );
  }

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

        {/* Center Live Earnings Wallet Pill */}
        <button
          type="button"
          onClick={() => setActiveTab('earnings')}
          className="h-9 px-3.5 rounded-full bg-emerald-50 border border-emerald-100 flex items-center gap-2 cursor-pointer hover:bg-emerald-100/70 transition shrink-0"
        >
          <span className="w-6 h-6 rounded-full bg-[#007f66] text-white flex items-center justify-center text-xs font-black">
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
              placeholder="Search order ID or grocery item..."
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

      {/* Toast Notice */}
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-full bg-slate-900 text-white text-xs font-bold shadow-lg max-w-[90vw] truncate">
          {toastMsg}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-4 pb-40">
        {/* TAB 1: HOME — Hub/Rider Badge + Banner Card Carousel + Live Incoming Order Area Below (ONLINE ONLY) */}
        {activeTab === 'home' && (
          <div className="space-y-4">
            {/* Compact Assigned Hub Brand ID & Rider ID Strip */}
            <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-emerald-100 px-3 py-2 shadow-2xs text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-mono font-black px-2 py-0.5 rounded bg-slate-900 text-amber-300 shrink-0">
                  {activeRider.hubId || 'GLOBAL'}
                </span>
                <span className="font-bold text-slate-700 truncate">
                  {activeRider.hubName || 'Daily Mart Hub'}
                </span>
              </div>
              {activeRider.riderId && (
                <span className="font-mono font-black text-[#007f66] shrink-0 whitespace-nowrap">
                  {activeRider.riderId}
                </span>
              )}
            </div>
            {/* Swipeable Admin-Managed Banner Card */}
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

            {/* Active Delivery Resume Bar (if partner accepted an order and tapped Back) */}
            {myActiveOrders.length > 0 && (
              <div className="space-y-2">
                {myActiveOrders.map(order => {
                  const orderKey = String(order.orderId || order.id);
                  const stage = resolveOrderStage(order);
                  const { distanceKm, deliveryFee } = resolveOrderDeliveryDistanceAndFee(order);
                  return (
                    <button
                      key={`resume_${orderKey}`}
                      type="button"
                      onClick={() => setActiveExecutionOrderKey(orderKey)}
                      className="w-full text-left rounded-2xl bg-slate-900 text-white p-4 shadow-md flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                          Active Delivery · {stage === 'assigned' ? 'Pickup Pending' : 'Out for Drop'}
                        </p>
                        <p className="font-black text-sm truncate mt-0.5">
                          Order #{orderKey} · {distanceKm} km · Fee ₹{deliveryFee}
                        </p>
                      </div>
                      <span className="px-3 py-1.5 rounded-xl bg-[#007f66] text-white text-xs font-black shrink-0">
                        Open →
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live Incoming Order Slot (ONLY shown when partner is ONLINE) */}
            {isOnline && (
              <div className="space-y-3 pt-1">
                {broadcastOrders.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#007f66]/45 bg-emerald-50/40 p-6 text-center space-y-1">
                    <p className="text-xs font-black text-[#007f66] uppercase tracking-wider">
                      Listening for Daily Mart Orders
                    </p>
                    <p className="text-[11px] font-semibold text-slate-600">
                      New grocery bookings within {MAX_GROCERY_DELIVERY_RADIUS_KM} km will appear right here.
                    </p>
                  </div>
                ) : (
                  broadcastOrders.map(order => {
                    const orderKey = String(order.orderId || order.id);
                    return (
                      <IncomingBroadcastCard
                        key={`home_broadcast_${orderKey}`}
                        order={order}
                        busy={busyOrderKey === orderKey}
                        onAccept={handleAcceptOrder}
                      />
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ORDERS (Incoming Broadcast + My Active Orders) */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-black text-slate-900">Grocery Orders</h1>
              <span
                className={`text-[10.5px] font-black px-2.5 py-1 rounded-full ${
                  isOnline
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isOnline ? `ONLINE · ${MAX_GROCERY_DELIVERY_RADIUS_KM} km` : 'OFFLINE'}
              </span>
            </div>

            {!isOnline && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 font-semibold">
                Slide <strong>GO ONLINE</strong> below to receive incoming Daily Mart grocery orders.
              </div>
            )}

            {isOnline && broadcastOrders.length > 0 && (
              <section className="space-y-2.5">
                <p className="text-[11px] font-black uppercase tracking-wider text-[#007f66]">
                  Available to Accept ({broadcastOrders.length})
                </p>
                {broadcastOrders.map(order => {
                  const orderKey = String(order.orderId || order.id);
                  return (
                    <IncomingBroadcastCard
                      key={`tab_broadcast_${orderKey}`}
                      order={order}
                      busy={busyOrderKey === orderKey}
                      onAccept={handleAcceptOrder}
                    />
                  );
                })}
              </section>
            )}

            <section className="space-y-2.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                My Active Orders ({myActiveOrders.length})
              </p>
              {myActiveOrders.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-1">
                  <p className="text-2xl">🛒</p>
                  <p className="text-sm font-black text-slate-800">No Active Orders</p>
                  <p className="text-xs text-slate-500">
                    Accept an incoming Daily Mart order to open pickup &amp; delivery.
                  </p>
                </div>
              ) : (
                myActiveOrders.map(order => {
                  const orderKey = String(order.orderId || order.id);
                  const stage = resolveOrderStage(order);
                  const { distanceKm, deliveryFee } = resolveOrderDeliveryDistanceAndFee(order);
                  const totalValue = Math.max(0, Math.round(Number(order.price || order.productPrice || 0)));
                  return (
                    <div
                      key={`my_act_${orderKey}`}
                      className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-black uppercase tracking-wider text-[#007f66]">
                          {stage === 'assigned' ? 'Pickup Pending' : 'Ready for Drop'}
                        </p>
                        <p className="font-black text-sm text-slate-900 tabular-nums">
                          ₹{totalValue.toLocaleString('en-IN')} · {distanceKm} km · Fee ₹{deliveryFee}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveExecutionOrderKey(orderKey)}
                        className="h-9 px-3.5 rounded-xl bg-[#007f66] text-white text-xs font-black cursor-pointer shrink-0"
                      >
                        {stage === 'assigned' ? 'Pickup' : 'Deliver'}
                      </button>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        )}

        {/* TAB 3: EARNINGS */}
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
                From {earningsStats.totalTrips} completed grocery{' '}
                {earningsStats.totalTrips === 1 ? 'order' : 'orders'} ({activeRider?.name}
                {activeRider?.riderId ? ` · ${activeRider.riderId}` : ''}
                {activeRider?.hubId ? ` · ${activeRider.hubId}` : ''})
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

            <div className="bg-white rounded-2xl border border-slate-200 p-4 text-xs space-y-1">
              <p className="font-black text-slate-900">
                Delivery Fee Rates (Max {MAX_GROCERY_DELIVERY_RADIUS_KM} km)
              </p>
              <p className="text-slate-600 font-semibold">
                Up to 2 km: ₹25 · 3 km: ₹35 · 4 km: ₹45 · 5 km: ₹55 (+₹10 per extra km)
              </p>
            </div>
          </div>
        )}

        {/* TAB 4: HISTORY */}
        {activeTab === 'history' && (
          <div className="space-y-3">
            <h1 className="text-base font-black text-slate-900">
              Delivery History ({myDeliveredOrders.length})
            </h1>

            {myDeliveredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-1.5">
                <p className="text-3xl">📋</p>
                <p className="text-sm font-black text-slate-800">No Completed Deliveries Yet</p>
                <p className="text-xs text-slate-500">
                  Delivered Daily Mart grocery orders will appear here.
                </p>
              </div>
            ) : (
              myDeliveredOrders.map(order => {
                const orderKey = String(order.orderId || order.id);
                const { distanceKm, deliveryFee } = resolveOrderDeliveryDistanceAndFee(order);
                return (
                  <div
                    key={orderKey}
                    className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-black text-sm text-slate-900 truncate">
                        Order #{orderKey}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatDateTime(order.deliveredAt || order.createdAt)} · {distanceKm} km
                        {order.hubId ? ` · ${order.hubId}` : ''}
                        {activeRider.riderId ? ` · ${activeRider.riderId}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-sm text-[#007f66] tabular-nums">
                        +₹{deliveryFee}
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
                badge: totalBadgeCount,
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

      {/* Full-Screen Active Order Execution Screen (Pickup → Checklist → Slide → Drop Maps → Cash/UPI → Reset Home) */}
      {activeExecutionOrder && (
        <ActiveDeliveryExecution
          order={activeExecutionOrder}
          storePickupAddress={
            activeHubConfig?.address ||
            paymentSettings.pickupAddress ||
            paymentSettings.pickupName ||
            'Amal Daily Mart Hub'
          }
          storePickupLat={activeHubConfig?.lat ?? paymentSettings.pickupLat}
          storePickupLng={activeHubConfig?.lng ?? paymentSettings.pickupLng}
          defaultUpiId={paymentSettings.merchantUpiId || 'amalcoolguard@upi'}
          partnerName={activeRider?.name || 'Daily Mart Partner'}
          busy={busyOrderKey === String(activeExecutionOrder.orderId || activeExecutionOrder.id)}
          onClose={() => setActiveExecutionOrderKey(null)}
          onCompletePickup={handleCompletePickup}
          onCompleteDelivery={handleCompleteDelivery}
        />
      )}

      {/* Hamburger Slide-Over Menu (ZERO Admin Panel or main website links) */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex-1 bg-black/45" onClick={() => setMenuOpen(false)} />
          <div className="w-72 max-w-[82vw] bg-white h-full shadow-2xl flex flex-col order-first">
            <div className="bg-[#007f66] text-white p-5 space-y-2.5">
              <p className="text-[10.5px] font-black uppercase tracking-wider text-amber-300">
                Daily Mart Grocery Dispatch
              </p>
              <div className="flex items-center gap-3">
                {activeRider.profilePhotoUrl ? (
                  <img
                    src={activeRider.profilePhotoUrl}
                    alt={activeRider.name}
                    className="w-12 h-12 rounded-full object-cover border-2 border-white/80 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center font-black text-lg shrink-0">
                    {activeRider.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-base font-black truncate">{activeRider.name}</p>
                  <p className="text-xs text-white/85 truncate">
                    {activeRider.phone} · {activeRider.vehicle}
                  </p>
                  <div className="flex flex-wrap items-center gap-1 mt-1">
                    {activeRider.riderId && (
                      <span className="inline-block px-2 py-0.5 rounded bg-slate-950/60 text-amber-300 font-mono text-[9.5px] font-black">
                        {activeRider.riderId}
                      </span>
                    )}
                    {activeRider.hubId && (
                      <span className="inline-block px-2 py-0.5 rounded bg-emerald-950/45 text-white font-mono text-[9.5px] font-black">
                        {activeRider.hubId}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="p-4 space-y-4 flex-1 overflow-y-auto">
              <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-800">
                  Duty Status: <span className={isOnline ? 'text-[#007f66]' : 'text-slate-600'}>{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
                </p>
                <p className="font-semibold text-[#007f66]">
                  Service Range: Max {MAX_GROCERY_DELIVERY_RADIUS_KM} km
                </p>
                <p className="text-slate-600">
                  Only Daily Mart Grocery orders are shown in this dispatch view.
                </p>
              </div>
              {partnerRef?.email && (
                <div className="text-[11px] text-slate-500 break-all">
                  Signed in as <span className="font-semibold text-slate-700">{partnerRef.email}</span>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full h-10 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-black text-xs cursor-pointer"
              >
                Sign Out
              </button>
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
