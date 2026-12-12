import { useState } from 'react';
import {
  APPAREL_FABRIC_PRESETS,
  APPAREL_FIT_PRESETS,
  APPAREL_SIZES,
  ELECTRONICS_PORTS,
  FOOTWEAR_SIZES,
  isFootwearCategory,
  type ProductSpecDraft,
  resolveActiveSpecType,
  type SpecTemplateType,
} from '../utils/categorySpecs';

interface DynamicCategorySpecsFieldsProps {
  categoryName: string;
  specs: ProductSpecDraft;
  onChange: (next: ProductSpecDraft) => void;
  compact?: boolean;
}

export default function DynamicCategorySpecsFields({
  categoryName,
  specs,
  onChange,
  compact = false,
}: DynamicCategorySpecsFieldsProps) {
  const [customSizeInput, setCustomSizeInput] = useState('');
  const activeType = resolveActiveSpecType(categoryName, specs.templateMode);
  const isFootwear = isFootwearCategory(categoryName);
  const baseSizes = isFootwear ? [...FOOTWEAR_SIZES, 'Free Size'] : [...APPAREL_SIZES, 'Free Size'];
  const sizeOptions = Array.from(new Set([...baseSizes, ...specs.availableSizes]));

  const toggleSize = (size: string) => {
    const exists = specs.availableSizes.includes(size);
    const nextSizes = exists
      ? specs.availableSizes.filter(s => s !== size)
      : [...specs.availableSizes, size];
    onChange({ ...specs, availableSizes: nextSizes });
  };

  const handleAddCustomSize = () => {
    const clean = customSizeInput.trim().toUpperCase().slice(0, 20);
    if (!clean) return;
    if (!specs.availableSizes.includes(clean)) {
      onChange({ ...specs, availableSizes: [...specs.availableSizes, clean] });
    }
    setCustomSizeInput('');
  };

  const titleByType: Record<SpecTemplateType, string> = {
    electronics: 'Electronics & Appliance Specifications',
    apparel: isFootwear ? 'Footwear Specifications' : 'Apparel & Clothing Specifications',
    general: 'Product Specifications & Highlights',
  };

  return (
    <div
      className={`rounded-2xl border p-3.5 space-y-3 ${
        activeType === 'electronics'
          ? 'bg-sky-50/70 border-sky-200'
          : activeType === 'apparel'
          ? 'bg-violet-50/70 border-violet-200'
          : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-gray-900 truncate">
            {titleByType[activeType]}
          </p>
          <p className="text-[11px] text-gray-600 truncate">
            Matched automatically for &ldquo;{categoryName || 'Selected Category'}&rdquo;
          </p>
        </div>

        {/* Compact Spec Template Mode Switcher */}
        <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-gray-200 shrink-0 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'electronics', label: 'Electronics' },
              { id: 'apparel', label: 'Apparel' },
              { id: 'general', label: 'General' },
            ] as const
          ).map(mode => {
            const active = specs.templateMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChange({ ...specs, templateMode: mode.id })}
                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeType === 'electronics' && (
        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-3 text-xs`}>
          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Brand / Company Name
            </label>
            <input
              type="text"
              placeholder="e.g. Amal Tech, Anker, Samsung"
              value={specs.brandName}
              onChange={e => onChange({ ...specs, brandName: e.target.value })}
              className="w-full p-2.5 border border-sky-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-sky-500 font-semibold"
            />
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Wattage (W)
            </label>
            <input
              type="text"
              placeholder="e.g. 65W or 1200W"
              value={specs.wattage}
              onChange={e => onChange({ ...specs, wattage: e.target.value })}
              className="w-full p-2.5 border border-sky-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-sky-500 font-bold tabular-nums"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {['20W', '33W', '45W', '65W', '100W', '120W'].map(w => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChange({ ...specs, wattage: w })}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer tabular-nums ${
                    specs.wattage.trim().toUpperCase() === w
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-sky-400'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Port / Connector Type
            </label>
            <input
              type="text"
              placeholder="e.g. USB-C, USB-A + USB-C, 3-Pin Plug"
              value={specs.portType}
              onChange={e => onChange({ ...specs, portType: e.target.value })}
              className="w-full p-2.5 border border-sky-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-sky-500 font-semibold"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {ELECTRONICS_PORTS.slice(0, 6).map(port => (
                <button
                  key={port}
                  type="button"
                  onClick={() => onChange({ ...specs, portType: port })}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer whitespace-nowrap ${
                    specs.portType.trim().toLowerCase() === port.toLowerCase()
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-sky-400'
                  }`}
                >
                  {port}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-bold text-gray-800">
              Warranty
            </label>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl border border-sky-200 bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...specs,
                      hasWarranty: true,
                      warrantyPeriod: specs.warrantyPeriod || '1 Year',
                    })
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                    specs.hasWarranty
                      ? 'bg-emerald-600 text-white'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...specs, hasWarranty: false })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer ${
                    !specs.hasWarranty
                      ? 'bg-slate-800 text-white'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  No
                </button>
              </div>

              {specs.hasWarranty && (
                <input
                  type="text"
                  placeholder="Period (e.g. 1 Year)"
                  value={specs.warrantyPeriod}
                  onChange={e => onChange({ ...specs, warrantyPeriod: e.target.value })}
                  className="flex-1 min-w-0 p-2 border border-sky-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                />
              )}
            </div>
            {specs.hasWarranty && (
              <div className="flex flex-wrap gap-1">
                {['6 Months', '1 Year', '2 Years', '3 Years'].map(period => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => onChange({ ...specs, hasWarranty: true, warrantyPeriod: period })}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer whitespace-nowrap ${
                      specs.warrantyPeriod.trim().toLowerCase() === period.toLowerCase()
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-white text-gray-700 border-gray-300 hover:border-emerald-400'
                    }`}
                  >
                    {period}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeType === 'apparel' && (
        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-3 text-xs`}>
          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Brand Name
            </label>
            <input
              type="text"
              placeholder="e.g. Amal Coolguard"
              value={specs.brandName}
              onChange={e => onChange({ ...specs, brandName: e.target.value })}
              className="w-full p-2.5 border border-violet-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-violet-500 font-semibold"
            />
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Available Sizes ({specs.availableSizes.length} selected)
            </label>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {sizeOptions.map(sz => {
                const selected = specs.availableSizes.includes(sz);
                return (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => toggleSize(sz)}
                    className={`min-w-[38px] h-8 px-2.5 rounded-lg text-xs font-extrabold border transition cursor-pointer whitespace-nowrap ${
                      selected
                        ? 'bg-violet-700 text-white border-violet-800 shadow-2xs'
                        : 'bg-white text-gray-700 border-gray-300 hover:border-violet-400'
                    }`}
                  >
                    {sz}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              <input
                type="text"
                placeholder="Add custom size (e.g. 4XL, 38)"
                value={customSizeInput}
                onChange={e => setCustomSizeInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSize();
                  }
                }}
                className="flex-1 p-1.5 px-2.5 text-[11px] border border-violet-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-violet-500 font-semibold"
              />
              <button
                type="button"
                onClick={handleAddCustomSize}
                className="px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white font-bold text-[10.5px] whitespace-nowrap cursor-pointer"
              >
                + Add Size
              </button>
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Material / Fabric Type
            </label>
            <input
              type="text"
              placeholder={
                isFootwear
                  ? 'e.g. Breathable Mesh & EVA Sole'
                  : 'e.g. Cotton, Rayon, Linen, Blend'
              }
              value={specs.fabricMaterial}
              onChange={e => onChange({ ...specs, fabricMaterial: e.target.value })}
              className="w-full p-2.5 border border-violet-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-violet-500 font-semibold"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {(isFootwear
                ? ['Breathable Mesh', 'EVA Cushion', 'Synthetic Leather']
                : APPAREL_FABRIC_PRESETS
              ).map(mat => (
                <button
                  key={mat}
                  type="button"
                  onClick={() => onChange({ ...specs, fabricMaterial: mat })}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer whitespace-nowrap ${
                    specs.fabricMaterial.trim().toLowerCase() === mat.toLowerCase()
                      ? 'bg-violet-700 text-white border-violet-800'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-violet-400'
                  }`}
                >
                  {mat}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-bold text-gray-800 mb-1">
              Fit &amp; Style Details
            </label>
            <input
              type="text"
              placeholder="e.g. Regular Fit, A-Line, Relaxed Fit"
              value={specs.fitDetails}
              onChange={e => onChange({ ...specs, fitDetails: e.target.value })}
              className="w-full p-2.5 border border-violet-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-violet-500 font-semibold"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {APPAREL_FIT_PRESETS.map(fit => (
                <button
                  key={fit}
                  type="button"
                  onClick={() => onChange({ ...specs, fitDetails: fit })}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer whitespace-nowrap ${
                    specs.fitDetails.trim().toLowerCase() === fit.toLowerCase()
                      ? 'bg-violet-700 text-white border-violet-800'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-violet-400'
                  }`}
                >
                  {fit}
                </button>
              ))}
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-gray-800 mb-1">
              Primary Color Label (if single color, or add multiple color variants below)
            </label>
            <input
              type="text"
              placeholder="e.g. Navy Blue, Emerald Green, Maroon"
              value={specs.color}
              onChange={e => onChange({ ...specs, color: e.target.value })}
              className="w-full p-2.5 border border-violet-200 rounded-xl bg-white outline-none focus:ring-2 focus:ring-violet-500 font-semibold"
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {['Black', 'Navy Blue', 'Emerald Green', 'Maroon', 'White', 'Olive'].map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChange({ ...specs, color: c })}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer whitespace-nowrap ${
                    specs.color.trim().toLowerCase() === c.toLowerCase()
                      ? 'bg-violet-700 text-white border-violet-800'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-violet-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeType === 'general' && (
        <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-3'} gap-3 text-xs`}>
          <div>
            <label className="block font-bold text-gray-800 mb-1">Brand Name</label>
            <input
              type="text"
              placeholder="e.g. Amal Coolguard"
              value={specs.brandName}
              onChange={e => onChange({ ...specs, brandName: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-xl bg-white outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-800 mb-1">Material / Finish</label>
            <input
              type="text"
              placeholder="e.g. Heavy Duty / Stainless Steel"
              value={specs.fabricMaterial}
              onChange={e => onChange({ ...specs, fabricMaterial: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-xl bg-white outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-800 mb-1">Color</label>
            <input
              type="text"
              placeholder="e.g. Matte Black"
              value={specs.color}
              onChange={e => onChange({ ...specs, color: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-xl bg-white outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
            />
          </div>
        </div>
      )}

      <div className="text-xs pt-0.5">
        <label className="block font-bold text-gray-700 mb-1">
          Additional Highlights (optional, comma separated)
        </label>
        <input
          type="text"
          placeholder={
            activeType === 'electronics'
              ? 'e.g. Over-Heat Protection, BIS Certified, Type-C Cable Included'
              : 'e.g. UV Sun Protection, Lightweight & Breathable, Washable'
          }
          value={specs.extraHighlights}
          onChange={e => onChange({ ...specs, extraHighlights: e.target.value })}
          className="w-full p-2 border border-gray-300 rounded-xl bg-white outline-none focus:ring-2 focus:ring-blue-500 text-xs"
        />
      </div>
    </div>
  );
}
