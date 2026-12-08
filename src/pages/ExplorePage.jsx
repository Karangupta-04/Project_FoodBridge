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
} from 'lucide-react';
import { dataService } from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import {
  FOOD_CATEGORIES,
  getUrgencyMeta,
  calculateDistanceKm,
} from '../utils/formatters';
import { FoodImage } from '../components/common/FoodImage';
import { StatusBadge } from '../components/common/StatusBadge';
import { EmptyState } from '../components/common/StatCard';
import { FoodMap } from '../components/map/FoodMap';
import { RequestFoodModal } from '../components/ngo/RequestFoodModal';

export function ExplorePage() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [viewMode, setViewMode] = useState('split'); // 'split' | 'list' | 'map'
  const [selectedListing, setSelectedListing] = useState(null);
  const [toast, setToast] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const rows = await dataService.listListings({ includeAll: false });
      setListings(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredListings = useMemo(() => {
    return listings.filter((item) => {
      const urgency = getUrgencyMeta(item.expires_at);
      if (urgency.level === 'expired') return false;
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
    });
  }, [listings, category, vegOnly, urgentOnly, search]);

  const handleRequestClick = (item) => {
    if (!profile) {
      navigate('/auth');
      return;
    }
    if (profile.role !== 'ngo') {
      setToast({
        type: 'info',
        message: 'Switch to an NGO / Shelter account to submit food requests.',
      });
      return;
    }
    setSelectedListing(item);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
            Live Surplus Food Discovery
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse real-time surplus food batches across the city and request pickups for your
            community.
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
            Split View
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
            List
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
            Map
          </button>
        </div>
      </div>

      {toast && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-200 bg-urgency-light px-4 py-3 text-xs font-semibold text-amber-950">
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="card mt-6 p-4">
        <div className="grid gap-3 md:grid-cols-12 md:items-center">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search meal, restaurant, neighborhood..."
              className="input-field pl-10"
            />
          </div>

          <div className="flex items-center gap-2 md:col-span-3">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-field"
            >
              <option value="All">All Categories</option>
              {FOOD_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 md:col-span-4 md:justify-end">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-charcoal">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="rounded text-forest-600 focus:ring-forest-500"
              />
              Vegetarian
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-charcoal">
              <input
                type="checkbox"
                checked={urgentOnly}
                onChange={(e) => setUrgentOnly(e.target.checked)}
                className="rounded text-amber-600 focus:ring-amber-500"
              />
              Expiring &lt;4h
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
      ) : filteredListings.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Utensils}
            title="No matching surplus food batches"
            description="Try clearing your dietary or urgency filters, or check back shortly as local kitchens post new batches."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategory('All');
                  setVegOnly(false);
                  setUrgentOnly(false);
                }}
                className="btn-secondary"
              >
                Clear All Filters
              </button>
            }
          />
        </div>
      ) : (
        <div
          className={`mt-6 grid gap-6 ${
            viewMode === 'split' ? 'lg:grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {viewMode !== 'map' && (
            <div
              className={`${
                viewMode === 'split' ? 'lg:col-span-7' : ''
              } grid gap-5 sm:grid-cols-2`}
            >
              {filteredListings.map((item) => {
                const urgency = getUrgencyMeta(item.expires_at);
                const distanceKm = profile
                  ? calculateDistanceKm(
                      profile.latitude,
                      profile.longitude,
                      item.latitude,
                      item.longitude
                    )
                  : null;

                return (
                  <div
                    key={item.id}
                    className="card flex flex-col overflow-hidden transition hover:shadow-elevated"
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
                    </div>

                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-forest-600">
                          {item.category}
                        </span>
                        <StatusBadge status={item.status} />
                      </div>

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
                            {tag}
                          </span>
                        ))}
                      </div>

                      <div className="mt-auto space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-semibold text-charcoal">
                            <ShieldCheck className="h-3.5 w-3.5 text-forest-600" />
                            {item.provider?.organization_name || 'Verified Provider'}
                          </span>
                          <span className="font-bold text-forest-700">
                            {item.servings_estimate} servings ({item.quantity_value}{' '}
                            {item.quantity_unit})
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.pickup_address}</span>
                          </span>
                          {distanceKm !== null && (
                            <span className="shrink-0 font-semibold text-charcoal">
                              {distanceKm} km
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRequestClick(item)}
                        className="btn-primary mt-4 w-full py-2 text-xs"
                      >
                        Request Food Batch
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {viewMode !== 'list' && (
            <div className={viewMode === 'split' ? 'lg:col-span-5' : ''}>
              <div className="sticky top-20 card p-3">
                <div className="mb-2.5 flex items-center justify-between px-1">
                  <span className="text-xs font-bold text-charcoal">
                    OpenStreetMap Hyperlocal View
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-forest-600" /> Fresh
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Urgent
                    </span>
                  </div>
                </div>
                <FoodMap
                  listings={filteredListings}
                  userLocation={
                    profile
                      ? {
                          latitude: profile.latitude,
                          longitude: profile.longitude,
                          label: profile.organization_name || profile.full_name,
                        }
                      : null
                  }
                  heightClass={viewMode === 'map' ? 'h-[560px]' : 'h-[520px]'}
                  onSelectListing={handleRequestClick}
                />
              </div>
            </div>
          )}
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
              message:
                'Request submitted! Track approval and delivery status in your NGO Dashboard.',
            });
          }}
        />
      )}
    </div>
  );
}
