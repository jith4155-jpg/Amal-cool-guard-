import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { parseGrocerySummaryToBillItems } from './GroceryBillReceipt';
import { resolveOrderDeliveryDistanceAndFee } from '../utils/groceryStore';

interface ActiveDeliveryExecutionProps {
  order: any;
  storePickupAddress: string;
  storePickupLat?: number;
  storePickupLng?: number;
  defaultUpiId: string;
  partnerName: string;
  busy: boolean;
  onClose: () => void;
  onCompletePickup: () => Promise<void>;
  onCompleteDelivery: (options: { collectedVia: 'CASH' | 'UPI' | 'PREPAID' }) => Promise<void>;
}

const CHECKLIST_PREFIX = 'amal_delivery_pickup_checks_v1_';
const PARTNER_UPI_ID_KEY = 'amal_delivery_partner_upi_id_v1';
const PARTNER_QR_DATA_KEY = 'amal_delivery_partner_qr_img_v1';

function buildGoogleMapsUrl(
  lat?: number,
  lng?: number,
  fallbackQuery?: string
): string {
  if (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      `${lat},${lng}`
    )}&travelmode=driving`;
  }
  const query = String(fallbackQuery || '').trim();
  if (query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }
  return 'https://www.google.com/maps';
}

interface SlideToCompleteProps {
  disabled: boolean;
  busy: boolean;
  label: string;
  disabledLabel: string;
  onComplete: () => void;
}

function SlideToCompletePickup({
  disabled,
  busy,
  label,
  disabledLabel,
  onComplete,
}: SlideToCompleteProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const [dragOffset, setDragOffset] = useState(0);

  const getMaxTravel = () => {
    const w = trackRef.current?.clientWidth || 320;
    return Math.max(120, w - 70);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || busy) return;
    draggingRef.current = true;
    startXRef.current = e.clientX;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled || busy) return;
    const dx = e.clientX - startXRef.current;
    const limit = getMaxTravel();
    setDragOffset(Math.max(0, Math.min(limit, dx)));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    const limit = getMaxTravel();
    if (!disabled && !busy && dragOffset >= limit * 0.6) {
      setDragOffset(limit);
      onComplete();
    } else {
      setDragOffset(0);
    }
  };

  useEffect(() => {
    if (!busy) setDragOffset(0);
  }, [busy]);

  return (
    <div
      ref={trackRef}
      role="button"
      aria-disabled={disabled || busy}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative h-14 rounded-full select-none touch-none flex items-center justify-center overflow-hidden shadow-md transition-colors ${
        disabled
          ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
          : busy
            ? 'bg-[#006b56] text-white cursor-wait'
            : 'bg-[#007f66] text-white cursor-grab active:cursor-grabbing'
      }`}
    >
      <div
        style={{ left: `${8 + dragOffset}px` }}
        className="absolute top-1.5 bottom-1.5 w-[52px] rounded-full bg-white shadow-sm flex items-center justify-center transition-[left] duration-100 pointer-events-none"
      >
        <span
          className={`text-lg font-black ${
            disabled ? 'text-slate-400' : 'text-[#007f66]'
          }`}
        >
          →
        </span>
      </div>
      <span className="pl-12 pr-4 text-xs sm:text-sm font-black tracking-wide uppercase pointer-events-none truncate">
        {busy ? 'Completing Pickup...' : disabled ? disabledLabel : label}
      </span>
    </div>
  );
}

