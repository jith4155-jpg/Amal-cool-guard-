import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, doc, getDoc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import {
  auth,
  db,
  mapServiceBookingFromDb,
  mapServiceBookingToDb,
  mapServiceItemFromDb,
  toAppUser,
} from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ThemeSwitcher } from '../context/ThemeContext';
import { LanguageSelector, useLanguage } from '../context/LanguageContext';
import LocationPickerModal from './LocationPickerModal';
import PorterRouteCard from './PorterRouteCard';
import {
  SERVICE_CATEGORIES,
  calculateServiceVisitingCharge,
  getDeletedServiceIds,
  getLocalServiceBookings,
  getLocalServiceItems,
  getServiceBookingStatusMeta,
  getServiceCategoryLabels,
  mergeRemoteServiceBookings,
  mergeRemoteServiceItems,
  saveLocalServiceBookings,
  getOrCreateServiceDeviceId,
  syncDeletedServiceIds,
  type ServiceBooking,
  type ServiceBookingLineItem,
  type ServiceCategory,
  type ServiceItem,
} from '../utils/serviceStore';
import {
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isServicesVisibleForLocation,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';
import {
  getSavedDeliveryLocation,
  reverseLookupFromNominatim,
  saveDeliveryLocation,
  type SavedDeliveryLocation,
} from '../utils/locationSync';
import { getSelectedCustomerHubId } from '../utils/deliveryPartnerTypes';

const PREFERRED_TIME_OPTIONS = [
  { value: 'Earliest Today (Within 2 Hours)', ml: 'ഇന്ന് ഉടൻ (2 മണിക്കൂറിനുള്ളിൽ)' },
  { value: 'Morning (9 AM – 12 PM)', ml: 'രാവിലെ (9 AM – 12 PM)' },
  { value: 'Afternoon (12 PM – 4 PM)', ml: 'ഉച്ചയ്ക്ക് (12 PM – 4 PM)' },
  { value: 'Evening (4 PM – 8 PM)', ml: 'വൈകുന്നേരം (4 PM – 8 PM)' },
  { value: 'Tomorrow Morning', ml: 'നാളെ രാവിലെ' },
];

export default function LocalServicesView() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { lang } = useLanguage();
  const isMl = lang === 'ml';

  const [services, setServices] = useState<ServiceItem[]>(() => getLocalServiceItems());
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const [allBookings, setAllBookings] = useState<ServiceBooking[]>(() =>
    getLocalServiceBookings()
  );

  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

  const [showLocationModal, setShowLocationModal] = useState(false);
  const [savedLocation, setSavedLocation] = useState<SavedDeliveryLocation | null>(() =>
    getSavedDeliveryLocation()
  );

  const [showSummaryDrawer, setShowSummaryDrawer] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState<ServiceBooking | null>(null);

  const [bookingForm, setBookingForm] = useState(() => ({
    customerName: profile?.name || user?.displayName || '',
    phoneNumber: profile?.mobile || '',
    address: profile?.address || savedLocation?.fullAddress || '',
    pincode: profile?.pincode || savedLocation?.pincode || '',
    issueNotes: '',
    preferredTime: PREFERRED_TIME_OPTIONS[0].value,
  }));

  const handleCaptureCurrentGps = () => {
    if (!navigator.geolocation) {
      setShowLocationModal(true);
      return;
    }
    setCapturingGps(true);
    setGpsNotice('');
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        let fullAddr = bookingForm.address;
        let pincode = bookingForm.pincode;
        let displayName = `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
        try {
          const rev = await reverseLookupFromNominatim(lat, lng);
          if (rev?.fullAddress) {
            fullAddr = rev.fullAddress;
            pincode = rev.pincode || pincode;
            displayName = rev.city || rev.fullAddress.split(',')[0] || displayName;
          }
        } catch {
          // keep fallback coordinates
        }
        const saved = saveDeliveryLocation({
          displayName,
          fullAddress: fullAddr || `GPS (${lat}, ${lng})`,
          pincode,
          lat,
          lng,
          source: 'gps',
          updatedAt: new Date().toISOString(),
        });
        setSavedLocation(saved);
        setBookingForm(prev => ({
          ...prev,
          address: saved.fullAddress || prev.address,
          pincode: saved.pincode || prev.pincode,
        }));
        setGpsNotice(
          isMl
            ? `✓ GPS ലൊക്കേഷൻ ലഭിച്ചു (${lat.toFixed(4)}, ${lng.toFixed(4)})`
            : `✓ GPS pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`
        );
        setCapturingGps(false);
      },
      () => {
        setCapturingGps(false);
        setShowLocationModal(true);
      },
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isMl
      ? 'അമൽ ലോക്കൽ സർവീസുകളും റിപ്പയറും — വീട്ടിലേക്ക് ടെക്നീഷ്യൻ ബുക്കിംഗ്'
      : 'Amal Local Services & Repair — Book Local Technician';
    return () => {
      document.title = prevTitle;
    };
  }, [isMl]);

  useEffect(() => {
    setBookingForm(prev => ({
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
      setServices(getLocalServiceItems());
      setPaymentSettings(getPaymentSettings());
      setAllBookings(getLocalServiceBookings());
      setSavedLocation(getSavedDeliveryLocation());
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
      collection(db, 'service_items'),
      snap => {
        const remote = snap.docs.map(d => mapServiceItemFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedServiceIds().length > 0) ||
          localStorage.getItem('amal_service_items_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setServices(mergeRemoteServiceItems(remote, hasClearedHistory));
        } else {
          setServices(getLocalServiceItems());
        }
      },
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('service_items listener warning:', err);
        }
      }
    );

    const unsubBookings = onSnapshot(
      collection(db, 'service_bookings'),
      snap => {
        const remote = snap.docs.map(d => mapServiceBookingFromDb(d.data(), d.id));
        setAllBookings(mergeRemoteServiceBookings(remote));
      },
      err => {
        if ((err as any)?.code !== 'unavailable') {
          console.warn('service_bookings listener warning:', err);
        }
      }
    );

    const paymentDocRef = doc(db, 'settings', 'payment');

    const applyRemotePaymentData = (data: Partial<StorePaymentSettings>) => {
      if (Array.isArray(data.deletedServiceIds)) {
        syncDeletedServiceIds(data.deletedServiceIds);
        setServices(getLocalServiceItems());
      }
      const merged = mergeRemotePaymentSettings(data);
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

    const unsubSettings = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        applyRemotePaymentData(snap.data() as Partial<StorePaymentSettings>);
        setRemoteReady(true);
      },
      () => {
        // offline fallback
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubItems();
      unsubBookings();
      unsubSettings();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const visibleServices = useMemo(() => {
    return services.filter(item => item.visible !== false);
  }, [services]);

  const selectedLines: ServiceBookingLineItem[] = useMemo(() => {
    const lines: ServiceBookingLineItem[] = [];
    for (const srv of services) {
      const qty = Math.max(0, Math.floor(selectedQuantities[srv.id] || 0));
      if (qty <= 0 || srv.visible === false || srv.available === false) continue;
      lines.push({
        serviceId: srv.id,
        name: srv.name,
        malayalamName: srv.malayalamName,
        category: srv.category,
        basePrice: srv.basePrice,
        quantity: qty,
        lineTotal: srv.basePrice * qty,
      });
    }
    return lines;
  }, [services, selectedQuantities]);

  const selectionSummary = useMemo(() => {
    const totalCount = selectedLines.reduce((sum, l) => sum + l.quantity, 0);
    const subtotal = selectedLines.reduce((sum, l) => sum + l.lineTotal, 0);
    return { totalCount, subtotal };
  }, [selectedLines]);

  const visitingInfo = useMemo(
    () => calculateServiceVisitingCharge(paymentSettings),
    [paymentSettings]
  );

  const estimatedGrandTotal =
    selectionSummary.subtotal > 0 ? selectionSummary.subtotal + visitingInfo.fee : 0;

  const recentCustomerBookings = useMemo(() => {
    const currentDevId = getOrCreateServiceDeviceId();
    const guestUid = localStorage.getItem('amal_guest_uid') || '';
    const phoneDigits = bookingForm.phoneNumber.replace(/\D/g, '').slice(-10);
    return allBookings
      .filter(b => {
        if (b.deviceId && b.deviceId === currentDevId) return true;
        if (user?.uid && b.userId === user.uid) return true;
        if (guestUid && b.userId === guestUid) return true;
        if (phoneDigits.length >= 8 && b.phoneNumber.replace(/\D/g, '').endsWith(phoneDigits)) {
          return true;
        }
        return confirmedBooking?.bookingId === b.bookingId;
      })
      .slice(0, 6);
  }, [allBookings, user?.uid, bookingForm.phoneNumber, confirmedBooking]);

  const updateServiceQty = (serviceId: string, nextQty: number) => {
    setSelectedQuantities(prev => {
      const clamped = Math.max(0, Math.min(10, Math.floor(nextQty)));
      if (clamped === 0) {
        const copy = { ...prev };
        delete copy[serviceId];
        return copy;
      }
      return { ...prev, [serviceId]: clamped };
    });
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedLines.length === 0 || submitting) return;

    const cleanName = bookingForm.customerName.trim();
    const cleanPhone = bookingForm.phoneNumber.trim();
    const cleanAddress = bookingForm.address.trim();

    if (!cleanName || cleanPhone.length < 8 || !cleanAddress) {
      setFormError(
        isMl
          ? 'ദയവായി പേര്, മൊബൈൽ നമ്പർ, വിലാസം എന്നിവ കൃത്യമായി നൽകുക.'
          : 'Please enter your name, valid phone number, and local address.'
      );
      return;
    }

    setFormError('');
    setSubmitting(true);

    try {
      await auth.authStateReady();
    } catch {
      // ignore offline
    }
    const fbUser = auth.currentUser;
    const appUser = toAppUser(fbUser) || user;
    let guestUid = localStorage.getItem('amal_guest_uid');
    if (!guestUid || !/^guest_[a-zA-Z0-9_]+$/.test(guestUid)) {
      guestUid = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('amal_guest_uid', guestUid);
    }

    const bookingId = `SRV${String(Date.now()).slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    const summaryText = selectedLines
      .map(
        l =>
          `${l.name}${l.quantity > 1 ? ` × ${l.quantity}` : ''} (₹${l.lineTotal})`
      )
      .join(', ');

    const payload = mapServiceBookingToDb({
      bookingId,
      userId: (fbUser?.uid || appUser?.uid || guestUid).slice(0, 128),
      deviceId: getOrCreateServiceDeviceId(),
      customerName: cleanName,
      phoneNumber: cleanPhone,
      address: cleanAddress,
      pincode: bookingForm.pincode.trim(),
      customerLat: savedLocation?.lat,
      customerLng: savedLocation?.lng,
      pickupLocation:
        paymentSettings.pickupAddress ||
        paymentSettings.pickupName ||
        'Amal Local Service Hub',
      pickupLat: paymentSettings.pickupLat ?? 11.2588,
      pickupLng: paymentSettings.pickupLng ?? 75.7804,
      trackingStage: 'pending',
      issueNotes: bookingForm.issueNotes.trim(),
      preferredTime: bookingForm.preferredTime,
      services: selectedLines,
      servicesSummary: summaryText,
      subtotal: selectionSummary.subtotal,
      visitingCharge: visitingInfo.fee,
      totalEstimate: selectionSummary.subtotal + visitingInfo.fee,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });

    try {
      const ref = await addDoc(collection(db, 'service_bookings'), payload);
      const saved: ServiceBooking = mapServiceBookingFromDb(payload, ref.id);
      saveLocalServiceBookings([saved, ...getLocalServiceBookings()]);
      setConfirmedBooking(saved);
      setSelectedQuantities({});
      setShowSummaryDrawer(false);
      setBookingForm(prev => ({ ...prev, issueNotes: '' }));
    } catch (err: any) {
      // Offline / local fallback so booking is never lost locally
      const fallbackSaved: ServiceBooking = mapServiceBookingFromDb(payload, bookingId);
      saveLocalServiceBookings([fallbackSaved, ...getLocalServiceBookings()]);
      setConfirmedBooking(fallbackSaved);
      setSelectedQuantities({});
      setShowSummaryDrawer(false);
      console.warn('Saved service booking locally while Firestore reconnects:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const isServicesEnabled = isServicesVisibleForLocation(
    paymentSettings,
    savedLocation,
    getSelectedCustomerHubId()
  );

  useEffect(() => {
    if (remoteReady && !isServicesEnabled) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, isServicesEnabled, navigate]);

  if (!remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isServicesEnabled) {
    return null;
  }

  return (
    <div className="theme-page min-h-screen w-full max-w-full overflow-x-clip pb-36">
      {/* Header (Clean 3-zone storefront/service header) */}
      <header className="theme-header border-b sticky top-0 z-40 shadow-2xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-extrabold text-[var(--text-primary)] truncate leading-tight">
                {isMl ? 'ലോക്കൽ സർവീസുകളും റിപ്പയറും' : 'Local Services & Repair'}
              </h1>
              <p className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 truncate">
                {isMl
                  ? 'വീട്ടിലെത്തി പരിശോധന · സുതാര്യമായ നിരക്കുകൾ'
                  : 'Doorstep Technician Visit · Transparent Base Rates'}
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
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-6 pt-4 space-y-5">
        {/* Mobile Location Strip */}
        <button
          type="button"
          onClick={() => setShowLocationModal(true)}
          className="sm:hidden w-full theme-card border rounded-xl px-3 py-2 flex items-center justify-between text-xs cursor-pointer"
        >
          <span className="font-bold text-[var(--text-primary)] truncate">
            📍 {isMl ? 'സേവന സ്ഥലം' : 'Service Area'}:{' '}
            {savedLocation?.displayName ||
              (isMl ? 'സ്ഥലം തിരഞ്ഞെടുക്കാൻ ടാപ്പ് ചെയ്യുക' : 'Tap to set your area')}
          </span>
          <span className="text-sky-600 font-extrabold shrink-0 ml-2">
            {isMl ? 'മാറ്റുക' : 'Change'}
          </span>
        </button>

        {/* Booking Confirmed Banner */}
        {confirmedBooking && (
          <section className="theme-card border border-emerald-300 dark:border-emerald-700 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  {isMl
                    ? '✓ ടെക്നീഷ്യൻ ബുക്കിംഗ് സ്ഥിരീകരിച്ചു'
                    : '✓ Technician Booking Confirmed'}
                </p>
                <h2 className="font-display text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
                  {isMl ? 'ബുക്കിംഗ്' : 'Booking'} #{confirmedBooking.bookingId} · ₹
                  {confirmedBooking.totalEstimate}
                </h2>
                <p className="text-xs opacity-80 leading-relaxed">
                  {isMl
                    ? 'നിങ്ങളുടെ അഭ്യർത്ഥന അഡ്മിൻ പാനലിലേക്ക് ഉടൻ അയച്ചിട്ടുണ്ട്. ഇപ്പോൾ പണമൊന്നും നൽകേണ്ടതില്ല.'
                    : 'Your request has been sent live to the Admin Panel. No upfront payment is required at booking.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmedBooking(null)}
                className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                {isMl ? 'അടയ്ക്കുക' : 'Dismiss'}
              </button>
            </div>
            <div className="pt-2 border-t border-[var(--border-subtle)] text-xs space-y-1">
              <p className="font-semibold text-[var(--text-primary)]">
                {confirmedBooking.servicesSummary}
              </p>
              <p className="opacity-75">
                {confirmedBooking.preferredTime} · {confirmedBooking.address}
              </p>
            </div>
          </section>
        )}

        {/* Overview & Visiting Fee Notice */}
        <section className="theme-card border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-[var(--text-primary)]">
              {isMl
                ? 'ആവശ്യമായ റിപ്പയർ / സർവീസ് തിരഞ്ഞെടുക്കുക'
                : 'Select Home Repair & Local Services'}
            </h2>
            <p className="text-xs sm:text-sm opacity-75">
              {isMl
                ? 'സേവനങ്ങൾ തിരഞ്ഞെടുത്ത് താഴെ കാണുന്ന തുടരുക ബട്ടൺ അമർത്തുക. ബുക്കിംഗ് സമയത്ത് പണം അടയ്ക്കേണ്ടതില്ല.'
                : 'Choose the services you need and tap Continue to book a local technician. No payment required during booking.'}
            </p>
          </div>
          <div className="shrink-0 sm:text-right">
            <p className="text-xs font-semibold opacity-70">
              {isMl ? 'വിസിറ്റിംഗ് ചാർജ്' : 'Visiting Charge'}
            </p>
            <p className="text-sm sm:text-base font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">
              {visitingInfo.isFree
                ? isMl
                  ? 'സൗജന്യം (₹0)'
                  : 'FREE (₹0)'
                : `₹${visitingInfo.fee} ${isMl ? 'മാത്രം' : 'Fixed'}`}
            </p>
          </div>
        </section>

        {/* Service Items List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between text-xs opacity-75 font-semibold">
            <span>
              {isMl ? 'ലഭ്യമായ സർവീസുകൾ' : 'Available Services'} · {visibleServices.length}
            </span>
            <span>
              {isMl ? 'വലതുവശത്ത് അടിസ്ഥാന നിരക്ക്' : 'Base inspection / service rates'}
            </span>
          </div>

          {visibleServices.length === 0 ? (
            <div className="theme-card border rounded-2xl p-8 text-center space-y-2">
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {isMl ? 'സേവനങ്ങളൊന്നും കണ്ടെത്തിയില്ല' : 'No matching services found'}
              </p>
              <p className="text-xs opacity-70">
                {isMl
                  ? 'തിരയൽ വാക്ക് മാറ്റി നോക്കൂ അല്ലെങ്കിൽ മറ്റൊരു വിഭാഗം തിരഞ്ഞെടുക്കൂ.'
                  : 'Try clearing your search or choosing another category.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleServices.map(item => {
                const qty = selectedQuantities[item.id] || 0;
                const catMeta = getServiceCategoryLabels(item.category);
                const primaryTitle = isMl && item.malayalamName ? item.malayalamName : item.name;
                const secondaryTitle = isMl ? item.name : item.malayalamName;
                const desc =
                  isMl && item.malayalamDescription
                    ? item.malayalamDescription
                    : item.description;

                return (
                  <article
                    key={item.id}
                    className={`theme-card border rounded-2xl p-4 flex items-start gap-4 transition ${
                      qty > 0
                        ? 'border-sky-500 dark:border-sky-400 ring-1 ring-sky-500/30'
                        : ''
                    }`}
                  >
                    {item.imageUrl && (
                      <img
                        src={item.imageUrl}
                        alt={primaryTitle}
                        className="w-16 h-16 sm:w-20 sm:h-20 object-cover rounded-xl shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 text-[11px] font-semibold opacity-70">
                        <span>{isMl ? catMeta.mlLabel : catMeta.label}</span>
                        {item.estimatedDuration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.estimatedDuration}</span>
                          </>
                        )}
                        {!item.available && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-rose-600 dark:text-rose-400 font-bold">
                              {isMl ? 'ലഭ്യമല്ല' : 'Unavailable'}
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-extrabold text-[var(--text-primary)] leading-snug">
                        {primaryTitle}
                      </h3>
                      {secondaryTitle && (
                        <p className="text-[11px] font-medium opacity-70 leading-snug">
                          {secondaryTitle}
                        </p>
                      )}
                      {desc && (
                        <p className="text-xs opacity-75 leading-relaxed line-clamp-2">{desc}</p>
                      )}
                    </div>

                    <div className="shrink-0 flex flex-col items-end justify-between gap-3 self-stretch">
                      <div className="text-right">
                        <p className="text-base sm:text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
                          ₹{item.basePrice}
                        </p>
                        <p className="text-[11px] opacity-65">
                          {isMl ? 'അടിസ്ഥാന നിരക്ക്' : 'Base Rate'}
                        </p>
                      </div>

                      {!item.available ? (
                        <span className="text-xs font-bold opacity-50">
                          {isMl ? 'താൽക്കാലികമായി നിർത്തി' : 'Paused'}
                        </span>
                      ) : qty > 0 ? (
                        <div className="inline-flex items-center border border-sky-500 rounded-xl overflow-hidden bg-sky-600 text-white">
                          <button
                            type="button"
                            onClick={() => updateServiceQty(item.id, qty - 1)}
                            aria-label="Decrease quantity"
                            className="w-9 h-9 font-extrabold text-sm hover:bg-sky-700 cursor-pointer"
                          >
                            −
                          </button>
                          <span className="w-8 text-center text-xs font-extrabold tabular-nums">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateServiceQty(item.id, qty + 1)}
                            aria-label="Increase quantity"
                            className="w-9 h-9 font-extrabold text-sm hover:bg-sky-700 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => updateServiceQty(item.id, 1)}
                          className="h-9 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold cursor-pointer transition whitespace-nowrap"
                        >
                          {isMl ? '+ തിരഞ്ഞെടുക്കുക' : '+ Select'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Customer's Recent Service Bookings Live Tracker */}
        {recentCustomerBookings.length > 0 && (
          <section className="space-y-3 pt-2">
            <h2 className="font-display text-base font-extrabold text-[var(--text-primary)]">
              {isMl ? 'നിങ്ങളുടെ സമീപകാല സർവീസ് ബുക്കിംഗുകൾ' : 'Your Recent Service Bookings'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recentCustomerBookings.map(bk => {
                const statusMeta = getServiceBookingStatusMeta(bk.status, isMl);
                const porterStage =
                  bk.status === 'completed'
                    ? 'completed'
                    : bk.status === 'on_the_way'
                      ? 'on_the_way'
                      : bk.status === 'picked_up'
                        ? 'picked_up'
                        : 'pending';
                return (
                  <div
                    key={bk.docId || bk.bookingId}
                    className="theme-card border rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-[var(--text-primary)] tabular-nums">
                        #{bk.bookingId}
                      </span>
                      <span className={`font-extrabold ${statusMeta.toneClass}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {bk.servicesSummary}
                    </p>
                    <div className="flex items-center justify-between text-[11px] opacity-75">
                      <span>{bk.preferredTime || 'Anytime Today'}</span>
                      <span className="font-bold text-[var(--text-primary)] tabular-nums">
                        {bk.workTotal != null && bk.workTotal > 0
                          ? `${isMl ? 'വർക്ക് ചാർജ്' : 'Final Work'}: ₹${bk.workTotal}`
                          : `${isMl ? 'ആകെ എസ്റ്റിമേറ്റ്' : 'Estimate'}: ₹${bk.totalEstimate}`}
                      </span>
                    </div>

                    {bk.status !== 'cancelled' && (
                      <PorterRouteCard
                        mode="service"
                        stage={porterStage}
                        pickupLabel={isMl ? 'ടെക്നീഷ്യൻ ഹബ്' : 'Technician Dispatch Hub'}
                        pickupAddress={
                          bk.pickupLocation ||
                          paymentSettings.pickupAddress ||
                          'Amal Local Service Hub'
                        }
                        pickupLat={bk.pickupLat}
                        pickupLng={bk.pickupLng}
                        dropLabel={isMl ? 'നിങ്ങളുടെ വിലാസം' : 'Your Service Address'}
                        dropAddress={bk.address}
                        dropPincode={bk.pincode}
                        dropLat={bk.customerLat}
                        dropLng={bk.customerLng}
                        partnerLat={bk.partnerLat}
                        partnerLng={bk.partnerLng}
                        pickedUpAt={bk.pickedUpAt}
                        lastTrackedAt={bk.lastTrackedAt}
                        isMl={isMl}
                        compact
                      />
                    )}

                    {Array.isArray(bk.workItems) && bk.workItems.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1 text-[11px]">
                        <p className="font-extrabold text-[var(--text-primary)]">
                          {isMl ? 'ചെയ്ത ജോലികളുടെ ബിൽ:' : 'Completed Work Charges:'}
                        </p>
                        {bk.workItems.map(w => (
                          <div key={w.id} className="flex justify-between opacity-85 tabular-nums">
                            <span>{w.title}</span>
                            <span className="font-bold">₹{w.amount}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {bk.technicianName && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] text-xs flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {isMl ? 'ടെക്നീഷ്യൻ' : 'Technician'}: {bk.technicianName}
                        </span>
                        {bk.technicianPhone && (
                          <a
                            href={`tel:${bk.technicianPhone}`}
                            className="text-sky-600 dark:text-sky-400 font-bold hover:underline tabular-nums"
                          >
                            {bk.technicianPhone}
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Live Sticky Subtotal & Continue Bar */}
      {selectionSummary.totalCount > 0 && (
        <div className="fixed bottom-16 left-0 right-0 z-40 px-3 sm:px-6 pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto bg-slate-900 text-white border border-slate-700 rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] text-slate-300 font-semibold truncate">
                {selectionSummary.totalCount}{' '}
                {isMl
                  ? 'സർവീസ് തിരഞ്ഞെടുത്തു'
                  : selectionSummary.totalCount === 1
                    ? 'service selected'
                    : 'services selected'}{' '}
                ·{' '}
                {visitingInfo.isFree
                  ? isMl
                    ? 'വിസിറ്റിംഗ് സൗജന്യം'
                    : 'Free Visit'
                  : `${isMl ? 'വിസിറ്റിംഗ്' : 'Visit'} +₹${visitingInfo.fee}`}
              </p>
              <p className="text-sm sm:text-base font-extrabold tabular-nums">
                {isMl ? 'ആകെ' : 'Subtotal'}: ₹{selectionSummary.subtotal}
                {!visitingInfo.isFree && (
                  <span className="text-xs font-semibold text-sky-300 ml-2">
                    ({isMl ? 'ആകെ' : 'Total'}: ₹{estimatedGrandTotal})
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSummaryDrawer(true)}
              className="h-10 px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-sm font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              {isMl ? 'തുടരുക →' : 'Continue →'}
            </button>
          </div>
        </div>
      )}

      {/* Booking Summary & Customer Details Modal (NO Payment / NO Cash Selection) */}
      {showSummaryDrawer && (
        <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="theme-card border w-full max-w-lg rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
                  {isMl ? 'സേവന ബുക്കിംഗ് ചുരുക്കം' : 'Service Booking Summary'}
                </h2>
                <p className="text-xs opacity-70">
                  {isMl
                    ? 'ടെക്നീഷ്യനെ അയയ്ക്കുന്നതിനുള്ള വിവരങ്ങൾ നൽകുക'
                    : 'Confirm your services & address to dispatch a technician'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSummaryDrawer(false)}
                aria-label="Close booking summary"
                className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 font-bold text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Selected Services & Total Breakdown */}
            <div className="space-y-2 border-b border-[var(--border-subtle)] pb-3">
              {selectedLines.map(line => (
                <div
                  key={line.serviceId}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--text-primary)] truncate">
                      {isMl && line.malayalamName ? line.malayalamName : line.name}
                    </p>
                    <p className="text-[11px] opacity-70 tabular-nums">
                      ₹{line.basePrice} × {line.quantity}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-extrabold text-[var(--text-primary)] tabular-nums">
                      ₹{line.lineTotal}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateServiceQty(line.serviceId, line.quantity - 1)}
                      className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      {isMl ? 'കുറയ്ക്കുക' : '−'}
                    </button>
                  </div>
                </div>
              ))}

              <div className="pt-2 space-y-1 text-xs border-t border-[var(--border-subtle)]">
                <div className="flex justify-between opacity-80">
                  <span>{isMl ? 'തിരഞ്ഞെടുത്ത സേവനങ്ങൾ' : 'Services Subtotal'}</span>
                  <span className="font-bold tabular-nums">₹{selectionSummary.subtotal}</span>
                </div>
                <div className="flex justify-between opacity-80">
                  <span>{isMl ? 'വിസിറ്റിംഗ് / സർവീസ് ചാർജ്' : 'Visiting / Service Charge'}</span>
                  <span className="font-bold tabular-nums">
                    {visitingInfo.isFree ? (isMl ? 'സൗജന്യം (₹0)' : 'FREE (₹0)') : `₹${visitingInfo.fee}`}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-[var(--text-primary)] pt-1">
                  <span>{isMl ? 'ആകെ തുക (എസ്റ്റിമേറ്റ്)' : 'Total Estimated Amount'}</span>
                  <span className="tabular-nums text-sky-600 dark:text-sky-400">
                    ₹{estimatedGrandTotal}
                  </span>
                </div>
              </div>
            </div>

            {/* Customer Details Form (Strictly Booking Only — Zero Payment Options) */}
            <form onSubmit={handleSubmitBooking} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">
                    {isMl ? 'നിങ്ങളുടെ പേര് *' : 'Customer Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={bookingForm.customerName}
                    onChange={e =>
                      setBookingForm(prev => ({ ...prev, customerName: e.target.value }))
                    }
                    placeholder={isMl ? 'ഉദാ: അനിൽ കുമാർ' : 'e.g. Anil Kumar'}
                    className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-transparent font-semibold outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    {isMl ? 'മൊബൈൽ നമ്പർ *' : 'Phone Number *'}
                  </label>
                  <input
                    type="tel"
                    required
                    value={bookingForm.phoneNumber}
                    onChange={e =>
                      setBookingForm(prev => ({ ...prev, phoneNumber: e.target.value }))
                    }
                    placeholder="10-digit mobile number"
                    className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-transparent font-semibold outline-none focus:ring-2 focus:ring-sky-500 tabular-nums"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/30 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-extrabold text-[var(--text-primary)]">
                      {isMl ? 'ലൊക്കേഷൻ / GPS പിൻ' : 'Customer GPS Location'}
                    </p>
                    <p className="text-[11px] opacity-75 tabular-nums">
                      {savedLocation?.lat != null && savedLocation?.lng != null
                        ? `${savedLocation.lat.toFixed(4)}, ${savedLocation.lng.toFixed(4)}`
                        : isMl
                          ? 'വിലാസം സ്ഥിരീകരിക്കാൻ GPS ഉപയോഗിക്കുക'
                          : 'Pin your location for accurate technician arrival'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCaptureCurrentGps}
                      disabled={capturingGps}
                      className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
                    >
                      {capturingGps
                        ? isMl
                          ? 'കണ്ടെത്തുന്നു...'
                          : 'Detecting...'
                        : isMl
                          ? '📍 എന്റെ GPS എടുക്കുക'
                          : '📍 Use Current GPS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="h-8 px-2.5 rounded-lg border border-sky-300 dark:border-sky-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      {isMl ? 'മാപ്പിൽ തിരഞ്ഞെടുക്കുക' : 'Pick on Map'}
                    </button>
                  </div>
                </div>
                {gpsNotice && (
                  <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {gpsNotice}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">
                    {isMl ? 'വിലാസം / ലാൻഡ്‌മാർക്ക് *' : 'House Address / Landmark *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={bookingForm.address}
                    onChange={e =>
                      setBookingForm(prev => ({ ...prev, address: e.target.value }))
                    }
                    placeholder={
                      isMl ? 'വീട്ടുപേര്, സ്ഥലം, ലാൻഡ്‌മാർക്ക്' : 'House name, street, landmark'
                    }
                    className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-transparent font-semibold outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    {isMl ? 'പിൻകോഡ്' : 'Pincode'}
                  </label>
                  <input
                    type="text"
                    value={bookingForm.pincode}
                    onChange={e =>
                      setBookingForm(prev => ({ ...prev, pincode: e.target.value }))
                    }
                    placeholder="682001"
                    className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-transparent font-semibold outline-none focus:ring-2 focus:ring-sky-500 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">
                  {isMl ? 'അനുയോജ്യമായ സമയം' : 'Preferred Visit Time'}
                </label>
                <select
                  value={bookingForm.preferredTime}
                  onChange={e =>
                    setBookingForm(prev => ({ ...prev, preferredTime: e.target.value }))
                  }
                  className="w-full h-10 px-3 rounded-xl border border-[var(--border-subtle)] theme-card font-semibold outline-none focus:ring-2 focus:ring-sky-500"
                >
                  {PREFERRED_TIME_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {isMl ? opt.ml : opt.value}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">
                  {isMl ? 'പ്രശ്നം / കൂടുതൽ വിവരങ്ങൾ (ഐച്ഛികം)' : 'Issue / Notes (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={bookingForm.issueNotes}
                  onChange={e =>
                    setBookingForm(prev => ({ ...prev, issueNotes: e.target.value }))
                  }
                  placeholder={
                    isMl
                      ? 'ഉദാ: ബെഡ്‌റൂം ഫാൻ കറങ്ങുന്നില്ല, സ്വിച്ച് സ്പാർക്ക് ചെയ്യുന്നു...'
                      : 'e.g. Bedroom fan running slow, kitchen tap dripping...'
                  }
                  className="w-full p-3 rounded-xl border border-[var(--border-subtle)] bg-transparent font-semibold outline-none focus:ring-2 focus:ring-sky-500 resize-none"
                />
              </div>

              {formError && (
                <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{formError}</p>
              )}

              <p className="text-[11px] opacity-75 leading-relaxed">
                {isMl
                  ? 'ഇതൊരു ബുക്കിംഗ് മാത്രമാണ് — ഇപ്പോൾ ഓൺലൈൻ പേയ്‌മെന്റോ ക്യാഷ് തിരഞ്ഞെടുപ്പോ ആവശ്യമില്ല.'
                  : 'Booking only — no payment selection is required now. Your request goes directly to our Admin & Technician team.'}
              </p>

              <button
                type="submit"
                disabled={submitting || selectedLines.length === 0}
                className="w-full h-11 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer transition shadow-sm"
              >
                {submitting
                  ? isMl
                    ? 'ബുക്കിംഗ് അയയ്ക്കുന്നു...'
                    : 'Confirming Booking...'
                  : isMl
                    ? 'ടെക്നീഷ്യനെ ബുക്ക് ചെയ്യുക / സ്ഥിരീകരിക്കുക'
                    : 'Book Technician / Confirm Booking'}
              </button>
            </form>
          </div>
        </div>
      )}

      {showLocationModal && (
        <LocationPickerModal
          isOpen={showLocationModal}
          onClose={() => setShowLocationModal(false)}
          onSaved={loc => {
            setSavedLocation(loc);
            setBookingForm(prev => ({
              ...prev,
              address: loc.fullAddress || prev.address,
              pincode: loc.pincode || prev.pincode,
            }));
          }}
        />
      )}
    </div>
  );
}
