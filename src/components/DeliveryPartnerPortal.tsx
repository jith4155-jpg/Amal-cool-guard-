import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, mapBookingFromDb } from '../firebase';
import { LanguageSelector, useLanguage } from '../context/LanguageContext';
import PorterRouteCard from './PorterRouteCard';
import {
  DEFAULT_LOCAL_DELIVERY_BOYS,
  type LocalDeliveryBoy,
} from '../utils/groceryStore';
import {
  getDeletedOrderIds,
  getLocalOrders,
  getPaymentSettings,
  isPaymentSettingsDirty,
  saveAllOrders,
  savePaymentSettingsSync,
  type StorePaymentSettings,
} from '../utils/storeSync';

type DeliveryFilterStage = 'all' | 'pending' | 'picked_up' | 'out_for_delivery' | 'delivered';

interface LedgerEntry {
  id: string;
  label: string;
  amount: number;
  date: string;
  type: 'commission' | 'settlement' | 'trip_credit';
}

interface PartnerLedgerState {
  balance: number;
  entries: LedgerEntry[];
  docsUploaded: boolean;
  vehicleReg: string;
  rating: number;
}

const ACTIVE_PARTNER_STORAGE_KEY = 'amal_active_delivery_partner_id';
const PARTNER_DUTY_ONLINE_KEY = 'amal_delivery_partner_duty_online_v1';
const PARTNER_LEDGER_STORAGE_KEY = 'amal_delivery_partner_ledger_v1';

export function isDailyMartGroceryOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  return order.orderType === 'grocery' || order.isLocalGroceryOrder === true;
}

function createDefaultLedgerState(partnerIndex = 0): PartnerLedgerState {
  const defaultRegs = ['KL-73-F-0175', 'KL-11-AB-4421', 'KL-11-CD-8890'];
  return {
    balance: -53.88,
    docsUploaded: false,
    vehicleReg: defaultRegs[partnerIndex % defaultRegs.length] || 'KL-73-F-0175',
    rating: 4.9,
    entries: [
      {
        id: 'init_comm_due',
        label: 'Daily Mart COD Platform Commission Due',
        amount: -53.88,
        date: new Date().toISOString(),
        type: 'commission',
      },
    ],
  };
}

