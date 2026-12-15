import { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  Users,
  UtensilsCrossed,
  Leaf,
  CheckCircle2,
  XCircle,
  Activity,
  AlertTriangle,
  AlertCircle,
  Eye,
  X,
  Phone,
  Mail,
  MapPin,
  FileBadge2,
  Camera,
  SlidersHorizontal,
  ShieldAlert,
  Info,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { CO2_FACTOR_PER_MEAL } from '../config/impact';
import { dataService } from '../services/dataService';
import {
  CAPABILITY_META,
  formatCoordinates,
  formatDateTime,
  formatDeliveryCode,
  formatRelativeTime,
  getDeliveryStatus,
  getImageComparisonStatus,
  getProfileCapabilities,
  hasCapability,
} from '../utils/formatters';
import { StatCard } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { CollapsibleSection } from '../components/common/CollapsibleSection';
import { CommunityHelpSection } from '../components/community/CommunityHelpSection';

export function AdminDashboard() {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const [users, setUsers] = useState([]);
  const [listings, setListings] = useState([]);
  const [logs, setLogs] = useState([]);
  const [stats, setStats] = useState(null);
  const [userFilter, setUserFilter] = useState('pending');
  const [roleFilter, setRoleFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState('');
  const [busyUserId, setBusyUserId] = useState(null);
  const [reviewUser, setReviewUser] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  // Two-stage delivery verification oversight state
  const [deliveries, setDeliveries] = useState([]);
  const [deliveryFilter, setDeliveryFilter] = useState('all');
  const [thresholdInput, setThresholdInput] = useState('70');
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [thresholdSavedMsg, setThresholdSavedMsg] = useState('');
  const [reviewDelivery, setReviewDelivery] = useState(null);
  const [reviewPhotos, setReviewPhotos] = useState({ rider: null, ngo: null });
  const [loadingReviewPhotos, setLoadingReviewPhotos] = useState(false);
  const [reviewEvents, setReviewEvents] = useState([]);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewDeliveryError, setReviewDeliveryError] = useState('');

  // NGO Self-Pickup camera verification oversight state
  const [selfPickups, setSelfPickups] = useState([]);
  const [selfPickupFilter, setSelfPickupFilter] = useState('all');
  const [reviewSelfPickup, setReviewSelfPickup] = useState(null);
  const [selfPickupPhotoUrl, setSelfPickupPhotoUrl] = useState(null);
  const [loadingSelfPickupPhoto, setLoadingSelfPickupPhoto] = useState(false);
  const [selfPickupReviewNotes, setSelfPickupReviewNotes] = useState('');
  const [selfPickupReviewBusy, setSelfPickupReviewBusy] = useState(false);
  const [selfPickupReviewError, setSelfPickupReviewError] = useState('');
  const [communityAllocations, setCommunityAllocations] = useState([]);
  const [communityReports, setCommunityReports] = useState([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setActionError('');
    try {
      const [u, l, act, s, dels, settings, reqs, cAllocs, cReps] = await Promise.all([
        dataService.listUsers(),
        dataService.listListings({ includeAll: true }),
        dataService.listActivityLogs(),
        dataService.getPlatformStats(),
        dataService.listDeliveries(),
        dataService.getVerificationSettings(),
        dataService.listRequests(),
        dataService.listCommunityAllocations(),
        dataService.listCommunityReports(),
      ]);
      setUsers(u);
      setListings(l);
      setLogs(act);
      setStats(s);
      setDeliveries(dels);
      setCommunityAllocations(cAllocs || []);
      setCommunityReports(cReps || []);
      setSelfPickups(
        (reqs || []).filter(
          (r) =>
            r.delivery_preference === 'self_pickup' &&
            ['approved', 'completed'].includes(r.status)
        )
      );
      if (settings?.similarity_threshold !== undefined) {
        setThresholdInput(String(settings.similarity_threshold));
      }
    } catch (err) {
      setActionError(err.message || t('admin.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
    const unsubscribe = dataService.subscribeToDeliveryUpdates(() => {
      loadData();
    });
    return unsubscribe;
  }, [loadData]);

  const handleApprove = async (userId) => {
    setActionError('');
    setBusyUserId(userId);
    try {
      await dataService.verifyUser(userId, 'verified', profile);
      if (reviewUser?.id === userId) {
        setReviewUser(null);
      }
      await loadData();
    } catch (err) {
      setActionError(err.message || t('admin.verifyError'));
    } finally {
      setBusyUserId(null);
    }
  };

  const openRejectModal = (user) => {
    setRejectTarget(user);
    setRejectionReason(user.rejection_reason || '');
    setRejectError('');
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const trimmed = rejectionReason.trim();
    if (!trimmed) {
      setRejectError(t('admin.rejectionReasonRequired'));
      return;
    }

    setActionError('');
    setRejectError('');
    setBusyUserId(rejectTarget.id);
    try {
      await dataService.verifyUser(rejectTarget.id, 'rejected', profile, trimmed);
      if (reviewUser?.id === rejectTarget.id) {
        setReviewUser(null);
      }
      setRejectTarget(null);
      setRejectionReason('');
      await loadData();
    } catch (err) {
      setRejectError(err.message || t('admin.verifyError'));
    } finally {
      setBusyUserId(null);
    }
  };

  const handleExpireListing = async (listingId) => {
    setActionError('');
    try {
      await dataService.updateListingStatus(listingId, 'expired', profile);
      await loadData();
    } catch (err) {
      setActionError(err.message || t('admin.expireError'));
    }
  };

  const handleSaveThreshold = async (e) => {
    e.preventDefault();
    setActionError('');
    setThresholdSavedMsg('');
    setSavingThreshold(true);
    try {
      const updated = await dataService.updateSimilarityThreshold(
        Number(thresholdInput),
        profile
      );
      setThresholdInput(String(updated.similarity_threshold));
      setThresholdSavedMsg(
        t('admin.thresholdSaved', { val: updated.similarity_threshold })
      );
    } catch (err) {
      setActionError(err.message || t('admin.thresholdError'));
    } finally {
      setSavingThreshold(false);
    }
  };

  const openDeliveryReview = async (del) => {
    setReviewDelivery(del);
    setReviewNotes(del.admin_review_notes || '');
    setReviewDeliveryError('');
    setReviewPhotos({ rider: null, ngo: null });
    setReviewEvents([]);
    setLoadingReviewPhotos(true);
    try {
      const [riderUrl, ngoUrl, events] = await Promise.all([
        del.rider_photo_path
          ? dataService.getVerificationPhotoUrl(del.rider_photo_path)
          : Promise.resolve(null),
        del.ngo_photo_path
          ? dataService.getVerificationPhotoUrl(del.ngo_photo_path)
          : Promise.resolve(null),
        dataService.listVerificationEvents(del.id),
      ]);
      setReviewPhotos({ rider: riderUrl, ngo: ngoUrl });
      setReviewEvents(events);
    } catch (err) {
      setReviewDeliveryError(err.message || t('verificationCard.photoLoadError'));
    } finally {
      setLoadingReviewPhotos(false);
    }
  };

  const handleAdminDeliveryDecision = async (decision) => {
    if (!reviewDelivery) return;
    if (decision === 'Rejected' && !reviewNotes.trim()) {
      setReviewDeliveryError(t('admin.reviewNotesRequired'));
      return;
    }
    setReviewDeliveryError('');
    setReviewBusy(true);
    try {
      await dataService.adminReviewDelivery({
        deliveryId: reviewDelivery.id,
        decision,
        notes: reviewNotes,
        adminProfile: profile,
      });
      setReviewDelivery(null);
      await loadData();
    } catch (err) {
      setReviewDeliveryError(err.message || t('admin.deliveryReviewError'));
    } finally {
      setReviewBusy(false);
    }
  };

  const reviewRequiredCount = deliveries.filter(
    (d) => getImageComparisonStatus(d) === 'Review Required'
  ).length;

  const filteredDeliveries = deliveries.filter((d) => {
    if (deliveryFilter === 'all') return true;
    return getImageComparisonStatus(d) === deliveryFilter;
  });

  const selfPickupReviewCount = selfPickups.filter((r) =>
    ['failed', 'review_required'].includes(r.image_verification_status)
  ).length;

  const filteredSelfPickups = selfPickups.filter((r) => {
    if (selfPickupFilter === 'all') return true;
    return (r.image_verification_status || 'pending') === selfPickupFilter;
  });

  const openSelfPickupReview = async (req) => {
    setReviewSelfPickup(req);
    setSelfPickupReviewNotes(req.admin_review_notes || '');
    setSelfPickupReviewError('');
    setSelfPickupPhotoUrl(null);
    if (!req.ngo_pickup_image_url) return;
    setLoadingSelfPickupPhoto(true);
    try {
      const url = await dataService.getVerificationPhotoUrl(req.ngo_pickup_image_url);
      setSelfPickupPhotoUrl(url);
    } catch (err) {
      setSelfPickupReviewError(err.message || t('verificationCard.photoLoadError'));
    } finally {
      setLoadingSelfPickupPhoto(false);
    }
  };

  const handleAdminSelfPickupDecision = async (decision) => {
    if (!reviewSelfPickup) return;
    if (decision === 'rejected' && !selfPickupReviewNotes.trim()) {
      setSelfPickupReviewError(t('admin.reviewNotesRequired'));
      return;
    }
    setSelfPickupReviewError('');
    setSelfPickupReviewBusy(true);
    try {
      await dataService.adminReviewSelfPickup({
        requestId: reviewSelfPickup.id,
        decision,
        notes: selfPickupReviewNotes,
        adminProfile: profile,
      });
      setReviewSelfPickup(null);
      await loadData();
    } catch (err) {
      setSelfPickupReviewError(err.message || t('admin.deliveryReviewError'));
    } finally {
      setSelfPickupReviewBusy(false);
    }
  };

  const pendingUsersCount = users.filter(
    (u) => u.verification_status === 'pending'
  ).length;

  const filteredUsers = users.filter((u) => {
    if (userFilter !== 'all' && u.verification_status !== userFilter) {
      return false;
    }
    if (roleFilter === 'provider') {
      return hasCapability(u, 'provider');
    }
    if (roleFilter === 'ngo') {
      return u.role === 'ngo';
    }
    if (roleFilter === 'volunteer') {
      return hasCapability(u, 'volunteer');
    }
    return true;
  });

  // Category distribution analytics
  const categoryCounts = listings.reduce((acc, l) => {
    acc[l.category] = (acc[l.category] || 0) + (Number(l.servings_estimate) || 0);
    return acc;
  }, {});
  const maxCategoryServings = Math.max(1, ...Object.values(categoryCounts));
  const activeCo2Factor = stats?.co2FactorPerMeal ?? CO2_FACTOR_PER_MEAL;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-base font-extrabold uppercase tracking-wide text-forest-600 dark:text-forest-400 sm:text-lg md:text-xl">
          {t('admin.consoleLabel')}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
          {t('admin.heading')}
        </h1>
      </div>

      {actionError && (
        <div className="mt-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t('admin.pendingVerifications')}
          value={pendingUsersCount}
          hint={t('admin.pendingVerificationsHint')}
          icon={AlertTriangle}
          accent="urgency"
        />
        <StatCard
          label={t('admin.mealsRescued')}
          value={loading ? '—' : (stats?.totalMealsRescued ?? 0).toLocaleString()}
          hint={t('admin.mealsRescuedHint')}
          icon={UtensilsCrossed}
        />
        <StatCard
          label={t('admin.verifiedPartners')}
          value={
            loading
              ? '—'
              : (stats?.verifiedProviders || 0) + (stats?.verifiedNgos || 0)
          }
          hint={t('landing.partnersBreakdown', {
            providers: stats?.verifiedProviders || 0,
            ngos: stats?.verifiedNgos || 0,
          })}
          icon={Users}
        />
        <StatCard
          label={t('admin.co2Prevented')}
          value={
            loading
              ? '—'
              : `${(stats?.co2PreventedKg ?? 0).toLocaleString()} ${t('units.kg')}`
          }
          hint={t('admin.co2PreventedHint')}
          icon={Leaf}
        />
      </div>

      <CommunityHelpSection
        mode="admin"
        profile={profile}
        onDataChanged={loadData}
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* User Verification Queue */}
        <section className="lg:col-span-7">
          <div className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-forest-600" />
                <h2 className="text-base font-extrabold text-charcoal">
                  {t('admin.verificationQueue')}
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'pending', label: t('admin.filterPending') },
                  { id: 'verified', label: t('admin.filterVerified') },
                  { id: 'rejected', label: t('admin.filterRejected') },
                  { id: 'all', label: t('admin.filterAll') },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      userFilter === f.id
                        ? 'bg-forest-600 text-white'
                        : 'bg-canvas text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: t('admin.roleAll') },
                { id: 'provider', label: t('admin.roleProvider') },
                { id: 'ngo', label: t('admin.roleNgo') },
                { id: 'volunteer', label: t('admin.roleVolunteer') },
              ].map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRoleFilter(rf.id)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    roleFilter === rf.id
                      ? 'border-forest-600 bg-forest-50 text-forest-700'
                      : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-3">
              {filteredUsers.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  {t('admin.noAccountsMatch')}
                </p>
              ) : (
                filteredUsers.map((u) => {
                  const isBusy = busyUserId === u.id;
                  return (
                    <div
                      key={u.id}
                      className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={u.verification_status} />
                          <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                            {t(`roles.${u.role}.label`) !== `roles.${u.role}.label`
                              ? t(`roles.${u.role}.label`)
                              : u.role}
                          </span>
                          {getProfileCapabilities(u)
                            .filter((cap) => cap !== u.role)
                            .map((cap) => (
                              <span
                                key={cap}
                                className="rounded-md bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-700 ring-1 ring-forest-200"
                              >
                                +{' '}
                                {t(`roles.${cap}.label`) !== `roles.${cap}.label`
                                  ? t(`roles.${cap}.label`)
                                  : CAPABILITY_META[cap]?.label || cap}
                              </span>
                            ))}
                        </div>
                        <h3 className="mt-1.5 text-sm font-bold text-charcoal">
                          {u.organization_name || u.full_name}
                        </h3>
                        <p className="text-xs text-slate-600">
                          {u.full_name} &middot; {u.email}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {t('admin.regId')}: {u.registration_number || t('admin.na')} &middot; {u.address}
                        </p>
                        {u.verification_status === 'rejected' && u.rejection_reason && (
                          <p className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800">
                            <span className="font-bold">{t('admin.rejectionReasonLabel')}:</span>{' '}
                            {u.rejection_reason}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewUser(u)}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {t('admin.reviewDetails')}
                        </button>
                        {u.role !== 'admin' && (
                          <>
                            {u.verification_status !== 'verified' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApprove(u.id)}
                                className="btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isBusy ? t('admin.updatingStatus') : t('admin.verify')}
                              </button>
                            )}
                            {u.verification_status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openRejectModal(u)}
                                className="btn-secondary px-3 py-1.5 text-xs text-rose-700 hover:border-rose-300 disabled:opacity-50"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                {t('admin.reject')}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* Right Column: Analytics + Audit Feed */}
        <div className="space-y-6 lg:col-span-5">
          <div className="card p-5 sm:p-6">
            <h2 className="text-base font-extrabold text-charcoal">
              {t('admin.servingsByCategory')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('admin.servingsByCategorySub')}
            </p>
            <div className="mt-4 space-y-3">
              {Object.entries(categoryCounts).map(([cat, count]) => {
                const pct = Math.round((count / maxCategoryServings) * 100);
                return (
                  <div key={cat}>
                    <div className="flex justify-between text-xs font-semibold text-charcoal">
                      <span>
                        {t(`categories.${cat}`) !== `categories.${cat}`
                          ? t(`categories.${cat}`)
                          : cat}
                      </span>
                      <span>{t('common.servingsCount', { count })}</span>
                    </div>
                    <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-forest-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-forest-600" />
              <h2 className="text-base font-extrabold text-charcoal">
                {t('admin.liveActivity')}
              </h2>
            </div>
            <div className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="border-l-2 border-forest-300 pl-3 text-xs"
                >
                  <p className="font-medium text-charcoal">{log.summary}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {formatRelativeTime(log.created_at, t)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Delivery Image Verification & Manual Review */}
      <CollapsibleSection
        className="mt-6"
        icon={Camera}
        title={t('admin.deliveryVerificationHeading')}
        subtitle={t('admin.deliveryVerificationSub')}
        badge={
          reviewRequiredCount > 0
            ? t('admin.reviewRequiredBadge', { count: reviewRequiredCount })
            : deliveries.length
        }
        defaultOpen={reviewRequiredCount > 0}
        headerAction={
          <form onSubmit={handleSaveThreshold} className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-charcoal">
              <SlidersHorizontal className="h-3.5 w-3.5 text-forest-600" />
              {t('admin.similarityThresholdLabel')}:
            </label>
            <input
              type="number"
              min={10}
              max={99}
              step="1"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              className="input-field w-20 py-1 text-xs"
            />
            <span className="text-xs font-semibold text-slate-500">%</span>
            <button
              type="submit"
              disabled={savingThreshold}
              className="btn-secondary py-1.5 text-xs"
            >
              {savingThreshold ? t('common.saving') : t('admin.saveThreshold')}
            </button>
              {thresholdSavedMsg && (
                <span className="text-[11px] font-semibold text-forest-700">
                  {thresholdSavedMsg}
                </span>
              )}
            </form>
        }
      >

        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: t('admin.filterAll') },
            { id: 'Review Required', label: t('statuses.compReviewRequired') },
            { id: 'Not Matched', label: t('statuses.compNotMatched') },
            { id: 'Comparison Failed', label: t('statuses.compComparisonFailed') },
            { id: 'Processing', label: t('statuses.compProcessing') },
            { id: 'Pending', label: t('statuses.compPending') },
            { id: 'Matched', label: t('statuses.compMatched') },
            { id: 'Manually Approved', label: t('statuses.compManuallyApproved') },
            { id: 'Rejected', label: t('statuses.compRejected') },
          ].map((df) => (
            <button
              key={df.id}
              type="button"
              onClick={() => setDeliveryFilter(df.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                deliveryFilter === df.id
                  ? 'bg-forest-600 text-white'
                  : 'bg-canvas text-slate-600 hover:bg-slate-100'
              }`}
            >
              {df.label}
            </button>
          ))}
        </div>

        <div className="mt-4 overflow-x-auto">
          {filteredDeliveries.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              {t('admin.noDeliveriesMatch')}
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="pb-3 pr-4">{t('verificationCard.deliveryIdLabel')}</th>
                  <th className="pb-3 pr-4">{t('admin.colBatch')}</th>
                  <th className="pb-3 pr-4">{t('verificationCard.deliveryStatusLabel')}</th>
                  <th className="pb-3 pr-4">{t('verificationCard.imageComparisonStatusLabel')}</th>
                  <th className="pb-3 pr-4">{t('verificationCard.similarityScoreLabel')}</th>
                  <th className="pb-3 text-right">{t('admin.colInspection')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDeliveries.map((del) => {
                  const delStatus = getDeliveryStatus(del);
                  const compStatus = getImageComparisonStatus(del);
                  return (
                    <tr key={del.id}>
                      <td className="py-3 pr-4 font-mono text-[11px] font-bold text-charcoal">
                        {formatDeliveryCode(del)}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-charcoal">
                          {del.listing?.title || t('ngo.surplusBatchFallback')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {del.provider?.organization_name || t('common.provider')} &rarr;{' '}
                          {del.ngo?.organization_name || 'NGO'}
                          {del.volunteer ? ` · ${del.volunteer.full_name}` : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={delStatus} domain="delivery" />
                      </td>
                      <td className="py-3 pr-4">
                        <StatusBadge status={compStatus} domain="comparison" />
                      </td>
                      <td className="py-3 pr-4 font-bold text-indigo-700 dark:text-indigo-300">
                        {del.similarity_score !== null && del.similarity_score !== undefined
                          ? `${Math.round(Number(del.similarity_score))}%`
                          : '—'}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openDeliveryReview(del)}
                          className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {t('admin.inspectPhotos')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </CollapsibleSection>

      {/* NGO Self-Pickup Camera Verifications */}
      <CollapsibleSection
        className="mt-6"
        icon={Camera}
        title={t('admin.selfPickupVerificationHeading')}
        subtitle={t('admin.selfPickupVerificationSub')}
        badge={
          selfPickupReviewCount > 0
            ? t('admin.reviewRequiredBadge', { count: selfPickupReviewCount })
            : selfPickups.length
        }
        defaultOpen={selfPickupReviewCount > 0}
      >

        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: t('admin.filterAll') },
            { id: 'review_required', label: t('statuses.review_required') },
            { id: 'failed', label: t('statuses.failed') },
            { id: 'pending', label: t('statuses.pending') },
            { id: 'verified', label: t('statuses.verified') },
            { id: 'manually_approved', label: t('statuses.manually_approved') },
            { id: 'rejected', label: t('statuses.rejected') },
          ].map((sf) => (
            <button
              key={sf.id}
              type="button"
              onClick={() => setSelfPickupFilter(sf.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                selfPickupFilter === sf.id
                  ? 'bg-forest-600 text-white'
                  : 'bg-canvas text-slate-600 hover:bg-slate-100'
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>

        <div className="mt-4 overflow-x-auto">
          {filteredSelfPickups.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              {t('admin.noSelfPickupsMatch')}
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="pb-3 pr-4">{t('admin.colBatch')}</th>
                  <th className="pb-3 pr-4">{t('admin.colPickupStatus')}</th>
                  <th className="pb-3 pr-4">{t('admin.colVerificationStatus')}</th>
                  <th className="pb-3 pr-4">{t('verificationCard.similarityScoreLabel')}</th>
                  <th className="pb-3 text-right">{t('admin.colInspection')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSelfPickups.map((req) => (
                  <tr key={req.id}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-charcoal">
                        {req.listing?.title || t('ngo.surplusBatchFallback')}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {req.listing?.provider?.organization_name || t('common.provider')} &rarr;{' '}
                        {req.ngo?.organization_name || 'NGO'}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={req.pickup_status || 'pending_pickup'} />
                    </td>
                    <td className="py-3 pr-4">
                      <StatusBadge status={req.image_verification_status || 'pending'} />
                    </td>
                    <td className="py-3 pr-4 font-bold text-indigo-700 dark:text-indigo-300">
                      {req.verification_result?.similarity_score !== undefined
                        ? `${Math.round(Number(req.verification_result.similarity_score))}%`
                        : '—'}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openSelfPickupReview(req)}
                        className="btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {t('admin.inspectPhotos')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </CollapsibleSection>

      {/* Platform Listings Oversight */}
      <CollapsibleSection
        className="mt-6"
        icon={UtensilsCrossed}
        title={t('admin.allListingsMonitor', { count: listings.length })}
        badge={listings.length}
        defaultOpen={false}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="pb-3 pr-4">{t('admin.colBatch')}</th>
                <th className="pb-3 pr-4">{t('admin.colProvider')}</th>
                <th className="pb-3 pr-4">{t('admin.colServings')}</th>
                <th className="pb-3 pr-4">{t('admin.colStatus')}</th>
                <th className="pb-3 text-right">{t('admin.colModeration')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {listings.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4 font-semibold text-charcoal">
                    {item.title}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {item.provider?.organization_name || t('common.provider')}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-forest-700">
                    {item.servings_estimate}
                  </td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={item.status} />
                  </td>
                  <td className="py-3 text-right">
                    {['available', 'requested'].includes(item.status) ? (
                      <button
                        type="button"
                        onClick={() => handleExpireListing(item.id)}
                        className="font-semibold text-rose-600 hover:underline"
                      >
                        {t('admin.closeExpire')}
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* CO2 Calculation Methodology Disclosure */}
      <section
        aria-labelledby="co2-methodology-heading"
        className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#101A16]/80 dark:text-slate-400 sm:px-5"
      >
        <div className="flex items-center gap-1.5">
          <Info className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
          <h2
            id="co2-methodology-heading"
            className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300"
          >
            {t('admin.co2MethodologyTitle')}
          </h2>
        </div>

        <p className="mt-2.5 rounded-lg border border-slate-200/80 bg-white/80 px-3 py-2 font-mono text-[11px] leading-relaxed text-charcoal dark:border-slate-800 dark:bg-[#15201B] dark:text-slate-200">
          {t('admin.co2MethodologyFormula')}
        </p>

        <ul className="mt-3 space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
          <li>
            <span className="font-semibold text-charcoal dark:text-slate-200">
              {t('admin.co2VarMealsLabel')}
            </span>{' '}
            {t('admin.co2VarMealsDesc')}
          </li>
          <li>
            <span className="font-semibold text-charcoal dark:text-slate-200">
              {t('admin.co2VarFactorLabel')}
            </span>{' '}
            {t('admin.co2VarFactorDesc', { factor: activeCo2Factor })}
          </li>
          <li>
            <span className="font-semibold text-charcoal dark:text-slate-200">
              {t('admin.co2VarPreventedLabel')}
            </span>{' '}
            {t('admin.co2VarPreventedDesc')}
          </li>
        </ul>

        <div className="mt-3 space-y-1 border-t border-slate-200/80 pt-2.5 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <p>{t('admin.co2MethodologyNote')}</p>
          <p>{t('admin.co2MethodologyTransparency')}</p>
        </div>
      </section>

      {/* Profile Details Review Modal */}
      {reviewUser && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-charcoal/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">
                  {t('admin.profileReviewTitle')}
                </p>
                <h2 className="mt-1 text-xl font-extrabold text-charcoal">
                  {reviewUser.organization_name || reviewUser.full_name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge status={reviewUser.verification_status} />
                  <span className="rounded-md bg-canvas px-2 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                    {t(`roles.${reviewUser.role}.label`) !== `roles.${reviewUser.role}.label`
                      ? t(`roles.${reviewUser.role}.label`)
                      : reviewUser.role}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewUser(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 rounded-2xl border border-slate-200/80 bg-canvas p-4 text-xs dark:border-slate-700 dark:bg-[#101A16] sm:grid-cols-2">
              <div>
                <span className="font-bold text-slate-500">{t('admin.contactPerson')}</span>
                <p className="mt-0.5 font-semibold text-charcoal">{reviewUser.full_name}</p>
              </div>
              <div>
                <span className="font-bold text-slate-500">{t('admin.email')}</span>
                <p className="mt-0.5 flex items-center gap-1 font-semibold text-charcoal">
                  <Mail className="h-3.5 w-3.5 text-forest-600" />
                  {reviewUser.email}
                </p>
              </div>
              <div>
                <span className="font-bold text-slate-500">{t('admin.phone')}</span>
                <p className="mt-0.5 flex items-center gap-1 font-semibold text-charcoal">
                  <Phone className="h-3.5 w-3.5 text-forest-600" />
                  {reviewUser.phone || t('admin.na')}
                </p>
              </div>
              <div>
                <span className="font-bold text-slate-500">{t('admin.regId')}</span>
                <p className="mt-0.5 flex items-center gap-1 font-semibold text-charcoal">
                  <FileBadge2 className="h-3.5 w-3.5 text-forest-600" />
                  {reviewUser.registration_number || t('admin.na')}
                </p>
              </div>
              <div className="sm:col-span-2">
                <span className="font-bold text-slate-500">{t('admin.address')}</span>
                <p className="mt-0.5 flex items-start gap-1 font-semibold text-charcoal">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
                  {reviewUser.address || t('admin.na')}
                </p>
              </div>
              <div>
                <span className="font-bold text-slate-500">{t('admin.coordinates')}</span>
                <p className="mt-0.5 font-medium text-charcoal">
                  {formatCoordinates(reviewUser.latitude, reviewUser.longitude)}
                </p>
              </div>
              <div>
                <span className="font-bold text-slate-500">{t('admin.registeredAt')}</span>
                <p className="mt-0.5 font-medium text-charcoal">
                  {formatDateTime(reviewUser.created_at)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <span className="font-bold text-slate-500">{t('admin.capabilitiesLabel')}</span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {getProfileCapabilities(reviewUser).map((cap) => (
                    <span
                      key={cap}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-forest-700 ring-1 ring-forest-200"
                    >
                      {t(`roles.${cap}.label`) !== `roles.${cap}.label`
                        ? t(`roles.${cap}.label`)
                        : CAPABILITY_META[cap]?.label || cap}
                    </span>
                  ))}
                </div>
              </div>
              {reviewUser.capacity_note && (
                <div className="sm:col-span-2">
                  <span className="font-bold text-slate-500">{t('admin.capacityNote')}</span>
                  <p className="mt-0.5 text-charcoal">{reviewUser.capacity_note}</p>
                </div>
              )}
              {reviewUser.verification_status === 'rejected' && reviewUser.rejection_reason && (
                <div className="sm:col-span-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
                  <span className="font-bold">{t('admin.rejectionReasonLabel')}:</span>{' '}
                  {reviewUser.rejection_reason}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setReviewUser(null)}
                className="btn-secondary text-xs"
              >
                {t('common.close')}
              </button>
              {reviewUser.role !== 'admin' && reviewUser.verification_status !== 'rejected' && (
                <button
                  type="button"
                  disabled={busyUserId === reviewUser.id}
                  onClick={() => openRejectModal(reviewUser)}
                  className="btn-secondary text-xs text-rose-700 hover:border-rose-300"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  {t('admin.reject')}
                </button>
              )}
              {reviewUser.role !== 'admin' && reviewUser.verification_status !== 'verified' && (
                <button
                  type="button"
                  disabled={busyUserId === reviewUser.id}
                  onClick={() => handleApprove(reviewUser.id)}
                  className="btn-primary text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {busyUserId === reviewUser.id ? t('admin.updatingStatus') : t('admin.verify')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rejection Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-charcoal/50 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmReject}
            className="my-auto w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-extrabold text-charcoal">
                  {t('admin.rejectModalTitle')}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t('admin.rejectModalDesc', {
                    name: rejectTarget.organization_name || rejectTarget.full_name,
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectError('');
                }}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {rejectError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{rejectError}</span>
              </div>
            )}

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                {t('admin.rejectionReasonLabel')}
              </label>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder={t('admin.rejectionReasonPlaceholder')}
                className="input-field"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectError('');
                }}
                className="btn-secondary text-xs"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={busyUserId === rejectTarget.id}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                {busyUserId === rejectTarget.id
                  ? t('admin.updatingStatus')
                  : t('admin.confirmReject')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delivery Photo Verification Inspection & Manual Review Modal */}
      {reviewDelivery && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-charcoal/55 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-forest-600">
                  {formatDeliveryCode(reviewDelivery)}
                </p>
                <h2 className="mt-0.5 text-xl font-extrabold text-charcoal">
                  {reviewDelivery.listing?.title || t('ngo.surplusBatchFallback')}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {reviewDelivery.provider?.organization_name} &rarr;{' '}
                  {reviewDelivery.ngo?.organization_name}
                  {reviewDelivery.volunteer
                    ? ` · ${t('roles.volunteer.label')}: ${reviewDelivery.volunteer.full_name}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDelivery(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {reviewDeliveryError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{reviewDeliveryError}</span>
              </div>
            )}

            {/* Separate Delivery Status & Image Comparison Status */}
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('verificationCard.deliveryStatusLabel')}
                </p>
                <div className="mt-1.5">
                  <StatusBadge status={getDeliveryStatus(reviewDelivery)} domain="delivery" />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('verificationCard.imageComparisonStatusLabel')}
                </p>
                <div className="mt-1.5">
                  <StatusBadge
                    status={getImageComparisonStatus(reviewDelivery)}
                    domain="comparison"
                  />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('verificationCard.similarityScoreLabel')}
                </p>
                <p className="mt-1 text-lg font-extrabold text-indigo-700 dark:text-indigo-300">
                  {reviewDelivery.similarity_score !== null &&
                  reviewDelivery.similarity_score !== undefined
                    ? `${Math.round(Number(reviewDelivery.similarity_score))}%`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Side-by-side Photos */}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-charcoal">
                    {t('verificationCard.riderPhotoTitle')}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {formatDateTime(reviewDelivery.rider_verified_at)}
                  </span>
                </div>
                {loadingReviewPhotos ? (
                  <div className="h-52 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
                ) : reviewPhotos.rider ? (
                  <img
                    src={reviewPhotos.rider}
                    alt={t('verificationCard.riderPhotoTitle')}
                    className="h-52 w-full rounded-xl object-cover"
                  />
                ) : (
                  <div className="flex h-52 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    {t('verificationCard.notSubmittedYet')}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-charcoal">
                    {t('verificationCard.ngoPhotoTitle')}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {formatDateTime(reviewDelivery.ngo_verified_at)}
                  </span>
                </div>
                {loadingReviewPhotos ? (
                  <div className="h-52 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
                ) : reviewPhotos.ngo ? (
                  <img
                    src={reviewPhotos.ngo}
                    alt={t('verificationCard.ngoPhotoTitle')}
                    className="h-52 w-full rounded-xl object-cover"
                  />
                ) : (
                  <div className="flex h-52 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    {t('verificationCard.notSubmittedYet')}
                  </div>
                )}
              </div>
            </div>

            {reviewDelivery.comparison_details && (
              <div className="mt-3 rounded-2xl border border-slate-200/80 bg-canvas p-3 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-[#101A16] dark:text-slate-300">
                <div className="flex flex-wrap gap-4 font-semibold">
                  <span>
                    {t('admin.colorMatch')}:{' '}
                    {reviewDelivery.comparison_details.color_appearance_score ?? '—'}%
                  </span>
                  <span>
                    {t('admin.spatialMatch')}:{' '}
                    {reviewDelivery.comparison_details.spatial_container_score ?? '—'}%
                  </span>
                  <span>
                    {t('admin.structureMatch')}:{' '}
                    {reviewDelivery.comparison_details.structure_texture_score ?? '—'}%
                  </span>
                  <span>
                    {t('admin.thresholdUsed')}:{' '}
                    {reviewDelivery.comparison_details.threshold_used ?? '—'}%
                  </span>
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  {t('verificationCard.nonConclusiveNote')}
                </p>
              </div>
            )}

            {/* Audit Trail */}
            {reviewEvents.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-bold text-charcoal">
                  {t('admin.verificationAuditTrail')}
                </p>
                <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200/80 bg-canvas p-3 text-[11px] dark:border-slate-700 dark:bg-[#101A16]">
                  {reviewEvents.map((ev) => (
                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-charcoal">
                        {ev.event_type} &rarr; {ev.delivery_status_after} /{' '}
                        {ev.image_comparison_status_after}
                        {ev.similarity_score !== null && ev.similarity_score !== undefined
                          ? ` (${ev.similarity_score}%)`
                          : ''}
                      </span>
                      <span className="text-slate-400">{formatDateTime(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Manual Review Controls */}
            {reviewDelivery.rider_photo_path && reviewDelivery.ngo_photo_path && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('admin.reviewNotesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={t('admin.reviewNotesPlaceholder')}
                  className="input-field text-xs"
                />
                <div className="mt-4 flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setReviewDelivery(null)}
                    disabled={reviewBusy}
                    className="btn-secondary text-xs"
                  >
                    {t('common.close')}
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => handleAdminDeliveryDecision('Rejected')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {t('admin.rejectVerification')}
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => handleAdminDeliveryDecision('Manually Approved')}
                    className="btn-primary text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('admin.approveManually')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* NGO Self-Pickup Verification Inspection & Manual Review Modal */}
      {reviewSelfPickup && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-charcoal/55 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600">
                  {t('provider.ngoSelfPickup')}
                </p>
                <h2 className="mt-0.5 text-xl font-extrabold text-charcoal">
                  {reviewSelfPickup.listing?.title || t('ngo.surplusBatchFallback')}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {reviewSelfPickup.listing?.provider?.organization_name} &rarr;{' '}
                  {reviewSelfPickup.ngo?.organization_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewSelfPickup(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selfPickupReviewError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{selfPickupReviewError}</span>
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('admin.colPickupStatus')}
                </p>
                <div className="mt-1.5">
                  <StatusBadge status={reviewSelfPickup.pickup_status || 'pending_pickup'} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('admin.colVerificationStatus')}
                </p>
                <div className="mt-1.5">
                  <StatusBadge status={reviewSelfPickup.image_verification_status || 'pending'} />
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <p className="text-[11px] font-bold text-slate-500">
                  {t('verificationCard.similarityScoreLabel')}
                </p>
                <p className="mt-1 text-lg font-extrabold text-indigo-700 dark:text-indigo-300">
                  {reviewSelfPickup.verification_result?.similarity_score !== undefined
                    ? `${Math.round(Number(reviewSelfPickup.verification_result.similarity_score))}%`
                    : '—'}
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
                <p className="mb-2 text-xs font-bold text-charcoal">
                  {t('admin.listingReferencePhotoTitle')}
                </p>
                {reviewSelfPickup.listing?.image_url ? (
                  <img
                    src={reviewSelfPickup.listing.image_url}
                    alt={t('admin.listingReferencePhotoTitle')}
                    className="h-52 w-full rounded-xl object-cover"
                  />
                ) : (
                  <div className="flex h-52 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    {t('admin.noListingReferencePhoto')}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-charcoal">
                    {t('admin.ngoCollectionPhotoTitle')}
                  </span>
                  {reviewSelfPickup.verified_at && (
                    <span className="text-[11px] text-slate-500">
                      {formatDateTime(reviewSelfPickup.verified_at)}
                    </span>
                  )}
                </div>
                {loadingSelfPickupPhoto ? (
                  <div className="h-52 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
                ) : selfPickupPhotoUrl ? (
                  <img
                    src={selfPickupPhotoUrl}
                    alt={t('admin.ngoCollectionPhotoTitle')}
                    className="h-52 w-full rounded-xl object-cover"
                  />
                ) : (
                  <div className="flex h-52 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-400 dark:bg-slate-800">
                    {t('verificationCard.notSubmittedYet')}
                  </div>
                )}
              </div>
            </div>

            {reviewSelfPickup.ngo_pickup_image_url && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('admin.reviewNotesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={selfPickupReviewNotes}
                  onChange={(e) => setSelfPickupReviewNotes(e.target.value)}
                  placeholder={t('admin.reviewNotesPlaceholder')}
                  className="input-field text-xs"
                />
                <div className="mt-4 flex flex-wrap justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setReviewSelfPickup(null)}
                    disabled={selfPickupReviewBusy}
                    className="btn-secondary text-xs"
                  >
                    {t('common.close')}
                  </button>
                  <button
                    type="button"
                    disabled={selfPickupReviewBusy}
                    onClick={() => handleAdminSelfPickupDecision('rejected')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {t('admin.rejectVerification')}
                  </button>
                  <button
                    type="button"
                    disabled={selfPickupReviewBusy}
                    onClick={() => handleAdminSelfPickupDecision('manually_approved')}
                    className="btn-primary text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('admin.approveManually')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Community Care vs Open to All Distribution Monitoring */}
      <CollapsibleSection
        className="mt-6"
        icon={Activity}
        title={t('community.adminMonitorTitle')}
        subtitle={t('community.adminMonitorSubtitle')}
        badge={communityAllocations.length}
        defaultOpen={false}
      >
        <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">
              {t('community.optionCommunityCare')}:{' '}
              {listings.filter((l) => l.distribution_type === 'community_care').length}
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-charcoal">
              {t('community.optionOpenToAll')}:{' '}
              {listings.filter((l) => (l.distribution_type || 'open_to_all') === 'open_to_all').length}
            </span>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">
              {t('community.adminPendingReports')}:{' '}
              {communityReports.filter((r) => ['active', 'matched', 'in_progress'].includes(r.status)).length}
            </span>
            <span className="rounded-full bg-sky-100 px-3 py-1 text-sky-800">
              {t('community.adminCompletedReports')}:{' '}
              {communityReports.filter((r) => r.status === 'completed').length}
            </span>
        </div>

        {communityAllocations.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">{t('community.reportCol')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('community.batchCol')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('community.providerLabel')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('community.ngoLabel')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('community.riderLabel')}</th>
                  <th className="py-2 pr-3 font-semibold">{t('common.servings')}</th>
                  <th className="py-2 font-semibold">{t('community.allocationStatusLabel')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {communityAllocations.map((alloc) => (
                  <tr key={alloc.id}>
                    <td className="py-2.5 pr-3 font-bold text-charcoal dark:text-white">
                      {alloc.report?.report_code || alloc.community_report_id.slice(0, 8)}
                    </td>
                    <td className="py-2.5 pr-3">{alloc.listing?.title || '—'}</td>
                    <td className="py-2.5 pr-3">
                      {alloc.provider?.organization_name || alloc.provider?.full_name || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      {alloc.ngo?.organization_name || alloc.ngo?.full_name || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      {alloc.volunteer?.full_name || '—'}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold">{alloc.allocated_quantity}</td>
                    <td className="py-2.5">
                      <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-700">
                        {t(`community.allocationStatuses.${alloc.allocation_status}`)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>

    </div>
  );
}
