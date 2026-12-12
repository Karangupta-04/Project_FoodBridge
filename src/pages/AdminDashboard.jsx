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
  formatRelativeTime,
  getProfileCapabilities,
  hasCapability,
} from '../utils/formatters';
import { StatCard } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';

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

  const loadData = useCallback(async () => {
    setLoading(true);
    setActionError('');
    try {
      const [u, l, act, s] = await Promise.all([
        dataService.listUsers(),
        dataService.listListings({ includeAll: true }),
        dataService.listActivityLogs(),
        dataService.getPlatformStats(),
      ]);
      setUsers(u);
      setListings(l);
      setLogs(act);
      setStats(s);
    } catch (err) {
      setActionError(err.message || t('admin.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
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

      {/* Platform Listings Oversight */}
      <section className="mt-8 card p-5 sm:p-6">
        <h2 className="text-base font-extrabold text-charcoal">
          {t('admin.allListingsMonitor', { count: listings.length })}
        </h2>
        <div className="mt-4 overflow-x-auto">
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
      </section>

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
          {t('admin.co2MethodologyFormula', { factor: activeCo2Factor })}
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
    </div>
  );
}
