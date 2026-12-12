import { useState } from 'react';
import type { ProductColorVariant } from '../data/mockProducts';
import { uploadDataUrlToStorage } from '../firebase';
import { compressImageToTargetKB, getImageExtensionFromDataUrl } from '../utils/storeSync';

interface DressVariantsEditorProps {
  variants: ProductColorVariant[];
  defaultPrice: number;
  defaultDiscountPrice: number;
  defaultImageUrl?: string;
  onChange: (next: ProductColorVariant[]) => void;
  compact?: boolean;
}

const COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: 'Navy Blue', hex: '#1E3A8A' },
  { name: 'Emerald Green', hex: '#065F46' },
  { name: 'Maroon', hex: '#7F1D1D' },
  { name: 'Jet Black', hex: '#111827' },
  { name: 'Ivory White', hex: '#F8FAFC' },
  { name: 'Rose Pink', hex: '#BE185D' },
  { name: 'Sky Blue', hex: '#0284C7' },
  { name: 'Mustard Yellow', hex: '#CA8A04' },
  { name: 'Beige', hex: '#D6C7B2' },
  { name: 'Olive', hex: '#4D5D3B' },
  { name: 'Wine Purple', hex: '#581C87' },
  { name: 'Teal', hex: '#0F766E' },
];

