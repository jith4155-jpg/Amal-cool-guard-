import {
  KERALA_DISTRICTS,
  normalizeHubId,
  type DeliveryHub,
} from './deliveryPartnerTypes';
import type { SavedDeliveryLocation } from './locationSync';

export interface ServiceAreaPlace {
  id: string;
  districtId: string;
  districtName: string;
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  radiusKm: number;
  active: boolean;
}

export interface ServiceAreaScope {
  mode: 'all' | 'restricted';
  districtIds: string[];
  places: ServiceAreaPlace[];
}

export const DEFAULT_SERVICE_AREA_SCOPE: ServiceAreaScope = {
  mode: 'all',
  districtIds: [],
  places: [],
};

const KERALA_DISTRICT_ALIASES: Record<string, string[]> = {
  thiruvananthapuram: ['thiruvananthapuram', 'trivandrum'],
  kollam: ['kollam', 'quilon'],
  pathanamthitta: ['pathanamthitta'],
  alappuzha: ['alappuzha', 'alleppey'],
  kottayam: ['kottayam'],
  idukki: ['idukki'],
  ernakulam: ['ernakulam', 'kochi', 'cochin'],
  thrissur: ['thrissur', 'trichur'],
  palakkad: ['palakkad', 'palghat'],
  malappuram: ['malappuram'],
  kozhikode: ['kozhikode', 'calicut'],
  wayanad: ['wayanad', 'wynad'],
  kannur: ['kannur', 'cannanore'],
  kasaragod: ['kasaragod', 'kasargod'],
};

export function calculateGeoDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function sanitizeServiceAreaScope(raw?: unknown): ServiceAreaScope {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SERVICE_AREA_SCOPE };
  }
  const src = raw as Partial<ServiceAreaScope>;
  const mode: 'all' | 'restricted' = src.mode === 'restricted' ? 'restricted' : 'all';

  const districtIds = Array.isArray(src.districtIds)
    ? Array.from(
        new Set(
          src.districtIds
            .map(id => normalizeHubId(String(id || '')))
            .filter(Boolean)
        )
      ).slice(0, 30)
    : [];

  const places: ServiceAreaPlace[] = Array.isArray(src.places)
    ? src.places
        .filter((p): p is ServiceAreaPlace => Boolean(p && typeof p === 'object' && String(p.name || '').trim()))
        .slice(0, 120)
        .map((p, idx) => {
          const districtId = normalizeHubId(String(p.districtId || ''));
          const matchedDistrict = KERALA_DISTRICTS.find(d => d.id === districtId);
          const radiusNum = Number(p.radiusKm);
          return {
            id: String(p.id || `place_${idx + 1}`).trim().slice(0, 64),
            districtId,
            districtName: String(
              p.districtName || matchedDistrict?.district || matchedDistrict?.name || ''
            )
              .trim()
              .slice(0, 80),
            name: String(p.name || '').trim().slice(0, 100),
            ...(p.address ? { address: String(p.address).trim().slice(0, 300) } : {}),
            ...(p.lat != null && Number.isFinite(Number(p.lat)) ? { lat: Number(p.lat) } : {}),
            ...(p.lng != null && Number.isFinite(Number(p.lng)) ? { lng: Number(p.lng) } : {}),
            radiusKm:
              Number.isFinite(radiusNum) && radiusNum > 0
                ? Math.max(1, Math.min(80, Math.round(radiusNum)))
                : 10,
            active: p.active !== false,
          };
        })
        .filter(p => Boolean(p.districtId && p.name))
    : [];

  return {
    mode,
    districtIds,
    places,
  };
}

function getLocationSearchText(loc?: SavedDeliveryLocation | null): string {
  if (!loc) return '';
  return `${loc.fullAddress || ''} ${loc.city || ''} ${loc.displayName || ''}`
    .trim()
    .toLowerCase();
}

function hasMeaningfulSavedLocation(loc?: SavedDeliveryLocation | null): boolean {
  if (!loc) return false;
  if (
    loc.lat != null &&
    loc.lng != null &&
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng)
  ) {
    return true;
  }
  const cleanFull = (loc.fullAddress || '').trim().toLowerCase();
  const cleanDisp = (loc.displayName || '').trim().toLowerCase();
  const isPlaceholder = (v: string) => !v || v === 'kerala, india' || v === 'india';
  return !isPlaceholder(cleanFull) || !isPlaceholder(cleanDisp) || Boolean((loc.city || '').trim());
}

function findDistrictAliasesForHub(hub: DeliveryHub): string[] {
  const baseName = String(hub.district || hub.name || '').trim().toLowerCase();
  const fromMap = KERALA_DISTRICT_ALIASES[baseName] || [];
  return Array.from(new Set([baseName, ...fromMap].filter(Boolean)));
}

