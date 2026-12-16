export type ServiceCategory =
  | 'Electrical & Fans'
  | 'Appliance Repair'
  | 'Plumbing'
  | 'Pickup & Local Help'
  | 'Home Maintenance';

export interface ServiceItem {
  id: string;
  name: string;
  malayalamName?: string;
  category: ServiceCategory;
  description?: string;
  malayalamDescription?: string;
  basePrice: number;
  estimatedDuration?: string;
  visitingNote?: string;
  imageUrl?: string;
  available: boolean;
  visible: boolean;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface LocalTechnician {
  id: string;
  name: string;
  phone: string;
  specialty?: string;
}

export interface ServiceBookingLineItem {
  serviceId: string;
  name: string;
  malayalamName?: string;
  category: ServiceCategory;
  basePrice: number;
  quantity: number;
  lineTotal: number;
}

export interface ServiceWorkItem {
  id: string;
  title: string;
  amount: number;
}

export interface ServiceSettlementRecord {
  id: string;
  technicianId: string;
  technicianName: string;
  amount: number;
  jobCount: number;
  settledAt: string;
  settledBy?: string;
  note?: string;
}

export type ServiceBookingStatus =
  | 'pending'
  | 'assigned'
  | 'picked_up'
  | 'on_the_way'
  | 'completed'
  | 'cancelled';

export type PartnerTrackingStage =
  | 'pending'
  | 'picked_up'
  | 'on_the_way'
  | 'arrived'
  | 'completed';

export interface ServiceBooking {
  id: string;
  docId?: string;
  bookingId: string;
  userId: string;
  deviceId?: string;
  customerName: string;
  phoneNumber: string;
  address: string;
  pincode?: string;
  customerLat?: number;
  customerLng?: number;
  pickupLocation?: string;
  pickupLat?: number;
  pickupLng?: number;
  pickedUpAt?: string;
  partnerLat?: number;
  partnerLng?: number;
  trackingStage?: PartnerTrackingStage;
  lastTrackedAt?: string;
  issueNotes?: string;
  preferredTime?: string;
  services: ServiceBookingLineItem[];
  servicesSummary: string;
  subtotal: number;
  visitingCharge: number;
  totalEstimate: number;
  workItems?: ServiceWorkItem[];
  workTotal?: number;
  commissionAmount?: number;
  commissionSettled?: boolean;
  commissionSettledAt?: string;
  commissionSettledBy?: string;
  workCompletedAt?: string;
  status: ServiceBookingStatus;
  technicianId?: string;
  technicianName?: string;
  technicianPhone?: string;
  createdAt: string;
  updatedAt?: string;
}

export const SERVICE_STORAGE_KEYS = {
  ITEMS: 'amal_service_items',
  DELETED_IDS: 'amal_deleted_service_ids',
  BOOKINGS: 'amal_service_bookings',
};

export const COMMON_WORK_PRESETS: Array<{ title: string; defaultAmount: number }> = [
  { title: 'Switch Fitting', defaultAmount: 100 },
  { title: 'Light Fitting', defaultAmount: 120 },
  { title: 'Fan Capacitor / Regulator', defaultAmount: 180 },
  { title: 'Socket / MCB Check', defaultAmount: 150 },
  { title: 'Tap / Valve Replacement', defaultAmount: 200 },
  { title: 'Mixer / Appliance Repair', defaultAmount: 250 },
  { title: 'Visiting / Inspection Charge', defaultAmount: 50 },
];

export const SERVICE_CATEGORIES: Array<{
  id: ServiceCategory;
  label: string;
  mlLabel: string;
  shortTag: string;
}> = [
  {
    id: 'Electrical & Fans',
    label: 'Electrical & Fans',
    mlLabel: 'ഇലക്ട്രിക്കൽ & ഫാൻ',
    shortTag: 'ELEC',
  },
  {
    id: 'Appliance Repair',
    label: 'Appliance Repair',
    mlLabel: 'ഗൃഹോപകരണ റിപ്പയർ',
    shortTag: 'APPL',
  },
  {
    id: 'Plumbing',
    label: 'Plumbing',
    mlLabel: 'പ്ലംബിംഗ് & ടാപ്പ്',
    shortTag: 'PLMB',
  },
  {
    id: 'Pickup & Local Help',
    label: 'Pickup & Local Help',
    mlLabel: 'ലോക്കൽ പിക്കപ്പ് & സഹായം',
    shortTag: 'PICK',
  },
  {
    id: 'Home Maintenance',
    label: 'Home Maintenance',
    mlLabel: 'വീട് അറ്റകുറ്റപ്പണി',
    shortTag: 'HOME',
  },
];

export const DEFAULT_LOCAL_TECHNICIANS: LocalTechnician[] = [
  {
    id: 'tech_1',
    name: 'Raju K.',
    phone: '9847011223',
    specialty: 'Electrical, Fan & Home Appliances',
  },
  {
    id: 'tech_2',
    name: 'Suresh Babu',
    phone: '9847044556',
    specialty: 'Plumbing, Pickup & Home Help',
  },
];

export const STARTER_SERVICE_ITEMS: ServiceItem[] = [
  {
    id: 'srv_fan_switch',
    name: 'Fan / Switch Check & Repair',
    malayalamName: 'ഫാൻ / സ്വിച്ച് പരിശോധന & റിപ്പയർ',
    category: 'Electrical & Fans',
    description: 'Ceiling or table fan capacitor, regulator, switchboard socket, and minor wiring check.',
    malayalamDescription: 'സീലിംഗ് / ടേബിൾ ഫാൻ കപ്പാസിറ്റർ, റെഗുലേറ്റർ, സ്വിച്ച്ബോർഡ് ചെക്ക് & റിപ്പയർ.',
    basePrice: 149,
    estimatedDuration: '30–45 mins',
    available: true,
    visible: true,
    sortOrder: 1,
  },
  {
    id: 'srv_appliance_check',
    name: 'Home Appliance Inspection',
    malayalamName: 'ഗൃഹോപകരണ പരിശോധന (മിക്സി / അയൺ ബോക്സ് / കെറ്റിൽ)',
    category: 'Appliance Repair',
    description: 'Doorstep fault check and basic repair for mixer grinder, induction cooker, kettle, or iron box.',
    malayalamDescription: 'മിക്സി, ഇൻഡക്ഷൻ കുക്കർ, അയൺ ബോക്സ്, ഇലക്ട്രിക് കെറ്റിൽ എന്നിവയുടെ പരിശോധനയും അടിസ്ഥാന റിപ്പയറും.',
    basePrice: 199,
    estimatedDuration: '45 mins',
    available: true,
    visible: true,
    sortOrder: 2,
  },
  {
    id: 'srv_minor_plumbing',
    name: 'Minor Plumbing & Tap Repair',
    malayalamName: 'ചെറിയ പ്ലംബിംഗ് & ടാപ്പ് റിപ്പയർ',
    category: 'Plumbing',
    description: 'Leaky tap washer replacement, sink pipe tighten, flush valve check, or angle cock fix.',
    malayalamDescription: 'ടാപ്പ് ലീക്ക് മാറ്റൽ, സിങ്ക് പൈപ്പ് ടൈറ്റിംഗ്, ഫ്ലഷ് വാൽവ് പരിശോധന.',
    basePrice: 179,
    estimatedDuration: '30–60 mins',
    available: true,
    visible: true,
    sortOrder: 3,
  },
  {
    id: 'srv_coolguard_inverter',
    name: 'Inverter / CoolGuard Support',
    malayalamName: 'ഇൻവെർട്ടർ / കൂൾഗാർഡ് സർവീസ് സപ്പോർട്ട്',
    category: 'Electrical & Fans',
    description: 'Battery water top-up check, fuse inspection, or CoolGuard gear fitting & support.',
    malayalamDescription: 'ഇൻവെർട്ടർ ബാറ്ററി വാട്ടർ, ഫ്യൂസ് ചെക്ക് അല്ലെങ്കിൽ കൂൾഗാർഡ് ഗിയർ സപ്പോർട്ട്.',
    basePrice: 199,
    estimatedDuration: '40 mins',
    available: true,
    visible: true,
    sortOrder: 4,
  },
  {
    id: 'srv_local_pickup',
    name: 'Local Pickup & Errand Help',
    malayalamName: 'ലോക്കൽ പിക്കപ്പ് & ഡ്രോപ്പ് സഹായം',
    category: 'Pickup & Local Help',
    description: 'Quick neighborhood parcel pickup, repair drop-off, medicine collection, or document errand.',
    malayalamDescription: 'അടുത്തുള്ള പാർസൽ / റിപ്പയർ സാധനങ്ങൾ എത്തിക്കാനും എടുക്കാനുമുള്ള സഹായം.',
    basePrice: 99,
    estimatedDuration: '30 mins',
    available: true,
    visible: true,
    sortOrder: 5,
  },
  {
    id: 'srv_ac_fridge_check',
    name: 'AC / Fridge Basic Checkup',
    malayalamName: 'എസി / ഫ്രിഡ്ജ് ബേസിക് ചെക്കപ്പ്',
    category: 'Appliance Repair',
    description: 'Cooling performance check, filter wash, drain pipe clean, and thermostat inspection.',
    malayalamDescription: 'കൂളിംഗ് പരിശോധന, ഫിൽട്ടർ ക്ലീനിംഗ്, ഡ്രെയിൻ പൈപ്പ് പരിശോധന.',
    basePrice: 299,
    estimatedDuration: '45–60 mins',
    available: true,
    visible: true,
    sortOrder: 6,
  },
];

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeSetStorage(key: string, val: string): boolean {
  try {
    localStorage.setItem(key, val);
    return true;
  } catch {
    return false;
  }
}

export function getOrCreateServiceDeviceId(): string {
  let devId = localStorage.getItem('amal_service_device_id');
  if (!devId) {
    devId = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem('amal_service_device_id', devId);
  }
  return devId;
}

export function notifyServicesUpdated() {
  try {
    window.dispatchEvent(new Event('amal_store_updated'));
  } catch {
    // ignore SSR/test
  }
}

export function getServiceCategoryLabels(cat: ServiceCategory): {
  label: string;
  mlLabel: string;
  shortTag: string;
} {
  return (
    SERVICE_CATEGORIES.find(c => c.id === cat) || {
      label: cat,
      mlLabel: cat,
      shortTag: 'SERV',
    }
  );
}

export function getDeletedServiceIds(): string[] {
  return safeJsonParse<string[]>(localStorage.getItem(SERVICE_STORAGE_KEYS.DELETED_IDS), []);
}

export function syncDeletedServiceIds(ids: string[]): string[] {
  const clean = Array.from(new Set(ids.map(String).filter(Boolean))).slice(0, 200);
  safeSetStorage(SERVICE_STORAGE_KEYS.DELETED_IDS, JSON.stringify(clean));
  return clean;
}

const SERVICE_ITEMS_INITIALIZED_KEY = 'amal_service_items_initialized_v1';

export function getLocalServiceItems(): ServiceItem[] {
  const deletedSet = new Set(getDeletedServiceIds());
  const raw = localStorage.getItem(SERVICE_STORAGE_KEYS.ITEMS);
  if (raw === null) {
    if (localStorage.getItem(SERVICE_ITEMS_INITIALIZED_KEY) === 'true') {
      return [];
    }
    const initial = STARTER_SERVICE_ITEMS.filter(item => !deletedSet.has(item.id));
    safeSetStorage(SERVICE_STORAGE_KEYS.ITEMS, JSON.stringify(initial));
    safeSetStorage(SERVICE_ITEMS_INITIALIZED_KEY, 'true');
    return initial;
  }
  const parsed = safeJsonParse<ServiceItem[]>(raw, []);
  return parsed
    .filter(it => it && it.id && !deletedSet.has(it.id))
    .sort((a, b) => Number(a.sortOrder ?? 99) - Number(b.sortOrder ?? 99));
}

export function saveLocalServiceItems(items: ServiceItem[], emit = true): ServiceItem[] {
  const deletedSet = new Set(getDeletedServiceIds());
  const clean = items
    .filter(it => it && it.id && !deletedSet.has(it.id))
    .sort((a, b) => Number(a.sortOrder ?? 99) - Number(b.sortOrder ?? 99));
  safeSetStorage(SERVICE_STORAGE_KEYS.ITEMS, JSON.stringify(clean));
  safeSetStorage(SERVICE_ITEMS_INITIALIZED_KEY, 'true');
  if (emit) notifyServicesUpdated();
  return clean;
}

export function mergeRemoteServiceItems(
  remoteItems: ServiceItem[],
  authoritative = true
): ServiceItem[] {
  const deletedSet = new Set(getDeletedServiceIds());
  const filtered = remoteItems.filter(it => it && it.id && !deletedSet.has(it.id));
  if (filtered.length > 0 || authoritative) {
    return saveLocalServiceItems(filtered, false);
  }
  return getLocalServiceItems();
}

export function restoreStarterServiceItems(): ServiceItem[] {
  const starterIds = new Set(STARTER_SERVICE_ITEMS.map(s => s.id));
  const remainingDeleted = getDeletedServiceIds().filter(id => !starterIds.has(id));
  syncDeletedServiceIds(remainingDeleted);
  const current = getLocalServiceItems();
  const existingIds = new Set(current.map(s => s.id));
  const missing = STARTER_SERVICE_ITEMS.filter(s => !existingIds.has(s.id));
  return saveLocalServiceItems([...current, ...missing]);
}

export function getLocalServiceBookings(): ServiceBooking[] {
  const parsed = safeJsonParse<ServiceBooking[]>(
    localStorage.getItem(SERVICE_STORAGE_KEYS.BOOKINGS),
    []
  );
  return parsed.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function saveLocalServiceBookings(
  bookings: ServiceBooking[],
  emit = true
): ServiceBooking[] {
  const dedup = new Map<string, ServiceBooking>();
  for (const b of bookings) {
    const key = String(b.docId || b.id || b.bookingId || '');
    if (!key) continue;
    dedup.set(key, b);
  }
  const sorted = Array.from(dedup.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  safeSetStorage(SERVICE_STORAGE_KEYS.BOOKINGS, JSON.stringify(sorted.slice(0, 200)));
  if (emit) notifyServicesUpdated();
  return sorted;
}

export function mergeRemoteServiceBookings(remote: ServiceBooking[]): ServiceBooking[] {
  const local = getLocalServiceBookings();
  const mergedMap = new Map<string, ServiceBooking>();
  for (const r of remote) {
    const key = String(r.docId || r.id || r.bookingId || '');
    if (key) mergedMap.set(key, r);
  }
  for (const loc of local) {
    const key = String(loc.docId || loc.id || loc.bookingId || '');
    const byBookingId = remote.find(r => r.bookingId === loc.bookingId);
    if (key && !mergedMap.has(key) && !byBookingId) {
      mergedMap.set(key, loc);
    }
  }
  const sorted = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  safeSetStorage(SERVICE_STORAGE_KEYS.BOOKINGS, JSON.stringify(sorted.slice(0, 200)));
  return sorted;
}

export function calculateServiceVisitingCharge(settings?: {
  serviceVisitingMode?: 'free' | 'fixed';
  serviceVisitingFee?: number;
}): {
  mode: 'free' | 'fixed';
  fee: number;
  isFree: boolean;
  label: string;
  mlLabel: string;
} {
  const mode = settings?.serviceVisitingMode === 'fixed' ? 'fixed' : 'free';
  const configuredFee = Math.max(0, Math.round(Number(settings?.serviceVisitingFee ?? 50)));
  const fee = mode === 'fixed' ? configuredFee : 0;
  const isFree = fee === 0;
  return {
    mode,
    fee,
    isFree,
    label: isFree ? 'FREE Visiting Charge' : `₹${fee} Visiting Charge`,
    mlLabel: isFree ? 'വിസിറ്റിംഗ് ചാർജ് സൗജന്യം' : `വിസിറ്റിംഗ് ചാർജ് ₹${fee}`,
  };
}

export function calculatePlatformCommission(
  workTotal: number,
  settings?: {
    serviceCommissionType?: 'percent' | 'fixed';
    serviceCommissionValue?: number;
  }
): {
  type: 'percent' | 'fixed';
  rate: number;
  commission: number;
  netTechnician: number;
  ruleLabel: string;
} {
  const total = Math.max(0, Math.round(Number(workTotal || 0)));
  const type = settings?.serviceCommissionType === 'fixed' ? 'fixed' : 'percent';
  const rate = Math.max(0, Number(settings?.serviceCommissionValue ?? 10));
  const rawCommission =
    type === 'fixed' ? Math.min(total, Math.round(rate)) : Math.round((total * rate) / 100);
  const commission = Math.max(0, Math.min(total, rawCommission));
  return {
    type,
    rate,
    commission,
    netTechnician: Math.max(0, total - commission),
    ruleLabel: type === 'fixed' ? `₹${rate} Flat / Job` : `${rate}% Platform Commission`,
  };
}

export function getServiceBookingStatusMeta(
  status: ServiceBookingStatus,
  isMl = false
): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'assigned':
      return {
        label: isMl ? 'ടെക്നീഷ്യൻ അസൈൻ ചെയ്തു' : 'Assigned',
        toneClass: 'text-sky-700 dark:text-sky-300',
      };
    case 'picked_up':
      return {
        label: isMl ? 'ഹബ്ബിൽ നിന്ന് പുറപ്പെട്ടു' : 'Picked Up / Dispatched',
        toneClass: 'text-cyan-700 dark:text-cyan-300',
      };
    case 'on_the_way':
      return {
        label: isMl ? 'ടെക്നീഷ്യൻ യാത്രയിലാണ്' : 'On the Way',
        toneClass: 'text-indigo-700 dark:text-indigo-300',
      };
    case 'completed':
      return {
        label: isMl ? 'സേവനം പൂർത്തിയായി' : 'Completed',
        toneClass: 'text-emerald-700 dark:text-emerald-300',
      };
    case 'cancelled':
      return {
        label: isMl ? 'റദ്ദാക്കി' : 'Cancelled',
        toneClass: 'text-rose-700 dark:text-rose-300',
      };
    case 'pending':
    default:
      return {
        label: isMl ? 'ബുക്കിംഗ് ലഭിച്ചു' : 'Pending',
        toneClass: 'text-amber-700 dark:text-amber-300',
      };
  }
}

export function computeTechnicianLedger(
  bookings: ServiceBooking[],
  technicianId?: string
): {
  completedJobs: ServiceBooking[];
  totalWorkBilled: number;
  totalCommissionEarned: number;
  unsettledCommissionDue: number;
  unsettledJobCount: number;
  settledCommissionTotal: number;
  netTechnicianEarnings: number;
} {
  const completedJobs = bookings.filter(b => {
    if (b.status !== 'completed') return false;
    if (technicianId && technicianId !== 'all') {
      return b.technicianId === technicianId;
    }
    return true;
  });

  let totalWorkBilled = 0;
  let totalCommissionEarned = 0;
  let unsettledCommissionDue = 0;
  let unsettledJobCount = 0;
  let settledCommissionTotal = 0;

  for (const job of completedJobs) {
    const workVal = Math.max(0, Number(job.workTotal ?? job.totalEstimate ?? 0));
    const commVal = Math.max(0, Number(job.commissionAmount ?? 0));
    totalWorkBilled += workVal;
    totalCommissionEarned += commVal;
    if (job.commissionSettled) {
      settledCommissionTotal += commVal;
    } else if (commVal > 0) {
      unsettledCommissionDue += commVal;
      unsettledJobCount += 1;
    }
  }

  return {
    completedJobs,
    totalWorkBilled,
    totalCommissionEarned,
    unsettledCommissionDue,
    unsettledJobCount,
    settledCommissionTotal,
    netTechnicianEarnings: Math.max(0, totalWorkBilled - totalCommissionEarned),
  };
}

export function technicianHasActiveJob(bookings: ServiceBooking[], techId: string): boolean {
  return bookings.some(
    b =>
      b.technicianId === techId &&
      (b.status === 'assigned' || b.status === 'picked_up' || b.status === 'on_the_way')
  );
}

export function technicianHasUnsettledCommission(bookings: ServiceBooking[], techId: string): boolean {
  const ledger = computeTechnicianLedger(bookings, techId);
  return ledger.unsettledCommissionDue > 0;
}

