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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import {
  calculateDistanceKm,
  formatRelativeTime,
  getUrgencyMeta,
  isValidCoordinates,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { VerificationBanner } from '../components/common/VerificationBanner';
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
  const [preparationType, setPreparationType] = useState('all');

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    try {
      const [myReqs, available] = await Promise.all([
        dataService.listRequests({ ngoId: profile.id }),
        dataService.listListings({ includeAll: false }),
      ]);
      setRequests(myReqs);
      setListings(
        available.filter((l) => getUrgencyMeta(l.expires_at).level !== 'expired')
      );
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleConfirmSelfPickup = async (req) => {
    await dataService.confirmSelfPickupComplete(req, profile);
    await loadData();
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

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <VerificationBanner />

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
                              <StatusBadge status={req.delivery.status} />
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
                          req.delivery_preference === 'self_pickup' && (
                            <button
                              type="button"
                              onClick={() => handleConfirmSelfPickup(req)}
                              className="btn-primary text-xs"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {t('ngo.confirmSelfPickup')}
                            </button>
                          )}
                      </div>
                    </div>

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
          onClose={() => setSelectedListing(null)}
          onSubmitted={() => {
            setSelectedListing(null);
            setTab('requests');
            loadData();
          }}
        />
      )}
    </div>
  );
}
