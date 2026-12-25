import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  saveAllOrders,
  getLocalOrders,
  getPaymentSettings,
  hasConfirmedRemotePaymentSettings,
  isGroceryVisibleForLocation,
  markRemotePaymentSettingsConfirmed,
  mergeRemotePaymentSettings,
  shouldSkipRemotePaymentSnapshot,
  type StorePaymentSettings,
} from '../utils/storeSync';
import { getSavedDeliveryLocation } from '../utils/locationSync';
import { getSelectedCustomerHubId } from '../utils/deliveryPartnerTypes';
import { addDoc, collection, doc, getDoc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';

export default function QuickListView() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [paymentSettings, setPaymentSettings] = useState<StorePaymentSettings>(() =>
    getPaymentSettings()
  );
  const [listText, setListText] = useState('');
  const [customerName, setCustomerName] = useState(profile?.name || user?.displayName || '');
  const [phoneNumber, setPhoneNumber] = useState(profile?.mobile || '');
  const [address, setAddress] = useState(profile?.address || '');
  const [pincode, setPincode] = useState(profile?.pincode || '');
  const [paymentPreference, setPaymentPreference] = useState<'COD' | 'Pay on Delivery / Quoted'>('COD');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [remoteReady, setRemoteReady] = useState<boolean>(() =>
    hasConfirmedRemotePaymentSettings()
  );

  useEffect(() => {
    let isMounted = true;
    const syncLocal = () => {
      if (isMounted) {
        setPaymentSettings(getPaymentSettings());
        if (hasConfirmedRemotePaymentSettings()) setRemoteReady(true);
      }
    };
    window.addEventListener('amal_store_updated', syncLocal);
    window.addEventListener('storage', syncLocal);

    const safetyTimer = window.setTimeout(() => {
      if (isMounted && localStorage.getItem('amal_payment_settings')) {
        setRemoteReady(true);
      }
    }, 4500);

    const paymentDocRef = doc(db, 'settings', 'payment');
    getDocFromServer(paymentDocRef)
      .catch(() => getDoc(paymentDocRef))
      .then(snap => {
        if (!isMounted) return;
        if (snap.exists() && !shouldSkipRemotePaymentSnapshot()) {
          setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
          markRemotePaymentSettingsConfirmed();
          setRemoteReady(true);
        } else if (localStorage.getItem('amal_payment_settings')) {
          setRemoteReady(true);
        }
      })
      .catch(() => {
        if (!isMounted) return;
        if (localStorage.getItem('amal_payment_settings')) {
          setRemoteReady(true);
        }
      });

    const unsubPayment = onSnapshot(
      paymentDocRef,
      snap => {
        if (!isMounted || !snap.exists() || shouldSkipRemotePaymentSnapshot()) return;
        setPaymentSettings(mergeRemotePaymentSettings(snap.data() as Partial<StorePaymentSettings>));
        setRemoteReady(true);
      },
      () => {}
    );

    return () => {
      isMounted = false;
      window.clearTimeout(safetyTimer);
      unsubPayment();
      window.removeEventListener('amal_store_updated', syncLocal);
      window.removeEventListener('storage', syncLocal);
    };
  }, []);

  const isQuickListEnabled =
    isGroceryVisibleForLocation(
      paymentSettings,
      getSavedDeliveryLocation(),
      getSelectedCustomerHubId()
    ) && paymentSettings.enableQuickList !== false;

  useEffect(() => {
    if (remoteReady && !isQuickListEnabled) {
      navigate('/', { replace: true });
    }
  }, [remoteReady, isQuickListEnabled, navigate]);

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast(prev => (prev === text ? null : prev)), 4000);
  };

  const handleQuickListSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listText.trim()) {
      showToast('Please type your everyday item list in plain text.');
      return;
    }
    if (!customerName.trim() || !phoneNumber.trim() || !address.trim()) {
      showToast('Please enter your name, phone number, and delivery address.');
      return;
    }

    setSubmitting(true);
    const orderId = `QL${Math.floor(100000 + Math.random() * 900000)}`;

    let guestUid = localStorage.getItem('amal_guest_uid');
    if (!guestUid || !/^guest_[a-zA-Z0-9_]+$/.test(guestUid)) {
      guestUid = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('amal_guest_uid', guestUid);
    }

    const newOrder = {
      orderId,
      userId: user?.uid || guestUid,
      userEmail: user?.email || '',
      userName: profile?.name || user?.displayName || '',
      customerName: customerName.trim(),
      phoneNumber: phoneNumber.trim(),
      address: address.trim(),
      pincode: pincode.trim(),
      productId: 'quick_list_order',
      productName: 'Quick List / Note Order (Household Essentials)',
      productCategory: 'Quick List',
      productImage: '',
      price: 0,
      quantity: 1,
      paymentMethod: paymentPreference,
      paymentStatus: paymentPreference === 'COD' ? 'COD Pending' : 'Pending',
      orderType: 'quick_list',
      quickListText: listText.trim(),
      status: 'pending_verification',
      createdAt: new Date().toISOString(),
    };

    try {
      const docRef = await addDoc(collection(db, 'bookings'), newOrder);
      const savedWithDoc = { ...newOrder, docId: docRef.id };
      const local = getLocalOrders();
      saveAllOrders([savedWithDoc, ...local]);
      showToast('✓ Quick List sent to Store Admin successfully!');
      navigate('/orders');
    } catch (err: any) {
      console.error('[QuickList] Failed saving order to Firestore:', err);
      const local = getLocalOrders();
      saveAllOrders([newOrder, ...local]);
      showToast('⚠ Network/database error — saved only on this device. Please retry when online.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!remoteReady) {
    return (
      <div className="theme-page min-h-screen flex items-center justify-center p-6">
        <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isQuickListEnabled) {
    return null;
  }

  return (
    <div className="max-w-2xl mx-auto px-3 py-6 space-y-6">
      {toast && (
        <div className="fixed top-20 right-4 z-[300] bg-gray-900 text-white px-4 py-3 rounded-2xl shadow-xl font-extrabold text-xs">
          {toast}
        </div>
      )}

      <div className="bg-gradient-to-r from-teal-700 via-emerald-700 to-green-600 rounded-3xl p-6 text-white shadow-lg space-y-2">
        <span className="bg-white/20 text-white text-[11px] font-black px-3 py-1 rounded-full uppercase tracking-wider">
          📝 Quick List / Note Order Option
        </span>
        <h1 className="text-2xl font-black">Type Your Daily Household List</h1>
        <p className="text-xs text-emerald-100">
          In a hurry? Type your everyday item list in plain text (Malayalam or English, e.g., <i>"1kg tomato, 2 packet milk, coconut oil 1L, അരി 5kg"</i>). Our store manager will review, pack, and confirm your order instantly!
        </p>
      </div>

      <form
        onSubmit={handleQuickListSubmit}
        className="bg-white p-5 sm:p-6 rounded-3xl shadow-sm border border-gray-200 space-y-4 text-xs"
      >
        <div>
          <label className="block font-extrabold text-gray-900 mb-1">
            Your Daily Item List (Malayalam or English)
          </label>
          <textarea
            required
            rows={5}
            value={listText}
            onChange={e => setListText(e.target.value)}
            placeholder="e.g. 1kg തക്കാളി, 2 packet milk, coconut oil 1L, അരി 5kg, sugar 2kg..."
            className="w-full p-3.5 rounded-2xl border bg-gray-50 font-medium text-sm outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
          />
          <div className="flex gap-1.5 mt-2 flex-wrap">
            {[
              '+ 1kg Tomato',
              '+ 2x Milk Packets',
              '+ Coconut Oil 1L',
              '+ അരി 5kg',
              '+ Onion 1kg',
            ].map(preset => (
              <button
                key={preset}
                type="button"
                onClick={() => setListText(prev => (prev ? `${prev}, ${preset.replace('+ ', '')}` : preset.replace('+ ', '')))}
                className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-lg font-bold text-[11px] border border-emerald-200 cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div>
            <label className="block font-bold text-gray-700 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={customerName}
              onChange={e => setCustomerName(e.target.value)}
              placeholder="Your Name"
              className="w-full p-2.5 rounded-xl border bg-gray-50"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">Mobile Number</label>
            <input
              type="tel"
              required
              value={phoneNumber}
              onChange={e => setPhoneNumber(e.target.value)}
              placeholder="10-digit mobile"
              className="w-full p-2.5 rounded-xl border bg-gray-50"
            />
          </div>
        </div>

        <div>
          <label className="block font-bold text-gray-700 mb-1">Delivery Address</label>
          <textarea
            required
            rows={2}
            value={address}
            onChange={e => setAddress(e.target.value)}
            placeholder="House name, street, locality"
            className="w-full p-2.5 rounded-xl border bg-gray-50 resize-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-gray-700 mb-1">Pincode</label>
            <input
              type="text"
              value={pincode}
              onChange={e => setPincode(e.target.value)}
              placeholder="6-digit pincode"
              className="w-full p-2.5 rounded-xl border bg-gray-50"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">Payment Preference</label>
            <select
              value={paymentPreference}
              onChange={e => setPaymentPreference(e.target.value as any)}
              className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
            >
              <option value="COD">Cash on Delivery (COD)</option>
              <option value="Pay on Delivery / Quoted">Pay when Quoted &amp; Delivered</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl shadow-md transition disabled:opacity-50 cursor-pointer"
        >
          {submitting ? 'Sending List to Store...' : '📝 Submit Quick List Order'}
        </button>
      </form>
    </div>
  );
}
