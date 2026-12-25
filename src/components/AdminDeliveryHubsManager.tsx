import { useMemo, useState } from 'react';
import {
  KERALA_DISTRICTS,
  DEFAULT_DISTRICT_NAMES_LOWER,
  generateZoneCode,
  getEffectiveDeliveryHubs,
  getZonesForDistrict,
  isDistrictBaseHub,
  normalizeHubId,
  resolveParentDistrictHub,
  type DeliveryHub,
} from '../utils/deliveryPartnerTypes';
import type { StorePaymentSettings } from '../utils/storeSync';
import LocationPickerModal from './LocationPickerModal';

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

type ModalMode =
  | { kind: 'closed' }
  | { kind: 'editDistrict'; districtHub: DeliveryHub }
  | { kind: 'addZone'; parentDistrict: DeliveryHub }
  | { kind: 'editZone'; zoneHub: DeliveryHub; parentDistrict?: DeliveryHub | null };

export default function AdminDeliveryHubsManager({
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: AdminDeliveryHubsManagerProps) {
  const hubs: DeliveryHub[] = useMemo(
    () => getEffectiveDeliveryHubs(paymentSettings.deliveryHubs),
    [paymentSettings.deliveryHubs]
  );

  const districtHubs = useMemo(() => hubs.filter(isDistrictBaseHub), [hubs]);
  const otherStandaloneHubs = useMemo(
    () =>
      hubs.filter(
        h => !isDistrictBaseHub(h) && !resolveParentDistrictHub(h, hubs)
      ),
    [hubs]
  );

  const [hubSearch, setHubSearch] = useState('');
  const [modalMode, setModalMode] = useState<ModalMode>({ kind: 'closed' });

  // Form fields for Add/Edit District or Place/Zone
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [formParentDistrictName, setFormParentDistrictName] = useState('');
  const [formParentHubId, setFormParentHubId] = useState('');
  const [formRadius, setFormRadius] = useState('5');
  const [formLat, setFormLat] = useState('');
  const [formLng, setFormLng] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formCareId, setFormCareId] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);

  const closeModal = () => {
    setModalMode({ kind: 'closed' });
    setShowMapPicker(false);
    setSaving(false);
  };

  const openAddZoneModal = (parentDistrict: DeliveryHub) => {
    setModalMode({ kind: 'addZone', parentDistrict });
    setFormName('');
    setFormCode(`${parentDistrict.id}-Z01`);
    setCodeManuallyEdited(false);
    setFormParentDistrictName(parentDistrict.district || parentDistrict.name);
    setFormParentHubId(parentDistrict.id);
    setFormRadius('5');
    setFormLat(parentDistrict.lat != null ? String(parentDistrict.lat) : '');
    setFormLng(parentDistrict.lng != null ? String(parentDistrict.lng) : '');
    setFormAddress('');
    setFormCareId(parentDistrict.customerCareId || '');
    setFormActive(true);
  };

  const openEditZoneModal = (zoneHub: DeliveryHub, parentDistrict?: DeliveryHub | null) => {
    setModalMode({ kind: 'editZone', zoneHub, parentDistrict });
    setFormName(zoneHub.name);
    setFormCode(zoneHub.id);
    setCodeManuallyEdited(true);
    setFormParentDistrictName(
      parentDistrict?.district || parentDistrict?.name || zoneHub.parentDistrict || ''
    );
    setFormParentHubId(parentDistrict?.id || zoneHub.parentHubId || '');
    setFormRadius(zoneHub.radiusKm != null ? String(zoneHub.radiusKm) : '5');
    setFormLat(zoneHub.lat != null ? String(zoneHub.lat) : '');
    setFormLng(zoneHub.lng != null ? String(zoneHub.lng) : '');
    setFormAddress(zoneHub.address || '');
    setFormCareId(zoneHub.customerCareId || '');
    setFormActive(zoneHub.active !== false);
  };

  const openEditDistrictModal = (districtHub: DeliveryHub) => {
    setModalMode({ kind: 'editDistrict', districtHub });
    setFormName(districtHub.name);
    setFormCode(districtHub.id);
    setCodeManuallyEdited(true);
    setFormParentDistrictName(districtHub.district || districtHub.name);
    setFormParentHubId('');
    setFormRadius(districtHub.radiusKm != null ? String(districtHub.radiusKm) : '5');
    setFormLat(districtHub.lat != null ? String(districtHub.lat) : '');
    setFormLng(districtHub.lng != null ? String(districtHub.lng) : '');
    setFormAddress(districtHub.address || '');
    setFormCareId(districtHub.customerCareId || '');
    setFormActive(districtHub.active !== false);
  };

  const handlePlaceNameChange = (val: string) => {
    setFormName(val);
    if (modalMode.kind === 'addZone' && !codeManuallyEdited) {
      const generated = generateZoneCode(formParentHubId, val, hubs);
      setFormCode(generated);
    }
  };

  const handleAutoRegenerateCode = () => {
    if (modalMode.kind === 'addZone' || modalMode.kind === 'editZone') {
      const excludeId = modalMode.kind === 'editZone' ? modalMode.zoneHub.id : undefined;
      const parentId =
        formParentHubId ||
        modalMode.parentDistrict?.id ||
        districtHubs[0]?.id ||
        'ACG-ZONE';
      const nextCode = generateZoneCode(parentId, formName, hubs, excludeId);
      setFormCode(nextCode);
      setCodeManuallyEdited(false);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalMode.kind === 'closed') return;

    const cleanName = formName.trim().slice(0, 80);
    if (cleanName.length < 2) {
      showToast('Enter a valid Place / Town / District name.', 'error');
      return;
    }

    const editingOriginalId =
      modalMode.kind === 'editDistrict'
        ? modalMode.districtHub.id
        : modalMode.kind === 'editZone'
          ? modalMode.zoneHub.id
          : null;

    let cleanCode = normalizeHubId(formCode);
    if (modalMode.kind === 'addZone' && (!cleanCode || !codeManuallyEdited)) {
      cleanCode = generateZoneCode(formParentHubId, cleanName, hubs);
    }

    if (cleanCode.length < 3 || cleanCode === 'ALL') {
      showToast('Enter a valid unique Hub / Zone Code (e.g. ACG-WYD-MNG).', 'error');
      return;
    }

    const duplicate = hubs.find(h => {
      if (editingOriginalId && h.id === editingOriginalId) return false;
      return h.id === cleanCode;
    });
    if (duplicate) {
      showToast(`Code "${cleanCode}" is already assigned to ${duplicate.name}.`, 'error');
      return;
    }

    const latNum = formLat.trim() ? Number(formLat.trim()) : undefined;
    const lngNum = formLng.trim() ? Number(formLng.trim()) : undefined;
    const radiusNum = formRadius.trim()
      ? Math.max(1, Math.min(50, Number(formRadius.trim()) || 5))
      : 5;

    const isDistrictEdit = modalMode.kind === 'editDistrict';
    const selectedParentDistrict = isDistrictEdit
      ? null
      : districtHubs.find(
          d =>
            d.id === formParentHubId ||
            (d.district || d.name).toLowerCase() === formParentDistrictName.trim().toLowerCase()
        ) || null;

    const nextHub: DeliveryHub = {
      id: cleanCode,
      name: cleanName,
      ...(isDistrictEdit
        ? { district: modalMode.districtHub.district || modalMode.districtHub.name }
        : selectedParentDistrict
          ? {
              parentDistrict: selectedParentDistrict.district || selectedParentDistrict.name,
              parentHubId: selectedParentDistrict.id,
            }
          : formParentDistrictName.trim()
            ? { parentDistrict: formParentDistrictName.trim() }
            : {}),
      ...(formCareId.trim() ? { customerCareId: formCareId.trim().slice(0, 60) } : {}),
      radiusKm: radiusNum,
      ...(formAddress.trim() ? { address: formAddress.trim().slice(0, 300) } : {}),
      ...(latNum != null && Number.isFinite(latNum) ? { lat: latNum } : {}),
      ...(lngNum != null && Number.isFinite(lngNum) ? { lng: lngNum } : {}),
      active: formActive,
    };

    setSaving(true);
    try {
      await savePaymentSettingsDirect(prev => {
        let base = getEffectiveDeliveryHubs(prev.deliveryHubs);
        if (editingOriginalId) {
          const idx = base.findIndex(
            h =>
              h.id === editingOriginalId ||
              (isDistrictEdit &&
                String(h.district || '').toLowerCase() ===
                  String(modalMode.districtHub.district || modalMode.districtHub.name).toLowerCase())
          );
          if (idx >= 0) {
            base[idx] = nextHub;
          } else {
            base.push(nextHub);
          }
          // If district Hub ID changed (e.g. ACG-WYD -> ACG-WYD2), keep child zones linked cleanly
          if (isDistrictEdit && editingOriginalId !== cleanCode) {
            base = base.map(h =>
              !isDistrictBaseHub(h) &&
              (h.parentHubId === editingOriginalId ||
                String(h.parentDistrict || '').toLowerCase() ===
                  String(nextHub.district || nextHub.name).toLowerCase())
                ? { ...h, parentHubId: cleanCode, parentDistrict: nextHub.district || nextHub.name }
                : h
            );
          }
        } else {
          base.push(nextHub);
        }
        return { ...prev, deliveryHubs: base };
      }, editingOriginalId ? `Saved ${cleanName} (${cleanCode})` : `Added zone ${cleanCode} (${cleanName})`);
      closeModal();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (hub: DeliveryHub) => {
    const nextActive = hub.active === false;
    await savePaymentSettingsDirect(prev => {
      const base = getEffectiveDeliveryHubs(prev.deliveryHubs).map(h =>
        h.id === hub.id ? { ...h, active: nextActive } : h
      );
      return { ...prev, deliveryHubs: base };
    }, `${hub.name} (${hub.id}) marked ${nextActive ? 'Active' : 'Paused'}`);
  };

  const handleDeleteZone = (hub: DeliveryHub) => {
    requestConfirm({
      title: `Delete Zone ${hub.id}?`,
      message: `Remove "${hub.name}" (${hub.id})? Existing riders assigned to this zone can be transferred anytime under Riders or KYC Approvals.`,
      confirmLabel: 'Delete Zone',
      danger: true,
      onConfirm: async () => {
        await savePaymentSettingsDirect(
          prev => ({
            ...prev,
            deliveryHubs: getEffectiveDeliveryHubs(prev.deliveryHubs).filter(
              h => h.id !== hub.id
            ),
          }),
          `Deleted zone ${hub.id} (${hub.name})`
        );
      },
    });
  };

  const handleSeedAllDefaults = () => {
    requestConfirm({
      title: 'Reset All 14 Kerala District Hub IDs?',
      message:
        'This resets the 14 Kerala districts back to their default Hub IDs (ACG-TVM, ACG-WYD, ACG-EKM, etc.) and preserves all your added towns/zones.',
      confirmLabel: 'Reset 14 Defaults',
      onConfirm: async () => {
        await savePaymentSettingsDirect(prev => {
          const savedList = getEffectiveDeliveryHubs(prev.deliveryHubs);
          const subZonesAndExtras = savedList.filter(s => {
            if (!isDistrictBaseHub(s)) return true;
            const dName = String(s.district || s.name || '').trim().toLowerCase();
            return !DEFAULT_DISTRICT_NAMES_LOWER.has(dName);
          });
          return {
            ...prev,
            deliveryHubs: [...KERALA_DISTRICTS, ...subZonesAndExtras],
          };
        }, 'Reset 14 Kerala district Hub IDs while keeping added zones!');
      },
    });
  };

  const q = hubSearch.trim().toLowerCase();
  const totalZonesCount = hubs.length - districtHubs.length;
  const activeCount = hubs.filter(h => h.active !== false).length;

  const filteredDistricts = useMemo(() => {
    if (!q) return districtHubs;
    return districtHubs.filter(dist => {
      const distMatch =
        dist.id.toLowerCase().includes(q) ||
        dist.name.toLowerCase().includes(q) ||
        (dist.customerCareId || '').toLowerCase().includes(q);
      if (distMatch) return true;
      const childZones = getZonesForDistrict(dist, hubs);
      return childZones.some(
        z =>
          z.id.toLowerCase().includes(q) ||
          z.name.toLowerCase().includes(q) ||
          (z.address || '').toLowerCase().includes(q) ||
          (z.customerCareId || '').toLowerCase().includes(q)
      );
    });
  }, [districtHubs, hubs, q]);

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4 text-xs shadow-xs">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div>
          <h3 className="font-extrabold text-sm text-gray-900">
            📍 District &amp; Hub ID Management (All 14 Kerala Districts + Towns / Zones)
          </h3>
          <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
            Click <strong>+ Add Place / Zone</strong> on any Kerala district card to add towns (e.g.{' '}
            <em>Meenangadi, Sulthan Bathery, Kenichira, Kalpetta</em>) with auto-generated Zone Codes, delivery radius, and map coordinates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-[11px]">
            14 Districts · {totalZonesCount} Places/Zones · {activeCount} Active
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

      {/* Search */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={hubSearch}
          onChange={e => setHubSearch(e.target.value)}
          placeholder="Search districts, places/towns (e.g. Meenangadi), Zone Code (ACG-WYD-MNG)..."
          className="w-full sm:w-96 h-9 px-3 rounded-lg border border-gray-300 bg-gray-50 focus:bg-white text-xs font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
        />
        {hubSearch && (
          <button
            type="button"
            onClick={() => setHubSearch('')}
            className="text-[11px] font-bold text-gray-500 hover:text-gray-800 underline cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {/* 14 Kerala District Cards with Nested Place / Zone Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {filteredDistricts.map(dist => {
          const zones = getZonesForDistrict(dist, hubs);
          const visibleZones = q
            ? zones.filter(
                z =>
                  dist.name.toLowerCase().includes(q) ||
                  dist.id.toLowerCase().includes(q) ||
                  z.id.toLowerCase().includes(q) ||
                  z.name.toLowerCase().includes(q) ||
                  (z.address || '').toLowerCase().includes(q)
              )
            : zones;

          return (
            <div
              key={`${dist.district || dist.name}_${dist.id}`}
              className={`rounded-2xl border overflow-hidden transition ${
                dist.active !== false
                  ? 'border-emerald-200 bg-emerald-50/25'
                  : 'border-gray-200 bg-gray-50 opacity-80'
              }`}
            >
              {/* Parent District Header Card */}
              <div className="p-3.5 space-y-2.5 bg-white border-b border-gray-100">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded bg-slate-900 text-amber-300">
                        {dist.id}
                      </span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        {zones.length} {zones.length === 1 ? 'Place / Zone' : 'Places / Zones'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                          dist.active !== false
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-gray-200 text-gray-700'
                        }`}
                      >
                        {dist.active !== false ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <h4 className="font-black text-sm text-gray-900 mt-1">{dist.name}</h4>
                    {dist.customerCareId && (
                      <p className="text-[10.5px] font-mono font-bold text-emerald-700">
                        Care ID: {dist.customerCareId}
                      </p>
                    )}
                    {dist.lat != null && dist.lng != null && (
                      <p className="text-[10px] font-mono text-gray-400">
                        {Number(dist.lat).toFixed(4)}, {Number(dist.lng).toFixed(4)}
                        {dist.radiusKm ? ` · ${dist.radiusKm} km` : ''}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openAddZoneModal(dist)}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] cursor-pointer shrink-0 shadow-2xs"
                  >
                    + Add Place / Zone
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditDistrictModal(dist)}
                    className="px-2.5 py-1 rounded-md bg-gray-50 border border-gray-300 text-gray-800 font-bold text-[10.5px] cursor-pointer hover:bg-gray-100"
                  >
                    Edit District Hub ID
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(dist)}
                    className="px-2.5 py-1 rounded-md bg-gray-50 border border-gray-300 text-emerald-700 font-bold text-[10.5px] cursor-pointer hover:bg-emerald-50"
                  >
                    {dist.active !== false ? 'Pause District' : 'Activate District'}
                  </button>
                </div>
              </div>

              {/* Nested Places / Towns / Zones inside District */}
              <div className="p-3 space-y-2">
                {visibleZones.length === 0 ? (
                  <p className="text-[11px] text-gray-500 italic px-1 py-1">
                    No places/towns added inside {dist.name} yet. Click{' '}
                    <strong className="not-italic text-emerald-700">+ Add Place / Zone</strong> above to add towns like Meenangadi, Kalpetta, etc.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {visibleZones.map(zone => (
                      <div
                        key={zone.id}
                        className={`rounded-xl border px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          zone.active !== false
                            ? 'bg-white border-emerald-200'
                            : 'bg-gray-100 border-gray-300 opacity-75'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10.5px] font-black px-2 py-0.5 rounded bg-slate-800 text-emerald-300">
                              {zone.id}
                            </span>
                            <span className="font-extrabold text-xs text-gray-900">
                              {zone.name}
                            </span>
                            <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200">
                              {zone.radiusKm || 5} km
                            </span>
                            <span
                              className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${
                                zone.active !== false
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-gray-200 text-gray-600'
                              }`}
                            >
                              {zone.active !== false ? 'Active' : 'Paused'}
                            </span>
                          </div>
                          {(zone.address || (zone.lat != null && zone.lng != null)) && (
                            <p className="text-[10px] text-gray-500 font-mono truncate">
                              {zone.lat != null && zone.lng != null
                                ? `${Number(zone.lat).toFixed(4)}, ${Number(zone.lng).toFixed(4)}`
                                : ''}
                              {zone.lat != null && zone.address ? ' · ' : ''}
                              {zone.address || ''}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditZoneModal(zone, dist)}
                            className="px-2 py-1 rounded-md bg-gray-50 hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-[10px] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(zone)}
                            className="px-2 py-1 rounded-md bg-gray-50 hover:bg-emerald-50 border border-gray-300 text-emerald-700 font-bold text-[10px] cursor-pointer"
                          >
                            {zone.active !== false ? 'Pause' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteZone(zone)}
                            className="px-2 py-1 rounded-md bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[10px] cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Legacy / Unassigned Standalone Hubs (if any exist) */}
      {otherStandaloneHubs.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2">
          <p className="font-extrabold text-xs text-amber-900">
            Other Custom Hubs (Assign to a District via Edit if needed)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {otherStandaloneHubs.map(hub => (
              <div
                key={hub.id}
                className="bg-white rounded-xl border border-amber-200 p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">
                    {hub.id}
                  </span>
                  <p className="font-bold text-xs text-gray-900 mt-1 truncate">{hub.name}</p>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditZoneModal(hub, null)}
                    className="px-2 py-1 rounded border border-gray-300 font-bold text-[10px] cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteZone(hub)}
                    className="px-2 py-1 rounded bg-red-50 text-red-700 font-bold text-[10px] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Place / Zone or District Modal */}
      {modalMode.kind !== 'closed' && (
        <div
          className="fixed inset-0 z-[235] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto"
          onClick={closeModal}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-3.5 shadow-2xl border border-gray-200"
          >
            <div className="flex items-start justify-between gap-2 border-b border-gray-200 pb-2.5">
              <div>
                <h4 className="font-black text-sm sm:text-base text-gray-900">
                  {modalMode.kind === 'addZone' &&
                    `Add Place / Zone inside ${modalMode.parentDistrict.name}`}
                  {modalMode.kind === 'editZone' && `Edit Zone · ${modalMode.zoneHub.name}`}
                  {modalMode.kind === 'editDistrict' &&
                    `Edit District Hub · ${modalMode.districtHub.name}`}
                </h4>
                {modalMode.kind === 'addZone' && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    Parent District ID: <span className="font-mono">{modalMode.parentDistrict.id}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 font-bold text-gray-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {modalMode.kind === 'editZone' && (
              <label className="block space-y-1">
                <span className="font-bold text-gray-700">Parent Kerala District</span>
                <select
                  value={formParentHubId}
                  onChange={e => {
                    const nextDist = districtHubs.find(d => d.id === e.target.value);
                    setFormParentHubId(nextDist?.id || '');
                    setFormParentDistrictName(nextDist?.district || nextDist?.name || '');
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-semibold"
                >
                  <option value="">— Select Parent District —</option>
                  {districtHubs.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.id})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1 sm:col-span-2">
                <span className="font-bold text-gray-700">
                  {modalMode.kind === 'editDistrict' ? 'District Name *' : 'Place / Town Name *'}
                </span>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={e => handlePlaceNameChange(e.target.value)}
                  placeholder={
                    modalMode.kind === 'editDistrict'
                      ? 'e.g. Wayanad'
                      : 'e.g. Meenangadi, Sulthan Bathery, Kenichira'
                  }
                  className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-semibold"
                />
              </label>

              <div className="space-y-1">
                <span className="font-bold text-gray-700 block">
                  {modalMode.kind === 'editDistrict'
                    ? 'District Hub ID *'
                    : 'Auto Zone Code (Editable) *'}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={e => {
                      setCodeManuallyEdited(true);
                      setFormCode(e.target.value.toUpperCase());
                    }}
                    placeholder={modalMode.kind === 'editDistrict' ? 'ACG-WYD' : 'ACG-WYD-MNG'}
                    className="flex-1 h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono font-bold uppercase"
                  />
                  {modalMode.kind !== 'editDistrict' && (
                    <button
                      type="button"
                      onClick={handleAutoRegenerateCode}
                      title="Auto-generate Zone Code from place name"
                      className="h-9 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-gray-300 font-bold text-[10.5px] cursor-pointer shrink-0"
                    >
                      ↺ Auto
                    </button>
                  )}
                </div>
              </div>

              <label className="block space-y-1">
                <span className="font-bold text-gray-700">Delivery Radius (km)</span>
                <input
                  type="number"
                  min="1"
                  max="50"
                  step="0.5"
                  value={formRadius}
                  onChange={e => setFormRadius(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono font-bold"
                />
              </label>
            </div>

            {/* Optional Map Picker + Coordinates */}
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-[11px] text-sky-950">
                  🗺️ Coordinates (Optional Map Picker)
                </span>
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-[11px] cursor-pointer"
                >
                  📍 Pick on Map
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="font-bold text-gray-700 text-[10.5px]">Latitude</span>
                  <input
                    type="text"
                    value={formLat}
                    onChange={e => setFormLat(e.target.value)}
                    placeholder="e.g. 11.6620"
                    className="w-full h-8 px-2.5 rounded-lg border border-gray-300 bg-white font-mono text-xs"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-gray-700 text-[10.5px]">Longitude</span>
                  <input
                    type="text"
                    value={formLng}
                    onChange={e => setFormLng(e.target.value)}
                    placeholder="e.g. 76.1750"
                    className="w-full h-8 px-2.5 rounded-lg border border-gray-300 bg-white font-mono text-xs"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="font-bold text-gray-700">Landmark / Pickup Address</span>
                <input
                  type="text"
                  value={formAddress}
                  onChange={e => setFormAddress(e.target.value)}
                  placeholder="Optional town center / store address"
                  className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-bold text-gray-700">Customer Care ID / Phone</span>
                <input
                  type="text"
                  value={formCareId}
                  onChange={e => setFormCareId(e.target.value)}
                  placeholder="e.g. CARE-WYD-MNG"
                  className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono"
                />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-gray-800 pt-0.5">
              <input
                type="checkbox"
                checked={formActive}
                onChange={e => setFormActive(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Zone / Hub Active (visible for customers &amp; partner routing)
            </label>

            <div className="flex items-center gap-2 pt-2 border-t border-gray-200">
              <button
                type="button"
                onClick={closeModal}
                className="flex-1 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-[1.5] h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {saving
                  ? 'Saving...'
                  : modalMode.kind === 'addZone'
                    ? '✓ Save Place / Zone'
                    : '✓ Save Changes'}
              </button>
            </div>
          </form>

          <LocationPickerModal
            isOpen={showMapPicker}
            onClose={() => setShowMapPicker(false)}
            skipCustomerStorage={true}
            initialLat={
              formLat.trim() && Number.isFinite(Number(formLat.trim()))
                ? Number(formLat.trim())
                : undefined
            }
            initialLng={
              formLng.trim() && Number.isFinite(Number(formLng.trim()))
                ? Number(formLng.trim())
                : undefined
            }
            title={`Pick Coordinates for ${formName || 'Zone'}`}
            onSaved={loc => {
              if (loc.lat != null) setFormLat(loc.lat.toFixed(6));
              if (loc.lng != null) setFormLng(loc.lng.toFixed(6));
              if (loc.fullAddress && !formAddress.trim()) {
                setFormAddress(loc.fullAddress.slice(0, 300));
              }
            }}
          />
        </div>
      )}
    </div>
  );
}
