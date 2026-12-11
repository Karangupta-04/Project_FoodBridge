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
import { dataService } from '../services/dataService';
import {
  formatRelativeTime,
  ROLE_META,
  CAPABILITY_META,
  getProfileCapabilities,
} from '../utils/formatters';
import { StatCard } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';

export function AdminDashboard() {
  const { profile } = useAuth();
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
        <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
          Trust, Verification & Operations Console
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
          FoodBridge Admin Overview
        </h1>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Pending Verifications"
          value={pendingUsersCount}
          hint="Organizations awaiting review"
          icon={AlertTriangle}
          accent="urgency"
        />
        <StatCard
          label="Meals Rescued"
          value={loading ? '—' : stats?.totalMealsRescued.toLocaleString()}
          hint="Cumulative platform impact"
          icon={UtensilsCrossed}
        />
        <StatCard
          label="Verified Partners"
          value={
            loading
              ? '—'
              : (stats?.verifiedProviders || 0) + (stats?.verifiedNgos || 0)
          }
          hint={`${stats?.verifiedProviders || 0} providers • ${
            stats?.verifiedNgos || 0
          } NGOs`}
          icon={Users}
        />
        <StatCard
          label="CO₂ Prevented"
          value={loading ? '—' : `${stats?.co2PreventedKg.toLocaleString()} kg`}
          hint="Estimated emissions saved"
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
                  Organization Verification Queue
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['pending', 'verified', 'rejected', 'all'].map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setUserFilter(f)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                      userFilter === f
                        ? 'bg-forest-600 text-white'
                        : 'bg-canvas text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {filteredUsers.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No accounts match the "{userFilter}" filter.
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
                          {ROLE_META[u.role]?.label || u.role}
                        </span>
                        {getProfileCapabilities(u)
                          .filter((cap) => cap !== u.role)
                          .map((cap) => (
                            <span
                              key={cap}
                              className="rounded-md bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-700 ring-1 ring-forest-200"
                            >
                              + {CAPABILITY_META[cap]?.label || cap}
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
                        Reg ID: {u.registration_number || 'N/A'} &middot; {u.address}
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
                            Verify
                          </button>
                        )}
                        {u.verification_status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleVerify(u.id, 'rejected')}
                            className="btn-secondary px-3 py-1.5 text-xs text-rose-700 hover:border-rose-300"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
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
              Surplus Servings by Category
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Volume tracked across active and completed batches
            </p>
            <div className="mt-4 space-y-3">
              {Object.entries(categoryCounts).map(([cat, count]) => {
                const pct = Math.round((count / maxCategoryServings) * 100);
                return (
                  <div key={cat}>
                    <div className="flex justify-between text-xs font-semibold text-charcoal">
                      <span>{cat}</span>
                      <span>{count} servings</span>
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
                Live Platform Activity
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
                    {formatRelativeTime(log.created_at)}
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
          All Surplus Listings Monitor ({listings.length})
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <th className="pb-3 pr-4">Batch</th>
                <th className="pb-3 pr-4">Provider</th>
                <th className="pb-3 pr-4">Servings</th>
                <th className="pb-3 pr-4">Status</th>
                <th className="pb-3 text-right">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {listings.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-4 font-semibold text-charcoal">
                    {item.title}
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {item.provider?.organization_name || 'Provider'}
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
                        Close / Expire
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