export default function ActiveDeliveryExecution({
  order,
  storePickupAddress,
  storePickupLat,
  storePickupLng,
  defaultUpiId,
  partnerName,
  busy,
  onClose,
  onCompletePickup,
  onCompleteDelivery,
}: ActiveDeliveryExecutionProps) {
  const orderKey = String(order.orderId || order.id);
  const stage: 'pickup' | 'drop' =
    order.deliveryBoyStatus === 'picked_up' ||
    order.deliveryBoyStatus === 'out_for_delivery' ||
    order.deliveryStatus === 'shipped'
      ? 'drop'
      : 'pickup';

  const items = useMemo(
    () =>
      parseGrocerySummaryToBillItems(
        order.groceryItemsSummary,
        order.productName,
        Number(order.productPrice || order.price || 0),
        Number(order.quantity || 1)
      ),
    [order.groceryItemsSummary, order.productName, order.productPrice, order.price, order.quantity]
  );

  const { distanceKm, deliveryFee } = useMemo(
    () => resolveOrderDeliveryDistanceAndFee(order),
    [order]
  );

  const orderTotal = Math.max(0, Math.round(Number(order.price || order.productPrice || 0)));
  const isCod = order.paymentMethod === 'COD';
  const isAlreadyPaid =
    !isCod ||
    order.paymentStatus === 'Paid' ||
    order.paymentStatus === 'COD Collected / Paid';

  // Persistent pickup checklist per order
  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(`${CHECKLIST_PREFIX}${orderKey}`);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(`${CHECKLIST_PREFIX}${orderKey}`, JSON.stringify(checkedMap));
    } catch {
      // ignore
    }
  }, [checkedMap, orderKey]);

  const checkedCount = items.reduce((sum, _, idx) => sum + (checkedMap[idx] ? 1 : 0), 0);
  const allItemsChecked = items.length > 0 && checkedCount === items.length;

  const toggleItem = (idx: number) => {
    setCheckedMap(prev => ({ ...prev, [idx]: !prev[idx] }));
  };

  // Payment collection mode for COD orders
  const [collectTab, setCollectTab] = useState<'CASH' | 'UPI'>('CASH');
  const [cashConfirmed, setCashConfirmed] = useState(false);
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [showUpiEditor, setShowUpiEditor] = useState(false);
  const [customUpiId, setCustomUpiId] = useState<string>(() => {
    if (typeof window === 'undefined') return defaultUpiId;
    return localStorage.getItem(PARTNER_UPI_ID_KEY) || defaultUpiId || 'amalcoolguard@upi';
  });
  const [customQrImage, setCustomQrImage] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(PARTNER_QR_DATA_KEY) || '';
  });
  const [generatedQrDataUrl, setGeneratedQrDataUrl] = useState<string>('');

  const effectiveUpiId = (customUpiId || defaultUpiId || 'amalcoolguard@upi').trim();
  const upiPayUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: effectiveUpiId,
      pn: partnerName || 'Daily Mart Delivery',
      am: String(orderTotal),
      cu: 'INR',
      tn: `Order ${orderKey}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [effectiveUpiId, partnerName, orderTotal, orderKey]);

  useEffect(() => {
    if (stage !== 'drop' || collectTab !== 'UPI' || customQrImage) return;
    let active = true;
    QRCode.toDataURL(upiPayUri, { width: 240, margin: 2 })
      .then(url => {
        if (active) setGeneratedQrDataUrl(url);
      })
      .catch(() => {
        if (active) setGeneratedQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [stage, collectTab, upiPayUri, customQrImage]);

  const handleQrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        setCustomQrImage(result);
        try {
          localStorage.setItem(PARTNER_QR_DATA_KEY, result);
        } catch {
          // ignore storage quota errors
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const saveUpiId = (nextVal: string) => {
    setCustomUpiId(nextVal);
    try {
      localStorage.setItem(PARTNER_UPI_ID_KEY, nextVal.trim());
    } catch {
      // ignore
    }
  };

  const clearCustomQrImage = () => {
    setCustomQrImage('');
    try {
      localStorage.removeItem(PARTNER_QR_DATA_KEY);
    } catch {
      // ignore
    }
  };

  const pickupMapsUrl = buildGoogleMapsUrl(
    order.pickupLat ?? storePickupLat,
    order.pickupLng ?? storePickupLng,
    order.pickupAddress || storePickupAddress || 'Amal Daily Mart Hub'
  );

  const dropAddressFull = [order.address, order.pincode].filter(Boolean).join(', ');
  const dropMapsUrl = buildGoogleMapsUrl(order.dropLat, order.dropLng, dropAddressFull);
  const cleanPhone = String(order.phoneNumber || '').replace(/\D/g, '');

  const handlePickupFinish = async () => {
    await onCompletePickup();
    try {
      localStorage.removeItem(`${CHECKLIST_PREFIX}${orderKey}`);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#f6f7f9] text-slate-900 flex flex-col w-full max-w-full overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 bg-[#007f66] text-white px-4 flex items-center justify-between gap-2 shrink-0 shadow-sm">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
            {stage === 'pickup' ? 'Step 1 · Store Pickup' : 'Step 2 · Customer Delivery'}
          </p>
          <p className="font-black text-sm truncate">Order #{orderKey}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer shrink-0"
        >
          Back
        </button>
      </header>

      {/* Summary Strip (Order Value, Distance, Payout — NO invoice/bill breakdown) */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3 text-xs shrink-0">
        <div>
          <span className="text-slate-500 font-semibold">Order Value: </span>
          <span className="font-black text-slate-900 tabular-nums">
            ₹{orderTotal.toLocaleString('en-IN')}
          </span>
        </div>
        <div className="text-right tabular-nums">
          <span className="font-bold text-slate-700">{distanceKm} km</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-black text-[#007f66]">Fee ₹{deliveryFee}</span>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 max-w-xl w-full mx-auto space-y-4">
        {stage === 'pickup' ? (
          <>
            {/* Pickup Button → Opens Pickup Location in Google Maps */}
            <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-black uppercase tracking-wider text-[#007f66]">
                    Pickup Location
                  </p>
                  <p className="font-black text-sm text-slate-900 break-words mt-0.5">
                    {order.pickupAddress || storePickupAddress || 'Amal Daily Mart Hub'}
                  </p>
                </div>
              </div>
              <a
                href={pickupMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 rounded-xl bg-[#007f66] hover:bg-[#006b56] text-white font-black text-sm flex items-center justify-center gap-2 shadow-sm"
              >
                <span>📍</span>
                <span>Pickup · Open in Google Maps</span>
              </a>
            </div>

            {/* Interactive Grocery Item Checklist (Names & Quantities ONLY — NO prices) */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <p className="text-xs font-black text-slate-900">
                  Collect Grocery Items
                </p>
                <span
                  className={`text-[11px] font-black px-2 py-0.5 rounded-full tabular-nums ${
                    allItemsChecked
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {checkedCount} / {items.length}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {items.map((item, idx) => {
                  const isChecked = Boolean(checkedMap[idx]);
                  return (
                    <button
                      key={`${orderKey}_chk_${idx}`}
                      type="button"
                      onClick={() => toggleItem(idx)}
                      className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition cursor-pointer ${
                        isChecked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition ${
                          isChecked
                            ? 'bg-[#007f66] border-[#007f66] text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <span className="text-xs font-black">✓</span>}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-bold leading-snug break-words ${
                            isChecked ? 'text-emerald-900 line-through' : 'text-slate-900'
                          }`}
                        >
                          {item.name}
                        </p>
                        <p className="text-xs font-semibold text-slate-500">
                          {item.unitLabel || 'Standard'}
                          {item.quantity > 1 ? ` · Qty: ${item.quantity}` : ' · Qty: 1'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Customer Drop Location + Google Maps Navigation */}
            <div className="bg-white rounded-2xl border border-sky-200 p-4 shadow-2xs space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-black uppercase tracking-wider text-sky-700">
                    Customer Drop Location
                  </p>
                  <p className="font-black text-base text-slate-900 mt-0.5">
                    {order.customerName || 'Customer'}
                  </p>
                  <p className="text-xs text-slate-700 leading-relaxed break-words mt-0.5">
                    {dropAddressFull || 'Delivery address unavailable'}
                  </p>
                </div>
                {cleanPhone && (
                  <a
                    href={`tel:${cleanPhone}`}
                    className="h-9 px-3 rounded-xl bg-slate-900 text-white text-xs font-black flex items-center shrink-0"
                  >
                    Call
                  </a>
                )}
              </div>

              <a
                href={dropMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-sm flex items-center justify-center gap-2 shadow-sm"
              >
                <span>🧭</span>
                <span>Navigate to Customer (Google Maps)</span>
              </a>
            </div>

            {/* Payment Collection Block */}
            {isAlreadyPaid ? (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-3 text-center">
                <p className="text-xs font-black uppercase tracking-wider text-emerald-800">
                  Payment Status
                </p>
                <p className="text-lg font-black text-emerald-950">
                  Already Paid Online
                </p>
                <p className="text-xs text-emerald-800 font-semibold">
                  No cash to collect from customer. Hand over the grocery items and confirm delivery below.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onCompleteDelivery({ collectedVia: 'PREPAID' })}
                  className="w-full h-12 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-50 text-white font-black text-sm cursor-pointer shadow-sm"
                >
                  {busy ? 'Completing...' : `Confirm Delivery (+₹${deliveryFee})`}
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
                <div className="text-center space-y-0.5">
                  <p className="text-[10.5px] font-black uppercase tracking-wider text-amber-700">
                    Collect Payment on Delivery
                  </p>
                  <p className="text-3xl font-black text-slate-900 tabular-nums">
                    ₹{orderTotal.toLocaleString('en-IN')}
                  </p>
                </div>

                {/* Cash / UPI Mode Switch */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCollectTab('CASH')}
                    className={`h-10 rounded-xl font-black text-xs border cursor-pointer transition ${
                      collectTab === 'CASH'
                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    💵 Cash (COD)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectTab('UPI')}
                    className={`h-10 rounded-xl font-black text-xs border cursor-pointer transition ${
                      collectTab === 'UPI'
                        ? 'bg-[#007f66] text-white border-[#007f66] shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    📱 UPI / Scanner
                  </button>
                </div>

                {collectTab === 'CASH' ? (
                  <div className="space-y-3 pt-1">
                    <label className="flex items-center gap-3 rounded-xl bg-amber-50 border border-amber-200 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cashConfirmed}
                        onChange={e => setCashConfirmed(e.target.checked)}
                        className="w-5 h-5 accent-emerald-600 shrink-0"
                      />
                      <span className="text-xs font-bold text-amber-950">
                        I collected ₹{orderTotal.toLocaleString('en-IN')} cash from the customer
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={!cashConfirmed || busy}
                      onClick={() => onCompleteDelivery({ collectedVia: 'CASH' })}
                      className="w-full h-12 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-45 text-white font-black text-sm cursor-pointer shadow-sm"
                    >
                      {busy ? 'Completing...' : `Collect Cash & Complete (+₹${deliveryFee})`}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 pt-1">
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-col items-center gap-2">
                      {customQrImage ? (
                        <img
                          src={customQrImage}
                          alt="Partner UPI Scanner QR"
                          className="w-48 h-48 object-contain rounded-xl bg-white border border-slate-200 p-1"
                        />
                      ) : generatedQrDataUrl ? (
                        <img
                          src={generatedQrDataUrl}
                          alt="UPI Payment QR"
                          className="w-48 h-48 object-contain rounded-xl bg-white border border-slate-200 p-1"
                        />
                      ) : (
                        <div className="w-48 h-48 rounded-xl bg-white border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                          Generating QR...
                        </div>
                      )}
                      <p className="text-xs font-bold text-slate-700 break-all text-center">
                        UPI ID: <span className="text-slate-950">{effectiveUpiId}</span>
                      </p>
                      <div className="flex items-center gap-2 flex-wrap justify-center">
                        <a
                          href={upiPayUri}
                          className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center"
                        >
                          Open UPI App
                        </a>
                        <button
                          type="button"
                          onClick={() => setShowUpiEditor(v => !v)}
                          className="h-9 px-3 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
                        >
                          {showUpiEditor ? 'Hide QR Settings' : 'Add / Change My QR'}
                        </button>
                      </div>
                    </div>

                    {showUpiEditor && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                        <label className="block space-y-1">
                          <span className="font-bold text-slate-700">My UPI ID</span>
                          <input
                            type="text"
                            value={customUpiId}
                            onChange={e => saveUpiId(e.target.value)}
                            placeholder="name@upi"
                            className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold"
                          />
                        </label>
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="px-3 py-2 rounded-lg bg-[#007f66] text-white font-bold cursor-pointer">
                            Upload Scanner QR Image
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleQrImageUpload}
                              className="hidden"
                            />
                          </label>
                          {customQrImage && (
                            <button
                              type="button"
                              onClick={clearCustomQrImage}
                              className="px-3 py-2 rounded-lg bg-red-50 text-red-700 font-bold cursor-pointer"
                            >
                              Use Auto QR
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <label className="flex items-center gap-3 rounded-xl bg-emerald-50 border border-emerald-200 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={upiConfirmed}
                        onChange={e => setUpiConfirmed(e.target.checked)}
                        className="w-5 h-5 accent-emerald-600 shrink-0"
                      />
                      <span className="text-xs font-bold text-emerald-950">
                        Confirmed ₹{orderTotal.toLocaleString('en-IN')} received via UPI / Scanner
                      </span>
                    </label>

                    <button
                      type="button"
                      disabled={!upiConfirmed || busy}
                      onClick={() => onCompleteDelivery({ collectedVia: 'UPI' })}
                      className="w-full h-12 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-45 text-white font-black text-sm cursor-pointer shadow-sm"
                    >
                      {busy
                        ? 'Completing...'
                        : `Confirm Payment & Complete (+₹${deliveryFee})`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Sticky Slide Control for Step 1 Pickup Completion */}
      {stage === 'pickup' && (
        <div className="bg-white border-t border-slate-200 px-4 py-3 max-w-xl w-full mx-auto shrink-0">
          <SlideToCompletePickup
            disabled={!allItemsChecked}
            busy={busy}
            label="Slide to Complete Pickup"
            disabledLabel={`Tick all items (${checkedCount}/${items.length})`}
            onComplete={handlePickupFinish}
          />
        </div>
      )}
    </div>
  );
}
