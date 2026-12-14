import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Utensils,
  Clock,
  CheckCircle2,
  Truck,
  MapPin,
  Search,
  Sparkles,
  Map as MapIcon,
  RotateCcw,
  Camera,
  Bell,
  AlertCircle,
  Award,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { JourneyProgressPanel } from '../components/journey/JourneyProgressPanel';
import { CertificateModal } from '../components/recognition/CertificateModal';
import { ThankYouNotesPanel } from '../components/recognition/ThankYouNotesPanel';
import {
  calculateDistanceKm,
  formatDateTime,
  formatRelativeTime,
  getDeliveryStatus,
  getImageComparisonStatus,
  getUrgencyMeta,
  isValidCoordinates,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { CameraCaptureModal } from '../components/common/CameraCaptureModal';
import { DeliveryVerificationCard } from '../components/common/DeliveryVerificationCard';
import { FoodImage } from '../components/common/FoodImage';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';
import { RequestFoodModal } from '../components/ngo/RequestFoodModal';

export function NgoDashboard() {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState('requests'); // 'requests' | 'discover'
  const [requests, setRequests] = useState([]);
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedListing, setSelectedListing] = useState(null);
  const [expandedMapRequestId, setExpandedMapRequestId] = useState(null);
  const [overrideLocation, setOverrideLocation] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [confirmingDelivery, setConfirmingDelivery] = useState(null);
  const [verifyingSelfPickup, setVerifyingSelfPickup] = useState(null);
  const [certModalOpen, setCertModalOpen] = useState(false);
  const [eligibleRiders, setEligibleRiders] = useState([]);
  const [eligibleProviders, setEligibleProviders] = useState([]);
  const [actionError, setActionError] = useState('');
  const [preparationType, setPreparationType] = useState('all');

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [myReqs, available, notifs] = await Promise.all([
        dataService.listRequests({ ngoId: profile.id }),
        dataService.listListings({ includeAll: false, ngoProfile: profile }),
        dataService.listNotifications(profile.id),
      ]);
      setRequests(myReqs);
      setListings(
        available.filter((l) => getUrgencyMeta(l.expires_at).level !== 'expired')
      );
      setNotifications(notifs);
      dataService
        .listEligibleRidersForNgo(profile.id)
        .then((list) => setEligibleRiders(list || []))
        .catch(() => setEligibleRiders([]));
      dataService
        .listEligibleProvidersForNgo(profile.id)
        .then((list) => setEligibleProviders(list || []))
        .catch(() => setEligibleProviders([]));
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    loadData();
    const unsubscribe = dataService.subscribeToDeliveryUpdates(() => {
      loadData();
    });
    return unsubscribe;
  }, [loadData]);

  const handleSubmitSelfPickupVerification = async (photoBlob) => {
    if (!verifyingSelfPickup) return;
    setActionError('');
    try {
      const updated = await dataService.submitSelfPickupVerification({
        request: verifyingSelfPickup,
        photoFile: photoBlob,
        ngoProfile: profile,
      });
      if (updated?.image_verification_status === 'failed') {
        setActionError(
          updated?.verification_result?.reason || t('ngo.selfPickupFailedHint')
        );
      } else if (updated?.image_verification_status === 'review_required') {
        setActionError(t('ngo.selfPickupReviewRequiredHint'));
      }
    } finally {
      await loadData();
    }
  };

  const handleSubmitReceivedProof = async (photoBlob) => {
    if (!confirmingDelivery) return;
    setActionError('');
    try {
      await dataService.submitNgoReceivedProof({
        task: confirmingDelivery,
        photoFile: photoBlob,
        ngoProfile: profile,
      });
    } finally {
      await loadData();
    }
  };

  const handleRetryComparison = async (deliveryId) => {
    setActionError('');
    try {
      await dataService.triggerImageComparison(deliveryId);
      await loadData();
    } catch (err) {
      setActionError(err?.message || 'Image comparison failed.');
      await loadData();
    }
  };

  const handleDismissNotification = async (notificationId) => {
    await dataService.markNotificationRead(notificationId);
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n))
    );
  };

  const referenceLocation = useMemo(() => {
    if (overrideLocation && isValidCoordinates(overrideLocation.latitude, overrideLocation.longitude)) {
      return overrideLocation;
    }
    if (profile && isValidCoordinates(profile.latitude, profile.longitude)) {
      return {
        latitude: Number(profile.latitude),
        longitude: Number(profile.longitude),
        label: profile.organization_name || t('ngo.yourShelter'),
        address: profile.address || '',
        source: 'profile',
      };
    }
    return null;
  }, [overrideLocation, profile, t]);

  const sortedListings = useMemo(() => {
    const filtered = listings.filter((listing) => {
      if (preparationType === 'unclassified') return !listing.food_preparation_type;
      if (preparationType === 'all') return true;
      return listing.food_preparation_type === preparationType;
    });
    if (!referenceLocation) return filtered;
    return [...filtered].sort((a, b) => {
      const da =
        calculateDistanceKm(
          referenceLocation.latitude,
          referenceLocation.longitude,
          a.latitude,
          a.longitude
        ) ?? Number.POSITIVE_INFINITY;
      const db =
        calculateDistanceKm(
          referenceLocation.latitude,
          referenceLocation.longitude,
          b.latitude,
          b.longitude
        ) ?? Number.POSITIVE_INFINITY;
      return da - db;
    });
  }, [listings, referenceLocation, preparationType]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const activeDeliveries = requests.filter((r) =>
    ['approved', 'in_transit'].includes(r.status)
  ).length;
  const mealsReceived = requests
    .filter((r) => r.status === 'completed')
    .reduce((sum, r) => sum + (Number(r.requested_servings) || 0), 0);

  const unreadNotifications = notifications.filter((n) => !n.is_read);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <VerificationBanner />

      {actionError && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {unreadNotifications.length > 0 && (
        <div className="mb-5 space-y-2">
          {unreadNotifications.slice(0, 3).map((notif) => (
            <div
              key={notif.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <div className="flex items-start gap-2.5">
                <Bell className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
                <div>
                  <p className="font-bold">{notif.title}</p>
                  <p className="mt-0.5 opacity-90">{notif.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDismissNotification(notif.id)}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-[#15201B] dark:text-amber-200"
              >
                {t('common.dismiss')}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-base font-extrabold uppercase tracking-wide text-forest-600 dark:text-forest-400 sm:text-lg md:text-xl">
            {t('ngo.portalLabel')}
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
            {profile?.organization_name || profile?.full_name}
          </h1>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={tab === 'requests' ? 'btn-primary' : 'btn-secondary'}
          >
            {t('ngo.myRequests', { count: requests.length })}
          </button>
          <button
            type="button"
            onClick={() => setTab('discover')}
            className={tab === 'discover' ? 'btn-primary' : 'btn-secondary'}
          >
            <Search className="h-4 w-4" />
            {t('ngo.discoverSurplus', { count: listings.length })}
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t('ngo.availableNearby')}
          value={listings.length}
          hint={t('ngo.availableNearbyHint')}
          icon={Sparkles}
        />
        <StatCard
          label={t('ngo.pendingApprovals')}
          value={pendingCount}
          hint={t('ngo.pendingApprovalsHint')}
          icon={Clock}
          accent="urgency"
        />
        <StatCard
          label={t('ngo.incomingRescues')}
          value={activeDeliveries}
          hint={t('ngo.incomingRescuesHint')}
          icon={Truck}
        />
        <StatCard
          label={t('ngo.mealsReceived')}
          value={mealsReceived}
          hint={t('ngo.mealsReceivedHint')}
          icon={CheckCircle2}
        />
      </div>

      {tab === 'requests' ? (
        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-charcoal">
              {t('ngo.trackerHeading')}
            </h2>
            <Link to="/explore" className="text-xs font-semibold text-forest-600 hover:underline">
              {t('ngo.openFullMap')}
            </Link>
          </div>

          {loading ? (
            <div className="mt-4 space-y-4">
              {[1, 2].map((n) => (
                <div key={n} className="card h-36 animate-pulse bg-slate-100" />
              ))}
            </div>
          ) : requests.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                icon={Utensils}
                title={t('ngo.emptyRequestsTitle')}
                description={t('ngo.emptyRequestsDesc')}
                action={
                  <button
                    type="button"
                    onClick={() => setTab('discover')}
                    className="btn-primary"
                  >
                    {t('ngo.browseAvailable')}
                  </button>
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {requests.map((req) => {
                const isMapOpen = expandedMapRequestId === req.id;
                const pickupLat = req.listing?.latitude ?? req.listing?.provider?.latitude;
                const pickupLng = req.listing?.longitude ?? req.listing?.provider?.longitude;
                const hasPickupCoords = isValidCoordinates(pickupLat, pickupLng);
                const hasDropoffCoords = isValidCoordinates(profile?.latitude, profile?.longitude);

                return (
                  <div key={req.id} className="card p-5">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="flex items-start gap-4">
                        <FoodImage
                          src={req.listing?.image_url}
                          alt={req.listing?.title || 'Food batch'}
                          className="h-20 w-24 shrink-0 rounded-xl object-cover"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={req.status} />
                            {req.delivery && (
                              <StatusBadge
                                status={getDeliveryStatus(req.delivery)}
                                domain="delivery"
                              />
                            )}
                            <span className="text-[11px] text-slate-400">
                              {formatRelativeTime(req.created_at, t)}
                            </span>
                          </div>
                          <h3 className="mt-1.5 text-base font-bold text-charcoal">
                            {req.listing?.title || t('ngo.surplusBatchFallback')}
                          </h3>
                          <p className="text-xs text-slate-600">
                            {t('ngo.fromProvider')}{' '}
                            <span className="font-semibold">
                              {req.listing?.provider?.organization_name || t('common.provider')}
                            </span>{' '}
                            &middot; {t('common.servingsCount', { count: req.requested_servings })} &middot;{' '}
                            {req.delivery_preference === 'volunteer'
                              ? t('ngo.ridingSaviorMethod')
                              : t('ngo.selfPickupMethod')}
                          </p>
                          {req.listing?.pickup_address && (
                            <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <MapPin className="h-3 w-3 text-forest-600" />
                              {req.listing.pickup_address}
                            </p>
                          )}
                          {req.provider_response_note && (
                            <p className="mt-1.5 text-xs text-forest-700">
                              {t('ngo.providerNote', { note: req.provider_response_note })}
                            </p>
                          )}
                          {req.delivery?.volunteer && (
                            <p className="mt-1 text-xs font-medium text-sky-700">
                              {t('ngo.assignedRidingSavior', {
                                name: req.delivery.volunteer.full_name,
                                phone: req.delivery.volunteer.phone,
                              })}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {req.delivery &&
                          getDeliveryStatus(req.delivery) === 'Delivered' &&
                          req.delivery.rider_photo_path &&
                          (!req.delivery.ngo_photo_path ||
                            ['Not Matched', 'Comparison Failed'].includes(
                              getImageComparisonStatus(req.delivery)
                            )) && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmingDelivery({
                                  ...req.delivery,
                                  listing: req.listing,
                                })
                              }
                              className="btn-primary text-xs"
                            >
                              <Camera className="h-4 w-4" />
                              {t('ngo.verifyFoodReceived')}
                            </button>
                          )}
                        {req.delivery &&
                          req.delivery.rider_photo_path &&
                          req.delivery.ngo_photo_path &&
                          ['Comparison Failed', 'Processing'].includes(
                            getImageComparisonStatus(req.delivery)
                          ) && (
                            <button
                              type="button"
                              onClick={() => handleRetryComparison(req.delivery.id)}
                              className="btn-secondary text-xs"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {t('ngo.retryComparison')}
                            </button>
                          )}
                        {hasPickupCoords && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMapRequestId(isMapOpen ? null : req.id)
                            }
                            className="btn-secondary text-xs"
                          >
                            <MapIcon className="h-3.5 w-3.5 text-forest-600" />
                            {isMapOpen ? t('ngo.hideRouteMap') : t('ngo.trackMap')}
                          </button>
                        )}
                        {req.status === 'approved' &&
                          req.delivery_preference === 'self_pickup' &&
                          (req.pickup_status || 'pending_pickup') === 'pending_pickup' &&
                          !['verified', 'manually_approved'].includes(
                            req.image_verification_status
                          ) && (
                            <button
                              type="button"
                              onClick={() => setVerifyingSelfPickup(req)}
                              className="btn-primary text-xs"
                            >
                              <Camera className="h-4 w-4" />
                              {t('ngo.verifyFoodCollection')}
                            </button>
                          )}
                      </div>
                    </div>

                    {req.delivery_preference === 'self_pickup' &&
                      ['approved', 'completed'].includes(req.status) && (
                        <div className="mt-3 rounded-2xl border border-slate-200/90 bg-canvas p-3.5 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-charcoal">
                              {t('ngo.selfPickupVerificationTitle')}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge
                                status={req.pickup_status || 'pending_pickup'}
                              />
                              <StatusBadge
                                status={req.image_verification_status || 'pending'}
                              />
                            </div>
                          </div>

                          {req.verified_at && (
                            <p className="mt-1.5 text-[11px] text-forest-700 dark:text-forest-400">
                              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                              {t('ngo.selfPickupVerifiedAt', {
                                time: formatDateTime(req.verified_at),
                              })}
                            </p>
                          )}

                          {req.verification_result?.similarity_score !== undefined && (
                            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                              {t('verificationCard.similarityScoreLabel')}:{' '}
                              <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                {Math.round(Number(req.verification_result.similarity_score))}%
                              </span>
                            </p>
                          )}

                          {req.image_verification_status === 'failed' && (
                            <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                              {req.verification_result?.reason ||
                                t('ngo.selfPickupFailedHint')}
                            </p>
                          )}

                          {req.image_verification_status === 'review_required' && (
                            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                              {t('ngo.selfPickupReviewRequiredHint')}
                            </p>
                          )}

                          {req.image_verification_status === 'rejected' && (
                            <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
                              {req.admin_review_notes || t('ngo.selfPickupRejectedHint')}
                            </p>
                          )}
                        </div>
                      )}

                    {req.delivery && (
                      <DeliveryVerificationCard
                        delivery={req.delivery}
                        canViewPhotos={true}
                      />
                    )}

                    {isMapOpen && hasPickupCoords && (
                      <div className="mt-4 border-t border-slate-100 pt-4">
                        {hasDropoffCoords ? (
                          <FoodBridgeMap
                            mode="route"
                            routePair={{
                              pickup: {
                                latitude: pickupLat,
                                longitude: pickupLng,
                                label:
                                  req.listing?.provider?.organization_name || 'Pickup Point',
                                address: req.listing?.pickup_address,
                              },
                              dropoff: {
                                latitude: profile.latitude,
                                longitude: profile.longitude,
                                label: profile.organization_name || 'Your Shelter',
                                address: profile.address,
                              },
                            }}
                            heightClass="h-64"
                            enableSearch={false}
                            enableCurrentLocation={false}
                          />
                        ) : (
                          <FoodBridgeMap
                            mode="browse"
                            listings={[req.listing]}
                            heightClass="h-56"
                            enableSearch={false}
                            enableCurrentLocation={false}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="mt-8 space-y-4">
          <div className="card flex flex-wrap items-center gap-2 p-3" role="group" aria-label={t('foodPreparationTypes.filterLabel')}>
            {['all', 'cooked', 'raw', 'unclassified'].map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={preparationType === type}
                onClick={() => setPreparationType(type)}
                className={preparationType === type ? 'btn-primary' : 'btn-secondary'}
              >
                {t(`foodPreparationTypes.${type}`)}
              </button>
            ))}
          </div>
          {overrideLocation && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-forest-200/80 bg-forest-50/70 px-4 py-2.5 text-xs">
              <span className="text-forest-800">
                {t('ngo.showingDistancesFrom')}{' '}
                <strong>{overrideLocation.address || overrideLocation.label}</strong>
              </span>
              <button
                type="button"
                onClick={() => setOverrideLocation(null)}
                className="inline-flex items-center gap-1 font-bold text-forest-700 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                {t('ngo.useShelterLocation')}
              </button>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            {sortedListings.length === 0 ? (
              <div className="lg:col-span-7">
                <EmptyState
                  icon={Utensils}
                  title={t('ngo.noFoodTypeMatches')}
                  description={t('ngo.noFoodTypeMatchesHint')}
                />
              </div>
            ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
              {sortedListings.map((item) => {
                const urgency = getUrgencyMeta(item.expires_at, t);
                const dist = referenceLocation
                  ? calculateDistanceKm(
                      referenceLocation.latitude,
                      referenceLocation.longitude,
                      item.latitude,
                      item.longitude
                    )
                  : null;
                return (
                  <div key={item.id} className="card flex flex-col overflow-hidden">
                    <div className="relative">
                      <FoodImage
                        src={item.image_url}
                        alt={item.title}
                        className="h-36 w-full object-cover"
                      />
                      <span
                        className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${urgency.badgeClass}`}
                      >
                        <Clock className="h-3 w-3" />
                        {urgency.timeLeftText}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <span className="text-xs font-semibold text-forest-600">
                        {item.food_preparation_type
                          ? t(`foodPreparationTypes.${item.food_preparation_type}`)
                          : t('foodPreparationTypes.unclassified')}
                        {' · '}{t(`categories.${item.category}`) !== `categories.${item.category}` ? t(`categories.${item.category}`) : item.category} &middot; {t('common.servingsCount', { count: item.servings_estimate })}
                      </span>
                      <h3 className="mt-1 text-sm font-bold text-charcoal">{item.title}</h3>
                      {item.dietary_tags?.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.dietary_tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            >
                              {t(`dietary.${tag}`) !== `dietary.${tag}` ? t(`dietary.${tag}`) : tag}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{item.pickup_address}</span>
                        </span>
                        {dist !== null && (
                          <span className="shrink-0 font-bold text-charcoal">{dist} {t('common.km')}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={profile?.verification_status !== 'verified'}
                        onClick={() => setSelectedListing(item)}
                        className="btn-primary mt-4 w-full py-2 text-xs"
                      >
                        {t('ngo.requestBatch')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            <div className="lg:col-span-5">
              <div className="sticky top-20 card p-3.5">
                <FoodBridgeMap
                  mode="browse"
                  listings={sortedListings}
                  userLocation={
                    referenceLocation
                      ? {
                          latitude: referenceLocation.latitude,
                          longitude: referenceLocation.longitude,
                          label: referenceLocation.label,
                          address: referenceLocation.address,
                        }
                      : null
                  }
                  enableSearch={true}
                  enableCurrentLocation={true}
                  searchPlaceholder={t('ngo.searchNearShelter')}
                  heightClass="h-[500px]"
                  onCurrentLocation={(loc) =>
                    setOverrideLocation({
                      latitude: loc.latitude,
                      longitude: loc.longitude,
                      label: loc.locality || t('ngo.liveGpsLocation'),
                      address: loc.address || loc.locality || '',
                      source: 'gps',
                    })
                  }
                  onSearchAreaSelect={(place) =>
                    setOverrideLocation({
                      latitude: place.latitude,
                      longitude: place.longitude,
                      label: place.name,
                      address: place.fullAddress,
                      source: 'search',
                    })
                  }
                  onSelectListing={(item) => setSelectedListing(item)}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {selectedListing && (
        <RequestFoodModal
          listing={selectedListing}
          onClose={() => {
            setSelectedListing(null);
            loadData();
          }}
          onSubmitted={() => {
            setSelectedListing(null);
            setTab('requests');
            loadData();
          }}
        />
      )}

      <CameraCaptureModal
        isOpen={Boolean(confirmingDelivery)}
        title={t('ngo.confirmCameraTitle')}
        subtitle={
          confirmingDelivery?.listing?.title
            ? t('ngo.confirmCameraSubtitle', {
                title: confirmingDelivery.listing.title,
              })
            : undefined
        }
        submitLabel={t('ngo.confirmFoodReceived')}
        onClose={() => setConfirmingDelivery(null)}
        onSubmit={handleSubmitReceivedProof}
      />

      <CameraCaptureModal
        isOpen={Boolean(verifyingSelfPickup)}
        stageBadgeText={t('ngo.selfPickupCameraBadge')}
        allowGalleryFallback={false}
        title={t('ngo.verifyFoodCollection')}
        subtitle={
          verifyingSelfPickup?.listing?.title
            ? t('ngo.selfPickupCameraSubtitle', {
                title: verifyingSelfPickup.listing.title,
              })
            : undefined
        }
        submitLabel={t('ngo.submitVerification')}
        onClose={() => setVerifyingSelfPickup(null)}
        onSubmit={handleSubmitSelfPickupVerification}
      />

      {/* Food Rescue Journey, Certificates & Appreciation (isolated) */}
      <div className="mt-8 space-y-6">
        <JourneyProgressPanel profile={profile} role="ngo" />

        {profile?.verification_status === 'verified' && (
          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
                  <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
                    {t('recognition.ngoCertificatesTitle')}
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {t('recognition.ngoCertificatesSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCertModalOpen(true)}
                className="btn-primary text-xs"
              >
                <Award className="h-3.5 w-3.5" />
                {t('recognition.issueCertificateBtn')}
              </button>
            </div>
          </section>
        )}

        <ThankYouNotesPanel profile={profile} mode="ngo" />
      </div>

      <CertificateModal
        open={certModalOpen}
        onClose={() => setCertModalOpen(false)}
        ngoProfile={profile}
        eligibleRiders={eligibleRiders}
        eligibleProviders={eligibleProviders}
      />
    </div>
  );
}
