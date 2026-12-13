import { useState } from 'react';
import { StorePaymentSettings, saveAllOrders } from '../utils/storeSync';
import { updateDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';

interface AdminBundleTabProps {
  orders: any[];
  setOrders: React.Dispatch<React.SetStateAction<any[]>>;
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (next: StorePaymentSettings, msg?: string) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
}

export default function AdminBundleTab({
  orders,
  setOrders,
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
}: AdminBundleTabProps) {
  const isEnabled = paymentSettings.enableBundleBuilder !== false;
  const bundleOrders = orders.filter(o => o.orderType === 'custom_bundle');

  const [discountType, setDiscountType] = useState<'percent' | 'amount'>(
    paymentSettings.bundleDiscountType === 'amount' ? 'amount' : 'percent'
  );
  const [discountValue, setDiscountValue] = useState<string>(
    String(paymentSettings.bundleDiscountValue ?? 15)
  );
  const [minItems, setMinItems] = useState<string>(
    String(paymentSettings.bundleMinItems ?? 3)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const handleToggle = async () => {
    const nextVal = !isEnabled;
    await savePaymentSettingsDirect(
      { ...paymentSettings, enableBundleBuilder: nextVal },
      nextVal
        ? '✓ Custom Bundle Builder is now SHOWN on the storefront!'
        : '🚫 Custom Bundle Builder is now HIDDEN.'
    );
  };

  const handleSaveDiscountRules = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(discountValue);
    const min = Number(minItems);
    if (Number.isNaN(val) || val < 0 || Number.isNaN(min) || min < 1) {
      showToast('Enter valid discount value and minimum item count.', 'error');
      return;
    }

    setSavingSettings(true);
    try {
      await savePaymentSettingsDirect(
        {
          ...paymentSettings,
          bundleDiscountType: discountType,
          bundleDiscountValue: val,
          bundleMinItems: min,
        },
        '✓ Bundle discount rules updated successfully!'
      );
    } catch {
      showToast('Failed to save bundle rules.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateStatus = async (order: any, newStatus: string) => {
    const targetDocId = String(order.docId || order.id || '');
    const orderKey = String(order.orderId || order.id);
    try {
      if (targetDocId) {
        await updateDoc(doc(db, 'bookings', targetDocId), { status: newStatus });
      }
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id ? { ...o, status: newStatus } : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(`✓ Order #${orderKey} status updated to ${newStatus}!`);
    } catch {
      showToast('Could not update order status.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Visibility Control */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-extrabold text-base text-gray-900 flex items-center gap-2">
            <span>🎁</span> Grocery Combo Packages &amp; Value Box Control
          </h2>
          <p className="text-xs text-gray-600">
            Show or hide Grocery Combo Packages on your storefront and manage customer grocery box orders.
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
          {isEnabled ? '✓ Grocery Packages: SHOWN (ON)' : '✕ Grocery Packages: HIDDEN (OFF)'}
        </button>
      </div>

      {/* Direct link to Pre-made Combo Packages manager */}
      <div className="bg-emerald-50 border border-emerald-300 p-4 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div>
          <p className="font-extrabold text-emerald-950 flex items-center gap-1.5">
            <span>📦</span> Pre-Made Supermarket Combo Packages (Weekly Packs &amp; Family Kits)
          </p>
          <p className="text-emerald-800 mt-0.5">
            Create, edit, upload photos, and set MRP / package prices for ready-to-buy grocery combo cards directly under <b>Grocery &amp; Fresh &gt; 🎁 Combo Packages</b>.
          </p>
        </div>
      </div>

      {/* 2. Discount Rules Configuration Card */}
      <form
        onSubmit={handleSaveDiscountRules}
        className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 space-y-4 text-xs"
      >
        <div>
          <h3 className="font-extrabold text-sm text-gray-900">
            ⚙️ Configure Bundle Discount &amp; Rules
          </h3>
          <p className="text-gray-500 mt-0.5">
            Set discount type (percentage % or flat amount ₹) and minimum item count required for customers to unlock savings.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-bold text-gray-700 mb-1">Discount Type</label>
            <select
              value={discountType}
              onChange={e => setDiscountType(e.target.value as any)}
              className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
            >
              <option value="percent">Percentage Discount (%)</option>
              <option value="amount">Flat Amount Discount (₹)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">
              Discount Value ({discountType === 'percent' ? '%' : '₹'})
            </label>
            <input
              type="number"
              min="0"
              required
              value={discountValue}
              onChange={e => setDiscountValue(e.target.value)}
              className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">Minimum Items Required</label>
            <input
              type="number"
              min="1"
              required
              value={minItems}
              onChange={e => setMinItems(e.target.value)}
              className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingSettings}
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
        >
          {savingSettings ? 'Saving Rules...' : '✓ Save Bundle Discount Rules'}
        </button>
      </form>

      {/* 3. Orders List */}
      <div className="space-y-3">
        <h3 className="font-extrabold text-sm text-gray-900">
          📦 Grocery Value Box Orders ({bundleOrders.length})
        </h3>

        {bundleOrders.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center space-y-2">
            <p className="text-3xl">🎁</p>
            <p className="font-extrabold text-sm text-gray-800">No Grocery Bundle Orders Yet</p>
            <p className="text-xs text-gray-500">
              When customers build custom grocery boxes and place orders, they appear here.
            </p>
          </div>
        ) : (
          bundleOrders.map(order => {
            const orderKey = String(order.orderId || order.id);
            return (
              <div
                key={orderKey}
                className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-xs space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap border-b pb-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-gray-900">BUNDLE ORDER #{orderKey}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        {order.paymentMethod} · {order.paymentStatus}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-bold uppercase">
                        {order.status}
                      </span>
                    </div>
                    <p className="text-gray-600 mt-1">
                      <b>{order.customerName}</b> · {order.phoneNumber} · {order.address}
                    </p>
                  </div>
                  <p className="text-base font-black text-emerald-700 tabular-nums">₹{order.price}</p>
                </div>

                {order.bundleItemsSummary && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-emerald-950">
                    <b>Selected Items:</b> {order.bundleItemsSummary}
                  </div>
                )}

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <span className="font-bold text-gray-700">Update Status:</span>
                  {['pending', 'confirmed', 'completed', 'cancelled'].map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => handleUpdateStatus(order, st)}
                      className={`px-3 py-1.5 rounded-lg font-bold capitalize cursor-pointer ${
                        order.status === st
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
