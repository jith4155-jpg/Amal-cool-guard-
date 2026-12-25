import { useMemo } from 'react';
import {
  getZonesForDistrict,
  isDistrictBaseHub,
  normalizeHubId,
  resolveParentDistrictHub,
  type DeliveryHub,
} from '../utils/deliveryPartnerTypes';

interface DistrictZoneSelectorProps {
  deliveryHubs: DeliveryHub[];
  selectedHubId: string;
  onChangeHubId: (hubId: string) => void;
  compact?: boolean;
  disabled?: boolean;
}

export default function DistrictZoneSelector({
  deliveryHubs,
  selectedHubId,
  onChangeHubId,
  compact = false,
  disabled = false,
}: DistrictZoneSelectorProps) {
  const districtHubs = useMemo(
    () => deliveryHubs.filter(isDistrictBaseHub),
    [deliveryHubs]
  );

  const otherStandaloneHubs = useMemo(
    () =>
      deliveryHubs.filter(
        h => !isDistrictBaseHub(h) && !resolveParentDistrictHub(h, deliveryHubs)
      ),
    [deliveryHubs]
  );

  const cleanSelected = normalizeHubId(selectedHubId);
  const selectedObj = deliveryHubs.find(h => h.id === cleanSelected);
  const parentDistrict = selectedObj
    ? resolveParentDistrictHub(selectedObj, deliveryHubs)
    : cleanSelected
      ? resolveParentDistrictHub(cleanSelected, deliveryHubs)
      : null;

  const isOtherSelected = Boolean(
    cleanSelected && !parentDistrict && otherStandaloneHubs.some(h => h.id === cleanSelected)
  );
  const activeDistrictKey = isOtherSelected
    ? '__OTHER__'
    : parentDistrict?.id || districtHubs[0]?.id || '';

  const activeDistrictObj = districtHubs.find(d => d.id === activeDistrictKey) || null;
  const childZones = useMemo(() => {
    if (activeDistrictKey === '__OTHER__') return otherStandaloneHubs;
    if (!activeDistrictObj) return [];
    return getZonesForDistrict(activeDistrictObj, deliveryHubs);
  }, [activeDistrictKey, activeDistrictObj, deliveryHubs, otherStandaloneHubs]);

  const inputHeight = compact ? 'h-8 text-[11px]' : 'h-9 text-xs';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <label className="block space-y-1">
        <span className="font-bold text-gray-700 text-[10.5px]">District (14 Kerala)</span>
        <select
          disabled={disabled}
          value={activeDistrictKey}
          onChange={e => {
            const nextDistId = e.target.value;
            if (nextDistId === '__OTHER__') {
              onChangeHubId(otherStandaloneHubs[0]?.id || '');
              return;
            }
            const nextDist = districtHubs.find(d => d.id === nextDistId);
            if (!nextDist) {
              onChangeHubId('');
              return;
            }
            const zones = getZonesForDistrict(nextDist, deliveryHubs).filter(
              z => z.active !== false
            );
            // Default to first active zone if available, else the District Hub ID itself
            onChangeHubId(zones[0]?.id || nextDist.id);
          }}
          className={`w-full ${inputHeight} px-2.5 rounded-lg border border-emerald-300 bg-white font-bold outline-none focus:ring-2 focus:ring-emerald-500`}
        >
          {districtHubs.map(d => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.id}){d.active === false ? ' [Paused]' : ''}
            </option>
          ))}
          {otherStandaloneHubs.length > 0 && (
            <option value="__OTHER__">Other Custom Hubs</option>
          )}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="font-bold text-gray-700 text-[10.5px]">Zone / Place Code</span>
        <select
          disabled={disabled}
          value={cleanSelected || activeDistrictObj?.id || ''}
          onChange={e => onChangeHubId(e.target.value)}
          className={`w-full ${inputHeight} px-2.5 rounded-lg border border-emerald-300 bg-white font-mono font-bold outline-none focus:ring-2 focus:ring-emerald-500`}
        >
          {activeDistrictObj && (
            <option value={activeDistrictObj.id}>
              {activeDistrictObj.id} — {activeDistrictObj.name} (District Hub)
            </option>
          )}
          {childZones.map(z => (
            <option key={z.id} value={z.id}>
              {z.id} — {z.name} ({z.radiusKm || 5}km){z.active === false ? ' [Paused]' : ''}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
