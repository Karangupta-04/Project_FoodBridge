import { useEffect, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Truck,
  MapPin,
  Navigation,
  CheckCircle2,
  PackageCheck,
  Clock,
  Phone,
  ExternalLink,
  AlertCircle,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dataService } from '../services/dataService';
import {
  calculateDistanceKm,
  formatRelativeTime,
  getUrgencyMeta,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { DualRoleWorkspaceBar } from '../components/common/DualRoleWorkspaceBar';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';

export function VolunteerDashboard() {
  const { profile } = useAuth();
  const location = useLocation();
  const [tasks, setTasks] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);
  const [deliveryNotes, setDeliveryNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.slice(1);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [location.hash]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setActionError('');
    try {
      const rows = await dataService.listDeliveries();
      setTasks(rows);
      setSelectedTask((prev) => {
        if (prev) {
          const updated = rows.find((r) => r.id === prev.id);
          if (updated) return updated;
        }
        return (
          rows.find(
            (r) =>
              (r.status === 'awaiting_volunteer' && r.provider_id !== profile?.id) ||
              (r.volunteer_id === profile?.id && ['claimed', 'picked_up'].includes(r.status))
          ) ||
          rows[0] ||
          null
        );
      });
    } catch (err) {
      setActionError(err.message || 'Could not load volunteer delivery missions.');
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleClaim = async (taskId) => {
    setActionError('');
    setBusyId(taskId);
    try {
      await dataService.claimDelivery(taskId, profile);
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Could not claim this delivery assignment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvance = async (task, nextStatus) => {
    setActionError('');
    setBusyId(task.id);
    try {
      await dataService.advanceDelivery(
        task,
        nextStatus,
        profile,
        deliveryNotes[task.id] || ''
      );
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Could not update delivery status.');
    } finally {
      setBusyId(null);
    }
  };

  const openMissions = tasks.filter((t) => t.status === 'awaiting_volunteer');
  const eligibleOpenMissions = openMissions.filter(
    (t) => t.provider_id !== profile?.id
  );
  const myActive = tasks.filter(
    (t) =>
      t.volunteer_id === profile?.id && ['claimed', 'picked_up'].includes(t.status)
  );
  const myCompleted = tasks.filter(
    (t) => t.volunteer_id === profile?.id && t.status === 'delivered'
  );
  const mealsDelivered = myCompleted.reduce(
    (sum, t) =>
      sum +
      (Number(t.request?.requested_servings || t.listing?.servings_estimate) || 0),
    0
  );

  const activeRoutePair =
    selectedTask?.provider && selectedTask?.ngo
      ? {
          pickup: {
            latitude: selectedTask.listing?.latitude || selectedTask.provider.latitude,
            longitude: selectedTask.listing?.longitude || selectedTask.provider.longitude,
            label: selectedTask.provider.organization_name || 'Provider',
            address: selectedTask.listing?.pickup_address || selectedTask.provider.address,
          },
          dropoff: {
            latitude: selectedTask.ngo.latitude,
            longitude: selectedTask.ngo.longitude,
            label: selectedTask.ngo.organization_name || 'NGO',
            address: selectedTask.ngo.address,
          },
        }
      : null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <VerificationBanner />
      <DualRoleWorkspaceBar activeMode="volunteer" />

      {actionError && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
          {profile?.role === 'provider'
            ? 'Riding Volunteer Hub • Dual-Role Mode'
            : 'Volunteer Logistics Hub'}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
          {profile?.full_name} &middot; {profile?.organization_name || 'Rescue Courier'}
        </h1>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Open Pickups"
          value={eligibleOpenMissions.length}
          hint="Eligible missions ready to claim"
          icon={Clock}
          accent="urgency"
        />
        <StatCard
          label="My Active Runs"
          value={myActive.length}
          hint="Claimed or en route"
          icon={Truck}
        />
        <StatCard
          label="Completed Runs"
          value={myCompleted.length}
          hint="Verified handoffs"
          icon={CheckCircle2}
        />
        <StatCard
          label="Meals Delivered"
          value={mealsDelivered}
          hint="Direct community impact"
          icon={PackageCheck}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Missions Column */}
        <div className="space-y-8 lg:col-span-7">
          {/* Active Runs */}
          <section>
            <h2 className="text-lg font-extrabold text-charcoal">
              My Active Rescue Runs ({myActive.length})
            </h2>
            {myActive.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
                You have no active pickups right now. Claim an open mission below to begin
                transport.
              </div>
            ) : (
              <div className="mt-3 space-y-4">
                {myActive.map((task) => {
                  const dist = calculateDistanceKm(
                    task.listing?.latitude || task.provider?.latitude,
                    task.listing?.longitude || task.provider?.longitude,
                    task.ngo?.latitude,
                    task.ngo?.longitude
                  );
                  return (
                    <div
                      key={task.id}
                      onClick={() => setSelectedTask(task)}
                      className={`card cursor-pointer p-5 transition ${
                        selectedTask?.id === task.id
                          ? 'ring-2 ring-forest-600'
                          : 'hover:shadow-elevated'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <StatusBadge status={task.status} />
                        {dist !== null && (
                          <span className="text-xs font-bold text-forest-700">
                            Route distance: {dist} km
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-base font-bold text-charcoal">
                        {task.listing?.title}
                      </h3>

                      <div className="mt-3 grid gap-3 rounded-xl bg-canvas p-3.5 text-xs sm:grid-cols-2">
                        <div>
                          <span className="font-bold uppercase tracking-wider text-forest-700">
                            1. Pickup From
                          </span>
                          <p className="mt-1 font-semibold text-charcoal">
                            {task.provider?.organization_name}
                          </p>
                          <p className="text-slate-600">
                            {task.listing?.pickup_address}
                          </p>
                          {task.listing?.pickup_instructions && (
                            <p className="mt-1 text-[11px] italic text-slate-500">
                              Note: {task.listing.pickup_instructions}
                            </p>
                          )}
                          <p className="mt-1 inline-flex items-center gap-1 text-slate-600">
                            <Phone className="h-3 w-3" /> {task.provider?.phone}
                          </p>
                        </div>

                        <div>
                          <span className="font-bold uppercase tracking-wider text-sky-700">
                            2. Deliver To
                          </span>
                          <p className="mt-1 font-semibold text-charcoal">
                            {task.ngo?.organization_name}
                          </p>
                          <p className="text-slate-600">{task.ngo?.address}</p>
                          <p className="mt-1 inline-flex items-center gap-1 text-slate-600">
                            <Phone className="h-3 w-3" /> {task.ngo?.phone}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-forest-700">
                          1. Accepted
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 ${
                            task.status === 'picked_up'
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          2. Picked Up &bull; In Transit
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-400">
                          3. Delivered
                        </span>
                      </div>

                      {task.status === 'picked_up' && (
                        <div className="mt-3">
                          <input
                            type="text"
                            value={deliveryNotes[task.id] || ''}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setDeliveryNotes((prev) => ({
                                ...prev,
                                [task.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional handoff note (e.g. received by warden)..."
                            className="input-field text-xs"
                          />
                        </div>
                      )}

                      <div className="mt-4 flex gap-3">
                        {task.status === 'claimed' && (
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAdvance(task, 'picked_up');
                            }}
                            className="btn-primary flex-1 py-2 text-xs"
                          >
                            <Truck className="h-4 w-4" />
                            Confirm Food Picked Up (En Route)
                          </button>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-forest-700">
                          1. Accepted
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 ${
                            task.status === 'picked_up'
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          2. Picked Up &bull; In Transit
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-400">
                          3. Delivered
                        </span>
                      </div>

                      {task.status === 'picked_up' && (
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAdvance(task, 'delivered');
                            }}
                            className="btn-primary flex-1 py-2 text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Mark Delivered to NGO
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Open Missions */}
          <section id="available-deliveries" className="scroll-mt-24">
            <h2 className="text-lg font-extrabold text-charcoal">
              Available Rescue Missions ({eligibleOpenMissions.length})
            </h2>

            {loading ? (
              <div className="mt-3 card h-40 animate-pulse bg-slate-100" />
            ) : openMissions.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  icon={Navigation}
                  title="All approved deliveries are covered"
                  description="When a food provider approves an NGO request needing courier transport, it appears here automatically."
                />
              </div>
            ) : (
              <div className="mt-3 space-y-4">
                {openMissions.map((task) => {
                  const isOwnListing = task.provider_id === profile?.id;
                  const urgency = getUrgencyMeta(task.listing?.expires_at);
                  const dist = calculateDistanceKm(
                    task.listing?.latitude || task.provider?.latitude,
                    task.listing?.longitude || task.provider?.longitude,
                    task.ngo?.latitude,
                    task.ngo?.longitude
                  );

                  return (
                    <div
                      key={task.id}
                      onClick={() => setSelectedTask(task)}
                      className={`card cursor-pointer p-5 transition ${
                        selectedTask?.id === task.id
                          ? 'ring-2 ring-forest-600'
                          : 'hover:shadow-elevated'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={task.status} />
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${urgency.badgeClass}`}
                          >
                            {urgency.timeLeftText}
                          </span>
                          {isOwnListing && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                              <ShieldAlert className="h-3 w-3" />
                              Your Listing
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-charcoal">
                          {task.request?.requested_servings ||
                            task.listing?.servings_estimate}{' '}
                          servings {dist !== null ? `• ${dist} km route` : ''}
                        </span>
                      </div>

                      <h3 className="mt-2 text-base font-bold text-charcoal">
                        {task.listing?.title}
                      </h3>

                      <div className="mt-2 flex flex-col gap-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-forest-600" />
                          <strong>Pickup:</strong> {task.provider?.organization_name} (
                          {task.listing?.pickup_address})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Navigation className="h-3.5 w-3.5 text-sky-600" />
                          <strong>Drop-off:</strong> {task.ngo?.organization_name} (
                          {task.ngo?.address})
                        </span>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          {isOwnListing
                            ? 'Another volunteer must claim your own food batch.'
                            : `Created ${formatRelativeTime(task.created_at)}`}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === task.id || isOwnListing}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClaim(task.id);
                          }}
                          className="btn-primary py-2 text-xs"
                        >
                          {isOwnListing ? 'Own Listing (Ineligible)' : 'Claim Pickup Mission'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Completed Runs */}
          <section id="delivery-history" className="scroll-mt-24">
            <h2 className="text-lg font-extrabold text-charcoal">
              My Delivery History ({myCompleted.length})
            </h2>
            {myCompleted.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
                Completed food rescue deliveries will appear here with handoff notes and
                meal counts.
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {myCompleted.map((task) => (
                  <div
                    key={task.id}
                    className="card flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status="delivered" />
                        <span className="text-xs font-bold text-charcoal">
                          {task.listing?.title}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {task.provider?.organization_name} &rarr;{' '}
                        {task.ngo?.organization_name} &middot;{' '}
                        {task.delivery_notes || 'Completed'}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-forest-700">
                      +{task.request?.requested_servings || task.listing?.servings_estimate}{' '}
                      meals
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Sticky Route Map Column */}
        <div className="lg:col-span-5">
          <div className="sticky top-20 card p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
                  Route Preview
                </p>
                <p className="text-sm font-bold text-charcoal">
                  {selectedTask
                    ? `${selectedTask.provider?.organization_name} → ${selectedTask.ngo?.organization_name}`
                    : 'Select any mission to view route'}
                </p>
              </div>
            </div>
            <FoodBridgeMap
              mode="route"
              routePair={activeRoutePair}
              enableCurrentLocation={true}
              enableSearch={false}
              heightClass="h-[440px]"
            />
            {activeRoutePair && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                    `${activeRoutePair.pickup.latitude},${activeRoutePair.pickup.longitude}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary justify-center py-2 text-xs"
                >
                  <MapPin className="h-3.5 w-3.5 text-forest-600" />
                  Pickup Nav
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                    `${activeRoutePair.dropoff.latitude},${activeRoutePair.dropoff.longitude}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary justify-center py-2 text-xs"
                >
                  <Navigation className="h-3.5 w-3.5 text-sky-600" />
                  Drop-off Nav
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
