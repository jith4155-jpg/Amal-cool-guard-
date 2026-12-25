import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  isValidFirestoreDocId,
  mapCategoryFromDb,
  mapCategoryToDb,
  mapProductFromDb,
  mapProductToDb,
  uploadDataUrlToStorage,
} from '../firebase';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
} from '../utils/storeSync';
import {
  getCategoryAutoImage,
  slugifyCategoryId,
  type CategoryItem,
} from '../utils/categoryArt';
import {
  DRESS_UPLOADER_SESSION_KEY,
  formatUploaderId,
  getUploaderIdParts,
  isValidUploaderRefKey,
  makeUploaderCodeRefId,
  makeUploaderPhoneRefId,
  nextUploaderSeriesAndCounter,
  normalizeUploaderId,
  normalizeUploaderPhone,
  resolveUploaderRefId,
  sanitizeUploaderRef,
  type DressUploaderRecord,
  type DressUploaderRef,
} from '../utils/dressUploaderTypes';
import type { Product } from '../data/mockProducts';

const DEFAULT_DRESS_CATEGORIES = [
  "Women's Wear",
  'Saree',
  'Kurti',
  'Churidar',
  "Men's Wear",
  'Kids Wear',
  'T-Shirt',
  'Shirt',
  'Coats',
];

const DRESS_SIZE_OPTIONS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free Size'];

const DRESS_CATEGORY_REGEX =
  /women|saree|kurti|churidar|men|kids|t-?shirt|shirt|coat|dress|frock|top|lehenga|salwar|jeans|pant|blouse|nighty|wear|apparel|cloth|fashion/i;

const MAX_PHOTOS = 10;

