import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  MapPin,
  Clock,
  SlidersHorizontal,
  List,
  Map as MapIcon,
  ShieldCheck,
  Utensils,
  Navigation,
  Eye,
  X,
  Crosshair,
  RotateCcw,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  FOOD_CATEGORIES,
  getUrgencyMeta,
  calculateDistanceKm,
  formatDateTime,
  isValidCoordinates,
  hasCapability,
} from '../utils/formatters';
import { FoodImage } from '../components/common/FoodImage';
import { StatusBadge } from '../components/common/StatusBadge';
import { EmptyState } from '../components/common/StatCard';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';
import { RequestFoodModal } from '../components/ngo/RequestFoodModal';

export function ExplorePage() {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [preparationType, setPreparationType] = useState('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [radiusKm, setRadiusKm] = useState('all'); // 'all' | '2' | '5' | '10'
  const [sortBy, setSortBy] = useState('nearest'); // 'nearest' | 'urgency'
  const [viewMode, setViewMode] = useState('split'); // 'split' | 'list' | 'map'
  const [selectedListing, setSelectedListing] = useState(null);
  const [detailListing, setDetailListing] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [focusCoords, setFocusCoords] = useState(null);
  const [toast, setToast] = useState(null);

  // Active reference location for distance sorting (live GPS or searched area overrides saved profile only in session)
  const [overrideLocation, setOverrideLocation] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const rows = await dataService.listListings({
        includeAll: false,
        ngoProfile: profile?.role === 'ngo' ? profile : null,
      });
      setListings(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [profile?.id, profile?.role, profile?.latitude, profile?.longitude]);

  const referenceLocation = useMemo(() => {
    if (overrideLocation && isValidCoordinates(overrideLocation.latitude, overrideLocation.longitude)) {
      return overrideLocation;
    }
    if (profile && isValidCoordinates(profile.latitude, profile.longitude)) {
      return {
        latitude: Number(profile.latitude),
        longitude: Number(profile.longitude),
        label: profile.organization_name || profile.full_name || 'Saved Profile Location',
        address: profile.address || '',
        source: 'profile',
      };
    }
    return null;
  }, [overrideLocation, profile]);

  const enrichedAndFiltered = useMemo(() => {
    const withDistance = listings
      .filter((item) => {
        const urgency = getUrgencyMeta(item.expires_at);
        if (urgency.level === 'expired') return false;
        if (preparationType === 'unclassified' && item.food_preparation_type) return false;
        if (
          ['raw', 'cooked'].includes(preparationType) &&
          item.food_preparation_type !== preparationType
        ) return false;
        if (category !== 'All' && item.category !== category) return false;
        if (vegOnly && !item.dietary_tags?.includes('Vegetarian')) return false;
        if (urgentOnly && !['critical', 'urgent'].includes(urgency.level)) return false;
        if (search.trim()) {
          const q = search.toLowerCase();
          const hay = `${item.title} ${item.description} ${item.pickup_address} ${
            item.provider?.organization_name || ''
          }`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((item) => {
        const distanceKm = referenceLocation
          ? calculateDistanceKm(
              referenceLocation.latitude,
              referenceLocation.longitude,
              item.latitude,
              item.longitude
            )
          : null;
        return { ...item, _distanceKm: distanceKm };
      });

    const radiusFiltered =
      radiusKm !== 'all' && referenceLocation
        ? withDistance.filter(
            (item) => item._distanceKm !== null && item._distanceKm <= Number(radiusKm)
          )
        : withDistance;

    return [...radiusFiltered].sort((a, b) => {
      if (sortBy === 'nearest' && referenceLocation) {
        const da = a._distanceKm ?? Number.POSITIVE_INFINITY;
        const db = b._distanceKm ?? Number.POSITIVE_INFINITY;
        if (da !== db) return da - db;
      }
      return new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime();
    });
  }, [listings, category, preparationType, vegOnly, urgentOnly, search, radiusKm, sortBy, referenceLocation]);

  const handleRequestClick = (item) => {
    if (!profile) {
      navigate('/auth');
      return;
    }
    if (!hasCapability(profile, 'ngo')) {
      setToast({
        type: 'info',
        message: t('explore.ngoOnlyToast'),
      });
      return;
    }
    setDetailListing(null);
    setSelectedListing(item);
  };

  const handleFocusOnMap = (item) => {
    setHighlightedId(item.id);
    if (isValidCoordinates(item.latitude, item.longitude)) {
      setFocusCoords({
        latitude: item.latitude,
        longitude: item.longitude,
        zoom: 15,
        nonce: Date.now(),
      });
    }
    if (viewMode === 'list') {
      setViewMode('split');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
            {t('explore.title')}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {t('explore.subtitle')}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'split'
                ? 'bg-forest-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t('explore.splitView')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'list'
                ? 'bg-forest-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            {t('explore.list')}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              viewMode === 'map'
                ? 'bg-forest-600 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
            {t('explore.map')}
          </button>
        </div>
      </div>

      {toast && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-200 bg-urgency-light px-4 py-3 text-xs font-semibold text-amber-950">
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="underline">
            {t('common.dismiss')}
          </button>
        </div>
      )}

      {/* Active Reference Location Context */}
      {referenceLocation && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-forest-200/80 bg-forest-50/70 px-4 py-2.5 text-xs dark:border-forest-900 dark:bg-forest-950/40">
          <div className="flex items-center gap-2 text-forest-800 dark:text-forest-200">
            <Crosshair className="h-4 w-4 shrink-0 text-forest-600" />
            <span>
              {t('explore.distancesSortedFrom')}{' '}
              <strong className="font-bold">
                {referenceLocation.address || referenceLocation.label}
              </strong>{' '}
              <span className="text-[11px] opacity-80">
                (
                {referenceLocation.source === 'gps'
                  ? t('explore.sourceGps')
                  : referenceLocation.source === 'search'
                  ? t('explore.sourceSearch')
                  : t('explore.sourceProfile')}
                )
              </span>
            </span>
          </div>
          {overrideLocation && (
            <button
              type="button"
              onClick={() => setOverrideLocation(null)}
              className="inline-flex items-center gap-1 font-bold text-forest-700 hover:underline dark:text-forest-300"
            >
              <RotateCcw className="h-3 w-3" />
              {t('explore.resetLocation')}
            </button>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="card mt-4 p-4">
        <div className="grid gap-3 md:grid-cols-12 md:items-center">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('explore.searchPlaceholder')}
              className="input-field pl-10"
            />
          </div>

          <div className="flex items-center gap-2 md:col-span-4">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-field"
            >
              <option value="All">{t('explore.allCategories')}</option>
              {FOOD_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`) !== `categories.${c}` ? t(`categories.${c}`) : c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-4">
            <select
              value={preparationType}
              onChange={(e) => setPreparationType(e.target.value)}
              aria-label={t('foodPreparationTypes.filterLabel')}
              className="input-field"
            >
              <option value="all">{t('foodPreparationTypes.all')}</option>
              <option value="cooked">{t('foodPreparationTypes.cooked')}</option>
              <option value="raw">{t('foodPreparationTypes.raw')}</option>
              <option value="unclassified">{t('foodPreparationTypes.unclassified')}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:col-span-12">
            {referenceLocation && (
              <>
                <select
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(e.target.value)}
                  aria-label={t('explore.anyDistance')}
                  className="input-field w-auto py-2 text-xs font-semibold"
                >
                  <option value="all">{t('explore.anyDistance')}</option>
                  <option value="2">{t('explore.withinKm', { km: 2 })}</option>
                  <option value="5">{t('explore.withinKm', { km: 5 })}</option>
                  <option value="10">{t('explore.withinKm', { km: 10 })}</option>
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label={t('explore.nearestFirst')}
                  className="input-field w-auto py-2 text-xs font-semibold"
                >
                  <option value="nearest">{t('explore.nearestFirst')}</option>
                  <option value="urgency">{t('explore.expiringSoon')}</option>
                </select>
              </>
            )}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-charcoal">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="rounded text-forest-600 focus:ring-forest-500"
              />
              {t('explore.veg')}
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-charcoal">
              <input
                type="checkbox"
                checked={urgentOnly}
                onChange={(e) => setUrgentOnly(e.target.checked)}
                className="rounded text-amber-600 focus:ring-amber-500"
              />
              {t('explore.under4h')}
            </label>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="card h-80 animate-pulse bg-slate-100" />
          ))}
        </div>
      ) : (
        <div
          className={`mt-6 grid gap-6 ${
            viewMode === 'split' ? 'lg:grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {viewMode !== 'map' && (
            <div className={viewMode === 'split' ? 'lg:col-span-7' : ''}>
              {enrichedAndFiltered.length === 0 ? (
                <EmptyState
                  icon={Utensils}
                  title={t('explore.emptyTitle')}
                  description={t('explore.emptyDesc')}
                  action={
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setCategory('All');
                        setPreparationType('all');
                        setVegOnly(false);
                        setUrgentOnly(false);
                        setRadiusKm('all');
                      }}
                      className="btn-secondary"
                    >
                      {t('explore.clearFilters')}
                    </button>
                  }
                />
              ) : (
                <div className="grid gap-5 sm:grid-cols-2">
                  {enrichedAndFiltered.map((item) => {
                    const urgency = getUrgencyMeta(item.expires_at, t);
                    const isHighlighted = highlightedId === item.id;

                    return (
                      <div
                        key={item.id}
                        onMouseEnter={() => setHighlightedId(item.id)}
                        onMouseLeave={() => setHighlightedId(null)}
                        className={`card flex flex-col overflow-hidden transition ${
                          isHighlighted
                            ? 'ring-2 ring-forest-600 shadow-elevated'
                            : 'hover:shadow-elevated'
                        }`}
                      >
                        <div className="relative">
                          <FoodImage
                            src={item.image_url}
                            alt={item.title}
                            className="h-40 w-full object-cover"
                          />
                          <span
                            className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow-sm ${urgency.badgeClass}`}
                          >
                            <Clock className="h-3 w-3" />
                            {urgency.timeLeftText}
                          </span>
                          {item._distanceKm !== null && (
                            <span className="absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-extrabold text-charcoal shadow-sm">
                              {item._distanceKm} {t('common.km')}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-forest-600">
                              {t(`categories.${item.category}`) !== `categories.${item.category}` ? t(`categories.${item.category}`) : item.category}
                            </span>
                            <StatusBadge status={item.status} />
                          </div>
                          <span className="mt-1 inline-flex w-fit rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-semibold text-forest-700">
                            {item.food_preparation_type
                              ? t(`foodPreparationTypes.${item.food_preparation_type}`)
                              : t('foodPreparationTypes.unclassified')}
                          </span>

                          <h3 className="mt-1.5 text-base font-bold text-charcoal">{item.title}</h3>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                            {item.description}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {item.dietary_tags?.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {t(`dietary.${tag}`) !== `dietary.${tag}` ? t(`dietary.${tag}`) : tag}
                              </span>
                            ))}
                          </div>

                          <div className="mt-auto space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1 font-semibold text-charcoal">
                                <ShieldCheck className="h-3.5 w-3.5 text-forest-600" />
                                {item.provider?.organization_name || t('common.verifiedProvider')}
                              </span>
                              <span className="font-bold text-forest-700">
                                {t('common.servingsCount', { count: item.servings_estimate })} ({item.quantity_value}{' '}
                                {t(`units.${item.quantity_unit}`) !== `units.${item.quantity_unit}` ? t(`units.${item.quantity_unit}`) : item.quantity_unit})
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-slate-500">
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">{item.pickup_address}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleFocusOnMap(item)}
                                className="shrink-0 text-[11px] font-bold text-forest-700 hover:underline"
                              >
                                {t('explore.pin')}
                              </button>
                            </div>
                          </div>

                          <div className="mt-4 flex gap-2">
                            <button
                              type="button"
                              onClick={() => setDetailListing(item)}
                              className="btn-secondary px-3 py-2 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {t('explore.details')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRequestClick(item)}
                              className="btn-primary flex-1 py-2 text-xs"
                            >
                              {t('explore.requestFoodBatch')}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {viewMode !== 'list' && (
            <div className={viewMode === 'split' ? 'lg:col-span-5' : ''}>
              <div className="sticky top-20 card p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="text-xs font-bold text-charcoal">
                    {t('explore.interactiveMapTitle', { count: enrichedAndFiltered.length })}
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-forest-600" /> {t('explore.freshLegend')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> {t('explore.urgentLegend')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> {t('explore.gpsLegend')}
                    </span>
                  </div>
                </div>
                <FoodBridgeMap
                  mode="browse"
                  listings={enrichedAndFiltered}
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
                  highlightedListingId={highlightedId}
                  focusCoordinates={focusCoords}
                  enableSearch={true}
                  enableCurrentLocation={true}
                  searchPlaceholder={t('explore.mapSearchPlaceholder')}
                  heightClass={viewMode === 'map' ? 'h-[560px]' : 'h-[520px]'}
                  onCurrentLocation={(loc) => {
                    setOverrideLocation({
                      latitude: loc.latitude,
                      longitude: loc.longitude,
                      label: loc.locality || t('explore.yourCurrentLocation'),
                      address: loc.address || `${loc.locality || ''} ${loc.city || ''}`.trim(),
                      source: 'gps',
                    });
                  }}
                  onSearchAreaSelect={(place) => {
                    setOverrideLocation({
                      latitude: place.latitude,
                      longitude: place.longitude,
                      label: place.name,
                      address: place.fullAddress,
                      source: 'search',
                    });
                  }}
                  onSelectListing={handleRequestClick}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Food Listing Details & Pickup Map Modal */}
      {detailListing && (
        <div className="fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-charcoal/50 p-4 backdrop-blur-sm">
          <div className="my-auto max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={detailListing.status} />
                  <span className="text-xs font-bold text-forest-700">
                    {t(`categories.${detailListing.category}`) !== `categories.${detailListing.category}` ? t(`categories.${detailListing.category}`) : detailListing.category}
                  </span>
                  <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
                    {detailListing.food_preparation_type
                      ? t(`foodPreparationTypes.${detailListing.food_preparation_type}`)
                      : t('foodPreparationTypes.unclassified')}
                  </span>
                  {detailListing._distanceKm !== null && (
                    <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
                      {t('common.kmAway', { distance: detailListing._distanceKm })}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-xl font-extrabold text-charcoal">
                  {detailListing.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {t('explore.listedBy', {
                    provider: detailListing.provider?.organization_name || t('common.verifiedProvider'),
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailListing(null)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <FoodImage
                src={detailListing.image_url}
                alt={detailListing.title}
                className="h-44 w-full rounded-2xl object-cover"
              />
              <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-canvas p-4 text-xs dark:border-slate-700 dark:bg-[#101A16]">
                <div>
                  <span className="font-bold text-slate-500">{t('explore.servingsAndQty')}</span>{' '}
                  <span className="font-bold text-forest-700">
                    {t('common.servingsCount', { count: detailListing.servings_estimate })} ({detailListing.quantity_value}{' '}
                    {t(`units.${detailListing.quantity_unit}`) !== `units.${detailListing.quantity_unit}` ? t(`units.${detailListing.quantity_unit}`) : detailListing.quantity_unit})
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-500">{t('explore.prepared')}</span>{' '}
                  <span className="text-charcoal">{formatDateTime(detailListing.prepared_at)}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500">{t('explore.bestBefore')}</span>{' '}
                  <span className="font-semibold text-amber-700">
                    {formatDateTime(detailListing.expires_at)}
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-500">{t('explore.pickupAddress')}</span>{' '}
                  <span className="text-charcoal">{detailListing.pickup_address}</span>
                </div>
                {detailListing.pickup_instructions && (
                  <div>
                    <span className="font-bold text-slate-500">{t('explore.instructions')}</span>{' '}
                    <span className="italic text-charcoal">
                      {detailListing.pickup_instructions}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {detailListing.description && (
              <p className="mt-4 text-xs leading-relaxed text-slate-600">
                {detailListing.description}
              </p>
            )}

            {detailListing.dietary_tags?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {detailListing.dietary_tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {t(`dietary.${tag}`) !== `dietary.${tag}` ? t(`dietary.${tag}`) : tag}
                  </span>
                ))}
              </div>
            )}

            {isValidCoordinates(detailListing.latitude, detailListing.longitude) && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-charcoal">{t('explore.pickupLocationMap')}</span>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                      `${detailListing.latitude},${detailListing.longitude}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-forest-700 hover:underline"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    {t('common.openDirections')}
                  </a>
                </div>
                <FoodBridgeMap
                  mode="browse"
                  listings={[detailListing]}
                  userLocation={
                    referenceLocation
                      ? {
                          latitude: referenceLocation.latitude,
                          longitude: referenceLocation.longitude,
                          label: referenceLocation.label,
                        }
                      : null
                  }
                  heightClass="h-52"
                  enableSearch={false}
                  enableCurrentLocation={false}
                />
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setDetailListing(null)}
                className="btn-secondary"
              >
                {t('common.close')}
              </button>
              <button
                type="button"
                onClick={() => handleRequestClick(detailListing)}
                className="btn-primary"
              >
                {t('explore.requestFoodBatch')}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedListing && (
        <RequestFoodModal
          listing={selectedListing}
          onClose={() => setSelectedListing(null)}
          onSubmitted={() => {
            setSelectedListing(null);
            loadData();
            setToast({
              type: 'success',
              message: t('explore.requestSubmittedToast'),
            });
          }}
        />
      )}
    </div>
  );
}
