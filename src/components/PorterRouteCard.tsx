import { useState } from 'react';
import {
  APIProvider,
  Map as GoogleMapView,
  AdvancedMarker,
  Pin,
} from '@vis.gl/react-google-maps';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

export type PorterRouteStage =
  | 'pending'
  | 'picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'completed';

interface PorterRouteCardProps {
  mode: 'delivery' | 'service';
  stage: PorterRouteStage;
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number;
  pickupLng?: number;
  dropLabel?: string;
  dropAddress: string;
  dropPincode?: string;
  dropLat?: number;
  dropLng?: number;
  partnerLat?: number;
  partnerLng?: number;
  pickedUpAt?: string;
  lastTrackedAt?: string;
  isMl?: boolean;
  interactive?: boolean;
  compact?: boolean;
  onMarkPickedUp?: () => void;
  onSimulateGps?: () => void;
  busy?: boolean;
}

function resolveCoord(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && n !== 0 ? n : fallback;
}

export default function PorterRouteCard({
  mode,
  stage,
  pickupLabel,
  pickupAddress,
  pickupLat,
  pickupLng,
  dropLabel,
  dropAddress,
  dropPincode,
  dropLat,
  dropLng,
  partnerLat,
  partnerLng,
  pickedUpAt,
  lastTrackedAt,
  isMl = false,
  interactive = false,
  compact = false,
  onMarkPickedUp,
  onSimulateGps,
  busy = false,
}: PorterRouteCardProps) {
  const [showLiveGoogleMap, setShowLiveGoogleMap] = useState(false);

  const pLat = resolveCoord(pickupLat, 11.2588);
  const pLng = resolveCoord(pickupLng, 75.7804);
  const dLat = resolveCoord(dropLat, 11.2715);
  const dLng = resolveCoord(dropLng, 75.7928);

  const isStage2 =
    stage === 'picked_up' ||
    stage === 'on_the_way' ||
    stage === 'delivered' ||
    stage === 'completed';
  const isFinished = stage === 'delivered' || stage === 'completed';

  const progressRatio = isFinished
    ? 1
    : stage === 'on_the_way'
      ? 0.72
      : stage === 'picked_up'
        ? 0.3
        : 0;

  const liveLat = Number.isFinite(Number(partnerLat)) && Number(partnerLat) !== 0
    ? Number(partnerLat)
    : Number((pLat + (dLat - pLat) * progressRatio).toFixed(5));
  const liveLng = Number.isFinite(Number(partnerLng)) && Number(partnerLng) !== 0
    ? Number(partnerLng)
    : Number((pLng + (dLng - pLng) * progressRatio).toFixed(5));

  const directionsHref = isStage2
    ? `https://www.google.com/maps/dir/?api=1&origin=${liveLat},${liveLng}&destination=${dLat},${dLng}`
    : `https://www.google.com/maps/search/?api=1&query=${pLat},${pLng}`;

  const resolvedPickupTitle =
    pickupLabel || (isMl ? 'സ്റ്റോർ / ഹബ് പിക്കപ്പ്' : 'Store / Hub Pickup');
  const resolvedPickupAddr =
    pickupAddress || (isMl ? 'അമൽ ഡെയ്‌ലി മാർട്ട് മെയിൻ ഹബ്' : 'Amal Hub Pickup Point');
  const resolvedDropTitle =
    dropLabel || (isMl ? 'കസ്റ്റമർ ലൊക്കേഷൻ' : 'Customer Drop Location');

  const markerX = 28 + progressRatio * 244;
  const markerY = 66 - Math.sin(progressRatio * Math.PI) * 26;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700/70 bg-slate-50/90 dark:bg-slate-900/50 p-3 space-y-2.5 text-xs">
      {/* Stage Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-extrabold text-slate-900 dark:text-slate-100">
          {!isStage2
            ? isMl
              ? 'ഘട്ടം 1 · പിക്കപ്പ് ലൊക്കേഷൻ'
              : 'Stage 1 · Pickup Location'
            : isFinished
              ? isMl
                ? mode === 'service'
                  ? 'പൂർത്തിയായി · കസ്റ്റമർ സ്ഥലം'
                  : 'ഡെലിവർ ചെയ്തു · കസ്റ്റമർ സ്ഥലം'
                : mode === 'service'
                  ? 'Completed at Customer Location'
                  : 'Delivered at Drop Location'
              : isMl
                ? 'ഘട്ടം 2 · കസ്റ്റമർ / ഡ്രോപ്പ് ലൊക്കേഷൻ'
                : 'Stage 2 · Customer Drop Route'}
        </span>
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
          {isStage2
            ? `GPS ${liveLat.toFixed(4)}, ${liveLng.toFixed(4)}`
            : `Pickup ${pLat.toFixed(4)}, ${pLng.toFixed(4)}`}
        </span>
      </div>

      {/* Stage 1: Pickup Card */}
      {!isStage2 ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-amber-200 dark:border-amber-800/60 p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                {resolvedPickupTitle}
              </p>
              <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
                {resolvedPickupAddr}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {pLat.toFixed(4)}, {pLng.toFixed(4)}
              </p>
            </div>
            <a
              href={directionsHref}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-[11px] whitespace-nowrap hover:bg-slate-200"
            >
              {isMl ? 'മാപ്പ് കാണുക' : 'Pickup Map'}
            </a>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {isMl
                ? 'പിക്കപ്പ് രേഖപ്പെടുത്തിയാൽ കസ്റ്റമർ ഡ്രോപ്പ് റൂട്ട് & ലൈവ് മാപ്പ് തുറക്കും.'
                : 'Mark Picked Up to unlock Customer Drop location & live route map.'}
            </p>
            {interactive && onMarkPickedUp && (
              <button
                type="button"
                disabled={busy}
                onClick={onMarkPickedUp}
                className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
              >
                {isMl ? 'പിക്കപ്പ് ചെയ്തു →' : 'Mark Picked Up →'}
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Stage 2: Drop Location + Interactive Route Map Preview */
        <div className="space-y-2.5">
          {/* Vector Porter Route Preview Canvas */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-sky-200 dark:border-sky-800/60 overflow-hidden">
            <svg
              viewBox="0 0 300 96"
              className="w-full h-24 block bg-gradient-to-br from-sky-50 via-white to-emerald-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800"
              role="img"
              aria-label="Route progress between pickup and customer location"
            >
              <path
                d="M28 66 Q150 18 272 66"
                fill="none"
                stroke="#cbd5e1"
                strokeWidth="3"
                strokeDasharray="5 4"
              />
              <path
                d="M28 66 Q150 18 272 66"
                fill="none"
                stroke={isFinished ? '#059669' : '#0284c7'}
                strokeWidth="3.2"
                strokeDasharray="280"
                strokeDashoffset={Math.round(280 * (1 - progressRatio))}
              />
              {/* Pickup Node */}
              <circle cx="28" cy="66" r="6" fill="#0f172a" />
              <text x="28" y="84" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#475569">
                Pickup
              </text>
              {/* Partner Live Dot */}
              <circle cx={markerX} cy={markerY} r="7" fill={isFinished ? '#059669' : '#0284c7'} />
              <circle cx={markerX} cy={markerY} r="3" fill="#ffffff" />
              {/* Drop Node */}
              <circle cx="272" cy="66" r="6" fill="#059669" />
              <text x="272" y="84" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#047857">
                Customer
              </text>
            </svg>

            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    {resolvedDropTitle}
                  </p>
                  <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {dropAddress}
                    {dropPincode ? ` · ${dropPincode}` : ''}
                  </p>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                    Drop {dLat.toFixed(4)}, {dLng.toFixed(4)}
                    {pickedUpAt ? ` · Picked ${new Date(pickedUpAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                    {lastTrackedAt ? ` · Synced ${new Date(lastTrackedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </p>
                </div>
              </div>

              {!compact && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <a
                    href={directionsHref}
                    target="_blank"
                    rel="noreferrer"
                    className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-extrabold inline-flex items-center whitespace-nowrap hover:opacity-90"
                  >
                    {isMl ? 'വഴി കാണുക (Directions)' : 'Open Directions ↗'}
                  </a>

                  {GOOGLE_MAPS_API_KEY && (
                    <button
                      type="button"
                      onClick={() => setShowLiveGoogleMap(prev => !prev)}
                      className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      {showLiveGoogleMap
                        ? isMl
                          ? 'മാപ്പ് മറയ്ക്കുക'
                          : 'Hide Map'
                        : isMl
                          ? 'ലൈവ് മാപ്പ് കാണുക'
                          : 'Interactive Map'}
                    </button>
                  )}

                  {interactive && !isFinished && onSimulateGps && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onSimulateGps}
                      className="h-8 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-extrabold cursor-pointer whitespace-nowrap"
                    >
                      {isMl ? 'ലൈവ് GPS അപ്ഡേറ്റ്' : 'Update / Simulate Live GPS'}
                    </button>
                  )}
                </div>
              )}

              {compact && (
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                  <span className="font-semibold text-slate-600 dark:text-slate-400">
                    {isMl ? 'പിക്കപ്പ്' : 'Pickup'}: {resolvedPickupAddr}
                  </span>
                  <a
                    href={directionsHref}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    {isMl ? 'മാപ്പ് റൂട്ട് ↗' : 'Route Map ↗'}
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Optional Embedded Interactive Google Map (when API key is present) */}
          {showLiveGoogleMap && GOOGLE_MAPS_API_KEY && (
            <div className="h-44 w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
              <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
                <GoogleMapView
                  defaultCenter={{ lat: liveLat, lng: liveLng }}
                  center={{ lat: liveLat, lng: liveLng }}
                  defaultZoom={13}
                  mapId="porter-route-map"
                  disableDefaultUI
                  gestureHandling="cooperative"
                >
                  <AdvancedMarker position={{ lat: pLat, lng: pLng }} title="Pickup">
                    <Pin background="#0f172a" glyphColor="#ffffff" borderColor="#0f172a" />
                  </AdvancedMarker>
                  <AdvancedMarker position={{ lat: liveLat, lng: liveLng }} title="Partner">
                    <Pin background="#0284c7" glyphColor="#ffffff" borderColor="#0369a1" />
                  </AdvancedMarker>
                  <AdvancedMarker position={{ lat: dLat, lng: dLng }} title="Customer">
                    <Pin background="#059669" glyphColor="#ffffff" borderColor="#047857" />
                  </AdvancedMarker>
                </GoogleMapView>
              </APIProvider>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
