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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { formatRelativeTime } from '../utils/formatters';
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
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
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
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleVerify = async (userId, status) => {
    await dataService.verifyUser(userId, status, profile);
    await loadData();
  };

  const handleExpireListing = async (listingId) => {
    await dataService.updateListingStatus(listingId, 'expired');
    await loadData();
  };

  const pendingUsersCount = users.filter(
    (u) => u.verification_status === 'pending'
  ).length;

  const filteredUsers =
    userFilter === 'all'
      ? users
      : users.filter((u) => u.verification_status === userFilter);

  // Category distribution analytics
  const categoryCounts = listings.reduce((acc, l) => {
    acc[l.category] = (acc[l.category] || 0) + (Number(l.servings_estimate) || 0);
    return acc;
  }, {});
  const maxCategoryServings = Math.max(1, ...Object.values(categoryCounts));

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
          value={loading ? '—' : stats?.totalMealsRescued.toLocaleString()}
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
          value={loading ? '—' : `${stats?.co2PreventedKg.toLocaleString()} ${t('units.kg')}`}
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

            <div className="mt-4 space-y-3">
              {filteredUsers.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  {t('admin.noAccountsMatch')}
                </p>
              ) : (
                filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-canvas p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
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
                    </div>

                    {u.role !== 'admin' && (
                      <div className="flex shrink-0 gap-2">
                        {u.verification_status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() => handleVerify(u.id, 'verified')}
                            className="btn-primary px-3 py-1.5 text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {t('admin.verify')}
                          </button>
                        )}
                        {u.verification_status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleVerify(u.id, 'rejected')}
                            className="btn-secondary px-3 py-1.5 text-xs text-rose-700 hover:border-rose-300"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            {t('admin.reject')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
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
                      <span>{t(`categories.${cat}`) !== `categories.${cat}` ? t(`categories.${cat}`) : cat}</span>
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
    </div>
  );
}
