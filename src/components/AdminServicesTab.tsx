import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  mapServiceBookingFromDb,
  mapServiceItemFromDb,
  mapServiceItemToDb,
} from '../firebase';
import PorterRouteCard from './PorterRouteCard';
import {
  DEFAULT_LOCAL_TECHNICIANS,
  SERVICE_CATEGORIES,
  STARTER_SERVICE_ITEMS,
  calculateServiceVisitingCharge,
  computeTechnicianLedger,
  getDeletedServiceIds,
  getLocalServiceBookings,
  getLocalServiceItems,
  getServiceBookingStatusMeta,
  mergeRemoteServiceBookings,
  mergeRemoteServiceItems,
  saveLocalServiceBookings,
  saveLocalServiceItems,
  syncDeletedServiceIds,
  technicianHasActiveJob,
  technicianHasUnsettledCommission,
  type LocalTechnician,
  type ServiceBooking,
  type ServiceBookingStatus,
  type ServiceCategory,
  type ServiceItem,
  type ServiceSettlementRecord,
} from '../utils/serviceStore';
import { isServicesSectionEnabled, type StorePaymentSettings } from '../utils/storeSync';
import { summarizeServiceAreaScope } from '../utils/serviceAreaVisibility';
import AdminServiceAreaManager from './AdminServiceAreaManager';

interface AdminServicesTabProps {
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
    successMsg?: string
  ) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
  requestConfirm: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

