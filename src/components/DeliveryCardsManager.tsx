import { useState } from 'react';
import { uploadDataUrlToStorage } from '../firebase';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
  type DeliveryBannerCard,
  type StorePaymentSettings,
} from '../utils/storeSync';

interface DeliveryCardsManagerProps {
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
    successMsg?: string
  ) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
  requestConfirm: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

const THEME_STYLES: Record<
  NonNullable<DeliveryBannerCard['theme']>,
  { label: string; bg: string; badgeBg: string; swatch: string }
> = {
  teal: {
    label: 'Teal',
    bg: 'from-[#007f66] via-[#009578] to-[#005f4c]',
    badgeBg: 'bg-amber-300 text-slate-950',
    swatch: 'bg-[#007f66]',
  },
  emerald: {
    label: 'Emerald',
    bg: 'from-emerald-700 via-emerald-600 to-teal-700',
    badgeBg: 'bg-white text-emerald-900',
    swatch: 'bg-emerald-600',
  },
  amber: {
    label: 'Amber',
    bg: 'from-amber-600 via-orange-500 to-amber-700',
    badgeBg: 'bg-slate-950 text-amber-300',
    swatch: 'bg-amber-500',
  },
  sky: {
    label: 'Ocean Blue',
    bg: 'from-sky-700 via-blue-600 to-indigo-700',
    badgeBg: 'bg-amber-300 text-slate-950',
    swatch: 'bg-sky-600',
  },
  slate: {
    label: 'Charcoal',
    bg: 'from-slate-900 via-slate-800 to-slate-700',
    badgeBg: 'bg-emerald-400 text-slate-950',
    swatch: 'bg-slate-800',
  },
};

const EMPTY_FORM = {
  badge: 'BONUS OFFER',
  title: '',
  subtitle: '',
  highlight: '',
  theme: 'teal' as NonNullable<DeliveryBannerCard['theme']>,
  imageUrl: '',
  visible: true,
};