function detectNamedKeralaDistrictId(
  textLower: string,
  hubs: DeliveryHub[]
): string | null {
  if (!textLower) return null;
  for (const dist of KERALA_DISTRICTS) {
    const aliases = findDistrictAliasesForHub(dist);
    if (aliases.some(alias => textLower.includes(alias))) {
      return dist.id;
    }
  }
  for (const hub of hubs) {
    if (!hub.parentHubId && hub.district) {
      const aliases = findDistrictAliasesForHub(hub);
      if (aliases.some(alias => textLower.includes(alias))) {
        return normalizeHubId(hub.id);
      }
    }
  }
  return null;
}

/**
 * Infers the matching Kerala District Hub ID from a user's GPS / Google Maps location.
 */
export function inferKeralaDistrictHubFromLocation(
  savedLocation: SavedDeliveryLocation | null | undefined,
  hubs: DeliveryHub[] = KERALA_DISTRICTS
): DeliveryHub | null {
  if (!savedLocation) return null;
  const districtHubs = hubs.filter(h => !h.parentHubId && h.active !== false);
  const pool = districtHubs.length > 0 ? districtHubs : KERALA_DISTRICTS;

  const textLower = getLocationSearchText(savedLocation);
  const namedId = detectNamedKeralaDistrictId(textLower, pool);
  if (namedId) {
    const byId = pool.find(h => normalizeHubId(h.id) === namedId);
    if (byId) return byId;
  }

  if (
    savedLocation.lat != null &&
    savedLocation.lng != null &&
    Number.isFinite(savedLocation.lat) &&
    Number.isFinite(savedLocation.lng)
  ) {
    const { lat, lng } = savedLocation;
    // Reasonable Kerala bounding box check
    if (lat >= 8.0 && lat <= 13.0 && lng >= 74.5 && lng <= 77.9) {
      let best: { hub: DeliveryHub; distKm: number } | null = null;
      for (const h of pool) {
        if (h.lat == null || h.lng == null) continue;
        const d = calculateGeoDistanceKm(lat, lng, h.lat, h.lng);
        if (!best || d < best.distKm) {
          best = { hub: h, distKm: d };
        }
      }
      if (best && best.distKm <= 80) {
        return best.hub;
      }
    }
  }

  return null;
}

