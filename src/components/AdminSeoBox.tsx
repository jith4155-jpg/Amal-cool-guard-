import { useEffect, useState } from 'react';
import {
  DEFAULT_SEO_DETAILS,
  applySeoMetadataToHead,
  hasCustomSeoDetails,
} from '../utils/seoManager';
import { DEFAULT_STORE_BASE_URL, type StorePaymentSettings } from '../utils/storeSync';

interface AdminSeoBoxProps {
  paymentSettings: StorePaymentSettings;
  onSaveSeoDetails: (nextSeo: {
    seoTitle: string;
    seoDescription: string;
    seoKeywords: string;
  }) => Promise<void>;
}

export default function AdminSeoBox({
  paymentSettings,
  onSaveSeoDetails,
}: AdminSeoBoxProps) {
  const [seoTitle, setSeoTitle] = useState<string>(() => paymentSettings.seoTitle || '');
  const [seoDescription, setSeoDescription] = useState<string>(
    () => paymentSettings.seoDescription || ''
  );
  const [seoKeywords, setSeoKeywords] = useState<string>(
    () => paymentSettings.seoKeywords || ''
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isDirty) return;
    setSeoTitle(paymentSettings.seoTitle || '');
    setSeoDescription(paymentSettings.seoDescription || '');
    setSeoKeywords(paymentSettings.seoKeywords || '');
  }, [
    paymentSettings.seoTitle,
    paymentSettings.seoDescription,
    paymentSettings.seoKeywords,
    isDirty,
  ]);

  const effectiveTitle = seoTitle.trim() || DEFAULT_SEO_DETAILS.title;
  const effectiveDescription = seoDescription.trim() || DEFAULT_SEO_DETAILS.description;
  const effectiveKeywords = seoKeywords.trim() || DEFAULT_SEO_DETAILS.keywords;
  const displayDomain = (paymentSettings.storeBaseUrl || DEFAULT_STORE_BASE_URL)
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

  const handleSave = async () => {
    setSaving(true);
    setSavedFeedback(null);
    const cleaned = {
      seoTitle: seoTitle.trim().slice(0, 120),
      seoDescription: seoDescription.trim().slice(0, 320),
      seoKeywords: seoKeywords.trim().slice(0, 500),
    };
    try {
      await onSaveSeoDetails(cleaned);
      applySeoMetadataToHead({ ...paymentSettings, ...cleaned });
      setIsDirty(false);
      setSavedFeedback(
        'Search details saved! Page title, meta description, keywords, Open Graph, and JSON-LD schema are now live.'
      );
      setTimeout(() => setSavedFeedback(null), 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    setSavedFeedback(null);
    setSeoTitle('');
    setSeoDescription('');
    setSeoKeywords('');
    const cleared = {
      seoTitle: '',
      seoDescription: '',
      seoKeywords: '',
    };
    try {
      await onSaveSeoDetails(cleared);
      applySeoMetadataToHead({ ...paymentSettings, ...cleared });
      setIsDirty(false);
      setSavedFeedback('Reset to default brand search details.');
      setTimeout(() => setSavedFeedback(null), 4000);
    } finally {
      setSaving(false);
    }
  };

  const isCustomized = hasCustomSeoDetails({
    seoTitle: seoTitle || paymentSettings.seoTitle,
    seoDescription: seoDescription || paymentSettings.seoDescription,
    seoKeywords: seoKeywords || paymentSettings.seoKeywords,
  });

  return (
    <div className="bg-white p-5 sm:p-6 rounded-3xl shadow-sm border border-indigo-200 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-gray-900 flex items-center gap-2">
            <span>🔍</span> Google Search / SEO Details
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            Type your brand&apos;s title, description, and keywords below. Saving updates the live{' '}
            <code className="font-mono bg-slate-100 px-1 py-0.5 rounded text-[11px]">&lt;head&gt;</code>{' '}
            tags, Open Graph share cards, and JSON-LD schema automatically.
          </p>
        </div>
        <span
          className={`text-[10px] font-black uppercase tracking-wide px-2.5 py-1 rounded-full border shrink-0 ${
            isCustomized
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}
        >
          {isCustomized ? 'Custom Active' : 'Using Defaults'}
        </span>
      </div>

      {/* Live Google Search Snippet Preview */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-1">
        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
          Google Search Preview
        </p>
        <p className="text-[11px] text-slate-600 font-medium truncate">
          https://{displayDomain || 'amalcoolguard.in'}
        </p>
        <p className="text-sm sm:text-base font-bold text-[#1a0dab] leading-snug line-clamp-1">
          {effectiveTitle}
        </p>
        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
          {effectiveDescription}
        </p>
        <p className="text-[10.5px] text-slate-500 pt-1 truncate">
          <span className="font-bold text-slate-600">Keywords:</span> {effectiveKeywords}
        </p>
      </div>

      {savedFeedback && (
        <div
          role="status"
          className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-bold flex items-center gap-2"
        >
          <span>✓</span>
          <span>{savedFeedback}</span>
        </div>
      )}

      <div className="space-y-3.5 text-xs">
        {/* Search Title */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="admin-seo-title" className="font-bold text-gray-800">
              Search Title (<code className="font-mono text-[11px]">&lt;title&gt;</code> &amp;{' '}
              <code className="font-mono text-[11px]">og:title</code>)
            </label>
            <span className="text-[10.5px] font-semibold text-gray-500 tabular-nums">
              {effectiveTitle.length}/120 chars (30–60 ideal)
            </span>
          </div>
          <input
            id="admin-seo-title"
            type="text"
            maxLength={120}
            value={seoTitle}
            onChange={e => {
              setSeoTitle(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_SEO_DETAILS.title}
            className="w-full p-3 border border-gray-300 rounded-xl bg-gray-50 focus:bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* Search Description */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="admin-seo-description" className="font-bold text-gray-800">
              Search Description (<code className="font-mono text-[11px]">meta description</code> &amp;{' '}
              <code className="font-mono text-[11px]">og:description</code>)
            </label>
            <span className="text-[10.5px] font-semibold text-gray-500 tabular-nums">
              {effectiveDescription.length}/320 chars (120–160 ideal)
            </span>
          </div>
          <textarea
            id="admin-seo-description"
            rows={3}
            maxLength={320}
            value={seoDescription}
            onChange={e => {
              setSeoDescription(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_SEO_DETAILS.description}
            className="w-full p-3 border border-gray-300 rounded-xl bg-gray-50 focus:bg-white font-medium text-gray-900 outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>

        {/* Brand Keywords / Highlights */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="admin-seo-keywords" className="font-bold text-gray-800">
              Brand Keywords / Highlights (<code className="font-mono text-[11px]">meta keywords</code>{' '}
              &amp; JSON-LD schema)
            </label>
            <span className="text-[10.5px] font-semibold text-gray-500 tabular-nums">
              {effectiveKeywords.length}/500 chars
            </span>
          </div>
          <textarea
            id="admin-seo-keywords"
            rows={2}
            maxLength={500}
            value={seoKeywords}
            onChange={e => {
              setSeoKeywords(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_SEO_DETAILS.keywords}
            className="w-full p-3 border border-gray-300 rounded-xl bg-gray-50 focus:bg-white font-medium text-gray-900 outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
          <p className="text-[11px] text-gray-500">
            Separate keywords or brand highlights with commas (leave any field blank to keep the default value).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-extrabold text-xs px-5 py-3 rounded-xl shadow transition cursor-pointer active:scale-[0.99]"
        >
          {saving ? 'Saving Search Details...' : '💾 Save Search Details'}
        </button>
        {isCustomized && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetDefaults()}
            className="bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-bold text-xs px-4 py-3 rounded-xl border border-slate-200 transition cursor-pointer"
          >
            ↺ Reset to Defaults
          </button>
        )}
      </div>
    </div>
  );
}
