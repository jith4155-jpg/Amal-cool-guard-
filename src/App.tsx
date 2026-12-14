import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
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
import LocalServicesView from './components/LocalServicesView';
import TechnicianPortal from './components/TechnicianPortal';
import DeliveryPartnerPortal from './components/DeliveryPartnerPortal';
import Layout from './components/Layout';
import { LanguageProvider } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import {
  getPaymentSettings,
  isGrocerySectionEnabled,
  isServicesSectionEnabled,
} from './utils/storeSync';

function RoleQueryHashRedirect() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const viewParam = (params.get('view') || params.get('role') || '').trim().toLowerCase();
    const hashCleaned = (location.hash || '').replace(/^#\/?/, '').trim().toLowerCase();
    const target = viewParam || hashCleaned;

    const map: Record<string, string> = {
      admin: '/admin',
      technician: '/technician',
      delivery: '/delivery',
      services: '/services',
      grocery: '/grocery',
      promoter: '/promoter',
    };

    const dest = map[target];
    if (dest) {
      const settings = getPaymentSettings();
      if (dest === '/grocery' && !isGrocerySectionEnabled(settings)) {
        if (location.pathname !== '/') navigate('/', { replace: true });
        return;
      }
      if (dest === '/services' && !isServicesSectionEnabled(settings)) {
        if (location.pathname !== '/') navigate('/', { replace: true });
        return;
      }
      if (location.pathname !== dest) {
        navigate(dest, { replace: true });
      }
    }
  }, [location.search, location.hash, location.pathname, navigate]);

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
            <RoleQueryHashRedirect />
            <Routes>
              {/* Standalone Role & Staff Routes */}
              <Route path="/admin" element={<AdminRouteGate />} />
              <Route path="/admin/*" element={<AdminRouteGate />} />
              <Route path="/libinamal" element={<AdminLogin />} />
              <Route path="/libinamal/dashboard" element={<AdminDashboard />} />

              {/* Standalone Promoter, Technician & Delivery Partner Portals */}
              <Route path="/promoter" element={<PromoterPortal />} />
              <Route path="/technician" element={<TechnicianPortal />} />
              <Route path="/delivery" element={<DeliveryPartnerPortal />} />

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
