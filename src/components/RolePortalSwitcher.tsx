import { Link } from 'react-router-dom';
import {
  getPaymentSettings,
  isGroceryVisibleForLocation,
  isServicesVisibleForLocation,
} from '../utils/storeSync';
import { getSavedDeliveryLocation } from '../utils/locationSync';
import { getSelectedCustomerHubId } from '../utils/deliveryPartnerTypes';

export type PortalRole = 'customer' | 'technician' | 'delivery' | 'admin';

interface RolePortalSwitcherProps {
  activeRole: PortalRole;
  isMl?: boolean;
  className?: string;
  variant?: 'store' | 'portal';
}

export default function RolePortalSwitcher({
  activeRole,
  isMl = false,
  className = '',
  variant = 'store',
}: RolePortalSwitcherProps) {
  const adminPath = '/admin';
  const settings = getPaymentSettings();
  const savedLoc = getSavedDeliveryLocation();
  const hubId = getSelectedCustomerHubId();
  const showGrocery = isGroceryVisibleForLocation(settings, savedLoc, hubId);
  const showServices = isServicesVisibleForLocation(settings, savedLoc, hubId);

  const roles: Array<{
    id: PortalRole;
    label: string;
    mlLabel: string;
    to: string;
  }> = [
    {
      id: 'customer',
      label: 'Customer View',
      mlLabel: 'കസ്റ്റമർ വ്യൂ',
      to: '/',
    },
    {
      id: 'technician',
      label: 'Technician Portal',
      mlLabel: 'ടെക്നീഷ്യൻ പോർട്ടൽ',
      to: '/technician',
    },
    {
      id: 'admin',
      label: 'Admin Panel',
      mlLabel: 'അഡ്മിൻ പാനൽ',
      to: adminPath,
    },
  ];

  const isPortal = variant === 'portal';

  return (
    <nav
      aria-label="View Switcher"
      className={`w-full border-b ${
        isPortal
          ? 'bg-slate-900 border-slate-800 text-slate-200'
          : 'theme-card border-[var(--border-subtle)]'
      } ${className}`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <span
            className={`text-[11px] font-semibold pr-1.5 whitespace-nowrap hidden sm:inline ${
              isPortal ? 'text-slate-400' : 'opacity-65'
            }`}
          >
            {isMl ? 'മോഡ്:' : 'Switch View:'}
          </span>
          {roles.map(role => {
            const isActive = activeRole === role.id;
            return (
              <Link
                key={role.id}
                to={role.to}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  isActive
                    ? isPortal
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'theme-cta-btn shadow-2xs'
                    : isPortal
                      ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      : 'text-[var(--text-primary)] opacity-75 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                {isMl ? role.mlLabel : role.label}
              </Link>
            );
          })}
        </div>

        {activeRole === 'customer' && (
          <div className="flex items-center gap-2 shrink-0 text-[11px] font-bold">
            <Link
              to="/"
              className={`whitespace-nowrap hover:underline ${
                location.pathname === '/' ? 'theme-accent-text' : 'opacity-70 hover:opacity-100'
              }`}
            >
              {isMl ? 'സ്റ്റോർ' : 'Store'}
            </Link>
            {showGrocery && (
              <>
                <span className="opacity-35" aria-hidden="true">
                  ·
                </span>
                <Link
                  to="/grocery"
                  className={`whitespace-nowrap hover:underline ${
                    location.pathname === '/grocery'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {isMl ? 'ഡെയ്‌ലി മാർട്ട്' : 'Daily Mart'}
                </Link>
              </>
            )}
            {showServices && (
              <>
                <span className="opacity-35" aria-hidden="true">
                  ·
                </span>
                <Link
                  to="/services"
                  className={`whitespace-nowrap hover:underline ${
                    location.pathname === '/services'
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {isMl ? 'ലോക്കൽ സർവീസുകൾ' : 'Local Services'}
                </Link>
              </>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
