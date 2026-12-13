import { useState } from 'react';
import { StorePaymentSettings, saveAllOrders } from '../utils/storeSync';
import { updateDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';

interface AdminQuickListTabProps {
  orders: any[];
  setOrders: React.Dispatch<React.SetStateAction<any[]>>;
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (next: StorePaymentSettings, msg?: string) => Promise<void>;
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
      { ...paymentSettings, enableQuickList: nextVal },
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
      paymentStatus: order.paymentMethod === 'COD' ? 'COD Pending' : 'Awaiting Payment Quote',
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
    <div className="space-y-5">
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-extrabold text-base text-gray-900 flex items-center gap-2">
            <span>📝</span> Quick List / Note Order Option Control
          </h2>
          <p className="text-xs text-gray-600">
            Show or hide the Quick List everyday item request form on your storefront and quote prices for customer lists.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          className={`px-4 py-2.5 rounded-xl font-extrabold text-xs shadow-xs transition whitespace-nowrap cursor-pointer ${
            isEnabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-700 hover:bg-slate-800 text-white'
          }`}
        >
          {isEnabled ? '✓ Quick List: SHOWN (ON)' : '✕ Quick List: HIDDEN (OFF)'}
        </button>
      </div>

      <div className="space-y-3">
        <h3 className="font-extrabold text-sm text-gray-900">
          📝 Quick List Requests ({quickListOrders.length})
        </h3>

        {quickListOrders.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center space-y-2">
            <p className="text-3xl">📝</p>
            <p className="font-extrabold text-sm text-gray-800">No Quick List Requests Yet</p>
            <p className="text-xs text-gray-500">
              When customers type everyday item lists in Malayalam or English, they appear here for you to quote and confirm.
            </p>
          </div>
        ) : (
          quickListOrders.map(order => {
            const orderKey = String(order.orderId || order.id);
            const currentDraft = quotePriceInput[orderKey] ?? String(order.price || '');
            return (
              <div
                key={orderKey}
                className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-xs space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap border-b pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-gray-900">QUICK LIST ORDER #{orderKey}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        {order.paymentMethod}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold uppercase">
                        {order.status}
                      </span>
                    </div>
                    <p className="text-gray-600 mt-1">
                      <b>{order.customerName}</b> · {order.phoneNumber} · {order.address}
                    </p>
                  </div>
                  <p className="text-base font-black text-emerald-700 tabular-nums">
                    {order.price > 0 ? `₹${order.price}` : 'Awaiting Quote'}
                  </p>
                </div>

                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-emerald-950 font-medium">
                  <b>Customer Item List:</b>
                  <p className="mt-1 whitespace-pre-wrap text-sm font-bold">{order.quickListText}</p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-gray-800">Quote Total Price (₹):</span>
                  <input
                    type="number"
                    value={currentDraft}
                    onChange={e =>
                      setQuotePriceInput(prev => ({ ...prev, [orderKey]: e.target.value }))
                    }
                    placeholder="Enter total ₹"
                    className="w-32 p-2 rounded-lg border bg-white font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuoteAndConfirm(order)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-lg cursor-pointer"
                  >
                    ✓ Quote Price &amp; Confirm Order
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
