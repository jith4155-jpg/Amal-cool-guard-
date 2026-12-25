import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import type { Product } from '../data/mockProducts';
import {
  makeUploaderCodeRefId,
  makeUploaderPhoneRefId,
  normalizeUploaderId,
  normalizeUploaderPhone,
  type DressUploaderRecord,
  type DressUploaderRef,
  type DressUploaderStatus,
} from '../utils/dressUploaderTypes';

interface AdminDressUploaderApprovalsProps {
  showToast: (text: string, type?: 'success' | 'error') => void;
  products?: Product[];
  showProductCounts?: boolean;
}

const MANAGER_EMAIL = 'libinvincent310@gmail.com';

export default function AdminDressUploaderApprovals({
  showToast,
  products = [],
  showProductCounts = true,
}: AdminDressUploaderApprovalsProps) {
  const { user, signInWithGoogle, signingIn } = useAuth();
  const isManagerAuthed =
    Boolean(user?.email) &&
    user!.email!.trim().toLowerCase() === MANAGER_EMAIL;

  const [uploaders, setUploaders] = useState<DressUploaderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | DressUploaderStatus>('PENDING');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  useEffect(() => {
    if (!isManagerAuthed) {
      setUploaders([]);
      return;
    }
    setLoading(true);
    const unsub = onSnapshot(
      query(collection(db, 'dress_uploaders'), limit(200)),
      snap => {
        const list = snap.docs
          .map(d => d.data() as DressUploaderRecord)
          .filter(u => u && u.uploaderId)
          .sort(
            (a, b) =>
              new Date(b.updatedAt || b.createdAt || 0).getTime() -
              new Date(a.updatedAt || a.createdAt || 0).getTime()
          );
        setUploaders(list);
        setLoading(false);
      },
      () => {
        setLoading(false);
        showToast('Could not load dress uploader requests. Verify manager sign-in.', 'error');
      }
    );
    return () => unsub();
  }, [isManagerAuthed, showToast]);

  const uploadedCountsById = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const id = normalizeUploaderId(p.uploaderId);
      if (!id) continue;
      map.set(id, (map.get(id) || 0) + 1);
    }
    return map;
  }, [products]);

  const counts = {
    PENDING: uploaders.filter(u => u.status === 'PENDING').length,
    APPROVED: uploaders.filter(u => u.status === 'APPROVED').length,
    REJECTED: uploaders.filter(u => u.status === 'REJECTED').length,
  };

  const filtered = uploaders.filter(u =>
    statusFilter === 'ALL' ? true : u.status === statusFilter
  );

  const handleSetStatus = async (
    uploader: DressUploaderRecord,
    nextStatus: DressUploaderStatus,
    reason = ''
  ) => {
    setUpdatingId(uploader.uploaderId);
    try {
      const nowIso = new Date().toISOString();
      const cleanId = normalizeUploaderId(uploader.uploaderId);
      const cleanPhone = normalizeUploaderPhone(uploader.phone);
      const cleanName = String(uploader.fullName || '').trim().slice(0, 120);
      const cleanReason = nextStatus === 'REJECTED' ? reason.trim().slice(0, 400) : '';

      const batch = writeBatch(db);
      batch.update(doc(db, 'dress_uploaders', cleanId), {
        status: nextStatus,
        rejectionReason: cleanReason,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      });

      const refPayload: DressUploaderRef = {
        uploaderId: cleanId,
        fullName: cleanName,
        phone: cleanPhone,
        status: nextStatus,
        rejectionReason: cleanReason,
        updatedAt: nowIso,
      };

      if (cleanPhone.length === 10) {
        batch.set(doc(db, 'dress_uploader_refs', makeUploaderPhoneRefId(cleanPhone)), refPayload);
      }
      batch.set(doc(db, 'dress_uploader_refs', makeUploaderCodeRefId(cleanId)), refPayload);

      await batch.commit();

      if (nextStatus === 'APPROVED') {
        showToast(`Approved ${cleanName} (${cleanId}).`);
      } else {
        showToast(`Rejected ${cleanName} (${cleanId}).`);
      }
      setRejectingId(null);
      setRejectionReason('');
    } catch {
      showToast('Could not update uploader status. Please try again.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  if (!isManagerAuthed) {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-5 text-center space-y-3 shadow-2xs">
        <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 text-xl flex items-center justify-center mx-auto border border-rose-100">
          🛡️
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-black text-slate-900">Dress Uploader Approvals</h2>
          <p className="text-xs text-slate-600 max-w-sm mx-auto">
            Sign in with the verified manager Google account ({MANAGER_EMAIL}) to approve or reject Dress Uploader IDs.
          </p>
        </div>
        <button
          type="button"
          disabled={signingIn}
          onClick={() => void signInWithGoogle()}
          className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
        >
          {signingIn ? 'Signing in...' : 'Sign in as Manager'}
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3.5 space-y-3 shadow-2xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-1.5">
            <span>🛡️</span>
            <span>Dress Uploader Approvals</span>
          </h2>
          <p className="text-[11px] text-slate-500">
            Review registered uploaders, check their generated ID Code, and approve access before they can upload dresses.
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map(tab => {
            const count = tab === 'ALL' ? uploaders.length : counts[tab];
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold border transition cursor-pointer tabular-nums ${
                  active
                    ? tab === 'PENDING'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : tab === 'APPROVED'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : tab === 'REJECTED'
                          ? 'bg-red-600 text-white border-red-600'
                          : 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs font-bold text-slate-500">
          Loading uploader requests...
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-center space-y-1">
          <p className="text-xs font-extrabold text-slate-700">
            No {statusFilter === 'ALL' ? '' : statusFilter.toLowerCase() + ' '}uploader accounts found.
          </p>
          <p className="text-[11px] text-slate-500">
            New registrations will appear here automatically with their generated ID Code.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map(u => {
            const cleanId = normalizeUploaderId(u.uploaderId);
            const itemCount = uploadedCountsById.get(cleanId) || 0;
            const isBusy = updatingId === u.uploaderId;
            const isRejectOpen = rejectingId === u.uploaderId;

            return (
              <div
                key={u.uploaderId}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-slate-900">{u.fullName}</span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 border border-rose-200 font-mono text-[11px] font-black tracking-wide">
                        {u.uploaderId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                          u.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : u.status === 'REJECTED'
                              ? 'bg-red-100 text-red-800 border border-red-200'
                              : 'bg-amber-100 text-amber-900 border border-amber-200'
                        }`}
                      >
                        {u.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-[11px] font-semibold text-slate-600 tabular-nums">
                      <span>📱 {u.phone}</span>
                      {showProductCounts && <span>👗 {itemCount} uploaded</span>}
                      <span>📅 {formatDate(u.createdAt)}</span>
                    </div>

                    {u.status === 'REJECTED' && u.rejectionReason && (
                      <p className="text-[11px] font-semibold text-red-700 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1">
                        Reason: {u.rejectionReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {u.status !== 'APPROVED' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetStatus(u, 'APPROVED')}
                        className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? 'Saving...' : '✓ Approve'}
                      </button>
                    )}

                    {u.status !== 'REJECTED' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(isRejectOpen ? null : u.uploaderId);
                          setRejectionReason(u.rejectionReason || '');
                        }}
                        className="h-8 px-3 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-extrabold cursor-pointer disabled:opacity-60"
                      >
                        {isRejectOpen ? 'Cancel' : 'Reject'}
                      </button>
                    )}
                  </div>
                </div>

                {isRejectOpen && (
                  <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={e => setRejectionReason(e.target.value)}
                      placeholder="Optional rejection reason (shown to uploader)"
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold outline-none focus:ring-2 focus:ring-red-400"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSetStatus(u, 'REJECTED', rejectionReason)}
                      className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-black cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      Confirm Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
