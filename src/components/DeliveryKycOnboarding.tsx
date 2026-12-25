import { useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { db, uploadDataUrlToStorage } from '../firebase';
import {
  compressImageToTargetKB,
  getImageExtensionFromDataUrl,
} from '../utils/storeSync';
import {
  getEffectiveDeliveryHubs,
  isValidPartnerEmail,
  makeEmailRefId,
  makePartnerId,
  makePhoneRefId,
  normalizePartnerEmail,
  normalizePartnerPhone,
  resolvePartnerRefId,
  safeAvatarUrl,
  type DeliveryHub,
  type DeliveryPartnerKyc,
  type DeliveryPartnerRef,
} from '../utils/deliveryPartnerTypes';

interface DeliveryKycOnboardingProps {
  partnerRef: DeliveryPartnerRef | null;
  loadingPartner: boolean;
  onSessionChange: (refKey: string, refData: DeliveryPartnerRef) => void;
  onSignOut: () => void;
}

interface PhotoFieldProps {
  label: string;
  hint?: string;
  value: string;
  uploading: boolean;
  capture?: 'user' | 'environment';
  onPickFile: (file: File) => void;
}

function PhotoUploadField({
  label,
  hint,
  value,
  uploading,
  capture = 'environment',
  onPickFile,
}: PhotoFieldProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800">{label} *</span>
        {value && (
          <span className="text-[10.5px] font-extrabold text-emerald-700">✓ Uploaded</span>
        )}
      </div>
      <div className="flex items-center gap-3">
        {value ? (
          <img
            src={value}
            alt={label}
            className="w-16 h-16 rounded-xl object-cover border border-emerald-200 bg-white shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-400 text-lg shrink-0">
            📷
          </div>
        )}
        <div className="flex-1 min-w-0 space-y-1.5">
          {uploading ? (
            <div className="inline-flex items-center justify-center h-9 px-3.5 rounded-xl bg-slate-800 text-white text-xs font-bold">
              Compressing...
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-[#007f66] hover:bg-[#006b56] text-white text-xs font-bold cursor-pointer active:scale-[0.98] transition">
                <span>🖼️</span>
                <span>{value ? 'Gallery (Replace)' : 'Gallery'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onPickFile(file);
                  }}
                  className="hidden"
                />
              </label>

              <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer active:scale-[0.98] transition">
                <span>📷</span>
                <span>{value ? 'Camera (Retake)' : 'Take Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture={capture}
                  disabled={uploading}
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onPickFile(file);
                  }}
                  className="hidden"
                />
              </label>
            </div>
          )}
          {hint && <p className="text-[10.5px] text-slate-500">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

export default function DeliveryKycOnboarding({
  partnerRef,
  loadingPartner,
  onSessionChange,
  onSignOut,
}: DeliveryKycOnboardingProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [resubmitting, setResubmitting] = useState(false);

  // Passwordless / OTP-less Login state (Mobile Number OR registered Email ID)
  const [loginInput, setLoginInput] = useState('');
  const [checkingLogin, setCheckingLogin] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Full KYC Registration / Re-submission state (NO Password, NO OTP)
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [vehicleType, setVehicleType] = useState('Bike');
  const [preferredHubId, setPreferredHubId] = useState('');
  const [hubs, setHubs] = useState<DeliveryHub[]>(() =>
    getEffectiveDeliveryHubs(null).filter(h => h.active !== false)
  );
  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [dlNumber, setDlNumber] = useState('');
  const [dlPhotoUrl, setDlPhotoUrl] = useState('');
  const [dlBackPhotoUrl, setDlBackPhotoUrl] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarPhotoUrl, setAadhaarPhotoUrl] = useState('');
  const [aadhaarBackPhotoUrl, setAadhaarBackPhotoUrl] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [panPhotoUrl, setPanPhotoUrl] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankName, setBankName] = useState('');

  // Load live active Kerala Districts & Hubs configured in Admin Panel
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'payment'),
      snap => {
        const data = snap.exists() ? (snap.data() as { deliveryHubs?: DeliveryHub[] }) : null;
        const active = getEffectiveDeliveryHubs(data?.deliveryHubs).filter(
          h => h && h.id && h.name && h.active !== false
        );
        setHubs(active);
      },
      () => {
        // Keep 14 Kerala default districts if offline
      }
    );
    return () => unsub();
  }, []);

  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Pre-fill non-sensitive profile details when re-submitting after rejection
  useEffect(() => {
    if (partnerRef && resubmitting) {
      setFullName(partnerRef.fullName || '');
      setPhone(partnerRef.phone || '');
      setEmail(partnerRef.email || '');
      setVehicleType(partnerRef.vehicleType || 'Bike');
      setPreferredHubId(partnerRef.preferredHubId || partnerRef.hubId || '');
      setBankAccountHolder(prev => prev || partnerRef.fullName || '');
      setErrorMsg('');
      setSuccessMsg('');
    }
  }, [partnerRef, resubmitting]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const refId = await resolvePartnerRefId(loginInput);
    if (!refId) {
      setLoginError('Please enter a valid 10-digit Mobile Number or registered Email ID.');
      return;
    }

    setCheckingLogin(true);
    try {
      const snap = await getDoc(doc(db, 'delivery_partner_refs', refId));
      if (!snap.exists()) {
        setLoginError(
          'No partner account found for that Mobile Number / Email ID. Tap "New Partner? Register & Complete KYC" below.'
        );
        return;
      }
      const data = snap.data() as DeliveryPartnerRef;
      onSessionChange(refId, data);
    } catch {
      setLoginError('Could not verify your account right now. Please check your internet connection.');
    } finally {
      setCheckingLogin(false);
    }
  };

  const handlePhotoUpload = async (
    key: 'profile' | 'dlFront' | 'dlBack' | 'aadhaarFront' | 'aadhaarBack' | 'panFront',
    file: File,
    setter: (url: string) => void
  ) => {
    setErrorMsg('');
    setUploadingKey(key);
    try {
      const compressed = await compressImageToTargetKB(file, 60);
      const ext = getImageExtensionFromDataUrl(compressed.dataUrl);
      const cleanPhone = normalizePartnerPhone(phone) || 'applicant';
      const uploadedUrl = await uploadDataUrlToStorage(
        compressed.dataUrl,
        `delivery_partners/${cleanPhone}/${key}_${Date.now()}.${ext}`
      );
      const finalUrl = uploadedUrl || compressed.dataUrl;
      if (finalUrl.length > 220000) {
        setErrorMsg('Photo file is too large after compression. Please pick a smaller image.');
        return;
      }
      setter(finalUrl);
    } catch {
      setErrorMsg('Could not process photo. Please try another image.');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanName = fullName.trim();
    const cleanPhone = normalizePartnerPhone(phone);
    const cleanEmail = normalizePartnerEmail(email);
    const cleanDl = dlNumber.trim().toUpperCase();
    const cleanAadhaar = aadhaarNumber.replace(/\D/g, '');
    const cleanPan = panNumber.trim().toUpperCase();
    const cleanHolder = bankAccountHolder.trim();
    const cleanAcct = bankAccountNumber.replace(/\D/g, '');
    const cleanIfsc = bankIfsc.trim().toUpperCase();
    const cleanBank = bankName.trim();

    if (cleanName.length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (cleanPhone.length !== 10) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!isValidPartnerEmail(cleanEmail)) {
      setErrorMsg('Please enter a valid Email ID (used as an alternate login option).');
      return;
    }
    if (!profilePhotoUrl) {
      setErrorMsg('Please upload your Profile Photo.');
      return;
    }
    if (cleanDl.length < 5 || !dlPhotoUrl || !dlBackPhotoUrl) {
      setErrorMsg('Please enter your Driving License number and upload both Front and Back photos.');
      return;
    }
    if (cleanAadhaar.length !== 12 || !aadhaarPhotoUrl || !aadhaarBackPhotoUrl) {
      setErrorMsg('Please enter a valid 12-digit Aadhaar number and upload both Front and Back photos.');
      return;
    }
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan) || !panPhotoUrl) {
      setErrorMsg('Please enter a valid 10-character PAN number (e.g. ABCDE1234F) and upload its Front Side photo.');
      return;
    }
    if (
      cleanHolder.length < 2 ||
      cleanAcct.length < 6 ||
      cleanIfsc.length < 8 ||
      cleanBank.length < 2
    ) {
      setErrorMsg('Please complete all Bank Account details accurately.');
      return;
    }

    setSubmitting(true);
    try {
      const phoneRefId = makePhoneRefId(cleanPhone);
      const emailRefId = await makeEmailRefId(cleanEmail);
      const partnerId = resubmitting && partnerRef?.partnerId
        ? partnerRef.partnerId
        : makePartnerId(cleanPhone);

      // Check existing lookup records to prevent overwriting PENDING / APPROVED accounts
      const [existingPhoneSnap, existingEmailSnap] = await Promise.all([
        getDoc(doc(db, 'delivery_partner_refs', phoneRefId)),
        getDoc(doc(db, 'delivery_partner_refs', emailRefId)),
      ]);

      const existingPhone = existingPhoneSnap.exists()
        ? (existingPhoneSnap.data() as DeliveryPartnerRef)
        : null;
      const existingEmail = existingEmailSnap.exists()
        ? (existingEmailSnap.data() as DeliveryPartnerRef)
        : null;

      if (!resubmitting) {
        if (existingPhone?.status === 'APPROVED' || existingEmail?.status === 'APPROVED') {
          setErrorMsg(
            'This Mobile Number or Email ID is already registered and approved. Please switch to Login.'
          );
          return;
        }
        if (existingPhone?.status === 'PENDING' || existingEmail?.status === 'PENDING') {
          const refToShow = existingPhone?.status === 'PENDING' ? phoneRefId : emailRefId;
          const dataToShow = (existingPhone?.status === 'PENDING'
            ? existingPhone
            : existingEmail) as DeliveryPartnerRef;
          onSessionChange(refToShow, dataToShow);
          return;
        }
        if (existingPhone?.status === 'REJECTED' || existingEmail?.status === 'REJECTED') {
          setErrorMsg(
            'An application already exists for this Mobile Number or Email ID and was rejected. Please use Login to view the reason and re-submit.'
          );
          return;
        }
      }

      const chosenHub = hubs.find(h => h.id === preferredHubId) || (hubs.length === 1 ? hubs[0] : undefined);
      const nowIso = new Date().toISOString();
      const kycPayload: DeliveryPartnerKyc = {
        uid: partnerId,
        ...(resubmitting && partnerRef?.riderId ? { riderId: partnerRef.riderId } : {}),
        preferredHubId: chosenHub?.id || preferredHubId || '',
        preferredHubName: chosenHub?.name || '',
        hubId: resubmitting && partnerRef?.hubId ? partnerRef.hubId : '',
        hubName: resubmitting && partnerRef?.hubName ? partnerRef.hubName : '',
        email: cleanEmail,
        fullName: cleanName.slice(0, 120),
        phone: cleanPhone,
        vehicleType: vehicleType.trim().slice(0, 40),
        profilePhotoUrl,
        dlNumber: cleanDl.slice(0, 40),
        dlPhotoUrl,
        dlBackPhotoUrl,
        aadhaarNumber: cleanAadhaar,
        aadhaarPhotoUrl,
        aadhaarBackPhotoUrl,
        panNumber: cleanPan,
        panPhotoUrl,
        bankAccountHolder: cleanHolder.slice(0, 120),
        bankAccountNumber: cleanAcct.slice(0, 30),
        bankIfsc: cleanIfsc.slice(0, 15),
        bankName: cleanBank.slice(0, 100),
        status: 'PENDING',
        rejectionReason: '',
        submittedAt: nowIso,
        updatedAt: nowIso,
      };

      const refPayload: DeliveryPartnerRef = {
        partnerId,
        ...(resubmitting && partnerRef?.riderId ? { riderId: partnerRef.riderId } : {}),
        preferredHubId: chosenHub?.id || preferredHubId || '',
        preferredHubName: chosenHub?.name || '',
        hubId: resubmitting && partnerRef?.hubId ? partnerRef.hubId : '',
        hubName: resubmitting && partnerRef?.hubName ? partnerRef.hubName : '',
        fullName: cleanName.slice(0, 120),
        phone: cleanPhone,
        email: cleanEmail,
        vehicleType: vehicleType.trim().slice(0, 40),
        status: 'PENDING',
        rejectionReason: '',
        avatarUrl: safeAvatarUrl(profilePhotoUrl),
        updatedAt: nowIso,
      };

      const batch = writeBatch(db);
      if (resubmitting) {
        batch.update(doc(db, 'delivery_partners', partnerId), { ...kycPayload });
        batch.update(doc(db, 'delivery_partner_refs', phoneRefId), { ...refPayload });
        batch.update(doc(db, 'delivery_partner_refs', emailRefId), { ...refPayload });
      } else {
        batch.set(doc(db, 'delivery_partners', partnerId), kycPayload);
        batch.set(doc(db, 'delivery_partner_refs', phoneRefId), refPayload);
        batch.set(doc(db, 'delivery_partner_refs', emailRefId), refPayload);
      }
      await batch.commit();

      setResubmitting(false);
      setSuccessMsg('KYC submitted! Waiting for Manager Approval.');
      onSessionChange(phoneRefId, refPayload);
    } catch (err: any) {
      setErrorMsg(
        err?.code === 'permission-denied'
          ? 'Could not save KYC right now. Please confirm your Mobile Number and Email ID match your rejected record.'
          : 'Failed to submit KYC application. Please check your connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Loading state while verifying partner approval record
  if (loadingPartner) {
    return (
      <div className="min-h-screen bg-[#f6f7f9] flex items-center justify-center p-6">
        <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2 max-w-sm w-full shadow-sm">
          <div className="w-10 h-10 rounded-full border-4 border-[#007f66]/20 border-t-[#007f66] animate-spin mx-auto" />
          <p className="text-sm font-black text-slate-900">Checking Partner Status...</p>
          <p className="text-xs text-slate-500">Verifying manager approval status</p>
        </div>
      </div>
    );
  }

  // Screen 2: PENDING Manager Approval blocker screen
  if (partnerRef && partnerRef.status === 'PENDING' && !resubmitting) {
    return (
      <div className="min-h-screen bg-[#f6f7f9] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-amber-200 p-6 max-w-md w-full shadow-lg space-y-5 text-center">
          <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-700 text-3xl flex items-center justify-center mx-auto">
            ⏳
          </div>
          <div className="space-y-1.5">
            <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black uppercase tracking-wider">
              Status: Pending Manager Approval
            </span>
            <h1 className="text-xl font-black text-slate-900">
              Your KYC is pending manager approval
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Thank you, <strong>{partnerRef.fullName}</strong>. Your documents have been submitted securely. This page will automatically open your dispatch dashboard once the Manager approves your account.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-left text-xs space-y-1.5">
            {partnerRef.riderId && (
              <p>
                <span className="font-bold text-slate-500">Rider ID:</span>{' '}
                <span className="font-mono font-black text-[#007f66]">{partnerRef.riderId}</span>
              </p>
            )}
            {(partnerRef.hubId || partnerRef.preferredHubId) && (
              <p>
                <span className="font-bold text-slate-500">Location / Hub:</span>{' '}
                <span className="font-mono font-black text-slate-900">
                  {partnerRef.hubId || partnerRef.preferredHubId}
                </span>
                {(partnerRef.hubName || partnerRef.preferredHubName) && (
                  <span className="font-semibold text-slate-600">
                    {' '}· {partnerRef.hubName || partnerRef.preferredHubName}
                  </span>
                )}
              </p>
            )}
            <p>
              <span className="font-bold text-slate-500">Mobile:</span>{' '}
              <span className="font-bold text-slate-900">{partnerRef.phone}</span>
            </p>
            <p className="break-all">
              <span className="font-bold text-slate-500">Email:</span>{' '}
              <span className="font-bold text-slate-900">{partnerRef.email}</span>
            </p>
            <p>
              <span className="font-bold text-slate-500">Vehicle:</span>{' '}
              <span className="font-bold text-slate-900">{partnerRef.vehicleType}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer"
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  // Screen 3: REJECTED screen with rejection reason and re-submit option
  if (partnerRef && partnerRef.status === 'REJECTED' && !resubmitting) {
    return (
      <div className="min-h-screen bg-[#f6f7f9] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-red-200 p-6 max-w-md w-full shadow-lg space-y-5 text-center">
          <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 text-3xl flex items-center justify-center mx-auto">
            ✕
          </div>
          <div className="space-y-1.5">
            <span className="inline-block px-3 py-1 rounded-full bg-red-100 text-red-800 text-[11px] font-black uppercase tracking-wider">
              Status: Rejected
            </span>
            <h1 className="text-xl font-black text-slate-900">KYC Verification Rejected</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your application could not be approved. Please review the manager&apos;s reason below and re-submit updated documents.
            </p>
          </div>

          {partnerRef.rejectionReason && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 text-left text-xs text-red-900">
              <p className="font-black uppercase text-[10px] tracking-wider mb-1">
                Manager Reason
              </p>
              <p className="font-semibold">{partnerRef.rejectionReason}</p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => setResubmitting(true)}
              className="flex-1 h-11 rounded-xl bg-[#007f66] hover:bg-[#006b56] text-white text-xs font-black cursor-pointer"
            >
              Re-submit KYC Details
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="h-11 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
            >
              Back to Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Screen 1: Simple Passwordless & OTP-less Login (Mobile Number OR registered Email ID)
  if (mode === 'login' && !resubmitting) {
    return (
      <div className="min-h-screen bg-[#f6f7f9] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-slate-200 p-7 max-w-sm w-full shadow-lg space-y-5">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-[#007f66] text-white text-3xl flex items-center justify-center mx-auto shadow-md">
              🛒
            </div>
            <h1 className="text-xl font-black text-slate-900">
              Daily Mart Partner Login
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enter your registered Mobile Number or Email ID to continue. No password or OTP required.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">
                Mobile Number or Email ID
              </span>
              <input
                type="text"
                required
                value={loginInput}
                onChange={e => {
                  setLoginInput(e.target.value);
                  setLoginError('');
                }}
                placeholder="e.g. 9876543210 or name@email.com"
                autoComplete="username"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-slate-50 text-sm font-semibold outline-none focus:ring-2 focus:ring-[#007f66] focus:border-[#007f66]"
              />
            </label>

            {loginError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={checkingLogin}
              className="w-full h-12 rounded-xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-60 text-white font-black text-sm shadow-md cursor-pointer transition"
            >
              {checkingLogin ? 'Checking Status...' : 'Continue to Dashboard'}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 text-center space-y-2">
            <p className="text-[11px] text-slate-500 font-semibold">
              First time delivering with Daily Mart?
            </p>
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setSuccessMsg('');
                setMode('register');
              }}
              className="w-full h-11 rounded-xl border-2 border-[#007f66] bg-emerald-50 hover:bg-emerald-100 text-[#007f66] font-black text-xs cursor-pointer transition"
            >
              New Partner? Register &amp; Complete KYC
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Screen 4: Full KYC Registration / Re-submission Form (NO Password, NO OTP)
  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#f6f7f9] text-slate-900 py-5 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-[#007f66] text-white rounded-3xl p-5 shadow-md flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10.5px] font-black uppercase tracking-wider text-amber-300">
              Grocery Delivery Partner KYC
            </p>
            <h1 className="text-xl font-black mt-0.5">
              {resubmitting ? 'Update & Re-submit KYC' : 'Partner Registration'}
            </h1>
            <p className="text-xs text-white/85 mt-0.5">
              No password or OTP required — approval is verified by Manager.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (resubmitting) {
                setResubmitting(false);
              } else {
                setMode('login');
              }
            }}
            className="h-8 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            {resubmitting ? 'Cancel' : 'Back'}
          </button>
        </div>

        <form onSubmit={handleSubmitKyc} className="space-y-4">
          {/* Personal & Login Details */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h2 className="text-xs font-black uppercase tracking-wider text-[#007f66]">
              1. Personal, Login &amp; Vehicle Details
            </h2>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Full Name *</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                placeholder="Enter full name as per ID"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">
                  Mobile Number (Login ID) *
                </span>
                <input
                  type="tel"
                  required
                  readOnly={resubmitting}
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 15))}
                  placeholder="10-digit mobile number"
                  className={`w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-semibold ${
                    resubmitting ? 'bg-slate-100 text-slate-500' : 'bg-slate-50'
                  }`}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">
                  Email ID (Alternate Login) *
                </span>
                <input
                  type="email"
                  required
                  readOnly={resubmitting}
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="partner@email.com"
                  className={`w-full h-10 px-3 rounded-xl border border-slate-300 text-xs font-semibold ${
                    resubmitting ? 'bg-slate-100 text-slate-500' : 'bg-slate-50'
                  }`}
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Vehicle Type *</span>
                <select
                  value={vehicleType}
                  onChange={e => setVehicleType(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold"
                >
                  <option value="Bike">Bike</option>
                  <option value="Scooter">Scooter</option>
                  <option value="Bicycle">Bicycle</option>
                  <option value="Auto / Van">Auto / Van</option>
                </select>
              </label>
              {hubs.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-700">
                    Preferred Location / Hub
                  </span>
                  <select
                    value={preferredHubId}
                    onChange={e => setPreferredHubId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold"
                  >
                    <option value="">Select Hub (Manager can assign)</option>
                    {hubs.map(h => (
                      <option key={h.id} value={h.id}>
                        {h.id} — {h.name}{h.parentDistrict ? ` (${h.parentDistrict} Zone)` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <PhotoUploadField
              label="Profile Photo (Live / Gallery)"
              hint="Clear front-facing photo of yourself"
              value={profilePhotoUrl}
              uploading={uploadingKey === 'profile'}
              capture="user"
              onPickFile={file => handlePhotoUpload('profile', file, setProfilePhotoUrl)}
            />
          </section>

          {/* Identity & License Documents */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
            <h2 className="text-xs font-black uppercase tracking-wider text-[#007f66]">
              2. Identity &amp; License Documents
            </h2>

            <div className="space-y-3 pb-3 border-b border-slate-100">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Driving License Number *</span>
                <input
                  type="text"
                  required
                  value={dlNumber}
                  onChange={e => setDlNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. KL1120200012345"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold uppercase"
                />
              </label>
              <PhotoUploadField
                label="Driving License — Front Side"
                hint="Clear photo of the front side showing photo & license number"
                value={dlPhotoUrl}
                uploading={uploadingKey === 'dlFront'}
                onPickFile={file => handlePhotoUpload('dlFront', file, setDlPhotoUrl)}
              />
              <PhotoUploadField
                label="Driving License — Back Side"
                hint="Clear photo of the back side showing validity & address"
                value={dlBackPhotoUrl}
                uploading={uploadingKey === 'dlBack'}
                onPickFile={file => handlePhotoUpload('dlBack', file, setDlBackPhotoUrl)}
              />
            </div>

            <div className="space-y-3 pb-3 border-b border-slate-100">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">
                  Aadhaar Card Number (12 digits) *
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={12}
                  value={aadhaarNumber}
                  onChange={e => setAadhaarNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  placeholder="12-digit Aadhaar number"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold"
                />
              </label>
              <PhotoUploadField
                label="Aadhaar Card — Front Side"
                hint="Clear front photo showing Aadhaar number & photo"
                value={aadhaarPhotoUrl}
                uploading={uploadingKey === 'aadhaarFront'}
                onPickFile={file => handlePhotoUpload('aadhaarFront', file, setAadhaarPhotoUrl)}
              />
              <PhotoUploadField
                label="Aadhaar Card — Back Side"
                hint="Back side showing address · Stored privately for Manager verification only"
                value={aadhaarBackPhotoUrl}
                uploading={uploadingKey === 'aadhaarBack'}
                onPickFile={file => handlePhotoUpload('aadhaarBack', file, setAadhaarBackPhotoUrl)}
              />
            </div>

            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">PAN Card Number *</span>
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={panNumber}
                  onChange={e => setPanNumber(e.target.value.toUpperCase().slice(0, 10))}
                  placeholder="e.g. ABCDE1234F"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold uppercase"
                />
              </label>
              <PhotoUploadField
                label="PAN Card — Front Side Only"
                hint="Clear front side of your PAN Card"
                value={panPhotoUrl}
                uploading={uploadingKey === 'panFront'}
                onPickFile={file => handlePhotoUpload('panFront', file, setPanPhotoUrl)}
              />
            </div>
          </section>

          {/* Bank Account Details */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-2xs">
            <h2 className="text-xs font-black uppercase tracking-wider text-[#007f66]">
              3. Bank Account Details (For Payouts)
            </h2>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Account Holder Name *</span>
              <input
                type="text"
                required
                value={bankAccountHolder}
                onChange={e => setBankAccountHolder(e.target.value)}
                placeholder="Name as per bank passbook"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">Account Number *</span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={bankAccountNumber}
                  onChange={e => setBankAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 30))}
                  placeholder="Bank account number"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-700">IFSC Code *</span>
                <input
                  type="text"
                  required
                  maxLength={15}
                  value={bankIfsc}
                  onChange={e => setBankIfsc(e.target.value.toUpperCase().slice(0, 15))}
                  placeholder="e.g. SBIN0001234"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-mono font-bold uppercase"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Bank Name *</span>
              <input
                type="text"
                required
                value={bankName}
                onChange={e => setBankName(e.target.value)}
                placeholder="e.g. State Bank of India / Federal Bank"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold"
              />
            </label>
          </section>

          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-bold text-red-700">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-bold text-emerald-800">
              {successMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || Boolean(uploadingKey)}
            className="w-full h-12 rounded-2xl bg-[#007f66] hover:bg-[#006b56] disabled:opacity-60 text-white font-black text-sm shadow-lg cursor-pointer"
          >
            {submitting ? 'Submitting KYC...' : 'Submit KYC for Manager Approval'}
          </button>
        </form>
      </div>
    </div>
  );
}
