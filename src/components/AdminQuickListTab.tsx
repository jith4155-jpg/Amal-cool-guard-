import { useState } from 'react';
import { StorePaymentSettings, saveAllOrders } from '../utils/storeSync';
import { updateDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';

interface AdminQuickListTabProps {
  orders: any[];
  setOrders: React.Dispatch<React.SetStateAction<any[]>>;
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    next:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
    msg?: string
  ) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
}

export default function AdminQuickListTab({
  orders,
  setOrders,
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
}: AdminQuickListTabProps) {
  const isEnabled = paymentSettings.enableQuickList !== false;
  const quickListOrders = orders.filter(o => o.orderType === 'quick_list');
  const [quotePriceInput, setQuotePriceInput] = useState<Record<string, string>>({});

  const handleToggle = async () => {
    const nextVal = !isEnabled;
    await savePaymentSettingsDirect(
      prev => ({ ...prev, enableQuickList: nextVal }),
      nextVal
        ? '✓ Quick List / Note Order Option is now SHOWN on the storefront!'
        : '🚫 Quick List / Note Order Option is now HIDDEN.'
    );
  };

  const handleQuoteAndConfirm = async (order: any) => {
    const orderKey = String(order.orderId || order.id);
    const targetDocId = String(order.docId || order.id || '');
    const rawPrice = Number(quotePriceInput[orderKey] ?? order.price ?? 0);
    if (Number.isNaN(rawPrice) || rawPrice <= 0) {
      showToast('Please enter a valid quoted total price (₹).', 'error');
      return;
    }

    const patch = {
      price: rawPrice,
      status: 'confirmed',
      paymentStatus: order.paymentMethod === 'COD' ? 'COD Pending' : 'Awaiting Delivery Payment',
    };

    try {
      if (targetDocId) {
        await updateDoc(doc(db, 'bookings', targetDocId), patch);
      }
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id ? { ...o, ...patch } : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(`✓ Quoted ₹${rawPrice} and confirmed Quick List Order #${orderKey}!`);
    } catch {
      showToast('Could not save price quote.', 'error');
    }
  };

  return (
    <div className="space-y-3">
      <div className="bg-white p-3 sm:p-3.5 rounded-xl shadow-sm border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <h2 className="font-extrabold text-sm text-gray-900 flex items-center gap-1.5">
            <span>📝</span> Quick List / Note Order Control
          </h2>
          <p className="text-[11px] text-gray-600">
            Show or hide Quick List requests on storefront and quote prices.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          className={`px-3 py-2 rounded-lg font-extrabold text-[11px] shadow-xs transition whitespace-nowrap cursor-pointer ${
            isEnabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-700 hover:bg-slate-800 text-white'
          }`}
        >
          {isEnabled ? '✓ Quick List: SHOWN (ON)' : '✕ Quick List: HIDDEN (OFF)'}
        </button>
      </div>

      <div className="space-y-2.5">
        <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
          📝 Quick List Requests ({quickListOrders.length})
        </h3>

        {quickListOrders.length === 0 ? (
          <div className="bg-white p-5 rounded-xl border border-gray-200 text-center space-y-1.5">
            <p className="text-2xl">📝</p>
            <p className="font-extrabold text-xs text-gray-800">No Quick List Requests Yet</p>
            <p className="text-[11px] text-gray-500">
              Customer everyday item lists appear here for quoting and confirmation.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {quickListOrders.map(order => {
              const orderKey = String(order.orderId || order.id);
              const currentDraft = quotePriceInput[orderKey] ?? String(order.price || '');
              return (
                <div
                  key={orderKey}
                  className="bg-white p-3 rounded-xl border border-emerald-200 shadow-2xs space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap border-b pb-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-gray-900">#{orderKey}</span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          {order.paymentMethod}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold uppercase text-[10px]">
                          {order.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        <b>{order.customerName}</b> · {order.phoneNumber} · {order.address}
                      </p>
                    </div>
                    <p className="text-sm font-black text-emerald-700 tabular-nums">
                      {order.price > 0 ? `₹${order.price}` : 'Awaiting Quote'}
                    </p>
                  </div>

                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2 text-[11px] text-emerald-950 font-medium">
                    <b>Customer List:</b>
                    <p className="mt-0.5 whitespace-pre-wrap text-xs font-bold">{order.quickListText}</p>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-2 flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-gray-800 text-[11px]">Quote ₹:</span>
                    <input
                      type="number"
                      value={currentDraft}
                      onChange={e =>
                        setQuotePriceInput(prev => ({ ...prev, [orderKey]: e.target.value }))
                      }
                      placeholder="Total ₹"
                      className="w-24 p-1.5 rounded-md border bg-white font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handleQuoteAndConfirm(order)}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] rounded-md cursor-pointer"
                    >
                      ✓ Quote &amp; Confirm
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
