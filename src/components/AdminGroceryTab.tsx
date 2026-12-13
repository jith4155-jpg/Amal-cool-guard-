import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, mapGroceryItemFromDb, mapGroceryItemToDb, uploadDataUrlToStorage } from '../firebase';
import {
  GROCERY_CATEGORIES,
  STARTER_GROCERY_ITEMS,
  getDeletedGroceryIds,
  getGroceryCategoryImage,
  getLocalGroceryItems,
  mergeRemoteGroceryItems,
  saveLocalGroceryItems,
  syncDeletedGroceryIds,
  type GroceryCategory,
  type GroceryItem,
  type GroceryUnitOption,
  type LocalDeliveryBoy,
} from '../utils/groceryStore';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
  saveAllOrders,
  type StorePaymentSettings,
} from '../utils/storeSync';

interface AdminGroceryTabProps {
  orders: any[];
  setOrders: React.Dispatch<React.SetStateAction<any[]>>;
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings: StorePaymentSettings,
    successMsg?: string
  ) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
  requestConfirm: (cfg: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  }) => void;
}

export default function AdminGroceryTab({
  orders,
  setOrders,
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: AdminGroceryTabProps) {
  const [groceryItems, setGroceryItems] = useState<GroceryItem[]>(() => getLocalGroceryItems());
  const [categoryFilter, setCategoryFilter] = useState<'all' | GroceryCategory>('all');
  const [subView, setSubView] = useState<'orders' | 'catalog' | 'packages' | 'riders'>('orders');
  const [groceryPackages, setGroceryPackages] = useState<GroceryPackage[]>(() =>
    getLocalGroceryPackages()
  );

  // Add/Edit Grocery Item form state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [itemForm, setItemForm] = useState<{
    name: string;
    malayalamName: string;
    category: GroceryCategory;
    description: string;
    unit: string;
    price: number;
    discountPrice: number;
    stock: number;
    deliveryEta: string;
    imageUrl: string;
    visible: boolean;
    unitOptions: GroceryUnitOption[];
  }>({
    name: '',
    malayalamName: '',
    category: 'Vegetables & Fruits',
    description: '',
    unit: '1kg',
    price: 60,
    discountPrice: 48,
    stock: 30,
    deliveryEta: '30–45 Mins Local Delivery',
    imageUrl: '',
    visible: true,
    unitOptions: [
      { label: '500g', price: 32, discountPrice: 25 },
      { label: '1kg', price: 60, discountPrice: 48 },
    ],
  });
  const [newVariantLabel, setNewVariantLabel] = useState('');
  const [newVariantMrp, setNewVariantMrp] = useState('');
  const [newVariantPrice, setNewVariantPrice] = useState('');

  // Add/Edit Grocery Combo Package form state
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [savingPkg, setSavingPkg] = useState(false);
  const [uploadingPkgPhoto, setUploadingPkgPhoto] = useState(false);
  const [pkgForm, setPkgForm] = useState<{
    title: string;
    malayalamTitle: string;
    itemsList: string;
    originalPrice: number;
    price: number;
    badge: string;
    imageUrl: string;
    stock: number;
    visible: boolean;
  }>({
    title: '',
    malayalamTitle: '',
    itemsList: '',
    originalPrice: 850,
    price: 649,
    badge: 'SUPER SAVER',
    imageUrl: '',
    stock: 25,
    visible: true,
  });

  // Local Delivery Boys management state
  const [newRiderName, setNewRiderName] = useState('');
  const [newRiderPhone, setNewRiderPhone] = useState('');
  const [newRiderVehicle, setNewRiderVehicle] = useState('Bike Express');
  const [assigningOrderKey, setAssigningOrderKey] = useState<string | null>(null);
  const [selectedRiderDraft, setSelectedRiderDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsubItems = onSnapshot(
      collection(db, 'grocery_items'),
      snap => {
        if (!snap.empty) {
          const remote = snap.docs.map(d => mapGroceryItemFromDb(d.data(), d.id));
          setGroceryItems(mergeRemoteGroceryItems(remote));
        } else {
          setGroceryItems(getLocalGroceryItems());
        }
      },
      () => {
        setGroceryItems(getLocalGroceryItems());
      }
    );

    const unsubPackages = onSnapshot(
      collection(db, 'grocery_packages'),
      snap => {
        if (!snap.empty) {
          const remote = snap.docs.map(d => mapGroceryPackageFromDb(d.data(), d.id));
          setGroceryPackages(mergeRemoteGroceryPackages(remote));
        } else {
          setGroceryPackages(getLocalGroceryPackages());
        }
      },
      () => {
        setGroceryPackages(getLocalGroceryPackages());
      }
    );

    return () => {
      unsubItems();
      unsubPackages();
    };
  }, []);

  const deliveryBoys: LocalDeliveryBoy[] = Array.isArray(paymentSettings.localDeliveryBoys)
    ? paymentSettings.localDeliveryBoys
    : [];

  const localGroceryOrders = orders.filter(
    o => Boolean(o.isLocalGroceryOrder) || o.orderType === 'grocery'
  );

  const isTabEnabled = paymentSettings.enableGroceryTab !== false;

  const handleToggleGroceryTab = async () => {
    const nextVal = !isTabEnabled;
    await savePaymentSettingsDirect(
      {
        ...paymentSettings,
        enableGroceryTab: nextVal,
      },
      nextVal
        ? '✓ Grocery & Daily Essentials Tab is now SHOWN in bottom navigation!'
        : '🚫 Grocery & Daily Essentials Tab is now HIDDEN (reverted to 5 tabs).'
    );
  };

  const resetItemForm = () => {
    setEditingItemId(null);
    setItemForm({
      name: '',
      malayalamName: '',
      category: 'Vegetables & Fruits',
      description: '',
      unit: '1kg',
      price: 60,
      discountPrice: 48,
      stock: 30,
      deliveryEta: '30–45 Mins Local Delivery',
      imageUrl: '',
      visible: true,
      unitOptions: [
        { label: '500g', price: 32, discountPrice: 25 },
        { label: '1kg', price: 60, discountPrice: 48 },
      ],
    });
    setNewVariantLabel('');
    setNewVariantMrp('');
    setNewVariantPrice('');
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageToTargetKB(file, 10);
      const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
      const cloudUrl = await uploadDataUrlToStorage(
        compressed.dataUrl,
        `grocery_media/item_${Date.now()}.${ext}`
      );
      setItemForm(prev => ({ ...prev, imageUrl: cloudUrl || compressed.dataUrl }));
      showToast(`✓ Grocery image ready (${compressed.sizeKB} KB)`);
    } catch {
      showToast('Could not compress selected photo.', 'error');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleAddVariantOption = () => {
    const label = newVariantLabel.trim();
    const sale = Math.max(1, Number(newVariantPrice || 0));
    const mrp = Math.max(sale, Number(newVariantMrp || sale));
    if (!label || !sale) {
      showToast('Enter variant weight (e.g. 5kg) and price.', 'error');
      return;
    }
    setItemForm(prev => ({
      ...prev,
      unitOptions: [
        ...prev.unitOptions.filter(u => u.label.toLowerCase() !== label.toLowerCase()),
        { label, price: mrp, discountPrice: sale },
      ].slice(0, 10),
    }));
    setNewVariantLabel('');
    setNewVariantMrp('');
    setNewVariantPrice('');
  };

  const handleSaveGroceryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.name.trim()) return;
    setSavingItem(true);

    const itemId = editingItemId || `groc_${Date.now()}`;
    const opts =
      itemForm.unitOptions.length > 0
        ? itemForm.unitOptions
        : [
            {
              label: itemForm.unit.trim() || '1kg',
              price: Math.max(0, Number(itemForm.price || 0)),
              discountPrice: Math.max(0, Number(itemForm.discountPrice || itemForm.price || 0)),
            },
          ];
    const primaryOpt = opts[0];
    const cleanItem: GroceryItem = {
      id: itemId,
      name: itemForm.name.trim(),
      malayalamName: itemForm.malayalamName.trim(),
      category: itemForm.category,
      description: itemForm.description.trim(),
      unit: primaryOpt.label,
      unitOptions: opts,
      price: primaryOpt.price,
      discountPrice: primaryOpt.discountPrice,
      stock: Math.max(0, Number(itemForm.stock || 0)),
      imageUrl: itemForm.imageUrl.trim() || getGroceryCategoryImage(itemForm.category),
      deliveryEta: itemForm.deliveryEta.trim() || '30–45 Mins Local Delivery',
      visible: itemForm.visible,
      sortOrder: editingItemId
        ? groceryItems.find(i => i.id === editingItemId)?.sortOrder ?? groceryItems.length + 1
        : groceryItems.length + 1,
      createdAt:
        groceryItems.find(i => i.id === editingItemId)?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const nextList = editingItemId
      ? groceryItems.map(i => (i.id === itemId ? cleanItem : i))
      : [cleanItem, ...groceryItems];
    setGroceryItems(saveLocalGroceryItems(nextList));

    try {
      await setDoc(doc(db, 'grocery_items', itemId), mapGroceryItemToDb(cleanItem), { merge: true });
      showToast(
        editingItemId
          ? `✓ Updated "${cleanItem.name}"!`
          : `✓ Added "${cleanItem.name}" to Fresh Grocery store!`
      );
      resetItemForm();
    } catch (err: any) {
      showToast(`Saved locally; Firestore note: ${err?.message || 'check network'}`, 'error');
    } finally {
      setSavingItem(false);
    }
  };

  const handleToggleItemVisible = async (item: GroceryItem) => {
    const updated: GroceryItem = {
      ...item,
      visible: item.visible === false,
      updatedAt: new Date().toISOString(),
    };
    setGroceryItems(
      saveLocalGroceryItems(groceryItems.map(i => (i.id === item.id ? updated : i)))
    );
    try {
      await setDoc(doc(db, 'grocery_items', item.id), mapGroceryItemToDb(updated), { merge: true });
    } catch {
      // ignore
    }
  };

  const handleDeleteGroceryItem = (item: GroceryItem) => {
    requestConfirm({
      title: 'Delete Grocery Item?',
      message: `Remove "${item.name}" from your Fresh Grocery catalog?`,
      confirmLabel: '🗑️ Delete Item',
      danger: true,
      onConfirm: async () => {
        const nextDeleted = syncDeletedGroceryIds([...getDeletedGroceryIds(), item.id]);
        const nextList = groceryItems.filter(i => i.id !== item.id);
        setGroceryItems(saveLocalGroceryItems(nextList));
        try {
          await deleteDoc(doc(db, 'grocery_items', item.id));
          await savePaymentSettingsDirect({
            ...paymentSettings,
            deletedGroceryIds: nextDeleted,
          });
        } catch {
          // ignore
        }
        showToast(`✓ Deleted "${item.name}".`);
      },
    });
  };

  const handleSyncStarterCatalog = async () => {
    setSavingItem(true);
    try {
      syncDeletedGroceryIds([]);
      const mergedMap = new Map<string, GroceryItem>();
      STARTER_GROCERY_ITEMS.forEach(s => mergedMap.set(s.id, s));
      groceryItems.forEach(g => mergedMap.set(g.id, g));
      const all = Array.from(mergedMap.values());
      setGroceryItems(saveLocalGroceryItems(all));
      const batch = writeBatch(db);
      all.forEach(item => {
        batch.set(doc(db, 'grocery_items', item.id), mapGroceryItemToDb(item), { merge: true });
      });
      await batch.commit();
      showToast(`✓ Synced ${all.length} starter & custom grocery items to Firestore!`);
    } catch {
      showToast('✓ Starter grocery catalog loaded locally.');
    } finally {
      setSavingItem(false);
    }
  };

  const resetPkgForm = () => {
    setEditingPkgId(null);
    setPkgForm({
      title: '',
      malayalamTitle: '',
      itemsList: '',
      originalPrice: 850,
      price: 649,
      badge: 'SUPER SAVER',
      imageUrl: '',
      stock: 25,
      visible: true,
    });
  };

  const handlePkgPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPkgPhoto(true);
    try {
      const compressed = await compressImageToTargetKB(file, 12);
      const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
      const cloudUrl = await uploadDataUrlToStorage(
        compressed.dataUrl,
        `grocery_media/pkg_${Date.now()}.${ext}`
      );
      setPkgForm(prev => ({ ...prev, imageUrl: cloudUrl || compressed.dataUrl }));
      showToast(`✓ Package photo ready (${compressed.sizeKB} KB)`);
    } catch {
      showToast('Could not compress selected photo.', 'error');
    } finally {
      setUploadingPkgPhoto(false);
      e.target.value = '';
    }
  };

  const handleSaveGroceryPackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pkgForm.title.trim()) {
      showToast('Please enter a package title.', 'error');
      return;
    }
    setSavingPkg(true);

    const pkgId = editingPkgId || `groc_pkg_${Date.now()}`;
    const price = Math.max(1, Number(pkgForm.price || 0));
    const originalPrice = Math.max(price, Number(pkgForm.originalPrice || price));
    const autoDiscount =
      originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;

    const cleanPkg: GroceryPackage = {
      id: pkgId,
      title: pkgForm.title.trim(),
      malayalamTitle: pkgForm.malayalamTitle.trim(),
      itemsList: pkgForm.itemsList.trim(),
      originalPrice,
      price,
      discountPercent: autoDiscount,
      badge: pkgForm.badge.trim() || 'SUPER SAVER',
      imageUrl: pkgForm.imageUrl.trim() || getGroceryCategoryImage('Rice, Grains & Staples'),
      stock: Math.max(0, Number(pkgForm.stock || 25)),
      visible: pkgForm.visible,
      sortOrder: editingPkgId
        ? groceryPackages.find(p => p.id === editingPkgId)?.sortOrder ??
          groceryPackages.length + 1
        : groceryPackages.length + 1,
      createdAt:
        groceryPackages.find(p => p.id === editingPkgId)?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const nextPackages = editingPkgId
      ? groceryPackages.map(p => (p.id === pkgId ? cleanPkg : p))
      : [cleanPkg, ...groceryPackages];
    setGroceryPackages(saveLocalGroceryPackages(nextPackages));

    try {
      await setDoc(doc(db, 'grocery_packages', pkgId), mapGroceryPackageToDb(cleanPkg), {
        merge: true,
      });
      showToast(
        editingPkgId
          ? `✓ Updated Package "${cleanPkg.title}"!`
          : `✓ Added Grocery Package "${cleanPkg.title}"!`
      );
      resetPkgForm();
    } catch (err: any) {
      showToast(`Saved locally; Firestore note: ${err?.message || 'check network'}`, 'error');
    } finally {
      setSavingPkg(false);
    }
  };

  const handleTogglePackageVisible = async (pkg: GroceryPackage) => {
    const updated: GroceryPackage = {
      ...pkg,
      visible: pkg.visible === false,
      updatedAt: new Date().toISOString(),
    };
    setGroceryPackages(
      saveLocalGroceryPackages(groceryPackages.map(p => (p.id === pkg.id ? updated : p)))
    );
    try {
      await setDoc(doc(db, 'grocery_packages', pkg.id), mapGroceryPackageToDb(updated), {
        merge: true,
      });
    } catch {
      // ignore
    }
  };

  const handleDeleteGroceryPackage = (pkg: GroceryPackage) => {
    requestConfirm({
      title: 'Delete Grocery Package?',
      message: `Remove package "${pkg.title}" from your Grocery store?`,
      confirmLabel: '🗑️ Delete Package',
      danger: true,
      onConfirm: async () => {
        syncDeletedGroceryPackageIds([...getDeletedGroceryPackageIds(), pkg.id]);
        const nextList = groceryPackages.filter(p => p.id !== pkg.id);
        setGroceryPackages(saveLocalGroceryPackages(nextList));
        try {
          await deleteDoc(doc(db, 'grocery_packages', pkg.id));
        } catch {
          // ignore
        }
        showToast(`✓ Deleted Package "${pkg.title}".`);
      },
    });
  };

  const handleSyncStarterPackages = async () => {
    setSavingPkg(true);
    try {
      syncDeletedGroceryPackageIds([]);
      const mergedMap = new Map<string, GroceryPackage>();
      STARTER_GROCERY_PACKAGES.forEach(s => mergedMap.set(s.id, s));
      groceryPackages.forEach(p => mergedMap.set(p.id, p));
      const all = Array.from(mergedMap.values());
      setGroceryPackages(saveLocalGroceryPackages(all));
      const batch = writeBatch(db);
      all.forEach(p => {
        batch.set(doc(db, 'grocery_packages', p.id), mapGroceryPackageToDb(p), { merge: true });
      });
      await batch.commit();
      showToast(`✓ Synced ${all.length} starter & custom packages to Firestore!`);
    } catch {
      showToast('✓ Starter packages loaded locally.');
    } finally {
      setSavingPkg(false);
    }
  };

  const handleAddDeliveryBoy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRiderName.trim() || !newRiderPhone.trim()) return;
    const rider: LocalDeliveryBoy = {
      id: `dboy_${Date.now()}`,
      name: newRiderName.trim().slice(0, 80),
      phone: newRiderPhone.trim().slice(0, 30),
      vehicle: newRiderVehicle.trim().slice(0, 50) || 'Bike Express',
    };
    const nextRiders = [...deliveryBoys, rider].slice(0, 30);
    await savePaymentSettingsDirect(
      { ...paymentSettings, localDeliveryBoys: nextRiders },
      `✓ Added local delivery partner "${rider.name}"!`
    );
    setNewRiderName('');
    setNewRiderPhone('');
  };

  const handleRemoveDeliveryBoy = async (riderId: string) => {
    const nextRiders = deliveryBoys.filter(b => b.id !== riderId);
    await savePaymentSettingsDirect(
      { ...paymentSettings, localDeliveryBoys: nextRiders },
      '✓ Removed delivery partner.'
    );
  };

  const handleAssignDeliveryBoy = async (
    order: any,
    riderId: string,
    boyStatus: 'assigned' | 'out_for_delivery' | 'delivered'
  ) => {
    const orderKey = String(order.orderId || order.id);
    const rider = deliveryBoys.find(b => b.id === riderId);
    const partnerName = rider?.name || order.deliveryPartnerName || '';
    const partnerPhone = rider?.phone || order.deliveryPartnerPhone || '';

    if (!partnerName) {
      showToast('Please select a local delivery boy first.', 'error');
      return;
    }

    setAssigningOrderKey(orderKey);
    const nextDeliveryStatus =
      boyStatus === 'delivered'
        ? 'delivered'
        : boyStatus === 'out_for_delivery'
          ? 'shipped'
          : 'pending';
    const nextOrderStatus = order.status === 'pending' ? 'confirmed' : order.status || 'confirmed';
    const nextShipmentStatus =
      boyStatus === 'delivered'
        ? 'Delivered by Local Partner'
        : boyStatus === 'out_for_delivery'
          ? `Out for Delivery (${partnerName})`
          : `Assigned to ${partnerName}`;

    const patch = {
      deliveryPartnerName: partnerName,
      deliveryPartnerPhone: partnerPhone,
      deliveryBoyStatus: boyStatus,
      deliveryStatus: nextDeliveryStatus,
      shipmentStatus: nextShipmentStatus,
      courierName: `Local Partner: ${partnerName}`,
      status: nextOrderStatus,
      ...(boyStatus === 'delivered' ? { deliveredAt: new Date().toISOString() } : {}),
      ...(boyStatus === 'out_for_delivery' ? { dispatchedAt: new Date().toISOString() } : {}),
    };

    try {
      const targetDocId = String(order.docId || order.id || '');
      if (targetDocId) {
        await updateDoc(doc(db, 'bookings', targetDocId), patch);
      }
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id ? { ...o, ...patch } : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(`✓ Order #${orderKey} ${boyStatus.replace(/_/g, ' ')} — ${partnerName}!`);
    } catch (err: any) {
      showToast(`Could not update delivery boy: ${err?.message || 'error'}`, 'error');
    } finally {
      setAssigningOrderKey(null);
    }
  };

  const handleMarkCodCollected = async (order: any) => {
    const orderKey = String(order.orderId || order.id);
    const targetDocId = String(order.docId || order.id || '');
    const isCollected =
      order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid';
    const nextPayStatus = isCollected ? 'COD Pending' : 'COD Collected / Paid';
    setAssigningOrderKey(orderKey);
    try {
      if (targetDocId) {
        await updateDoc(doc(db, 'bookings', targetDocId), { paymentStatus: nextPayStatus });
      }
      const nextOrders = orders.map(o =>
        o.orderId === order.orderId || o.id === order.id
          ? { ...o, paymentStatus: nextPayStatus }
          : o
      );
      setOrders(nextOrders);
      saveAllOrders(nextOrders);
      showToast(
        nextPayStatus === 'COD Collected / Paid'
          ? `✓ COD Collected (₹${order.price}) for #${orderKey}!`
          : `Reverted #${orderKey} to COD Pending.`
      );
    } catch {
      showToast('Failed to update COD status.', 'error');
    } finally {
      setAssigningOrderKey(null);
    }
  };

  const filteredItems =
    categoryFilter === 'all'
      ? groceryItems
      : groceryItems.filter(it => it.category === categoryFilter);

  return (
    <div className="space-y-5">
      {/* 1. MASTER STOREFRONT VISIBILITY CONTROL */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-extrabold text-base text-gray-900 flex items-center gap-2">
            <span>🛒</span> Hyperlocal Grocery &amp; Daily Essentials Control
          </h2>
          <p className="text-xs text-gray-600">
            Show or hide the 6th <b>Grocery</b> tab in the customer bottom navigation bar and manage local delivery partners &amp; quick-commerce catalog.
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleGroceryTab}
          className={`px-4 py-2.5 rounded-xl font-extrabold text-xs shadow-xs transition whitespace-nowrap cursor-pointer ${
            isTabEnabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-700 hover:bg-slate-800 text-white'
          }`}
        >
          {isTabEnabled
            ? '✓ Enable Grocery & Daily Essentials Tab: SHOWN (ON)'
            : '✕ Enable Grocery & Daily Essentials Tab: HIDDEN (OFF)'}
        </button>
      </div>

      {/* Sub-navigation inside Grocery Tab */}
      <div className="flex flex-wrap gap-2">
        {[
          {
            id: 'orders' as const,
            label: `🛵 Local Delivery Orders (${localGroceryOrders.length})`,
          },
          {
            id: 'packages' as const,
            label: `🎁 Combo Packages / Value Packs (${groceryPackages.length})`,
          },
          {
            id: 'catalog' as const,
            label: `🥦 Grocery Items (${groceryItems.length})`,
          },
          {
            id: 'riders' as const,
            label: `🧑‍🚀 Our Delivery Boys (${deliveryBoys.length})`,
          },
        ].map(btn => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setSubView(btn.id)}
            className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              subView === btn.id
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white border border-gray-200 text-gray-700 hover:bg-emerald-50'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* SUBVIEW 1: LOCAL GROCERY ORDERS & DELIVERY BOY ASSIGNMENT */}
      {subView === 'orders' && (
        <div className="space-y-3">
          {localGroceryOrders.length === 0 ? (
            <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center space-y-2">
              <p className="text-3xl">🛵</p>
              <p className="font-extrabold text-sm text-gray-800">
                No Local Grocery Orders Yet
              </p>
              <p className="text-xs text-gray-500">
                Orders placed from the 6th Grocery tab appear here so you can assign them directly to your local delivery boys.
              </p>
            </div>
          ) : (
            localGroceryOrders.map(order => {
              const orderKey = String(order.orderId || order.id);
              const matchedRider = deliveryBoys.find(
                b => b.name === order.deliveryPartnerName || b.phone === order.deliveryPartnerPhone
              );
              const draftRiderId =
                selectedRiderDraft[orderKey] ?? matchedRider?.id ?? deliveryBoys[0]?.id ?? '';
              const isBusy = assigningOrderKey === orderKey;
              const isCod = order.paymentMethod === 'COD';
              const isCodCollected =
                order.paymentStatus === 'COD Collected / Paid' || order.paymentStatus === 'Paid';

              return (
                <div
                  key={orderKey}
                  className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 flex-wrap border-b border-gray-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black text-gray-900">
                          GROCERY ORDER #{orderKey}
                        </span>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          30–45 MINS LOCAL
                        </span>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded ${
                            isCodCollected
                              ? 'bg-emerald-600 text-white'
                              : isCod
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {isCod ? order.paymentStatus || 'COD Pending' : order.paymentStatus || 'Paid'}
                        </span>
                      </div>
                      <p className="text-xs text-gray-600 mt-1">
                        <b>{order.customerName}</b> · {order.phoneNumber} · {order.address}{' '}
                        {order.pincode ? `(${order.pincode})` : ''}
                      </p>
                    </div>
                    <p className="text-base font-black text-emerald-700 tabular-nums">
                      ₹{order.price}
                    </p>
                  </div>

                  {order.groceryItemsSummary && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-xs text-emerald-950">
                      <b>Items:</b> {order.groceryItemsSummary}
                    </div>
                  )}

                  {/* Delivery Boy Assignment Row */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-extrabold text-slate-900">
                        🛵 Assign Our Local Delivery Boy:
                      </span>
                      {order.deliveryPartnerName ? (
                        <span className="text-[11px] font-extrabold text-emerald-700">
                          Active: {order.deliveryPartnerName} ({order.deliveryPartnerPhone}) ·{' '}
                          {(order.deliveryBoyStatus || 'assigned').replace(/_/g, ' ').toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-amber-700">
                          Unassigned — Choose rider below
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <select
                        value={draftRiderId}
                        onChange={e =>
                          setSelectedRiderDraft(prev => ({ ...prev, [orderKey]: e.target.value }))
                        }
                        className="sm:col-span-2 h-9 px-2.5 rounded-xl border border-slate-300 bg-white font-bold text-xs outline-none"
                      >
                        {deliveryBoys.length === 0 && (
                          <option value="">Add delivery boy in Riders tab first</option>
                        )}
                        {deliveryBoys.map(boy => (
                          <option key={boy.id} value={boy.id}>
                            {boy.name} ({boy.phone}) — {boy.vehicle || 'Bike'}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBusy || !draftRiderId}
                        onClick={() =>
                          handleAssignDeliveryBoy(order, draftRiderId, 'out_for_delivery')
                        }
                        className="h-9 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? 'Saving...' : '🛵 Out for Delivery'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || !draftRiderId}
                        onClick={() => handleAssignDeliveryBoy(order, draftRiderId, 'delivered')}
                        className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs disabled:opacity-50 cursor-pointer"
                      >
                        ✓ Mark Delivered
                      </button>
                    </div>

                    {isCod && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleMarkCodCollected(order)}
                        className={`w-full h-9 rounded-xl font-extrabold text-xs transition cursor-pointer ${
                          isCodCollected
                            ? 'bg-white border border-emerald-300 text-emerald-900'
                            : 'bg-amber-500 hover:bg-amber-600 text-white'
                        }`}
                      >
                        {isCodCollected
                          ? '✓ COD Collected / Paid (Click to Revert)'
                          : `💵 Mark COD Collected / Paid (₹${order.price})`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUBVIEW 2: GROCERY CATALOG & ITEM UPLOAD */}
      {subView === 'catalog' && (
        <div className="space-y-5">
          {/* Add / Edit Form */}
          <form
            onSubmit={handleSaveGroceryItem}
            className="bg-white p-5 rounded-2xl shadow-sm border border-gray-200 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between flex-wrap gap-2 border-b pb-3">
              <h3 className="font-extrabold text-sm text-gray-900">
                {editingItemId ? '✏️ Edit Grocery Item' : '➕ Add New Grocery / Essential Item'}
              </h3>
              <button
                type="button"
                onClick={handleSyncStarterCatalog}
                disabled={savingItem}
                className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold cursor-pointer"
              >
                🔄 Sync Starter 10 Grocery Items to Cloud
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Item Name (English)</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Fresh Tomatoes"
                  className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Malayalam Name (Optional)
                </label>
                <input
                  type="text"
                  value={itemForm.malayalamName}
                  onChange={e => setItemForm(prev => ({ ...prev, malayalamName: e.target.value }))}
                  placeholder="e.g. തക്കാളി"
                  className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Category</label>
                <select
                  value={itemForm.category}
                  onChange={e =>
                    setItemForm(prev => ({
                      ...prev,
                      category: e.target.value as GroceryCategory,
                    }))
                  }
                  className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {GROCERY_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.mlTitle})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Weight / Pack Variants */}
            <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200 space-y-2.5">
              <p className="font-extrabold text-emerald-950">
                ⚖️ Weight / Pack Size Options (e.g., 500g, 1kg, 5kg)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {itemForm.unitOptions.map(u => (
                  <span
                    key={u.label}
                    className="inline-flex items-center gap-1.5 bg-white border border-emerald-300 px-2.5 py-1 rounded-lg font-bold text-emerald-900"
                  >
                    <span>
                      {u.label}: ₹{u.discountPrice} (MRP ₹{u.price})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setItemForm(prev => ({
                          ...prev,
                          unitOptions: prev.unitOptions.filter(opt => opt.label !== u.label),
                        }))
                      }
                      className="text-red-600 font-black cursor-pointer"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Unit (e.g. 5kg)"
                  value={newVariantLabel}
                  onChange={e => setNewVariantLabel(e.target.value)}
                  className="p-2 rounded-lg border bg-white"
                />
                <input
                  type="number"
                  placeholder="MRP ₹"
                  value={newVariantMrp}
                  onChange={e => setNewVariantMrp(e.target.value)}
                  className="p-2 rounded-lg border bg-white"
                />
                <input
                  type="number"
                  placeholder="Offer Price ₹"
                  value={newVariantPrice}
                  onChange={e => setNewVariantPrice(e.target.value)}
                  className="p-2 rounded-lg border bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddVariantOption}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg px-3 py-2 cursor-pointer"
                >
                  + Add Pack
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Stock Count</label>
                <input
                  type="number"
                  min="0"
                  value={itemForm.stock}
                  onChange={e =>
                    setItemForm(prev => ({ ...prev, stock: Number(e.target.value || 0) }))
                  }
                  className="w-full p-2.5 rounded-xl border bg-gray-50"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Delivery Speed Badge</label>
                <input
                  type="text"
                  value={itemForm.deliveryEta}
                  onChange={e => setItemForm(prev => ({ ...prev, deliveryEta: e.target.value }))}
                  placeholder="30–45 Mins Local Delivery"
                  className="w-full p-2.5 rounded-xl border bg-gray-50"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">
                  Image URL or Photo Upload
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={itemForm.imageUrl}
                    onChange={e => setItemForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="Auto category photo if blank"
                    className="flex-1 p-2.5 rounded-xl border bg-gray-50"
                  />
                  <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer flex items-center shrink-0">
                    {uploadingPhoto ? '...' : '📷'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingItem}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-5 py-2.5 rounded-xl shadow-xs cursor-pointer"
              >
                {savingItem
                  ? 'Saving...'
                  : editingItemId
                    ? '✓ Save Item Changes'
                    : '➕ Add Grocery Item'}
              </button>
              {editingItemId && (
                <button
                  type="button"
                  onClick={resetItemForm}
                  className="bg-gray-100 text-gray-700 font-bold px-4 py-2.5 rounded-xl cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>

          {/* Filter + List */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-white text-gray-700 border-gray-200'
              }`}
            >
              All ({groceryItems.length})
            </button>
            {GROCERY_CATEGORIES.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryFilter(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer ${
                  categoryFilter === c.id
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-white text-gray-700 border-gray-200'
                }`}
              >
                {c.title}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredItems.map(item => (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-gray-200 p-3 flex gap-3 items-start"
              >
                <img
                  src={item.imageUrl || getGroceryCategoryImage(item.category)}
                  alt={item.name}
                  className="w-16 h-16 rounded-xl object-cover shrink-0 border"
                />
                <div className="flex-1 min-w-0 space-y-1 text-xs">
                  <p className="font-extrabold text-gray-900 truncate">{item.name}</p>
                  <p className="text-[11px] text-emerald-700 font-bold">{item.category}</p>
                  <p className="text-[11px] text-gray-600 tabular-nums">
                    From ₹{item.discountPrice || item.price} · Stock: {item.stock} ·{' '}
                    {(item.unitOptions || []).map(u => u.label).join(', ') || item.unit}
                  </p>
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleToggleItemVisible(item)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                        item.visible !== false
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-gray-200 text-gray-700'
                      }`}
                    >
                      {item.visible !== false ? 'SHOWN' : 'HIDDEN'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItemId(item.id);
                        setItemForm({
                          name: item.name,
                          malayalamName: item.malayalamName || '',
                          category: item.category,
                          description: item.description || '',
                          unit: item.unit,
                          price: item.price,
                          discountPrice: item.discountPrice,
                          stock: item.stock,
                          deliveryEta: item.deliveryEta || '30–45 Mins Local Delivery',
                          imageUrl: item.imageUrl || '',
                          visible: item.visible !== false,
                          unitOptions:
                            item.unitOptions && item.unitOptions.length > 0
                              ? item.unitOptions
                              : [
                                  {
                                    label: item.unit || '1kg',
                                    price: item.price,
                                    discountPrice: item.discountPrice,
                                  },
                                ],
                        });
                      }}
                      className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-[10px] cursor-pointer"
                    >
                      ✏️ Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroceryItem(item)}
                      className="px-2 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-[10px] cursor-pointer"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBVIEW 3: GROCERY COMBO PACKAGES & VALUE BOXES */}
      {subView === 'packages' && (
        <div className="space-y-5">
          {/* Add / Edit Form */}
          <form
            onSubmit={handleSaveGroceryPackage}
            className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between flex-wrap gap-2 border-b pb-3">
              <div>
                <h3 className="font-extrabold text-sm text-gray-900">
                  {editingPkgId
                    ? '✏️ Edit Grocery Combo Package'
                    : '➕ Create New Grocery Combo Package'}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Pre-made supermarket kits and family boxes that customers can add directly into their cart with 1 click.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSyncStarterPackages}
                disabled={savingPkg}
                className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold cursor-pointer"
              >
                🔄 Sync Starter 4 Supermarket Combo Packs
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Package Title (English)</label>
                <input
                  type="text"
                  required
                  value={pkgForm.title}
                  onChange={e => setPkgForm(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Weekly Family Grocery Essentials Pack"
                  className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Malayalam Title (Optional)</label>
                <input
                  type="text"
                  value={pkgForm.malayalamTitle}
                  onChange={e => setPkgForm(prev => ({ ...prev, malayalamTitle: e.target.value }))}
                  placeholder="e.g. ആഴ്ചയിലെ കുടുംബ പലവ്യഞ്ജന കിറ്റ്"
                  className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-gray-700 mb-1">
                Included Items List (Items inside this combo pack)
              </label>
              <textarea
                required
                rows={3}
                value={pkgForm.itemsList}
                onChange={e => setPkgForm(prev => ({ ...prev, itemsList: e.target.value }))}
                placeholder="e.g. 5kg Matta Rice, 1L Coconut Oil, 1kg Tomato, 1kg Onion, 500g Toor Dal, 1kg Sugar, 250g Tea Powder..."
                className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500 font-medium resize-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-gray-700 mb-1">Original Price (MRP ₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={pkgForm.originalPrice}
                  onChange={e =>
                    setPkgForm(prev => ({ ...prev, originalPrice: Number(e.target.value || 0) }))
                  }
                  className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Package Price (Final ₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={pkgForm.price}
                  onChange={e =>
                    setPkgForm(prev => ({ ...prev, price: Number(e.target.value || 0) }))
                  }
                  className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold text-emerald-700"
                />
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Calculated Discount</label>
                <div className="h-10 px-3 rounded-xl border bg-emerald-50 text-emerald-800 font-black flex items-center">
                  {pkgForm.originalPrice > pkgForm.price
                    ? `${Math.round(((pkgForm.originalPrice - pkgForm.price) / pkgForm.originalPrice) * 100)}% OFF`
                    : 'No discount'}
                </div>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Badge Tag</label>
                <input
                  type="text"
                  value={pkgForm.badge}
                  onChange={e => setPkgForm(prev => ({ ...prev, badge: e.target.value }))}
                  placeholder="e.g. SUPER SAVER"
                  className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-gray-700 mb-1">Package Image URL or 📷 Upload</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={pkgForm.imageUrl}
                    onChange={e => setPkgForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="Image URL or upload custom photo"
                    className="flex-1 p-2.5 rounded-xl border bg-gray-50"
                  />
                  <label className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer flex items-center shrink-0">
                    {uploadingPkgPhoto ? '...' : '📷 Upload'}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePkgPhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block font-bold text-gray-700 mb-1">Stock Count</label>
                <input
                  type="number"
                  min="0"
                  value={pkgForm.stock}
                  onChange={e =>
                    setPkgForm(prev => ({ ...prev, stock: Number(e.target.value || 0) }))
                  }
                  className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={savingPkg}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-5 py-2.5 rounded-xl shadow-xs cursor-pointer"
              >
                {savingPkg
                  ? 'Saving Package...'
                  : editingPkgId
                    ? '✓ Save Package Changes'
                    : '➕ Create Grocery Package'}
              </button>
              {editingPkgId && (
                <button
                  type="button"
                  onClick={resetPkgForm}
                  className="bg-gray-100 text-gray-700 font-bold px-4 py-2.5 rounded-xl cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>

          {/* Packages List */}
          <div className="space-y-3">
            <h4 className="font-extrabold text-sm text-gray-900">
              Active Packages in Store ({groceryPackages.length})
            </h4>

            {groceryPackages.length === 0 ? (
              <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center space-y-2">
                <p className="text-3xl">🎁</p>
                <p className="font-extrabold text-sm text-gray-800">No Grocery Packages Yet</p>
                <p className="text-xs text-gray-500">
                  Click "Sync Starter 4 Supermarket Combo Packs" above or create your first package.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {groceryPackages.map(pkg => {
                  const discount =
                    pkg.originalPrice > pkg.price
                      ? Math.round(((pkg.originalPrice - pkg.price) / pkg.originalPrice) * 100)
                      : pkg.discountPercent || 0;
                  return (
                    <div
                      key={pkg.id}
                      className="bg-white rounded-2xl border border-emerald-200 p-4 space-y-3 shadow-xs"
                    >
                      <div className="flex gap-3 items-start">
                        <img
                          src={pkg.imageUrl || getGroceryCategoryImage('Rice, Grains & Staples')}
                          alt={pkg.title}
                          className="w-20 h-20 rounded-xl object-cover shrink-0 border"
                        />
                        <div className="flex-1 min-w-0 space-y-1 text-xs">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-gray-900 line-clamp-1">{pkg.title}</span>
                            {pkg.badge && (
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 uppercase">
                                {pkg.badge}
                              </span>
                            )}
                            {discount > 0 && (
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 uppercase">
                                {discount}% OFF
                              </span>
                            )}
                          </div>
                          {pkg.malayalamTitle && (
                            <p className="text-[11px] font-semibold text-emerald-700 truncate">
                              {pkg.malayalamTitle}
                            </p>
                          )}
                          <div className="flex items-baseline gap-2 tabular-nums">
                            <span className="font-black text-emerald-700 text-sm">₹{pkg.price}</span>
                            {pkg.originalPrice > pkg.price && (
                              <span className="line-through text-gray-400 text-xs">
                                ₹{pkg.originalPrice}
                              </span>
                            )}
                            <span className="text-[10px] text-gray-500 font-bold">
                              Stock: {pkg.stock}
                            </span>
                          </div>
                        </div>
                      </div>

                      {pkg.itemsList && (
                        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-xs text-emerald-950 font-medium">
                          <b>Items inside:</b> {pkg.itemsList}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-gray-100">
                        <button
                          type="button"
                          onClick={() => handleTogglePackageVisible(pkg)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                            pkg.visible !== false
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-gray-200 text-gray-700'
                          }`}
                        >
                          {pkg.visible !== false ? 'SHOWN (ON)' : 'HIDDEN (OFF)'}
                        </button>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPkgId(pkg.id);
                              setPkgForm({
                                title: pkg.title,
                                malayalamTitle: pkg.malayalamTitle || '',
                                itemsList: pkg.itemsList || '',
                                originalPrice: pkg.originalPrice,
                                price: pkg.price,
                                badge: pkg.badge || 'SUPER SAVER',
                                imageUrl: pkg.imageUrl || '',
                                stock: pkg.stock || 25,
                                visible: pkg.visible !== false,
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs cursor-pointer"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGroceryPackage(pkg)}
                            className="px-2.5 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-xs cursor-pointer"
                          >
                            🗑️ Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBVIEW 4: LOCAL DELIVERY BOYS */}
      {subView === 'riders' && (
        <div className="bg-white p-5 rounded-2xl border border-gray-200 space-y-4 text-xs">
          <div>
            <h3 className="font-extrabold text-sm text-gray-900">
              🧑‍🚀 Manage Our Own Local Delivery Boys
            </h3>
            <p className="text-gray-500 mt-0.5">
              Add your local delivery boys here so you can assign 30–45 minute grocery orders directly to them with 1 tap.
            </p>
          </div>

          <form onSubmit={handleAddDeliveryBoy} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              placeholder="Delivery Boy Name"
              value={newRiderName}
              onChange={e => setNewRiderName(e.target.value)}
              className="p-2.5 rounded-xl border bg-gray-50"
            />
            <input
              type="tel"
              required
              placeholder="Mobile Number"
              value={newRiderPhone}
              onChange={e => setNewRiderPhone(e.target.value)}
              className="p-2.5 rounded-xl border bg-gray-50"
            />
            <input
              type="text"
              placeholder="Vehicle (e.g. Bike Express)"
              value={newRiderVehicle}
              onChange={e => setNewRiderVehicle(e.target.value)}
              className="p-2.5 rounded-xl border bg-gray-50"
            />
            <button
              type="submit"
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl px-4 py-2.5 cursor-pointer"
            >
              + Add Delivery Boy
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {deliveryBoys.map(rider => (
              <div
                key={rider.id}
                className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-extrabold text-gray-900">{rider.name}</p>
                  <p className="text-[11px] text-emerald-800 font-bold">
                    📞 {rider.phone} · {rider.vehicle || 'Bike Express'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveDeliveryBoy(rider.id)}
                  className="px-2.5 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-[10px] cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