function readAllPartnerLedgers(): Record<string, PartnerLedgerState> {
  try {
    const raw = localStorage.getItem(PARTNER_LEDGER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllPartnerLedgers(map: Record<string, PartnerLedgerState>) {
  try {
    localStorage.setItem(PARTNER_LEDGER_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function formatSplitRupee(value: number): { sign: string; whole: string; dec: string } {
  const abs = Math.abs(value);
  const fixed = abs.toFixed(2);
  const [whole, dec] = fixed.split('.');
  return {
    sign: value < -0.004 ? '−' : '',
    whole,
    dec,
  };
}

interface SwipeDutySliderProps {
  isOnline: boolean;
  isMl: boolean;
  pendingCount: number;
  onToggleOnline: (next: boolean) => void;
}

function SwipeDutySlider({
  isOnline,
  isMl,
  pendingCount,
  onToggleOnline,
}: SwipeDutySliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const movedRef = useRef(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [maxTravel, setMaxTravel] = useState(220);

  const measureMaxTravel = () => {
    const w = trackRef.current?.clientWidth || 320;
    return Math.max(120, w - 58);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    movedRef.current = false;
    startXRef.current = e.clientX;
    setMaxTravel(measureMaxTravel());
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
    const limit = measureMaxTravel();
    const clamped = isOnline
      ? Math.max(-limit, Math.min(0, dx))
      : Math.max(0, Math.min(limit, dx));
    setDragOffset(clamped);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    const limit = measureMaxTravel();
    if (!movedRef.current) {
      setDragOffset(0);
      onToggleOnline(!isOnline);
      return;
    }
    if (!isOnline && dragOffset >= limit * 0.52) {
      setDragOffset(0);
      onToggleOnline(true);
    } else if (isOnline && dragOffset <= -limit * 0.52) {
      setDragOffset(0);
      onToggleOnline(false);
    } else {
      setDragOffset(0);
    }
  };

  const handleX = isOnline ? maxTravel + dragOffset : dragOffset;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 px-3 sm:px-4 pb-3 pt-2 bg-gradient-to-t from-slate-100 via-slate-100/95 to-transparent pointer-events-none">
      <div className="max-w-xl mx-auto pointer-events-auto">
        <div
          ref={trackRef}
          role="switch"
          aria-checked={isOnline}
          aria-label={isOnline ? 'Online On Duty — Slide or tap to go offline' : 'Offline — Slide or tap to go online'}
          tabIndex={0}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleOnline(!isOnline);
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className={`relative h-14 rounded-full p-1.5 shadow-xl select-none touch-none cursor-pointer transition-colors duration-200 flex items-center justify-center overflow-hidden ${
            isOnline
              ? 'bg-[#19202d] text-white border border-emerald-500/50'
              : 'bg-[#0e7a3d] text-white'
          }`}
        >
          {/* Draggable / Tappable Circular Handle */}
          <div
            style={{
              transform: `translateX(${Math.max(0, handleX)}px)`,
              transition: draggingRef.current ? 'none' : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className={`absolute left-1.5 top-1.5 w-11 h-11 rounded-full flex items-center justify-center shadow-md pointer-events-none ${
              isOnline ? 'bg-emerald-500 text-white' : 'bg-white text-[#0e7a3d]'
            }`}
          >
            {isOnline ? (
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 17l-5-5 5-5" />
                <path d="M18 17l-5-5 5-5" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 17l5-5-5-5" />
                <path d="M6 17l5-5-5-5" />
              </svg>
            )}
          </div>

          <div className="flex items-center gap-2 px-14 text-center pointer-events-none">
            {isOnline && (
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            )}
            <span className="font-display text-sm sm:text-base font-extrabold tracking-wide uppercase whitespace-nowrap">
              {isOnline
                ? isMl
                  ? `ഓൺലൈൻ / ഓൺ ഡ്യൂട്ടി${pendingCount > 0 ? ` · ${pendingCount} ഓർഡർ` : ''}`
                  : `ONLINE · ON DUTY${pendingCount > 0 ? ` (${pendingCount})` : ''}`
                : isMl
                  ? 'ഓൺലൈൻ ആകുക (GO ONLINE)'
                  : 'GO ONLINE'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DeliveryPartnerPortal() {
  const { lang } = useLanguage();
  const isMl = lang === 'ml';

  const [orders, setOrders] = useState<any[]>(() => getLocalOrders());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [selectedRiderId, setSelectedRiderId] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_PARTNER_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [showAllPartnersFeed, setShowAllPartnersFeed] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PARTNER_DUTY_ONLINE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [ledgerMap, setLedgerMap] = useState<Record<string, PartnerLedgerState>>(() =>
    readAllPartnerLedgers()
  );
  const [stageFilter, setStageFilter] = useState<DeliveryFilterStage>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  // Interactive drawers & modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [ledgerHistoryOpen, setLedgerHistoryOpen] = useState(false);
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [settleAmountInput, setSettleAmountInput] = useState('');
  const [rewardsModalOpen, setRewardsModalOpen] = useState(false);
  const [incentivesModalOpen, setIncentivesModalOpen] = useState(false);
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);

  // Profile edit local state
  const [editVehicleReg, setEditVehicleReg] = useState('');
  const [editVehicleType, setEditVehicleType] = useState('');

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMl
      ? 'അമൽ ഡെയ്‌ലി മാർട്ട് പാർട്ണർ — ഗ്രോസറി ഡെലിവറി'
      : 'Amal Daily Mart Partner — Grocery Dispatch';
    return () => {
      document.title = prevTitle;
    };
  }, [isMl]);

  useEffect(() => {
    const syncLocal = () => {
      setOrders(getLocalOrders());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const unsubBookings = onSnapshot(
      collection(db, 'bookings'),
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
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('Delivery portal listener warning:', err);
        }
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists() || isPaymentSettingsDirty()) return;
        setPaymentSettings(
          savePaymentSettingsSync({
            ...getPaymentSettings(),
            ...(snap.data() as Partial<StorePaymentSettings>),
          })
        );
      },
      () => {
        // offline fallback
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

  // Isolated Delivery Partner Profile (strictly separate from Customer Profile)
  const activePartnerIndex = useMemo(() => {
    const idx = riders.findIndex(r => r.id === selectedRiderId);
    return idx >= 0 ? idx : 0;
  }, [riders, selectedRiderId]);

  const activePartnerProfile: LocalDeliveryBoy = useMemo(() => {
    return riders[activePartnerIndex] || DEFAULT_LOCAL_DELIVERY_BOYS[0];
  }, [riders, activePartnerIndex]);

  const currentLedger: PartnerLedgerState = useMemo(() => {
    return (
      ledgerMap[activePartnerProfile.id] || createDefaultLedgerState(activePartnerIndex)
    );
  }, [ledgerMap, activePartnerProfile.id, activePartnerIndex]);

  const updatePartnerLedger = (
    updater: (prev: PartnerLedgerState) => PartnerLedgerState
  ) => {
    setLedgerMap(prevMap => {
      const base =
        prevMap[activePartnerProfile.id] || createDefaultLedgerState(activePartnerIndex);
      const nextState = updater(base);
      const nextMap = { ...prevMap, [activePartnerProfile.id]: nextState };
      writeAllPartnerLedgers(nextMap);
      return nextMap;
    });
  };

  const handleToggleDutyOnline = (next: boolean) => {
    setIsOnline(next);
    try {
      localStorage.setItem(PARTNER_DUTY_ONLINE_KEY, next ? 'true' : 'false');
    } catch {
      // ignore
    }
    showNotice(
      next
        ? isMl
          ? 'നിങ്ങൾ ഇപ്പോൾ ഓൺലൈൻ ആണ് · ഡെയ്‌ലി മാർട്ട് ഓർഡറുകൾ കാണാം'
          : 'You are now ONLINE · Daily Mart Grocery orders active'
        : isMl
          ? 'നിങ്ങൾ ഓഫ്‌ലൈൻ മോഡിലേക്ക് മാറി'
          : 'You are now OFFLINE'
    );
  };

  const handleSelectPartner = (partnerId: string) => {
    if (partnerId === 'all') {
      setShowAllPartnersFeed(true);
      try {
        localStorage.removeItem(ACTIVE_PARTNER_STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    }
    setSelectedRiderId(partnerId);
    setShowAllPartnersFeed(false);
    try {
      localStorage.setItem(ACTIVE_PARTNER_STORAGE_KEY, partnerId);
    } catch {
      // ignore
    }
  };

  // Strictly filter ONLY Grocery / Daily Mart orders (exclude Store apparel/general/quick_list orders)
  const activeGroceryOrders = useMemo(
    () =>
      orders.filter(
        o =>
          isDailyMartGroceryOrder(o) &&
          o.status !== 'cancelled' &&
          o.status !== 'rejected'
      ),
    [orders]
  );

  const resolveOrderStage = (o: any): Exclude<DeliveryFilterStage, 'all'> => {
    if (o.deliveryBoyStatus === 'delivered' || o.deliveryStatus === 'delivered') {
      return 'delivered';
    }
    if (o.deliveryBoyStatus === 'out_for_delivery') {
      return 'out_for_delivery';
    }
    if (o.deliveryBoyStatus === 'picked_up' || o.deliveryStatus === 'shipped') {
      return 'picked_up';
    }
    return 'pending';
  };

  const stats = useMemo(() => {
    let pending = 0;
    let active = 0;
    let delivered = 0;
    for (const o of activeGroceryOrders) {
      if (!showAllPartnersFeed) {
        const assignedName = String(o.deliveryPartnerName || '').trim().toLowerCase();
        const isUnassigned = !assignedName;
        const matchesRider =
          assignedName === activePartnerProfile.name.trim().toLowerCase();
        const stage = resolveOrderStage(o);
        if (!matchesRider && !(isUnassigned && stage === 'pending')) continue;
      }

      const stage = resolveOrderStage(o);
      if (stage === 'delivered') delivered++;
      else if (stage === 'picked_up' || stage === 'out_for_delivery') active++;
      else pending++;
    }
    return {
      total: pending + active + delivered,
      pending,
      active,
      delivered,
    };
  }, [activeGroceryOrders, showAllPartnersFeed, activePartnerProfile.name]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeGroceryOrders.filter(o => {
      const stage = resolveOrderStage(o);
      if (stageFilter !== 'all' && stage !== stageFilter) return false;

      if (!showAllPartnersFeed) {
        const assignedName = String(o.deliveryPartnerName || '').trim().toLowerCase();
        const isUnassigned = !assignedName;
        const matchesRider =
          assignedName === activePartnerProfile.name.trim().toLowerCase();
        if (!matchesRider && !(isUnassigned && stage === 'pending')) return false;
      }

      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.phoneNumber || '').toLowerCase().includes(q) ||
        String(o.address || '').toLowerCase().includes(q) ||
        String(o.groceryItemsSummary || o.productName || '').toLowerCase().includes(q) ||
        String(o.unitLabel || '').toLowerCase().includes(q)
      );
    });
  }, [activeGroceryOrders, stageFilter, showAllPartnersFeed, activePartnerProfile.name, searchQuery]);

  const pendingGroceryNotifications = useMemo(
    () => activeGroceryOrders.filter(o => resolveOrderStage(o) === 'pending'),
    [activeGroceryOrders]
  );

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3500);
  };

  const openSettleModal = () => {
    const due = currentLedger.balance < 0 ? Math.abs(currentLedger.balance).toFixed(2) : '100.00';
    setSettleAmountInput(due);
    setSettleModalOpen(true);
  };

  const handleConfirmSettle = (exactClearZero: boolean) => {
    const parsed = exactClearZero
      ? Math.max(0, Number(Math.abs(currentLedger.balance).toFixed(2)))
      : Math.max(1, Number(Number(settleAmountInput || 0).toFixed(2)));

    if (!Number.isFinite(parsed) || (parsed <= 0 && currentLedger.balance >= 0)) {
      setSettleModalOpen(false);
      return;
    }

    const nextBal = exactClearZero
      ? 0
      : Number((currentLedger.balance + parsed).toFixed(2));
    const appliedBal = Math.abs(nextBal) < 0.005 ? 0 : nextBal;

    updatePartnerLedger(prev => ({
      ...prev,
      balance: appliedBal,
      entries: [
        {
          id: `settle_${Date.now()}`,
          label: exactClearZero
            ? 'Commission Settled to ₹0.00'
            : `Partner Wallet Recharge (+₹${parsed.toFixed(2)})`,
          amount: exactClearZero ? Math.abs(prev.balance) : parsed,
          date: new Date().toISOString(),
          type: 'settlement' as const,
        },
        ...prev.entries,
      ].slice(0, 30),
    }));

    setSettleModalOpen(false);
    showNotice(
      appliedBal === 0
        ? isMl
          ? 'കമ്മീഷൻ ലെഡ്ജർ ₹0.00 ആയി ക്ലിയർ ചെയ്തു'
          : 'Ledger settled back to ₹0.00'
        : `Wallet updated · Balance ₹${appliedBal.toFixed(2)}`
    );
  };

  const handleOpenProfileModal = () => {
    setEditVehicleReg(currentLedger.vehicleReg || 'KL-73-F-0175');
    setEditVehicleType(activePartnerProfile.vehicle || '2 Wheeler');
    setProfileModalOpen(true);
  };

  const handleSavePartnerVehicle = () => {
    updatePartnerLedger(prev => ({
      ...prev,
      vehicleReg: editVehicleReg.trim() || prev.vehicleReg,
    }));
    if (editVehicleType.trim()) {
      const updatedRiders = riders.map(r =>
        r.id === activePartnerProfile.id ? { ...r, vehicle: editVehicleType.trim() } : r
      );
      setPaymentSettings(
        savePaymentSettingsSync({
          ...paymentSettings,
          localDeliveryBoys: updatedRiders,
        })
      );
    }
    setProfileModalOpen(false);
    showNotice(isMl ? 'പാർട്ണർ പ്രൊഫൈൽ അപ്ഡേറ്റ് ചെയ്തു' : 'Partner profile updated');
  };

  const handleDeliveryStageUpdate = async (
    order: any,
    nextBoyStatus: 'picked_up' | 'out_for_delivery' | 'delivered'
  ) => {
    if (!isDailyMartGroceryOrder(order)) return;
    const key = String(order.docId || order.id || order.orderId);
    setUpdatingKey(key);

    const riderToApply =
      !showAllPartnersFeed
        ? activePartnerProfile
        : order.deliveryPartnerName
          ? {
              name: order.deliveryPartnerName,
              phone: order.deliveryPartnerPhone || '',
            }
          : activePartnerProfile;

    const nowIso = new Date().toISOString();
    const deliveryStatus = nextBoyStatus === 'delivered' ? 'delivered' : 'shipped';
    const shipmentStatus =
      nextBoyStatus === 'picked_up'
        ? 'Picked Up by Delivery Partner'
        : nextBoyStatus === 'out_for_delivery'
          ? 'Out for Delivery'
          : 'Delivered';

    const pLat = Number(order.pickupLat || paymentSettings.pickupLat || 11.2588);
    const pLng = Number(order.pickupLng || paymentSettings.pickupLng || 75.7804);
    const dLat = Number(order.dropLat || 11.2715);
    const dLng = Number(order.dropLng || 75.7928);
    const ratio =
      nextBoyStatus === 'delivered' ? 1 : nextBoyStatus === 'out_for_delivery' ? 0.72 : 0.3;

    const updatePayload: Record<string, any> = {
      deliveryBoyStatus: nextBoyStatus,
      deliveryStatus,
      shipmentStatus,
      courierName: order.courierName || riderToApply.name,
      deliveryPartnerName: order.deliveryPartnerName || riderToApply.name,
      deliveryPartnerPhone: order.deliveryPartnerPhone || riderToApply.phone || '',
      pickupAddress:
        order.pickupAddress ||
        paymentSettings.pickupAddress ||
        paymentSettings.pickupName ||
        'Amal Daily Mart Hub',
      pickupLat: pLat,
      pickupLng: pLng,
      dropLat: dLat,
      dropLng: dLng,
      partnerLat: Number((pLat + (dLat - pLat) * ratio).toFixed(5)),
      partnerLng: Number((pLng + (dLng - pLng) * ratio).toFixed(5)),
      pickedUpAt: order.pickedUpAt || nowIso,
      dispatchedAt: order.dispatchedAt || nowIso,
      lastTrackedAt: nowIso,
      currentLocation:
        nextBoyStatus === 'delivered'
          ? 'Delivered at customer location'
          : nextBoyStatus === 'out_for_delivery'
            ? 'En route to customer drop'
            : 'Picked up from Daily Mart hub',
    };

    if (nextBoyStatus === 'delivered') {
      updatePayload.deliveredAt = nowIso;
      if (order.paymentMethod === 'COD' || order.paymentStatus === 'COD Pending') {
        updatePayload.paymentStatus = 'COD Collected / Paid';
      }
      updatePayload.status = 'completed';
    } else if (order.status === 'pending' || order.status === 'pending_verification') {
      updatePayload.status = 'confirmed';
    }

    const updatedOrders = orders.map(o =>
      String(o.docId || o.id || o.orderId) === key ? { ...o, ...updatePayload } : o
    );
    setOrders(saveAllOrders(updatedOrders));

    const targetDocId = String(order.docId || order.id || '');
    if (targetDocId && targetDocId !== order.orderId) {
      try {
        await updateDoc(doc(db, 'bookings', targetDocId), updatePayload);
        showNotice(`Grocery #${order.orderId} · ${shipmentStatus}`);
      } catch (err) {
        console.warn('Delivery portal update warning:', err);
        showNotice(`Grocery #${order.orderId} updated locally`);
      } finally {
        setUpdatingKey(null);
      }
    } else {
      showNotice(`Grocery #${order.orderId} · ${shipmentStatus}`);
      setUpdatingKey(null);
    }
  };

  const handleSimulatePartnerGps = async (order: any) => {
    if (!isDailyMartGroceryOrder(order)) return;
    const key = String(order.docId || order.id || order.orderId);
    setUpdatingKey(key);

    const pLat = Number(order.pickupLat || paymentSettings.pickupLat || 11.2588);
    const pLng = Number(order.pickupLng || paymentSettings.pickupLng || 75.7804);
    const dLat = Number(order.dropLat || 11.2715);
    const dLng = Number(order.dropLng || 75.7928);
    const curLat = Number(order.partnerLat || pLat);
    const curLng = Number(order.partnerLng || pLng);

    const applyGpsCoords = async (nextLat: number, nextLng: number, note: string) => {
      const nowIso = new Date().toISOString();
      const patch = {
        partnerLat: Number(nextLat.toFixed(5)),
        partnerLng: Number(nextLng.toFixed(5)),
        lastTrackedAt: nowIso,
        currentLocation: note,
      };
      const updatedOrders = orders.map(o =>
        String(o.docId || o.id || o.orderId) === key ? { ...o, ...patch } : o
      );
      setOrders(saveAllOrders(updatedOrders));
      const targetDocId = String(order.docId || order.id || '');
      if (targetDocId && targetDocId !== order.orderId) {
        try {
          await updateDoc(doc(db, 'bookings', targetDocId), patch);
        } catch {
          // local fallback ok
        }
      }
      showNotice(`GPS updated for Grocery #${order.orderId}`);
      setUpdatingKey(null);
    };

    const nextStepLat = curLat + (dLat - curLat) * 0.45;
    const nextStepLng = curLng + (dLng - curLng) * 0.45;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          void applyGpsCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            `Live GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`
          );
        },
        () => {
          void applyGpsCoords(
            nextStepLat,
            nextStepLng,
            `En route (${nextStepLat.toFixed(4)}, ${nextStepLng.toFixed(4)})`
          );
        },
        { enableHighAccuracy: true, timeout: 4000 }
      );
    } else {
      await applyGpsCoords(
        nextStepLat,
        nextStepLng,
        `En route (${nextStepLat.toFixed(4)}, ${nextStepLng.toFixed(4)})`
      );
    }
  };

  const splitLedger = formatSplitRupee(currentLedger.balance);
  const isNegativeLedger = currentLedger.balance < -0.005;
  const hubAddress =
    paymentSettings.pickupAddress ||
    paymentSettings.pickupName ||
    'Amal Daily Mart Main Hub';
  const hubPhone = paymentSettings.pickupPhone || paymentSettings.whatsappNumber || '';
  const unreadAlertsCount = pendingGroceryNotifications.length + (isNegativeLedger ? 1 : 0);

  return (
    <div className="min-h-screen bg-[#f2f4f7] text-slate-900 pb-24">
      {/* Porter-Style Dark Top App Bar */}
      <header className="bg-[#1b2230] text-white sticky top-0 z-40 shadow-sm">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open partner menu"
              className="w-10 h-10 -ml-1 rounded-xl flex items-center justify-center hover:bg-white/10 active:scale-95 transition cursor-pointer shrink-0"
            >
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </svg>
            </button>

            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight truncate whitespace-nowrap">
              {isMl ? 'അമൽ ഡെയ്‌ലി മാർട്ട് പാർട്ണർ' : 'Amal Daily Mart Partner'}
            </span>
          </div>

          {/* 3 Wired Circular Header Action Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSosModalOpen(true)}
              aria-label="Hub SOS and Quick Contact"
              title="Hub SOS & Dispatch Call"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-[#cf1e38] flex items-center justify-center shadow-xs hover:bg-rose-50 active:scale-95 transition cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 18v-6a5 5 0 0 1 10 0v6" />
                <path d="M5 18h14" />
                <path d="M12 2v2" />
                <path d="M4.93 6.93l1.41 1.41" />
                <path d="M19.07 6.93l-1.41 1.41" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label="Grocery Dispatch Notifications"
              title="Grocery Order Alerts"
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xs hover:bg-slate-100 active:scale-95 transition cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                <path d="M12 2a6 6 0 0 0-6 6v3.586l-.707.707A1 1 0 0 0 6 14h12a1 1 0 0 0 .707-1.707L18 11.586V8a6 6 0 0 0-6-6zm-2 17a2 2 0 1 0 4 0h-4z" />
              </svg>
              {unreadAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#e11d48] text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow-xs">
                  {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSupportModalOpen(true)}
              aria-label="Partner Support and Language"
              title="Partner Support & Language"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xs hover:bg-slate-100 active:scale-95 transition cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 13v-1a8 8 0 0 1 16 0v1" />
                <rect x="3" y="13" width="3" height="5" rx="1.5" />
                <rect x="18" y="13" width="3" height="5" rx="1.5" />
                <path d="M20 18a3 3 0 0 1-3 3h-3" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {/* Isolated Partner Profile Strip (Never Mixed with Customer Profile) */}
      <section
        aria-label="Delivery Partner Profile Strip"
        className={`bg-white border-b-2 transition-colors ${
          isOnline ? 'border-emerald-500' : 'border-rose-500'
        }`}
      >
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Illustrated Partner Avatar Badge */}
            <div className="relative w-12 h-12 shrink-0">
              <svg viewBox="0 0 48 48" className="w-12 h-12 rounded-full border-2 border-[#1e40af] bg-[#facc15]">
                <circle cx="24" cy="24" r="22" fill="#fde047" />
                <path d="M10 42c2-8 8-11 14-11s12 3 14 11" fill="#2563eb" />
                <circle cx="24" cy="19" r="7.5" fill="#d97706" />
                <path d="M16.5 17c1-5 14-6 15 0-3-2-12-2-15 0z" fill="#1e293b" />
              </svg>
              <span
                title={isOnline ? 'Online On Duty' : 'Offline'}
                className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                  isOnline ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-slate-900">
                <span className="truncate">
                  {showAllPartnersFeed
                    ? isMl
                      ? `എല്ലാ പാർട്ണർമാരും (${riders.length})`
                      : `All Partners (${riders.length})`
                    : activePartnerProfile.name}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="inline-flex items-center gap-0.5 text-xs sm:text-sm font-bold text-slate-700 tabular-nums shrink-0">
                  ★ {currentLedger.rating.toFixed(1)}
                </span>
              </div>
              <p className="text-xs font-semibold text-slate-500 truncate tabular-nums">
                {showAllPartnersFeed
                  ? hubAddress
                  : `${activePartnerProfile.vehicle || '2 Wheeler'} · ${currentLedger.vehicleReg}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleOpenProfileModal}
            className="min-h-[44px] px-2 text-xs sm:text-sm font-extrabold text-[#1d4ed8] hover:text-[#1e40af] whitespace-nowrap shrink-0 cursor-pointer uppercase tracking-wide"
          >
            {isMl ? 'പ്രൊഫൈൽ കാണുക' : 'VIEW PROFILE'}
          </button>
        </div>
      </section>

      {toastMsg && (
        <div className="fixed top-16 right-4 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-xl text-xs font-extrabold border border-emerald-500/40">
          ✓ {toastMsg}
        </div>
      )}

      <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-4 space-y-4">
        {/* Duty Banner & Live Incoming Grocery Orders (Shown First When ONLINE) */}
        {isOnline ? (
          <section className="space-y-4">
            {/* Compact Online Status + Grocery KPI Strip */}
            <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 sm:p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                    {isMl
                      ? 'ഓൺലൈൻ / ഓൺ ഡ്യൂട്ടി · ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകൾ മാത്രം'
                      : 'ONLINE / ON DUTY · Daily Mart Grocery Orders Only'}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
                  <button
                    type="button"
                    onClick={openSettleModal}
                    className={`h-8 px-3 rounded-lg font-extrabold cursor-pointer whitespace-nowrap ${
                      isNegativeLedger
                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    {isMl ? 'ലെഡ്ജർ: ' : 'Ledger: '}
                    {splitLedger.sign}₹{splitLedger.whole}.{splitLedger.dec}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl py-2 px-2">
                  <p className="text-[11px] font-bold text-amber-800">
                    {isMl ? 'പിക്കപ്പ് തയ്യാർ' : 'Ready Pickup'}
                  </p>
                  <p className="text-lg font-extrabold text-amber-950 tabular-nums">{stats.pending}</p>
                </div>
                <div className="bg-sky-50/80 border border-sky-200/80 rounded-xl py-2 px-2">
                  <p className="text-[11px] font-bold text-sky-800">
                    {isMl ? 'ഡെലിവറി യാത്രയിൽ' : 'Active Trip'}
                  </p>
                  <p className="text-lg font-extrabold text-sky-950 tabular-nums">{stats.active}</p>
                </div>
                <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl py-2 px-2">
                  <p className="text-[11px] font-bold text-emerald-800">
                    {isMl ? 'പൂർത്തിയായത്' : 'Delivered'}
                  </p>
                  <p className="text-lg font-extrabold text-emerald-950 tabular-nums">{stats.delivered}</p>
                </div>
              </div>
            </div>

            {/* Grocery Stage Filters & Search */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5 shadow-2xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'all', label: 'All Grocery', ml: 'എല്ലാം' },
                      { id: 'pending', label: 'Pickup Ready', ml: 'പിക്കപ്പ്' },
                      { id: 'picked_up', label: 'Picked Up', ml: 'പിക്കപ്പ് ചെയ്തു' },
                      { id: 'out_for_delivery', label: 'Out for Delivery', ml: 'യാത്രയിൽ' },
                      { id: 'delivered', label: 'Delivered', ml: 'ഡെലിവർ ചെയ്തു' },
                    ] as const
                  ).map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStageFilter(st.id)}
                      className={`h-9 px-3.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition ${
                        stageFilter === st.id
                          ? 'bg-[#0e7a3d] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {isMl ? st.ml : st.label}
                    </button>
                  ))}
                </div>

                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={
                    isMl
                      ? 'ഓർഡർ #, പേര്, ഫോൺ, സാധനങ്ങൾ തിരയുക...'
                      : 'Search grocery #, customer, phone, or address...'
                  }
                  className="h-9 w-full md:w-72 px-3 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            {/* Daily Mart Grocery-Only Orders List */}
            {filteredOrders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2 shadow-2xs">
                <p className="text-sm font-extrabold text-slate-900">
                  {isMl
                    ? 'ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകൾ കാത്തിരിക്കുന്നു'
                    : 'Waiting for Daily Mart Grocery orders'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {isMl
                    ? 'ഡെയ്‌ലി മാർട്ടിൽ പുതിയ ഗ്രോസറി ഓർഡർ വരുമ്പോൾ ഉടൻ ഇവിടെ കാണാം. സ്റ്റോർ ഉൽപ്പന്നങ്ങൾ ഇതിൽ ഉൾപ്പെടുത്തിയിട്ടില്ല.'
                    : 'Only Daily Mart Grocery orders appear here. Store merchandise and repair bookings are excluded.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredOrders.map(order => {
                  const key = String(order.docId || order.id || order.orderId);
                  const stage = resolveOrderStage(order);
                  const itemsText =
                    order.groceryItemsSummary ||
                    `${order.productName || 'Daily Mart Grocery'}${
                      order.quantity > 1 ? ` × ${order.quantity}` : ''
                    }`;
                  const weightInfo = String(order.unitLabel || '').trim();
                  const isCod =
                    order.paymentMethod === 'COD' || order.paymentStatus === 'COD Pending';
                  const busy = updatingKey === key;

                  return (
                    <article
                      key={key}
                      className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5 shadow-2xs"
                    >
                      {/* Top Header: Order #, Stage, Amount */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 flex-wrap">
                            <span className="text-slate-900 font-extrabold tabular-nums">
                              #{order.orderId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#0e7a3d] font-extrabold">
                              {isMl ? 'ഡെയ്‌ലി മാർട്ട്' : 'Daily Mart Grocery'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                stage === 'delivered'
                                  ? 'text-emerald-700 font-extrabold'
                                  : stage === 'out_for_delivery'
                                    ? 'text-indigo-700 font-extrabold'
                                    : stage === 'picked_up'
                                      ? 'text-sky-700 font-extrabold'
                                      : 'text-amber-700 font-extrabold'
                              }
                            >
                              {stage === 'delivered'
                                ? isMl
                                  ? 'ഡെലിവർ ചെയ്തു'
                                  : 'Delivered'
                                : stage === 'out_for_delivery'
                                  ? isMl
                                    ? 'ഡെലിവറിക്ക് പുറപ്പെട്ടു'
                                    : 'Out for Delivery'
                                  : stage === 'picked_up'
                                    ? isMl
                                      ? 'പിക്കപ്പ് ചെയ്തു'
                                      : 'Picked Up'
                                    : isMl
                                      ? 'പിക്കപ്പിന് തയ്യാർ'
                                      : 'Ready for Pickup'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {order.createdAt ? new Date(order.createdAt).toLocaleString() : ''}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                            ₹{Number(order.price || 0)}
                          </p>
                          <p
                            className={`text-[11px] font-extrabold tabular-nums ${
                              order.paymentStatus === 'Paid' ||
                              order.paymentStatus === 'COD Collected / Paid'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {isCod && stage !== 'delivered'
                              ? `Collect COD ₹${Number(order.price || 0)}`
                              : order.paymentStatus || (isCod ? 'COD' : 'Paid')}
                          </p>
                        </div>
                      </div>

                      {/* Grocery Items & Drop Recipient Card */}
                      <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              {isMl ? 'കസ്റ്റമർ & ഡെലിവറി സ്ഥലം' : 'Customer & Drop Details'}
                            </p>
                            <p className="text-sm font-extrabold text-slate-900 truncate">
                              {order.customerName}
                            </p>
                          </div>
                          {order.phoneNumber && (
                            <a
                              href={`tel:${order.phoneNumber}`}
                              className="h-9 px-3 rounded-lg bg-[#0e7a3d] hover:bg-[#0b6331] text-white font-extrabold inline-flex items-center gap-1.5 tabular-nums shrink-0"
                            >
                              {isMl ? 'വിളിക്കുക' : 'Call'} {order.phoneNumber}
                            </a>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-200 space-y-0.5">
                          <p className="font-bold text-slate-900">{itemsText}</p>
                          {(weightInfo || Number(order.quantity || 1) > 0) && (
                            <p className="text-[11px] font-semibold text-emerald-800 tabular-nums">
                              {weightInfo ? `${weightInfo} · ` : ''}
                              {`${Number(order.quantity || 1)} ${
                                Number(order.quantity || 1) === 1 ? 'pack' : 'packs'
                              }`}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Step-by-Step Pickup -> Customer Drop Route Card */}
                      <PorterRouteCard
                        mode="delivery"
                        stage={
                          stage === 'delivered'
                            ? 'delivered'
                            : stage === 'out_for_delivery'
                              ? 'on_the_way'
                              : stage === 'picked_up'
                                ? 'picked_up'
                                : 'pending'
                        }
                        pickupLabel={isMl ? 'ഡെയ്‌ലി മാർട്ട് ഹബ് പിക്കപ്പ്' : 'Daily Mart Hub Pickup'}
                        pickupAddress={order.pickupAddress || hubAddress}
                        pickupLat={order.pickupLat || paymentSettings.pickupLat}
                        pickupLng={order.pickupLng || paymentSettings.pickupLng}
                        dropLabel={isMl ? 'കസ്റ്റമർ ഡ്രോപ്പ് വിലാസം' : 'Customer Drop Location'}
                        dropAddress={order.address || 'Address pending'}
                        dropPincode={order.pincode}
                        dropLat={order.dropLat}
                        dropLng={order.dropLng}
                        partnerLat={order.partnerLat}
                        partnerLng={order.partnerLng}
                        pickedUpAt={order.pickedUpAt}
                        lastTrackedAt={order.lastTrackedAt}
                        isMl={isMl}
                        interactive
                        busy={busy}
                        onMarkPickedUp={() => handleDeliveryStageUpdate(order, 'picked_up')}
                        onSimulateGps={() => handleSimulatePartnerGps(order)}
                      />

                      {/* Sequential Primary Action Controls */}
                      <div className="grid grid-cols-3 gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={busy || stage !== 'pending'}
                          onClick={() => handleDeliveryStageUpdate(order, 'picked_up')}
                          className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-extrabold cursor-pointer transition whitespace-nowrap ${
                            stage === 'pending'
                              ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white shadow-xs'
                              : 'bg-sky-50 text-sky-700 border border-sky-200 opacity-75'
                          }`}
                        >
                          {stage === 'pending'
                            ? isMl
                              ? '1. പിക്കപ്പ്'
                              : '1. Picked Up'
                            : isMl
                              ? '✓ പിക്കപ്പ്'
                              : '✓ Picked Up'}
                        </button>

                        <button
                          type="button"
                          disabled={busy || stage === 'out_for_delivery' || stage === 'delivered'}
                          onClick={() => handleDeliveryStageUpdate(order, 'out_for_delivery')}
                          className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-extrabold cursor-pointer transition whitespace-nowrap ${
                            stage === 'picked_up'
                              ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs'
                              : stage === 'out_for_delivery' || stage === 'delivered'
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 opacity-75'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {stage === 'out_for_delivery' || stage === 'delivered'
                            ? isMl
                              ? '✓ യാത്രയിൽ'
                              : '✓ On Route'
                            : isMl
                              ? '2. പുറപ്പെട്ടു'
                              : '2. On Route'}
                        </button>

                        <button
                          type="button"
                          disabled={busy || stage === 'delivered'}
                          onClick={() => handleDeliveryStageUpdate(order, 'delivered')}
                          className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-extrabold cursor-pointer transition whitespace-nowrap ${
                            stage === 'out_for_delivery'
                              ? 'bg-[#0e7a3d] hover:bg-[#0b6331] text-white shadow-xs'
                              : stage === 'delivered'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {stage === 'delivered'
                            ? isMl
                              ? '✓ ഡെലിവർ'
                              : '✓ Delivered'
                            : isMl
                              ? '3. ഡെലിവർ'
                              : '3. Delivered'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Porter-Style Partner Dashboard Grid (Ledger + Rewards + Incentives + Docs + Noticeboard) */}
        <section
          aria-label="Partner Overview and Ledger"
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
        >
          {/* Left Column: Ledger Card + Pending Duty Notice */}
          <div className="lg:col-span-6 space-y-4">
            {/* White Outer Card Container */}
            <div className="bg-white rounded-2xl p-3 shadow-2xs border border-slate-200/70">
              {/* Inner Dark Navy Ledger Card */}
              <div className="bg-[#1b2230] text-white rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div
                      className={`font-display font-extrabold tabular-nums tracking-tight leading-none flex items-baseline gap-0.5 ${
                        isNegativeLedger ? 'text-[#f43f5e]' : 'text-emerald-400'
                      }`}
                    >
                      {splitLedger.sign && (
                        <span className="text-2xl sm:text-3xl mr-1">{splitLedger.sign}</span>
                      )}
                      <span className="text-3xl sm:text-4xl">₹{splitLedger.whole}</span>
                      <span className="text-lg sm:text-xl opacity-90">.{splitLedger.dec}</span>
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-200 mt-1.5">
                      {isMl ? 'ലെഡ്ജർ ബാലൻസ്' : 'Ledger Balance'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setLedgerHistoryOpen(true)}
                    aria-label="View Ledger History"
                    className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer shrink-0"
                  >
                    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 18l6-6-6-6" />
                    </svg>
                  </button>
                </div>

                <div className="border-t border-dashed border-white/15" />

                <button
                  type="button"
                  onClick={openSettleModal}
                  className={`w-full h-11 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer shadow-sm ${
                    isNegativeLedger
                      ? 'bg-[#dc143c] hover:bg-[#be123c] text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
                    <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
                  </svg>
                  <span>
                    {isNegativeLedger
                      ? isMl
                        ? 'സെറ്റിൽ / റീചാർജ് ചെയ്യുക'
                        : 'Settle / Recharge'
                      : isMl
                        ? 'ബാലൻസ് ₹0.00 · റീചാർജ്'
                        : 'Wallet Settled · Add Funds'}
                  </span>
                </button>
              </div>

              {/* Low Balance Warning / Clear Confirmation Strip */}
              {isNegativeLedger ? (
                <button
                  type="button"
                  onClick={openSettleModal}
                  className="w-full mt-2 bg-[#fdf2f4] hover:bg-rose-100/80 text-[#be123c] rounded-xl px-3.5 py-2.5 text-xs font-extrabold flex items-center gap-2 transition cursor-pointer text-left"
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="currentColor">
                    <path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" />
                  </svg>
                  <span>
                    {isMl
                      ? 'കുറഞ്ഞ ബാലൻസ് · ഉടൻ സെറ്റിൽ / റീചാർജ് ചെയ്യുക'
                      : 'Low balance · Settle / recharge now'}
                  </span>
                </button>
              ) : (
                <div className="mt-2 bg-emerald-50 text-emerald-800 rounded-xl px-3.5 py-2 text-xs font-extrabold flex items-center justify-between gap-2">
                  <span>
                    {isMl
                      ? '✓ കമ്മീഷൻ കുടിശ്ശിക ഇല്ല · ഡെലിവറിക്ക് തയ്യാർ'
                      : '✓ Commission cleared (₹0.00) · Ready for Daily Mart trips'}
                  </span>
                </div>
              )}
            </div>

            {/* Offline Duty Prompt Card (Clearly explains pending Grocery orders waiting) */}
            {!isOnline && (
              <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {isMl ? 'ഡ്യൂട്ടി സ്റ്റാറ്റസ് · ഓഫ്‌ലൈൻ' : 'Duty Status · Offline'}
                  </p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {stats.pending > 0
                      ? isMl
                        ? `${stats.pending} ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡർ പിക്കപ്പിനായി കാത്തിരിക്കുന്നു`
                        : `${stats.pending} Daily Mart Grocery ${
                            stats.pending === 1 ? 'order is' : 'orders are'
                          } waiting for pickup`
                      : isMl
                        ? 'ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകൾ ലഭിക്കാൻ താഴെ GO ONLINE സ്ലൈഡ് ചെയ്യുക'
                        : 'Slide GO ONLINE below to receive Daily Mart Grocery trips'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleDutyOnline(true)}
                  className="h-10 px-3.5 rounded-xl bg-[#0e7a3d] hover:bg-[#0b6331] text-white text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isMl ? 'ഓൺലൈൻ' : 'Go Online'}
                </button>
              </div>
            )}

            {/* Rewards Program Banner Card */}
            <button
              type="button"
              onClick={() => setRewardsModalOpen(true)}
              className="w-full text-left bg-gradient-to-r from-[#1e1b3a] via-[#1b2234] to-[#111827] text-white rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 shadow-sm hover:opacity-95 transition cursor-pointer overflow-hidden"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-16 h-14 rounded-xl bg-gradient-to-br from-violet-500/30 to-indigo-600/30 border border-violet-400/20 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 48 48" className="w-11 h-11">
                    <path d="M16 10h16v10a8 8 0 0 1-16 0V10z" fill="#a78bfa" />
                    <path d="M11 12h5v6a4 4 0 0 1-5-4v-2zm21 0h5v2a4 4 0 0 1-5 4v-6z" fill="#c4b5fd" />
                    <rect x="21" y="27" width="6" height="6" fill="#ddd6fe" />
                    <rect x="15" y="33" width="18" height="4" rx="2" fill="#f59e0b" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm sm:text-base font-extrabold leading-snug">
                    {isMl ? 'ഡെയ്‌ലി മാർട്ട് പാർട്ണർ റിവാർഡ്സ്' : 'Amal Partner Rewards Program'}
                  </p>
                  <p className="text-[11px] text-violet-200 font-semibold mt-0.5 tabular-nums">
                    {isMl
                      ? `പൂർത്തിയാക്കിയ ട്രിപ്പുകൾ: ${stats.delivered}`
                      : `${stats.delivered} completed Daily Mart trips`}
                  </p>
                </div>
              </div>
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-white/80 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          </div>

          {/* Right Column: Incentives + Pending Docs + Noticeboard */}
          <div className="lg:col-span-6 space-y-4">
            {/* Incentives Card */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between gap-4">
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-snug max-w-[68%]">
                {isMl
                  ? 'നിങ്ങളുടെ ഇൻസെന്റീവ് വിശദാംശങ്ങൾ ഇവിടെ പരിശോധിക്കൂ!'
                  : 'Check the details of your Daily Mart incentives here!'}
              </p>
              <button
                type="button"
                onClick={() => setIncentivesModalOpen(true)}
                className="h-10 px-4 rounded-full bg-[#e8f0fe] hover:bg-[#d2e3fc] text-[#1a56db] text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition"
              >
                {isMl ? 'കൂടുതൽ അറിയുക' : 'Read more'}
              </button>
            </div>

            {/* Pending Documents / KYC Status Card */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-slate-900">
                  {currentLedger.docsUploaded
                    ? isMl
                      ? 'രേഖകൾ പരിശോധിച്ചു'
                      : 'Partner KYC Verified'
                    : isMl
                      ? 'ബാക്കിയുള്ള രേഖകൾ'
                      : 'Pending documents'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  {currentLedger.docsUploaded
                    ? isMl
                      ? 'എല്ലാ ഡ്രൈവിംഗ് ലൈസൻസ് & RC രേഖകളും സമർപ്പിച്ചു.'
                      : 'DL & vehicle RC documents submitted and active.'
                    : isMl
                      ? 'സസ്പെൻഷൻ ഒഴിവാക്കാൻ രേഖകൾ അപ്‌ലോഡ് ചെയ്യുക.'
                      : 'Upload pending documents now to keep account active.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setDocsModalOpen(true)}
                className="flex flex-col items-center justify-center gap-1 min-w-[64px] min-h-[48px] px-2 py-1 rounded-xl hover:bg-blue-50 text-[#1d4ed8] font-bold text-xs cursor-pointer shrink-0"
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
                  <path d="M9 3L7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9zm3 14a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z" />
                </svg>
                <span>
                  {currentLedger.docsUploaded
                    ? isMl
                      ? 'കാണുക'
                      : 'View'
                    : isMl
                      ? 'അപ്‌ലോഡ്'
                      : 'Upload'}
                </span>
              </button>
            </div>

            {/* Noticeboard Card with Clean Malayalam + English Referral Visual */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-2xs space-y-3">
              <h2 className="text-base font-extrabold text-slate-900">
                {isMl ? 'നോട്ടീസ്ബോർഡ്' : 'Noticeboard'}
              </h2>

              <div className="rounded-2xl bg-gradient-to-br from-[#0057ff] via-[#0044e0] to-[#002db3] text-white p-4 sm:p-5 relative overflow-hidden">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-2 z-10 max-w-[72%]">
                    <span className="inline-block bg-white text-[#003cc7] font-extrabold text-xs sm:text-sm px-3 py-1 rounded-full shadow-xs">
                      {isMl ? 'വമ്പൻ റഫറൽ ബോണസ്!' : 'Daily Mart Referral Bonus!'}
                    </span>
                    <p className="text-xs sm:text-sm font-extrabold leading-relaxed text-white">
                      {isMl
                        ? 'സുഹൃത്തുക്കളെ റഫർ ചെയ്ത് ₹1,000 വരെ നേടൂ — ഡെയ്‌ലി മാർട്ട് എക്സ്പ്രസ് ഡെലിവറി!'
                        : 'Refer a fellow delivery partner and earn up to ₹1,000 bonus on Daily Mart Express trips!'}
                    </p>
                  </div>

                  {/* Clean Vector Scooter/Delivery Icon */}
                  <div className="shrink-0 opacity-95">
                    <svg viewBox="0 0 80 64" className="w-20 h-16">
                      <rect x="8" y="18" width="24" height="18" rx="4" fill="#38bdf8" />
                      <circle cx="22" cy="50" r="7" fill="#0f172a" stroke="#e2e8f0" strokeWidth="2.5" />
                      <circle cx="60" cy="50" r="7" fill="#0f172a" stroke="#e2e8f0" strokeWidth="2.5" />
                      <path d="M18 44h28l8-16h8l4 16" fill="none" stroke="#facc15" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Fixed Bottom Swipe / Slide "GO ONLINE" Bar */}
      <SwipeDutySlider
        isOnline={isOnline}
        isMl={isMl}
        pendingCount={stats.pending}
        onToggleOnline={handleToggleDutyOnline}
      />

      {/* Hamburger Drawer (Partner Switcher, Language, Role Portals — Keeps Main Screen Clean) */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex"
          onClick={() => setMenuOpen(false)}
        >
          <aside
            className="w-80 max-w-[85vw] bg-white h-full shadow-2xl p-5 flex flex-col justify-between overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0e7a3d]">
                    {isMl ? 'പാർട്ണർ മെനു' : 'Partner Menu'}
                  </p>
                  <p className="text-base font-extrabold text-slate-900">
                    {activePartnerProfile.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {isMl ? 'ഡെലിവറി പാർട്ണറെ തിരഞ്ഞെടുക്കുക' : 'Active Delivery Partner'}
                </p>
                <div className="space-y-1.5">
                  {riders.map(r => {
                    const selected = !showAllPartnersFeed && activePartnerProfile.id === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          handleSelectPartner(r.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-extrabold flex items-center justify-between cursor-pointer ${
                          selected
                            ? 'bg-[#0e7a3d] text-white'
                            : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        <span>{r.name}</span>
                        <span className="opacity-80">{r.vehicle || '2 Wheeler'}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectPartner('all');
                      setMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                      showAllPartnersFeed
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                    }`}
                  >
                    {isMl ? 'എല്ലാ പാർട്ണർമാരുടെയും ഫീഡ്' : 'All Partners Fleet Feed'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {isMl ? 'ഭാഷ (Language)' : 'Language'}
                </p>
                <LanguageSelector />
              </div>
            </div>

            <p className="text-[11px] text-slate-400 font-semibold pt-4">
              {isMl ? 'ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി മാത്രം' : 'Amal Daily Mart Grocery Dispatch'}
            </p>
          </aside>
        </div>
      )}

      {/* Partner Profile Modal (Strictly Partner Account Details) */}
      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setProfileModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'ഡെലിവറി പാർട്ണർ പ്രൊഫൈൽ' : 'Delivery Partner Profile'}
              </h3>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-extrabold text-sm text-slate-900">{activePartnerProfile.name}</p>
                <span className="font-bold text-amber-600 tabular-nums">★ {currentLedger.rating.toFixed(1)}</span>
              </div>
              <p className="text-slate-600 tabular-nums">
                {isMl ? 'ഫോൺ' : 'Partner Phone'}: {activePartnerProfile.phone || 'Registered Rider'}
              </p>
              <p className="text-slate-600">
                {isMl ? 'ഹബ്' : 'Assigned Hub'}: {hubAddress}
              </p>
              <div className="pt-1.5 border-t border-slate-200">
                <label className="block font-bold text-slate-700 mb-1">
                  {isMl ? 'പാർട്ണർ / ഫീഡ് മാറ്റുക' : 'Switch Partner / Feed Mode'}
                </label>
                <select
                  value={showAllPartnersFeed ? 'all' : activePartnerProfile.id}
                  onChange={e => handleSelectPartner(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800"
                >
                  {riders.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.vehicle || '2 Wheeler'})
                    </option>
                  ))}
                  <option value="all">
                    {isMl ? 'എല്ലാ പാർട്ണർമാരുടെയും ഫീഡ്' : 'All Partners Fleet Feed'}
                  </option>
                </select>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isMl ? 'വാഹന തരം' : 'Vehicle Type'}
                </label>
                <input
                  type="text"
                  value={editVehicleType}
                  onChange={e => setEditVehicleType(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isMl ? 'വാഹന നമ്പർ' : 'Vehicle Registration Number'}
                </label>
                <input
                  type="text"
                  value={editVehicleReg}
                  onChange={e => setEditVehicleReg(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-semibold uppercase"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSavePartnerVehicle}
              className="w-full h-11 rounded-xl bg-[#0e7a3d] hover:bg-[#0b6331] text-white font-extrabold text-sm cursor-pointer"
            >
              {isMl ? 'പ്രൊഫൈൽ സേവ് ചെയ്യുക' : 'Save Partner Details'}
            </button>
          </div>
        </div>
      )}

      {/* Settle / Recharge Commission Modal */}
      {settleModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSettleModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'കമ്മീഷൻ സെറ്റിൽ / റീചാർജ്' : 'Settle / Recharge Ledger'}
              </h3>
              <button
                type="button"
                onClick={() => setSettleModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="bg-[#1b2230] text-white rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-300 font-semibold">
                  {isMl ? 'നിലവിലെ ലെഡ്ജർ ബാലൻസ്' : 'Current Ledger Balance'}
                </p>
                <p
                  className={`text-2xl font-extrabold tabular-nums mt-0.5 ${
                    isNegativeLedger ? 'text-[#f43f5e]' : 'text-emerald-400'
                  }`}
                >
                  {splitLedger.sign}₹{splitLedger.whole}.{splitLedger.dec}
                </p>
              </div>
              {isNegativeLedger && (
                <button
                  type="button"
                  onClick={() => handleConfirmSettle(true)}
                  className="h-10 px-3.5 rounded-xl bg-[#dc143c] hover:bg-[#be123c] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
                >
                  {isMl ? '₹0.00 ആക്കുക' : `Clear ₹${Math.abs(currentLedger.balance).toFixed(2)}`}
                </button>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <label className="block font-bold text-slate-700">
                {isMl ? 'റീചാർജ് / സെറ്റിൽ തുക (₹)' : 'Settlement / Top-up Amount (₹)'}
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={settleAmountInput}
                onChange={e => setSettleAmountInput(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
              />
              <div className="flex items-center gap-2">
                {isNegativeLedger && (
                  <button
                    type="button"
                    onClick={() => setSettleAmountInput(Math.abs(currentLedger.balance).toFixed(2))}
                    className="h-8 px-3 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold cursor-pointer"
                  >
                    Exact Due ₹{Math.abs(currentLedger.balance).toFixed(2)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettleAmountInput('100')}
                  className="h-8 px-3 rounded-lg bg-slate-100 text-slate-800 font-bold cursor-pointer"
                >
                  +₹100
                </button>
                <button
                  type="button"
                  onClick={() => setSettleAmountInput('250')}
                  className="h-8 px-3 rounded-lg bg-slate-100 text-slate-800 font-bold cursor-pointer"
                >
                  +₹250
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleConfirmSettle(false)}
              className="w-full h-11 rounded-xl bg-[#0e7a3d] hover:bg-[#0b6331] text-white font-extrabold text-sm cursor-pointer"
            >
              {isMl ? 'സെറ്റിൽമെന്റ് സ്ഥിരീകരിക്കുക' : 'Confirm Settlement / Recharge'}
            </button>
          </div>
        </div>
      )}

      {/* Ledger History Modal */}
      {ledgerHistoryOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setLedgerHistoryOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl max-h-[80vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'ലെഡ്ജർ ഇടപാടുകൾ' : 'Commission & Ledger History'}
              </h3>
              <button
                type="button"
                onClick={() => setLedgerHistoryOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {currentLedger.entries.map(entry => (
                <div key={entry.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">{entry.label}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {new Date(entry.date).toLocaleString()}
                    </p>
                  </div>
                  <span
                    className={`font-extrabold tabular-nums shrink-0 ${
                      entry.amount < 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {entry.amount < 0 ? `−₹${Math.abs(entry.amount).toFixed(2)}` : `+₹${entry.amount.toFixed(2)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Rewards / Incentives / Docs / Notifications / SOS / Support Modals */}
      {rewardsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setRewardsModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'പാർട്ണർ റിവാർഡ്സ്' : 'Amal Partner Rewards Program'}
              </h3>
              <button
                type="button"
                onClick={() => setRewardsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isMl
                ? `നിങ്ങൾ ഇതുവരെ ${stats.delivered} ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകൾ വിജയകരമായി ഡെലിവർ ചെയ്തിട്ടുണ്ട്.`
                : `You have completed ${stats.delivered} Daily Mart Grocery deliveries. Complete 10 weekly grocery deliveries with 4.8+ rating to unlock Gold Partner bonus perks.`}
            </p>
          </div>
        </div>
      )}

      {incentivesModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIncentivesModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'ഇൻസെന്റീവ് സ്ലാബുകൾ' : 'Daily Mart Grocery Incentives'}
              </h3>
              <button
                type="button"
                onClick={() => setIncentivesModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="font-bold">5 Daily Mart Grocery Trips / Day</span>
                <span className="font-extrabold text-[#0e7a3d] tabular-nums">+₹120 Bonus</span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="font-bold">10 Daily Mart Grocery Trips / Day</span>
                <span className="font-extrabold text-[#0e7a3d] tabular-nums">+₹300 Bonus</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {docsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setDocsModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'പാർട്ണർ രേഖകൾ (KYC)' : 'Partner KYC Documents'}
              </h3>
              <button
                type="button"
                onClick={() => setDocsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600">
              {isMl
                ? 'ഡ്രൈവിംഗ് ലൈസൻസ് & വാഹന RC രേഖകൾ സ്ഥിരീകരിക്കുക.'
                : 'Driving License & Vehicle Registration verification status for Amal Daily Mart dispatch.'}
            </p>
            <button
              type="button"
              onClick={() => {
                updatePartnerLedger(prev => ({ ...prev, docsUploaded: true }));
                setDocsModalOpen(false);
                showNotice(isMl ? 'രേഖകൾ അപ്‌ലോഡ് ചെയ്തു' : 'KYC documents marked verified');
              }}
              className="w-full h-11 rounded-xl bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-extrabold text-sm cursor-pointer"
            >
              {currentLedger.docsUploaded
                ? isMl
                  ? '✓ രേഖകൾ സ്ഥിരീകരിച്ചു'
                  : '✓ Documents Verified'
                : isMl
                  ? 'രേഖകൾ സമർപ്പിക്കുക'
                  : 'Submit & Verify Documents'}
            </button>
          </div>
        </div>
      )}

      {notificationsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setNotificationsOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl max-h-[80vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'ഗ്രോസറി അലേർട്ടുകൾ' : 'Daily Mart Dispatch Alerts'}
              </h3>
              <button
                type="button"
                onClick={() => setNotificationsOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            {isNegativeLedger && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-bold">
                Ledger balance due: {splitLedger.sign}₹{splitLedger.whole}.{splitLedger.dec}. Tap Settle / Recharge to clear.
              </div>
            )}
            {pendingGroceryNotifications.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {isMl ? 'പുതിയ ഗ്രോസറി പിക്കപ്പ് അലേർട്ടുകളില്ല' : 'No new grocery pickup alerts right now.'}
              </p>
            ) : (
              <div className="space-y-2">
                {pendingGroceryNotifications.map(o => (
                  <div
                    key={String(o.docId || o.orderId)}
                    className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-slate-900 truncate">
                        Grocery #{o.orderId} · {o.customerName}
                      </p>
                      <p className="text-slate-600 truncate">{o.address}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!isOnline) handleToggleDutyOnline(true);
                        setStageFilter('pending');
                        setNotificationsOpen(false);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#0e7a3d] text-white font-extrabold shrink-0 cursor-pointer"
                    >
                      {isMl ? 'കാണുക' : 'Open'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {sosModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSosModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-rose-700">
                {isMl ? 'ഹബ് SOS & എമർജൻസി' : 'Daily Mart Hub SOS & Dispatch Desk'}
              </h3>
              <button
                type="button"
                onClick={() => setSosModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600">
              {isMl ? 'പിക്കപ്പ് ഹബ്' : 'Hub'}: {hubAddress}
            </p>
            {hubPhone && (
              <a
                href={`tel:${hubPhone}`}
                className="w-full h-11 rounded-xl bg-[#dc143c] text-white font-extrabold text-sm flex items-center justify-center tabular-nums"
              >
                {isMl ? 'ഹബ് വിളിക്കുക' : 'Call Daily Mart Hub'} · {hubPhone}
              </a>
            )}
          </div>
        </div>
      )}

      {supportModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSupportModalOpen(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {isMl ? 'പാർട്ണർ സപ്പോർട്ട് & ഭാഷ' : 'Partner Support & Language'}
              </h3>
              <button
                type="button"
                onClick={() => setSupportModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 font-bold text-slate-700 cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-600">
                {isMl ? 'ആപ്പ് ഭാഷ തിരഞ്ഞെടുക്കുക' : 'App Language'}
              </p>
              <LanguageSelector />
            </div>
            {hubPhone && (
              <a
                href={`tel:${hubPhone}`}
                className="w-full h-11 rounded-xl bg-slate-900 text-white font-extrabold text-sm flex items-center justify-center tabular-nums"
              >
                {isMl ? 'പാർട്ണർ ഹെൽപ്പ്‌ലൈൻ' : 'Partner Support Helpline'} · {hubPhone}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
