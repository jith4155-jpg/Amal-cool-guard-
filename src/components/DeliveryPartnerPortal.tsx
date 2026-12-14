import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, mapBookingFromDb } from '../firebase';
import { LanguageSelector, useLanguage } from '../context/LanguageContext';
import RolePortalSwitcher from './RolePortalSwitcher';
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

const ACTIVE_PARTNER_STORAGE_KEY = 'amal_active_delivery_partner_id';

export function isDailyMartGroceryOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return false;
  return order.orderType === 'grocery' || order.isLocalGroceryOrder === true;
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
  const [showAllPartnersFeed, setShowAllPartnersFeed] = useState<boolean>(true);
  const [stageFilter, setStageFilter] = useState<DeliveryFilterStage>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMl
      ? 'അമൽ ഡെലിവറി പാർട്ണർ പോർട്ടൽ — ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി'
      : 'Amal Delivery Partner Portal — Daily Mart Grocery Dispatch';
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

  // Keep a valid Delivery Partner Profile isolated from Customer Profile
  const activePartnerProfile: LocalDeliveryBoy = useMemo(() => {
    const matched = riders.find(r => r.id === selectedRiderId);
    return matched || riders[0] || DEFAULT_LOCAL_DELIVERY_BOYS[0];
  }, [riders, selectedRiderId]);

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

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3500);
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      {/* Portal Top Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-xl font-extrabold tracking-tight truncate">
              {isMl ? 'അമൽ ഡെലിവറി പാർട്ണർ പോർട്ടൽ' : 'Amal Delivery Partner Portal'}
            </h1>
            <p className="text-xs text-emerald-400 font-semibold truncate">
              {isMl
                ? 'അമൽ ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഡെലിവറികൾ മാത്രം · 30–45 മിനിറ്റ് എക്സ്പ്രസ്'
                : 'Amal Daily Mart Grocery Orders Only · Pickup & Drop Dispatch'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Select Active Delivery Partner Profile"
              value={showAllPartnersFeed ? 'all' : activePartnerProfile.id}
              onChange={e => handleSelectPartner(e.target.value)}
              className="h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
            >
              <option value="all">{isMl ? 'എല്ലാ റൈഡർമാരും (All)' : 'All Partners Dispatch'}</option>
              {riders.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <LanguageSelector compact />
          </div>
        </div>
      </header>

      <RolePortalSwitcher activeRole="delivery" isMl={isMl} variant="portal" />

      {toastMsg && (
        <div className="fixed top-16 right-4 z-50 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-xl text-xs font-extrabold">
          ✓ {toastMsg}
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* Isolated Delivery Partner Profile Card (Strictly Partner Identity — Never Customer Profile) */}
        <section
          aria-label="Delivery Partner Profile"
          className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white font-extrabold text-base flex items-center justify-center shrink-0">
              {activePartnerProfile.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                  {isMl ? 'ഡെലിവറി പാർട്ണർ പ്രൊഫൈൽ' : 'Delivery Partner Profile'}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  ● {isMl ? 'ഓൺ ഡ്യൂട്ടി' : 'On Duty'}
                </span>
              </div>
              <p className="text-sm font-extrabold text-slate-900 truncate mt-0.5">
                {showAllPartnersFeed
                  ? isMl
                    ? `എല്ലാ പാർട്ണർമാരുടെയും ഡിസ്പാച്ച് (${riders.length} പേർ)`
                    : `Store Fleet Overview (${riders.length} Registered Partners)`
                  : `${activePartnerProfile.name} · ${activePartnerProfile.vehicle || 'Bike Express'}`}
              </p>
              <p className="text-xs text-slate-600 tabular-nums truncate">
                {showAllPartnersFeed
                  ? `${isMl ? 'പ്രാഥമിക ഹബ്' : 'Hub'}: ${
                      paymentSettings.pickupAddress || paymentSettings.pickupName || 'Amal Daily Mart Hub'
                    }`
                  : `${activePartnerProfile.phone || 'Phone N/A'} · ${
                      paymentSettings.pickupAddress || paymentSettings.pickupName || 'Amal Daily Mart Hub'
                    }`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {riders.map(r => {
              const selected = !showAllPartnersFeed && activePartnerProfile.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleSelectPartner(r.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold cursor-pointer transition ${
                    selected
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {r.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleSelectPartner('all')}
              className={`h-8 px-3 rounded-lg text-xs font-bold cursor-pointer transition ${
                showAllPartnersFeed
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {isMl ? 'എല്ലാവരും' : 'All Partners'}
            </button>
          </div>
        </section>

        {/* Pending Grocery Orders Banner */}
        {stats.pending > 0 && (
          <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm font-bold">
              {isMl
                ? `പിക്കപ്പിനായി കാത്തിരിക്കുന്ന ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകൾ: ${stats.pending}`
                : `${stats.pending} Daily Mart Grocery ${
                    stats.pending === 1 ? 'order is' : 'orders are'
                  } ready for pickup & local delivery`}
            </p>
            <button
              type="button"
              onClick={() => setStageFilter('pending')}
              className="h-8 px-3 rounded-lg bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
            >
              {isMl ? 'പിക്കപ്പ് ഓർഡറുകൾ കാണുക' : 'Show Ready for Pickup'}
            </button>
          </div>
        )}

        {/* Grocery-Only KPI Bar */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-slate-500">
              {isMl ? 'ആകെ ഗ്രോസറി ഓർഡറുകൾ' : 'Grocery Deliveries'}
            </p>
            <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="bg-white border border-amber-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-amber-700">
              {isMl ? 'പിക്കപ്പിന് തയ്യാർ' : 'Ready for Pickup'}
            </p>
            <p className="text-2xl font-extrabold text-amber-900 mt-1 tabular-nums">
              {stats.pending}
            </p>
          </div>
          <div className="bg-white border border-sky-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-sky-700">
              {isMl ? 'ഡെലിവറി യാത്രയിൽ' : 'Picked Up / On Route'}
            </p>
            <p className="text-2xl font-extrabold text-sky-900 mt-1 tabular-nums">
              {stats.active}
            </p>
          </div>
          <div className="bg-white border border-emerald-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-emerald-700">
              {isMl ? 'ഡെലിവർ ചെയ്തു' : 'Delivered'}
            </p>
            <p className="text-2xl font-extrabold text-emerald-900 mt-1 tabular-nums">
              {stats.delivered}
            </p>
          </div>
        </section>

        {/* Grocery Stage Filters & Search (No Store Orders Tabs) */}
        <section className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'All Grocery Stages', ml: 'എല്ലാ ഗ്രോസറി ഓർഡറുകളും' },
                  { id: 'pending', label: 'Ready for Pickup', ml: 'പിക്കപ്പിന് തയ്യാർ' },
                  { id: 'picked_up', label: 'Picked Up', ml: 'പിക്കപ്പ് ചെയ്തു' },
                  { id: 'out_for_delivery', label: 'Out for Delivery', ml: 'ഡെലിവറിക്ക് പുറപ്പെട്ടു' },
                  { id: 'delivered', label: 'Delivered', ml: 'ഡെലിവർ ചെയ്തു' },
                ] as const
              ).map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStageFilter(st.id)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                    stageFilter === st.id
                      ? 'bg-emerald-600 text-white'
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
                  ? 'ഓർഡർ #, കസ്റ്റമർ പേര്, ഫോൺ, സാധനങ്ങൾ തിരയുക...'
                  : 'Search grocery #, customer, phone, item, or address...'
              }
              className="h-9 w-full md:w-80 px-3 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </section>

        {/* Grocery-Only Orders Grid */}
        {filteredOrders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-extrabold text-slate-900">
              {isMl ? 'ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി ഓർഡറുകളൊന്നുമില്ല' : 'No Daily Mart Grocery orders match this view'}
            </p>
            <p className="text-xs text-slate-500">
              {isMl
                ? 'അമൽ ഡെയ്‌ലി മാർട്ടിൽ കസ്റ്റമർ ഗ്രോസറി ഓർഡർ നൽകുമ്പോൾ ഉടൻ ഇവിടെ ലൈവായി കാണാം.'
                : 'New orders placed in Amal Daily Mart appear here automatically. Store merchandise orders are excluded from this portal.'}
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-2xs"
                >
                  {/* Order Status & Amount to Collect Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-500 flex-wrap">
                        <span className="text-slate-900 font-extrabold tabular-nums">
                          #{order.orderId}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-extrabold">
                          {isMl ? 'ഡെയ്‌ലി മാർട്ട് ഗ്രോസറി' : 'Daily Mart Grocery'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            stage === 'delivered'
                              ? 'text-emerald-700'
                              : stage === 'out_for_delivery'
                                ? 'text-indigo-700'
                                : stage === 'picked_up'
                                  ? 'text-sky-700'
                                  : 'text-amber-700'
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
                      <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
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

                  {/* Delivery Destination Details (Order Recipient ONLY — Separate from Partner Profile) */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                          {isMl ? 'ഡെലിവറി വിലാസവും കസ്റ്റമറും' : 'Delivery Destination'}
                        </p>
                        <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                          {order.customerName}
                        </h2>
                      </div>
                      {order.phoneNumber && (
                        <a
                          href={`tel:${order.phoneNumber}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold tabular-nums shrink-0"
                        >
                          Call {order.phoneNumber}
                        </a>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 space-y-1">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        {isMl ? 'ഗ്രോസറി സാധനങ്ങൾ & അളവ്' : 'Grocery Items & Weight / Qty'}
                      </p>
                      <p className="font-bold text-slate-900">{itemsText}</p>
                      {(weightInfo || Number(order.quantity || 1) > 0) && (
                        <p className="text-[11px] font-semibold text-emerald-800 tabular-nums">
                          {weightInfo ? `${weightInfo}` : ''}
                          {weightInfo && Number(order.quantity || 1) > 0 ? ' · ' : ''}
                          {`${Number(order.quantity || 1)} ${
                            Number(order.quantity || 1) === 1 ? 'unit/pack' : 'units/packs'
                          }`}
                        </p>
                      )}
                    </div>

                    {order.deliveryPartnerName && (
                      <p className="text-[11px] text-slate-600 font-semibold pt-1.5 border-t border-slate-200">
                        {isMl ? 'അസൈൻ ചെയ്ത പാർട്ണർ' : 'Assigned Partner'}: {order.deliveryPartnerName}
                        {order.deliveryPartnerPhone ? ` (${order.deliveryPartnerPhone})` : ''}
                      </p>
                    )}
                  </div>

                  {/* Porter Stage 1 (Pickup) -> Stage 2 (Drop + Live Route Preview) */}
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
                    pickupAddress={
                      order.pickupAddress ||
                      paymentSettings.pickupAddress ||
                      paymentSettings.pickupName ||
                      'Amal Daily Mart Hub'
                    }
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

                  {/* Direct 1-Tap Dispatch Status Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy || stage === 'picked_up'}
                      onClick={() => handleDeliveryStageUpdate(order, 'picked_up')}
                      className={`h-9 px-3.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        stage === 'picked_up'
                          ? 'bg-sky-600 text-white'
                          : 'bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200'
                      }`}
                    >
                      {isMl ? 'പിക്കപ്പ് ചെയ്തു' : 'Picked Up'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || stage === 'out_for_delivery'}
                      onClick={() => handleDeliveryStageUpdate(order, 'out_for_delivery')}
                      className={`h-9 px-3.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        stage === 'out_for_delivery'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
                      }`}
                    >
                      {isMl ? 'ഡെലിവറിക്ക് പുറപ്പെട്ടു' : 'Out for Delivery'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || stage === 'delivered'}
                      onClick={() => handleDeliveryStageUpdate(order, 'delivered')}
                      className={`h-9 px-3.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        stage === 'delivered'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                      }`}
                    >
                      {isMl ? 'ഡെലിവർ ചെയ്തു' : 'Delivered'}
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>
    </div>
  );
}