export default function DeliveryCardsManager({
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: DeliveryCardsManagerProps) {
  const cards: DeliveryBannerCard[] = Array.isArray(paymentSettings.deliveryCards)
    ? paymentSettings.deliveryCards
    : [];

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleEdit = (card: DeliveryBannerCard) => {
    setEditingId(card.id);
    setForm({
      badge: card.badge || '',
      title: card.title || '',
      subtitle: card.subtitle || '',
      highlight: card.highlight || '',
      theme: card.theme || 'teal',
      imageUrl: card.imageUrl || '',
      visible: card.visible !== false,
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressImageToTargetKB(file, 95);
      const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
      const uploadedUrl = await uploadDataUrlToStorage(
        compressed.dataUrl,
        `delivery_cards/card_${Date.now()}.${ext}`
      );
      if (!uploadedUrl) {
        showToast('Could not upload banner image. Please paste an HTTPS image URL.', 'error');
        return;
      }
      setForm(prev => ({ ...prev, imageUrl: uploadedUrl }));
      showToast('Banner image uploaded!');
    } catch {
      showToast('Could not upload banner image. Paste an HTTPS image URL instead.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      showToast('Please enter a card title.', 'error');
      return;
    }
    if (!editingId && cards.length >= 20) {
      showToast('Maximum 20 banner cards allowed.', 'error');
      return;
    }
    setSaving(true);
    try {
      const cardData: DeliveryBannerCard = {
        id: editingId || `dcard_${Date.now()}`,
        badge: form.badge.trim().slice(0, 40),
        title: title.slice(0, 100),
        subtitle: form.subtitle.trim().slice(0, 200),
        highlight: form.highlight.trim().slice(0, 40),
        theme: form.theme,
        imageUrl: form.imageUrl.trim().slice(0, 2000),
        visible: form.visible,
      };
      const nextCards = editingId
        ? cards.map(c => (c.id === editingId ? cardData : c))
        : [...cards, cardData];

      await savePaymentSettingsDirect(
        prev => ({ ...prev, deliveryCards: nextCards }),
        editingId ? 'Banner card updated!' : 'New banner card added!'
      );
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVisible = async (card: DeliveryBannerCard) => {
    const nextCards = cards.map(c =>
      c.id === card.id ? { ...c, visible: c.visible === false } : c
    );
    await savePaymentSettingsDirect(
      prev => ({ ...prev, deliveryCards: nextCards }),
      card.visible === false ? 'Banner card shown!' : 'Banner card hidden.'
    );
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= cards.length) return;
    const nextCards = [...cards];
    const [moved] = nextCards.splice(index, 1);
    nextCards.splice(target, 0, moved);
    await savePaymentSettingsDirect(
      prev => ({ ...prev, deliveryCards: nextCards }),
      'Card order updated!'
    );
  };

  const handleDelete = (card: DeliveryBannerCard) => {
    requestConfirm({
      title: 'Delete Banner Card',
      message: `Remove "${card.title}" from the swipeable card carousel?`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        const nextCards = cards.filter(c => c.id !== card.id);
        await savePaymentSettingsDirect(
          prev => ({ ...prev, deliveryCards: nextCards }),
          'Banner card deleted.'
        );
        if (editingId === card.id) resetForm();
      },
    });
  };

  const previewTheme = THEME_STYLES[form.theme] || THEME_STYLES.teal;

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm text-gray-900">
              Swipeable Rider Banner Cards ({cards.length}/20)
            </h3>
            <p className="text-[11px] text-gray-500">
              Add, edit, hide, reorder, or delete promo and update cards for Daily Mart dispatch riders.
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {/* Live Card Preview */}
        <div
          className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${previewTheme.bg} text-white p-4 min-h-[120px] flex items-center justify-between gap-3 shadow-sm`}
        >
          {form.imageUrl && (
            <img
              src={form.imageUrl}
              alt="Card background preview"
              className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
            />
          )}
          <div className="relative z-10 min-w-0 space-y-1">
            {form.badge && (
              <span
                className={`inline-block text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${previewTheme.badgeBg}`}
              >
                {form.badge}
              </span>
            )}
            <p className="font-black text-base sm:text-lg leading-tight break-words">
              {form.title || 'Card Title Preview'}
            </p>
            <p className="text-xs text-white/90 leading-snug break-words">
              {form.subtitle || 'Short offer or Daily Mart grocery update message'}
            </p>
          </div>
          {form.highlight && (
            <div className="relative z-10 shrink-0 bg-white/95 text-slate-950 rounded-xl px-3 py-2 text-center shadow-sm">
              <p className="font-black text-base sm:text-xl leading-none whitespace-nowrap">
                {form.highlight}
              </p>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="font-bold text-gray-700">Badge Label (optional)</span>
            <input
              type="text"
              maxLength={40}
              value={form.badge}
              onChange={e => setForm(prev => ({ ...prev, badge: e.target.value }))}
              placeholder="e.g. BONUS OFFER"
              className="w-full p-2.5 rounded-lg border border-gray-200 bg-gray-50 font-semibold"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold text-gray-700">Right Highlight Box (optional)</span>
            <input
              type="text"
              maxLength={40}
              value={form.highlight}
              onChange={e => setForm(prev => ({ ...prev, highlight: e.target.value }))}
              placeholder="e.g. ₹25 EXTRA"
              className="w-full p-2.5 rounded-lg border border-gray-200 bg-gray-50 font-semibold"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="font-bold text-gray-700">Card Title *</span>
            <input
              type="text"
              required
              maxLength={100}
              value={form.title}
              onChange={e => setForm(prev => ({ ...prev, title: e.target.value }))}
              placeholder="e.g. Daily Mart Grocery Bonus"
              className="w-full p-2.5 rounded-lg border border-gray-200 bg-gray-50 font-bold"
            />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="font-bold text-gray-700">Subtitle / Details</span>
            <textarea
              rows={2}
              maxLength={200}
              value={form.subtitle}
              onChange={e => setForm(prev => ({ ...prev, subtitle: e.target.value }))}
              placeholder="e.g. Complete 10 grocery deliveries today and earn extra payout."
              className="w-full p-2.5 rounded-lg border border-gray-200 bg-gray-50"
            />
          </label>

          <div className="space-y-1">
            <span className="font-bold text-gray-700 block">Card Color Theme</span>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(THEME_STYLES) as Array<NonNullable<DeliveryBannerCard['theme']>>).map(
                key => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setForm(prev => ({ ...prev, theme: key }))}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
                      form.theme === key
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-gray-200 bg-white text-gray-700'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full ${THEME_STYLES[key].swatch}`} />
                    {THEME_STYLES[key].label}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="space-y-1">
            <span className="font-bold text-gray-700 block">Background Image (optional)</span>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={form.imageUrl}
                onChange={e => setForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                placeholder="https://... or upload"
                className="flex-1 min-w-0 p-2 rounded-lg border border-gray-200 bg-gray-50"
              />
              <label className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold whitespace-nowrap cursor-pointer shrink-0">
                {uploading ? 'Uploading...' : 'Upload'}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                  disabled={uploading}
                />
              </label>
              {form.imageUrl && (
                <button
                  type="button"
                  onClick={() => setForm(prev => ({ ...prev, imageUrl: '' }))}
                  className="px-2 py-2 rounded-lg bg-red-50 text-red-600 font-bold cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 font-bold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.visible}
                onChange={e => setForm(prev => ({ ...prev, visible: e.target.checked }))}
                className="w-4 h-4 accent-emerald-600"
              />
              Show this card immediately
            </label>
            <button
              type="submit"
              disabled={saving || uploading}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold cursor-pointer"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : '+ Add Banner Card'}
            </button>
          </div>
        </form>
      </div>

      {/* Saved Cards List */}
      {cards.length === 0 ? (
        <div className="bg-white p-6 rounded-xl border border-gray-200 text-center space-y-1">
          <p className="font-extrabold text-xs text-gray-800">No Custom Cards Added Yet</p>
          <p className="text-[11px] text-gray-500">
            Add cards above to display dynamic swipeable banners on the Grocery dispatch view.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cards.map((card, idx) => {
            const theme = THEME_STYLES[card.theme || 'teal'] || THEME_STYLES.teal;
            return (
              <div
                key={card.id}
                className={`bg-white rounded-xl border overflow-hidden shadow-2xs ${
                  card.visible === false ? 'border-gray-200 opacity-65' : 'border-emerald-200'
                }`}
              >
                <div
                  className={`relative bg-gradient-to-r ${theme.bg} text-white p-3.5 min-h-[84px] flex items-center justify-between gap-2`}
                >
                  {card.imageUrl && (
                    <img
                      src={card.imageUrl}
                      alt={card.title}
                      className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 min-w-0">
                    {card.badge && (
                      <span
                        className={`inline-block text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${theme.badgeBg}`}
                      >
                        {card.badge}
                      </span>
                    )}
                    <p className="font-black text-sm leading-tight truncate mt-0.5">
                      {card.title}
                    </p>
                    {card.subtitle && (
                      <p className="text-[11px] text-white/85 line-clamp-1">{card.subtitle}</p>
                    )}
                  </div>
                  {card.highlight && (
                    <div className="relative z-10 shrink-0 bg-white/95 text-slate-950 rounded-lg px-2 py-1 font-black text-xs whitespace-nowrap">
                      {card.highlight}
                    </div>
                  )}
                </div>
                <div className="p-2.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 disabled:opacity-40 font-bold cursor-pointer"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === cards.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      className="px-2 py-1 rounded bg-gray-100 hover:bg-gray-200 disabled:opacity-40 font-bold cursor-pointer"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleVisible(card)}
                      className={`px-2 py-1 rounded font-bold cursor-pointer ${
                        card.visible === false
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {card.visible === false ? 'Hidden' : 'Shown'}
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleEdit(card)}
                      className="px-2.5 py-1 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 font-bold cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(card)}
                      className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-600 font-bold cursor-pointer"
                    >
                      Delete
                    </button>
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
