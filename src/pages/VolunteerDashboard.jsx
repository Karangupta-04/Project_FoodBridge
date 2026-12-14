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
  Camera,
  Bell,
  Sparkles,
  Award,
  ExternalLink as ExternalIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { JourneyProgressPanel } from '../components/journey/JourneyProgressPanel';
import { ImpactTimeline } from '../components/journey/ImpactTimeline';
import { SponsorshipOffersPanel } from '../components/recognition/SponsorshipOffersPanel';
import { ThankYouNotesPanel } from '../components/recognition/ThankYouNotesPanel';
import {
  calculateDistanceKm,
  formatDeliveryCode,
  formatRelativeTime,
  getDeliveryStatus,
  getUrgencyMeta,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { DualRoleWorkspaceBar } from '../components/common/DualRoleWorkspaceBar';
import { CameraCaptureModal } from '../components/common/CameraCaptureModal';
import { DeliveryVerificationCard } from '../components/common/DeliveryVerificationCard';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';

export function VolunteerDashboard() {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const [tasks, setTasks] = useState([]);
  const [priorityListings, setPriorityListings] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);
  const [deliveryNotes, setDeliveryNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [handoverTask, setHandoverTask] = useState(null);
  const [myCertificates, setMyCertificates] = useState([]);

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
      const [rows, pListings, notifs] = await Promise.all([
        dataService.listDeliveries(),
        profile ? dataService.getRiderPriorityListings(profile) : Promise.resolve([]),
        profile ? dataService.listNotifications(profile.id) : Promise.resolve([]),
      ]);
      setTasks(rows);
      setPriorityListings(pListings || []);
      setNotifications(notifs || []);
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
    const unsubscribe = dataService.subscribeToDeliveryUpdates(() => {
      loadData();
    });
    return unsubscribe;
  }, [loadData]);

  useEffect(() => {
    let active = true;
    if (!profile?.id) return;
    dataService
      .listMyCertificates(profile.id)
      .then((certs) => {
        if (active) setMyCertificates((certs || []).filter((c) => c.volunteer_id === profile.id));
      })
      .catch(() => {
        if (active) setMyCertificates([]);
      });
    return () => {
      active = false;
    };
  }, [profile?.id]);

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

  const handleSubmitHandoverProof = async (photoBlob, notes) => {
    if (!handoverTask) return;
    setActionError('');
    setBusyId(handoverTask.id);
    try {
      await dataService.submitRiderHandoverProof({
        task: handoverTask,
        photoFile: photoBlob,
        deliveryNotes: notes,
        volunteerProfile: profile,
      });
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const openMissions = tasks.filter((t) => t.status === 'awaiting_volunteer');
  const eligibleOpenMissions = openMissions;
  const myActive = tasks.filter(
    (t) =>
      t.volunteer_id === profile?.id && ['claimed', 'picked_up'].includes(t.status)
  );
  const myCompleted = tasks.filter(
    (t) =>
      t.volunteer_id === profile?.id &&
      ['Delivered', 'Verified'].includes(getDeliveryStatus(t))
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

      {notifications.filter((n) => !n.is_read).length > 0 && (
        <div className="mb-5 space-y-2">
          {notifications
            .filter((n) => !n.is_read)
            .slice(0, 3)
            .map((notif) => (
              <div
                key={notif.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200"
              >
                <div className="flex items-start gap-2.5">
                  <Bell className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                  <div>
                    <p className="font-bold">{notif.title}</p>
                    <p className="mt-0.5 opacity-90">{notif.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await dataService.markNotificationRead(notif.id);
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
                    );
                  }}
                  className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  {t('common.dismiss')}
                </button>
              </div>
            ))}
        </div>
      )}

      <div>
        <p className="text-base font-extrabold uppercase tracking-wide text-forest-600 dark:text-forest-400 sm:text-lg md:text-xl">
          {t('volunteer.hubLabel')}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
          {profile?.full_name} &middot; {profile?.organization_name || t('volunteer.defaultFleetLabel')}
        </h1>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t('volunteer.openPickups')}
          value={eligibleOpenMissions.length}
          hint={t('volunteer.openPickupsHint')}
          icon={Clock}
          accent="urgency"
        />
        <StatCard
          label={t('volunteer.myActiveRuns')}
          value={myActive.length}
          hint={t('volunteer.myActiveRunsHint')}
          icon={Truck}
        />
        <StatCard
          label={t('volunteer.completedRuns')}
          value={myCompleted.length}
          hint={t('volunteer.completedRunsHint')}
          icon={CheckCircle2}
        />
        <StatCard
          label={t('volunteer.mealsDelivered')}
          value={mealsDelivered}
          hint={t('volunteer.mealsDeliveredHint')}
          icon={PackageCheck}
        />
      </div>

      <CommunityHelpSection
        mode="volunteer"
        profile={profile}
        onDataChanged={loadData}
      />

      <CollapsibleSection
        className="mt-6"
        title={t('volunteer.priorityOpportunitiesTitle')}
        subtitle={t('volunteer.priorityOpportunitiesSubtitle')}
        icon={Sparkles}
        badge={priorityListings.length}
        defaultOpen={priorityListings.length > 0}
      >
        {priorityListings.length === 0 ? (
          <p className="text-xs text-slate-500">{t('volunteer.noPriorityOpportunities')}</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {priorityListings.map((item) => {
              const isTop = item.priority_rank === 1;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 transition ${
                    isTop
                      ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                          isTop
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-charcoal dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {t('volunteer.priorityRank', { rank: item.priority_rank })}
                      </span>
                      {item.distribution_type === 'community_care' && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          {t('community.optionCommunityCare')}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-forest-700 dark:text-forest-400">
                      {item.distance_km} km
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-bold text-charcoal dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {item.provider_name} &middot; {t('common.servingsCount', { count: item.servings_estimate })}
                  </p>
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-500">
                    <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-forest-600" />
                    <span>{item.pickup_address}</span>
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <StatusBadge status={item.status} />
                    <span className="text-amber-700 font-semibold">
                      {getUrgencyMeta(item.expires_at, t).timeLeftText}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CollapsibleSection>

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Missions Column */}
        <div className="space-y-8 lg:col-span-7">
          {/* Active Runs */}
          <section>
            <h2 className="text-lg font-extrabold text-charcoal">
              {t('volunteer.myActiveHeading', { count: myActive.length })}
            </h2>
            {myActive.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
                {t('volunteer.noActiveRuns')}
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
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={getDeliveryStatus(task)} domain="delivery" />
                          <span className="font-mono text-[11px] font-bold text-slate-500">
                            {formatDeliveryCode(task)}
                          </span>
                        </div>
                        {dist !== null && (
                          <span className="text-xs font-bold text-forest-700">
                            {t('volunteer.routeDistance', { km: dist })}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-base font-bold text-charcoal">
                        {task.listing?.title}
                      </h3>

                      <div className="mt-3 grid gap-3 rounded-xl bg-canvas p-3.5 text-xs sm:grid-cols-2">
                        <div>
                          <span className="font-bold uppercase tracking-wider text-forest-700">
                            {t('volunteer.pickupFrom')}
                          </span>
                          <p className="mt-1 font-semibold text-charcoal">
                            {task.provider?.organization_name}
                          </p>
                          <p className="text-slate-600">
                            {task.listing?.pickup_address}
                          </p>
                          {task.listing?.pickup_instructions && (
                            <p className="mt-1 text-[11px] italic text-slate-500">
                              {t('volunteer.notePrefix')} {task.listing.pickup_instructions}
                            </p>
                          )}
                          <p className="mt-1 inline-flex items-center gap-1 text-slate-600">
                            <Phone className="h-3 w-3" /> {task.provider?.phone}
                          </p>
                        </div>

                        <div>
                          <span className="font-bold uppercase tracking-wider text-sky-700">
                            {t('volunteer.deliverTo')}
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
                          {t('volunteer.stageAccepted')}
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 ${
                            task.status === 'picked_up'
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {t('volunteer.stagePickedUpTransit')}
                        </span>
                        <span className="text-slate-300">&rarr;</span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-400">
                          {t('volunteer.stageDelivered')}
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
                            placeholder={t('volunteer.handoffNotePlaceholder')}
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
                            {t('volunteer.confirmPickedUp')}
                          </button>
                        )}
                        {task.status === 'picked_up' && (
                          <button
                            type="button"
                            disabled={busyId === task.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setHandoverTask(task);
                            }}
                            className="btn-primary flex-1 py-2 text-xs"
                          >
                            <Camera className="h-4 w-4" />
                            {t('volunteer.verifyDelivery')}
                          </button>
                        )}
                      </div>

                      <DeliveryVerificationCard delivery={task} canViewPhotos={true} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Open Missions */}
          <section id="available-deliveries" className="scroll-mt-24">
            <h2 className="text-lg font-extrabold text-charcoal">
              {t('volunteer.availableMissionsHeading', { count: eligibleOpenMissions.length })}
            </h2>

            {loading ? (
              <div className="mt-3 card h-40 animate-pulse bg-slate-100" />
            ) : openMissions.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  icon={Navigation}
                  title={t('volunteer.allCoveredTitle')}
                  description={t('volunteer.allCoveredDesc')}
                />
              </div>
            ) : (
              <div className="mt-3 space-y-4">
                {openMissions.map((task) => {
                  const isOwnListing = task.provider_id === profile?.id;
                  const urgency = getUrgencyMeta(task.listing?.expires_at, t);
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
                              {t('volunteer.yourListingBadge')}
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-charcoal">
                          {t('common.servingsCount', {
                            count:
                              task.request?.requested_servings ||
                              task.listing?.servings_estimate,
                          })}{' '}
                          {dist !== null ? t('volunteer.routeKmSuffix', { km: dist }) : ''}
                        </span>
                      </div>

                      <h3 className="mt-2 text-base font-bold text-charcoal">
                        {task.listing?.title}
                      </h3>

                      <div className="mt-2 flex flex-col gap-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-forest-600" />
                          <strong>{t('volunteer.pickupLabel')}</strong> {task.provider?.organization_name} (
                          {task.listing?.pickup_address})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <Navigation className="h-3.5 w-3.5 text-sky-600" />
                          <strong>{t('volunteer.dropoffLabel')}</strong> {task.ngo?.organization_name} (
                          {task.ngo?.address})
                        </span>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-400">
                          {t('volunteer.createdAgo', { time: formatRelativeTime(task.created_at, t) })}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === task.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClaim(task.id);
                          }}
                          className="btn-primary py-2 text-xs"
                        >
                          {t('volunteer.claimMission')}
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
              {t('volunteer.deliveryHistoryHeading', { count: myCompleted.length })}
            </h2>
            {myCompleted.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
                {t('volunteer.deliveryHistoryEmpty')}
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {myCompleted.map((task) => (
                  <div
                    key={task.id}
                    onClick={() => setSelectedTask(task)}
                    className="card cursor-pointer p-4 transition hover:shadow-elevated"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-charcoal">
                            {task.listing?.title}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {task.provider?.organization_name} &rarr;{' '}
                          {task.ngo?.organization_name} &middot;{' '}
                          {task.delivery_notes || t('volunteer.completedFallback')}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-forest-700">
                        {t('volunteer.mealsPlus', {
                          count:
                            task.request?.requested_servings || task.listing?.servings_estimate,
                        })}
                      </span>
                    </div>

                    <DeliveryVerificationCard delivery={task} canViewPhotos={true} />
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
                  {t('volunteer.routePreview')}
                </p>
                <p className="text-sm font-bold text-charcoal">
                  {selectedTask
                    ? `${selectedTask.provider?.organization_name} → ${selectedTask.ngo?.organization_name}`
                    : t('volunteer.selectMissionHint')}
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
                  {t('volunteer.pickupNav')}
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
                  {t('volunteer.dropoffNav')}
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      <CameraCaptureModal
        isOpen={Boolean(handoverTask)}
        title={t('volunteer.handoverCameraTitle')}
        subtitle={
          handoverTask?.listing?.title
            ? t('volunteer.handoverCameraSubtitle', {
                title: handoverTask.listing.title,
                ngo: handoverTask.ngo?.organization_name || 'NGO',
              })
            : undefined
        }
        submitLabel={t('volunteer.submitHandoverPhoto')}
        showNotesInput={true}
        initialNotes={handoverTask ? deliveryNotes[handoverTask.id] || '' : ''}
        notesPlaceholder={t('volunteer.handoffNotePlaceholder')}
        onClose={() => setHandoverTask(null)}
        onSubmit={handleSubmitHandoverProof}
      />

      {/* Food Rescue Journey & Riding Savior Recognition (isolated) */}
      <div className="mt-8 space-y-6">
        <JourneyProgressPanel profile={profile} role="volunteer" />

        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
              {t('recognition.myCertificatesTitle')}
            </h3>
          </div>
          {myCertificates.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {t('recognition.myCertificatesEmpty')}
            </p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {myCertificates.map((cert) => (
                <div
                  key={cert.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div>
                    <p className="text-xs font-extrabold text-charcoal dark:text-slate-100">
                      {cert.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {cert.issuingNgoName} &middot; {cert.certificate_code}
                    </p>
                  </div>
                  <Link
                    to={`/certificates/${cert.certificate_code}`}
                    className="btn-secondary text-xs"
                  >
                    {t('recognition.viewCertificate')}
                    <ExternalIcon className="h-3 w-3" />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <SponsorshipOffersPanel profile={profile} mode="volunteer" />
          <ThankYouNotesPanel profile={profile} mode="volunteer" />
        </div>

        <ImpactTimeline profile={profile} />
      </div>
    </div>
  );
}
