import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
  getPaymentSettings,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';

export type AppTheme = 'dark' | 'light' | 'midnight' | 'forest' | 'warm';

export interface ThemeOption {
  id: AppTheme;
  name: string;
  shortName: string;
  icon: string;
  swatch: string;
  ring: string;
  metaColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'light',
    name: 'Clean Ivory',
    shortName: 'Ivory',
    icon: '☀️',
    swatch: '#f8fafc',
    ring: '#1d4ed8',
    metaColor: '#ffffff',
  },
  {
    id: 'dark',
    name: 'Obsidian Night',
    shortName: 'Dark',
    icon: '🌑',
    swatch: '#111827',
    ring: '#3b82f6',
    metaColor: '#090d16',
  },
  {
    id: 'midnight',
    name: 'Midnight Azure',
    shortName: 'Midnight',
    icon: '🌌',
    swatch: '#0f213d',
    ring: '#38bdf8',
    metaColor: '#050e1d',
  },
  {
    id: 'forest',
    name: 'Emerald Luxe',
    shortName: 'Forest',
    icon: '🌲',
    swatch: '#0d2821',
    ring: '#10b981',
    metaColor: '#061411',
  },
  {
    id: 'warm',
    name: 'Warm Bronze',
    shortName: 'Warm',
    icon: '🕯️',
    swatch: '#241c16',
    ring: '#f59e0b',
    metaColor: '#140f0b',
  },
];

const THEME_STORAGE_KEY = 'amal_app_theme';
const ADMIN_SYNCED_THEME_KEY = 'amal_last_synced_admin_theme';

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  currentThemeOption: ThemeOption;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: () => {},
  currentThemeOption: THEME_OPTIONS[0],
});

function isValidTheme(val: unknown): val is AppTheme {
  return THEME_OPTIONS.some(t => t.id === val);
}

function readStoredTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidTheme(saved)) {
      return saved;
    }
    const adminDefault = getPaymentSettings().defaultTheme;
    if (isValidTheme(adminDefault)) {
      return adminDefault;
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<AppTheme>(() => readStoredTheme());

  const applyThemeToDom = (targetTheme: AppTheme) => {
    try {
      document.documentElement.setAttribute('data-theme', targetTheme);
      const opt = THEME_OPTIONS.find(t => t.id === targetTheme) || THEME_OPTIONS[0];
      let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.appendChild(meta);
      }
      meta.content = opt.metaColor;
    } catch {
      // ignore DOM errors
    }
  };

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  // Listen to storage updates & Firestore Admin defaultTheme changes so Admin theme picker updates storefront immediately
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY && isValidTheme(e.newValue)) {
        setThemeState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);

    const syncThemeFromAdminDefault = (remoteTheme?: unknown) => {
      if (!isValidTheme(remoteTheme)) return;
      let lastSynced: string | null = null;
      let userSaved: string | null = null;
      try {
        lastSynced = localStorage.getItem(ADMIN_SYNCED_THEME_KEY);
        userSaved = localStorage.getItem(THEME_STORAGE_KEY);
      } catch {
        // ignore
      }
      if (!userSaved || lastSynced !== remoteTheme) {
        try {
          localStorage.setItem(ADMIN_SYNCED_THEME_KEY, remoteTheme);
          localStorage.setItem(THEME_STORAGE_KEY, remoteTheme);
        } catch {
          // ignore
        }
        setThemeState(remoteTheme);
      }
    };

    const onStoreUpdated = () => {
      syncThemeFromAdminDefault(getPaymentSettings().defaultTheme);
    };
    window.addEventListener('amal_store_updated', onStoreUpdated);

    const unsubSettings = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<StorePaymentSettings>;
        if (!data) return;
        const merged = !shouldSkipRemotePaymentSnapshot()
          ? mergeRemotePaymentSettings(data)
          : getPaymentSettings();
        syncThemeFromAdminDefault(merged.defaultTheme || data.defaultTheme);
      },
      () => {
        // Ignore offline errors
      }
    );

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('amal_store_updated', onStoreUpdated);
      unsubSettings();
    };
  }, []);

  const setTheme = (nextTheme: AppTheme) => {
    if (!isValidTheme(nextTheme)) return;
    setThemeState(nextTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // ignore
    }
    applyThemeToDom(nextTheme);
  };

  const currentThemeOption = THEME_OPTIONS.find(t => t.id === theme) || THEME_OPTIONS[0];

  return (
    <ThemeContext.Provider value={{ theme, setTheme, currentThemeOption }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);

export const ThemeSwitcher: React.FC<{ compact?: boolean; className?: string }> = ({
  compact = false,
  className = '',
}) => {
  const { theme, setTheme, currentThemeOption } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative inline-block shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        title={`Theme: ${currentThemeOption.name}`}
        aria-label="Change Color Theme"
        className={
          compact
            ? 'w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center theme-card border shadow-2xs transition cursor-pointer shrink-0 hover:opacity-90'
            : 'h-9 flex items-center gap-1.5 theme-card border text-xs font-bold px-2.5 rounded-lg shadow-2xs transition cursor-pointer whitespace-nowrap'
        }
      >
        <span
          className="w-4 h-4 rounded-full border shrink-0 shadow-2xs"
          style={{
            backgroundColor: currentThemeOption.swatch,
            borderColor: currentThemeOption.ring,
          }}
        />
        {!compact && <span>{currentThemeOption.shortName}</span>}
        {!compact && <span className="text-[9px] opacity-60">▼</span>}
      </button>

      {open && (
        <div className="theme-popover absolute right-0 mt-2 w-48 rounded-xl shadow-2xl border p-1.5 z-[300] space-y-0.5">
          <p className="text-[10px] font-bold uppercase px-2.5 py-1 tracking-wider opacity-65">
            Store Theme
          </p>
          {THEME_OPTIONS.map(opt => {
            const active = opt.id === theme;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setTheme(opt.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active ? 'theme-cta-btn shadow-xs' : 'hover:opacity-80'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-full border shrink-0 shadow-2xs"
                    style={{
                      backgroundColor: opt.swatch,
                      borderColor: opt.ring,
                    }}
                  />
                  <span>{opt.name}</span>
                </span>
                {active && <span className="text-[11px] font-bold">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