function doesSavedLocationMatchPlace(
  savedLocation: SavedDeliveryLocation,
  place: ServiceAreaPlace
): boolean {
  const hasUserCoords =
    savedLocation.lat != null &&
    savedLocation.lng != null &&
    Number.isFinite(savedLocation.lat) &&
    Number.isFinite(savedLocation.lng);
  const hasPlaceCoords =
    place.lat != null &&
    place.lng != null &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng);

  if (hasUserCoords && hasPlaceCoords) {
    const distKm = calculateGeoDistanceKm(
      savedLocation.lat!,
      savedLocation.lng!,
      place.lat!,
      place.lng!
    );
    const maxRadius = Math.max(1, Number(place.radiusKm) || 10);
    if (distKm <= maxRadius) {
      return true;
    }
  }

  // Complementary town/place name match when either side has no coordinates,
  // or when the user's saved Google Maps/address string explicitly names that place.
  const placeNameLower = place.name.trim().toLowerCase();
  if (placeNameLower.length >= 3) {
    const textLower = getLocationSearchText(savedLocation);
    if (textLower.includes(placeNameLower)) {
      if (!hasUserCoords || !hasPlaceCoords) {
        return true;
      }
      // If both have coordinates, still allow exact name match within generous 35 km town boundary
      const distKm = calculateGeoDistanceKm(
        savedLocation.lat!,
        savedLocation.lng!,
        place.lat!,
        place.lng!
      );
      if (distKm <= Math.max(35, (Number(place.radiusKm) || 10) * 2)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Evaluates whether a customer at `savedLocation` (or explicit `explicitSelectedHubId`)
 * should see a section configured with `scope`.
 *
 * Rules:
 * - mode === 'all' => always visible (true).
 * - mode === 'restricted':
 *   - No districts selected => hidden (false).
 *   - For an enabled district:
 *     * If specific active places are added under that district => user MUST match one of those places (GPS radius or place name).
 *     * If NO specific places are added under that district => entire district is visible.
 *   - Never falls back to a default Wayanad district when customer location is unset.
 */
export function isLocationAllowedForScope(
  rawScope: ServiceAreaScope | null | undefined,
  savedLocation: SavedDeliveryLocation | null | undefined,
  explicitSelectedHubId?: string | null,
  hubs: DeliveryHub[] = KERALA_DISTRICTS
): boolean {
  const scope = sanitizeServiceAreaScope(rawScope);
  if (scope.mode !== 'restricted') {
    return true;
  }

  const enabledDistrictIds = Array.from(
    new Set(scope.districtIds.map(id => normalizeHubId(id)).filter(Boolean))
  );
  if (enabledDistrictIds.length === 0) {
    return false;
  }

  const allHubsPool = hubs.length > 0 ? hubs : KERALA_DISTRICTS;

  // Priority 1: Customer's Google Maps / Phone GPS saved location
  if (hasMeaningfulSavedLocation(savedLocation) && savedLocation) {
    const textLower = getLocationSearchText(savedLocation);
    const namedDistrictId = detectNamedKeralaDistrictId(textLower, allHubsPool);
    const hasCoords =
      savedLocation.lat != null &&
      savedLocation.lng != null &&
      Number.isFinite(savedLocation.lat) &&
      Number.isFinite(savedLocation.lng);

    // First check place-level matches across all enabled districts
    for (const distId of enabledDistrictIds) {
      const distPlaces = scope.places.filter(
        p => p.active !== false && normalizeHubId(p.districtId) === distId
      );
      if (distPlaces.length > 0) {
        if (distPlaces.some(place => doesSavedLocationMatchPlace(savedLocation, place))) {
          return true;
        }
        continue;
      }

      // District-wide (no sub-places added under this district)
      const distHub =
        allHubsPool.find(h => normalizeHubId(h.id) === distId) ||
        KERALA_DISTRICTS.find(h => h.id === distId);
      if (!distHub) continue;

      if (namedDistrictId) {
        if (namedDistrictId === distId) {
          return true;
        }
        // Address explicitly names another district -> do not match this district
        continue;
      }

      if (hasCoords && distHub.lat != null && distHub.lng != null) {
        const inferred = inferKeralaDistrictHubFromLocation(savedLocation, allHubsPool);
        if (inferred && normalizeHubId(inferred.id) === distId) {
          return true;
        }
        const distKm = calculateGeoDistanceKm(
          savedLocation.lat!,
          savedLocation.lng!,
          distHub.lat,
          distHub.lng
        );
        if (distKm <= 45) {
          return true;
        }
      }
    }

    return false;
  }

  // Priority 2: Only if customer has NOT saved a GPS/Google Maps location yet,
  // check an EXPLICITLY chosen district/zone hub (never default to Wayanad).
  const cleanHubId = normalizeHubId(explicitSelectedHubId || '');
  if (!cleanHubId) {
    return false;
  }

  const matchedHub = allHubsPool.find(h => normalizeHubId(h.id) === cleanHubId);
  const parentDistrictId = normalizeHubId(matchedHub?.parentHubId || cleanHubId);

  if (!enabledDistrictIds.includes(parentDistrictId)) {
    return false;
  }

  const distPlaces = scope.places.filter(
    p => p.active !== false && normalizeHubId(p.districtId) === parentDistrictId
  );

  // If admin enabled the whole district with no place filter, explicit district selection matches
  if (distPlaces.length === 0) {
    return true;
  }

  // If admin locked to specific places inside that district, only match if the user explicitly picked a matching zone hub
  if (matchedHub && matchedHub.parentHubId) {
    const hubNameLower = matchedHub.name.trim().toLowerCase();
    return distPlaces.some(place => {
      if (hubNameLower && place.name.trim().toLowerCase() === hubNameLower) {
        return true;
      }
      if (
        matchedHub.lat != null &&
        matchedHub.lng != null &&
        place.lat != null &&
        place.lng != null
      ) {
        return (
          calculateGeoDistanceKm(matchedHub.lat, matchedHub.lng, place.lat, place.lng) <=
          Math.max(1, Number(place.radiusKm) || 10)
        );
      }
      return false;
    });
  }

  return false;
}

export function summarizeServiceAreaScope(scope?: ServiceAreaScope | null): string {
  const clean = sanitizeServiceAreaScope(scope);
  if (clean.mode !== 'restricted') {
    return 'All Kerala Districts';
  }
  if (clean.districtIds.length === 0) {
    return 'Restricted (0 districts active)';
  }
  const names = clean.districtIds.map(id => {
    const dist = KERALA_DISTRICTS.find(d => d.id === id);
    const activePlaces = clean.places.filter(
      p => p.active !== false && normalizeHubId(p.districtId) === id
    );
    const label = dist ? dist.name : id;
    if (activePlaces.length > 0) {
      const sample = activePlaces
        .slice(0, 2)
        .map(p => p.name)
        .join(', ');
      return `${label} (${sample}${activePlaces.length > 2 ? ` +${activePlaces.length - 2}` : ''})`;
    }
    return label;
  });
  return names.join(' · ');
}