export default function AdminServicesTab({
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: AdminServicesTabProps) {
  const [subView, setSubView] = useState<'bookings' | 'catalog' | 'ledger' | 'settings' | 'areas'>(
    'bookings'
  );
  const [serviceItems, setServiceItems] = useState<ServiceItem[]>(() => getLocalServiceItems());
  const [serviceBookings, setServiceBookings] = useState<ServiceBooking[]>(() =>
    getLocalServiceBookings()
  );
  const [statusFilter, setStatusFilter] = useState<'all' | ServiceBookingStatus>('all');
  const [catalogSearch, setCatalogSearch] = useState('');

  // Visiting charge, commission & hub GPS settings state
  const [visitingMode, setVisitingMode] = useState<'free' | 'fixed'>(
    paymentSettings.serviceVisitingMode === 'fixed' ? 'fixed' : 'free'
  );
  const [visitingFeeInput, setVisitingFeeInput] = useState<string>(
    String(paymentSettings.serviceVisitingFee ?? 50)
  );
  const [commissionType, setCommissionType] = useState<'percent' | 'fixed'>(
    paymentSettings.serviceCommissionType === 'fixed' ? 'fixed' : 'percent'
  );
  const [commissionValueInput, setCommissionValueInput] = useState<string>(
    String(paymentSettings.serviceCommissionValue ?? 10)
  );
  const [pickupLatInput, setPickupLatInput] = useState<string>(
    String(paymentSettings.pickupLat ?? 11.2588)
  );
  const [pickupLngInput, setPickupLngInput] = useState<string>(
    String(paymentSettings.pickupLng ?? 75.7804)
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settlingTechId, setSettlingTechId] = useState<string | null>(null);

  // Technicians roster
  const [newTech, setNewTech] = useState({ name: '', phone: '', specialty: '' });

  // Service item form
  const formRef = useRef<HTMLFormElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState<{
    name: string;
    malayalamName: string;
    category: ServiceCategory;
    basePrice: string;
    estimatedDuration: string;
    description: string;
    malayalamDescription: string;
    imageUrl: string;
    available: boolean;
    visible: boolean;
  }>({
    name: '',
    malayalamName: '',
    category: 'Electrical & Fans',
    basePrice: '149',
    estimatedDuration: '30–45 mins',
    description: '',
    malayalamDescription: '',
    imageUrl: '',
    available: true,
    visible: true,
  });

  useEffect(() => {
    setVisitingMode(paymentSettings.serviceVisitingMode === 'fixed' ? 'fixed' : 'free');
    setVisitingFeeInput(String(paymentSettings.serviceVisitingFee ?? 50));
    setCommissionType(paymentSettings.serviceCommissionType === 'fixed' ? 'fixed' : 'percent');
    setCommissionValueInput(String(paymentSettings.serviceCommissionValue ?? 10));
    setPickupLatInput(String(paymentSettings.pickupLat ?? 11.2588));
    setPickupLngInput(String(paymentSettings.pickupLng ?? 75.7804));
  }, [
    paymentSettings.serviceVisitingMode,
    paymentSettings.serviceVisitingFee,
    paymentSettings.serviceCommissionType,
    paymentSettings.serviceCommissionValue,
    paymentSettings.pickupLat,
    paymentSettings.pickupLng,
  ]);

  useEffect(() => {
    const syncLocal = () => {
      setServiceItems(getLocalServiceItems());
      setServiceBookings(getLocalServiceBookings());
    };
    window.addEventListener('amal_store_updated', syncLocal);

    const unsubItems = onSnapshot(
      collection(db, 'service_items'),
      snap => {
        const remote = snap.docs.map(d => mapServiceItemFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedServiceIds().length > 0) ||
          localStorage.getItem('amal_service_items_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setServiceItems(mergeRemoteServiceItems(remote, hasClearedHistory));
        } else {
          setServiceItems(getLocalServiceItems());
        }
      },
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('Admin service_items listener error:', err);
        }
      }
    );

    const unsubBookings = onSnapshot(
      collection(db, 'service_bookings'),
      snap => {
        const remote = snap.docs.map(d => mapServiceBookingFromDb(d.data(), d.id));
        setServiceBookings(mergeRemoteServiceBookings(remote));
      },
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('Admin service_bookings listener error:', err);
        }
      }
    );

    return () => {
      unsubItems();
      unsubBookings();
      window.removeEventListener('amal_store_updated', syncLocal);
    };
  }, []);

  const technicians: LocalTechnician[] = useMemo(() => {
    return Array.isArray(paymentSettings.localTechnicians) &&
      paymentSettings.localTechnicians.length > 0
      ? paymentSettings.localTechnicians
      : DEFAULT_LOCAL_TECHNICIANS;
  }, [paymentSettings.localTechnicians]);

  const visitingPreview = calculateServiceVisitingCharge({
    serviceVisitingMode: visitingMode,
    serviceVisitingFee: Number(visitingFeeInput) || 0,
  });

  const pendingBookingsCount = serviceBookings.filter(b => b.status === 'pending').length;

  const overallLedger = useMemo(
    () => computeTechnicianLedger(serviceBookings, 'all'),
    [serviceBookings]
  );

  const filteredBookings = useMemo(() => {
    if (statusFilter === 'all') return serviceBookings;
    return serviceBookings.filter(b => b.status === statusFilter);
  }, [serviceBookings, statusFilter]);

  const filteredServices = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return serviceItems;
    return serviceItems.filter(
      it =>
        it.name.toLowerCase().includes(q) ||
        (it.malayalamName || '').toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q)
    );
  }, [serviceItems, catalogSearch]);

  const resetItemForm = () => {
    setEditingId(null);
    setItemForm({
      name: '',
      malayalamName: '',
      category: 'Electrical & Fans',
      basePrice: '149',
      estimatedDuration: '30–45 mins',
      description: '',
      malayalamDescription: '',
      imageUrl: '',
      available: true,
      visible: true,
    });
  };

  const handleSaveServiceItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = itemForm.name.trim();
    if (!cleanName) {
      showToast('Please enter a service title.', 'error');
      return;
    }

    setSavingItem(true);
    const id = editingId || `srv_${Date.now()}`;
    const existing = serviceItems.find(it => it.id === id);

    const payload: ServiceItem = {
      id,
      name: cleanName,
      malayalamName: itemForm.malayalamName.trim(),
      category: itemForm.category,
      basePrice: Math.max(0, Number(itemForm.basePrice) || 0),
      estimatedDuration: itemForm.estimatedDuration.trim() || '30–45 mins',
      description: itemForm.description.trim(),
      malayalamDescription: itemForm.malayalamDescription.trim(),
      imageUrl: itemForm.imageUrl.trim(),
      available: itemForm.available,
      visible: itemForm.visible,
      sortOrder: existing?.sortOrder ?? serviceItems.length + 1,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const nextDeleted = getDeletedServiceIds().filter(did => did !== id);
    syncDeletedServiceIds(nextDeleted);

    const nextList = editingId
      ? serviceItems.map(it => (it.id === editingId ? payload : it))
      : [payload, ...serviceItems];
    setServiceItems(saveLocalServiceItems(nextList));

    try {
      await setDoc(doc(db, 'service_items', id), mapServiceItemToDb(payload), { merge: true });
      showToast(editingId ? '✓ Service updated!' : '✓ New service added!');
      resetItemForm();
    } catch (err) {
      console.warn('Firestore service_items save fallback:', err);
      showToast('Saved locally; Firestore will sync when online.');
      resetItemForm();
    } finally {
      setSavingItem(false);
    }
  };

  const handleEditItem = (item: ServiceItem) => {
    setEditingId(item.id);
    setItemForm({
      name: item.name,
      malayalamName: item.malayalamName || '',
      category: item.category,
      basePrice: String(item.basePrice),
      estimatedDuration: item.estimatedDuration || '30–45 mins',
      description: item.description || '',
      malayalamDescription: item.malayalamDescription || '',
      imageUrl: item.imageUrl || '',
      available: item.available !== false,
      visible: item.visible !== false,
    });
    setSubView('catalog');
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const handleDeleteItem = (item: ServiceItem) => {
    requestConfirm({
      title: 'Delete Service Item',
      message: `Remove "${item.name}" from Local Services & Repair?`,
      confirmLabel: 'Delete Service',
      danger: true,
      onConfirm: async () => {
        const nextDeleted = Array.from(new Set([...getDeletedServiceIds(), item.id])).slice(
          0,
          200
        );
        syncDeletedServiceIds(nextDeleted);
        setServiceItems(saveLocalServiceItems(serviceItems.filter(s => s.id !== item.id)));
        try {
          await deleteDoc(doc(db, 'service_items', item.id));
          await savePaymentSettingsDirect(
            { ...paymentSettings, deletedServiceIds: nextDeleted },
            '✓ Service deleted!'
          );
        } catch (err) {
          console.warn('Service delete sync warning:', err);
          showToast('Service deleted locally.');
        }
      },
    });
  };

  const handleRestoreDefaults = async () => {
    const restored = STARTER_SERVICE_ITEMS;
    const starterIds = new Set(restored.map(s => s.id));
    const remainingDeleted = getDeletedServiceIds().filter(id => !starterIds.has(id));
    syncDeletedServiceIds(remainingDeleted);

    const existingIds = new Set(serviceItems.map(s => s.id));
    const missing = restored.filter(s => !existingIds.has(s.id));
    const next = saveLocalServiceItems([...serviceItems, ...missing]);
    setServiceItems(next);

    try {
      const batch = writeBatch(db);
      next.forEach(item => {
        batch.set(doc(db, 'service_items', item.id), mapServiceItemToDb(item), { merge: true });
      });
      await batch.commit();
      await savePaymentSettingsDirect(
        { ...paymentSettings, deletedServiceIds: remainingDeleted },
        '✓ Default services synced to storefront!'
      );
    } catch {
      showToast('Starter services restored locally.');
    }
  };

  const updateServiceBooking = async (
    booking: ServiceBooking,
    updates: Partial<ServiceBooking>,
    successMsg: string
  ) => {
    const updated: ServiceBooking = {
      ...booking,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    const nextList = serviceBookings.map(b =>
      (b.docId || b.bookingId) === (booking.docId || booking.bookingId) ? updated : b
    );
    setServiceBookings(saveLocalServiceBookings(nextList));

    const targetDocId = booking.docId || booking.id;
    if (targetDocId && targetDocId !== booking.bookingId) {
      try {
        await updateDoc(doc(db, 'service_bookings', targetDocId), {
          ...updates,
          updatedAt: new Date().toISOString(),
        });
        showToast(successMsg);
      } catch (err) {
        console.warn('Firestore service_booking update warning:', err);
        showToast('Updated locally (syncing when online).');
      }
    } else {
      showToast(successMsg);
    }
  };

  const handleDeleteBooking = (booking: ServiceBooking) => {
    requestConfirm({
      title: 'Delete Service Request',
      message: `Remove service booking #${booking.bookingId} (${booking.customerName})?`,
      confirmLabel: 'Delete Booking',
      danger: true,
      onConfirm: async () => {
        const next = serviceBookings.filter(
          b => (b.docId || b.bookingId) !== (booking.docId || booking.bookingId)
        );
        setServiceBookings(saveLocalServiceBookings(next));
        if (booking.docId) {
          try {
            await deleteDoc(doc(db, 'service_bookings', booking.docId));
          } catch (err) {
            console.warn('Delete service booking warning:', err);
          }
        }
        showToast('✓ Service booking removed.');
      },
    });
  };

  const handleSaveVisitingSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const parsedLat = Number(pickupLatInput);
      const parsedLng = Number(pickupLngInput);
      await savePaymentSettingsDirect(
        prev => ({
          ...prev,
          serviceVisitingMode: visitingMode,
          serviceVisitingFee: Math.max(0, Math.round(Number(visitingFeeInput) || 0)),
          serviceCommissionType: commissionType,
          serviceCommissionValue: Math.max(0, Number(commissionValueInput) || 0),
          pickupLat: Number.isFinite(parsedLat) ? parsedLat : 11.2588,
          pickupLng: Number.isFinite(parsedLng) ? parsedLng : 75.7804,
        }),
        '✓ Service rates, commission & hub coordinates saved!'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSettleTechnicianCommission = async (
    techId: string,
    techName: string
  ) => {
    const ledger = computeTechnicianLedger(serviceBookings, techId);
    if (ledger.unsettledCommissionDue <= 0) {
      showToast(`${techName} already has ₹0 pending commission.`);
      return;
    }

    setSettlingTechId(techId);
    const nowIso = new Date().toISOString();
    const unsettledKeys = new Set(
      ledger.completedJobs
        .filter(j => !j.commissionSettled && Number(j.commissionAmount || 0) > 0)
        .map(j => j.docId || j.bookingId)
    );

    const nextBookings = serviceBookings.map(b =>
      unsettledKeys.has(b.docId || b.bookingId)
        ? {
            ...b,
            commissionSettled: true,
            commissionSettledAt: nowIso,
            commissionSettledBy: 'Admin',
            updatedAt: nowIso,
          }
        : b
    );
    setServiceBookings(saveLocalServiceBookings(nextBookings));

    try {
      const batch = writeBatch(db);
      let hasRemoteWrites = false;
      for (const job of ledger.completedJobs) {
        if (!job.commissionSettled && Number(job.commissionAmount || 0) > 0 && job.docId) {
          batch.update(doc(db, 'service_bookings', job.docId), {
            commissionSettled: true,
            commissionSettledAt: nowIso,
            commissionSettledBy: 'Admin',
            updatedAt: nowIso,
          });
          hasRemoteWrites = true;
        }
      }
      if (hasRemoteWrites) {
        await batch.commit();
      }
    } catch (err) {
      console.warn('Admin commission settlement Firestore warning:', err);
    }

    const record: ServiceSettlementRecord = {
      id: `settle_${Date.now()}`,
      technicianId: techId,
      technicianName: techName,
      amount: ledger.unsettledCommissionDue,
      jobCount: ledger.unsettledJobCount,
      settledAt: nowIso,
      settledBy: 'Admin',
    };

    const nextHistory = [
      record,
      ...(paymentSettings.serviceSettlementHistory || []),
    ].slice(0, 50);

    try {
      await savePaymentSettingsDirect(
        prev => ({
          ...prev,
          serviceSettlementHistory: nextHistory,
        }),
        `✓ Settled ₹${record.amount} for ${techName} — Balance reset to ₹0!`
      );
    } finally {
      setSettlingTechId(null);
    }
  };

  const handleAddTechnician = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newTech.name.trim();
    const cleanPhone = newTech.phone.trim();
    if (!cleanName || cleanPhone.length < 8) {
      showToast('Enter technician name and valid phone number.', 'error');
      return;
    }
    const created: LocalTechnician = {
      id: `tech_${Date.now()}`,
      name: cleanName,
      phone: cleanPhone,
      specialty: newTech.specialty.trim() || 'General Repairs',
    };
    const nextTechs = [...technicians, created].slice(0, 30);
    setNewTech({ name: '', phone: '', specialty: '' });
    await savePaymentSettingsDirect(
      prev => ({ ...prev, localTechnicians: nextTechs }),
      '✓ Technician added to roster!'
    );
  };

  const handleRemoveTechnician = async (techId: string) => {
    const nextTechs = technicians.filter(t => t.id !== techId);
    await savePaymentSettingsDirect(
      prev => ({ ...prev, localTechnicians: nextTechs }),
      'Technician removed from roster.'
    );
  };

  return (
    <div className="space-y-3">
      {/* Top Banner & Visibility Control */}
      <div className="bg-white rounded-xl border border-gray-200 p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
        <div className="min-w-0">
          <h2 className="text-xs sm:text-sm font-extrabold text-gray-900">
            Local Services &amp; Repair Control
          </h2>
          <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">
            Manage repair/service rates, visiting charge, technician roster, active districts/places &amp; bookings.
          </p>
          <div className="pt-1 flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSubView('areas')}
              className="inline-flex items-center gap-1 text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-100 cursor-pointer"
            >
              <span>📍 Visible In:</span>
              <span>{summarizeServiceAreaScope(paymentSettings.servicesServiceScope)}</span>
              <span className="underline ml-0.5">Configure</span>
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const currentlyShown = isServicesSectionEnabled(paymentSettings);
              const nextVal = !currentlyShown;
              void savePaymentSettingsDirect(
                prev => ({
                  ...prev,
                  enableServicesTab: nextVal,
                  showServicesSection: nextVal,
                  servicesEnabled: nextVal,
                }),
                nextVal
                  ? '✓ Local Services & Repair Section is now SHOWN across Customer View!'
                  : '🚫 Local Services & Repair Section is now HIDDEN from Customer View.'
              );
            }}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold border cursor-pointer transition ${
              isServicesSectionEnabled(paymentSettings)
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                : 'bg-gray-100 text-gray-600 border-gray-300 hover:bg-gray-200'
            }`}
          >
            {isServicesSectionEnabled(paymentSettings)
              ? '✓ Services Section: SHOWN (ON)'
              : '✕ Services Section: HIDDEN (OFF)'}
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSubView('bookings')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
            subView === 'bookings'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
          }`}
        >
          Requests ({serviceBookings.length}
          {pendingBookingsCount > 0 ? ` · ${pendingBookingsCount} Pending` : ''})
        </button>
        <button
          type="button"
          onClick={() => setSubView('catalog')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
            subView === 'catalog'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
          }`}
        >
          Services &amp; Rates ({serviceItems.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('ledger')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition tabular-nums ${
            subView === 'ledger'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
          }`}
        >
          Ledger (
          {overallLedger.unsettledCommissionDue > 0
            ? `-₹${overallLedger.unsettledCommissionDue}`
            : '₹0'}
          )
        </button>
        <button
          type="button"
          onClick={() => setSubView('settings')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
            subView === 'settings'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
          }`}
        >
          Rates &amp; Techs ({visitingPreview.isFree ? 'FREE' : `₹${visitingPreview.fee}`})
        </button>
        <button
          type="button"
          onClick={() => setSubView('areas')}
          className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition ${
            subView === 'areas'
              ? 'bg-sky-600 text-white shadow-xs'
              : 'bg-white border border-gray-200 text-gray-700 hover:bg-sky-50'
          }`}
        >
          📍 Service Areas
        </button>
      </div>

      {/* SUBVIEW 1: SERVICE BOOKINGS */}
      {subView === 'bookings' && (
        <div className="space-y-3">
          <div className="bg-white rounded-xl border border-gray-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                ['all', 'pending', 'assigned', 'picked_up', 'on_the_way', 'completed', 'cancelled'] as const
              ).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                    statusFilter === st
                      ? 'bg-sky-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {st === 'all'
                    ? 'All'
                    : st === 'picked_up'
                      ? 'Picked Up'
                      : st === 'on_the_way'
                        ? 'On the Way'
                        : st.charAt(0).toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-semibold text-gray-500 tabular-nums">
              {filteredBookings.length} requests
            </span>
          </div>

          {filteredBookings.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-xs text-gray-500">
              No service bookings found for this filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {filteredBookings.map(bk => {
                const statusMeta = getServiceBookingStatusMeta(bk.status, false);
                return (
                  <div
                    key={bk.docId || bk.bookingId}
                    className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-extrabold text-gray-900 tabular-nums">
                          #{bk.bookingId} ·{' '}
                          <span className={statusMeta.toneClass}>{statusMeta.label}</span>
                        </p>
                        <p className="text-xs font-extrabold text-gray-900 mt-0.5 truncate">
                          {bk.customerName}
                        </p>
                        <p className="text-[11px] text-gray-600">
                          <a
                            href={`tel:${bk.phoneNumber}`}
                            className="text-sky-600 font-bold hover:underline tabular-nums"
                          >
                            {bk.phoneNumber}
                          </a>{' '}
                          · {new Date(bk.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                          ₹{bk.totalEstimate}
                        </p>
                        <p className="text-[10.5px] text-gray-500 tabular-nums">
                          Sub ₹{bk.subtotal} + Visit ₹{bk.visitingCharge}
                        </p>
                      </div>
                    </div>

                    <div className="bg-gray-50 rounded-lg p-2 text-[11px] space-y-0.5">
                      <p className="font-bold text-gray-900">{bk.servicesSummary}</p>
                      <p className="text-gray-600">
                        Address: {bk.address}
                        {bk.pincode ? ` (${bk.pincode})` : ''}
                      </p>
                      <p className="text-gray-600">
                        Preferred: {bk.preferredTime || 'Anytime Today'}
                      </p>
                      {bk.issueNotes && (
                        <p className="text-gray-700 font-medium">Notes: {bk.issueNotes}</p>
                      )}
                    </div>

                      {bk.status !== 'cancelled' && (
                        <PorterRouteCard
                          mode="service"
                          stage={
                            bk.status === 'completed'
                              ? 'completed'
                              : bk.status === 'on_the_way'
                                ? 'on_the_way'
                                : bk.status === 'picked_up'
                                  ? 'picked_up'
                                  : 'pending'
                          }
                          pickupLabel="Technician Hub Pickup"
                          pickupAddress={
                            bk.pickupLocation ||
                            paymentSettings.pickupAddress ||
                            paymentSettings.pickupName ||
                            'Amal Local Service Hub'
                          }
                          pickupLat={bk.pickupLat || paymentSettings.pickupLat}
                          pickupLng={bk.pickupLng || paymentSettings.pickupLng}
                          dropLabel="Customer Location"
                          dropAddress={bk.address}
                          dropPincode={bk.pincode}
                          dropLat={bk.customerLat}
                          dropLng={bk.customerLng}
                          partnerLat={bk.partnerLat}
                          partnerLng={bk.partnerLng}
                          pickedUpAt={bk.pickedUpAt}
                          lastTrackedAt={bk.lastTrackedAt}
                          compact
                        />
                      )}

                      {bk.status === 'completed' &&
                        (bk.workTotal != null || (bk.workItems && bk.workItems.length > 0)) && (
                          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2 text-[11px] space-y-0.5">
                            <div className="flex justify-between font-extrabold text-emerald-950 tabular-nums">
                              <span>Completed Work Billed</span>
                              <span>₹{bk.workTotal ?? bk.totalEstimate}</span>
                            </div>
                            {(bk.workItems || []).map(wi => (
                              <div key={wi.id} className="flex justify-between text-[10.5px] text-gray-700 tabular-nums">
                                <span>{wi.title}</span>
                                <span className="font-bold">₹{wi.amount}</span>
                              </div>
                            ))}
                            <div className="pt-0.5 border-t border-emerald-200 flex justify-between text-[10.5px] font-bold tabular-nums">
                              <span>Platform Commission</span>
                              <span
                                className={
                                  bk.commissionSettled
                                    ? 'text-emerald-700'
                                    : 'text-rose-700 font-extrabold'
                                }
                              >
                                {bk.commissionSettled
                                  ? `₹${bk.commissionAmount ?? 0} Settled ✓`
                                  : `-₹${bk.commissionAmount ?? 0} Due`}
                              </span>
                            </div>
                          </div>
                        )}

                      {/* Assign Technician */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <label className="font-bold text-gray-700">Tech:</label>
                        <select
                          value={bk.technicianId || ''}
                          onChange={e => {
                            const tech = technicians.find(t => t.id === e.target.value);
                            if (!tech) {
                              updateServiceBooking(
                                bk,
                                {
                                  technicianId: '',
                                  technicianName: '',
                                  technicianPhone: '',
                                },
                                'Technician unassigned.'
                              );
                            } else {
                              if (technicianHasActiveJob(serviceBookings, tech.id)) {
                                showToast(`Cannot assign: ${tech.name} has an active/incomplete job!`, 'error');
                                return;
                              }
                              if (technicianHasUnsettledCommission(serviceBookings, tech.id)) {
                                showToast(`Cannot assign: ${tech.name} has unsettled commission due (-₹)! Please settle first.`, 'error');
                                return;
                              }
                              updateServiceBooking(
                                bk,
                                {
                                  technicianId: tech.id,
                                  technicianName: tech.name,
                                  technicianPhone: tech.phone,
                                  status: bk.status === 'pending' ? 'assigned' : bk.status,
                                },
                                `Assigned to ${tech.name}`
                              );
                            }
                          }}
                          className="h-8 px-2 rounded-lg border border-gray-300 bg-white font-semibold"
                        >
                          <option value="">Unassigned</option>
                          {technicians.map(tech => (
                            <option key={tech.id} value={tech.id}>
                              {tech.name} ({tech.phone})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Status Buttons */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-gray-100">
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              { id: 'pending', label: 'Pending' },
                              { id: 'assigned', label: 'Assigned' },
                              { id: 'picked_up', label: 'Picked Up' },
                              { id: 'on_the_way', label: 'On the Way' },
                              { id: 'completed', label: 'Completed' },
                              { id: 'cancelled', label: 'Cancelled' },
                            ] as Array<{ id: ServiceBookingStatus; label: string }>
                          ).map(btn => (
                            <button
                              key={btn.id}
                              type="button"
                              onClick={() =>
                                updateServiceBooking(
                                  bk,
                                  {
                                    status: btn.id,
                                    ...(btn.id === 'picked_up'
                                      ? {
                                          trackingStage: 'picked_up',
                                          pickedUpAt: bk.pickedUpAt || new Date().toISOString(),
                                        }
                                      : btn.id === 'on_the_way'
                                        ? { trackingStage: 'on_the_way' }
                                        : btn.id === 'completed'
                                          ? { trackingStage: 'completed' }
                                          : {}),
                                  },
                                  `Status set to ${btn.label}`
                                )
                              }
                              className={`px-2 py-1 rounded text-[10.5px] font-bold cursor-pointer transition ${
                                bk.status === btn.id
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                              }`}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBooking(bk)}
                        className="px-2 py-1 rounded text-[10.5px] font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: SERVICES & RATES CATALOG */}
      {subView === 'catalog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          <form
            ref={formRef}
            onSubmit={handleSaveServiceItem}
            className="lg:col-span-5 bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-[11px] shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-1.5">
              <h3 className="text-xs font-extrabold text-gray-900">
                {editingId ? 'Edit Service & Rate' : 'Add Service Item'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetItemForm}
                  className="text-[11px] font-bold text-gray-500 hover:text-gray-900 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Name (English) *</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Fan / Switch Check"
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Malayalam Name</label>
                <input
                  type="text"
                  value={itemForm.malayalamName}
                  onChange={e => setItemForm(prev => ({ ...prev, malayalamName: e.target.value }))}
                  placeholder="ഉദാ: ഫാൻ പരിശോധന"
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Category</label>
                <select
                  value={itemForm.category}
                  onChange={e =>
                    setItemForm(prev => ({
                      ...prev,
                      category: e.target.value as ServiceCategory,
                    }))
                  }
                  className="w-full h-8 px-2 rounded-lg border border-gray-300 font-semibold bg-white"
                >
                  {SERVICE_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Rate (₹) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={itemForm.basePrice}
                  onChange={e => setItemForm(prev => ({ ...prev, basePrice: e.target.value }))}
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-extrabold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Duration</label>
                <input
                  type="text"
                  value={itemForm.estimatedDuration}
                  onChange={e =>
                    setItemForm(prev => ({ ...prev, estimatedDuration: e.target.value }))
                  }
                  placeholder="30-45m"
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Description (EN)</label>
                <textarea
                  rows={2}
                  value={itemForm.description}
                  onChange={e => setItemForm(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="What is included"
                  className="w-full p-2 rounded-lg border border-gray-300 font-semibold resize-none"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">Description (ML)</label>
                <textarea
                  rows={2}
                  value={itemForm.malayalamDescription}
                  onChange={e =>
                    setItemForm(prev => ({ ...prev, malayalamDescription: e.target.value }))
                  }
                  placeholder="സേവന വിവരങ്ങൾ"
                  className="w-full p-2 rounded-lg border border-gray-300 font-semibold resize-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-0.5">Photo URL (Optional)</label>
              <input
                type="url"
                value={itemForm.imageUrl}
                onChange={e => setItemForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                placeholder="https://example.com/service.jpg"
                className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
              />
            </div>

            <div className="flex items-center gap-3 pt-0.5">
              <label className="inline-flex items-center gap-1.5 font-bold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={itemForm.available}
                  onChange={e =>
                    setItemForm(prev => ({ ...prev, available: e.target.checked }))
                  }
                />
                <span>Available</span>
              </label>
              <label className="inline-flex items-center gap-1.5 font-bold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={itemForm.visible}
                  onChange={e => setItemForm(prev => ({ ...prev, visible: e.target.checked }))}
                />
                <span>Visible</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={savingItem}
              className="w-full h-9 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold cursor-pointer transition"
            >
              {savingItem
                ? 'Saving...'
                : editingId
                  ? 'Save Service Changes'
                  : 'Add Service Item'}
            </button>
          </form>

          {/* Service List */}
          <div className="lg:col-span-7 space-y-2">
            <div className="bg-white rounded-xl border border-gray-200 p-2 flex flex-wrap items-center justify-between gap-2">
              <input
                type="search"
                value={catalogSearch}
                onChange={e => setCatalogSearch(e.target.value)}
                placeholder="Search services..."
                className="flex-1 min-w-[160px] h-8 px-2.5 rounded-lg border border-gray-300 text-xs font-semibold"
              />
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="h-8 px-2.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 text-[11px] font-bold cursor-pointer"
              >
                Restore Starters
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {filteredServices.map(item => (
                <div
                  key={item.id}
                  className="bg-white rounded-xl border border-gray-200 p-2.5 flex items-start justify-between gap-2 shadow-2xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[10px] font-semibold text-gray-500 truncate">
                      {item.category} · {item.estimatedDuration || '30–45m'} ·{' '}
                      {item.visible !== false ? 'Visible' : 'Hidden'} ·{' '}
                      {item.available !== false ? 'Active' : 'Paused'}
                    </p>
                    <h4 className="text-xs font-extrabold text-gray-900 truncate">{item.name}</h4>
                    {item.malayalamName && (
                      <p className="text-[11px] text-gray-600 font-medium truncate">{item.malayalamName}</p>
                    )}
                    {item.description && (
                      <p className="text-[11px] text-gray-500 line-clamp-1">{item.description}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right space-y-1">
                    <p className="text-sm font-extrabold text-gray-900 tabular-nums">
                      ₹{item.basePrice}
                    </p>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleEditItem(item)}
                        className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 text-[10.5px] font-bold hover:bg-sky-100 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10.5px] font-bold hover:bg-rose-100 cursor-pointer"
                      >
                        Del
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 3: COMMISSION LEDGER & SETTLEMENTS */}
      {subView === 'ledger' && (
        <div className="space-y-3">
          {/* Overall Summary Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-white rounded-xl border border-gray-200 p-2.5">
              <p className="text-[10.5px] font-semibold text-gray-500 truncate">Total Work</p>
              <p className="text-base font-extrabold text-gray-900 mt-0.5 tabular-nums">
                ₹{overallLedger.totalWorkBilled}
              </p>
            </div>
            <div
              className={`rounded-xl border p-2.5 ${
                overallLedger.unsettledCommissionDue > 0
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <p
                className={`text-[10.5px] font-semibold truncate ${
                  overallLedger.unsettledCommissionDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                Pending Due
              </p>
              <p
                className={`text-base font-extrabold mt-0.5 tabular-nums ${
                  overallLedger.unsettledCommissionDue > 0 ? 'text-rose-700' : 'text-emerald-800'
                }`}
              >
                {overallLedger.unsettledCommissionDue > 0
                  ? `-₹${overallLedger.unsettledCommissionDue}`
                  : '₹0'}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-2.5">
              <p className="text-[10.5px] font-semibold text-gray-500 truncate">Settled</p>
              <p className="text-base font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                ₹{overallLedger.settledCommissionTotal}
              </p>
            </div>
          </div>

          {/* Per-Technician Ledger Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {technicians.map(tech => {
              const tLedger = computeTechnicianLedger(serviceBookings, tech.id);
              const isSettling = settlingTechId === tech.id;
              return (
                <div
                  key={tech.id}
                  className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold text-gray-900">
                        {tech.name}
                      </h3>
                      <p className="text-[11px] text-gray-500 tabular-nums">
                        {tech.phone} · {tLedger.completedJobs.length} jobs
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-semibold text-gray-500">Balance</p>
                      <p
                        className={`text-sm font-extrabold tabular-nums ${
                          tLedger.unsettledCommissionDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {tLedger.unsettledCommissionDue > 0
                          ? `-₹${tLedger.unsettledCommissionDue}`
                          : '₹0'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-gray-50 rounded-lg p-2 border border-gray-200 tabular-nums">
                    <div>
                      <p className="text-[10px] text-gray-500">Billed</p>
                      <p className="font-extrabold text-gray-900">₹{tLedger.totalWorkBilled}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-gray-500">Net Pay</p>
                      <p className="font-extrabold text-emerald-700">
                        ₹{tLedger.netTechnicianEarnings}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-gray-500">Settled</p>
                      <p className="font-extrabold text-gray-900">
                        ₹{tLedger.settledCommissionTotal}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-gray-500">
                      {tLedger.unsettledJobCount > 0
                        ? `${tLedger.unsettledJobCount} unsettled`
                        : 'All settled'}
                    </span>
                    <button
                      type="button"
                      disabled={tLedger.unsettledCommissionDue <= 0 || isSettling}
                      onClick={() => handleSettleTechnicianCommission(tech.id, tech.name)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                        tLedger.unsettledCommissionDue > 0
                          ? 'bg-slate-900 hover:bg-slate-800 text-white'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                      }`}
                    >
                      {isSettling
                        ? 'Settling...'
                        : tLedger.unsettledCommissionDue > 0
                          ? `Settle / Reset ₹0`
                          : '✓ Settled'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {overallLedger.unsettledCommissionDue > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-gray-900">
                  Bulk Settle All Completed Jobs
                </p>
                <p className="text-[11px] text-gray-500 tabular-nums">
                  Clears -₹{overallLedger.unsettledCommissionDue} across {overallLedger.unsettledJobCount} jobs.
                </p>
              </div>
              <button
                type="button"
                disabled={settlingTechId === 'all'}
                onClick={() => handleSettleTechnicianCommission('all', 'All Technicians')}
                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {settlingTechId === 'all' ? 'Settling...' : 'Mark All Settled'}
              </button>
            </div>
          )}

          {/* Recent Settlement History */}
          <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2">
            <h3 className="text-xs font-extrabold text-gray-900">Settlement History</h3>
            {(!paymentSettings.serviceSettlementHistory ||
              paymentSettings.serviceSettlementHistory.length === 0) ? (
              <p className="text-[11px] text-gray-500">
                No settlements recorded yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {paymentSettings.serviceSettlementHistory.map(rec => (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-gray-50 border border-gray-200 text-[11px] tabular-nums"
                  >
                    <div>
                      <p className="font-extrabold text-gray-900">{rec.technicianName}</p>
                      <p className="text-[10px] text-gray-500">
                        {rec.jobCount} jobs · {rec.settledBy || 'Admin'} ·{' '}
                        {new Date(rec.settledAt).toLocaleString()}
                      </p>
                    </div>
                    <span className="font-extrabold text-emerald-700">₹{rec.amount} Settled</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 4: VISITING CHARGE, COMMISSION & TECHNICIANS */}
      {subView === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
          {/* Visiting Charge, Commission & Hub Coords Config */}
          <form
            onSubmit={handleSaveVisitingSettings}
            className="bg-white rounded-xl border border-gray-200 p-3 space-y-2.5 text-[11px] shadow-xs"
          >
            <div>
              <h3 className="text-xs font-extrabold text-gray-900">
                Visiting Charge, Commission &amp; Hub Coords
              </h3>
              <p className="text-gray-500">
                Doorstep visiting fee, commission, and dispatch GPS.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVisitingMode('free')}
                className={`p-2 rounded-lg border text-left cursor-pointer transition ${
                  visitingMode === 'free'
                    ? 'border-sky-600 bg-sky-50 text-sky-950 font-extrabold'
                    : 'border-gray-200 text-gray-700'
                }`}
              >
                <p className="font-extrabold">Free Visiting (₹0)</p>
                <p className="text-[10px] opacity-75">Base rates only</p>
              </button>
              <button
                type="button"
                onClick={() => setVisitingMode('fixed')}
                className={`p-2 rounded-lg border text-left cursor-pointer transition ${
                  visitingMode === 'fixed'
                    ? 'border-sky-600 bg-sky-50 text-sky-950 font-extrabold'
                    : 'border-gray-200 text-gray-700'
                }`}
              >
                <p className="font-extrabold">Fixed Visiting Fee</p>
                <p className="text-[10px] opacity-75">Flat inspection fee</p>
              </button>
            </div>

            {visitingMode === 'fixed' && (
              <div>
                <label className="block font-bold text-gray-700 mb-0.5">
                  Visiting Fee (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={visitingFeeInput}
                  onChange={e => setVisitingFeeInput(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-extrabold tabular-nums"
                />
              </div>
            )}

            {/* Platform Commission Setting */}
            <div className="pt-2 border-t border-gray-100 space-y-1.5">
              <label className="block font-extrabold text-gray-900">
                Platform Commission
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCommissionType('percent')}
                  className={`h-8 px-2 rounded-lg border text-center cursor-pointer ${
                    commissionType === 'percent'
                      ? 'border-slate-900 bg-slate-900 text-white font-extrabold'
                      : 'border-gray-200 text-gray-700 font-bold'
                  }`}
                >
                  Percent (%)
                </button>
                <button
                  type="button"
                  onClick={() => setCommissionType('fixed')}
                  className={`h-8 px-2 rounded-lg border text-center cursor-pointer ${
                    commissionType === 'fixed'
                      ? 'border-slate-900 bg-slate-900 text-white font-extrabold'
                      : 'border-gray-200 text-gray-700 font-bold'
                  }`}
                >
                  Fixed (₹)
                </button>
                <input
                  type="number"
                  min={0}
                  max={commissionType === 'percent' ? 100 : 10000}
                  value={commissionValueInput}
                  onChange={e => setCommissionValueInput(e.target.value)}
                  className="h-8 px-2 rounded-lg border border-gray-300 font-extrabold tabular-nums text-center"
                />
              </div>
            </div>

            {/* Dispatch Hub Coordinates */}
            <div className="pt-2 border-t border-gray-100 space-y-1.5">
              <label className="block font-extrabold text-gray-900">
                Dispatch Hub GPS
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.0001"
                  value={pickupLatInput}
                  onChange={e => setPickupLatInput(e.target.value)}
                  placeholder="Lat"
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-bold tabular-nums"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={pickupLngInput}
                  onChange={e => setPickupLngInput(e.target.value)}
                  placeholder="Lng"
                  className="w-full h-8 px-2.5 rounded-lg border border-gray-300 font-bold tabular-nums"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full h-9 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </form>

          {/* Technicians Roster */}
          <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2.5 text-[11px] shadow-xs">
            <div>
              <h3 className="text-xs font-extrabold text-gray-900">Local Technician Roster</h3>
              <p className="text-gray-500">
                Assign incoming service requests from Admin.
              </p>
            </div>

            <form onSubmit={handleAddTechnician} className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  required
                  value={newTech.name}
                  onChange={e => setNewTech(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Technician Name"
                  className="h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
                />
                <input
                  type="tel"
                  required
                  value={newTech.phone}
                  onChange={e => setNewTech(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder="Phone Number"
                  className="h-8 px-2.5 rounded-lg border border-gray-300 font-semibold tabular-nums"
                />
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTech.specialty}
                  onChange={e => setNewTech(prev => ({ ...prev, specialty: e.target.value }))}
                  placeholder="Specialty (e.g. Electrical)"
                  className="flex-1 h-8 px-2.5 rounded-lg border border-gray-300 font-semibold"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold cursor-pointer shrink-0"
                >
                  + Add
                </button>
              </div>
            </form>

            <div className="space-y-1.5 pt-1.5 border-t border-gray-100">
              {technicians.map(tech => (
                <div
                  key={tech.id}
                  className="flex items-center justify-between gap-2 p-2 rounded-lg bg-gray-50 border border-gray-200"
                >
                  <div>
                    <p className="font-extrabold text-gray-900 text-xs">{tech.name}</p>
                    <p className="text-[10.5px] text-gray-600 tabular-nums">
                      {tech.phone} · {tech.specialty || 'General'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveTechnician(tech.id)}
                    className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10.5px] font-bold hover:bg-rose-100 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subView === 'areas' && (
        <AdminServiceAreaManager
          sectionTitle="Technician & Local Services"
          sectionSubtitle="Choose whether Technician / Local Services appear across ALL Kerala districts or only in selected districts & Google Maps places."
          accentColor="sky"
          scope={paymentSettings.servicesServiceScope}
          onSaveScope={async (nextScope, msg) => {
            await savePaymentSettingsDirect(
              prev => ({ ...prev, servicesServiceScope: nextScope }),
              msg
            );
          }}
          showToast={showToast}
        />
      )}
    </div>
  );
}
