import { useState } from 'react';
import {
  KERALA_DISTRICTS,
  getEffectiveDeliveryHubs,
  normalizeHubId,
  type DeliveryHub,
} from '../utils/deliveryPartnerTypes';
import type { StorePaymentSettings } from '../utils/storeSync';

interface AdminDeliveryHubsManagerProps {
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

export default function AdminDeliveryHubsManager({
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: AdminDeliveryHubsManagerProps) {
  const hubs: DeliveryHub[] = getEffectiveDeliveryHubs(paymentSettings.deliveryHubs);
  const defaultDistrictNames = new Set(KERALA_DISTRICTS.map(d => (d.district || d.name).toLowerCase()));

  const [editingOriginalId, setEditingOriginalId] = useState<string | null>(null);
  const [editingDistrictKey, setEditingDistrictKey] = useState<string>('');
  const [hubIdInput, setHubIdInput] = useState('');
  const [hubNameInput, setHubNameInput] = useState('');
  const [parentDistrictInput, setParentDistrictInput] = useState('');
  const [careIdInput, setCareIdInput] = useState('');
  const [radiusInput, setRadiusInput] = useState('5');
  const [addressInput, setAddressInput] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [activeInput, setActiveInput] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hubSearch, setHubSearch] = useState('');

  const resetForm = () => {
    setEditingOriginalId(null);
    setEditingDistrictKey('');
    setHubIdInput('');
    setHubNameInput('');
    setParentDistrictInput('');
    setCareIdInput('');
    setRadiusInput('5');
    setAddressInput('');
    setLatInput('');
    setLngInput('');
    setActiveInput(true);
  };

  const handleEdit = (hub: DeliveryHub) => {
    setEditingOriginalId(hub.id);
    setEditingDistrictKey(hub.district || '');
    setHubIdInput(hub.id);
    setHubNameInput(hub.name);
    setParentDistrictInput(hub.parentDistrict || '');
    setCareIdInput(hub.customerCareId || '');
    setRadiusInput(hub.radiusKm != null ? String(hub.radiusKm) : '5');
    setAddressInput(hub.address || '');
    setLatInput(hub.lat != null ? String(hub.lat) : '');
    setLngInput(hub.lng != null ? String(hub.lng) : '');
    setActiveInput(hub.active !== false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = normalizeHubId(hubIdInput);
    const cleanName = hubNameInput.trim().slice(0, 80);
    if (cleanId.length < 3 || cleanId === 'ALL') {
      showToast('Enter a valid unique Brand/Hub ID (e.g. ACG-WYD, ACG-EKM).', 'error');
      return;
    }
    if (cleanName.length < 2) {
      showToast('Enter a district or location name (e.g. Wayanad).', 'error');
      return;
    }

    const duplicate = hubs.find(h => {
      if (editingOriginalId && h.id === editingOriginalId) return false;
      return h.id === cleanId;
    });
    if (duplicate) {
      showToast(`Hub ID "${cleanId}" is already assigned to ${duplicate.name}.`, 'error');
      return;
    }

    const latNum = latInput.trim() ? Number(latInput.trim()) : undefined;
    const lngNum = lngInput.trim() ? Number(lngInput.trim()) : undefined;
    const radiusNum = radiusInput.trim() ? Math.max(1, Math.min(25, Number(radiusInput.trim()) || 5)) : 5;

    const updatedHub: DeliveryHub = {
      id: cleanId,
      name: cleanName,
      ...(editingDistrictKey ? { district: editingDistrictKey } : {}),
      ...(parentDistrictInput.trim() ? { parentDistrict: parentDistrictInput.trim() } : {}),
      ...(careIdInput.trim() ? { customerCareId: careIdInput.trim().slice(0, 60) } : {}),
      radiusKm: radiusNum,
      ...(addressInput.trim() ? { address: addressInput.trim().slice(0, 300) } : {}),
      ...(latNum != null && Number.isFinite(latNum) ? { lat: latNum } : {}),
      ...(lngNum != null && Number.isFinite(lngNum) ? { lng: lngNum } : {}),
      active: activeInput,
    };

    setSaving(true);
    try {
      await savePaymentSettingsDirect(
        prev => {
          const base = getEffectiveDeliveryHubs(prev.deliveryHubs);
          const idx = editingOriginalId
            ? base.findIndex(
                h =>
                  h.id === editingOriginalId ||
                  (editingDistrictKey &&
                    String(h.district || '').toLowerCase() === editingDistrictKey.toLowerCase())
              )
            : -1;
          if (idx >= 0) {
            base[idx] = updatedHub;
          } else {
            base.push(updatedHub);
          }
          return { ...prev, deliveryHubs: base };
        },
        editingOriginalId
          ? `Updated ${cleanName} (${cleanId})`
          : `Added hub ${cleanId} (${cleanName})`
      );
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (hub: DeliveryHub) => {
    const nextActive = hub.active === false;
    await savePaymentSettingsDirect(
      prev => {
        const base = getEffectiveDeliveryHubs(prev.deliveryHubs).map(h =>
          h.id === hub.id ? { ...h, active: nextActive } : h
        );
        return { ...prev, deliveryHubs: base };
      },
      `${hub.name} (${hub.id}) marked ${nextActive ? 'Active' : 'Paused'}`
    );
  };

  const handleSeedAllDefaults = () => {
    requestConfirm({
      title: 'Reset All 14 Kerala District Hub IDs?',
      message:
        'This resets the 14 Kerala districts back to their default Hub IDs (ACG-TVM, ACG-KLM, ACG-EKM, ACG-WYD, etc.) and sets all active. Any custom extra hubs you added will be kept.',
      confirmLabel: 'Reset 14 Defaults',
      onConfirm: async () => {
        await savePaymentSettingsDirect(prev => {
          const savedList = Array.isArray(prev.deliveryHubs) ? prev.deliveryHubs : [];
          const customExtras = savedList.filter(s => {
            const dName = String(s.district || s.name || '').trim().toLowerCase();
            return !defaultDistrictNames.has(dName);
          });
          return {
            ...prev,
            deliveryHubs: [...KERALA_DISTRICTS, ...customExtras],
          };
        }, 'Saved all 14 Kerala district Hub IDs!');
        resetForm();
      },
    });
  };

  const handleDeleteCustomHub = (hub: DeliveryHub) => {
    requestConfirm({
      title: `Remove Custom Hub ${hub.id}?`,
      message: `Partners already assigned to ${hub.id} (${hub.name}) can be transferred under KYC Approvals.`,
      confirmLabel: 'Remove Hub',
      danger: true,
      onConfirm: async () => {
        await savePaymentSettingsDirect(
          prev => ({
            ...prev,
            deliveryHubs: getEffectiveDeliveryHubs(prev.deliveryHubs).filter(
              h => h.id !== hub.id
            ),
          }),
          `Removed custom hub ${hub.id}`
        );
        if (editingOriginalId === hub.id) resetForm();
      },
    });
  };

  const isDefaultDistrict = (hub: DeliveryHub) =>
    Boolean(
      hub.district && defaultDistrictNames.has(hub.district.toLowerCase())
    ) || defaultDistrictNames.has(hub.name.toLowerCase());

  const activeCount = hubs.filter(h => h.active !== false).length;

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4 text-xs shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-sm text-gray-900">
            📍 District &amp; Hub ID Management (All 14 Kerala Districts)
          </h3>
          <p className="text-[11px] text-gray-500 mt-0.5">
            View and edit the unique Brand/Hub ID for every Kerala district (e.g.{' '}
            <strong>ACG-TVM</strong>, <strong>ACG-EKM</strong>, <strong>ACG-WYD</strong>). Customers select their district to browse matching products, and orders route strictly to approved online partners in that same District ID.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-[11px]">
            {activeCount} / {hubs.length} Active
          </span>
          <button
            type="button"
            onClick={handleSeedAllDefaults}
            className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[10.5px] cursor-pointer"
          >
            Reset 14 Defaults
          </button>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-extrabold text-[11px] uppercase tracking-wider text-emerald-800">
            {editingOriginalId
              ? `Editing: ${editingDistrictKey || hubNameInput} (${editingOriginalId})`
              : 'Add Extra Custom Sub-Hub / Location'}
          </p>
          {editingOriginalId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] font-bold text-gray-600 hover:text-gray-900 underline cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Unique District / Hub ID *</span>
            <input
              type="text"
              required
              value={hubIdInput}
              onChange={e => setHubIdInput(e.target.value.toUpperCase())}
              placeholder="e.g. ACG-WYD"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono font-bold uppercase"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">District / Location Name *</span>
            <input
              type="text"
              required
              value={hubNameInput}
              onChange={e => setHubNameInput(e.target.value)}
              placeholder="e.g. Wayanad / Kenichira"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-semibold"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Pickup Hub Address</span>
            <input
              type="text"
              value={addressInput}
              onChange={e => setAddressInput(e.target.value)}
              placeholder="Store / hub address for pickup maps"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Pickup Latitude (optional)</span>
            <input
              type="text"
              value={latInput}
              onChange={e => setLatInput(e.target.value)}
              placeholder="e.g. 11.6854"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Pickup Longitude (optional)</span>
            <input
              type="text"
              value={lngInput}
              onChange={e => setLngInput(e.target.value)}
              placeholder="e.g. 76.1320"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Customer Care ID / Helpline</span>
            <input
              type="text"
              value={careIdInput}
              onChange={e => setCareIdInput(e.target.value)}
              placeholder="e.g. CARE-WYD-01 or phone"
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono"
            />
          </label>
          {!editingDistrictKey && (
            <label className="block space-y-1">
              <span className="font-bold text-gray-700">Parent Kerala District (for 5km Zone)</span>
              <select
                value={parentDistrictInput}
                onChange={e => setParentDistrictInput(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-semibold"
              >
                <option value="">— Standalone / Select District —</option>
                {KERALA_DISTRICTS.map(d => (
                  <option key={d.id} value={d.district || d.name}>
                    {d.district || d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block space-y-1">
            <span className="font-bold text-gray-700">Delivery Radius (km)</span>
            <input
              type="number"
              min="1"
              max="25"
              step="0.5"
              value={radiusInput}
              onChange={e => setRadiusInput(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono font-bold"
            />
          </label>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-gray-800">
              <input
                type="checkbox"
                checked={activeInput}
                onChange={e => setActiveInput(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              District Hub / Zone Active
            </label>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
          >
            {saving
              ? 'Saving...'
              : editingOriginalId
                ? 'Save District ID Changes'
                : '+ Add Extra Hub'}
          </button>
          {editingOriginalId && (
            <button
              type="button"
              onClick={resetForm}
              className="h-9 px-3 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={hubSearch}
          onChange={e => setHubSearch(e.target.value)}
          placeholder="Search districts, 5km zones, Hub ID, or Care ID..."
          className="w-full sm:w-80 h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {hubs
          .filter(h => {
            const q = hubSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              h.id.toLowerCase().includes(q) ||
              h.name.toLowerCase().includes(q) ||
              (h.district || '').toLowerCase().includes(q) ||
              (h.parentDistrict || '').toLowerCase().includes(q) ||
              (h.customerCareId || '').toLowerCase().includes(q)
            );
          })
          .map(hub => {
          const isKeralaDefault = isDefaultDistrict(hub);
          return (
            <div
              key={`${hub.district || 'custom'}_${hub.id}`}
              className={`p-3 rounded-xl border space-y-2 ${
                hub.active !== false
                  ? 'border-emerald-200 bg-emerald-50/35'
                  : 'border-gray-200 bg-gray-50 opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-block font-mono text-[10.5px] font-black px-2 py-0.5 rounded bg-slate-900 text-amber-300">
                      {hub.id}
                    </span>
                    <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      {hub.radiusKm || 5} km
                    </span>
                    {isKeralaDefault && (
                      <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-600 uppercase">
                        Kerala District
                      </span>
                    )}
                    {!isKeralaDefault && hub.parentDistrict && (
                      <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800">
                        {hub.parentDistrict} Zone
                      </span>
                    )}
                  </div>
                  <p className="font-extrabold text-sm text-gray-900 mt-1 truncate">
                    {hub.name}
                  </p>
                  {hub.customerCareId && (
                    <p className="text-[10.5px] font-mono font-bold text-emerald-800 mt-0.5">
                      Care ID: {hub.customerCareId}
                    </p>
                  )}
                  {hub.address && (
                    <p className="text-[10.5px] text-gray-600 line-clamp-2">{hub.address}</p>
                  )}
                  {hub.lat != null && hub.lng != null && (
                    <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                      {Number(hub.lat).toFixed(4)}, {Number(hub.lng).toFixed(4)}
                    </p>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase shrink-0 ${
                    hub.active !== false
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-gray-200 text-gray-700'
                  }`}
                >
                  {hub.active !== false ? 'Active' : 'Paused'}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-gray-200/70">
                <button
                  type="button"
                  onClick={() => handleEdit(hub)}
                  className="px-2.5 py-1 rounded-md bg-white border border-gray-300 text-gray-800 font-bold text-[10.5px] cursor-pointer hover:bg-gray-100"
                >
                  Edit ID / Info
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleActive(hub)}
                  className="px-2.5 py-1 rounded-md bg-white border border-gray-300 text-emerald-700 font-bold text-[10.5px] cursor-pointer hover:bg-emerald-50"
                >
                  {hub.active !== false ? 'Pause' : 'Activate'}
                </button>
                {!isKeralaDefault && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomHub(hub)}
                    className="px-2.5 py-1 rounded-md bg-red-50 text-red-700 font-bold text-[10.5px] cursor-pointer hover:bg-red-100 ml-auto"
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
