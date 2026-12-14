import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db, mapServiceBookingFromDb } from '../firebase';
import { LanguageSelector, useLanguage } from '../context/LanguageContext';
import RolePortalSwitcher from './RolePortalSwitcher';
import PorterRouteCard from './PorterRouteCard';
import {
  COMMON_WORK_PRESETS,
  DEFAULT_LOCAL_TECHNICIANS,
  calculatePlatformCommission,
  computeTechnicianLedger,
  getLocalServiceBookings,
  getServiceBookingStatusMeta,
  mergeRemoteServiceBookings,
  saveLocalServiceBookings,
  technicianHasActiveJob,
  technicianHasUnsettledCommission,
  type LocalTechnician,
  type ServiceBooking,
  type ServiceBookingStatus,
  type ServiceSettlementRecord,
  type ServiceWorkItem,
} from '../utils/serviceStore';
import {
  DEFAULT_PAYMENT_SETTINGS,
  getPaymentSettings,
  isPaymentSettingsDirty,
  savePaymentSettingsSync,
  type StorePaymentSettings,
} from '../utils/storeSync';

export default function TechnicianPortal() {
  const { lang } = useLanguage();
  const isMl = lang === 'ml';

  const [bookings, setBookings] = useState<ServiceBooking[]>(() =>
    getLocalServiceBookings()
  );
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [selectedTechId, setSelectedTechId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ServiceBookingStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Work completion & itemized charges modal state
  const [completingBooking, setCompletingBooking] = useState<ServiceBooking | null>(null);
  const [workItemsDraft, setWorkItemsDraft] = useState<ServiceWorkItem[]>([]);
  const [customWorkTitle, setCustomWorkTitle] = useState('');
  const [customWorkAmount, setCustomWorkAmount] = useState('');
  const [savingCompletion, setSavingCompletion] = useState(false);
  const [settlingLedger, setSettlingLedger] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMl
      ? 'അമൽ ടെക്നീഷ്യൻ പോർട്ടൽ — ലൈവ് സർവീസ് ജോലികൾ'
      : 'Amal Technician Portal — Live Service Enquiries';
    return () => {
      document.title = prevTitle;
    };
  }, [isMl]);

  useEffect(() => {
    const syncLocal = () => {
      setBookings(getLocalServiceBookings());
      setPaymentSettings(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const unsubBookings = onSnapshot(
      collection(db, 'service_bookings'),
      snap => {
        const remote = snap.docs.map(d => mapServiceBookingFromDb(d.data(), d.id));
        setBookings(mergeRemoteServiceBookings(remote));
      },
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('Technician portal listener warning:', err);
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

  const technicians: LocalTechnician[] = useMemo(() => {
    return Array.isArray(paymentSettings.localTechnicians) &&
      paymentSettings.localTechnicians.length > 0
      ? paymentSettings.localTechnicians
      : DEFAULT_LOCAL_TECHNICIANS;
  }, [paymentSettings.localTechnicians]);

  const activeTechnician = useMemo(
    () => technicians.find(t => t.id === selectedTechId) || null,
    [technicians, selectedTechId]
  );

  const stats = useMemo(() => {
    const pending = bookings.filter(b => b.status === 'pending').length;
    const active = bookings.filter(
      b =>
        b.status === 'assigned' ||
        b.status === 'picked_up' ||
        b.status === 'on_the_way'
    ).length;
    const completed = bookings.filter(b => b.status === 'completed').length;
    return {
      total: bookings.length,
      pending,
      active,
      completed,
    };
  }, [bookings]);

  const techLedger = useMemo(
    () => computeTechnicianLedger(bookings, selectedTechId),
    [bookings, selectedTechId]
  );

  const modalWorkTotal = useMemo(
    () => workItemsDraft.reduce((sum, item) => sum + Math.max(0, Number(item.amount || 0)), 0),
    [workItemsDraft]
  );

  const modalCommissionPreview = useMemo(
    () => calculatePlatformCommission(modalWorkTotal, paymentSettings),
    [modalWorkTotal, paymentSettings]
  );

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter(bk => {
      if (statusFilter !== 'all' && bk.status !== statusFilter) return false;
      if (selectedTechId !== 'all') {
        // Show jobs assigned to selected technician OR unassigned pending jobs ready to claim
        const matchesTech = bk.technicianId === selectedTechId;
        const isOpenPending = bk.status === 'pending' && !bk.technicianId;
        if (!matchesTech && !isOpenPending) return false;
      }
      if (!q) return true;
      return (
        bk.bookingId.toLowerCase().includes(q) ||
        bk.customerName.toLowerCase().includes(q) ||
        bk.phoneNumber.toLowerCase().includes(q) ||
        bk.address.toLowerCase().includes(q) ||
        bk.servicesSummary.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, selectedTechId, searchQuery]);

  const showNotice = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(prev => (prev === msg ? '' : prev)), 3500);
  };

  const handleStatusUpdate = async (
    booking: ServiceBooking,
    nextStatus: ServiceBookingStatus
  ) => {
    const key = booking.docId || booking.bookingId;
    setUpdatingId(key);

    const assignedTech =
      activeTechnician ||
      (booking.technicianId
        ? {
            id: booking.technicianId,
            name: booking.technicianName || '',
            phone: booking.technicianPhone || '',
          }
        : technicians[0] || null);

    const nowIso = new Date().toISOString();
    const pLat = Number(booking.pickupLat || paymentSettings.pickupLat || 11.2588);
    const pLng = Number(booking.pickupLng || paymentSettings.pickupLng || 75.7804);
    const dLat = Number(booking.customerLat || 11.2715);
    const dLng = Number(booking.customerLng || 75.7928);

    const patch: Partial<ServiceBooking> = {
      status: nextStatus,
      updatedAt: nowIso,
    };

    if (nextStatus === 'assigned' && assignedTech) {
      if (technicianHasActiveJob(bookings, assignedTech.id)) {
        showNotice(`Cannot accept: You have an active incomplete job! Complete it first.`);
        setUpdatingId(null);
        return;
      }
      if (technicianHasUnsettledCommission(bookings, assignedTech.id)) {
        showNotice(`Cannot accept new jobs: Unsettled commission due! Please clear/settle first.`);
        setUpdatingId(null);
        return;
      }
    }

    if (nextStatus === 'picked_up') {
      patch.trackingStage = 'picked_up';
      patch.pickedUpAt = booking.pickedUpAt || nowIso;
      patch.pickupLocation =
        booking.pickupLocation ||
        paymentSettings.pickupAddress ||
        paymentSettings.pickupName ||
        'Amal Local Service Hub';
      patch.pickupLat = pLat;
      patch.pickupLng = pLng;
      patch.customerLat = dLat;
      patch.customerLng = dLng;
      patch.partnerLat = Number((pLat + (dLat - pLat) * 0.3).toFixed(5));
      patch.partnerLng = Number((pLng + (dLng - pLng) * 0.3).toFixed(5));
      patch.lastTrackedAt = nowIso;
    } else if (nextStatus === 'on_the_way') {
      patch.trackingStage = 'on_the_way';
      patch.pickedUpAt = booking.pickedUpAt || nowIso;
      patch.pickupLat = pLat;
      patch.pickupLng = pLng;
      patch.customerLat = dLat;
      patch.customerLng = dLng;
      patch.partnerLat = Number((pLat + (dLat - pLat) * 0.72).toFixed(5));
      patch.partnerLng = Number((pLng + (dLng - pLng) * 0.72).toFixed(5));
      patch.lastTrackedAt = nowIso;
    } else if (nextStatus === 'completed') {
      patch.trackingStage = 'completed';
      patch.partnerLat = dLat;
      patch.partnerLng = dLng;
      patch.lastTrackedAt = nowIso;
    }

    if (
      (nextStatus === 'assigned' ||
        nextStatus === 'picked_up' ||
        nextStatus === 'on_the_way' ||
        nextStatus === 'completed') &&
      !booking.technicianName &&
      assignedTech
    ) {
      patch.technicianId = assignedTech.id;
      patch.technicianName = assignedTech.name;
      patch.technicianPhone = assignedTech.phone;
    }

    const updatedBooking: ServiceBooking = { ...booking, ...patch };
    const nextList = bookings.map(b =>
      (b.docId || b.bookingId) === key ? updatedBooking : b
    );
    setBookings(saveLocalServiceBookings(nextList));

    const statusLabel = getServiceBookingStatusMeta(nextStatus, isMl).label;

    if (booking.docId && booking.docId !== booking.bookingId) {
      try {
        await updateDoc(doc(db, 'service_bookings', booking.docId), patch);
        showNotice(`#${booking.bookingId} · ${statusLabel}`);
      } catch (err) {
        console.warn('Technician portal status update warning:', err);
        showNotice(`#${booking.bookingId} updated locally`);
      } finally {
        setUpdatingId(null);
      }
    } else {
      showNotice(`#${booking.bookingId} · ${statusLabel}`);
      setUpdatingId(null);
    }
  };

  const handleSimulateTechGps = async (booking: ServiceBooking) => {
    const key = booking.docId || booking.bookingId;
    setUpdatingId(key);

    const pLat = Number(booking.pickupLat || paymentSettings.pickupLat || 11.2588);
    const pLng = Number(booking.pickupLng || paymentSettings.pickupLng || 75.7804);
    const dLat = Number(booking.customerLat || 11.2715);
    const dLng = Number(booking.customerLng || 75.7928);
    const curLat = Number(booking.partnerLat || pLat);
    const curLng = Number(booking.partnerLng || pLng);

    const commitGps = async (nextLat: number, nextLng: number) => {
      const nowIso = new Date().toISOString();
      const patch: Partial<ServiceBooking> = {
        partnerLat: Number(nextLat.toFixed(5)),
        partnerLng: Number(nextLng.toFixed(5)),
        lastTrackedAt: nowIso,
        updatedAt: nowIso,
      };
      const nextList = bookings.map(b =>
        (b.docId || b.bookingId) === key ? { ...b, ...patch } : b
      );
      setBookings(saveLocalServiceBookings(nextList));
      if (booking.docId && booking.docId !== booking.bookingId) {
        try {
          await updateDoc(doc(db, 'service_bookings', booking.docId), patch);
        } catch {
          // local fallback ok
        }
      }
      showNotice(`GPS updated for #${booking.bookingId}`);
      setUpdatingId(null);
    };

    const nextStepLat = curLat + (dLat - curLat) * 0.45;
    const nextStepLng = curLng + (dLng - curLng) * 0.45;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        pos => {
          void commitGps(pos.coords.latitude, pos.coords.longitude);
        },
        () => {
          void commitGps(nextStepLat, nextStepLng);
        },
        { enableHighAccuracy: true, timeout: 4000 }
      );
    } else {
      await commitGps(nextStepLat, nextStepLng);
    }
  };

  const openCompleteWorkModal = (booking: ServiceBooking) => {
    setCompletingBooking(booking);
    if (Array.isArray(booking.workItems) && booking.workItems.length > 0) {
      setWorkItemsDraft(booking.workItems);
    } else {
      const seeded: ServiceWorkItem[] = (booking.services || []).map((srv, idx) => ({
        id: `wi_${idx}_${Date.now()}`,
        title: `${srv.name}${srv.quantity > 1 ? ` × ${srv.quantity}` : ''}`,
        amount: Math.max(0, Number(srv.lineTotal || srv.basePrice || 0)),
      }));
      if (Number(booking.visitingCharge || 0) > 0) {
        seeded.push({
          id: `wi_visit_${Date.now()}`,
          title: 'Visiting / Inspection Charge',
          amount: Number(booking.visitingCharge),
        });
      }
      setWorkItemsDraft(
        seeded.length > 0
          ? seeded
          : [{ id: `wi_${Date.now()}`, title: 'General Service & Inspection', amount: 150 }]
      );
    }
    setCustomWorkTitle('');
    setCustomWorkAmount('');
  };

  const handleAddPresetWorkItem = (title: string, amount: number) => {
    setWorkItemsDraft(prev => [
      ...prev,
      { id: `wi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title, amount },
    ]);
  };

  const handleAddCustomWorkItem = (e: React.FormEvent) => {
    e.preventDefault();
    const title = customWorkTitle.trim();
    const amt = Math.max(0, Math.round(Number(customWorkAmount) || 0));
    if (!title) return;
    setWorkItemsDraft(prev => [
      ...prev,
      { id: `wi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title, amount: amt },
    ]);
    setCustomWorkTitle('');
    setCustomWorkAmount('');
  };

  const handleSubmitWorkCompletion = async () => {
    if (!completingBooking || workItemsDraft.length === 0 || savingCompletion) return;
    setSavingCompletion(true);

    const key = completingBooking.docId || completingBooking.bookingId;
    const nowIso = new Date().toISOString();
    const cleanItems = workItemsDraft
      .filter(it => it.title.trim())
      .map(it => ({
        id: it.id,
        title: it.title.trim().slice(0, 120),
        amount: Math.max(0, Math.round(Number(it.amount) || 0)),
      }));

    const workTotal = cleanItems.reduce((sum, it) => sum + it.amount, 0);
    const commCalc = calculatePlatformCommission(workTotal, paymentSettings);

    const assignedTech =
      activeTechnician ||
      (completingBooking.technicianId
        ? {
            id: completingBooking.technicianId,
            name: completingBooking.technicianName || '',
            phone: completingBooking.technicianPhone || '',
          }
        : technicians[0] || null);

    const dLat = Number(completingBooking.customerLat || 11.2715);
    const dLng = Number(completingBooking.customerLng || 75.7928);

    const patch: Partial<ServiceBooking> = {
      status: 'completed',
      trackingStage: 'completed',
      workItems: cleanItems,
      workTotal,
      commissionAmount: commCalc.commission,
      commissionSettled: false,
      workCompletedAt: nowIso,
      partnerLat: dLat,
      partnerLng: dLng,
      lastTrackedAt: nowIso,
      updatedAt: nowIso,
      ...(assignedTech && !completingBooking.technicianName
        ? {
            technicianId: assignedTech.id,
            technicianName: assignedTech.name,
            technicianPhone: assignedTech.phone,
          }
        : {}),
    };

    const nextList = bookings.map(b =>
      (b.docId || b.bookingId) === key ? { ...b, ...patch } : b
    );
    setBookings(saveLocalServiceBookings(nextList));

    if (completingBooking.docId && completingBooking.docId !== completingBooking.bookingId) {
      try {
        await updateDoc(doc(db, 'service_bookings', completingBooking.docId), patch);
      } catch (err) {
        console.warn('Complete job Firestore warning:', err);
      }
    }

    showNotice(
      `#${completingBooking.bookingId} Completed · Work ₹${workTotal} · Commission ₹${commCalc.commission}`
    );
    setSavingCompletion(false);
    setCompletingBooking(null);
  };

  const handleSettleOwnCommission = async () => {
    if (techLedger.unsettledCommissionDue <= 0 || settlingLedger) return;
    setSettlingLedger(true);

    const nowIso = new Date().toISOString();
    const unsettledIds = new Set(
      techLedger.completedJobs
        .filter(j => !j.commissionSettled && Number(j.commissionAmount || 0) > 0)
        .map(j => j.docId || j.bookingId)
    );

    const nextList = bookings.map(b =>
      unsettledIds.has(b.docId || b.bookingId)
        ? {
            ...b,
            commissionSettled: true,
            commissionSettledAt: nowIso,
            commissionSettledBy: activeTechnician?.name || 'Technician Portal',
            updatedAt: nowIso,
          }
        : b
    );
    setBookings(saveLocalServiceBookings(nextList));

    try {
      const batch = writeBatch(db);
      let hasRemoteWrites = false;
      for (const job of techLedger.completedJobs) {
        if (!job.commissionSettled && Number(job.commissionAmount || 0) > 0 && job.docId) {
          batch.update(doc(db, 'service_bookings', job.docId), {
            commissionSettled: true,
            commissionSettledAt: nowIso,
            commissionSettledBy: activeTechnician?.name || 'Technician Portal',
            updatedAt: nowIso,
          });
          hasRemoteWrites = true;
        }
      }
      if (hasRemoteWrites) {
        await batch.commit();
      }
    } catch (err) {
      console.warn('Batch settle commission warning:', err);
    }

    const record: ServiceSettlementRecord = {
      id: `settle_${Date.now()}`,
      technicianId: activeTechnician?.id || 'all',
      technicianName: activeTechnician?.name || 'All Technicians',
      amount: techLedger.unsettledCommissionDue,
      jobCount: techLedger.unsettledJobCount,
      settledAt: nowIso,
      settledBy: activeTechnician?.name || 'Technician Portal',
    };
    const nextHistory = [record, ...(paymentSettings.serviceSettlementHistory || [])].slice(0, 50);
    const nextSettings = savePaymentSettingsSync({
      ...DEFAULT_PAYMENT_SETTINGS,
      ...paymentSettings,
      serviceSettlementHistory: nextHistory,
    });
    setPaymentSettings(nextSettings);
    try {
      await setDoc(
        doc(db, 'settings', 'payment'),
        { serviceSettlementHistory: nextHistory, updatedAt: nowIso },
        { merge: true }
      );
    } catch {
      // local fallback ok
    }

    showNotice(`Commission settled (₹${record.amount}) · Balance reset to ₹0`);
    setSettlingLedger(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16">
      {/* Portal Top Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-base sm:text-xl font-extrabold tracking-tight truncate">
              {isMl ? 'അമൽ ടെക്നീഷ്യൻ പോർട്ടൽ' : 'Amal Technician Portal'}
            </h1>
            <p className="text-xs text-slate-400 truncate">
              {isMl
                ? 'തത്സമയ സർവീസ് ബുക്കിംഗുകൾ, കസ്റ്റമർ വിലാസം & ജോലി സ്റ്റാറ്റസ്'
                : 'Live service enquiries, repair notes, and on-site job status'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Active Technician"
              value={selectedTechId}
              onChange={e => setSelectedTechId(e.target.value)}
              className="h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white"
            >
              <option value="all">
                {isMl ? 'എല്ലാ ടെക്നീഷ്യൻമാരും' : 'All Technicians'}
              </option>
              {technicians.map(tech => (
                <option key={tech.id} value={tech.id}>
                  {tech.name}
                </option>
              ))}
            </select>
            <LanguageSelector compact />
          </div>
        </div>
      </header>

      <RolePortalSwitcher activeRole="technician" isMl={isMl} variant="portal" />

      {toastMsg && (
        <div className="fixed top-16 right-4 z-50 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-xl text-xs font-extrabold">
          ✓ {toastMsg}
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* New Pending Enquiry Alert Strip */}
        {stats.pending > 0 && (
          <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm font-bold">
              {isMl
                ? `പുതിയ സർവീസ് അഭ്യർത്ഥനകൾ: ${stats.pending} എണ്ണം സ്വീകരിക്കാൻ തയ്യാറാണ്`
                : `${stats.pending} new service ${stats.pending === 1 ? 'enquiry' : 'enquiries'} awaiting technician acceptance`}
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className="h-8 px-3 rounded-lg bg-amber-900 text-white text-xs font-extrabold cursor-pointer"
            >
              {isMl ? 'പുതിയവ കാണുക' : 'View Pending'}
            </button>
          </div>
        )}

        {/* KPI Bar */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-slate-500">
              {isMl ? 'ആകെ ജോലികൾ' : 'Total Enquiries'}
            </p>
            <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
              {stats.total}
            </p>
          </div>
          <div className="bg-white border border-amber-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-amber-700">
              {isMl ? 'പുതിയ ബുക്കിംഗുകൾ' : 'Pending'}
            </p>
            <p className="text-2xl font-extrabold text-amber-900 mt-1 tabular-nums">
              {stats.pending}
            </p>
          </div>
          <div className="bg-white border border-sky-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-sky-700">
              {isMl ? 'നടക്കുന്നവ' : 'Active / On the Way'}
            </p>
            <p className="text-2xl font-extrabold text-sky-900 mt-1 tabular-nums">
              {stats.active}
            </p>
          </div>
          <div className="bg-white border border-emerald-200 rounded-2xl p-4">
            <p className="text-xs font-semibold text-emerald-700">
              {isMl ? 'പൂർത്തിയായവ' : 'Completed'}
            </p>
            <p className="text-2xl font-extrabold text-emerald-900 mt-1 tabular-nums">
              {stats.completed}
            </p>
          </div>
        </section>

        {/* Technician Commission Ledger Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                {isMl
                  ? 'കമ്മീഷൻ ലെഡ്ജറും കണക്കുകളും'
                  : 'Technician Work & Platform Commission Ledger'}
              </h2>
              <p className="text-xs text-slate-500">
                {activeTechnician
                  ? `${activeTechnician.name} · ${
                      paymentSettings.serviceCommissionType === 'fixed'
                        ? `₹${paymentSettings.serviceCommissionValue ?? 50} Flat Commission / Job`
                        : `${paymentSettings.serviceCommissionValue ?? 10}% Platform Commission`
                    }`
                  : isMl
                    ? 'എല്ലാ ടെക്നീഷ്യൻമാരുടെയും കണക്ക്'
                    : `All Technicians · ${
                        paymentSettings.serviceCommissionType === 'fixed'
                          ? `₹${paymentSettings.serviceCommissionValue ?? 50} Flat / Job`
                          : `${paymentSettings.serviceCommissionValue ?? 10}% Platform Commission`
                      }`}
              </p>
            </div>

            {techLedger.unsettledCommissionDue > 0 ? (
              <button
                type="button"
                disabled={settlingLedger}
                onClick={handleSettleOwnCommission}
                className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                {settlingLedger
                  ? isMl
                    ? 'സെറ്റിൽ ചെയ്യുന്നു...'
                    : 'Settling...'
                  : isMl
                    ? `കമ്മീഷൻ തീർപ്പാക്കുക (₹${techLedger.unsettledCommissionDue})`
                    : `Pay / Settle Commission (₹${techLedger.unsettledCommissionDue})`}
              </button>
            ) : (
              <span className="text-xs font-extrabold text-emerald-700">
                {isMl ? '✓ ബാക്കി തുക ₹0 (Settled)' : '✓ Commission Balance ₹0 (Settled)'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500">
                {isMl ? 'പൂർത്തിയാക്കിയ ജോലികൾ' : 'Completed Work Total'}
              </p>
              <p className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                ₹{techLedger.totalWorkBilled}
              </p>
            </div>
            <div className="bg-emerald-50/70 rounded-xl p-3 border border-emerald-200">
              <p className="text-[11px] font-semibold text-emerald-800">
                {isMl ? 'ടെക്നീഷ്യൻ വരുമാനം' : 'Technician Net Pay'}
              </p>
              <p className="text-lg font-extrabold text-emerald-900 tabular-nums mt-0.5">
                ₹{techLedger.netTechnicianEarnings}
              </p>
            </div>
            <div
              className={`rounded-xl p-3 border ${
                techLedger.unsettledCommissionDue > 0
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <p
                className={`text-[11px] font-semibold ${
                  techLedger.unsettledCommissionDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {isMl ? 'അടയ്ക്കാനുള്ള കമ്മീഷൻ' : 'Pending Commission Due'}
              </p>
              <p
                className={`text-lg font-extrabold tabular-nums mt-0.5 ${
                  techLedger.unsettledCommissionDue > 0 ? 'text-rose-700' : 'text-emerald-800'
                }`}
              >
                {techLedger.unsettledCommissionDue > 0
                  ? `-₹${techLedger.unsettledCommissionDue}`
                  : '₹0'}
              </p>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
              <p className="text-[11px] font-semibold text-slate-500">
                {isMl ? 'സെറ്റിൽ ചെയ്തത്' : 'Settled Commission'}
              </p>
              <p className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
                ₹{techLedger.settledCommissionTotal}
              </p>
            </div>
          </div>
        </section>

        {/* Filters */}
        <section className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All', ml: 'എല്ലാം' },
                { id: 'pending', label: 'Pending', ml: 'പുതിയവ' },
                { id: 'assigned', label: 'Accepted', ml: 'സ്വീകരിച്ചവ' },
                { id: 'picked_up', label: 'Picked Up', ml: 'പിക്കപ്പ്' },
                { id: 'on_the_way', label: 'On the Way', ml: 'യാത്രയിലാണ്' },
                { id: 'completed', label: 'Completed', ml: 'പൂർത്തിയായി' },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                  statusFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {isMl ? tab.ml : tab.label}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={
              isMl
                ? 'പേര്, ഫോൺ, ബുക്കിംഗ് നമ്പർ, സ്ഥലം തിരയുക...'
                : 'Search customer, phone, booking #, or address...'
            }
            className="h-9 w-full md:w-72 px-3 rounded-xl border border-slate-300 text-xs font-semibold outline-none focus:ring-2 focus:ring-sky-500"
          />
        </section>

        {/* Job Cards */}
        {filteredBookings.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
            <p className="text-sm font-extrabold text-slate-900">
              {isMl ? 'നിലവിൽ സർവീസ് ജോലികളൊന്നുമില്ല' : 'No service enquiries match this view'}
            </p>
            <p className="text-xs text-slate-500">
              {isMl
                ? 'കസ്റ്റമർ ലോക്കൽ സർവീസ് ബുക്ക് ചെയ്യുമ്പോൾ ഉടൻ ഇവിടെ ലൈവായി കാണാം.'
                : 'Any booking placed on Local Services & Repair will appear here automatically in real time.'}
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredBookings.map(bk => {
              const key = bk.docId || bk.bookingId;
              const statusMeta = getServiceBookingStatusMeta(bk.status, isMl);
              const busy = updatingId === key;

              return (
                <article
                  key={key}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-500 tabular-nums">
                        <span className="text-slate-900 font-extrabold">#{bk.bookingId}</span>
                        <span aria-hidden="true">·</span>
                        <span className={statusMeta.toneClass}>{statusMeta.label}</span>
                      </div>
                      <h2 className="text-base font-extrabold text-slate-900 mt-1 truncate">
                        {bk.customerName}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {new Date(bk.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                        ₹{bk.totalEstimate}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {isMl ? 'എസ്റ്റിമേറ്റ്' : 'Estimate'} (Sub ₹{bk.subtotal} + Visit ₹
                        {bk.visitingCharge})
                      </p>
                    </div>
                  </div>

                  {/* Porter Stage 1 (Pickup / Hub) -> Stage 2 (Customer Location + Live GPS) */}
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
                      pickupLabel={isMl ? 'ടെക്നീഷ്യൻ ഹബ് പിക്കപ്പ്' : 'Hub / Parts Pickup'}
                      pickupAddress={
                        bk.pickupLocation ||
                        paymentSettings.pickupAddress ||
                        paymentSettings.pickupName ||
                        'Amal Local Service Hub'
                      }
                      pickupLat={bk.pickupLat || paymentSettings.pickupLat}
                      pickupLng={bk.pickupLng || paymentSettings.pickupLng}
                      dropLabel={isMl ? 'കസ്റ്റമർ സ്ഥലം' : 'Customer Service Location'}
                      dropAddress={bk.address}
                      dropPincode={bk.pincode}
                      dropLat={bk.customerLat}
                      dropLng={bk.customerLng}
                      partnerLat={bk.partnerLat}
                      partnerLng={bk.partnerLng}
                      pickedUpAt={bk.pickedUpAt}
                      lastTrackedAt={bk.lastTrackedAt}
                      isMl={isMl}
                      interactive
                      busy={busy}
                      onMarkPickedUp={() => handleStatusUpdate(bk, 'picked_up')}
                      onSimulateGps={() => handleSimulateTechGps(bk)}
                    />
                  )}

                  {/* Customer Contact & Requested Services */}
                  <div className="bg-slate-50 rounded-xl p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900">
                        {isMl ? 'ആവശ്യപ്പെട്ട സർവീസുകൾ' : 'Requested Services'}:{' '}
                        {bk.servicesSummary}
                      </span>
                      <a
                        href={`tel:${bk.phoneNumber}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold tabular-nums shrink-0"
                      >
                        Call {bk.phoneNumber}
                      </a>
                    </div>

                    <div className="pt-2 border-t border-slate-200 space-y-1">
                      <p className="text-slate-600">
                        {isMl ? 'സമയം' : 'Preferred Time'}:{' '}
                        <span className="font-semibold text-slate-800">
                          {bk.preferredTime || 'Anytime Today'}
                        </span>
                      </p>
                      {bk.issueNotes && (
                        <p className="text-slate-700">
                          {isMl ? 'കുറിപ്പ്' : 'Issue Notes'}:{' '}
                          <span className="font-semibold">{bk.issueNotes}</span>
                        </p>
                      )}
                      {bk.technicianName && (
                        <p className="text-sky-700 font-bold">
                          {isMl ? 'ടെക്നീഷ്യൻ' : 'Assigned Technician'}: {bk.technicianName} (
                          {bk.technicianPhone})
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Completed Work Charges & Commission Breakdown */}
                  {bk.status === 'completed' && (bk.workTotal != null || (bk.workItems && bk.workItems.length > 0)) && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between font-extrabold text-emerald-950">
                        <span>{isMl ? 'ചെയ്ത ജോലികളുടെ തുക' : 'Entered Work Charges'}</span>
                        <span className="tabular-nums">₹{bk.workTotal ?? bk.totalEstimate}</span>
                      </div>
                      {(bk.workItems || []).map(wi => (
                        <div key={wi.id} className="flex justify-between text-[11px] text-slate-700 tabular-nums">
                          <span>{wi.title}</span>
                          <span className="font-bold">₹{wi.amount}</span>
                        </div>
                      ))}
                      <div className="pt-1.5 border-t border-emerald-200 flex items-center justify-between text-[11px] font-bold tabular-nums">
                        <span className="text-slate-600">
                          {isMl ? 'പ്ലാറ്റ്‌ഫോം കമ്മീഷൻ:' : 'Platform Commission:'}
                        </span>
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

                  {/* Direct 1-Tap Technician Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy || bk.status === 'assigned'}
                      onClick={() => handleStatusUpdate(bk, 'assigned')}
                      className={`h-9 px-3 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        bk.status === 'assigned'
                          ? 'bg-sky-600 text-white'
                          : 'bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200'
                      }`}
                    >
                      {isMl ? 'സ്വീകരിക്കുക' : 'Accept'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || bk.status === 'picked_up'}
                      onClick={() => handleStatusUpdate(bk, 'picked_up')}
                      className={`h-9 px-3 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        bk.status === 'picked_up'
                          ? 'bg-cyan-600 text-white'
                          : 'bg-cyan-50 text-cyan-800 hover:bg-cyan-100 border border-cyan-200'
                      }`}
                    >
                      {isMl ? 'പിക്കപ്പ്' : 'Picked Up'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || bk.status === 'on_the_way'}
                      onClick={() => handleStatusUpdate(bk, 'on_the_way')}
                      className={`h-9 px-3 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        bk.status === 'on_the_way'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200'
                      }`}
                    >
                      {isMl ? 'യാത്രയിലാണ്' : 'On the Way'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openCompleteWorkModal(bk)}
                      className={`h-9 px-3 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                        bk.status === 'completed'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                      }`}
                    >
                      {bk.status === 'completed'
                        ? isMl
                          ? 'ബിൽ തിരുത്തുക'
                          : 'Edit Work Bill'
                        : isMl
                          ? 'ജോലി പൂർത്തിയാക്കി ബിൽ നൽകുക'
                          : 'Complete & Enter Work'}
                    </button>
                    {bk.status !== 'cancelled' && bk.status !== 'completed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatusUpdate(bk, 'cancelled')}
                        className="h-9 px-3 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 cursor-pointer ml-auto"
                      >
                        {isMl ? 'റദ്ദാക്കുക' : 'Cancel'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {/* Complete Job & Enter Work Charges Modal */}
      {completingBooking && (
        <div
          className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Complete Job and Enter Work Charges"
        >
          <div className="bg-white text-slate-900 border border-slate-200 w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-base font-extrabold">
                  {isMl ? 'ജോലി പൂർത്തിയാക്കി വർക്ക് ചാർജ് നൽകുക' : 'Complete Job & Enter Work Charges'}
                </h2>
                <p className="text-xs text-slate-500">
                  #{completingBooking.bookingId} · {completingBooking.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompletingBooking(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Quick Presets */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-600">
                {isMl ? 'വേഗത്തിൽ ചേർക്കാവുന്ന ജോലികൾ:' : 'Quick Work Presets:'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_WORK_PRESETS.map(preset => (
                  <button
                    key={preset.title}
                    type="button"
                    onClick={() => handleAddPresetWorkItem(preset.title, preset.defaultAmount)}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-[11px] font-bold cursor-pointer tabular-nums"
                  >
                    + {preset.title} (₹{preset.defaultAmount})
                  </button>
                ))}
              </div>
            </div>

            {/* Work Items Draft List */}
            <div className="space-y-2">
              {workItemsDraft.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <input
                    type="text"
                    value={item.title}
                    onChange={e =>
                      setWorkItemsDraft(prev =>
                        prev.map((w, i) => (i === idx ? { ...w, title: e.target.value } : w))
                      )
                    }
                    className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  />
                  <input
                    type="number"
                    min={0}
                    value={item.amount}
                    onChange={e =>
                      setWorkItemsDraft(prev =>
                        prev.map((w, i) =>
                          i === idx ? { ...w, amount: Math.max(0, Number(e.target.value) || 0) } : w
                        )
                      )
                    }
                    className="w-24 h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-extrabold tabular-nums text-right"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setWorkItemsDraft(prev => prev.filter((_, i) => i !== idx))
                    }
                    aria-label="Remove item"
                    className="w-8 h-9 rounded-lg text-rose-600 hover:bg-rose-50 font-bold text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            {/* Custom Work Item Add */}
            <form onSubmit={handleAddCustomWorkItem} className="flex gap-2">
              <input
                type="text"
                value={customWorkTitle}
                onChange={e => setCustomWorkTitle(e.target.value)}
                placeholder={isMl ? 'ജോലി (ഉദാ: പുതിയ വയറിംഗ്)' : 'Work description (e.g. Fan Regulator)'}
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold"
              />
              <input
                type="number"
                min={0}
                value={customWorkAmount}
                onChange={e => setCustomWorkAmount(e.target.value)}
                placeholder="₹ Amount"
                className="w-24 h-9 px-3 rounded-lg border border-slate-300 text-xs font-extrabold tabular-nums"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                + Add
              </button>
            </form>

            {/* Auto Commission Summary */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between font-bold">
                <span>{isMl ? 'ആകെ വർക്ക് തുക' : 'Total Work Amount'}</span>
                <span className="text-slate-900">₹{modalWorkTotal}</span>
              </div>
              <div className="flex justify-between text-rose-700 font-bold">
                <span>
                  {isMl ? 'പ്ലാറ്റ്‌ഫോം കമ്മീഷൻ' : 'Platform Commission'} ({modalCommissionPreview.ruleLabel})
                </span>
                <span>-₹{modalCommissionPreview.commission}</span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-emerald-700 pt-1.5 border-t border-slate-200">
                <span>{isMl ? 'ടെക്നീഷ്യൻ നെറ്റ് പേ' : 'Technician Net Pay'}</span>
                <span>₹{modalCommissionPreview.netTechnician}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={savingCompletion || workItemsDraft.length === 0}
              onClick={handleSubmitWorkCompletion}
              className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer"
            >
              {savingCompletion
                ? isMl
                  ? 'സേവ് ചെയ്യുന്നു...'
                  : 'Saving Completion...'
                : isMl
                  ? `പൂർത്തിയായി രേഖപ്പെടുത്തുക · ₹${modalWorkTotal}`
                  : `Confirm Job Complete · ₹${modalWorkTotal}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