export default function DressUploadPortal() {
  const formTopRef = useRef<HTMLDivElement | null>(null);
  const [lang, setLang] = useState<'en' | 'ml'>('en');
  const isMl = lang === 'ml';

  // Uploader Auth & Approval Gate state
  const [activeRefKey, setActiveRefKey] = useState<string>(() => {
    try {
      const raw = (localStorage.getItem(DRESS_UPLOADER_SESSION_KEY) || '').trim();
      if (isValidUploaderRefKey(raw) && isValidFirestoreDocId(raw)) {
        return raw;
      }
      if (raw) {
        localStorage.removeItem(DRESS_UPLOADER_SESSION_KEY);
      }
      return '';
    } catch {
      return '';
    }
  });
  const [activeUploader, setActiveUploader] = useState<DressUploaderRef | null>(null);
  const [checkingSession, setCheckingSession] = useState<boolean>(() => {
    try {
      const raw = (localStorage.getItem(DRESS_UPLOADER_SESSION_KEY) || '').trim();
      return Boolean(isValidUploaderRefKey(raw) && isValidFirestoreDocId(raw));
    } catch {
      return false;
    }
  });
  const [portalError, setPortalError] = useState<string>('');
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loginInput, setLoginInput] = useState('');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);

  // Studio state (strictly isolated to the approved uploaderId)
  const [activeTab, setActiveTab] = useState<'upload' | 'list'>('upload');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>("Women's Wear");
  const [selectedSizes, setSelectedSizes] = useState<string[]>(['M', 'L', 'XL']);
  const [sellingPrice, setSellingPrice] = useState('');
  const [mrpPrice, setMrpPrice] = useState('');
  const [colorText, setColorText] = useState('');
  const [fabricText, setFabricText] = useState('');
  const [description, setDescription] = useState('');
  const [inStock, setInStock] = useState(true);
  const [stockQty, setStockQty] = useState('10');

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<Product | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Dress Upload Studio';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const persistSessionKey = (refKey: string) => {
    try {
      if (refKey) {
        localStorage.setItem(DRESS_UPLOADER_SESSION_KEY, refKey);
      } else {
        localStorage.removeItem(DRESS_UPLOADER_SESSION_KEY);
      }
    } catch {
      // ignore storage errors
    }
    setActiveRefKey(refKey);
  };

  // Live listener on the uploader's exact lookup doc so Manager Approval unlocks instantly
  useEffect(() => {
    if (!activeRefKey) {
      setActiveUploader(null);
      setCheckingSession(false);
      setProducts([]);
      setPortalError('');
      return;
    }

    if (!isValidUploaderRefKey(activeRefKey) || !isValidFirestoreDocId(activeRefKey)) {
      persistSessionKey('');
      setActiveUploader(null);
      setCheckingSession(false);
      setProducts([]);
      setPortalError('');
      return;
    }

    setCheckingSession(true);
    setPortalError('');
    let unsub: (() => void) | undefined;
    try {
      unsub = onSnapshot(
        doc(db, 'dress_uploader_refs', activeRefKey),
        snap => {
          try {
            if (!snap.exists()) {
              persistSessionKey('');
              setActiveUploader(null);
              setProducts([]);
              setPortalError('');
              setAuthError(
                isMl
                  ? 'ഈ അക്കൗണ്ട് കണ്ടെത്താനായില്ല. വീണ്ടും ലോഗിൻ ചെയ്യുക.'
                  : 'Account not found. Please log in or register again.'
              );
            } else {
              const cleanRef = sanitizeUploaderRef(snap.data(), activeRefKey);
              if (!cleanRef) {
                persistSessionKey('');
                setActiveUploader(null);
                setProducts([]);
                setPortalError(
                  isMl
                    ? 'അക്കൗണ്ട് വിവരങ്ങൾ ശരിയല്ല. വീണ്ടും ലോഗിൻ ചെയ്യുക.'
                    : 'Your saved uploader profile data is incomplete. Please log in again.'
                );
              } else {
                setActiveUploader(cleanRef);
                setAuthError('');
                setPortalError('');
              }
            }
          } catch (mapErr: any) {
            setPortalError(
              mapErr?.message ||
                (isMl
                  ? 'അക്കൗണ്ട് വിവരങ്ങൾ വായിക്കാൻ കഴിഞ്ഞില്ല.'
                  : 'Could not read your uploader profile.')
            );
          } finally {
            setCheckingSession(false);
          }
        },
        err => {
          setCheckingSession(false);
          setPortalError(
            err?.message ||
              (isMl
                ? 'അക്കൗണ്ട് വിവരങ്ങൾ പരിശോധിക്കാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കുക.'
                : 'Could not verify your uploader account status. Please reload or log in again.')
          );
        }
      );
    } catch (initErr: any) {
      setCheckingSession(false);
      setPortalError(
        initErr?.message ||
          (isMl
            ? 'സെഷൻ പരിശോധിക്കാൻ കഴിഞ്ഞില്ല. വീണ്ടും ലോഗിൻ ചെയ്യുക.'
            : 'Unable to connect to your uploader session.')
      );
    }

    return () => {
      if (unsub) unsub();
    };
  }, [activeRefKey, retryNonce]);

  const activeUploaderId =
    activeUploader?.status === 'APPROVED'
      ? normalizeUploaderId(activeUploader.uploaderId)
      : '';

  // Attach strict per-uploader Firestore query ONLY once Manager approves this uploader
  useEffect(() => {
    if (!activeUploaderId) {
      setProducts([]);
      setLoadingList(false);
      return;
    }

    setLoadingList(true);
    let unsubProducts: (() => void) | undefined;
    let unsubCategories: (() => void) | undefined;

    try {
      unsubProducts = onSnapshot(
        query(
          collection(db, 'products'),
          where('uploaderId', '==', activeUploaderId),
          limit(120)
        ),
        snap => {
          try {
            const ownItems: Product[] = [];
            for (const d of snap.docs) {
              try {
                const mapped = mapProductFromDb(d.data() || {}, d.id);
                if (
                  mapped &&
                  mapped.id &&
                  mapped.uploaderId &&
                  normalizeUploaderId(mapped.uploaderId) === activeUploaderId
                ) {
                  ownItems.push(mapped);
                }
              } catch (docErr) {
                console.warn('Skipping malformed dress doc:', d.id, docErr);
              }
            }
            setProducts(ownItems);
          } catch (snapErr) {
            console.warn('DressUploadPortal products mapping warning:', snapErr);
            setProducts([]);
          } finally {
            setLoadingList(false);
          }
        },
        err => {
          console.warn('DressUploadPortal products sync warning:', err);
          setProducts([]);
          setLoadingList(false);
          setFeedback({
            type: 'error',
            text:
              err?.message ||
              (isMl
                ? 'ഡ്രസ്സുകളുടെ ലിസ്റ്റ് ലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല.'
                : 'Could not load your uploaded dresses right now. Please tap Reload / Retry.'),
          });
        }
      );

      unsubCategories = onSnapshot(
        query(collection(db, 'categories'), limit(60)),
        snap => {
          const nextCats: CategoryItem[] = [];
          for (const d of snap.docs) {
            try {
              const mapped = mapCategoryFromDb(d.data() || {}, d.id);
              if (mapped && mapped.name) nextCats.push(mapped);
            } catch {
              // ignore malformed category row
            }
          }
          setCategories(nextCats);
        },
        () => {
          // Keep built-in dress categories gracefully
        }
      );
    } catch (queryErr: any) {
      console.warn('DressUploadPortal query setup warning:', queryErr);
      setProducts([]);
      setLoadingList(false);
    }

    return () => {
      if (unsubProducts) unsubProducts();
      if (unsubCategories) unsubCategories();
    };
  }, [activeUploaderId, retryNonce]);

  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ text, type });
    window.setTimeout(() => {
      setFeedback(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const resetForm = () => {
    setEditingId(null);
    setPhotos([]);
    setTitle('');
    setCategory("Women's Wear");
    setSelectedSizes(['M', 'L', 'XL']);
    setSellingPrice('');
    setMrpPrice('');
    setColorText('');
    setFabricText('');
    setDescription('');
    setInStock(true);
    setStockQty('10');
  };

  const handleLogout = () => {
    persistSessionKey('');
    setActiveUploader(null);
    setProducts([]);
    setCategories([]);
    resetForm();
    setActiveTab('upload');
    setFeedback(null);
    setAuthError('');
    setPortalError('');
    setAuthBusy(false);
    setCopiedId(false);
  };

  const handleRetryPortal = () => {
    setPortalError('');
    setAuthError('');
    setRetryNonce(n => n + 1);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const refId = resolveUploaderRefId(loginInput);
    if (!refId) {
      setAuthError(
        isMl
          ? 'ശരിയായ 10-അക്ക മൊബൈൽ നമ്പർ അല്ലെങ്കിൽ Uploader ID Code നൽകുക.'
          : 'Please enter a valid 10-digit Mobile Number or Uploader ID Code (e.g. A01L0001).'
      );
      return;
    }

    setAuthBusy(true);
    try {
      const snap = await getDoc(doc(db, 'dress_uploader_refs', refId));
      if (!snap.exists()) {
        setAuthError(
          isMl
            ? 'ഈ നമ്പർ / ID കോഡ് രജിസ്റ്റർ ചെയ്തിട്ടില്ല. "പുതിയ രജിസ്ട്രേഷൻ" ഉപയോഗിക്കുക.'
            : 'No account found with this Mobile Number or ID Code. Please register as a new uploader.'
        );
        return;
      }
      persistSessionKey(refId);
      setLoginInput('');
    } catch {
      setAuthError(
        isMl
          ? 'ലോഗിൻ ചെയ്യാൻ കഴിഞ്ഞില്ല. ഇന്റർനെറ്റ് പരിശോധിക്കുക.'
          : 'Could not log in right now. Please check your connection and try again.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    const cleanName = regName.trim().slice(0, 120);
    const phone10 = normalizeUploaderPhone(regPhone);

    if (cleanName.length < 2) {
      setAuthError(
        isMl ? 'ദയവായി നിങ്ങളുടെ മുഴുവൻ പേര് നൽകുക.' : 'Please enter your full name.'
      );
      return;
    }
    if (phone10.length !== 10) {
      setAuthError(
        isMl
          ? 'ദയവായി ശരിയായ 10-അക്ക മൊബൈൽ നമ്പർ നൽകുക.'
          : 'Please enter a valid 10-digit mobile number.'
      );
      return;
    }

    setAuthBusy(true);
    const phoneRefKey = makeUploaderPhoneRefId(phone10);

    try {
      // If mobile number is already registered, route directly to their existing status / ID screen
      const existingPhoneSnap = await getDoc(doc(db, 'dress_uploader_refs', phoneRefKey));
      if (existingPhoneSnap.exists()) {
        persistSessionKey(phoneRefKey);
        setRegName('');
        setRegPhone('');
        return;
      }

      const { first, last, counterKey } = getUploaderIdParts(cleanName);
      const counterRef = doc(db, 'dress_uploader_counters', counterKey);
      const phoneRef = doc(db, 'dress_uploader_refs', phoneRefKey);

      await runTransaction(db, async tx => {
        // 1. All reads first
        const phoneSnap = await tx.get(phoneRef);
        if (phoneSnap.exists()) {
          return;
        }

        const counterSnap = await tx.get(counterRef);
        const prevSeries = counterSnap.exists() ? Number(counterSnap.data().series) : 1;
        const prevCounter = counterSnap.exists() ? Number(counterSnap.data().counter) : 0;
        const next = nextUploaderSeriesAndCounter(prevSeries, prevCounter);
        const generatedId = formatUploaderId(first, last, next.series, next.counter);

        const codeRef = doc(db, 'dress_uploader_refs', makeUploaderCodeRefId(generatedId));
        const codeSnap = await tx.get(codeRef);
        if (codeSnap.exists()) {
          throw new Error('ID collision detected. Please tap Register again.');
        }

        const nowIso = new Date().toISOString();
        const uploaderRecord: DressUploaderRecord = {
          uploaderId: generatedId,
          fullName: cleanName,
          phone: phone10,
          status: 'PENDING',
          rejectionReason: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        const refRecord: DressUploaderRef = {
          uploaderId: generatedId,
          fullName: cleanName,
          phone: phone10,
          status: 'PENDING',
          rejectionReason: '',
          updatedAt: nowIso,
        };

        // 2. Atomic writes
        tx.set(counterRef, {
          series: next.series,
          counter: next.counter,
          updatedAt: nowIso,
        });
        tx.set(doc(db, 'dress_uploaders', generatedId), uploaderRecord);
        tx.set(phoneRef, refRecord);
        tx.set(codeRef, refRecord);
      });

      persistSessionKey(phoneRefKey);
      setRegName('');
      setRegPhone('');
    } catch (err: any) {
      setAuthError(
        err?.message && /collision/i.test(err.message)
          ? err.message
          : isMl
            ? 'രജിസ്റ്റർ ചെയ്യാൻ കഴിഞ്ഞില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.'
            : 'Could not complete registration. Please check your connection and try again.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleResubmitForApproval = async () => {
    if (!activeUploader) return;
    const cleanId = normalizeUploaderId(activeUploader.uploaderId);
    if (!cleanId || !isValidFirestoreDocId(cleanId)) {
      setAuthError(
        isMl
          ? 'അക്കൗണ്ട് ID കണ്ടെത്താനായില്ല. വീണ്ടും ലോഗിൻ ചെയ്യുക.'
          : 'Uploader ID is missing or invalid. Please go back to login.'
      );
      return;
    }

    setResubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const cleanPhone = normalizeUploaderPhone(activeUploader.phone);
      const cleanFullName =
        String(activeUploader.fullName || 'Dress Uploader').trim() || 'Dress Uploader';
      const batch = writeBatch(db);

      batch.update(doc(db, 'dress_uploaders', cleanId), {
        status: 'PENDING',
        rejectionReason: '',
        updatedAt: nowIso,
      });

      const refPayload: DressUploaderRef = {
        uploaderId: cleanId,
        fullName: cleanFullName,
        phone: cleanPhone,
        status: 'PENDING',
        rejectionReason: '',
        updatedAt: nowIso,
      };
      if (cleanPhone.length === 10) {
        batch.set(doc(db, 'dress_uploader_refs', makeUploaderPhoneRefId(cleanPhone)), refPayload);
      }
      batch.set(doc(db, 'dress_uploader_refs', makeUploaderCodeRefId(cleanId)), refPayload);

      await batch.commit();
    } catch {
      setAuthError(
        isMl
          ? 'വീണ്ടും അയക്കാൻ കഴിഞ്ഞില്ല. ദയവായി വീണ്ടും ശ്രമിക്കുക.'
          : 'Could not re-submit right now. Please try again.'
      );
    } finally {
      setResubmitting(false);
    }
  };

  const handleCopyId = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  // Merge built-in dress categories with any existing apparel categories from DB
  const availableCategoryNames = useMemo(() => {
    const extraDressCats = categories
      .filter(c => c && c.name && DRESS_CATEGORY_REGEX.test(c.name))
      .map(c => c.name.trim());
    const combined = [...DEFAULT_DRESS_CATEGORIES, ...extraDressCats];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const name of combined) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(name);
      }
    }
    return result;
  }, [categories]);

  // Strict privacy filter: ONLY dresses uploaded by the logged-in activeUploaderId
  const uploadedDresses = useMemo(() => {
    if (!activeUploaderId || !Array.isArray(products) || products.length === 0) return [];
    return products
      .filter(
        p =>
          Boolean(
            p &&
              typeof p.id === 'string' &&
              p.id &&
              typeof p.uploaderId === 'string' &&
              p.uploaderId.trim() &&
              normalizeUploaderId(p.uploaderId) === activeUploaderId
          )
      )
      .slice()
      .sort((a, b) => {
        const aTs = Number(String(a.id || '').replace(/\D/g, '').slice(-13) || 0);
        const bTs = Number(String(b.id || '').replace(/\D/g, '').slice(-13) || 0);
        return bTs - aTs;
      });
  }, [products, activeUploaderId]);

  const parsedSale = Math.max(0, Number(sellingPrice) || 0);
  const parsedMrp = Math.max(0, Number(mrpPrice) || 0);
  const effectiveMrp = parsedMrp > 0 ? Math.max(parsedMrp, parsedSale) : parsedSale;
  const discountPercent =
    effectiveMrp > parsedSale && parsedSale > 0
      ? Math.round(((effectiveMrp - parsedSale) / effectiveMrp) * 100)
      : 0;
  const savingsAmount =
    effectiveMrp > parsedSale && parsedSale > 0 ? Math.round(effectiveMrp - parsedSale) : 0;

  const toggleSize = (size: string) => {
    setSelectedSizes(prev =>
      prev.includes(size) ? prev.filter(s => s !== size) : [...prev, size]
    );
  };

  const handlePhotoFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remainingSlots = Math.max(0, MAX_PHOTOS - photos.length);
    if (remainingSlots === 0) {
      showFeedback(
        isMl
          ? `പരമാവധി ${MAX_PHOTOS} ഫോട്ടോകൾ മാത്രമേ ചേർക്കാനാകൂ.`
          : `Maximum ${MAX_PHOTOS} photos allowed per dress.`,
        'error'
      );
      return;
    }

    const picked = Array.from(fileList).slice(0, remainingSlots);
    setUploadingPhotos(true);
    setFeedback(null);

    try {
      const addedUrls: string[] = [];
      for (const file of picked) {
        const compressed = await compressImageToTargetKB(file, 65);
        const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
        const storagePath = `dress_uploads/${activeUploaderId || 'staff'}/dress_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 7)}.${ext}`;
        const cloudUrl = await uploadDataUrlToStorage(compressed.dataUrl, storagePath);
        const finalUrl = cloudUrl || compressed.dataUrl;
        if (finalUrl.length <= 950000) {
          addedUrls.push(finalUrl);
        }
      }
      if (addedUrls.length > 0) {
        setPhotos(prev => [...prev, ...addedUrls].slice(0, MAX_PHOTOS));
        showFeedback(
          isMl
            ? `✓ ${addedUrls.length} ഫോട്ടോ ചേർത്തു!`
            : `✓ Added ${addedUrls.length} photo${addedUrls.length > 1 ? 's' : ''}!`
        );
      } else {
        showFeedback(
          isMl ? 'ഫോട്ടോ പ്രോസസ്സ് ചെയ്യാൻ കഴിഞ്ഞില്ല.' : 'Could not process the selected photo(s).',
          'error'
        );
      }
    } catch {
      showFeedback(
        isMl
          ? 'ഫോട്ടോ അപ്‌ലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല. വീണ്ടും ശ്രമിക്കുക.'
          : 'Failed to prepare photo. Please try another image.',
        'error'
      );
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleSetMainPhoto = (idx: number) => {
    setPhotos(prev => {
      if (idx <= 0 || idx >= prev.length) return prev;
      const copy = [...prev];
      const [chosen] = copy.splice(idx, 1);
      return [chosen, ...copy];
    });
  };

  const handleRemovePhoto = (idx: number) => {
    setPhotos(prev => prev.filter((_, i) => i !== idx));
  };

  const handleStartEdit = (prod: Product) => {
    if (
      !prod ||
      !prod.id ||
      !activeUploaderId ||
      !prod.uploaderId ||
      normalizeUploaderId(prod.uploaderId) !== activeUploaderId
    ) {
      showFeedback(
        isMl ? 'നിങ്ങൾക്ക് സ്വന്തം ഡ്രസ്സുകൾ മാത്രമേ തിരുത്താനാകൂ.' : 'You can only edit your own uploaded dresses.',
        'error'
      );
      return;
    }

    setEditingId(prod.id);
    const gallery =
      Array.isArray(prod.galleryImages) && prod.galleryImages.length > 0
        ? prod.galleryImages.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        : typeof prod.imageUrl === 'string' && prod.imageUrl.trim()
          ? [prod.imageUrl]
          : [];
    setPhotos(gallery.slice(0, MAX_PHOTOS));
    setTitle(typeof prod.name === 'string' ? prod.name : '');
    setCategory(typeof prod.category === 'string' && prod.category ? prod.category : "Women's Wear");
    setSelectedSizes(
      Array.isArray(prod.availableSizes) && prod.availableSizes.length > 0
        ? prod.availableSizes.filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
        : []
    );
    const sale = Number(prod.discountPrice || prod.price || 0);
    const mrp = Number(prod.price || sale || 0);
    setSellingPrice(sale > 0 ? String(sale) : '');
    setMrpPrice(mrp > 0 ? String(mrp) : '');
    const safeFeatures = Array.isArray(prod.features) ? prod.features : [];
    const colorFeature = safeFeatures.find(f => typeof f === 'string' && /^color\s*:/i.test(f));
    setColorText(
      typeof colorFeature === 'string' ? colorFeature.replace(/^color\s*:\s*/i, '').trim() : ''
    );
    setFabricText(typeof prod.fabricMaterial === 'string' ? prod.fabricMaterial : '');
    setDescription(typeof prod.description === 'string' ? prod.description : '');
    const qty = typeof prod.stock === 'number' && Number.isFinite(prod.stock) ? prod.stock : 10;
    setInStock(qty > 0);
    setStockQty(String(qty > 0 ? qty : 10));
    setActiveTab('upload');
    setFeedback(null);
    window.setTimeout(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const ensureCategoryExistsInDb = async (catName: string) => {
    const cleanName = catName.trim().slice(0, 100);
    if (!cleanName) return;
    const exists = categories.some(
      c => c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (exists) return;

    const rawId = slugifyCategoryId(cleanName);
    const catId = isValidFirestoreDocId(rawId) ? rawId : `cat_${Date.now()}`;
    const newCat: CategoryItem = {
      id: catId,
      name: cleanName,
      imageUrl: getCategoryAutoImage(cleanName),
      visible: true,
      sortOrder: categories.length + 1,
      isDemo: false,
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'categories', catId), mapCategoryToDb(newCat), { merge: true });
    } catch {
      // Category creation is non-blocking
    }
  };

  const handleSaveDress = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!activeUploader || activeUploader.status !== 'APPROVED' || !activeUploaderId) {
      showFeedback(
        isMl
          ? 'ഡ്രസ്സ് അപ്‌ലോഡ് ചെയ്യാൻ മാനേജർ അംഗീകാരം ആവശ്യമാണ്.'
          : 'Manager approval is required before uploading dresses.',
        'error'
      );
      return;
    }

    const cleanTitle = title.trim().slice(0, 200);
    if (cleanTitle.length < 2) {
      showFeedback(
        isMl ? 'ദയവായി ഡ്രസ്സിന്റെ പേര് നൽകുക.' : 'Please enter the dress title / name.',
        'error'
      );
      return;
    }
    if (photos.length === 0) {
      showFeedback(
        isMl ? 'ദയവായി കുറഞ്ഞത് ഒരു ഫോട്ടോ ചേർക്കുക.' : 'Please add at least one dress photo.',
        'error'
      );
      return;
    }
    if (parsedSale <= 0) {
      showFeedback(
        isMl ? 'ദയവായി ശരിയായ വില (₹) നൽകുക.' : 'Please enter a valid selling price (₹).',
        'error'
      );
      return;
    }

    const cleanCategory = (category.trim() || "Women's Wear").slice(0, 100);
    const cleanColor = colorText.trim().slice(0, 80);
    const cleanFabric = fabricText.trim().slice(0, 120);
    const cleanDesc =
      description.trim().slice(0, 2000) ||
      [cleanColor && `Color: ${cleanColor}`, cleanFabric && `Fabric: ${cleanFabric}`]
        .filter(Boolean)
        .join(' · ') ||
      `${cleanTitle} (${cleanCategory})`;

    const finalStock = inStock ? Math.max(1, Math.floor(Number(stockQty) || 10)) : 0;
    const featuresList: string[] = [];
    if (cleanColor) featuresList.push(`Color: ${cleanColor}`);
    if (cleanFabric) featuresList.push(`Fabric: ${cleanFabric}`);
    if (selectedSizes.length > 0) featuresList.push(`Sizes: ${selectedSizes.join(', ')}`);

    const docId = editingId || `dress_${Date.now()}`;
    const existing = products.find(p => p.id === docId);

    if (editingId && (!existing || normalizeUploaderId(existing.uploaderId) !== activeUploaderId)) {
      showFeedback(
        isMl ? 'നിങ്ങൾക്ക് സ്വന്തം ഡ്രസ്സുകൾ മാത്രമേ തിരുത്താനാകൂ.' : 'You can only edit your own uploaded dresses.',
        'error'
      );
      return;
    }

    const dressProduct: Product = {
      id: docId,
      name: cleanTitle,
      price: effectiveMrp, // Original MRP
      discountPrice: parsedSale, // Selling Price
      description: cleanDesc,
      imageUrl: photos[0],
      galleryImages: photos.slice(0, MAX_PHOTOS),
      category: cleanCategory,
      tag: discountPercent > 0 ? `${discountPercent}% OFF` : 'NEW ARRIVAL',
      placement: existing?.placement || 'grid',
      drop1: existing?.drop1 ?? false,
      drop2: existing?.drop2 ?? false,
      drop3: existing?.drop3 ?? false,
      enableCOD: existing?.enableCOD !== false,
      enableUPI: existing?.enableUPI !== false,
      enableCard: existing?.enableCard !== false,
      sectionLabel: 'dress_upload',
      visible: true,
      isLive: existing?.isLive ?? false,
      isDemo: false,
      rating: existing?.rating || 4.8,
      reviewsCount: existing?.reviewsCount || 1,
      features: featuresList,
      stock: finalStock,
      gstPercent: existing?.gstPercent ?? 0,
      deliveryCharge: existing?.deliveryCharge ?? 0,
      estimatedDeliveryDays: existing?.estimatedDeliveryDays || '3-5 Days',
      availableSizes: selectedSizes.slice(0, 15),
      fabricMaterial: cleanFabric || undefined,
      colorVariants: existing?.colorVariants || [],
      uploaderId: activeUploaderId,
      uploaderName: activeUploader.fullName,
    };

    setSaving(true);
    try {
      await ensureCategoryExistsInDb(cleanCategory);
      await setDoc(doc(db, 'products', docId), mapProductToDb(dressProduct), { merge: true });

      const msg = editingId
        ? isMl
          ? `✓ "${cleanTitle}" മാറ്റങ്ങൾ സേവ് ചെയ്തു!`
          : `✓ Updated "${cleanTitle}" on the website!`
        : isMl
          ? `✓ "${cleanTitle}" വെബ്സൈറ്റിൽ വിജയകരമായി ചേർത്തു!`
          : `✓ "${cleanTitle}" uploaded & live on the website!`;
      resetForm();
      showFeedback(msg, 'success');
    } catch (err: any) {
      showFeedback(
        err?.message
          ? `Could not save dress: ${err.message}`
          : isMl
            ? 'സേവ് ചെയ്യാൻ കഴിഞ്ഞില്ല. ഇന്റർനെറ്റ് പരിശോധിക്കുക.'
            : 'Could not save dress. Please check your connection and try again.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteItem) return;
    const target = confirmDeleteItem;
    if (!activeUploaderId || normalizeUploaderId(target.uploaderId) !== activeUploaderId) {
      setConfirmDeleteItem(null);
      showFeedback(
        isMl ? 'നിങ്ങൾക്ക് സ്വന്തം ഡ്രസ്സുകൾ മാത്രമേ നീക്കം ചെയ്യാനാകൂ.' : 'You can only delete your own uploaded dresses.',
        'error'
      );
      return;
    }

    setDeletingId(target.id);
    try {
      await deleteDoc(doc(db, 'products', target.id));
      if (editingId === target.id) resetForm();
      showFeedback(
        isMl ? `"${target.name}" നീക്കം ചെയ്തു.` : `Removed "${target.name}".`,
        'success'
      );
    } catch (err: any) {
      showFeedback(
        err?.message || (isMl ? 'നീക്കം ചെയ്യാൻ കഴിഞ്ഞില്ല.' : 'Could not delete item.'),
        'error'
      );
    } finally {
      setDeletingId(null);
      setConfirmDeleteItem(null);
    }
  };

  const renderDressCard = (item: Product) => {
    if (!item || !item.id) return null;
    const itemName = String(item.name || 'Untitled Dress');
    const itemCat = String(item.category || "Women's Wear");
    const safeSizes = Array.isArray(item.availableSizes)
      ? item.availableSizes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const sale = Number(item.discountPrice || item.price || 0);
    const mrp = Number(item.price || sale || 0);
    const offPct = mrp > sale && sale > 0 ? Math.round(((mrp - sale) / mrp) * 100) : 0;
    const stockVal = typeof item.stock === 'number' && Number.isFinite(item.stock) ? item.stock : 10;
    const available = stockVal > 0;

    return (
      <div
        key={item.id}
        className="bg-white rounded-2xl border border-rose-100 p-3 flex gap-3 items-start shadow-2xs"
      >
        <div className="w-20 h-24 rounded-xl overflow-hidden bg-rose-50 border border-rose-100 shrink-0 relative">
          {typeof item.imageUrl === 'string' && item.imageUrl ? (
            <img
              src={item.imageUrl}
              alt={itemName}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-2xl text-rose-300">
              👗
            </div>
          )}
          {offPct > 0 && (
            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black leading-none">
              {offPct}% OFF
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-extrabold text-sm text-slate-900 leading-snug line-clamp-2">
              {itemName}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 font-bold border border-rose-100">
              {itemCat}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md font-bold ${
                available
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              {available
                ? isMl
                  ? `സ്റ്റോക്ക്: ${stockVal}`
                  : `In Stock (${stockVal})`
                : isMl
                  ? 'സ്റ്റോക്കില്ല'
                  : 'Out of Stock'}
            </span>
          </div>

          <div className="flex items-baseline gap-2 tabular-nums pt-0.5">
            <span className="text-base font-black text-slate-900">
              ₹{sale.toLocaleString('en-IN')}
            </span>
            {mrp > sale && (
              <span className="text-xs text-slate-400 line-through">
                ₹{mrp.toLocaleString('en-IN')}
              </span>
            )}
          </div>

          {safeSizes.length > 0 && (
            <p className="text-[11px] font-semibold text-slate-600 truncate">
              {isMl ? 'സൈസ്:' : 'Sizes:'} {safeSizes.join(', ')}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1.5">
            <button
              type="button"
              onClick={() => handleStartEdit(item)}
              className="flex-1 h-9 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer transition"
            >
              ✏️ {isMl ? 'തിരുത്തുക' : 'Edit'}
            </button>
            <button
              type="button"
              disabled={deletingId === item.id}
              onClick={() => setConfirmDeleteItem(item)}
              className="h-9 px-3.5 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-extrabold cursor-pointer transition disabled:opacity-50"
            >
              {isMl ? 'നീക്കുക' : 'Delete'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Shared minimal header for Auth / Pending / Rejected views
  const renderMinimalHeader = () => (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-rose-100 shadow-2xs">
      <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white text-xl flex items-center justify-center shadow-sm shrink-0">
            👗
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-black text-slate-900 leading-tight truncate">
              {isMl ? 'ഡ്രസ്സ് അപ്‌ലോഡ് സ്റ്റുഡിയോ' : 'Dress Upload Studio'}
            </h1>
            <p className="text-[11px] font-semibold text-rose-600 truncate">
              {isMl ? 'അപ്‌ലോഡർ ലോഗിൻ & അംഗീകാരം' : 'Uploader Registration & Access'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setLang(prev => (prev === 'en' ? 'ml' : 'en'))}
          className="h-9 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-black shrink-0 cursor-pointer transition"
        >
          {isMl ? 'EN' : 'മലയാളം'}
        </button>
      </div>
    </header>
  );

  // GATE 0: Recoverable Database / Runtime / Session Error Card
  if (portalError) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-8">
          <div className="bg-white rounded-3xl border border-rose-200 p-6 shadow-md text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 text-2xl flex items-center justify-center mx-auto">
              ⚠️
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-black text-slate-900">
                {isMl ? 'സ്റ്റുഡിയോ തുറക്കാൻ കഴിഞ്ഞില്ല' : 'Unable to verify uploader account'}
              </h2>
              <div
                role="alert"
                className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-800 break-words text-left"
              >
                {portalError}
              </div>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleRetryPortal}
                className="w-full h-11 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer transition"
              >
                ↻ {isMl ? 'വീണ്ടും ശ്രമിക്കുക' : 'Reload / Retry'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition"
              >
                ← {isMl ? 'രജിസ്ട്രേഷൻ / ലോഗിൻ പേജിലേക്ക്' : 'Back to Registration / Login'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // GATE 1: Loading saved session
  if (checkingSession) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-16 text-center space-y-2">
          <p className="text-3xl">👗</p>
          <p className="text-sm font-black text-slate-800">
            {isMl ? 'അക്കൗണ്ട് പരിശോധിക്കുന്നു...' : 'Checking your uploader account...'}
          </p>
        </main>
      </div>
    );
  }

  // GATE 2: Login / Register (No Password, No OTP)
  if (!activeUploader) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-6 space-y-4">
          <div className="bg-white rounded-3xl border border-rose-100 p-5 shadow-xs space-y-4">
            <div className="text-center space-y-1">
              <h2 className="text-lg font-black text-slate-900">
                {authMode === 'login'
                  ? isMl
                    ? 'സ്റ്റുഡിയോ ലോഗിൻ'
                    : 'Uploader Login'
                  : isMl
                    ? 'പുതിയ അപ്‌ലോഡർ രജിസ്ട്രേഷൻ'
                    : 'New Uploader Registration'}
              </h2>
              <p className="text-xs text-slate-500">
                {authMode === 'login'
                  ? isMl
                    ? 'മൊബൈൽ നമ്പർ അല്ലെങ്കിൽ Uploader ID Code ഉപയോഗിച്ച് പ്രവേശിക്കുക'
                    : 'Sign in with your registered Mobile Number or ID Code (No password or OTP)'
                  : isMl
                    ? 'പേരും മൊബൈൽ നമ്പറും നൽകി നിങ്ങളുടെ Uploader ID Code നേടുക'
                    : 'Register with your Name & Mobile Number to get your unique ID Code'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-rose-50">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                }}
                className={`h-10 rounded-xl text-xs font-black transition cursor-pointer ${
                  authMode === 'login'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-rose-800 hover:bg-rose-100'
                }`}
              >
                {isMl ? 'ലോഗിൻ' : 'Login'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                }}
                className={`h-10 rounded-xl text-xs font-black transition cursor-pointer ${
                  authMode === 'register'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-rose-800 hover:bg-rose-100'
                }`}
              >
                {isMl ? 'രജിസ്റ്റർ' : 'Register'}
              </button>
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-bold text-red-800"
              >
                {authError}
              </div>
            )}

            {authMode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-black text-slate-800">
                    {isMl
                      ? 'മൊബൈൽ നമ്പർ അല്ലെങ്കിൽ ID Code *'
                      : 'Mobile Number or Uploader ID Code *'}
                  </span>
                  <input
                    type="text"
                    required
                    value={loginInput}
                    onChange={e => setLoginInput(e.target.value)}
                    placeholder={isMl ? 'ഉദാ: 9876543210 അല്ലെങ്കിൽ A01L0001' : 'e.g. 9876543210 or A01L0001'}
                    className="w-full h-12 px-4 rounded-2xl border border-slate-300 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </label>

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-12 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 text-white font-black text-sm shadow-md cursor-pointer disabled:opacity-60"
                >
                  {authBusy
                    ? isMl
                      ? 'പരിശോധിക്കുന്നു...'
                      : 'Checking...'
                    : isMl
                      ? 'പ്രവേശിക്കുക →'
                      : 'Continue →'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <label className="block space-y-1.5">
                  <span className="text-xs font-black text-slate-800">
                    {isMl ? 'മുഴുവൻ പേര് *' : 'Full Name *'}
                  </span>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={e => setRegName(e.target.value)}
                    placeholder={isMl ? 'നിങ്ങളുടെ പേര് നൽകുക' : 'Enter your full name'}
                    className="w-full h-12 px-4 rounded-2xl border border-slate-300 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-black text-slate-800">
                    {isMl ? '10-അക്ക മൊബൈൽ നമ്പർ *' : '10-Digit Mobile Number *'}
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    value={regPhone}
                    onChange={e => setRegPhone(e.target.value)}
                    placeholder="9876543210"
                    className="w-full h-12 px-4 rounded-2xl border border-slate-300 bg-slate-50 text-sm font-bold tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </label>

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full h-12 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 text-white font-black text-sm shadow-md cursor-pointer disabled:opacity-60"
                >
                  {authBusy
                    ? isMl
                      ? 'ID തയ്യാറാക്കുന്നു...'
                      : 'Creating Your ID...'
                    : isMl
                      ? 'രജിസ്റ്റർ ചെയ്ത് ID Code നേടുക'
                      : 'Register & Get ID Code'}
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  // GATE 3: Pending Manager Approval screen
  if (activeUploader.status === 'PENDING') {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-6 space-y-4">
          <div className="bg-white rounded-3xl border border-amber-200 p-6 shadow-xs text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 text-2xl flex items-center justify-center mx-auto">
              ⏳
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900">
                {isMl ? 'മാനേജർ അംഗീകാരം കാത്തിരിക്കുന്നു' : 'Pending Manager Approval'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isMl
                  ? 'നിങ്ങളുടെ രജിസ്ട്രേഷൻ ലഭിച്ചിട്ടുണ്ട്. മാനേജർ അംഗീകരിച്ച ഉടൻ തന്നെ ഡ്രസ്സ് അപ്‌ലോഡ് ചെയ്യാം.'
                  : 'Your registration has been submitted. Once the Manager approves your ID, this page will unlock automatically.'}
              </p>
            </div>

            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
                {isMl ? 'നിങ്ങളുടെ Uploader ID Code' : 'Your Uploader ID Code'}
              </p>
              <p className="text-2xl font-mono font-black tracking-widest text-rose-950">
                {activeUploader.uploaderId}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyId(activeUploader.uploaderId)}
                className="h-8 px-4 rounded-xl bg-white border border-rose-200 text-rose-800 text-xs font-extrabold cursor-pointer hover:bg-rose-100 transition"
              >
                {copiedId
                  ? isMl
                    ? '✓ കോപ്പി ചെയ്തു'
                    : '✓ Copied!'
                  : isMl
                    ? 'ID കോപ്പി ചെയ്യുക'
                    : 'Copy ID Code'}
              </button>
            </div>

            <div className="text-xs text-slate-600 font-semibold space-y-0.5 tabular-nums">
              <p>{activeUploader.fullName}</p>
              <p>📱 {activeUploader.phone}</p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition"
            >
              {isMl ? 'ലോഗിൻ പേജിലേക്ക് മടങ്ങുക' : 'Back to Login'}
            </button>
          </div>
        </main>
      </div>
    );
  }

  // GATE 4: Rejected screen (with Re-submit option)
  if (activeUploader.status === 'REJECTED') {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-6 space-y-4">
          <div className="bg-white rounded-3xl border border-red-200 p-6 shadow-xs text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-700 text-2xl flex items-center justify-center mx-auto">
              ⚠️
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black text-slate-900">
                {isMl ? 'അക്കൗണ്ട് നിരസിച്ചു' : 'Approval Not Granted'}
              </h2>
              <p className="text-xs font-mono font-black text-slate-700">
                ID: {activeUploader.uploaderId}
              </p>
            </div>

            {activeUploader.rejectionReason && (
              <div className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-xs font-bold text-red-800">
                {activeUploader.rejectionReason}
              </div>
            )}

            {authError && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-bold text-red-800">
                {authError}
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={resubmitting}
                onClick={() => void handleResubmitForApproval()}
                className="w-full h-12 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-black cursor-pointer disabled:opacity-60"
              >
                {resubmitting
                  ? isMl
                    ? 'അയക്കുന്നു...'
                    : 'Submitting...'
                  : isMl
                    ? 'വീണ്ടും അംഗീകാരത്തിന് അയക്കുക'
                    : 'Re-submit for Approval'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer"
              >
                {isMl ? 'ലോഗിൻ പേജിലേക്ക് മടങ്ങുക' : 'Back to Login'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Guard: If account status or uploaderId is unexpectedly invalid, never render partial studio UI
  if (activeUploader.status !== 'APPROVED' || !activeUploaderId) {
    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10">
        {renderMinimalHeader()}
        <main className="max-w-md mx-auto px-4 pt-8">
          <div className="bg-white rounded-3xl border border-rose-200 p-6 shadow-md text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 text-2xl flex items-center justify-center mx-auto">
              ⚠️
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-black text-slate-900">
                {isMl ? 'അക്കൗണ്ട് നില ശരിയല്ല' : 'Account session needs refresh'}
              </h2>
              <p className="text-xs text-slate-600">
                {isMl
                  ? 'ദയവായി റീലോഡ് ചെയ്യുക അല്ലെങ്കിൽ വീണ്ടും ലോഗിൻ ചെയ്യുക.'
                  : 'Your uploader ID or approval status could not be verified. Please retry or return to login.'}
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleRetryPortal}
                className="w-full h-11 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer transition"
              >
                ↻ {isMl ? 'വീണ്ടും ശ്രമിക്കുക' : 'Reload / Retry'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold cursor-pointer transition"
              >
                ← {isMl ? 'രജിസ്ട്രേഷൻ / ലോഗിൻ പേജിലേക്ക്' : 'Back to Registration / Login'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // APPROVED STUDIO: Only accessible when status === 'APPROVED' && activeUploaderId
  return (
    <div
      ref={formTopRef}
      className="min-h-screen w-full max-w-full overflow-x-clip bg-[#fff8f9] text-slate-900 pb-10"
    >
      {/* Clean Header with Approved Uploader ID Badge & Logout */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-rose-100 shadow-2xs">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white text-xl flex items-center justify-center shadow-sm shrink-0">
              👗
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-black text-slate-900 leading-tight truncate">
                {isMl ? 'ഡ്രസ്സ് അപ്‌ലോഡ് സ്റ്റുഡിയോ' : 'Dress Upload Studio'}
              </h1>
              <p className="text-[11px] font-bold text-rose-700 truncate">
                {activeUploader.fullName} ·{' '}
                <span className="font-mono font-black">{activeUploader.uploaderId}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setLang(prev => (prev === 'en' ? 'ml' : 'en'))}
              className="h-9 px-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-black cursor-pointer transition"
            >
              {isMl ? 'EN' : 'മലയാളം'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-2.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold cursor-pointer transition"
            >
              {isMl ? 'പുറത്ത്' : 'Logout'}
            </button>
          </div>
        </div>

        {/* Simple Two-Tab Switcher */}
        <div className="max-w-xl mx-auto px-4 pb-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`h-10 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'upload'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            ➕ {editingId ? (isMl ? 'മാറ്റം വരുത്തുക' : 'Edit Dress') : isMl ? 'ഡ്രസ്സ് ചേർക്കുക' : 'Upload Dress'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`h-10 rounded-xl text-xs font-black transition cursor-pointer ${
              activeTab === 'list'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
            }`}
          >
            📋 {isMl ? 'എന്റെ ഡ്രസ്സുകൾ' : 'My Uploaded'} ({uploadedDresses.length})
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-5">
        {feedback && (
          <div
            role="status"
            className={`rounded-2xl px-4 py-3 text-sm font-extrabold border shadow-xs ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {activeTab === 'upload' && (
          <>
            <form onSubmit={handleSaveDress} className="space-y-4">
              {editingId && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-900">
                  <span>
                    {isMl ? '✏️ തിരഞ്ഞെടുത്ത ഡ്രസ്സ് തിരുത്തുന്നു' : '✏️ Editing your uploaded dress'}
                  </span>
                  <button
                    type="button"
                    onClick={resetForm}
                    className="underline font-black text-amber-950 cursor-pointer"
                  >
                    {isMl ? 'റദ്ദാക്കുക' : 'Cancel'}
                  </button>
                </div>
              )}

              {/* 1. Multiple Product Photos */}
              <section className="bg-white rounded-3xl border border-rose-100 p-4 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">
                      1. {isMl ? 'ഡ്രസ്സ് ഫോട്ടോകൾ *' : 'Product Photos *'}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {isMl
                        ? 'ഗാലറിയിൽ നിന്നോ ക്യാമറയിൽ നിന്നോ ഒന്നിലധികം ഫോട്ടോകൾ ചേർക്കാം'
                        : 'Add multiple photos from gallery or camera (auto-compressed)'}
                    </p>
                  </div>
                  <span className="text-xs font-black text-rose-600 tabular-nums shrink-0">
                    {photos.length}/{MAX_PHOTOS}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="h-12 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer active:scale-[0.98] transition">
                    <span>🖼️</span>
                    <span>{uploadingPhotos ? (isMl ? 'കാത്തിരിക്കുക...' : 'Loading...') : isMl ? 'ഗാലറി' : 'Add Photos'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploadingPhotos || photos.length >= MAX_PHOTOS}
                      onChange={e => {
                        void handlePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>

                  <label className="h-12 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer active:scale-[0.98] transition">
                    <span>📷</span>
                    <span>{isMl ? 'ക്യാമറ' : 'Take Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={uploadingPhotos || photos.length >= MAX_PHOTOS}
                      onChange={e => {
                        void handlePhotoFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                {photos.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {photos.map((url, idx) => {
                      const safeUrl = typeof url === 'string' ? url : '';
                      if (!safeUrl) return null;
                      return (
                        <div
                          key={`${idx}_${safeUrl.slice(-12)}`}
                          className={`relative aspect-[3/4] rounded-2xl overflow-hidden border-2 bg-rose-50 ${
                            idx === 0 ? 'border-rose-500' : 'border-rose-100'
                          }`}
                        >
                          <img src={safeUrl} alt={`Dress photo ${idx + 1}`} className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(idx)}
                          aria-label="Remove photo"
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white text-xs font-bold flex items-center justify-center cursor-pointer"
                        >
                          ✕
                        </button>
                        {idx === 0 ? (
                          <span className="absolute bottom-1 left-1 right-1 text-center rounded-md bg-rose-600/95 text-white text-[9.5px] font-black py-0.5">
                            {isMl ? 'പ്രധാന ഫോട്ടോ' : 'Main Photo'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetMainPhoto(idx)}
                            className="absolute bottom-1 left-1 right-1 text-center rounded-md bg-white/90 text-slate-900 text-[9.5px] font-extrabold py-0.5 cursor-pointer"
                          >
                            {isMl ? 'പ്രധാനമാക്കുക' : 'Set Main'}
                          </button>
                        )}
                      </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-2xl border-2 border-dashed border-rose-200 bg-rose-50/40 py-6 text-center text-xs font-bold text-rose-400">
                    {isMl ? 'ഫോട്ടോ പ്രിവ്യൂ ഇവിടെ കാണാം' : 'Your uploaded dress photos will appear here'}
                  </div>
                )}
              </section>

              {/* 2. Title & Category */}
              <section className="bg-white rounded-3xl border border-rose-100 p-4 space-y-3.5 shadow-2xs">
                <label className="block space-y-1.5">
                  <span className="text-sm font-black text-slate-900">
                    2. {isMl ? 'ഡ്രസ്സിന്റെ പേര് *' : 'Dress Title / Name *'}
                  </span>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder={
                      isMl
                        ? 'ഉദാ: Cotton Kurti, Party Wear Saree'
                        : 'e.g. Cotton Kurti, Party Wear Saree, Shirt'
                    }
                    className="w-full h-12 px-4 rounded-2xl border border-slate-300 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
                  />
                </label>

                <div className="space-y-2">
                  <label className="block text-sm font-black text-slate-900">
                    3. {isMl ? 'വിഭാഗം (Category) *' : 'Category *'}
                  </label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full h-12 px-3.5 rounded-2xl border border-slate-300 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-rose-500"
                  >
                    {availableCategoryNames.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1.5">
                    {DEFAULT_DRESS_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                          category === cat
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-rose-50/70 text-rose-900 border-rose-100 hover:border-rose-300'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* 3. Sizes & Pricing */}
              <section className="bg-white rounded-3xl border border-rose-100 p-4 space-y-4 shadow-2xs">
                <div className="space-y-2">
                  <span className="block text-sm font-black text-slate-900">
                    4. {isMl ? 'ലഭ്യമായ സൈസുകൾ' : 'Available Sizes'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {DRESS_SIZE_OPTIONS.map(sz => {
                      const active = selectedSizes.includes(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => toggleSize(sz)}
                          className={`min-w-[56px] h-11 px-3.5 rounded-xl text-xs font-black border-2 transition cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                          }`}
                        >
                          {active ? `✓ ${sz}` : sz}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-rose-50">
                  <span className="block text-sm font-black text-slate-900">
                    5. {isMl ? 'വില വിവരങ്ങൾ (₹) *' : 'Price (₹) *'}
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-slate-600">
                        {isMl ? 'വിൽക്കുന്ന വില (₹) *' : 'Selling Price (₹) *'}
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        required
                        value={sellingPrice}
                        onChange={e => setSellingPrice(e.target.value)}
                        placeholder="699"
                        className="w-full h-12 px-3.5 rounded-2xl border border-slate-300 bg-slate-50 text-base font-black tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-slate-600">
                        {isMl ? 'യഥാർത്ഥ MRP (₹)' : 'Original MRP (₹)'}
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        value={mrpPrice}
                        onChange={e => setMrpPrice(e.target.value)}
                        placeholder="999"
                        className="w-full h-12 px-3.5 rounded-2xl border border-slate-300 bg-slate-50 text-base font-bold tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </label>
                  </div>

                  {discountPercent > 0 && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-black tabular-nums">
                      <span>🎉 {discountPercent}% OFF</span>
                      <span>·</span>
                      <span>
                        {isMl ? `₹${savingsAmount} ലാഭം` : `Customer saves ₹${savingsAmount}`}
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* 4. Optional Details & Stock */}
              <section className="bg-white rounded-3xl border border-rose-100 p-4 space-y-3.5 shadow-2xs">
                <span className="block text-sm font-black text-slate-900">
                  6. {isMl ? 'കൂടുതൽ വിവരങ്ങൾ (നിർബന്ധമില്ല)' : 'Color, Fabric & Notes (Optional)'}
                </span>

                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={colorText}
                    onChange={e => setColorText(e.target.value)}
                    placeholder={isMl ? 'നിറം (ഉദാ: പിങ്ക്)' : 'Color (e.g. Maroon)'}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <input
                    type="text"
                    value={fabricText}
                    onChange={e => setFabricText(e.target.value)}
                    placeholder={isMl ? 'തുണി (ഉദാ: കോട്ടൺ)' : 'Fabric (e.g. Cotton)'}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold outline-none focus:ring-2 focus:ring-rose-500"
                  />
                </div>

                <textarea
                  rows={2}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder={
                    isMl
                      ? 'ചെറിയ വിവരണം (ഉദാ: സോഫ്റ്റ് കോട്ടൺ, ഡെയ്‌ലി വെയർ)'
                      : 'Short description (e.g. Soft breathable cotton, comfortable fit)'
                  }
                  className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                />

                <div className="pt-2 border-t border-rose-50 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setInStock(prev => !prev)}
                    className={`flex-1 h-11 px-3 rounded-xl border-2 text-xs font-black transition cursor-pointer ${
                      inStock
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-slate-100 border-slate-300 text-slate-600'
                    }`}
                  >
                    {inStock
                      ? isMl
                        ? '✓ സ്റ്റോക്ക് ഉണ്ട് (In Stock)'
                        : '✓ In Stock (Available)'
                      : isMl
                        ? '✕ സ്റ്റോക്കില്ല (Out of Stock)'
                        : '✕ Out of Stock'}
                  </button>

                  {inStock && (
                    <label className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-bold text-slate-600">
                        {isMl ? 'എണ്ണം:' : 'Qty:'}
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        value={stockQty}
                        onChange={e => setStockQty(e.target.value)}
                        className="w-16 h-11 rounded-xl border border-slate-300 bg-slate-50 text-center text-sm font-black tabular-nums outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </label>
                  )}
                </div>
              </section>

              {/* Big Save Button */}
              <button
                type="submit"
                disabled={saving || uploadingPhotos}
                className="w-full h-14 rounded-2xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 disabled:opacity-60 text-white font-black text-base shadow-lg active:scale-[0.99] transition cursor-pointer"
              >
                {saving
                  ? isMl
                    ? 'സേവ് ചെയ്യുന്നു...'
                    : 'Saving Dress...'
                  : editingId
                    ? isMl
                      ? '✓ മാറ്റങ്ങൾ സേവ് ചെയ്യുക'
                      : '✓ Save Dress Changes'
                    : isMl
                      ? '⬆️ ഡ്രസ്സ് അപ്‌ലോഡ് / സേവ് ചെയ്യുക'
                      : '⬆️ Upload / Save Dress'}
              </button>
            </form>

            {/* Quick Recent Uploads Preview (strictly own items only) */}
            {uploadedDresses.length > 0 && (
              <section className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-slate-900">
                    {isMl ? 'നിങ്ങൾ അവസാനം അപ്‌ലോഡ് ചെയ്തവ' : 'Your Recently Uploaded'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('list')}
                    className="text-xs font-extrabold text-rose-600 hover:underline cursor-pointer"
                  >
                    {isMl
                      ? `എല്ലാം കാണുക (${uploadedDresses.length}) →`
                      : `View All (${uploadedDresses.length}) →`}
                  </button>
                </div>
                <div className="space-y-2.5">
                  {uploadedDresses.slice(0, 5).map(renderDressCard)}
                </div>
              </section>
            )}
          </>
        )}

        {activeTab === 'list' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-slate-900">
                {isMl
                  ? `നിങ്ങളുടെ ഡ്രസ്സുകൾ (${uploadedDresses.length})`
                  : `Your Uploaded Dresses (${uploadedDresses.length})`}
              </h2>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setActiveTab('upload');
                }}
                className="h-9 px-3 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer"
              >
                + {isMl ? 'പുതിയത്' : 'Add New'}
              </button>
            </div>

            {loadingList ? (
              <div className="bg-white rounded-2xl border border-rose-100 p-8 text-center text-xs font-bold text-slate-500">
                {isMl ? 'ലോഡ് ചെയ്യുന്നു...' : 'Loading your dresses...'}
              </div>
            ) : uploadedDresses.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-rose-200 p-8 text-center space-y-2">
                <p className="text-3xl">👗</p>
                <p className="text-sm font-black text-slate-800">
                  {isMl ? 'നിങ്ങൾ ഇതുവരെ ഡ്രസ്സുകൾ ചേർത്തിട്ടില്ല' : 'No dresses uploaded by you yet'}
                </p>
                <p className="text-xs text-slate-500">
                  {isMl
                    ? 'ആദ്യത്തെ ഡ്രസ്സ് ഫോട്ടോ അപ്‌ലോഡ് ചെയ്യാൻ താഴെയുള്ള ബട്ടൺ അമർത്തുക.'
                    : 'Only dresses uploaded with your ID Code will appear here.'}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('upload')}
                  className="mt-2 h-10 px-5 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer"
                >
                  {isMl ? '➕ ഡ്രസ്സ് ചേർക്കുക' : '➕ Upload First Dress'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">{uploadedDresses.map(renderDressCard)}</div>
            )}
          </section>
        )}
      </main>

      {/* Clean In-App Delete Confirmation Modal */}
      {confirmDeleteItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xs w-full p-5 space-y-4 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 text-2xl flex items-center justify-center mx-auto">
              🗑️
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900">
                {isMl ? 'ഈ ഡ്രസ്സ് നീക്കം ചെയ്യണോ?' : 'Delete this dress?'}
              </h3>
              <p className="text-xs text-slate-600 font-semibold">
                {confirmDeleteItem.name}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="h-10 rounded-xl bg-slate-100 text-slate-800 text-xs font-extrabold cursor-pointer"
              >
                {isMl ? 'വേണ്ട' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => void handleConfirmDelete()}
                className="h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {deletingId ? '...' : isMl ? 'നീക്കം ചെയ്യുക' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
