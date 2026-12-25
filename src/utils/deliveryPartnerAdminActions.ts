import { doc, getDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  isValidPartnerEmail,
  makeEmailRefId,
  makePhoneRefId,
  normalizeHubId,
  normalizePartnerEmail,
  normalizePartnerPhone,
  safeAvatarUrl,
  type DeliveryHub,
  type DeliveryPartnerKyc,
  type DeliveryPartnerRef,
} from './deliveryPartnerTypes';

export async function transferPartnerToZone(params: {
  partner: DeliveryPartnerKyc;
  nextHubId: string;
  deliveryHubs: DeliveryHub[];
}): Promise<{ hubId: string; hubName: string }> {
  const { partner, nextHubId, deliveryHubs } = params;
  const cleanHubId = normalizeHubId(nextHubId);
  const hub = deliveryHubs.find(h => h.id === cleanHubId);
  if (!hub) {
    throw new Error('Select a valid District or Zone Code to transfer.');
  }

  const nowIso = new Date().toISOString();
  const phone10 = normalizePartnerPhone(partner.phone);
  const emailNorm = normalizePartnerEmail(partner.email);
  const batch = writeBatch(db);

  batch.update(doc(db, 'delivery_partners', partner.uid), {
    hubId: hub.id,
    hubName: hub.name,
    updatedAt: nowIso,
  });

  const refPayload: DeliveryPartnerRef = {
    partnerId: partner.uid,
    ...(partner.riderId ? { riderId: partner.riderId } : {}),
    preferredHubId: partner.preferredHubId || '',
    preferredHubName: partner.preferredHubName || '',
    hubId: hub.id,
    hubName: hub.name,
    fullName: partner.fullName.trim().slice(0, 120),
    phone: phone10 || partner.phone,
    email: emailNorm || 'pending@partner.local',
    vehicleType: partner.vehicleType.trim().slice(0, 40),
    status: partner.status,
    rejectionReason: partner.rejectionReason || '',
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
  return { hubId: hub.id, hubName: hub.name };
}

export async function updatePartnerMobileNumber(params: {
  partner: DeliveryPartnerKyc;
  newPhoneRaw: string;
  existingPartners?: DeliveryPartnerKyc[];
}): Promise<{ newPhone: string; oldPhone: string; changed: boolean }> {
  const { partner, newPhoneRaw, existingPartners = [] } = params;
  const newPhone10 = normalizePartnerPhone(newPhoneRaw);
  const oldPhone10 = normalizePartnerPhone(partner.phone);

  if (newPhone10.length !== 10) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }

  if (newPhone10 === oldPhone10) {
    return { newPhone: newPhone10, oldPhone: oldPhone10, changed: false };
  }

  const localDup = existingPartners.find(
    p => p.uid !== partner.uid && normalizePartnerPhone(p.phone) === newPhone10
  );
  if (localDup) {
    throw new Error(
      `Mobile ${newPhone10} is already registered to "${localDup.fullName}".`
    );
  }

  const newPhoneRefId = makePhoneRefId(newPhone10);
  const existingRefSnap = await getDoc(doc(db, 'delivery_partner_refs', newPhoneRefId));
  if (existingRefSnap.exists()) {
    const refData = existingRefSnap.data() as DeliveryPartnerRef;
    if (refData?.partnerId && refData.partnerId !== partner.uid) {
      throw new Error(
        `Mobile ${newPhone10} is already linked to "${refData.fullName || 'another partner'}".`
      );
    }
  }

  const nowIso = new Date().toISOString();
  const emailNorm = normalizePartnerEmail(partner.email);
  const batch = writeBatch(db);

  batch.update(doc(db, 'delivery_partners', partner.uid), {
    phone: newPhone10,
    updatedAt: nowIso,
  });

  const refPayload: DeliveryPartnerRef = {
    partnerId: partner.uid,
    ...(partner.riderId ? { riderId: partner.riderId } : {}),
    preferredHubId: partner.preferredHubId || '',
    preferredHubName: partner.preferredHubName || '',
    hubId: partner.hubId || '',
    hubName: partner.hubName || '',
    fullName: partner.fullName.trim().slice(0, 120),
    phone: newPhone10,
    email: emailNorm || 'pending@partner.local',
    vehicleType: partner.vehicleType.trim().slice(0, 40),
    status: partner.status,
    rejectionReason: partner.rejectionReason || '',
    avatarUrl: safeAvatarUrl(partner.profilePhotoUrl),
    updatedAt: nowIso,
  };

  batch.set(doc(db, 'delivery_partner_refs', newPhoneRefId), refPayload);

  if (isValidPartnerEmail(emailNorm)) {
    const emailRefId = await makeEmailRefId(emailNorm);
    batch.set(doc(db, 'delivery_partner_refs', emailRefId), refPayload);
  }

  if (oldPhone10.length >= 8 && oldPhone10 !== newPhone10) {
    batch.delete(doc(db, 'delivery_partner_refs', makePhoneRefId(oldPhone10)));
  }

  await batch.commit();
  return { newPhone: newPhone10, oldPhone: oldPhone10, changed: true };
}
