import { useEffect, useState } from 'react';
import {
  DEFAULT_BRAND_DETAILS,
  hasCustomBrandDetails,
  type StorePaymentSettings,
} from '../utils/storeSync';

interface AdminBrandDetailsBoxProps {
  paymentSettings: StorePaymentSettings;
  onSaveBrandDetails: (nextDetails: {
    brandInfoTitle: string;
    brandInfoFounder: string;
    brandInfoMainProduct: string;
    brandInfoOtherItems: string;
    brandInfoComingLater: string;
  }) => Promise<void>;
}

export default function AdminBrandDetailsBox({
  paymentSettings,
  onSaveBrandDetails,
}: AdminBrandDetailsBoxProps) {
  const [brandInfoTitle, setBrandInfoTitle] = useState<string>(
    () => paymentSettings.brandInfoTitle || DEFAULT_BRAND_DETAILS.ml.title
  );
  const [brandInfoFounder, setBrandInfoFounder] = useState<string>(
    () => paymentSettings.brandInfoFounder || DEFAULT_BRAND_DETAILS.ml.founder
  );
  const [brandInfoMainProduct, setBrandInfoMainProduct] = useState<string>(
    () => paymentSettings.brandInfoMainProduct || DEFAULT_BRAND_DETAILS.ml.mainProduct
  );
  const [brandInfoOtherItems, setBrandInfoOtherItems] = useState<string>(
    () => paymentSettings.brandInfoOtherItems || DEFAULT_BRAND_DETAILS.ml.otherItems
  );
  const [brandInfoComingLater, setBrandInfoComingLater] = useState<string>(
    () => paymentSettings.brandInfoComingLater || DEFAULT_BRAND_DETAILS.ml.comingLater
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isDirty) return;
    setBrandInfoTitle(paymentSettings.brandInfoTitle || DEFAULT_BRAND_DETAILS.ml.title);
    setBrandInfoFounder(paymentSettings.brandInfoFounder || DEFAULT_BRAND_DETAILS.ml.founder);
    setBrandInfoMainProduct(
      paymentSettings.brandInfoMainProduct || DEFAULT_BRAND_DETAILS.ml.mainProduct
    );
    setBrandInfoOtherItems(
      paymentSettings.brandInfoOtherItems || DEFAULT_BRAND_DETAILS.ml.otherItems
    );
    setBrandInfoComingLater(
      paymentSettings.brandInfoComingLater || DEFAULT_BRAND_DETAILS.ml.comingLater
    );
  }, [
    paymentSettings.brandInfoTitle,
    paymentSettings.brandInfoFounder,
    paymentSettings.brandInfoMainProduct,
    paymentSettings.brandInfoOtherItems,
    paymentSettings.brandInfoComingLater,
    isDirty,
  ]);

  const effectiveTitle = brandInfoTitle.trim() || DEFAULT_BRAND_DETAILS.ml.title;
  const effectiveFounder = brandInfoFounder.trim() || DEFAULT_BRAND_DETAILS.ml.founder;
  const effectiveMainProduct = brandInfoMainProduct.trim() || DEFAULT_BRAND_DETAILS.ml.mainProduct;
  const effectiveOtherItems = brandInfoOtherItems.trim() || DEFAULT_BRAND_DETAILS.ml.otherItems;
  const effectiveComingLater = brandInfoComingLater.trim() || DEFAULT_BRAND_DETAILS.ml.comingLater;

  const isCustomized = hasCustomBrandDetails(paymentSettings);

  const handleSave = async () => {
    setSaving(true);
    setSavedFeedback(null);
    const cleaned = {
      brandInfoTitle: (brandInfoTitle.trim() || DEFAULT_BRAND_DETAILS.ml.title).slice(0, 200),
      brandInfoFounder: (brandInfoFounder.trim() || DEFAULT_BRAND_DETAILS.ml.founder).slice(0, 200),
      brandInfoMainProduct: (
        brandInfoMainProduct.trim() || DEFAULT_BRAND_DETAILS.ml.mainProduct
      ).slice(0, 500),
      brandInfoOtherItems: (brandInfoOtherItems.trim() || DEFAULT_BRAND_DETAILS.ml.otherItems).slice(
        0,
        600
      ),
      brandInfoComingLater: (
        brandInfoComingLater.trim() || DEFAULT_BRAND_DETAILS.ml.comingLater
      ).slice(0, 500),
    };
    try {
      await onSaveBrandDetails(cleaned);
      setIsDirty(false);
      setSavedFeedback(
        'Storefront Brand Details saved! The info box below the storefront products is now updated.'
      );
      setTimeout(() => setSavedFeedback(null), 5000);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    setSavedFeedback(null);
    setBrandInfoTitle(DEFAULT_BRAND_DETAILS.ml.title);
    setBrandInfoFounder(DEFAULT_BRAND_DETAILS.ml.founder);
    setBrandInfoMainProduct(DEFAULT_BRAND_DETAILS.ml.mainProduct);
    setBrandInfoOtherItems(DEFAULT_BRAND_DETAILS.ml.otherItems);
    setBrandInfoComingLater(DEFAULT_BRAND_DETAILS.ml.comingLater);

    const cleared = {
      brandInfoTitle: '',
      brandInfoFounder: '',
      brandInfoMainProduct: '',
      brandInfoOtherItems: '',
      brandInfoComingLater: '',
    };
    try {
      await onSaveBrandDetails(cleared);
      setIsDirty(false);
      setSavedFeedback('Restored default Storefront Brand Details.');
      setTimeout(() => setSavedFeedback(null), 4000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white p-3 sm:p-4 rounded-2xl shadow-sm border border-slate-200 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-gray-900 flex items-center gap-1.5">
            <span>🪧</span> Storefront Brand Details / Footer Info Box
          </h3>
          <p className="text-[11px] text-gray-500 mt-0.5">
            Edit the exact details shown inside the info box below the product grid on the storefront.
          </p>
        </div>
        <span
          className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full border shrink-0 ${
            isCustomized
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}
        >
          {isCustomized ? 'Custom Saved' : 'Default Active'}
        </span>
      </div>

      {/* Live Compact Preview */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 sm:p-3 space-y-1.5 text-[11px] text-slate-700">
        <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
          Storefront Box Preview
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <div>
            <span className="text-[10px] font-bold text-slate-500 block">Brand</span>
            <span className="font-bold text-slate-900">{effectiveTitle}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-slate-500 block">Founder &amp; Location</span>
            <span className="font-bold text-slate-900">{effectiveFounder}</span>
          </div>
          <div className="sm:col-span-2">
            <span className="text-[10px] font-bold text-slate-500 block">Main Product</span>
            <span className="font-medium text-slate-800">{effectiveMainProduct}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-slate-500 block">Other Products</span>
            <span className="font-medium text-slate-800 line-clamp-2">{effectiveOtherItems}</span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-slate-500 block">Coming Later</span>
            <span className="font-medium text-slate-800 line-clamp-2">{effectiveComingLater}</span>
          </div>
        </div>
      </div>

      {savedFeedback && (
        <div
          role="status"
          className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-xl text-[11px] font-bold flex items-center gap-2"
        >
          <span>✓</span>
          <span>{savedFeedback}</span>
        </div>
      )}

      <div className="space-y-2.5 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="brand-info-title" className="font-bold text-gray-800 text-[11px]">
                Brand Name &amp; Launch Note
              </label>
              <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
                {brandInfoTitle.length}/200
              </span>
            </div>
            <input
              id="brand-info-title"
              type="text"
              maxLength={200}
              value={brandInfoTitle}
              onChange={e => {
                setBrandInfoTitle(e.target.value);
                setIsDirty(true);
              }}
              placeholder={DEFAULT_BRAND_DETAILS.ml.title}
              className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 focus:bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="brand-info-founder" className="font-bold text-gray-800 text-[11px]">
                Founder &amp; Location
              </label>
              <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
                {brandInfoFounder.length}/200
              </span>
            </div>
            <input
              id="brand-info-founder"
              type="text"
              maxLength={200}
              value={brandInfoFounder}
              onChange={e => {
                setBrandInfoFounder(e.target.value);
                setIsDirty(true);
              }}
              placeholder={DEFAULT_BRAND_DETAILS.ml.founder}
              className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 focus:bg-white font-bold text-gray-900 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="brand-info-main-product" className="font-bold text-gray-800 text-[11px]">
              Main Product
            </label>
            <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
              {brandInfoMainProduct.length}/500
            </span>
          </div>
          <textarea
            id="brand-info-main-product"
            rows={2}
            maxLength={500}
            value={brandInfoMainProduct}
            onChange={e => {
              setBrandInfoMainProduct(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_BRAND_DETAILS.ml.mainProduct}
            className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 focus:bg-white font-medium text-gray-900 outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="brand-info-other-items" className="font-bold text-gray-800 text-[11px]">
              Other Products
            </label>
            <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
              {brandInfoOtherItems.length}/600
            </span>
          </div>
          <textarea
            id="brand-info-other-items"
            rows={2}
            maxLength={600}
            value={brandInfoOtherItems}
            onChange={e => {
              setBrandInfoOtherItems(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_BRAND_DETAILS.ml.otherItems}
            className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 focus:bg-white font-medium text-gray-900 outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="brand-info-coming-later" className="font-bold text-gray-800 text-[11px]">
              Coming Later
            </label>
            <span className="text-[10px] font-semibold text-gray-500 tabular-nums">
              {brandInfoComingLater.length}/500
            </span>
          </div>
          <textarea
            id="brand-info-coming-later"
            rows={2}
            maxLength={500}
            value={brandInfoComingLater}
            onChange={e => {
              setBrandInfoComingLater(e.target.value);
              setIsDirty(true);
            }}
            placeholder={DEFAULT_BRAND_DETAILS.ml.comingLater}
            className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 focus:bg-white font-medium text-gray-900 outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-extrabold text-xs px-4 py-2 rounded-lg shadow transition cursor-pointer active:scale-[0.99]"
        >
          {saving ? 'Saving...' : '💾 Save Brand Details'}
        </button>
        {isCustomized && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetDefaults()}
            className="bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 font-bold text-xs px-3 py-2 rounded-lg border border-slate-200 transition cursor-pointer"
          >
            ↺ Reset
          </button>
        )}
      </div>
    </div>
  );
}
