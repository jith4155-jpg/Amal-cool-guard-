import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import AppStorefront from './AppStorefront';
import AdminLogin from './components/AdminLogin';
import AdminDashboard from './components/AdminDashboard';
import CustomerLogin from './components/CustomerLogin';
import AccountDashboard from './components/AccountDashboard';
import CategoriesView from './components/CategoriesView';
import GroceryView from './components/GroceryView';
import BundleBuilderView from './components/BundleBuilderView';
import QuickListView from './components/QuickListView';
import LiveView from './components/LiveView';
import ProductDetails from './components/ProductDetails';
import OrdersView from './components/OrdersView';
import PromoterPortal from './components/PromoterPortal';
import DeliveryPartnerPortal from './components/DeliveryPartnerPortal';
import DressUploadPortal from './components/DressUploadPortal';
import DressUploadErrorBoundary from './components/DressUploadErrorBoundary';
import ManagerGroceryPortal from './components/ManagerGroceryPortal';
import LocalServicesView from './components/LocalServicesView';
import Layout from './components/Layout';
import { doc, getDoc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { LanguageProvider } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { applySeoMetadataToHead } from './utils/seoManager';
import {
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isGroceryVisibleForLocation,
  isServicesVisibleForLocation,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from './utils/storeSync';
import { getSavedDeliveryLocation } from './utils/locationSync';
import { getSelectedCustomerHubId } from './utils/deliveryPartnerTypes';

function SeoHeadSync() {
  const location = useLocation();

  useEffect(() => {
    applySeoMetadataToHead(getPaymentSettings());
  }, [location.pathname]);

  useEffect(() => {
    let isMounted = true;
    const syncLocalSeo = () => {
      if (!isMounted) return;
      applySeoMetadataToHead(getPaymentSettings());
    };
    window.addEventListener('amal_store_updated', syncLocalSeo);
    window.addEventListener('storage', syncLocalSeo);

    const paymentDocRef = doc(db, 'settings', 'payment');

    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        const merged = mergeRemotePaymentSettings(
          snap.data() as Partial<StorePaymentSettings>
        );
        applySeoMetadataToHead(merged);
        window.dispatchEvent(new Event('amal_store_updated'));
      })
      .catch(() => {
        // Keep cached SEO metadata if offline
      });

    const unsub = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        const merged = mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>);
        applySeoMetadataToHead(merged);
      },
      () => {
        // Keep cached SEO metadata if offline
      }
    );

    return () => {
      isMounted = false;
      unsub();
      window.removeEventListener('amal_store_updated', syncLocalSeo);
      window.removeEventListener('storage', syncLocalSeo);
    };
  }, []);

  return null;
}

function RoleQueryHashRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  const [settingsVersion, setSettingsVersion] = useState(0);

  useEffect(() => {
    const onStoreUpdated = () => setSettingsVersion(v => v + 1);
    window.addEventListener('amal_store_updated', onStoreUpdated);
    return () => window.removeEventListener('amal_store_updated', onStoreUpdated);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const viewParam = (params.get('view') || params.get('role') || '').trim().toLowerCase();
    const hashCleaned = (location.hash || '').replace(/^#\/?/, '').trim().toLowerCase();
    const target = viewParam || hashCleaned;

    const map: Record<string, string> = {
      admin: '/admin',
      services: '/services',
      grocery: '/grocery',
      bundles: '/bundles',
      'quick-list': '/quick-list',
      live: '/live',
      promoter: '/promoter',
      login: '/login',
    };

    const dest = map[target];
    if (!dest) return;

    if (dest !== '/admin' && dest !== '/promoter' && !hasConfirmedRemotePaymentSettings()) {
      return;
    }

    const settings = getPaymentSettings();
    const savedLoc = getSavedDeliveryLocation();
    const selectedHubId = getSelectedCustomerHubId();
    const groceryVisible = isGroceryVisibleForLocation(settings, savedLoc, selectedHubId);
    const servicesVisible = isServicesVisibleForLocation(settings, savedLoc, selectedHubId);
    const isBlockedDest =
      (dest === '/grocery' && !groceryVisible) ||
      (dest === '/bundles' && (!groceryVisible || settings.enableBundleBuilder === false)) ||
      (dest === '/quick-list' && (!groceryVisible || settings.enableQuickList === false)) ||
      (dest === '/services' && !servicesVisible) ||
      (dest === '/live' && (settings.enableStorefrontButtons === false || settings.enableLiveShowcase === false)) ||
      (dest === '/login' && settings.enableLoginButton === false);

    if (isBlockedDest) {
      if (location.pathname !== '/') navigate('/', { replace: true });
      return;
    }

    if (location.pathname !== dest) {
      navigate(dest, { replace: true });
    }
  }, [location.search, location.hash, location.pathname, navigate, settingsVersion]);

  return null;
}

function AdminRouteGate() {
  const [isAuthed, setIsAuthed] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('amal_admin_auth') === 'true'
  );

  if (isAuthed) {
    return <AdminDashboard />;
  }
  return <AdminLogin onSuccess={() => setIsAuthed(true)} />;
}

export default function App() {
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          {gmpQuotaExceeded && (
            <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-amber-950 hover:text-amber-800"
                >
                  maps developer site
                </a>{' '}
                for instructions to update your account.
              </span>
            </div>
          )}
          <BrowserRouter>
            <SeoHeadSync />
            <RoleQueryHashRedirect />
            <Routes>
              {/* Standalone Role & Staff Routes */}
              <Route path="/admin" element={<AdminRouteGate />} />
              <Route path="/admin/*" element={<AdminRouteGate />} />
              <Route path="/libinamal" element={<AdminLogin />} />
              <Route path="/libinamal/dashboard" element={<AdminRouteGate />} />

              {/* Standalone Promoter Portal */}
              <Route path="/promoter" element={<PromoterPortal />} />
              {/* Standalone Grocery-Only Delivery Partner Portal (separate direct link only) */}
              <Route path="/delivery" element={<DeliveryPartnerPortal />} />
              {/* Standalone Dress Upload Studio (separate direct link only, hidden from all menus) */}
              <Route
                path="/dress-upload"
                element={
                  <DressUploadErrorBoundary>
                    <DressUploadPortal />
                  </DressUploadErrorBoundary>
                }
              />
              <Route
                path="/dress-upload/*"
                element={
                  <DressUploadErrorBoundary>
                    <DressUploadPortal />
                  </DressUploadErrorBoundary>
                }
              />
              {/* Standalone Manager Grocery Portal (separate direct link only, hidden from all menus) */}
              <Route path="/manager" element={<ManagerGroceryPortal />} />
              {/* Disabled Portals Redirect Safely to Storefront */}
              <Route path="/technician" element={<Navigate to="/" replace />} />

              {/* Customer Storefront routes with Layout */}
              <Route element={<Layout />}>
                <Route path="/" element={<AppStorefront />} />
                <Route path="/categories" element={<CategoriesView />} />
                <Route path="/grocery" element={<GroceryView />} />
                <Route path="/services" element={<LocalServicesView />} />
                <Route path="/bundles" element={<BundleBuilderView />} />
                <Route path="/quick-list" element={<QuickListView />} />
                <Route path="/live" element={<LiveView />} />
                <Route path="/account" element={<AccountDashboard />} />
                <Route path="/orders" element={<OrdersView />} />
                <Route path="/product/:id" element={<ProductDetails />} />
                <Route path="/login" element={<CustomerLogin />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
