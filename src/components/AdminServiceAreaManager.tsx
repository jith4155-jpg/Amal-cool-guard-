import { useState } from 'react';
import {
  KERALA_DISTRICTS,
  normalizeHubId,
} from '../utils/deliveryPartnerTypes';
import {
  DEFAULT_SERVICE_AREA_SCOPE,
  sanitizeServiceAreaScope,
  summarizeServiceAreaScope,
  type ServiceAreaPlace,
  type ServiceAreaScope,
} from '../utils/serviceAreaVisibility';
import type { SavedDeliveryLocation } from '../utils/locationSync';
import LocationPickerModal from './LocationPickerModal';

interface AdminServiceAreaManagerProps {
  sectionTitle: string;
  sectionSubtitle: string;
  accentColor: 'emerald' | 'sky';
  scope: ServiceAreaScope | undefined;
  onSaveScope: (nextScope: ServiceAreaScope, successMsg: string) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
}

export default function AdminServiceAreaManager({
  sectionTitle,
  sectionSubtitle,
  accentColor,
  scope,
  onSaveScope,
  showToast,
}: AdminServiceAreaManagerProps) {
  const cleanScope = sanitizeServiceAreaScope(scope || DEFAULT_SERVICE_AREA_SCOPE);
  const [saving, setSaving] = useState(false);

  // Add / Edit Place modal/inline state
  const [editingDistrictId, setEditingDistrictId] = useState<string | null>(null);
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [placeName, setPlaceName] = useState('');
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeLat, setPlaceLat] = useState<number | undefined>(undefined);
  const [placeLng, setPlaceLng] = useState<number | undefined>(undefined);
  const [placeRadius, setPlaceRadius] = useState('10');
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [expandedDistrictId, setExpandedDistrictId] = useState<string | null>(null);

  const isEmerald = accentColor === 'emerald';
  const badgeTone = isEmerald
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : 'bg-sky-50 text-sky-800 border-sky-200';
  const primaryBtn = isEmerald
    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
    : 'bg-sky-600 hover:bg-sky-700 text-white';
  const activeBorder = isEmerald
    ? 'border-emerald-400 bg-emerald-50/60'
    : 'border-sky-400 bg-sky-50/60';

  const commitScope = async (next: ServiceAreaScope, msg: string) => {
    setSaving(true);
    try {
      await onSaveScope(sanitizeServiceAreaScope(next), msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSetMode = async (mode: 'all' | 'restricted') => {
    if (cleanScope.mode === mode) return;
    await commitScope(
      { ...cleanScope, mode },
      mode === 'all'
        ? `✓ ${sectionTitle} is now visible across ALL Kerala districts!`
        : `✓ ${sectionTitle} switched to Selected Districts & Places Only mode.`
    );
  };

  const handleToggleDistrict = async (districtId: string, districtName: string) => {
    const normId = normalizeHubId(districtId);
    const exists = cleanScope.districtIds.includes(normId);
    const nextDistrictIds = exists
      ? cleanScope.districtIds.filter(id => id !== normId)
      : [...cleanScope.districtIds, normId];

    if (!exists) {
      setExpandedDistrictId(normId);
    }

    await commitScope(
      {
        ...cleanScope,
        mode: 'restricted',
        districtIds: nextDistrictIds,
      },
      exists
        ? `Disabled ${districtName} (${normId}) for ${sectionTitle}.`
        : `✓ Enabled ${districtName} (${normId}) for ${sectionTitle}.`
    );
  };

  const openAddPlaceForm = (districtId: string) => {
    const normId = normalizeHubId(districtId);
    const dist = KERALA_DISTRICTS.find(d => d.id === normId);
    setEditingDistrictId(normId);
    setEditingPlaceId(null);
    setPlaceName('');
    setPlaceAddress('');
    setPlaceLat(dist?.lat);
    setPlaceLng(dist?.lng);
    setPlaceRadius('10');
    setExpandedDistrictId(normId);
  };

  const openEditPlaceForm = (place: ServiceAreaPlace) => {
    setEditingDistrictId(place.districtId);
    setEditingPlaceId(place.id);
    setPlaceName(place.name);
    setPlaceAddress(place.address || '');
    setPlaceLat(place.lat);
    setPlaceLng(place.lng);
    setPlaceRadius(String(place.radiusKm || 10));
    setExpandedDistrictId(place.districtId);
  };

  const closePlaceForm = () => {
    setEditingDistrictId(null);
    setEditingPlaceId(null);
    setPlaceName('');
    setPlaceAddress('');
    setPlaceLat(undefined);
    setPlaceLng(undefined);
    setPlaceRadius('10');
  };

  const handleMapSaved = (loc: SavedDeliveryLocation) => {
    setPlaceLat(loc.lat);
    setPlaceLng(loc.lng);
    const addr = loc.fullAddress || loc.displayName || '';
    if (addr) setPlaceAddress(addr);
    if (!placeName.trim()) {
      const candidate =
        (loc.city || '').trim() ||
        addr
          .split(',')[0]
          ?.trim() ||
        '';
      if (candidate) setPlaceName(candidate.slice(0, 80));
    }
    setShowMapPicker(false);
    showToast('✓ Google Maps location pinned! Click Save Place to apply.');
  };

  const handleSavePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDistrictId) return;
    const cleanName = placeName.trim();
    if (cleanName.length < 2) {
      showToast('Enter a valid Place / Town name (e.g. Meenangadi).', 'error');
      return;
    }
    if (placeLat == null || placeLng == null) {
      showToast('Please pin this place on Google Maps so phone GPS auto-detects it accurately.', 'error');
      return;
    }

    const dist = KERALA_DISTRICTS.find(d => d.id === editingDistrictId);
    const radiusNum = Math.max(1, Math.min(80, Math.round(Number(placeRadius) || 10)));

    const newPlace: ServiceAreaPlace = {
      id: editingPlaceId || `loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      districtId: editingDistrictId,
      districtName: dist?.district || dist?.name || editingDistrictId,
      name: cleanName,
      address: placeAddress.trim() || undefined,
      lat: placeLat,
      lng: placeLng,
      radiusKm: radiusNum,
      active: true,
    };

    const nextPlaces = editingPlaceId
      ? cleanScope.places.map(p => (p.id === editingPlaceId ? { ...p, ...newPlace } : p))
      : [...cleanScope.places, newPlace];

    const nextDistrictIds = cleanScope.districtIds.includes(editingDistrictId)
      ? cleanScope.districtIds
      : [...cleanScope.districtIds, editingDistrictId];

    await commitScope(
      {
        mode: 'restricted',
        districtIds: nextDistrictIds,
        places: nextPlaces,
      },
      editingPlaceId
        ? `✓ Updated ${cleanName} (${radiusNum} km) under ${newPlace.districtName}.`
        : `✓ Added ${cleanName} (${radiusNum} km radius) under ${newPlace.districtName}!`
    );
    closePlaceForm();
  };

  const handleTogglePlaceActive = async (placeId: string) => {
    const nextPlaces = cleanScope.places.map(p =>
      p.id === placeId ? { ...p, active: p.active === false } : p
    );
    const target = cleanScope.places.find(p => p.id === placeId);
    await commitScope(
      { ...cleanScope, places: nextPlaces },
      target?.active === false
        ? `✓ Resumed visibility for ${target.name}.`
        : `Paused visibility for ${target?.name || 'place'}.`
    );
  };

  const handleDeletePlace = async (placeId: string, name: string) => {
    const nextPlaces = cleanScope.places.filter(p => p.id !== placeId);
    await commitScope(
      { ...cleanScope, places: nextPlaces },
      `Removed ${name} from ${sectionTitle} active areas.`
    );
  };

  const activeDistrictCenter =
    KERALA_DISTRICTS.find(d => d.id === editingDistrictId) || KERALA_DISTRICTS[11];

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3.5 space-y-3.5 shadow-2xs">
      {/* Header + Mode Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-gray-100 pb-3">
        <div className="space-y-0.5 min-w-0">
          <h3 className="text-xs sm:text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
            <span>📍</span>
            <span>{sectionTitle} — Location &amp; District Visibility</span>
          </h3>
          <p className="text-[11px] text-gray-600">{sectionSubtitle}</p>
          <div className="pt-1">
            <span
              className={`inline-flex items-center gap-1 text-[10.5px] font-extrabold px-2 py-0.5 rounded-md border ${badgeTone}`}
            >
              Active Coverage: {summarizeServiceAreaScope(cleanScope)}
            </span>
          </div>
        </div>

        <div className="inline-flex rounded-xl bg-gray-100 p-1 shrink-0 self-start">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSetMode('all')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
              cleanScope.mode === 'all'
                ? `${primaryBtn} shadow-2xs`
                : 'text-gray-700 hover:text-gray-900'
            }`}
          >
            🌐 ALL Districts
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSetMode('restricted')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
              cleanScope.mode === 'restricted'
                ? `${primaryBtn} shadow-2xs`
                : 'text-gray-700 hover:text-gray-900'
            }`}
          >
            🎯 Selected Only
          </button>
        </div>
      </div>

      {cleanScope.mode === 'all' ? (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="font-extrabold text-slate-900">
              Currently set to ALL (All 14 Kerala Districts)
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Every customer on any phone across Kerala sees {sectionTitle}. Switch to{' '}
              <strong>Selected Only</strong> to restrict it to Wayanad or specific towns like Meenangadi.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSetMode('restricted')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold shrink-0 cursor-pointer ${primaryBtn}`}
          >
            Restrict to Specific Districts / Places →
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl bg-amber-50/80 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 space-y-0.5">
            <p className="font-extrabold">
              How phone visibility works automatically with Google Maps &amp; GPS:
            </p>
            <p>
              • Select one or more Kerala districts below (e.g., <strong>Wayanad only</strong>). Customers in other districts will NOT see {sectionTitle}.
            </p>
            <p>
              • If you add specific <strong>Places</strong> (e.g., <strong>Meenangadi</strong>, <strong>Kenichira</strong>) pinned on Google Maps inside a district, ONLY phones inside that pinned place radius see {sectionTitle}. Leave a district with 0 places to allow the entire district.
            </p>
          </div>

          {/* 14 Kerala Districts Checklist + Per-District Places */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {KERALA_DISTRICTS.map(dist => {
              const isEnabled = cleanScope.districtIds.includes(dist.id);
              const distPlaces = cleanScope.places.filter(
                p => normalizeHubId(p.districtId) === dist.id
              );
              const activePlacesCount = distPlaces.filter(p => p.active !== false).length;
              const isExpanded = isEnabled || expandedDistrictId === dist.id || distPlaces.length > 0;

              return (
                <div
                  key={dist.id}
                  className={`rounded-xl border p-2.5 transition ${
                    isEnabled ? activeBorder : 'border-gray-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer min-w-0 flex-1">
                      <input
                        type="checkbox"
                        checked={isEnabled}
                        disabled={saving}
                        onChange={() => handleToggleDistrict(dist.id, dist.name)}
                        className="w-4 h-4 rounded accent-emerald-600 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-gray-900">
                            {dist.name}
                          </span>
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">
                            {dist.id}
                          </span>
                          {isEnabled && (
                            <span className="text-[10px] font-extrabold text-emerald-700">
                              {activePlacesCount > 0
                                ? `· ${activePlacesCount} Place${activePlacesCount > 1 ? 's' : ''} Only`
                                : '· Whole District'}
                            </span>
                          )}
                        </div>
                      </div>
                    </label>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => openAddPlaceForm(dist.id)}
                      className={`px-2 py-1 rounded-lg text-[10.5px] font-extrabold border shrink-0 cursor-pointer transition ${
                        isEnabled
                          ? `${primaryBtn} border-transparent`
                          : 'bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100'
                      }`}
                    >
                      + Add Place
                    </button>
                  </div>

                  {/* Added Places under this District */}
                  {isExpanded && distPlaces.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-gray-200/70 space-y-1.5">
                      {distPlaces.map(place => (
                        <div
                          key={place.id}
                          className={`rounded-lg border px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px] ${
                            place.active === false
                              ? 'bg-gray-100 border-gray-200 opacity-65'
                              : 'bg-white border-gray-200'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold text-gray-900 flex items-center gap-1.5 flex-wrap">
                              <span>📍 {place.name}</span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 tabular-nums">
                                {place.radiusKm} km radius
                              </span>
                              {place.active === false && (
                                <span className="text-[9.5px] font-extrabold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                                  PAUSED
                                </span>
                              )}
                            </p>
                            {place.address && (
                              <p className="text-[10px] text-gray-500 truncate mt-0.5">
                                {place.address}
                              </p>
                            )}
                            {place.lat != null && place.lng != null && (
                              <p className="font-mono text-[9.5px] text-gray-400">
                                {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => openEditPlaceForm(place)}
                              className="px-1.5 py-0.5 rounded border border-gray-200 text-[10px] font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleTogglePlaceActive(place.id)}
                              className="px-1.5 py-0.5 rounded border border-amber-200 text-[10px] font-bold text-amber-800 hover:bg-amber-50 cursor-pointer"
                            >
                              {place.active === false ? 'Resume' : 'Pause'}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleDeletePlace(place.id, place.name)}
                              className="px-1.5 py-0.5 rounded border border-rose-200 text-[10px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline Add / Edit Place Modal Card */}
      {editingDistrictId && (
        <div className="fixed inset-0 z-[260] bg-black/55 backdrop-blur-2xs flex items-center justify-center p-3">
          <form
            onSubmit={handleSavePlace}
            className="bg-white w-full max-w-md rounded-2xl border border-gray-200 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <div>
                <h4 className="text-sm font-extrabold text-gray-900">
                  {editingPlaceId ? 'Edit Place' : 'Add Place'} in{' '}
                  {KERALA_DISTRICTS.find(d => d.id === editingDistrictId)?.name || editingDistrictId}
                </h4>
                <p className="text-[11px] text-gray-500">
                  Pin on Google Maps so phones nearby automatically detect and show {sectionTitle}.
                </p>
              </div>
              <button
                type="button"
                onClick={closePlaceForm}
                className="w-7 h-7 rounded-lg bg-gray-100 hover:bg-gray-200 font-bold text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Place / Town Name *
                </label>
                <input
                  type="text"
                  required
                  value={placeName}
                  onChange={e => setPlaceName(e.target.value)}
                  placeholder="e.g. Meenangadi, Kenichira, Sulthan Bathery"
                  className="w-full h-9 px-3 rounded-xl border border-gray-300 font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Google Maps Location Pin *
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMapPicker(true)}
                    className={`flex-1 h-9 px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${primaryBtn}`}
                  >
                    <span>🗺️</span>
                    <span>
                      {placeLat != null && placeLng != null
                        ? 'Change Pin on Google Maps'
                        : 'Select Place on Google Maps'}
                    </span>
                  </button>
                </div>
                {placeLat != null && placeLng != null && (
                  <p className="text-[10.5px] text-emerald-700 font-semibold mt-1">
                    ✓ Pinned: {placeAddress || `${placeLat.toFixed(5)}, ${placeLng.toFixed(5)}`}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Nearby Coverage Radius around this Place (km)
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[3, 5, 8, 10, 15, 25].map(km => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => setPlaceRadius(String(km))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
                        Number(placeRadius) === km
                          ? `${primaryBtn} border-transparent`
                          : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      {km} km
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={placeRadius}
                    onChange={e => setPlaceRadius(e.target.value)}
                    className="w-16 h-7 px-2 rounded-lg border border-gray-300 text-center font-bold text-[11px]"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={closePlaceForm}
                className="px-3 py-1.5 rounded-xl border border-gray-300 text-xs font-bold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`px-4 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${primaryBtn}`}
              >
                {saving ? 'Saving...' : editingPlaceId ? 'Update Place' : 'Save Place'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showMapPicker && (
        <LocationPickerModal
          isOpen={showMapPicker}
          onClose={() => setShowMapPicker(false)}
          onSaved={handleMapSaved}
          title={`Pin ${placeName.trim() || activeDistrictCenter.name} on Google Maps`}
          initialLat={placeLat ?? activeDistrictCenter.lat}
          initialLng={placeLng ?? activeDistrictCenter.lng}
          skipCustomerStorage={true}
        />
      )}
    </div>
  );
}
