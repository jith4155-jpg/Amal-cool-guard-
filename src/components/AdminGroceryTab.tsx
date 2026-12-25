import { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  mapGroceryItemFromDb,
  mapGroceryItemToDb,
  mapGroceryPackageFromDb,
  uploadDataUrlToStorage,
} from '../firebase';
import {
  GROCERY_CATEGORIES,
  STARTER_GROCERY_ITEMS,
  calculateGroceryDeliveryFee,
  calculateProportionalPrice,
  generatePresetOptionsFromBaseRate,
  getDeletedGroceryIds,
  getDeletedGroceryPackageIds,
  getGroceryCategoryImage,
  getItemBaseRate,
  getLocalGroceryItems,
  getLocalGroceryPackages,
  mergeRemoteGroceryItems,
  mergeRemoteGroceryPackages,
  saveLocalGroceryItems,
  syncDeletedGroceryIds,
  type GroceryCategory,
  type GroceryItem,
  type GroceryPackage,
  type GroceryUnitOption,
  type LocalDeliveryBoy,
} from '../utils/groceryStore';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
  isGrocerySectionEnabled,
  saveAllOrders,
  type GroceryDeliveryMode,
  type StorePaymentSettings,
} from '../utils/storeSync';
import ComboPackagesManager from './ComboPackagesManager';
import GroceryBillReceipt, { parseGrocerySummaryToBillItems } from './GroceryBillReceipt';
import {
  buildGroceryCustomerDetailsText,
  downloadGroceryBillPng,
  downloadGroceryCustomerSlipPng,
} from '../utils/downloadGroceryBill';
import DeliveryCardsManager from './DeliveryCardsManager';
import AdminPartnerApprovals from './AdminPartnerApprovals';
import AdminDeliveryHubsManager from './AdminDeliveryHubsManager';
import {
  getEffectiveDeliveryHubs,
  normalizeGroceryHubIds,
} from '../utils/deliveryPartnerTypes';

interface AdminGroceryTabProps {
  orders: any[];
  setOrders: React.Dispatch<React.SetStateAction<any[]>>;
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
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
  const [catalogSearch, setCatalogSearch] = useState('');
  const [subView, setSubView] = useState<
    'orders' | 'catalog' | 'packages' | 'delivery' | 'hubs' | 'approvals' | 'riders' | 'cards'
  >('orders');
  const [groceryPackages, setGroceryPackages] = useState<GroceryPackage[]>(() =>
    getLocalGroceryPackages()
  );
  const [selectedBillOrder, setSelectedBillOrder] = useState<any | null>(null);
  const [orderHubFilter, setOrderHubFilter] = useState<string>('ALL');
  const [orderStageFilter, setOrderStageFilter] = useState<
    'all' | 'incoming' | 'accepted' | 'picked_up' | 'out_for_delivery' | 'delivered'
  >('all');

  // Delivery Charge Settings state
  const [deliveryMode, setDeliveryMode] = useState<GroceryDeliveryMode>(
    paymentSettings.groceryDeliveryMode === 'fixed' ||
      paymentSettings.groceryDeliveryMode === 'min_order'
      ? paymentSettings.groceryDeliveryMode
      : 'free'
  );
  const [deliveryFeeInput, setDeliveryFeeInput] = useState<string>(
    String(paymentSettings.groceryDeliveryFee ?? 25)
  );
  const [freeMinOrderInput, setFreeMinOrderInput] = useState<string>(
    String(paymentSettings.groceryFreeDeliveryMinOrder ?? 300)
  );
  const [savingDelivery, setSavingDelivery] = useState(false);

  useEffect(() => {
    setDeliveryMode(
      paymentSettings.groceryDeliveryMode === 'fixed' ||
        paymentSettings.groceryDeliveryMode === 'min_order'
        ? paymentSettings.groceryDeliveryMode
        : 'free'
    );
    setDeliveryFeeInput(String(paymentSettings.groceryDeliveryFee ?? 25));
    setFreeMinOrderInput(String(paymentSettings.groceryFreeDeliveryMinOrder ?? 300));
  }, [
    paymentSettings.groceryDeliveryMode,
    paymentSettings.groceryDeliveryFee,
    paymentSettings.groceryFreeDeliveryMinOrder,
  ]);