export default function DressVariantsEditor({
  variants,
  defaultPrice,
  defaultDiscountPrice,
  defaultImageUrl = '',
  onChange,
  compact = false,
}: DressVariantsEditorProps) {
  const [uploadingVariantId, setUploadingVariantId] = useState<string | null>(null);

  const resolvedBasePrice = Math.max(0, Number(defaultPrice || 1999));
  const resolvedOfferPrice = Math.max(0, Number(defaultDiscountPrice || resolvedBasePrice));

  const addVariant = (colorName = '', swatchHex = '#1E3A8A') => {
    const id = `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextIdx = variants.length + 1;
    onChange([
      ...variants,
      {
        id,
        colorName: colorName || `Color ${nextIdx}`,
        swatchHex,
        imageUrl: variants.length === 0 ? defaultImageUrl : '',
        price: resolvedBasePrice,
        discountPrice: resolvedOfferPrice,
      },
    ]);
  };

  const updateVariant = (id: string, patch: Partial<ProductColorVariant>) => {
    onChange(variants.map(v => (v.id === id ? { ...v, ...patch } : v)));
  };

  const removeVariant = (id: string) => {
    onChange(variants.filter(v => v.id !== id));
  };

  const makePrimaryVariant = (id: string) => {
    const target = variants.find(v => v.id === id);
    if (!target) return;
    onChange([target, ...variants.filter(v => v.id !== id)]);
  };

  const handleVariantPhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    variantId: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVariantId(variantId);
    try {
      const compressed = await compressImageToTargetKB(file, 10);
      const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
      const cloudUrl = await uploadDataUrlToStorage(
        compressed.dataUrl,
        `products/variants/var_${Date.now()}.${ext}`
      );
      updateVariant(variantId, { imageUrl: cloudUrl || compressed.dataUrl });
    } catch {
      // Keep previous image if compression fails
    } finally {
      setUploadingVariantId(null);
      e.target.value = '';
    }
  };

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5 sm:p-4 space-y-3 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-xs sm:text-sm font-extrabold text-rose-950 flex items-center gap-1.5">
            <span>Color Variants &amp; Per-Color Pricing</span>
            <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-extrabold tabular-nums">
              {variants.length} {variants.length === 1 ? 'color' : 'colors'}
            </span>
          </h3>
          <p className="text-[11px] text-rose-800/80 mt-0.5">
            Add each dress color with its own photo and price. Customers can tap colors on the product page to switch photos &amp; prices live.
          </p>
        </div>

        <button
          type="button"
          onClick={() => addVariant('', '#2563EB')}
          className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-2xs transition whitespace-nowrap shrink-0 cursor-pointer"
        >
          + Add Color Variant
        </button>
      </div>

      {/* Quick Color Presets */}
      <div className="space-y-1">
        <span className="text-[10.5px] font-bold text-rose-900/80 block">
          Quick Add Popular Dress Colors:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {COLOR_PRESETS.map(preset => {
            const alreadyAdded = variants.some(
              v => v.colorName.trim().toLowerCase() === preset.name.toLowerCase()
            );
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  if (!alreadyAdded) addVariant(preset.name, preset.hex);
                }}
                disabled={alreadyAdded}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition whitespace-nowrap cursor-pointer ${
                  alreadyAdded
                    ? 'bg-rose-100/80 text-rose-700 border-rose-300 opacity-65 cursor-default'
                    : 'bg-white text-gray-800 border-gray-200 hover:border-rose-400 hover:bg-rose-50'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: preset.hex }}
                />
                <span>{alreadyAdded ? `✓ ${preset.name}` : `+ ${preset.name}`}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Added Variant Rows */}
      {variants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-rose-300 bg-white/80 p-3 text-center text-[11px] font-semibold text-gray-600">
          No color variants added yet. Click any color preset above or &ldquo;+ Add Color Variant&rdquo; to set separate photos and prices for each color.
        </div>
      ) : (
        <div className="space-y-2.5">
          {variants.map((variant, idx) => {
            const pctOff =
              variant.price > 0 && variant.discountPrice < variant.price
                ? Math.round(((variant.price - variant.discountPrice) / variant.price) * 100)
                : 0;
            const isUploadingThis = uploadingVariantId === variant.id;

            return (
              <div
                key={variant.id}
                className="bg-white rounded-xl border border-rose-200 p-3 shadow-2xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10.5px] font-extrabold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md tabular-nums">
                      #{idx + 1}
                    </span>
                    <label
                      title="Pick swatch color"
                      className="relative w-7 h-7 rounded-lg border border-gray-300 overflow-hidden shrink-0 cursor-pointer"
                      style={{ backgroundColor: variant.swatchHex || '#1E3A8A' }}
                    >
                      <input
                        type="color"
                        value={variant.swatchHex || '#1E3A8A'}
                        onChange={e => updateVariant(variant.id, { swatchHex: e.target.value })}
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      placeholder="Color name (e.g. Navy Blue)"
                      value={variant.colorName}
                      onChange={e => updateVariant(variant.id, { colorName: e.target.value })}
                      className="min-w-[140px] sm:min-w-[180px] p-1.5 px-2.5 border border-gray-300 rounded-lg font-bold text-gray-900 bg-gray-50 outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => makePrimaryVariant(variant.id)}
                        className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold cursor-pointer"
                      >
                        ★ Default
                      </button>
                    )}
                    {idx === 0 && (
                      <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                        Default Color
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeVariant(variant.id)}
                      className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-[10px] font-extrabold cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    compact ? 'sm:grid-cols-12' : 'md:grid-cols-12'
                  } gap-2.5 items-center`}
                >
                  {/* Thumbnail + Upload */}
                  <div className="sm:col-span-6 flex items-center gap-2.5">
                    <div className="w-14 h-14 rounded-xl border border-gray-200 bg-gray-50 overflow-hidden shrink-0 flex items-center justify-center">
                      {variant.imageUrl ? (
                        <img
                          src={variant.imageUrl}
                          alt={variant.colorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center"
                        />
                      ) : (
                        <span className="text-[10px] font-bold text-gray-400 text-center px-1">
                          No Photo
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <label className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[10.5px] cursor-pointer whitespace-nowrap shrink-0">
                          {isUploadingThis ? 'Uploading...' : '📷 Upload Photo'}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={e => handleVariantPhotoUpload(e, variant.id)}
                            className="hidden"
                          />
                        </label>
                        {variant.imageUrl && (
                          <button
                            type="button"
                            onClick={() => updateVariant(variant.id, { imageUrl: '' })}
                            className="text-[10px] font-bold text-red-600 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="Or paste photo URL for this color"
                        value={variant.imageUrl}
                        onChange={e => updateVariant(variant.id, { imageUrl: e.target.value })}
                        className="w-full p-1.5 px-2 border border-gray-300 rounded-lg bg-white text-[11px] outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                  </div>

                  {/* Per-color Price & Offer Price */}
                  <div className="sm:col-span-6 grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-600 mb-0.5">
                        Original Price ₹
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={variant.price || ''}
                        onChange={e =>
                          updateVariant(variant.id, {
                            price: Math.max(0, Number(e.target.value || 0)),
                          })
                        }
                        className="w-full p-2 border border-gray-300 rounded-lg bg-gray-50 font-bold text-gray-900 tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <label className="text-[10px] font-bold text-gray-600">
                          Offer Price ₹
                        </label>
                        {pctOff > 0 && (
                          <span className="text-[9.5px] font-extrabold text-emerald-700 tabular-nums">
                            {pctOff}% OFF
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={variant.discountPrice || ''}
                        onChange={e =>
                          updateVariant(variant.id, {
                            discountPrice: Math.max(0, Number(e.target.value || 0)),
                          })
                        }
                        className="w-full p-2 border border-rose-300 rounded-lg bg-rose-50/40 font-extrabold text-blue-700 tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
