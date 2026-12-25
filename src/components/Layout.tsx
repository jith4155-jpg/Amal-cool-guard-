import { useEffect, useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { doc, getDoc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import { db, mapLiveConfigFromDb } from '../firebase';
import {
  getLiveConfig,
  saveLiveConfig,
  getPaymentSettings,
  hasCachedPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isGroceryVisibleForLocation,
  isServicesVisibleForLocation,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';
import { useLanguage } from '../context/LanguageContext';
import {
  DISTRICT_HUB_CHANGED_EVENT,
  getEffectiveDeliveryHubs,
  getSelectedCustomerHubId,
  setSelectedCustomerHubId,
} from '../utils/deliveryPartnerTypes';
import {
  formatShortLocationLabel,
  getSavedDeliveryLocation,
  isPlaceholderLocation,
  reverseLookupFromNominatim,
  saveDeliveryLocation,
  type SavedDeliveryLocation,
} from '../utils/locationSync';
import { inferKeralaDistrictHubFromLocation } from '../utils/serviceAreaVisibility';
import LocationPickerModal from './LocationPickerModal';

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLanguage();
  const [isLiveActive, setIsLiveActive] = useState<boolean>(() => getLiveConfig().active);
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );
  const [selectedHubId, setSelectedHubId] = useState<string>(() =>
    getSelectedCustomerHubId()
  );
  const [savedLocation, setSavedLocation] = useState<SavedDeliveryLocation | null>(() =>
    getSavedDeliveryLocation()
  );
  const [showLayoutLocationPicker, setShowLayoutLocationPicker] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const syncLocal = () => {
      if (!isMounted) return;
      setIsLiveActive(getLiveConfig().active);
      setPaymentSettings(getPaymentSettings());
      setSelectedHubId(getSelectedCustomerHubId());
      setSavedLocation(getSavedDeliveryLocation());
      if (hasConfirmedRemotePaymentSettings()) {
        setRemoteReady(true);
      }
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener(DISTRICT_HUB_CHANGED_EVENT, syncLocal);
    window.addEventListener('storage', syncLocal);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted && hasCachedPaymentSettings()) {
        setRemoteReady(true);
      }
    }, 4500);

    const unsubLive = onSnapshot(
      doc(db, 'settings', 'live'),
      snap => {
        if (!isMounted || !snap.exists()) return;
        const mapped = saveLiveConfig(mapLiveConfigFromDb(snap.data()), false);
        setIsLiveActive(mapped.active);
      },
      () => {
        // Keep local live state gracefully if offline
      }
    );

    const paymentDocRef = doc(db, 'settings', 'payment');

    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
          setPaymentSettings(merged);
          markRemotePaymentSettingsConfirmed();
          setRemoteReady(true);
        } else if (hasCachedPaymentSettings()) {
          setRemoteReady(true);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        if (hasCachedPaymentSettings()) {
          setRemoteReady(true);
        }
      });

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        setPaymentSettings(merged);
        setRemoteReady(true);
      },
      () => {
        // Keep local settings gracefully if offline
      }
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubLive();
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener(DISTRICT_HUB_CHANGED_EVENT, syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  // Automatically detect phone GPS once when location-scoped visibility is enabled
  useEffect(() => {
    if (!remoteReady) return;
    const hasRestrictedSection =
      paymentSettings.groceryServiceScope?.mode === 'restricted' ||
      paymentSettings.servicesServiceScope?.mode === 'restricted';
    if (!hasRestrictedSection) return;
    if (savedLocation?.lat != null && savedLocation?.lng != null) return;
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }
    try {
      if (sessionStorage.getItem('amal_auto_gps_attempted_v1') === '1') return;
      sessionStorage.setItem('amal_auto_gps_attempted_v1', '1');
    } catch {
      // ignore sessionStorage issues
    }

    let active = true;
    navigator.geolocation.getCurrentPosition(
      async pos => {
        if (!active) return;
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        let fullAddress = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        let city = '';
        let state = '';
        let pincode = '';
        try {
          const osm = await reverseLookupFromNominatim(lat, lng);
          if (osm) {
            if (osm.fullAddress) fullAddress = osm.fullAddress;
            city = osm.city || '';
            state = osm.state || '';
            pincode = osm.pincode || '';
          }
        } catch {
          // coordinate-based matching works even if reverse lookup is unavailable
        }
        if (!active) return;
        const saved = saveDeliveryLocation({
          displayName: formatShortLocationLabel(city, state, pincode, fullAddress),
          fullAddress,
          pincode,
          city: city || undefined,
          state: state || undefined,
          lat,
          lng,
          source: 'gps',
          updatedAt: new Date().toISOString(),
        });
        setSavedLocation(saved);
        const hubsPool = getEffectiveDeliveryHubs(paymentSettings.deliveryHubs);
        const inferredHub = inferKeralaDistrictHubFromLocation(saved, hubsPool);
        if (inferredHub) {
          const nextHubId = setSelectedCustomerHubId(inferredHub.id);
          setSelectedHubId(nextHubId);
        }
      },
      () => {
        // Silent fallback when user declines browser GPS
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 180000,
      }
    );

    return () => {
      active = false;
    };
  }, [
    remoteReady,
    paymentSettings.groceryServiceScope?.mode,
    paymentSettings.servicesServiceScope?.mode,
    paymentSettings.deliveryHubs,
    savedLocation?.lat,
    savedLocation?.lng,
  ]);

  const tabs = [
    {
      name: t('home'),
      path: '/',
      isLive: false,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5Z" />
        </svg>
      ),
    },
    {
      name: t('categories') || 'Categories',
      path: '/categories',
      isLive: false,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
        </svg>
      ),
    },
    {
      name: t('grocery') || 'Daily Mart',
      path: '/grocery',
      isLive: false,
      isGrocery: true,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M5 10h14l-1.5 9h-11L5 10Z" />
          <path d="M9 10V7a3 3 0 0 1 6 0v3" />
          <path d="M9 14v2" />
          <path d="M15 14v2" />
        </svg>
      ),
    },
    {
      name: t('services') || 'Services',
      path: '/services',
      isLive: false,
      isServices: true,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
        </svg>
      ),
    },
    {
      name: t('live') || 'Live',
      path: '/live',
      isLive: true,
      isGrocery: false,
      icon: (
        <span className="relative inline-flex items-center justify-center">
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
            <circle cx="12" cy="12" r="2.2" fill="currentColor" />
            <path d="M16.24 7.76a6 6 0 0 1 0 8.48" />
            <path d="M7.76 16.24a6 6 0 0 1 0-8.48" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            <path d="M4.93 19.07a10 10 0 0 1 0-14.14" />
          </svg>
          {isLiveActive && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-rose-600 ring-2 ring-white"
            />
          )}
        </span>
      ),
    },
    {
      name: t('account'),
      path: '/account',
      isLive: false,
      isGrocery: false,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      ),
    },
    {
      name: t('orders'),
      path: '/orders',
      isLive: false,
      isGrocery: false,
      icon: (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
          <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
          <path d="m3.3 7 8.7 5 8.7-5" />
          <path d="M12 22V12" />
        </svg>
      ),
    },
  ];

  const showLiveTab =
    remoteReady &&
    paymentSettings.enableStorefrontButtons !== false &&
    paymentSettings.enableLiveShowcase !== false;
  const showGroceryTab =
    remoteReady &&
    isGroceryVisibleForLocation(paymentSettings, savedLocation, selectedHubId);
  const showServicesTab =
    remoteReady &&
    isServicesVisibleForLocation(paymentSettings, savedLocation, selectedHubId);
  const showBundlesRoute =
    remoteReady && showGroceryTab && paymentSettings.enableBundleBuilder !== false;
  const showQuickListRoute =
    remoteReady && showGroceryTab && paymentSettings.enableQuickList !== false;

  useEffect(() => {
    if (!remoteReady) return;
    const path = location.pathname;
    if (!showLiveTab && path === '/live') {
      navigate('/', { replace: true });
      return;
    }
    if (!showGroceryTab && path === '/grocery') {
      navigate('/', { replace: true });
      return;
    }
    if (!showBundlesRoute && path === '/bundles') {
      navigate('/', { replace: true });
      return;
    }
    if (!showQuickListRoute && path === '/quick-list') {
      navigate('/', { replace: true });
      return;
    }
    if (!showServicesTab && path === '/services') {
      navigate('/', { replace: true });
    }
  }, [
    remoteReady,
    location.pathname,
    showLiveTab,
    showGroceryTab,
    showBundlesRoute,
    showQuickListRoute,
    showServicesTab,
    navigate,
  ]);

  const visibleTabs = tabs.filter(tab => {
    if (tab.isLive && !showLiveTab) return false;
    if ((tab as { isGrocery?: boolean }).isGrocery && !showGroceryTab) return false;
    if ((tab as { isServices?: boolean }).isServices && !showServicesTab) return false;
    return true;
  });

  const navGridColsClass =
    visibleTabs.length === 4
      ? 'grid-cols-4'
      : visibleTabs.length === 5
        ? 'grid-cols-5'
        : visibleTabs.length === 6
          ? 'grid-cols-6'
          : 'grid-cols-7';

  const activeHubs = getEffectiveDeliveryHubs(paymentSettings.deliveryHubs).filter(
    h => h.active !== false
  );
  const currentHub = selectedHubId
    ? activeHubs.find(h => h.id === selectedHubId) || null
    : null;
  const hideGlobalDistrictBar = location.pathname === '/grocery';
  const hasSavedAreaLabel =
    savedLocation?.displayName && !isPlaceholderLocation(savedLocation.displayName);

  return (
    <div className="flex flex-col min-h-screen w-full max-w-full overflow-x-clip">
      {!hideGlobalDistrictBar && activeHubs.length > 0 && (
        <div
          className="w-full max-w-full border-b px-3 py-1.5 z-[95]"
          style={{
            backgroundColor: 'var(--bg-surface, #ffffff)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 text-[11px] min-w-0">
            <label className="flex items-center gap-1.5 min-w-0 flex-1 max-w-xs cursor-pointer">
              <span className="shrink-0" aria-hidden="true">🏬</span>
              <span
                className="hidden sm:inline font-bold shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                District:
              </span>
              <select
                aria-label="Select Kerala District"
                value={currentHub?.id || ''}
                onChange={e => {
                  const nextId = setSelectedCustomerHubId(e.target.value);
                  setSelectedHubId(nextId);
                }}
                className="h-7 px-2 rounded-lg border border-emerald-300 bg-emerald-50/70 text-emerald-950 font-extrabold text-[11px] outline-none focus:ring-2 focus:ring-emerald-500 min-w-0 flex-1 max-w-[185px]"
              >
                <option value="">Auto / All Kerala</option>
                {activeHubs.map(hub => (
                  <option key={hub.id} value={hub.id}>
                    {hub.parentDistrict ? `↳ ${hub.name}, ${hub.parentDistrict}` : hub.name} ({hub.id})
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-1.5 shrink-0 min-w-0">
              <button
                type="button"
                onClick={() => setShowLayoutLocationPicker(true)}
                className="h-7 px-2 rounded-lg border border-sky-200 bg-sky-50/80 text-sky-900 font-bold text-[10.5px] flex items-center gap-1 max-w-[155px] sm:max-w-[220px] truncate cursor-pointer hover:bg-sky-100"
                title="Pin your location on Google Maps"
              >
                <span aria-hidden="true">📍</span>
                <span className="truncate">
                  {hasSavedAreaLabel ? savedLocation!.displayName : 'Pin Area / GPS'}
                </span>
              </button>
              {currentHub && (
                <span className="hidden sm:inline-block font-mono text-[10px] font-black px-2 py-0.5 rounded bg-slate-900 text-amber-300 shrink-0 whitespace-nowrap">
                  {currentHub.id}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {showLayoutLocationPicker && (
        <LocationPickerModal
          isOpen={showLayoutLocationPicker}
          onClose={() => setShowLayoutLocationPicker(false)}
          onSaved={loc => {
            setSavedLocation(loc);
            setSelectedHubId(getSelectedCustomerHubId());
          }}
        />
      )}

      <div className="flex-grow w-full min-w-0 max-w-full safe-bottom-space">
        <Outlet />
      </div>

      <footer
        className="fixed bottom-0 inset-x-0 w-full max-w-full min-h-14 safe-bottom-nav theme-header border-t z-[100] shadow-xs"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <nav
          aria-label="Bottom Navigation"
          className={`w-full max-w-3xl md:max-w-5xl xl:max-w-7xl mx-auto h-14 grid ${navGridColsClass}`}
        >
          {visibleTabs.map(tab => {
            const active = location.pathname === tab.path;
            const isGrocery = Boolean((tab as { isGrocery?: boolean }).isGrocery);
            const isServices = Boolean((tab as { isServices?: boolean }).isServices);
            const inactiveColor =
              tab.isLive && isLiveActive
                ? 'text-rose-500 hover:text-rose-600'
                : 'opacity-70 hover:opacity-100';

            return (
              <button
                key={tab.path}
                type="button"
                onClick={() => navigate(tab.path)}
                style={{
                  color: active
                    ? tab.isLive
                      ? '#e11d48'
                      : isGrocery
                        ? '#059669'
                        : isServices
                          ? '#0284c7'
                          : 'var(--accent-on-surface)'
                    : tab.isLive && isLiveActive
                      ? undefined
                      : 'var(--text-muted)',
                }}
                className={`min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 font-bold transition whitespace-nowrap relative cursor-pointer ${
                  active ? '' : inactiveColor
                }`}
              >
                {active && (
                  <span
                    className="absolute top-0 left-1/4 right-1/4 h-[2.5px] rounded-b-full"
                    style={{
                      backgroundColor: tab.isLive
                        ? '#e11d48'
                        : isGrocery
                          ? '#059669'
                          : isServices
                            ? '#0284c7'
                            : 'var(--accent-on-surface)',
                    }}
                  />
                )}
                {tab.icon}
                <span className="text-[10px] sm:text-[11px] leading-none truncate max-w-full">
                  {tab.name}
                </span>
              </button>
            );
          })}
        </nav>
      </footer>
    </div>
  );
}
