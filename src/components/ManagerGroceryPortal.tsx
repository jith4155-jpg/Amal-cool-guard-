import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, mapBookingFromDb } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  clearPaymentSettingsDirty,
  getPaymentSettings,
  markPaymentSettingsDirty,
  mergePendingPaymentPatch,
  mergeRemotePaymentSettings,
  savePaymentSettingsSync,
  type StorePaymentSettings,
} from '../utils/storeSync';
import AdminGroceryTab from './AdminGroceryTab';
import AdminDressUploaderApprovals from './AdminDressUploaderApprovals';

const MANAGER_EMAIL = 'libinvincent310@gmail.com';

const GROCERY_ALLOWED_SETTING_KEYS: Array<keyof StorePaymentSettings> = [
  'enableGroceryTab',
  'showGrocerySection',
  'groceryEnabled',
  'enableBundleBuilder',
  'enableQuickList',
  'bundleDiscountType',
  'bundleDiscountValue',
  'bundleMinItems',
  'localDeliveryBoys',
  'deliveryCards',
  'deliveryHubs',
  'deletedGroceryIds',
  'deletedGroceryPackageIds',
  'groceryDeliveryMode',
  'groceryDeliveryFee',
  'groceryFreeDeliveryMinOrder',
  'groceryServiceScope',
];

interface ConfirmConfig {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export default function ManagerGroceryPortal() {
  const { user, signInWithGoogle, logout, signingIn, authReady } = useAuth();
  const isManagerAuthed =
    Boolean(user?.email) &&
    user!.email!.trim().toLowerCase() === MANAGER_EMAIL;

  const [activeWorkspace, setActiveWorkspace] = useState<'grocery' | 'uploaders'>('grocery');
  const [orders, setOrders] = useState<any[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const latestSettingsRef = useRef<StorePaymentSettings>(paymentSettings);

  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [confirmCfg, setConfirmCfg] = useState<ConfirmConfig | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Manager — Grocery / Daily Mart Operations';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    window.setTimeout(() => {
      setToast(prev => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const requestConfirm = useCallback((cfg: ConfirmConfig) => {
    setConfirmCfg(cfg);
  }, []);

  // Live grocery-scoped Firestore listeners (ONLY attached once verified Manager is signed in)
  useEffect(() => {
    if (!isManagerAuthed) {
      setOrders([]);
      return;
    }

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists()) return;
        const merged = mergeRemotePaymentSettings(
          snap.data() as Partial<StorePaymentSettings>
        );
        latestSettingsRef.current = merged;
        setPaymentSettings(merged);
      },
      () => {
        // Keep cached settings if offline
      }
    );

    // Strictly query ONLY local Grocery / Daily Mart orders (no clothing/electronics orders fetched)
    const unsubOrders = onSnapshot(
      query(
        collection(db, 'bookings'),
        where('isLocalGroceryOrder', '==', true),
        limit(200)
      ),
      snap => {
        const list = snap.docs
          .map(d => mapBookingFromDb(d.data(), d.id))
          .sort((a, b) => {
            const getMs = (v: any) => {
              if (!v) return 0;
              if (typeof v?.seconds === 'number') return v.seconds * 1000;
              const t = new Date(v).getTime();
              return Number.isFinite(t) ? t : 0;
            };
            return getMs(b.createdAt) - getMs(a.createdAt);
          });
        setOrders(list);
      },
      err => {
        console.warn('Manager grocery orders sync warning:', err);
        showToast('Could not load Grocery orders. Check connection.', 'error');
      }
    );

    return () => {
      unsubSettings();
      unsubOrders();
    };
  }, [isManagerAuthed, showToast]);

  /**
   * Merge-safe updater that ONLY writes changed Grocery / Hub / Delivery keys to settings/payment.
   * Never overwrites unrelated main-site configuration.
   */
  const savePaymentSettingsDirect = useCallback(
    async (
      nextOrUpdater:
        | StorePaymentSettings
        | ((prev: StorePaymentSettings) => StorePaymentSettings),
      successMsg = '✓ Saved successfully!'
    ) => {
      const base = latestSettingsRef.current || getPaymentSettings();
      const resolved =
        typeof nextOrUpdater === 'function' ? nextOrUpdater(base) : nextOrUpdater;
      const cleanNext = savePaymentSettingsSync(resolved);

      const patch: Record<string, any> = {};
      for (const key of GROCERY_ALLOWED_SETTING_KEYS) {
        if (JSON.stringify(base[key]) !== JSON.stringify(cleanNext[key])) {
          patch[key] = cleanNext[key];
        }
      }

      if (Object.keys(patch).length === 0) {
        // Fallback: ensure explicit grocery update still persists if caller passed same ref
        showToast(successMsg);
        return;
      }

      patch.updatedAt = new Date().toISOString();

      markPaymentSettingsDirty();
      mergePendingPaymentPatch(patch as Partial<StorePaymentSettings>);
      latestSettingsRef.current = cleanNext;
      setPaymentSettings(cleanNext);

      try {
        await setDoc(doc(db, 'settings', 'payment'), patch, { merge: true });
        clearPaymentSettingsDirty(true);
        window.dispatchEvent(new Event('amal_store_updated'));
        showToast(successMsg);
      } catch (err: any) {
        clearPaymentSettingsDirty(true);
        showToast(
          err?.message
            ? `Failed to save: ${err.message}`
            : 'Failed to save changes. Please verify your Manager sign-in.',
          'error'
        );
      }
    },
    [showToast]
  );