  const catalogFormRef = useRef<HTMLFormElement | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [itemForm, setItemForm] = useState<{
    name: string;
    malayalamName: string;
    category: GroceryCategory;
    description: string;
    unit: string;
    baseRateUnit: string;
    baseRatePrice: number;
    baseRateMrp: number;
    price: number;
    discountPrice: number;
    stock: number;
    deliveryEta: string;
    imageUrl: string;
    visible: boolean;
    hubIds: string[];
    unitOptions: GroceryUnitOption[];
  }>({
    name: '',
    malayalamName: '',
    category: 'Rice, Grains & Staples',
    description: '',
    unit: '1kg',
    baseRateUnit: '1kg',
    baseRatePrice: 55,
    baseRateMrp: 62,
    price: 62,
    discountPrice: 55,
    stock: 30,
    deliveryEta: '30–45 Mins Local Delivery',
    imageUrl: '',
    visible: true,
    hubIds: ['ALL'],
    unitOptions: [
      { label: '500g', price: 32, discountPrice: 28 },
      { label: '1kg', price: 62, discountPrice: 55 },
      { label: '5kg', price: 290, discountPrice: 265 },
    ],
  });
  const [newVariantLabel, setNewVariantLabel] = useState('');
  const [newVariantMrp, setNewVariantMrp] = useState('');
  const [newVariantPrice, setNewVariantPrice] = useState('');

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
        const remote = snap.docs.map(d => mapGroceryItemFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedGroceryIds().length > 0) ||
          localStorage.getItem('amal_grocery_items_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setGroceryItems(mergeRemoteGroceryItems(remote, hasClearedHistory));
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
        const remote = snap.docs.map(d => mapGroceryPackageFromDb(d.data(), d.id));
        const hasClearedHistory =
          (!snap.metadata.fromCache && getDeletedGroceryPackageIds().length > 0) ||
          localStorage.getItem('amal_grocery_packages_initialized_v1') === 'true';
        if (!snap.empty || hasClearedHistory) {
          setGroceryPackages(mergeRemoteGroceryPackages(remote, hasClearedHistory));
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
  const effectiveHubs = getEffectiveDeliveryHubs(paymentSettings.deliveryHubs);

  const localGroceryOrders = orders.filter(
    o => Boolean(o.isLocalGroceryOrder) || o.orderType === 'grocery'
  );

  const classifyOrderStage = (o: any): 'incoming' | 'accepted' | 'picked_up' | 'out_for_delivery' | 'delivered' => {
    const boyStatus = String(o.deliveryBoyStatus || '').toLowerCase();
    const delStatus = String(o.deliveryStatus || '').toLowerCase();
    if (boyStatus === 'delivered' || delStatus === 'delivered' || o.status === 'completed') return 'delivered';
    if (boyStatus === 'out_for_delivery' || delStatus === 'shipped') return 'out_for_delivery';
    if (boyStatus === 'picked_up') return 'picked_up';
    if (boyStatus === 'assigned' || Boolean(o.deliveryPartnerName)) return 'accepted';
    return 'incoming';
  };

  const filteredLocalOrders = localGroceryOrders.filter(o => {
    if (orderHubFilter !== 'ALL') {
      const oh = String(o.hubId || '').trim().toUpperCase();
      if (oh !== orderHubFilter) return false;
    }
    if (orderStageFilter !== 'all' && classifyOrderStage(o) !== orderStageFilter) {
      return false;
    }
    return true;
  });

  const isTabEnabled = isGrocerySectionEnabled(paymentSettings);

  const handleToggleGroceryTab = async () => {
    const nextVal = !isTabEnabled;
    await savePaymentSettingsDirect(
      prev => ({
        ...prev,
        enableGroceryTab: nextVal,
        showGrocerySection: nextVal,
        groceryEnabled: nextVal,
      }),
      nextVal
        ? '✓ Grocery / Daily Mart Section is now SHOWN across Customer View!'
        : '🚫 Grocery / Daily Mart Section is now HIDDEN from Customer View.'
    );
  };

  const resetItemForm = () => {
    setEditingItemId(null);
    setItemForm({
      name: '',
      malayalamName: '',
      category: 'Rice, Grains & Staples',
      description: '',
      unit: '1kg',
      baseRateUnit: '1kg',
      baseRatePrice: 55,
      baseRateMrp: 62,
      price: 62,
      discountPrice: 55,
      stock: 30,
      deliveryEta: '30–45 Mins Local Delivery',
      imageUrl: '',
      visible: true,
      hubIds: ['ALL'],
      unitOptions: [
        { label: '500g', price: 32, discountPrice: 28 },
        { label: '1kg', price: 62, discountPrice: 55 },
        { label: '5kg', price: 290, discountPrice: 265 },
      ],
    });
    setNewVariantLabel('');
    setNewVariantMrp('');
    setNewVariantPrice('');
  };

  const handleAutoGeneratePresets = () => {
    const sale = Math.max(1, Number(itemForm.baseRatePrice || 0));
    const mrp = Math.max(sale, Number(itemForm.baseRateMrp || sale));
    if (sale <= 0) {
      showToast('Enter a Base Selling Rate first.', 'error');
      return;
    }
    const generated = generatePresetOptionsFromBaseRate(itemForm.baseRateUnit, sale, mrp);
    setItemForm(prev => ({
      ...prev,
      unitOptions: generated,
    }));
    showToast(`✓ Generated ${generated.length} preset weight options from ₹${sale} / ${itemForm.baseRateUnit}!`);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageToTargetKB(file, 60);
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
    const sale = Math.max(0, Number(newVariantPrice || 0));
    const mrp = Math.max(sale, Number(newVariantMrp || sale));
    if (!label || sale <= 0) {
      showToast('Enter variant weight (e.g. 5kg) and selling price.', 'error');
      return;
    }
    setItemForm(prev => ({
      ...prev,
      unitOptions: [
        ...prev.unitOptions.filter(u => u.label.toLowerCase() !== label.toLowerCase()),
        { label, price: mrp, discountPrice: sale },
      ].slice(0, 25),
    }));
    setNewVariantLabel('');
    setNewVariantMrp('');
    setNewVariantPrice('');
  };

  const handleSaveGroceryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.name.trim()) return;
    if (!Array.isArray(itemForm.hubIds) || itemForm.hubIds.length === 0) {
      showToast('Select at least one District / Hub ID (or All Districts).', 'error');
      return;
    }
    setSavingItem(true);

    const itemId = editingItemId || `groc_${Date.now()}`;
    const cleanBasePrice = Math.max(1, Number(itemForm.baseRatePrice || itemForm.discountPrice || 1));
    const cleanBaseMrp = Math.max(
      cleanBasePrice,
      Number(itemForm.baseRateMrp || itemForm.price || cleanBasePrice)
    );
    const cleanBaseUnit = itemForm.baseRateUnit.trim() || '1kg';

    const opts =
      itemForm.unitOptions.length > 0
        ? itemForm.unitOptions
        : generatePresetOptionsFromBaseRate(cleanBaseUnit, cleanBasePrice, cleanBaseMrp).slice(0, 4);
    const primaryOpt = opts[0];
    const cleanItem: GroceryItem = {
      id: itemId,
      name: itemForm.name.trim(),
      malayalamName: itemForm.malayalamName.trim(),
      category: itemForm.category,
      description: itemForm.description.trim(),
      unit: primaryOpt.label,
      unitOptions: opts,
      baseRateUnit: cleanBaseUnit,
      baseRatePrice: cleanBasePrice,
      baseRateMrp: cleanBaseMrp,
      price: primaryOpt.price,
      discountPrice: primaryOpt.discountPrice,
      stock: Math.max(0, Number(itemForm.stock || 0)),
      imageUrl: itemForm.imageUrl.trim() || getGroceryCategoryImage(itemForm.category),
      deliveryEta: itemForm.deliveryEta.trim() || '30–45 Mins Local Delivery',
      visible: itemForm.visible,
      hubIds: normalizeGroceryHubIds(itemForm.hubIds),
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
          : `✓ Added "${cleanItem.name}" to Amal Daily Mart!`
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

  const handleToggleItemStock = async (item: GroceryItem) => {
    const isCurrentlyInStock = Number(item.stock ?? 0) > 0;
    const updated: GroceryItem = {
      ...item,
      stock: isCurrentlyInStock ? 0 : 25,
      updatedAt: new Date().toISOString(),
    };
    setGroceryItems(
      saveLocalGroceryItems(groceryItems.map(i => (i.id === item.id ? updated : i)))
    );
    try {
      await setDoc(doc(db, 'grocery_items', item.id), mapGroceryItemToDb(updated), { merge: true });
      showToast(
        updated.stock > 0
          ? `✓ "${item.name}" marked IN STOCK`
          : `⚠️ "${item.name}" marked OUT OF STOCK`
      );
    } catch {
      showToast(
        updated.stock > 0
          ? `Marked "${item.name}" In Stock locally`
          : `Marked "${item.name}" Out of Stock locally`
      );
    }
  };

  const handleSaveDeliverySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDelivery(true);
    const feeNum = Math.max(0, Math.round(Number(deliveryFeeInput || 0)));
    const minOrderNum = Math.max(0, Math.round(Number(freeMinOrderInput || 0)));
    try {
      const successMsg =
        deliveryMode === 'free'
          ? '✓ Grocery Delivery set to FREE (₹0)!'
          : deliveryMode === 'fixed'
            ? `✓ Fixed Grocery Delivery Charge set to ₹${feeNum}!`
            : `✓ Free Delivery above ₹${minOrderNum} (otherwise ₹${feeNum}) saved!`;
      await savePaymentSettingsDirect(
        prev => ({
          ...prev,
          groceryDeliveryMode: deliveryMode,
          groceryDeliveryFee: feeNum,
          groceryFreeDeliveryMinOrder: minOrderNum,
        }),
        successMsg
      );
    } finally {
      setSavingDelivery(false);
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
          await savePaymentSettingsDirect(prev => ({
            ...prev,
            deletedGroceryIds: nextDeleted,
          }));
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
      prev => ({ ...prev, localDeliveryBoys: nextRiders }),
      `✓ Added local delivery partner "${rider.name}"!`
    );
    setNewRiderName('');
    setNewRiderPhone('');
  };

  const handleRemoveDeliveryBoy = async (riderId: string) => {
    const nextRiders = deliveryBoys.filter(b => b.id !== riderId);
    await savePaymentSettingsDirect(
      prev => ({ ...prev, localDeliveryBoys: nextRiders }),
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

  const filteredItems = groceryItems.filter(it => {
    if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      it.name.toLowerCase().includes(q) ||
      (it.malayalamName || '').toLowerCase().includes(q) ||
      it.category.toLowerCase().includes(q)
    );
  });

  const activeDeliveryPreview = calculateGroceryDeliveryFee(150, paymentSettings);

  return (
    <div className="space-y-3">
      {/* 1. MASTER STOREFRONT VISIBILITY CONTROL */}
      <div className="bg-white p-3 rounded-xl shadow-xs border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0">
          <h2 className="font-extrabold text-xs sm:text-sm text-gray-900 flex items-center gap-1.5">
            <span>🛒</span> Hyperlocal Grocery &amp; Daily Essentials
          </h2>
          <p className="text-[11px] text-gray-600 line-clamp-2">
            Show/hide the Grocery tab, manage delivery charges, local riders &amp; catalog items (kg, g, L, ml, pcs).
          </p>
          <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSubView('delivery')}
              className="inline-flex items-center gap-1 text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
            >
              <span>🚚 Policy:</span>
              <span>{activeDeliveryPreview.summaryLabel}</span>
              <span className="underline ml-0.5">Change</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleGroceryTab}
          className={`px-3 py-2 rounded-xl font-extrabold text-[11px] shadow-xs transition whitespace-nowrap cursor-pointer shrink-0 ${
            isTabEnabled
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-700 hover:bg-slate-800 text-white'
          }`}
        >
          {isTabEnabled
            ? '✓ Grocery Section: SHOWN (ON)'
            : '✕ Grocery Section: HIDDEN (OFF)'}
        </button>
      </div>

      {/* Sub-navigation inside Grocery Tab */}
      <div className="flex flex-wrap gap-1.5">
        {[
          {
            id: 'orders' as const,
            label: `🛵 Local Orders (${localGroceryOrders.length})`,
          },
          {
            id: 'catalog' as const,
            label: `🥦 Grocery Items (${groceryItems.length})`,
          },
          {
            id: 'delivery' as const,
            label: `🚚 Delivery Charges`,
          },
          {
            id: 'packages' as const,
            label: `🎁 Combo Packs (${groceryPackages.length})`,
          },
          {
            id: 'hubs' as const,
            label: `📍 Districts / Hubs (${effectiveHubs.length})`,
          },
          {
            id: 'approvals' as const,
            label: `🛡️ KYC Approvals`,
          },
          {
            id: 'riders' as const,
            label: `🧑‍🚀 Riders (${deliveryBoys.length})`,
          },
          {
            id: 'cards' as const,
            label: `🎴 Banner Cards (${Array.isArray(paymentSettings.deliveryCards) ? paymentSettings.deliveryCards.length : 0})`,
          },
        ].map(btn => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setSubView(btn.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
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
        <div className="space-y-2.5">
          {/* District/Zone Hub ID & Lifecycle Status Filters */}
          <div className="bg-white p-2.5 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all' as const, label: `All (${localGroceryOrders.length})` },
                  {
                    id: 'incoming' as const,
                    label: `Incoming (${localGroceryOrders.filter(o => classifyOrderStage(o) === 'incoming').length})`,
                  },
                  {
                    id: 'accepted' as const,
                    label: `Accepted (${localGroceryOrders.filter(o => classifyOrderStage(o) === 'accepted').length})`,
                  },
                  {
                    id: 'picked_up' as const,
                    label: `Picked Up (${localGroceryOrders.filter(o => classifyOrderStage(o) === 'picked_up').length})`,
                  },
                  {
                    id: 'out_for_delivery' as const,
                    label: `On Way (${localGroceryOrders.filter(o => classifyOrderStage(o) === 'out_for_delivery').length})`,
                  },
                  {
                    id: 'delivered' as const,
                    label: `Delivered (${localGroceryOrders.filter(o => classifyOrderStage(o) === 'delivered').length})`,
                  },
                ]
              ).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setOrderStageFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-extrabold cursor-pointer transition ${
                    orderStageFilter === tab.id
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-emerald-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={orderHubFilter}
              onChange={e => setOrderHubFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-gray-300 bg-gray-50 font-bold text-[11px] shrink-0"
            >
              <option value="ALL">All Districts / Zones</option>
              {effectiveHubs.map(h => (
                <option key={h.id} value={h.id.toUpperCase()}>
                  {h.id} — {h.name}
                </option>
              ))}
            </select>
          </div>

          {filteredLocalOrders.length === 0 ? (
            <div className="bg-white p-6 rounded-xl border border-gray-200 text-center space-y-1.5">
              <p className="text-2xl">🛵</p>
              <p className="font-extrabold text-xs text-gray-800">
                {localGroceryOrders.length === 0
                  ? 'No Local Grocery Orders Yet'
                  : 'No orders match the selected District / Status filter'}
              </p>
              <p className="text-[11px] text-gray-500">
                Orders placed from the Grocery / Daily Mart section appear here scoped by District / 5km Zone Hub ID.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {filteredLocalOrders.map(order => {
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

                const billDateText = order.createdAt?.seconds
                  ? new Date(order.createdAt.seconds * 1000).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : order.createdAt
                    ? new Date(order.createdAt).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : undefined;
                const billItems = parseGrocerySummaryToBillItems(
                  order.groceryItemsSummary,
                  order.productName,
                  Number(order.productPrice || order.price || 0),
                  Number(order.quantity || 1)
                );
                const billPaymentLabel = isCod
                  ? order.paymentStatus || 'COD Pending'
                  : order.paymentStatus || 'Paid';
                const billSubtotal =
                  typeof order.productPrice === 'number' && order.productPrice > 0
                    ? order.productPrice
                    : undefined;
                const billDelivery =
                  typeof order.deliveryCharge === 'number' ? order.deliveryCharge : 0;
                const billTotal = Number(order.price || order.productPrice || 0);

                const handleDownloadBillOnly = () => {
                  downloadGroceryBillPng({
                    storeName: 'AMAL DAILY MART',
                    billNumber: orderKey,
                    dateText: billDateText,
                    paymentLabel: billPaymentLabel,
                    paymentRef: order.payment_id || undefined,
                    items: billItems,
                    subtotal: billSubtotal,
                    deliveryCharge: billDelivery,
                    grandTotal: billTotal,
                  });
                  showToast(`Bill #${orderKey} downloaded!`);
                };

                const handleDownloadAddressSlip = () => {
                  downloadGroceryCustomerSlipPng({
                    storeName: 'AMAL DAILY MART',
                    billNumber: orderKey,
                    dateText: billDateText,
                    customerName: order.customerName || 'Customer',
                    phoneNumber: order.phoneNumber || '',
                    address: order.address || '',
                    pincode: order.pincode || '',
                    paymentLabel: billPaymentLabel,
                    grandTotal: billTotal,
                    riderName: order.deliveryPartnerName || '',
                    riderPhone: order.deliveryPartnerPhone || '',
                    itemsCount: billItems.length,
                  });
                  showToast(`Customer details slip #${orderKey} downloaded!`);
                };

                const handleCopyDetails = () => {
                  const text = buildGroceryCustomerDetailsText({
                    billNumber: orderKey,
                    customerName: order.customerName || 'Customer',
                    phoneNumber: order.phoneNumber || '',
                    address: order.address || '',
                    pincode: order.pincode || '',
                    paymentLabel: billPaymentLabel,
                    grandTotal: billTotal,
                    riderName: order.deliveryPartnerName || '',
                    riderPhone: order.deliveryPartnerPhone || '',
                  });
                  navigator.clipboard?.writeText(text).then(
                    () => showToast(`Copied details for #${orderKey}!`),
                    () => showToast('Could not copy to clipboard', 'error')
                  );
                };

                return (
                  <div
                    key={orderKey}
                    className="bg-white p-3 rounded-xl border border-emerald-200 shadow-2xs space-y-2.5 min-w-0"
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2 flex-wrap border-b border-gray-100 pb-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-gray-900">
                            #{orderKey}
                          </span>
                          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            30–45m
                          </span>
                          {order.hubId && (
                            <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">
                              {order.hubId}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                              isCodCollected
                                ? 'bg-emerald-600 text-white'
                                : isCod
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {billPaymentLabel}
                          </span>
                        </div>
                        {billDateText && (
                          <p className="text-[10px] font-semibold text-gray-400 mt-0.5">
                            {billDateText}
                          </p>
                        )}
                      </div>
                      <p className="text-sm font-black text-emerald-700 tabular-nums shrink-0">
                        ₹{billTotal}
                      </p>
                    </div>

                    {/* SECTION 1: Official Grocery Bill / Cash Memo (Items, Qty, Rate, Amount, Total) */}
                    <div className="space-y-1">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Section 1 · Grocery Bill (Items &amp; Total)
                      </p>
                      <GroceryBillReceipt
                        storeName="AMAL DAILY MART"
                        billNumber={orderKey}
                        dateText={billDateText}
                        paymentLabel={billPaymentLabel}
                        paymentRef={order.payment_id || undefined}
                        items={billItems}
                        subtotal={billSubtotal}
                        deliveryCharge={billDelivery}
                        deliveryDistanceKm={
                          typeof order.deliveryDistanceKm === 'number' && order.deliveryDistanceKm > 0
                            ? order.deliveryDistanceKm
                            : undefined
                        }
                        grandTotal={billTotal}
                        compact
                      />
                    </div>

                    {/* SECTION 2: Separate Customer Details & Delivery Address */}
                    <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-2.5 space-y-1 text-[11px] text-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-sky-800">
                          Section 2 · Customer Details &amp; Address
                        </p>
                        <button
                          type="button"
                          onClick={handleCopyDetails}
                          className="text-[10px] font-extrabold text-sky-700 hover:underline cursor-pointer shrink-0"
                        >
                          📋 Copy
                        </button>
                      </div>
                      <p className="font-extrabold text-slate-900">
                        {order.customerName || 'Customer'}
                      </p>
                      {order.phoneNumber && (
                        <div className="flex items-center gap-2 font-mono font-bold text-slate-700">
                          <a href={`tel:${order.phoneNumber}`} className="text-sky-700 hover:underline">
                            📞 {order.phoneNumber}
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(String(order.phoneNumber)).then(
                                () => showToast(`Copied phone ${order.phoneNumber}`),
                                () => showToast('Could not copy phone', 'error')
                              );
                            }}
                            className="text-[9.5px] font-sans font-extrabold px-1.5 py-0.5 rounded bg-white border border-sky-200 text-sky-800 hover:bg-sky-100 cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      )}
                      <p className="text-slate-700 leading-snug break-words">
                        📍 {order.address || 'Address not provided'}
                        {order.pincode ? ` — ${order.pincode}` : ''}
                      </p>
                      {order.deliveryPartnerRiderId && (
                        <p className="text-[10px] font-mono font-bold text-emerald-800">
                          Rider ID: {order.deliveryPartnerRiderId}
                        </p>
                      )}
                    </div>

                    {/* Bill & Slip Action Buttons */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedBillOrder(order)}
                        className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[10.5px] cursor-pointer whitespace-nowrap"
                      >
                        👁 View Bill
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadBillOnly}
                        className="h-8 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[10.5px] cursor-pointer whitespace-nowrap"
                      >
                        ⬇ Bill PNG
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadAddressSlip}
                        className="h-8 px-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-[10.5px] cursor-pointer whitespace-nowrap"
                      >
                        ⬇ Address
                      </button>
                    </div>

                    {/* Delivery Boy Assignment Row */}
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <span className="font-extrabold text-slate-900">
                          🛵 Local Rider:
                        </span>
                        {order.deliveryPartnerName ? (
                          <span className="text-[10.5px] font-extrabold text-emerald-700">
                            {order.deliveryPartnerName} ({order.deliveryPartnerPhone}) ·{' '}
                            {(order.deliveryBoyStatus || 'assigned').replace(/_/g, ' ').toUpperCase()}
                          </span>
                        ) : (
                          <span className="text-[10.5px] font-bold text-amber-700">
                            Unassigned
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                        <select
                          value={draftRiderId}
                          onChange={e =>
                            setSelectedRiderDraft(prev => ({ ...prev, [orderKey]: e.target.value }))
                          }
                          className="sm:col-span-2 h-8 px-2 rounded-lg border border-slate-300 bg-white font-bold text-[11px] outline-none"
                        >
                          {deliveryBoys.length === 0 && (
                            <option value="">Add rider in Riders tab first</option>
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
                          className="h-8 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-[11px] disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? 'Saving...' : '🛵 Out for Deliv'}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || !draftRiderId}
                          onClick={() => handleAssignDeliveryBoy(order, draftRiderId, 'delivered')}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] disabled:opacity-50 cursor-pointer"
                        >
                          ✓ Delivered
                        </button>
                      </div>

                      {isCod && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkCodCollected(order)}
                          className={`w-full h-8 rounded-lg font-extrabold text-[11px] transition cursor-pointer ${
                            isCodCollected
                              ? 'bg-white border border-emerald-300 text-emerald-900'
                              : 'bg-amber-500 hover:bg-amber-600 text-white'
                          }`}
                        >
                          {isCodCollected
                            ? '✓ COD Collected (Revert)'
                            : `💵 Mark COD Collected (₹${order.price})`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: GROCERY CATALOG & ITEM UPLOAD */}
      {subView === 'catalog' && (
        <div className="space-y-3">
          {/* Add / Edit Form */}
          <form
            ref={catalogFormRef}
            onSubmit={handleSaveGroceryItem}
            className="bg-white p-3.5 rounded-xl shadow-xs border border-gray-200 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between flex-wrap gap-2 border-b pb-2">
              <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
                {editingItemId ? '✏️ Edit Grocery Item' : '➕ Add New Grocery / Essential Item'}
              </h3>
              <button
                type="button"
                onClick={handleSyncStarterCatalog}
                disabled={savingItem}
                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold text-[11px] cursor-pointer"
              >
                🔄 Sync Starter Items
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">Item Name (English)</label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Matta Rice, Egg, Coconut"
                  className="w-full p-2 rounded-lg border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">
                  Malayalam Name (Optional)
                </label>
                <input
                  type="text"
                  value={itemForm.malayalamName}
                  onChange={e => setItemForm(prev => ({ ...prev, malayalamName: e.target.value }))}
                  placeholder="e.g. മട്ട അരി, മുട്ട, തേങ്ങ"
                  className="w-full p-2 rounded-lg border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">Category</label>
                <select
                  value={itemForm.category}
                  onChange={e =>
                    setItemForm(prev => ({
                      ...prev,
                      category: e.target.value as GroceryCategory,
                    }))
                  }
                  className="w-full p-2 rounded-lg border bg-gray-50 font-bold outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {GROCERY_CATEGORIES.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.mlTitle})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Base Rate per Unit (Used for proportional custom weights/counts & quick preset generation) */}
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-1.5">
                <div>
                  <p className="font-extrabold text-[11.5px] text-slate-900">
                    🧮 Base Rate per Unit (Weight or Piece/Count Calculation)
                  </p>
                  <p className="text-[10.5px] text-slate-600">
                    Set base rate per 1 kg, 1 L, 1 pc, or 10 pcs — any custom quantity typed by customers updates live.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAutoGeneratePresets}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[10.5px] cursor-pointer shrink-0"
                >
                  ⚡ Auto-Fill Presets
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-[11px] text-gray-700 mb-0.5">Base Unit</label>
                  <select
                    value={itemForm.baseRateUnit}
                    onChange={e => {
                      const nextUnit = e.target.value;
                      setItemForm(prev => {
                        const sale = Math.max(1, Number(prev.baseRatePrice || 1));
                        const mrp = Math.max(sale, Number(prev.baseRateMrp || sale));
                        return {
                          ...prev,
                          baseRateUnit: nextUnit,
                          unitOptions: !editingItemId
                            ? generatePresetOptionsFromBaseRate(nextUnit, sale, mrp)
                            : prev.unitOptions,
                        };
                      });
                    }}
                    className="w-full p-1.5 rounded-lg border bg-white font-extrabold outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="1kg">Per 1 kg (1000g)</option>
                    <option value="500g">Per 500 g</option>
                    <option value="1L">Per 1 Liter (1L)</option>
                    <option value="500ml">Per 500 ml</option>
                    <option value="1pc">Per 1 Piece (1 pc)</option>
                    <option value="10pcs">Per 10 Pieces (10 pcs)</option>
                    <option value="1pack">Per 1 Pack</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[11px] text-gray-700 mb-0.5">
                    Selling Rate ₹ (per {itemForm.baseRateUnit})
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={itemForm.baseRatePrice || ''}
                    onChange={e =>
                      setItemForm(prev => ({
                        ...prev,
                        baseRatePrice: Math.max(0, Number(e.target.value || 0)),
                      }))
                    }
                    placeholder="e.g. 55"
                    className="w-full p-1.5 rounded-lg border bg-white font-black text-emerald-700 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[11px] text-gray-700 mb-0.5">
                    Base MRP ₹ (Optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.baseRateMrp || ''}
                    onChange={e =>
                      setItemForm(prev => ({
                        ...prev,
                        baseRateMrp: Math.max(0, Number(e.target.value || 0)),
                      }))
                    }
                    placeholder="e.g. 62"
                    className="w-full p-1.5 rounded-lg border bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {itemForm.baseRatePrice > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5 tabular-nums">
                  <span className="font-extrabold text-emerald-800">Live Preview:</span>
                  {(() => {
                    const previewItem: GroceryItem = {
                      id: 'preview',
                      name: 'Preview',
                      category: itemForm.category,
                      unit: itemForm.baseRateUnit,
                      baseRateUnit: itemForm.baseRateUnit,
                      baseRatePrice: itemForm.baseRatePrice,
                      baseRateMrp: itemForm.baseRateMrp || itemForm.baseRatePrice,
                      price: itemForm.baseRatePrice,
                      discountPrice: itemForm.baseRatePrice,
                      stock: 10,
                      imageUrl: '',
                      visible: true,
                    };
                    const samples: Array<[number, 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'pack']> =
                      itemForm.baseRateUnit.includes('L') || itemForm.baseRateUnit.includes('ml')
                        ? [
                            [0.5, 'L'],
                            [750, 'ml'],
                            [1.5, 'L'],
                            [2.5, 'L'],
                          ]
                        : itemForm.baseRateUnit.includes('pack')
                          ? [
                              [1, 'pack'],
                              [2, 'pack'],
                              [6, 'pack'],
                              [10, 'pack'],
                            ]
                          : itemForm.baseRateUnit.includes('pc')
                            ? [
                                [1, 'pcs'],
                                [6, 'pcs'],
                                [10, 'pcs'],
                                [30, 'pcs'],
                                [100, 'pcs'],
                              ]
                            : [
                                [0.5, 'kg'],
                                [750, 'g'],
                                [1.5, 'kg'],
                                [2.5, 'kg'],
                              ];
                    return samples.map(([amt, u]) => {
                      const calc = calculateProportionalPrice(previewItem, amt, u);
                      return (
                        <span
                          key={calc.unitLabel}
                          className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 font-bold text-emerald-900"
                        >
                          {calc.unitLabel} = ₹{calc.salePrice}
                        </span>
                      );
                    });
                  })()}
                </div>
              )}
            </div>

            {/* Weight / Count / Pack Variants */}
            <div className="bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-1.5">
                <p className="font-extrabold text-[11.5px] text-emerald-950">
                  ⚖️ Quick Preset Weight / Piece Pills (500g, 1kg, 1 pc, 6 pcs, 10 pcs, 30 pcs)
                </p>
                <div className="flex flex-wrap gap-1">
                  {[
                    '250g',
                    '500g',
                    '1kg',
                    '2kg',
                    '5kg',
                    '10kg',
                    '500ml',
                    '1L',
                    '1 pc',
                    '6 pcs',
                    '10 pcs',
                    '30 pcs',
                  ].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setNewVariantLabel(preset)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                        newVariantLabel === preset
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {itemForm.unitOptions.map(u => (
                  <span
                    key={u.label}
                    className="inline-flex items-center gap-1 bg-white border border-emerald-300 px-2 py-0.5 rounded-lg text-[11px] font-bold text-emerald-900"
                  >
                    <span>
                      {u.label} = ₹{u.discountPrice}
                      {u.price > u.discountPrice ? ` (MRP ₹${u.price})` : ''}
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
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <input
                  type="text"
                  placeholder="Weight / Count (e.g. 1 pc, 5kg)"
                  value={newVariantLabel}
                  onChange={e => setNewVariantLabel(e.target.value)}
                  className="p-1.5 rounded-lg border bg-white font-bold"
                />
                <input
                  type="number"
                  placeholder="Selling Price ₹"
                  value={newVariantPrice}
                  onChange={e => setNewVariantPrice(e.target.value)}
                  className="p-1.5 rounded-lg border bg-white font-bold text-emerald-700"
                />
                <input
                  type="number"
                  placeholder="MRP ₹ (Optional)"
                  value={newVariantMrp}
                  onChange={e => setNewVariantMrp(e.target.value)}
                  className="p-1.5 rounded-lg border bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddVariantOption}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg px-2.5 py-1.5 cursor-pointer"
                >
                  + Add Pill
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">
                  Stock Availability
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setItemForm(prev => ({
                        ...prev,
                        stock: prev.stock > 0 ? 0 : 25,
                      }))
                    }
                    className={`flex-1 h-9 px-2.5 rounded-lg font-extrabold text-[11px] border transition cursor-pointer ${
                      itemForm.stock > 0
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                        : 'bg-rose-50 border-rose-300 text-rose-700'
                    }`}
                  >
                    {itemForm.stock > 0 ? '✓ In Stock' : '✕ Out of Stock'}
                  </button>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.stock}
                    onChange={e =>
                      setItemForm(prev => ({ ...prev, stock: Number(e.target.value || 0) }))
                    }
                    title="Available stock units"
                    className="w-16 h-9 p-1.5 rounded-lg border bg-gray-50 font-bold text-center"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">Delivery Speed Badge</label>
                <input
                  type="text"
                  value={itemForm.deliveryEta}
                  onChange={e => setItemForm(prev => ({ ...prev, deliveryEta: e.target.value }))}
                  placeholder="30–45 Mins Local Delivery"
                  className="w-full h-9 px-2 rounded-lg border bg-gray-50"
                />
              </div>
              <div>
                <label className="block font-bold text-[11px] text-gray-700 mb-0.5">
                  Image URL or Photo Upload
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={itemForm.imageUrl}
                    onChange={e => setItemForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="Auto category photo if blank"
                    className="flex-1 h-9 px-2 rounded-lg border bg-gray-50 min-w-0"
                  />
                  <label className="px-2.5 h-9 rounded-lg bg-slate-900 text-white font-bold cursor-pointer flex items-center shrink-0">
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

            {/* Required District / Hub ID Selector */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-extrabold text-[11px] text-emerald-950">
                    📍 District / Hub ID Availability *
                  </p>
                  <p className="text-[10px] text-emerald-800/80">
                    Choose &ldquo;All Districts&rdquo; or pick specific Kerala District Hub IDs where this product is sold.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setItemForm(prev => ({ ...prev, hubIds: ['ALL'] }))}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black border cursor-pointer transition ${
                    itemForm.hubIds.includes('ALL')
                      ? 'bg-slate-900 text-amber-300 border-slate-900'
                      : 'bg-white text-slate-700 border-gray-300 hover:border-slate-500'
                  }`}
                >
                  {itemForm.hubIds.includes('ALL') ? '✓ All Districts (ALL)' : 'All Districts (ALL)'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {effectiveHubs.map(hub => {
                  const selected =
                    !itemForm.hubIds.includes('ALL') && itemForm.hubIds.includes(hub.id);
                  return (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() =>
                        setItemForm(prev => {
                          const current = prev.hubIds.includes('ALL') ? [] : [...prev.hubIds];
                          const next = current.includes(hub.id)
                            ? current.filter(id => id !== hub.id)
                            : [...current, hub.id];
                          return { ...prev, hubIds: next };
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        selected
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-emerald-400'
                      }`}
                    >
                      <span className="font-mono font-black">{hub.id}</span> · {hub.name}
                    </button>
                  );
                })}
              </div>
              {itemForm.hubIds.length === 0 && (
                <p className="text-[10.5px] font-bold text-rose-700">
                  Please select &ldquo;All Districts&rdquo; or at least one district ID.
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingItem}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-4 py-2 rounded-xl shadow-xs cursor-pointer"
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
                  className="bg-gray-100 text-gray-700 font-bold px-3 py-2 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {/* Search + Category Filter + List */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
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
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer ${
                    categoryFilter === c.id
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-white text-gray-700 border-gray-200'
                  }`}
                >
                  {c.title}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={catalogSearch}
              onChange={e => setCatalogSearch(e.target.value)}
              placeholder="Search items..."
              className="h-8 px-2.5 rounded-lg border border-gray-200 bg-white text-xs font-medium outline-none focus:ring-2 focus:ring-emerald-500 sm:w-56"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredItems.map(item => {
              const inStock = Number(item.stock ?? 0) > 0;
              return (
                <div
                  key={item.id}
                  className={`bg-white rounded-xl border p-2.5 flex gap-2.5 items-start ${
                    inStock ? 'border-gray-200' : 'border-rose-200 bg-rose-50/30'
                  }`}
                >
                  <img
                    src={item.imageUrl || getGroceryCategoryImage(item.category)}
                    alt={item.name}
                    className="w-12 h-12 rounded-lg object-cover shrink-0 border"
                  />
                  <div className="flex-1 min-w-0 space-y-0.5 text-[11px]">
                    <p className="font-extrabold text-xs text-gray-900 truncate">{item.name}</p>
                    {item.malayalamName && (
                      <p className="text-[10.5px] font-semibold text-gray-500 truncate">
                        {item.malayalamName}
                      </p>
                    )}
                    <p className="text-[10.5px] text-emerald-700 font-bold truncate">
                      {item.category} ·{' '}
                      <span className="text-slate-700">
                        Base: ₹{getItemBaseRate(item).salePrice} / {getItemBaseRate(item).unitLabel}
                      </span>
                    </p>
                    <p className="text-[10.5px] text-gray-600 tabular-nums line-clamp-1">
                      {(item.unitOptions && item.unitOptions.length > 0
                        ? item.unitOptions
                        : [{ label: item.unit, price: item.price, discountPrice: item.discountPrice }]
                      )
                        .map(u => `${u.label}: ₹${u.discountPrice || u.price}`)
                        .join(' · ')}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {normalizeGroceryHubIds(item.hubIds).map(hid => (
                        <span
                          key={hid}
                          className={`inline-block font-mono text-[9.5px] font-black px-1.5 py-0.5 rounded ${
                            hid === 'ALL'
                              ? 'bg-slate-800 text-amber-300'
                              : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                          }`}
                        >
                          {hid === 'ALL' ? 'ALL DISTRICTS' : hid}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 pt-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleToggleItemStock(item)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
                          inStock
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {inStock ? `IN (${item.stock})` : 'OUT'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleItemVisible(item)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold cursor-pointer ${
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
                          const base = getItemBaseRate(item);
                          setEditingItemId(item.id);
                          setItemForm({
                            name: item.name,
                            malayalamName: item.malayalamName || '',
                            category: item.category,
                            description: item.description || '',
                            unit: item.unit,
                            baseRateUnit: base.unitLabel,
                            baseRatePrice: base.salePrice,
                            baseRateMrp: base.mrpPrice,
                            price: item.price,
                            discountPrice: item.discountPrice,
                            stock: item.stock,
                            deliveryEta: item.deliveryEta || '30–45 Mins Local Delivery',
                            imageUrl: item.imageUrl || '',
                            visible: item.visible !== false,
                            hubIds: normalizeGroceryHubIds(item.hubIds),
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
                          catalogFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px] cursor-pointer"
                      >
                        ✏️ Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGroceryItem(item)}
                        className="px-1.5 py-0.5 rounded bg-red-50 text-red-600 font-bold text-[10px] cursor-pointer"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUBVIEW: DELIVERY CHARGE SETTINGS */}
      {subView === 'delivery' && (
        <form
          onSubmit={handleSaveDeliverySettings}
          className="bg-white p-3.5 rounded-xl shadow-xs border border-emerald-200 space-y-3 text-xs"
        >
          <div className="border-b pb-2">
            <h3 className="font-extrabold text-xs sm:text-sm text-gray-900 flex items-center gap-1.5">
              <span>🚚</span> Grocery Delivery Charge Settings
            </h3>
            <p className="text-[11px] text-gray-600 mt-0.5">
              Choose how delivery charges are calculated for customer grocery orders.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setDeliveryMode('free')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer space-y-1 ${
                deliveryMode === 'free'
                  ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30'
                  : 'border-gray-200 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-gray-900">1) Free Delivery</span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-black text-[10px]">
                  ₹0
                </span>
              </div>
              <p className="text-[10.5px] text-gray-600">
                Free doorstep delivery regardless of order amount.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode('fixed')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer space-y-1 ${
                deliveryMode === 'fixed'
                  ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30'
                  : 'border-gray-200 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-gray-900">2) Fixed Charge</span>
                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-black text-[10px]">
                  Flat ₹ Fee
                </span>
              </div>
              <p className="text-[10.5px] text-gray-600">
                Charge a flat local delivery fee (e.g. ₹20 or ₹30).
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeliveryMode('min_order')}
              className={`p-3 rounded-xl border text-left transition cursor-pointer space-y-1 ${
                deliveryMode === 'min_order'
                  ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30'
                  : 'border-gray-200 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-gray-900">3) Free Above Min</span>
                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 font-black text-[10px]">
                  Threshold ₹
                </span>
              </div>
              <p className="text-[10.5px] text-gray-600">
                Free above minimum order value (e.g. ₹300).
              </p>
            </button>
          </div>

          {deliveryMode !== 'free' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
              {deliveryMode === 'min_order' && (
                <div>
                  <label className="block font-extrabold text-[11px] text-gray-800 mb-0.5">
                    Min Order for FREE Delivery (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={freeMinOrderInput}
                    onChange={e => setFreeMinOrderInput(e.target.value)}
                    placeholder="e.g. 300"
                    className="w-full p-2 rounded-lg border bg-white font-black text-xs text-emerald-700 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="block font-extrabold text-[11px] text-gray-800 mb-0.5">
                  {deliveryMode === 'fixed'
                    ? 'Fixed Delivery Charge (₹)'
                    : 'Delivery Charge Below Min (₹)'}
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={deliveryFeeInput}
                  onChange={e => setDeliveryFeeInput(e.target.value)}
                  placeholder="e.g. 25"
                  className="w-full p-2 rounded-lg border bg-white font-black text-xs text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>
          )}

          {/* Live Customer Bill Preview */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 space-y-1.5">
            <p className="font-extrabold text-[11px] text-emerald-950">
              📋 Live Customer Bill Preview
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[150, 400].map(sampleSubtotal => {
                const preview = calculateGroceryDeliveryFee(sampleSubtotal, {
                  groceryDeliveryMode: deliveryMode,
                  groceryDeliveryFee: Number(deliveryFeeInput || 0),
                  groceryFreeDeliveryMinOrder: Number(freeMinOrderInput || 0),
                });
                return (
                  <div
                    key={sampleSubtotal}
                    className="bg-white rounded-lg p-2 border border-emerald-200 space-y-0.5 text-[11px] tabular-nums"
                  >
                    <div className="flex justify-between text-gray-600">
                      <span>Subtotal</span>
                      <span className="font-bold">₹{sampleSubtotal}</span>
                    </div>
                    <div className="flex justify-between text-gray-600">
                      <span>Delivery</span>
                      <span
                        className={`font-black ${
                          preview.deliveryFee === 0 ? 'text-emerald-600' : 'text-amber-700'
                        }`}
                      >
                        {preview.deliveryFee === 0 ? 'FREE' : `₹${preview.deliveryFee}`}
                      </span>
                    </div>
                    <div className="flex justify-between font-black text-gray-900 border-t pt-0.5">
                      <span>Total</span>
                      <span className="text-emerald-700">
                        ₹{sampleSubtotal + preview.deliveryFee}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={savingDelivery}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-4 py-2 rounded-xl shadow-xs cursor-pointer"
          >
            {savingDelivery ? 'Saving...' : '✓ Save Delivery Settings'}
          </button>
        </form>
      )}

      {/* SUBVIEW 3: GROCERY COMBO PACKAGES & VALUE BOXES */}
      {subView === 'packages' && (
        <ComboPackagesManager
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={requestConfirm}
        />
      )}

      {/* SUBVIEW 3B: LOCATIONS / HUBS & BRAND IDs (NO /delivery URL) */}
      {subView === 'hubs' && (
        <AdminDeliveryHubsManager
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={requestConfirm}
        />
      )}

      {/* SUBVIEW 4: DELIVERY PARTNER KYC APPROVALS (STRICT MANAGER GATE, NO /delivery URL) */}
      {subView === 'approvals' && (
        <AdminPartnerApprovals
          showToast={showToast}
          deliveryHubs={effectiveHubs}
        />
      )}

      {/* SUBVIEW 5: LOCAL DELIVERY BOYS */}
      {subView === 'riders' && (
        <div className="bg-white p-3.5 rounded-xl border border-gray-200 space-y-3 text-xs">
          <div>
            <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
              🧑‍🚀 Local Delivery Riders
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Add local delivery boys to assign 30–45 minute grocery orders.
            </p>
          </div>

          <form onSubmit={handleAddDeliveryBoy} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              placeholder="Rider Name"
              value={newRiderName}
              onChange={e => setNewRiderName(e.target.value)}
              className="p-2 rounded-lg border bg-gray-50"
            />
            <input
              type="tel"
              required
              placeholder="Mobile Number"
              value={newRiderPhone}
              onChange={e => setNewRiderPhone(e.target.value)}
              className="p-2 rounded-lg border bg-gray-50"
            />
            <input
              type="text"
              placeholder="Vehicle (e.g. Bike Express)"
              value={newRiderVehicle}
              onChange={e => setNewRiderVehicle(e.target.value)}
              className="p-2 rounded-lg border bg-gray-50"
            />
            <button
              type="submit"
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg px-3 py-2 cursor-pointer"
            >
              + Add Rider
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {deliveryBoys.map(rider => (
              <div
                key={rider.id}
                className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-extrabold text-xs text-gray-900 truncate">{rider.name}</p>
                  <p className="text-[10.5px] text-emerald-800 font-bold truncate">
                    📞 {rider.phone} · {rider.vehicle || 'Bike'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveDeliveryBoy(rider.id)}
                  className="px-2 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-[10px] cursor-pointer shrink-0"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBVIEW 6: DYNAMIC SWIPEABLE BANNER CARDS (no /delivery link exposed) */}
      {subView === 'cards' && (
        <DeliveryCardsManager
          paymentSettings={paymentSettings}
          savePaymentSettingsDirect={savePaymentSettingsDirect}
          showToast={showToast}
          requestConfirm={requestConfirm}
        />
      )}

      {/* Full-Size Grocery Bill & Customer Details Modal (2 Clear Separate Sections) */}
      {selectedBillOrder && (() => {
        const orderKey = String(selectedBillOrder.orderId || selectedBillOrder.id);
        const isCod = selectedBillOrder.paymentMethod === 'COD';
        const paymentLabel = isCod
          ? selectedBillOrder.paymentStatus || 'COD Pending'
          : selectedBillOrder.paymentStatus || 'Paid';
        const dateText = selectedBillOrder.createdAt?.seconds
          ? new Date(selectedBillOrder.createdAt.seconds * 1000).toLocaleString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : selectedBillOrder.createdAt
            ? new Date(selectedBillOrder.createdAt).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : undefined;
        const billItems = parseGrocerySummaryToBillItems(
          selectedBillOrder.groceryItemsSummary,
          selectedBillOrder.productName,
          Number(selectedBillOrder.productPrice || selectedBillOrder.price || 0),
          Number(selectedBillOrder.quantity || 1)
        );
        const billSubtotal =
          typeof selectedBillOrder.productPrice === 'number' && selectedBillOrder.productPrice > 0
            ? selectedBillOrder.productPrice
            : undefined;
        const billDelivery =
          typeof selectedBillOrder.deliveryCharge === 'number'
            ? selectedBillOrder.deliveryCharge
            : 0;
        const billTotal = Number(selectedBillOrder.price || selectedBillOrder.productPrice || 0);

        return (
          <div className="print-label-modal fixed inset-0 bg-black/65 backdrop-blur-xs z-[220] flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
            <div className="print-label-card bg-white text-slate-900 w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="print:hidden flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-display font-black text-sm sm:text-base text-slate-900">
                    Grocery Bill &amp; Customer Details
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-500">
                    Order #{orderKey}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedBillOrder(null)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Section 1: Pure Grocery Cash-Memo Bill */}
              <div className="space-y-1.5">
                <p className="print:hidden text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500">
                  Section 1 · Official Grocery Bill (Items &amp; Total)
                </p>
                <GroceryBillReceipt
                  storeName="AMAL DAILY MART"
                  billNumber={orderKey}
                  dateText={dateText}
                  paymentLabel={paymentLabel}
                  paymentRef={selectedBillOrder.payment_id || undefined}
                  items={billItems}
                  subtotal={billSubtotal}
                  deliveryCharge={billDelivery}
                  deliveryDistanceKm={
                    typeof selectedBillOrder.deliveryDistanceKm === 'number' &&
                    selectedBillOrder.deliveryDistanceKm > 0
                      ? selectedBillOrder.deliveryDistanceKm
                      : undefined
                  }
                  grandTotal={billTotal}
                />
              </div>

              {/* Section 2: Separate Customer Details & Delivery Address */}
              <div className="print:hidden bg-sky-50 border border-sky-200 rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-sky-800">
                    Section 2 · Customer Details &amp; Delivery Address
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const text = buildGroceryCustomerDetailsText({
                        billNumber: orderKey,
                        customerName: selectedBillOrder.customerName || 'Customer',
                        phoneNumber: selectedBillOrder.phoneNumber || '',
                        address: selectedBillOrder.address || '',
                        pincode: selectedBillOrder.pincode || '',
                        paymentLabel,
                        grandTotal: billTotal,
                        riderName: selectedBillOrder.deliveryPartnerName || '',
                        riderPhone: selectedBillOrder.deliveryPartnerPhone || '',
                      });
                      navigator.clipboard?.writeText(text).then(
                        () => showToast(`Copied details for #${orderKey}!`),
                        () => showToast('Could not copy to clipboard', 'error')
                      );
                    }}
                    className="text-[11px] font-extrabold text-sky-700 hover:underline cursor-pointer"
                  >
                    📋 Copy Details
                  </button>
                </div>
                <p className="font-extrabold text-slate-900 text-sm">
                  {selectedBillOrder.customerName || 'Customer'}
                </p>
                {selectedBillOrder.phoneNumber && (
                  <p className="font-mono font-bold text-slate-800">
                    <a
                      href={`tel:${selectedBillOrder.phoneNumber}`}
                      className="text-sky-700 hover:underline"
                    >
                      📞 {selectedBillOrder.phoneNumber}
                    </a>
                  </p>
                )}
                <p className="text-slate-700 leading-relaxed break-words">
                  📍 {selectedBillOrder.address || 'Address not provided'}
                  {selectedBillOrder.pincode ? ` — ${selectedBillOrder.pincode}` : ''}
                </p>
                {selectedBillOrder.deliveryPartnerName && (
                  <p className="pt-1.5 border-t border-sky-200 text-emerald-800 font-bold">
                    🛵 Rider: {selectedBillOrder.deliveryPartnerName}
                    {selectedBillOrder.deliveryPartnerPhone
                      ? ` (${selectedBillOrder.deliveryPartnerPhone})`
                      : ''}
                  </p>
                )}
              </div>

              {/* Action Buttons */}
              <div className="print:hidden grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    downloadGroceryBillPng({
                      storeName: 'AMAL DAILY MART',
                      billNumber: orderKey,
                      dateText,
                      paymentLabel,
                      paymentRef: selectedBillOrder.payment_id || undefined,
                      items: billItems,
                      subtotal: billSubtotal,
                      deliveryCharge: billDelivery,
                      grandTotal: billTotal,
                    });
                    showToast(`Bill #${orderKey} downloaded!`);
                  }}
                  className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs cursor-pointer"
                >
                  ⬇ Download Bill PNG
                </button>
                <button
                  type="button"
                  onClick={() => {
                    downloadGroceryCustomerSlipPng({
                      storeName: 'AMAL DAILY MART',
                      billNumber: orderKey,
                      dateText,
                      customerName: selectedBillOrder.customerName || 'Customer',
                      phoneNumber: selectedBillOrder.phoneNumber || '',
                      address: selectedBillOrder.address || '',
                      pincode: selectedBillOrder.pincode || '',
                      paymentLabel,
                      grandTotal: billTotal,
                      riderName: selectedBillOrder.deliveryPartnerName || '',
                      riderPhone: selectedBillOrder.deliveryPartnerPhone || '',
                      itemsCount: billItems.length,
                    });
                    showToast(`Customer details slip #${orderKey} downloaded!`);
                  }}
                  className="h-10 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs cursor-pointer"
                >
                  ⬇ Address Slip PNG
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs cursor-pointer"
                >
                  🖨 Print / PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
