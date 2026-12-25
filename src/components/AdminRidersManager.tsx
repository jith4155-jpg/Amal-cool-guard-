import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  normalizeHubId,
  normalizePartnerPhone,
  resolveParentDistrictHub,
  type DeliveryHub,
  type DeliveryPartnerKyc,
} from '../utils/deliveryPartnerTypes';
import type { LocalDeliveryBoy } from '../utils/groceryStore';
import type { StorePaymentSettings } from '../utils/storeSync';
import {
  transferPartnerToZone,
  updatePartnerMobileNumber,
} from '../utils/deliveryPartnerAdminActions';
import DistrictZoneSelector from './DistrictZoneSelector';

const MANAGER_EMAIL = 'libinvincent310@gmail.com';

interface AdminRidersManagerProps {
  deliveryHubs: DeliveryHub[];
  paymentSettings: StorePaymentSettings;
  savePaymentSettingsDirect: (
    nextSettings:
      | StorePaymentSettings
      | ((prev: StorePaymentSettings) => StorePaymentSettings),
    successMsg?: string
  ) => Promise<void>;
  showToast: (text: string, type?: 'success' | 'error') => void;
}

export default function AdminRidersManager({
  deliveryHubs,
  paymentSettings,
  savePaymentSettingsDirect,
  showToast,
}: AdminRidersManagerProps) {
  const { user, signInWithGoogle, signingIn } = useAuth();
  const isManagerAuthed =
    Boolean(user?.email) && user!.email!.trim().toLowerCase() === MANAGER_EMAIL;

  const activeHubs = deliveryHubs.filter(h => h && h.active !== false);
  const deliveryBoys: LocalDeliveryBoy[] = Array.isArray(paymentSettings.localDeliveryBoys)
    ? paymentSettings.localDeliveryBoys
    : [];

  // Live KYC partners list from Firestore (when manager signed in)
  const [kycPartners, setKycPartners] = useState<DeliveryPartnerKyc[]>([]);
  const [loadingKyc, setLoadingKyc] = useState(false);

  // Add Local Rider Form state
  const [newRiderName, setNewRiderName] = useState('');
  const [newRiderPhone, setNewRiderPhone] = useState('');
  const [newRiderVehicle, setNewRiderVehicle] = useState('Bike Express');
  const [newRiderHubId, setNewRiderHubId] = useState(() => activeHubs[0]?.id || deliveryHubs[0]?.id || '');

  // Shared Action Modals (Transfer Zone / Edit Mobile) for both KYC Partners & Local Riders
  const [transferTarget, setTransferTarget] = useState<
    | { type: 'kyc'; partner: DeliveryPartnerKyc }
    | { type: 'local'; rider: LocalDeliveryBoy }
    | null
  >(null);
  const [transferHubDraft, setTransferHubDraft] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  const [phoneTarget, setPhoneTarget] = useState<
    | { type: 'kyc'; partner: DeliveryPartnerKyc }
    | { type: 'local'; rider: LocalDeliveryBoy }
    | null
  >(null);
  const [phoneDraft, setPhoneDraft] = useState('');

  useEffect(() => {
    if (!isManagerAuthed) {
      setKycPartners([]);
      return;
    }
    setLoadingKyc(true);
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
        setKycPartners(list);
        setLoadingKyc(false);
      },
      () => {
        setLoadingKyc(false);
      }
    );
    return () => unsub();
  }, [isManagerAuthed]);

  const describeHub = (hubId?: string, hubName?: string) => {
    const clean = normalizeHubId(hubId || '');
    if (!clean) return { zoneLabel: 'Unassigned', districtLabel: '' };
    const matched = deliveryHubs.find(h => h.id === clean);
    const parent = matched ? resolveParentDistrictHub(matched, deliveryHubs) : null;
    const place = matched?.name || hubName || clean;
    const dist =
      parent && parent.id !== clean ? parent.name : matched?.district || '';
    return {
      zoneLabel: `${clean} · ${place}`,
      districtLabel: dist,
    };
  };

  const handleAddLocalRider = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newRiderName.trim().slice(0, 80);
    const cleanPhone10 = normalizePartnerPhone(newRiderPhone);
    if (!cleanName) {
      showToast('Enter rider name.', 'error');
      return;
    }
    if (cleanPhone10.length !== 10) {
      showToast('Enter a valid 10-digit mobile number.', 'error');
      return;
    }
    const dupLocal = deliveryBoys.find(
      b => normalizePartnerPhone(b.phone) === cleanPhone10
    );
    if (dupLocal) {
      showToast(`Mobile ${cleanPhone10} is already assigned to "${dupLocal.name}".`, 'error');
      return;
    }
    const dupKyc = kycPartners.find(
      p => normalizePartnerPhone(p.phone) === cleanPhone10
    );
    if (dupKyc) {
      showToast(
        `Mobile ${cleanPhone10} is already used by KYC partner "${dupKyc.fullName}".`,
        'error'
      );
      return;
    }

    const chosenHub = deliveryHubs.find(h => h.id === newRiderHubId);
    const rider: LocalDeliveryBoy = {
      id: `dboy_${Date.now()}`,
      name: cleanName,
      phone: cleanPhone10,
      vehicle: newRiderVehicle.trim().slice(0, 50) || 'Bike Express',
      ...(chosenHub ? { hubId: chosenHub.id, hubName: chosenHub.name } : {}),
    };
    const nextRiders = [...deliveryBoys, rider].slice(0, 100);
    await savePaymentSettingsDirect(
      prev => ({ ...prev, localDeliveryBoys: nextRiders }),
      `✓ Added rider "${rider.name}"${chosenHub ? ` to ${chosenHub.id} (${chosenHub.name})` : ''}!`
    );
    setNewRiderName('');
    setNewRiderPhone('');
  };

  const handleRemoveDeliveryBoy = async (riderId: string) => {
    const nextRiders = deliveryBoys.filter(b => b.id !== riderId);
    await savePaymentSettingsDirect(
      prev => ({ ...prev, localDeliveryBoys: nextRiders }),
      '✓ Removed local rider.'
    );
  };

  const handleConfirmTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferHubDraft) return;
    setSavingAction(true);
    try {
      if (transferTarget.type === 'kyc') {
        const res = await transferPartnerToZone({
          partner: transferTarget.partner,
          nextHubId: transferHubDraft,
          deliveryHubs,
        });
        // Sync matching localDeliveryBoys entry if any exists
        const partnerPhone = normalizePartnerPhone(transferTarget.partner.phone);
        if (
          deliveryBoys.some(
            b =>
              normalizePartnerPhone(b.phone) === partnerPhone ||
              (transferTarget.partner.riderId && b.riderId === transferTarget.partner.riderId)
          )
        ) {
          await savePaymentSettingsDirect(
            prev => ({
              ...prev,
              localDeliveryBoys: (prev.localDeliveryBoys || []).map(b =>
                normalizePartnerPhone(b.phone) === partnerPhone ||
                (transferTarget.partner.riderId && b.riderId === transferTarget.partner.riderId)
                  ? { ...b, hubId: res.hubId, hubName: res.hubName }
                  : b
              ),
            }),
            `✓ Transferred ${transferTarget.partner.fullName} to ${res.hubId} (${res.hubName})!`
          );
        } else {
          showToast(
            `✓ Transferred ${transferTarget.partner.fullName} to ${res.hubId} (${res.hubName})!`
          );
        }
      } else {
        const hub = deliveryHubs.find(h => h.id === normalizeHubId(transferHubDraft));
        if (!hub) {
          showToast('Select a valid District / Zone.', 'error');
          return;
        }
        await savePaymentSettingsDirect(
          prev => ({
            ...prev,
            localDeliveryBoys: (prev.localDeliveryBoys || []).map(b =>
              b.id === transferTarget.rider.id
                ? { ...b, hubId: hub.id, hubName: hub.name }
                : b
            ),
          }),
          `✓ Transferred ${transferTarget.rider.name} to ${hub.id} (${hub.name})!`
        );
      }
      setTransferTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to transfer zone.', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  const handleConfirmPhoneEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneTarget) return;
    const newPhone10 = normalizePartnerPhone(phoneDraft);
    if (newPhone10.length !== 10) {
      showToast('Enter a valid 10-digit mobile number.', 'error');
      return;
    }

    setSavingAction(true);
    try {
      if (phoneTarget.type === 'kyc') {
        // Also check local riders for duplicate
        const dupLocal = deliveryBoys.find(
          b =>
            normalizePartnerPhone(b.phone) === newPhone10 &&
            normalizePartnerPhone(b.phone) !== normalizePartnerPhone(phoneTarget.partner.phone)
        );
        if (dupLocal) {
          showToast(
            `Mobile ${newPhone10} is already used by local rider "${dupLocal.name}".`,
            'error'
          );
          return;
        }
        const res = await updatePartnerMobileNumber({
          partner: phoneTarget.partner,
          newPhoneRaw: newPhone10,
          existingPartners: kycPartners,
        });
        if (!res.changed) {
          showToast('Mobile number is unchanged.');
          setPhoneTarget(null);
          return;
        }
        // Keep matching localDeliveryBoys entry updated if present
        if (
          deliveryBoys.some(
            b =>
              normalizePartnerPhone(b.phone) === res.oldPhone ||
              (phoneTarget.partner.riderId && b.riderId === phoneTarget.partner.riderId)
          )
        ) {
          await savePaymentSettingsDirect(
            prev => ({
              ...prev,
              localDeliveryBoys: (prev.localDeliveryBoys || []).map(b =>
                normalizePartnerPhone(b.phone) === res.oldPhone ||
                (phoneTarget.partner.riderId && b.riderId === phoneTarget.partner.riderId)
                  ? { ...b, phone: res.newPhone }
                  : b
              ),
            }),
            `✓ Updated mobile for ${phoneTarget.partner.fullName} to ${res.newPhone}!`
          );
        } else {
          showToast(
            `✓ Updated mobile for ${phoneTarget.partner.fullName} to ${res.newPhone}! Login credentials synced.`
          );
        }
      } else {
        const oldPhone10 = normalizePartnerPhone(phoneTarget.rider.phone);
        if (newPhone10 === oldPhone10) {
          showToast('Mobile number is unchanged.');
          setPhoneTarget(null);
          return;
        }
        const dupLocal = deliveryBoys.find(
          b => b.id !== phoneTarget.rider.id && normalizePartnerPhone(b.phone) === newPhone10
        );
        if (dupLocal) {
          showToast(
            `Mobile ${newPhone10} is already registered to "${dupLocal.name}".`,
            'error'
          );
          return;
        }
        const dupKyc = kycPartners.find(
          p => normalizePartnerPhone(p.phone) === newPhone10
        );
        if (dupKyc) {
          showToast(
            `Mobile ${newPhone10} is already used by KYC partner "${dupKyc.fullName}".`,
            'error'
          );
          return;
        }
        await savePaymentSettingsDirect(
          prev => ({
            ...prev,
            localDeliveryBoys: (prev.localDeliveryBoys || []).map(b =>
              b.id === phoneTarget.rider.id ? { ...b, phone: newPhone10 } : b
            ),
          }),
          `✓ Updated mobile for ${phoneTarget.rider.name} to ${newPhone10}!`
        );
      }
      setPhoneTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update mobile number.', 'error');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Section A: KYC Approved & Registered Partners (Live /delivery Portal Fleet) */}
      <div className="bg-white p-3.5 rounded-xl border border-gray-200 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
              🛵 Active KYC Delivery Partners ({kycPartners.length})
            </h3>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Transfer any rider between zones or districts, or update their registered login mobile number.
            </p>
          </div>
          {!isManagerAuthed && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold text-[11px] cursor-pointer"
            >
              {signingIn ? 'Signing In...' : 'Sign In as Manager (Google) to Manage Fleet'}
            </button>
          )}
        </div>

        {!isManagerAuthed ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 font-semibold">
            Sign in with <strong>{MANAGER_EMAIL}</strong> to view KYC delivery partners, switch their Zone / District live, and edit their mobile numbers.
          </div>
        ) : loadingKyc ? (
          <div className="p-4 text-center text-gray-500 font-bold">Loading riders...</div>
        ) : kycPartners.length === 0 ? (
          <div className="p-4 text-center text-gray-500 font-semibold">
            No KYC-registered riders yet. Applications appear here once submitted via KYC Onboarding.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {kycPartners.map(partner => {
              const loc = describeHub(
                partner.hubId || partner.preferredHubId,
                partner.hubName || partner.preferredHubName
              );
              return (
                <div
                  key={partner.uid}
                  className={`p-3 rounded-xl border space-y-2.5 ${
                    partner.status === 'APPROVED'
                      ? 'border-emerald-200 bg-emerald-50/35'
                      : partner.status === 'PENDING'
                        ? 'border-amber-200 bg-amber-50/30'
                        : 'border-red-200 bg-red-50/30'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <img
                      src={partner.profilePhotoUrl}
                      alt={partner.fullName}
                      className="w-10 h-10 rounded-xl object-cover border border-gray-200 shrink-0 bg-gray-100"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-extrabold text-xs sm:text-sm text-gray-900 truncate">
                          {partner.fullName}
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase shrink-0 ${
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
                      <p className="text-[11px] font-bold text-gray-700 mt-0.5">
                        📞 <span className="font-mono">{partner.phone}</span> · {partner.vehicleType}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {partner.riderId && (
                          <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">
                            {partner.riderId}
                          </span>
                        )}
                        <span className="font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-emerald-900">
                          {partner.hubId ? 'ZONE' : 'REQ'}: {loc.zoneLabel}
                          {loc.districtLabel ? ` (${loc.districtLabel})` : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-gray-200/70">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferTarget({ type: 'kyc', partner });
                        setTransferHubDraft(
                          partner.hubId || partner.preferredHubId || activeHubs[0]?.id || ''
                        );
                      }}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[10.5px] cursor-pointer whitespace-nowrap"
                    >
                      📍 Transfer Zone / District
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneTarget({ type: 'kyc', partner });
                        setPhoneDraft(normalizePartnerPhone(partner.phone));
                      }}
                      className="h-8 px-2.5 rounded-lg bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-[10.5px] cursor-pointer whitespace-nowrap"
                    >
                      📱 Edit Mobile
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section B: Local Quick-Assign Riders */}
      <div className="bg-white p-3.5 rounded-xl border border-gray-200 space-y-3 shadow-xs">
        <div>
          <h3 className="font-extrabold text-xs sm:text-sm text-gray-900">
            🧑‍🚀 Local Quick-Dispatch Riders ({deliveryBoys.length})
          </h3>
          <p className="text-[11px] text-gray-500 mt-0.5">
            Add local delivery boys assigned to a specific District &amp; Zone for instant dispatch.
          </p>
        </div>

        <form onSubmit={handleAddLocalRider} className="bg-gray-50 border border-gray-200 rounded-xl p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Rider Name *"
              value={newRiderName}
              onChange={e => setNewRiderName(e.target.value)}
              className="h-9 px-3 rounded-lg border border-gray-300 bg-white font-semibold"
            />
            <input
              type="tel"
              required
              maxLength={10}
              placeholder="10-Digit Mobile *"
              value={newRiderPhone}
              onChange={e => setNewRiderPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              className="h-9 px-3 rounded-lg border border-gray-300 bg-white font-mono font-bold"
            />
            <input
              type="text"
              placeholder="Vehicle (e.g. Bike Express)"
              value={newRiderVehicle}
              onChange={e => setNewRiderVehicle(e.target.value)}
              className="h-9 px-3 rounded-lg border border-gray-300 bg-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="flex-1">
              <DistrictZoneSelector
                deliveryHubs={deliveryHubs}
                selectedHubId={newRiderHubId}
                onChangeHubId={setNewRiderHubId}
              />
            </div>
            <button
              type="submit"
              className="h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-lg px-4 cursor-pointer shrink-0"
            >
              + Add Local Rider
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {deliveryBoys.map(rider => {
            const loc = describeHub(rider.hubId, rider.hubName);
            return (
              <div
                key={rider.id}
                className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/45 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-extrabold text-xs text-gray-900 truncate">{rider.name}</p>
                    <p className="text-[10.5px] text-emerald-900 font-bold truncate">
                      📞 <span className="font-mono">{rider.phone}</span> · {rider.vehicle || 'Bike'}
                    </p>
                    {rider.hubId && (
                      <p className="mt-1 inline-block font-mono text-[10px] font-black px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-emerald-900">
                        {loc.zoneLabel}
                        {loc.districtLabel ? ` (${loc.districtLabel})` : ''}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDeliveryBoy(rider.id)}
                    className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 font-bold text-[10px] cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
                <div className="flex gap-1.5 pt-1 border-t border-emerald-200/70">
                  <button
                    type="button"
                    onClick={() => {
                      setTransferTarget({ type: 'local', rider });
                      setTransferHubDraft(rider.hubId || activeHubs[0]?.id || '');
                    }}
                    className="flex-1 h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white font-bold text-[10px] cursor-pointer"
                  >
                    📍 Transfer Zone
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneTarget({ type: 'local', rider });
                      setPhoneDraft(normalizePartnerPhone(rider.phone));
                    }}
                    className="h-7 px-2.5 rounded-md bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-[10px] cursor-pointer"
                  >
                    📱 Edit Mobile
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal: Transfer Zone / District */}
      {transferTarget && (
        <div
          className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => !savingAction && setTransferTarget(null)}
        >
          <form
            onSubmit={handleConfirmTransfer}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-4 sm:p-5 space-y-3.5 shadow-2xl border border-gray-200"
          >
            <div className="flex items-start justify-between gap-2 border-b border-gray-200 pb-2.5">
              <div>
                <h4 className="font-black text-sm text-gray-900">
                  Transfer Zone / District
                </h4>
                <p className="text-[11px] text-gray-500">
                  Rider:{' '}
                  <strong>
                    {transferTarget.type === 'kyc'
                      ? transferTarget.partner.fullName
                      : transferTarget.rider.name}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="w-7 h-7 rounded-full bg-gray-100 font-bold text-gray-700 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <DistrictZoneSelector
              deliveryHubs={deliveryHubs}
              selectedHubId={transferHubDraft}
              onChangeHubId={setTransferHubDraft}
            />

            <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2 font-semibold">
              Transfers take effect immediately — the partner&apos;s live dispatch feed automatically switches to incoming orders in the new Zone / District.
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={savingAction}
                onClick={() => setTransferTarget(null)}
                className="flex-1 h-9 rounded-xl bg-gray-100 font-bold text-gray-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAction || !transferHubDraft}
                className="flex-[1.5] h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {savingAction ? 'Transferring...' : '✓ Confirm Zone Transfer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Edit Rider Mobile Number */}
      {phoneTarget && (
        <div
          className="fixed inset-0 z-[240] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => !savingAction && setPhoneTarget(null)}
        >
          <form
            onSubmit={handleConfirmPhoneEdit}
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-sm p-4 sm:p-5 space-y-3.5 shadow-2xl border border-gray-200"
          >
            <div className="flex items-start justify-between gap-2 border-b border-gray-200 pb-2.5">
              <div>
                <h4 className="font-black text-sm text-gray-900">
                  Edit Rider Mobile Number
                </h4>
                <p className="text-[11px] text-gray-500">
                  Rider:{' '}
                  <strong>
                    {phoneTarget.type === 'kyc'
                      ? phoneTarget.partner.fullName
                      : phoneTarget.rider.name}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhoneTarget(null)}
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

            {phoneTarget.type === 'kyc' && (
              <p className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-2.5 py-2 font-semibold">
                Duplicate numbers are blocked. Once saved, the rider signs in using this new mobile number and the old number is disconnected immediately.
              </p>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={savingAction}
                onClick={() => setPhoneTarget(null)}
                className="flex-1 h-9 rounded-xl bg-gray-100 font-bold text-gray-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAction || phoneDraft.length !== 10}
                className="flex-[1.5] h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-extrabold cursor-pointer"
              >
                {savingAction ? 'Saving...' : '✓ Save Mobile Number'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
