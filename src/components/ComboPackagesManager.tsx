import { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  mapGroceryItemFromDb,
  mapGroceryPackageFromDb,
  mapGroceryPackageToDb,
  uploadDataUrlToStorage,
} from '../firebase';
import {
  STARTER_GROCERY_PACKAGES,
  formatPackItemsToList,
  getDeletedGroceryPackageIds,
  getGroceryCategoryImage,
  getLocalGroceryItems,
  getLocalGroceryPackages,
  getPackagePackItems,
  mergeRemoteGroceryItems,
  mergeRemoteGroceryPackages,
  saveLocalGroceryPackages,
  syncDeletedGroceryPackageIds,
  type GroceryItem,
  type GroceryPackItem,
  type GroceryPackage,
} from '../utils/groceryStore';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
  type StorePaymentSettings,
} from '../utils/storeSync';

interface ComboPackagesManagerProps {
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings: StorePaymentSettings,
    successMsg?: string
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

const WEIGHT_PRESETS = [
  '250 g',
  '500 g',
  '1 kg',
  '2 kg',
  '5 kg',
  '10 kg',
  '500 ml',
  '1 L',
  '1 Packet',
  '2 Packets',
];

const DEFAULT_PACK_DRAFT = {
  title: '',
  malayalamTitle: '',
  originalPrice: 850,
  price: 649,
  badge: 'SUPER SAVER',
  imageUrl: '',
  stock: 25,
  visible: true,
};

export default function ComboPackagesManager({
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
  requestConfirm,
}: ComboPackagesManagerProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [groceryPackages, setGroceryPackages] = useState<GroceryPackage[]>(() =>
    getLocalGroceryPackages()
  );
  const [catalogSuggestions, setCatalogSuggestions] = useState<GroceryItem[]>(() =>
    getLocalGroceryItems()
  );

  const [editingPkgId, setEditingPkgId] = useState<string | null>(null);
  const [savingPkg, setSavingPkg] = useState(false);
  const [uploadingPkgPhoto, setUploadingPkgPhoto] = useState(false);
  const [pkgForm, setPkgForm] = useState(DEFAULT_PACK_DRAFT);
  const [packItems, setPackItems] = useState<GroceryPackItem[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemWeight, setNewItemWeight] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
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

    const unsubItems = onSnapshot(
      collection(db, 'grocery_items'),
      snap => {
        if (!snap.empty) {
          const remote = snap.docs.map(d => mapGroceryItemFromDb(d.data(), d.id));
          setCatalogSuggestions(mergeRemoteGroceryItems(remote));
        }
      },
      () => {
        // keep local suggestions
      }
    );

    return () => {
      unsubPackages();
      unsubItems();
    };
  }, []);

  const resetPkgForm = () => {
    setEditingPkgId(null);
    setPkgForm(DEFAULT_PACK_DRAFT);
    setPackItems([]);
    setNewItemName('');
    setNewItemWeight('');
  };

  const handleAddItemToPack = () => {
    const cleanName = newItemName.trim();
    const cleanWeight = newItemWeight.trim();
    if (!cleanName) {
      showToast('Enter item name (e.g. Matta Rice / മട്ട അരി).', 'error');
      return;
    }
    setPackItems(prev => [...prev, { name: cleanName, weight: cleanWeight || '1 Pack' }]);
    setNewItemName('');
    setNewItemWeight('');
  };

  const handleUpdatePackItem = (idx: number, field: 'name' | 'weight', value: string) => {
    setPackItems(prev => prev.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  };

  const handleRemovePackItem = (idx: number) => {
    setPackItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handlePkgPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPkgPhoto(true);
    try {
      const compressed = await compressImageToTargetKB(file, 60);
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
      showToast('Please enter a Combo Pack title.', 'error');
      return;
    }

    const pendingTypedItem = newItemName.trim()
      ? [{ name: newItemName.trim(), weight: newItemWeight.trim() || '1 Pack' }]
      : [];
    const finalPackItems = [...packItems, ...pendingTypedItem]
      .filter(it => it.name.trim())
      .map(it => ({ name: it.name.trim(), weight: it.weight.trim() }));

    if (finalPackItems.length === 0) {
      showToast('Add at least 1 item (with weight/quantity) to this combo pack.', 'error');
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
      packItems: finalPackItems,
      itemsList: formatPackItemsToList(finalPackItems),
      originalPrice,
      price,
      packagePrice: price,
      discountPercent: autoDiscount,
      badge: pkgForm.badge.trim() || 'SUPER SAVER',
      imageUrl: pkgForm.imageUrl.trim() || getGroceryCategoryImage('Rice, Grains & Staples'),
      stock: Math.max(0, Number(pkgForm.stock ?? 25)),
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
          ? `✓ Updated Combo Pack "${cleanPkg.title}"!`
          : `✓ Created Combo Pack "${cleanPkg.title}"!`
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
      showToast(
        updated.visible
          ? `✓ "${pkg.title}" is now SHOWN in customer store`
          : `🚫 "${pkg.title}" is now HIDDEN`
      );
    } catch {
      // ignore offline
    }
  };

  const executeDeletePackage = async (pkg: GroceryPackage) => {
    const nextDeleted = syncDeletedGroceryPackageIds([
      ...getDeletedGroceryPackageIds(),
      pkg.id,
    ]);
    const nextList = groceryPackages.filter(p => p.id !== pkg.id);
    setGroceryPackages(saveLocalGroceryPackages(nextList));
    setPendingDeleteId(null);
    if (editingPkgId === pkg.id) {
      resetPkgForm();
    }
    try {
      await deleteDoc(doc(db, 'grocery_packages', pkg.id));
      await savePaymentSettingsDirect({
        ...paymentSettings,
        deletedGroceryPackageIds: nextDeleted,
      });
    } catch {
      // ignore offline
    }
    showToast(`✓ Deleted Combo Pack "${pkg.title}".`);
  };

  const handleDeleteGroceryPackage = (pkg: GroceryPackage) => {
    if (requestConfirm) {
      requestConfirm({
        title: 'Delete Combo Pack?',
        message: `Remove "${pkg.title}" from Amal Daily Mart Combo Packs?`,
        confirmLabel: '🗑️ Delete Pack',
        danger: true,
        onConfirm: () => executeDeletePackage(pkg),
      });
      return;
    }
    setPendingDeleteId(pkg.id);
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
      await savePaymentSettingsDirect({
        ...paymentSettings,
        deletedGroceryPackageIds: [],
      });
      showToast(`✓ Synced ${all.length} Combo Packs to Firestore!`);
    } catch {
      showToast('✓ Starter Combo Packs loaded locally.');
    } finally {
      setSavingPkg(false);
    }
  };

  const startEditingPackage = (pkg: GroceryPackage) => {
    setEditingPkgId(pkg.id);
    setPkgForm({
      title: pkg.title,
      malayalamTitle: pkg.malayalamTitle || '',
      originalPrice: pkg.originalPrice,
      price: pkg.price,
      badge: pkg.badge || 'SUPER SAVER',
      imageUrl: pkg.imageUrl || '',
      stock: pkg.stock ?? 25,
      visible: pkg.visible !== false,
    });
    setPackItems(getPackagePackItems(pkg));
    setNewItemName('');
    setNewItemWeight('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="space-y-5">
      <datalist id="combo-grocery-item-suggestions">
        {catalogSuggestions.map(it => (
          <option
            key={it.id}
            value={it.malayalamName ? `${it.name.split('(')[0].trim()} / ${it.malayalamName}` : it.name}
          />
        ))}
      </datalist>

      {/* Add / Edit Combo Pack Form */}
      <form
        ref={formRef}
        onSubmit={handleSaveGroceryPackage}
        className="bg-white p-5 rounded-2xl shadow-sm border border-emerald-200 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between flex-wrap gap-2 border-b pb-3">
          <div>
            <h3 className="font-extrabold text-sm text-gray-900">
              {editingPkgId
                ? '✏️ Edit Combo Pack'
                : '➕ Create New Combo Pack (Unlimited Packs & Custom Items)'}
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Build supermarket combo boxes with custom items and exact weights. Every pack appears immediately in Amal Daily Mart.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSyncStarterPackages}
            disabled={savingPkg}
            className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-extrabold cursor-pointer"
          >
            🔄 Restore Starter 4 Packs
          </button>
        </div>

        {/* Titles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-bold text-gray-700 mb-1">
              Combo Pack Title (English)
            </label>
            <input
              type="text"
              required
              value={pkgForm.title}
              onChange={e => setPkgForm(prev => ({ ...prev, title: e.target.value }))}
              placeholder="e.g. Weekly Family Grocery Pack"
              className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500 font-bold"
            />
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">
              Malayalam Title (മലയാളം പേര്)
            </label>
            <input
              type="text"
              value={pkgForm.malayalamTitle}
              onChange={e => setPkgForm(prev => ({ ...prev, malayalamTitle: e.target.value }))}
              placeholder="e.g. ആഴ്ചയിലെ കുടുംബ പലവ്യഞ്ജന കിറ്റ്"
              className="w-full p-2.5 rounded-xl border bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {/* Pricing & Discount Badge */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block font-bold text-gray-700 mb-1">Original / MRP Price (₹)</label>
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
            <label className="block font-bold text-gray-700 mb-1">Pack Price (Final ₹)</label>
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
            <div className="h-10 px-3 rounded-xl border bg-emerald-50 text-emerald-800 font-black flex items-center tabular-nums">
              {pkgForm.originalPrice > pkgForm.price
                ? `${Math.round(((pkgForm.originalPrice - pkgForm.price) / pkgForm.originalPrice) * 100)}% OFF (Save ₹${pkgForm.originalPrice - pkgForm.price})`
                : 'No discount'}
            </div>
          </div>
          <div>
            <label className="block font-bold text-gray-700 mb-1">Discount / Offer Badge</label>
            <input
              type="text"
              value={pkgForm.badge}
              onChange={e => setPkgForm(prev => ({ ...prev, badge: e.target.value }))}
              placeholder="e.g. SUPER SAVER"
              className="w-full p-2.5 rounded-xl border bg-gray-50 font-bold"
            />
          </div>
        </div>

        {/* Dynamic "Add Item to Pack" Builder */}
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h4 className="font-extrabold text-sm text-emerald-950 flex items-center gap-1.5">
                <span>📦</span> Add Item to Pack ({packItems.length} items added)
              </h4>
              <p className="text-[11px] text-emerald-800">
                Add as many items as needed with each item&apos;s exact weight or quantity (e.g. Matta Rice + 5 kg, Sugar + 2 kg).
              </p>
            </div>
          </div>

          {/* Add New Item + Weight Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-6">
              <label className="block font-bold text-emerald-950 mb-1">
                Item Name (English / Malayalam)
              </label>
              <input
                type="text"
                list="combo-grocery-item-suggestions"
                value={newItemName}
                onChange={e => setNewItemName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddItemToPack();
                  }
                }}
                placeholder="e.g. Matta Rice / മട്ട അരി, Sugar / പഞ്ചസാര"
                className="w-full p-2.5 rounded-xl border border-emerald-300 bg-white font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block font-bold text-emerald-950 mb-1">
                Exact Weight / Quantity
              </label>
              <input
                type="text"
                value={newItemWeight}
                onChange={e => setNewItemWeight(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddItemToPack();
                  }
                }}
                placeholder="e.g. 5 kg, 500 g, 1 L, 2 Packets"
                className="w-full p-2.5 rounded-xl border border-emerald-300 bg-white font-bold text-emerald-800 outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="button"
                onClick={handleAddItemToPack}
                className="w-full h-10 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl px-3 cursor-pointer shadow-2xs"
              >
                + Add Item
              </button>
            </div>
          </div>

          {/* Quick Weight Preset Chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10.5px] font-bold text-emerald-900">Quick Weights:</span>
            {WEIGHT_PRESETS.map(preset => (
              <button
                key={preset}
                type="button"
                onClick={() => setNewItemWeight(preset)}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer transition ${
                  newItemWeight === preset
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Added Items Editable List */}
          {packItems.length > 0 ? (
            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-black uppercase tracking-wider text-emerald-900">
                Included Inside This Pack ({packItems.length}):
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {packItems.map((it, idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-emerald-200 rounded-xl p-2 flex items-center gap-2 shadow-2xs"
                  >
                    <span className="w-5 h-5 rounded-md bg-emerald-100 text-emerald-800 font-black text-[10px] flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={it.name}
                      onChange={e => handleUpdatePackItem(idx, 'name', e.target.value)}
                      placeholder="Item name"
                      className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-gray-200 font-bold text-gray-900 text-xs"
                    />
                    <input
                      type="text"
                      value={it.weight}
                      onChange={e => handleUpdatePackItem(idx, 'weight', e.target.value)}
                      placeholder="Weight"
                      className="w-24 px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50/50 font-extrabold text-emerald-800 text-xs text-center"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemovePackItem(idx)}
                      title="Remove item"
                      className="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 font-black cursor-pointer shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white/80 border border-dashed border-emerald-300 rounded-xl p-3 text-center text-[11px] text-emerald-800 font-semibold">
              No items added to this pack yet. Type an item name &amp; weight above and click <b>+ Add Item</b>.
            </div>
          )}
        </div>

        {/* Image + Stock */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-bold text-gray-700 mb-1">
              Package Image URL or 📷 Upload
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={pkgForm.imageUrl}
                onChange={e => setPkgForm(prev => ({ ...prev, imageUrl: e.target.value }))}
                placeholder="Auto grocery pack photo if blank"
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
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-5 py-2.5 rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
          >
            {savingPkg
              ? 'Saving Combo Pack...'
              : editingPkgId
                ? '✓ Save Combo Pack Changes'
                : '➕ Save & Publish Combo Pack'}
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

      {/* Active Combo Packages List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h4 className="font-extrabold text-sm text-gray-900">
            🎁 Active Combo Packs ({groceryPackages.length} Packs Saved)
          </h4>
          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
            {groceryPackages.filter(p => p.visible !== false).length} Shown to Customers
          </span>
        </div>

        {groceryPackages.length === 0 ? (
          <div className="bg-white p-8 rounded-2xl border border-gray-200 text-center space-y-2">
            <p className="text-3xl">🎁</p>
            <p className="font-extrabold text-sm text-gray-800">No Combo Packs Created Yet</p>
            <p className="text-xs text-gray-500">
              Use the form above to add unlimited custom combo packs or click &quot;Restore Starter 4 Packs&quot;.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {groceryPackages.map(pkg => {
              const discount =
                pkg.originalPrice > pkg.price
                  ? Math.round(((pkg.originalPrice - pkg.price) / pkg.originalPrice) * 100)
                  : pkg.discountPercent || 0;
              const items = getPackagePackItems(pkg);
              const isConfirmingDelete = pendingDeleteId === pkg.id;

              return (
                <div
                  key={pkg.id}
                  className="bg-white rounded-2xl border border-emerald-200 p-4 space-y-3 shadow-xs flex flex-col justify-between"
                >
                  <div className="space-y-3">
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

                    {items.length > 0 && (
                      <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 space-y-1.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-900">
                          Included Inside ({items.length}):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {items.map((it, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 text-[10.5px] font-semibold bg-white text-gray-800 px-2 py-0.5 rounded-md border border-emerald-200"
                            >
                              <span>✓ {it.name}</span>
                              {it.weight && (
                                <span className="font-black text-emerald-700">({it.weight})</span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100 flex-wrap">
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
                        onClick={() => startEditingPackage(pkg)}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold text-xs cursor-pointer"
                      >
                        ✏️ Edit
                      </button>
                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => executeDeletePackage(pkg)}
                            className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold text-xs cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-gray-100 text-gray-700 font-bold text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeleteGroceryPackage(pkg)}
                          className="px-2.5 py-1 rounded-lg bg-red-50 text-red-600 font-bold text-xs cursor-pointer"
                        >
                          🗑️ Delete
                        </button>
                      )}
                    </div>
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
