import { useState } from 'react';
import { Link } from 'react-router-dom';

interface StaffLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
  isMl?: boolean;
}

export default function StaffLinksModal({
  isOpen,
  onClose,
  isMl = false,
}: StaffLinksModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const links = [
    {
      id: 'admin',
      title: isMl ? 'അഡ്മിൻ പാനൽ' : 'Admin Panel',
      desc: isMl
        ? 'ഉൽപ്പന്നങ്ങൾ, ഗ്രോസറി, സർവീസുകൾ, കമ്മീഷൻ ലെഡ്ജർ'
        : 'Manage products, grocery rates, services, and commission ledger',
      path: '/admin',
      altQuery: '/?view=admin',
    },
    {
      id: 'technician',
      title: isMl ? 'ടെക്നീഷ്യൻ പോർട്ടൽ' : 'Technician Portal',
      desc: isMl
        ? 'സർവീസ് ബുക്കിംഗുകൾ, പോർട്ടർ റൂട്ട്, വർക്ക് ചാർജ് എൻട്രി'
        : 'Service enquiries, pickup-to-drop map flow, work charges & ledger',
      path: '/technician',
      altQuery: '/?view=technician',
    },
    {
      id: 'delivery',
      title: isMl ? 'ഡെലിവറി പാർട്ണർ പോർട്ടൽ' : 'Delivery Partner Portal',
      desc: isMl
        ? 'ഓർഡർ പിക്കപ്പ്, ലൈവ് ലൊക്കേഷൻ ട്രാക്കിംഗ്, ഡെലിവറി'
        : 'Grocery & store dispatch, Porter pickup-to-drop & live GPS updates',
      path: '/delivery',
      altQuery: '/?view=delivery',
    },
  ];

  const handleCopy = (id: string, path: string) => {
    const fullUrl = `${origin}${path}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(prev => (prev === id ? null : prev)), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Staff and Partner Links"
    >
      <div className="theme-card border w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[var(--text-primary)]">
              {isMl ? 'സ്റ്റാഫ് / പാർട്ണർ ലിങ്കുകൾ' : 'Staff & Partner Direct Links'}
            </h2>
            <p className="text-xs opacity-70 mt-0.5">
              {isMl
                ? 'അഡ്മിൻ, ടെക്നീഷ്യൻ, ഡെലിവറി പോർട്ടലുകൾക്കുള്ള പ്രത്യേക ലിങ്കുകൾ'
                : 'Standalone portal URLs kept separate from the customer view'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close staff links"
            className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 font-bold text-sm cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="space-y-2.5">
          {links.map(item => (
            <div
              key={item.id}
              className="rounded-2xl border border-[var(--border-subtle)] p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="text-[11px] opacity-75 leading-snug mt-0.5">{item.desc}</p>
                </div>
                <Link
                  to={item.path}
                  onClick={onClose}
                  className="h-8 px-3 rounded-lg theme-cta-btn text-xs font-extrabold inline-flex items-center whitespace-nowrap shrink-0"
                >
                  {isMl ? 'തുറക്കുക →' : 'Open →'}
                </Link>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] text-[11px]">
                <span className="font-mono opacity-75 truncate">
                  {item.path} · {item.altQuery}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.path)}
                  className="font-bold theme-accent-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === item.id
                    ? isMl
                      ? '✓ പകർത്തി'
                      : '✓ Copied'
                    : isMl
                      ? 'ലിങ്ക് പകർത്തുക'
                      : 'Copy URL'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
