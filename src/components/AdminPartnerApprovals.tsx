import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  formatRiderId,
  getRiderIdParts,
  isValidPartnerEmail,
  makeEmailRefId,
  makePhoneRefId,
  maskAadhaar,
  maskBankAccount,
  maskPan,
  nextRiderSeriesAndCounter,
  normalizePartnerEmail,
  normalizePartnerPhone,
  resolveParentDistrictHub,
  safeAvatarUrl,
  type DeliveryHub,
  type DeliveryPartnerKyc,
  type DeliveryPartnerRef,
  type DeliveryPartnerStatus,
} from '../utils/deliveryPartnerTypes';
import {
  transferPartnerToZone,
  updatePartnerMobileNumber,
} from '../utils/deliveryPartnerAdminActions';
import DistrictZoneSelector from './DistrictZoneSelector';

interface AdminPartnerApprovalsProps {
  showToast: (text: string, type?: 'success' | 'error') => void;
  deliveryHubs: DeliveryHub[];
}

const MANAGER_EMAIL = 'libinvincent310@gmail.com';

export default function AdminPartnerApprovals({
  showToast,
  deliveryHubs,
}: AdminPartnerApprovalsProps) {
  const { user, signInWithGoogle, signingIn } = useAuth();
  const isManagerAuthed =
    Boolean(user?.email) &&
    user!.email!.trim().toLowerCase() === MANAGER_EMAIL;

  const activeHubs = deliveryHubs.filter(h => h && h.active !== false);

  const [applications, setApplications] = useState<DeliveryPartnerKyc[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | DeliveryPartnerStatus>('PENDING');
  const [selectedPartner, setSelectedPartner] = useState<DeliveryPartnerKyc | null>(null);
  const [selectedHubDraft, setSelectedHubDraft] = useState<string>('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [revealIds, setRevealIds] = useState(false);
  const [editingPhonePartner, setEditingPhonePartner] = useState<DeliveryPartnerKyc | null>(null);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  useEffect(() => {
    if (!isManagerAuthed) {
      setApplications([]);
      return;
    }
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'delivery_partners'),
      snap => {
        const list = snap.docs
          .map(d => d.data() as DeliveryPartnerKyc)
          .filter(p => p && p.uid)
          .sort(
            (a, b) =>
              new Date(b.updatedAt || b.submittedAt || 0).getTime() -
              new Date(a.updatedAt || a.submittedAt || 0).getTime()
          );
        setApplications(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
        showToast('Could not load KYC applications. Verify manager sign-in.', 'error');
      }
    );
    return () => unsub();
  }, [isManagerAuthed, showToast]);

  const counts = {
    PENDING: applications.filter(a => a.status === 'PENDING').length,
    APPROVED: applications.filter(a => a.status === 'APPROVED').length,
    REJECTED: applications.filter(a => a.status === 'REJECTED').length,
  };

  const filtered = applications.filter(a =>
    statusFilter === 'ALL' ? true : a.status === statusFilter
  );

  const resolveHubChoice = (partner: DeliveryPartnerKyc, explicitHubId?: string) => {
    const pickId = explicitHubId || partner.hubId || partner.preferredHubId || activeHubs[0]?.id || '';
    const found = deliveryHubs.find(h => h.id === pickId);
    return {
      hubId: found ? found.id : pickId,
      hubName: found ? found.name : partner.hubName || partner.preferredHubName || '',
    };
  };

  /**
   * Approves partner atomically using Firestore runTransaction:
   * - Generates unique Rider ID [First][Series2Digits][Last][Counter4Digits] (rolls 0999 -> series+1 0001)
   * - Locks/assigns Location/Hub Brand ID
   * - Syncs delivery_partners + phone/email delivery_partner_refs
   */
  const handleApprove = async (partner: DeliveryPartnerKyc, chosenHubId?: string) => {
    const { hubId, hubName } = resolveHubChoice(partner, chosenHubId);
    if (deliveryHubs.length > 0 && !hubId) {
      showToast('Please select a Location / Hub before approving.', 'error');
      return;
    }

    setUpdatingId(partner.uid);
    try {
      const phone10 = normalizePartnerPhone(partner.phone);
      const emailNorm = normalizePartnerEmail(partner.email);
      const emailRefId = isValidPartnerEmail(emailNorm) ? await makeEmailRefId(emailNorm) : '';
      const phoneRefId = phone10.length >= 8 ? makePhoneRefId(phone10) : '';

      const { first, last, counterKey } = getRiderIdParts(partner.fullName);
      const counterRef = doc(db, 'rider_counters', counterKey);
      const partnerDocRef = doc(db, 'delivery_partners', partner.uid);

      let finalRiderId = partner.riderId || '';

      await runTransaction(db, async tx => {
        const partnerSnap = await tx.get(partnerDocRef);
        const existingPartnerData = partnerSnap.exists()
          ? (partnerSnap.data() as DeliveryPartnerKyc)
          : partner;

        if (existingPartnerData.riderId) {
          finalRiderId = existingPartnerData.riderId;
        } else {
          const counterSnap = await tx.get(counterRef);
          const prevSeries = counterSnap.exists() ? Number(counterSnap.data().series) : 1;
          const prevCounter = counterSnap.exists() ? Number(counterSnap.data().counter) : 0;
          const next = nextRiderSeriesAndCounter(prevSeries, prevCounter);
          finalRiderId = formatRiderId(first, last, next.series, next.counter);

          tx.set(counterRef, {
            series: next.series,
            counter: next.counter,
            updatedAt: new Date().toISOString(),
          });
        }

        const nowIso = new Date().toISOString();

        tx.update(partnerDocRef, {
          status: 'APPROVED',
          riderId: finalRiderId,
          hubId: hubId || '',
          hubName: hubName || '',
          rejectionReason: '',
          reviewedAt: nowIso,
          updatedAt: nowIso,
        });

        const refPayload: DeliveryPartnerRef = {
          partnerId: partner.uid,
          riderId: finalRiderId,
          preferredHubId: existingPartnerData.preferredHubId || '',
          preferredHubName: existingPartnerData.preferredHubName || '',
          hubId: hubId || '',
          hubName: hubName || '',
          fullName: partner.fullName.trim().slice(0, 120),
          phone: phone10 || partner.phone,
          email: emailNorm || 'pending@partner.local',
          vehicleType: partner.vehicleType.trim().slice(0, 40),
          status: 'APPROVED',
          rejectionReason: '',
          avatarUrl: safeAvatarUrl(partner.profilePhotoUrl),
          updatedAt: nowIso,
        };

        if (phoneRefId) {
          tx.set(doc(db, 'delivery_partner_refs', phoneRefId), refPayload);
        }
        if (emailRefId) {
          tx.set(doc(db, 'delivery_partner_refs', emailRefId), refPayload);
        }
      });

      showToast(
        `Approved ${partner.fullName} · ID: ${finalRiderId}${hubId ? ` · Hub: ${hubId}` : ''}`
      );
      setSelectedPartner(null);
      setRejectionReason('');
      setRevealIds(false);
    } catch {
      showToast('Failed to approve partner & generate Rider ID.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleReject = async (partner: DeliveryPartnerKyc) => {
    setUpdatingId(partner.uid);
    try {
      const nowIso = new Date().toISOString();
      const reason = rejectionReason.trim().slice(0, 400);
      const batch = writeBatch(db);

      batch.update(doc(db, 'delivery_partners', partner.uid), {
        status: 'REJECTED',
        rejectionReason: reason,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      });

      const phone10 = normalizePartnerPhone(partner.phone);
      const emailNorm = normalizePartnerEmail(partner.email);
      const refPayload: DeliveryPartnerRef = {
        partnerId: partner.uid,
        ...(partner.riderId ? { riderId: partner.riderId } : {}),
        preferredHubId: partner.preferredHubId || '',
        preferredHubName: partner.preferredHubName || '',
        hubId: partner.hubId || '',
        hubName: partner.hubName || '',
        fullName: partner.fullName.trim().slice(0, 120),
        phone: phone10 || partner.phone,
        email: emailNorm || 'pending@partner.local',
        vehicleType: partner.vehicleType.trim().slice(0, 40),
        status: 'REJECTED',
        rejectionReason: reason,
        avatarUrl: safeAvatarUrl(partner.profilePhotoUrl),
        updatedAt: nowIso,
      };

      if (phone10.length >= 8) {
        batch.set(doc(db, 'delivery_partner_refs', makePhoneRefId(phone10)), refPayload);
      }
      if (isValidPartnerEmail(emailNorm)) {
        const emailRefId = await makeEmailRefId(emailNorm);
        batch.set(doc(db, 'delivery_partner_refs', emailRefId), refPayload);
      }

      await batch.commit();
      showToast(`Rejected ${partner.fullName}.`);
      setSelectedPartner(null);
      setRejectionReason('');
      setRevealIds(false);
    } catch {
      showToast('Failed to reject application.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  /**
   * Live Hub Transfer for already-APPROVED partner (keeps existing Rider ID).
   * Immediately updates delivery_partner_refs so the partner's live feed switches hubs.
   */
  const handleTransferHub = async (partner: DeliveryPartnerKyc, nextHubId: string) => {
    setUpdatingId(partner.uid);
    try {
      const res = await transferPartnerToZone({
        partner,
        nextHubId,
        deliveryHubs,
      });
      setSelectedPartner(prev =>
        prev && prev.uid === partner.uid
          ? { ...prev, hubId: res.hubId, hubName: res.hubName }
          : prev
      );
      showToast(`Transferred ${partner.fullName} to ${res.hubId} (${res.hubName}).`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to transfer partner zone.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSaveEditedPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPhonePartner) return;
    setSavingPhone(true);
    try {
      const res = await updatePartnerMobileNumber({
        partner: editingPhonePartner,
        newPhoneRaw: phoneDraft,
        existingPartners: applications,
      });
      if (!res.changed) {
        showToast('Mobile number is unchanged.');
        setEditingPhonePartner(null);
        return;
      }
      setSelectedPartner(prev =>
        prev && prev.uid === editingPhonePartner.uid
          ? { ...prev, phone: res.newPhone }
          : prev
      );
      showToast(
        `Updated mobile for ${editingPhonePartner.fullName} to ${res.newPhone}.`
      );
      setEditingPhonePartner(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update mobile number.', 'error');
    } finally {
      setSavingPhone(false);
    }
  };

  if (!isManagerAuthed) {
    return (
      <div className="bg-white rounded-xl border border-amber-200 p-6 text-center space-y-3 shadow-xs">
        <p className="text-2xl">🛡️</p>
        <h3 className="font-extrabold text-sm text-gray-900">
          Manager Verification Required for KYC Records
        </h3>
        <p className="text-xs text-gray-600 max-w-md mx-auto">
          To protect applicant Aadhaar, PAN, Driving License, and bank account details, sign in with the Manager Google account (<strong>{MANAGER_EMAIL}</strong>) to review, assign hubs, and approve applications.
        </p>
        <button
          type="button"
          disabled={signingIn}
          onClick={() => {
            void signInWithGoogle();
          }}
          className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-xs cursor-pointer"
        >
          {signingIn ? 'Signing In...' : 'Sign In as Manager (Google)'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="bg-white rounded-xl border border-gray-200 p-3.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div>
          <h3 className="font-extrabold text-sm text-gray-900">
            Delivery Partner Approvals, Rider IDs &amp; Hub Assignment
          </h3>
          <p className="text-[11px] text-gray-500">
            Approving assigns the selected Brand/Hub ID and auto-generates a unique Rider ID (e.g. <span className="font-mono font-bold">A01L0001</span>).
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'PENDING' as const, label: `Pending (${counts.PENDING})` },
              { id: 'APPROVED' as const, label: `Approved (${counts.APPROVED})` },
              { id: 'REJECTED' as const, label: `Rejected (${counts.REJECTED})` },
              { id: 'ALL' as const, label: `All (${applications.length})` },
            ]
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg font-extrabold text-[11px] cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 font-bold">
          Loading KYC applications...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center space-y-1">
          <p className="text-2xl">📋</p>
          <p className="font-extrabold text-gray-800">
            No {statusFilter === 'ALL' ? '' : statusFilter} KYC Applications
          </p>
          <p className="text-[11px] text-gray-500">
            Submitted partner registrations will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map(partner => {
            const hubBadge = partner.hubId || partner.preferredHubId || '';
            const hubLabel = partner.hubName || partner.preferredHubName || '';
            return (
              <div
                key={partner.uid}
                className={`bg-white rounded-xl border p-3.5 shadow-2xs space-y-2.5 ${
                  partner.status === 'PENDING'
                    ? 'border-amber-300'
                    : partner.status === 'APPROVED'
                      ? 'border-emerald-200'
                      : 'border-red-200'
                }`}
              >
                <div className="flex items-start gap-3">
                  <img
                    src={partner.profilePhotoUrl}
                    alt={partner.fullName}
                    className="w-12 h-12 rounded-xl object-cover border border-gray-200 shrink-0 bg-gray-100"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-extrabold text-sm text-gray-900 truncate">
                        {partner.fullName}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase shrink-0 ${
                          partner.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : partner.status === 'REJECTED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {partner.status}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-gray-600 truncate">
                      {partner.phone} · {partner.vehicleType}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {partner.riderId && (
                        <span className="font-mono text-[10px] font-black px-2 py-0.5 rounded bg-slate-900 text-amber-300">
                          ID: {partner.riderId}
                        </span>
                      )}
                      {hubBadge && (
                        <span className="font-mono text-[10px] font-black px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {partner.hubId ? 'ZONE' : 'REQ'}: {hubBadge}{hubLabel ? ` · ${hubLabel}` : ''}
                          {(() => {
                            const pDist = resolveParentDistrictHub(hubBadge, deliveryHubs);
                            return pDist && pDist.id !== hubBadge ? ` (${pDist.name})` : '';
                          })()}
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] font-mono text-gray-500 truncate mt-1">
                      {partner.aadhaarNumber || partner.panNumber
                        ? `Aadhaar: ${maskAadhaar(partner.aadhaarNumber)} · PAN: ${maskPan(partner.panNumber)}`
                        : 'KYC Photos: DL (F/B) · Aadhaar (F/B) · PAN (Front)'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => {
                      const init = resolveHubChoice(partner);
                      setSelectedPartner(partner);
                      setSelectedHubDraft(init.hubId);
                      setRejectionReason(partner.rejectionReason || '');
                      setRevealIds(false);
                    }}
                    className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    {partner.status === 'APPROVED' ? 'Transfer Zone / KYC' : 'Assign Zone & Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPhonePartner(partner);
                      setPhoneDraft(normalizePartnerPhone(partner.phone));
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    📱 Edit Mobile
                  </button>
                  {partner.status !== 'APPROVED' && (
                    <button
                      type="button"
                      disabled={updatingId === partner.uid}
                      onClick={() => handleApprove(partner)}
                      className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Approve
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full KYC Document Inspection + Hub Assignment / Transfer Modal */}
      {selectedPartner && (
        <div
          className="fixed inset-0 z-[230] bg-black/65 flex items-center justify-center p-3 overflow-y-auto"
          onClick={() => setSelectedPartner(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-gray-200 pb-3">
              <div>
                <h3 className="font-black text-base text-gray-900">
                  KYC Verification · {selectedPartner.fullName}
                </h3>
                <p className="text-[11px] text-gray-500">
                  {selectedPartner.email} · {selectedPartner.phone} · {selectedPartner.vehicleType}
                </p>
                {selectedPartner.riderId && (
                  <p className="mt-1 font-mono text-[11px] font-black text-emerald-700">
                    Generated Rider ID: {selectedPartner.riderId}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedPartner(null)}
                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Uploaded Photos Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { label: 'Profile Photo', url: selectedPartner.profilePhotoUrl },
                { label: 'Driving License (Front)', url: selectedPartner.dlPhotoUrl },
                ...(selectedPartner.dlBackPhotoUrl
                  ? [{ label: 'Driving License (Back)', url: selectedPartner.dlBackPhotoUrl }]
                  : []),
                { label: 'Aadhaar Card (Front)', url: selectedPartner.aadhaarPhotoUrl },
                ...(selectedPartner.aadhaarBackPhotoUrl
                  ? [{ label: 'Aadhaar Card (Back)', url: selectedPartner.aadhaarBackPhotoUrl }]
                  : []),
                { label: 'PAN Card (Front)', url: selectedPartner.panPhotoUrl },
              ].map(docImg => (
                <a
                  key={docImg.label}
                  href={docImg.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-xl border border-gray-200 overflow-hidden bg-gray-50 hover:border-emerald-500"
                >
                  <img
                    src={docImg.url}
                    alt={docImg.label}
                    className="w-full h-28 object-cover"
                  />
                  <p className="px-2 py-1 text-[10.5px] font-bold text-gray-700 text-center">
                    {docImg.label}
                  </p>
                </a>
              ))}
            </div>

            {/* Sensitive IDs & Bank Details */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-black text-[11px] uppercase tracking-wider text-slate-600">
                  Submitted ID &amp; Bank Details
                </p>
                <button
                  type="button"
                  onClick={() => setRevealIds(v => !v)}
                  className="text-[11px] font-extrabold text-emerald-700 underline cursor-pointer"
                >
                  {revealIds ? 'Mask IDs' : 'Reveal for Verification'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {selectedPartner.dlNumber && (
                  <p>
                    <span className="font-bold text-slate-500">DL No:</span>{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {selectedPartner.dlNumber}
                    </span>
                  </p>
                )}
                {selectedPartner.aadhaarNumber && (
                  <p>
                    <span className="font-bold text-slate-500">Aadhaar:</span>{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {revealIds
                        ? selectedPartner.aadhaarNumber
                        : maskAadhaar(selectedPartner.aadhaarNumber)}
                    </span>
                  </p>
                )}
                {selectedPartner.panNumber && (
                  <p>
                    <span className="font-bold text-slate-500">PAN:</span>{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {revealIds ? selectedPartner.panNumber : maskPan(selectedPartner.panNumber)}
                    </span>
                  </p>
                )}
                <p>
                  <span className="font-bold text-slate-500">Bank:</span>{' '}
                  <span className="font-bold text-slate-900">{selectedPartner.bankName}</span>
                </p>
                <p>
                  <span className="font-bold text-slate-500">Account Holder:</span>{' '}
                  <span className="font-bold text-slate-900">
                    {selectedPartner.bankAccountHolder}
                  </span>
                </p>
                <p>
                  <span className="font-bold text-slate-500">Account No:</span>{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {revealIds
                      ? selectedPartner.bankAccountNumber
                      : maskBankAccount(selectedPartner.bankAccountNumber)}
                  </span>
                </p>
                <p>
                  <span className="font-bold text-slate-500">IFSC:</span>{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {selectedPartner.bankIfsc}
                  </span>
                </p>
              </div>
            </div>

            {/* Location / District & Zone Code Assignment or Transfer */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-black text-[11px] uppercase tracking-wider text-emerald-900">
                  📍 Assign / Transfer District &amp; Zone Code
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPhonePartner(selectedPartner);
                    setPhoneDraft(normalizePartnerPhone(selectedPartner.phone));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-gray-100 border border-emerald-300 text-emerald-900 font-bold text-[10.5px] cursor-pointer"
                >
                  📱 Edit Mobile ({selectedPartner.phone})
                </button>
              </div>
              {selectedPartner.preferredHubId && (
                <p className="text-[11px] text-emerald-800 font-semibold">
                  Partner requested: <strong>{selectedPartner.preferredHubId}</strong>
                  {selectedPartner.preferredHubName ? ` (${selectedPartner.preferredHubName})` : ''}
                </p>
              )}
              {deliveryHubs.length === 0 ? (
                <p className="text-[11px] text-amber-800 font-semibold">
                  No Locations/Hubs configured yet. Add hubs under the <strong>📍 Districts / Hubs</strong> tab.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <DistrictZoneSelector
                    deliveryHubs={deliveryHubs}
                    selectedHubId={selectedHubDraft}
                    onChangeHubId={setSelectedHubDraft}
                  />
                  {selectedPartner.status === 'APPROVED' && (
                    <button
                      type="button"
                      disabled={
                        updatingId === selectedPartner.uid ||
                        !selectedHubDraft ||
                        selectedHubDraft === selectedPartner.hubId
                      }
                      onClick={() => handleTransferHub(selectedPartner, selectedHubDraft)}
                      className="w-full h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-extrabold text-xs cursor-pointer"
                    >
                      Transfer Rider to Selected Zone / District Now
                    </button>
                  )}
                </div>
              )}
            </div>

            <label className="block space-y-1">
              <span className="font-bold text-gray-700">
                Rejection Reason (optional — shown to applicant if rejected)
              </span>
              <input
                type="text"
                maxLength={400}
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                placeholder="e.g. Blurry DL photo, please re-upload clear image"
                className="w-full h-9 px-3 rounded-lg border border-gray-300 bg-gray-50"
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={updatingId === selectedPartner.uid}
                onClick={() => handleApprove(selectedPartner, selectedHubDraft)}
                className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {updatingId === selectedPartner.uid
                  ? 'Updating...'
                  : selectedPartner.riderId
                    ? '✓ Save / Keep Approved'
                    : '✓ Approve & Generate Rider ID'}
              </button>
              <button
                type="button"
                disabled={updatingId === selectedPartner.uid}
                onClick={() => handleReject(selectedPartner)}
                className="flex-1 h-10 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                ✕ Reject Application
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit Mobile Number Modal */}
      {editingPhonePartner && (
        <div
          className="fixed inset-0 z-[245] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => !savingPhone && setEditingPhonePartner(null)}
        >
          <form
            onSubmit={handleSaveEditedPhone}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-sm p-4 sm:p-5 space-y-3.5 shadow-2xl border border-gray-200"
          >
            <div className="flex items-start justify-between gap-2 border-b border-gray-200 pb-2.5">
              <div>
                <h4 className="font-black text-sm text-gray-900">Edit Partner Mobile Number</h4>
                <p className="text-[11px] text-gray-500">
                  Partner: <strong>{editingPhonePartner.fullName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPhonePartner(null)}
                className="w-7 h-7 rounded-full bg-gray-100 font-bold text-gray-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <label className="block space-y-1">
              <span className="font-bold text-gray-700 text-[11px]">
                New 10-Digit Mobile Number *
              </span>
              <input
                type="tel"
                required
                maxLength={10}
                value={phoneDraft}
                onChange={e => setPhoneDraft(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile number"
                className="w-full h-10 px-3 rounded-xl border border-gray-300 bg-gray-50 focus:bg-white font-mono font-bold text-sm"
              />
            </label>

            <p className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-2 font-semibold">
              Prevents duplicate numbers across all partners. Login access switches immediately to the updated number.
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={savingPhone}
                onClick={() => setEditingPhonePartner(null)}
                className="flex-1 h-9 rounded-xl bg-gray-100 font-bold text-gray-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPhone || phoneDraft.length !== 10}
                className="flex-[1.5] h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {savingPhone ? 'Updating...' : '✓ Save Mobile Number'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