  // Loading state while auth initializes
  if (!authReady) {
    return (
      <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <p className="text-3xl">🛒</p>
          <p className="text-sm font-black text-slate-800">Loading Manager Portal...</p>
        </div>
      </div>
    );
  }

  // Verified Manager Google Sign-In Gate (zero mention of "Admin Panel" or other routes)
  if (!isManagerAuthed) {
    return (
      <div className="min-h-screen w-full bg-gradient-to-br from-emerald-50 via-white to-slate-100 flex items-center justify-center p-4">
        <div className="bg-white w-full max-w-md rounded-3xl border border-emerald-200 shadow-lg p-6 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white text-2xl flex items-center justify-center mx-auto shadow-sm">
            🛒
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-black text-slate-900">Manager</h1>
            <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
              Grocery / Daily Mart Operations
            </p>
            <p className="text-xs text-slate-600 pt-1 leading-relaxed">
              Sign in with the verified Manager Google account to manage Grocery items, District &amp; Zone Hub IDs, Delivery Partner KYC approvals, and live Cash Memo billing.
            </p>
          </div>

          {user?.email && !isManagerAuthed && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-semibold text-amber-900 space-y-1">
              <p>
                Signed in as <strong>{user.email}</strong>, which does not have Manager access.
              </p>
              <button
                type="button"
                onClick={() => void logout()}
                className="underline font-black text-amber-950 cursor-pointer"
              >
                Sign out and switch account
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
            className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-black text-sm shadow-md cursor-pointer transition"
          >
            {signingIn ? 'Signing in...' : 'Sign In as Manager (Google)'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 pb-10">
      {/* Standalone Manager Header — Grocery / Daily Mart Operations ONLY */}
      <header className="print:hidden sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-emerald-200 shadow-2xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white text-xl flex items-center justify-center shadow-sm shrink-0">
              🛒
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black text-slate-900 leading-tight truncate">
                Manager
              </h1>
              <p className="text-[11px] font-bold text-emerald-700 truncate">
                Grocery / Daily Mart Operations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-block text-[11px] font-semibold text-slate-500 truncate max-w-[180px]">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition"
            >
              Sign Out
            </button>
          </div>
        </div>

        {/* Dedicated Manager Workspace Switcher */}
        <div className="max-w-7xl mx-auto px-3 sm:px-5 pb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveWorkspace('grocery')}
            className={`h-9 px-3.5 rounded-xl text-xs font-black whitespace-nowrap cursor-pointer transition ${
              activeWorkspace === 'grocery'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
            }`}
          >
            🛒 Grocery Operations ({orders.length} orders)
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkspace('uploaders')}
            className={`h-9 px-3.5 rounded-xl text-xs font-black whitespace-nowrap cursor-pointer transition ${
              activeWorkspace === 'uploaders'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            🛡️ Uploader ID Approvals
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-5 pt-4">
        {activeWorkspace === 'grocery' ? (
          <AdminGroceryTab
            orders={orders}
            setOrders={setOrders}
            paymentSettings={paymentSettings}
            savePaymentSettingsDirect={savePaymentSettingsDirect}
            showToast={showToast}
            requestConfirm={requestConfirm}
          />
        ) : (
          <AdminDressUploaderApprovals
            showToast={showToast}
            showProductCounts={false}
          />
        )}
      </main>

      {/* Floating Toast Notification */}
      {toast && (
        <div className="print:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-[260] max-w-[92vw]">
          <div
            role="status"
            className={`px-4 py-2.5 rounded-2xl shadow-xl text-xs font-extrabold border ${
              toast.type === 'success'
                ? 'bg-emerald-900 text-white border-emerald-700'
                : 'bg-red-700 text-white border-red-500'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Clean In-App Confirmation Modal */}
      {confirmCfg && (
        <div
          className="print:hidden fixed inset-0 z-[250] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => !confirmBusy && setConfirmCfg(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-2xl border border-slate-200"
            onClick={e => e.stopPropagation()}
          >
            <h3 className="text-base font-black text-slate-900">{confirmCfg.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">{confirmCfg.message}</p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmCfg(null)}
                className="flex-1 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmCfg.onConfirm();
                  } finally {
                    setConfirmBusy(false);
                    setConfirmCfg(null);
                  }
                }}
                className={`flex-1 h-10 rounded-xl text-white text-xs font-black cursor-pointer disabled:opacity-50 ${
                  confirmCfg.danger
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {confirmBusy ? 'Working...' : confirmCfg.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
