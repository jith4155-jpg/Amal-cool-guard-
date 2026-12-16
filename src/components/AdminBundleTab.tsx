import { useState } from 'react';
import { StorePaymentSettings, saveAllOrders } from '../utils/storeSync';
import { updateDoc, doc } from 'firebase/firestore';
import { db } from '../firebase';
import ComboPackagesManager from './ComboPackagesManager';

interface AdminBundleTabProps {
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
  requestConfirm?: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

export default function AdminBundleTab({
  orders,
  setOrders,
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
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
      prev => ({ ...prev, enableBundleBuilder: nextVal }),
      nextVal
        ? '✓ Combo Packs & Value Boxes are now SHOWN in Amal Daily Mart!'
        : '🚫 Combo Packs & Value Boxes are now HIDDEN.'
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
        prev => ({
          ...prev,
          bundleDiscountType: discountType,
          bundleDiscountValue: val,
          bundleMinItems: min,
        }),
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
    <div className="space-y-3">
      {/* 1. Visibility Control */}
      <div className="bg-white p-3 sm:p-3.5 rounded-xl shadow-sm border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5">
          <h2 className="font-extrabold text-sm text-gray-900 flex items-center gap-1.5">
            <span>🎁</span> Combo Packages &amp; Value Box Builder
          </h2>
          <p className="text-[11px] text-gray-600">
            Create unlimited Combo Packs with custom items &amp; exact weights and toggle storefront visibility.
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
          {isEnabled ? '✓ Combo Packs: SHOWN (ON)' : '✕ Combo Packs: HIDDEN (OFF)'}
        </button>
      </div>

      {/* 2. Unlimited Combo Package Creator / Editor with Dynamic Add Item to Pack */}
      <ComboPackagesManager
        paymentSettings={paymentSettings}
        savePaymentSettingsDirect={savePaymentSettingsDirect}
        showToast={showToast}
        requestConfirm={requestConfirm}
      />

      {/* 3. Discount Rules Configuration Card */}
      <form
        onSubmit={handleSaveDiscountRules}
        className="bg-white p-3 sm:p-3.5 rounded-xl shadow-sm border border-emerald-200 space-y-2.5 text-xs"
      >
        <div>
          <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
            ⚙️ Configure Bundle Discount &amp; Rules
          </h3>
          <p className="text-[11px] text-gray-500">
            Set discount type (% or flat ₹) and minimum item count for bundle savings.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label className="block font-bold text-gray-700 mb-0.5 text-[11px]">Discount Type</label>
            <select
              value={discountType}
              onChange={e => setDiscountType(e.target.value as any)}
              className="w-full p-2 rounded-lg border bg-gray-50 font-bold"
            >
              <option value="percent">Percentage Discount (%)</option>
              <option value="amount">Flat Amount Discount (₹)</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-0.5 text-[11px]">
              Discount Value ({discountType === 'percent' ? '%' : '₹'})
            </label>
            <input
              type="number"
              min="0"
              required
              value={discountValue}
              onChange={e => setDiscountValue(e.target.value)}
              className="w-full p-2 rounded-lg border bg-gray-50 font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-0.5 text-[11px]">Minimum Items Required</label>
            <input
              type="number"
              min="1"
              required
              value={minItems}
              onChange={e => setMinItems(e.target.value)}
              className="w-full p-2 rounded-lg border bg-gray-50 font-bold"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={savingSettings}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
        >
          {savingSettings ? 'Saving...' : '✓ Save Bundle Rules'}
        </button>
      </form>

      {/* 4. Orders List */}
      <div className="space-y-2.5">
        <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
          📦 Grocery Value Box Orders ({bundleOrders.length})
        </h3>

        {bundleOrders.length === 0 ? (
          <div className="bg-white p-5 rounded-xl border border-gray-200 text-center space-y-1.5">
            <p className="text-2xl">🎁</p>
            <p className="font-extrabold text-xs text-gray-800">No Grocery Bundle Orders Yet</p>
            <p className="text-[11px] text-gray-500">
              When customers order custom grocery value boxes, they appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {bundleOrders.map(order => {
              const orderKey = String(order.orderId || order.id);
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
                          {order.paymentMethod} · {order.paymentStatus}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-bold uppercase text-[10px]">
                          {order.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        <b>{order.customerName}</b> · {order.phoneNumber} · {order.address}
                      </p>
                    </div>
                    <p className="text-sm font-black text-emerald-700 tabular-nums">₹{order.price}</p>
                  </div>

                  {order.bundleItemsSummary && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2 text-[11px] text-emerald-950">
                      <b>Selected Items:</b> {order.bundleItemsSummary}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {['pending', 'confirmed', 'completed', 'cancelled'].map(st => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleUpdateStatus(order, st)}
                        className={`px-2.5 py-1 rounded-md font-bold text-[11px] capitalize cursor-pointer ${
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
            })}
          </div>
        )}
      </div>
    </div>
  );
}
