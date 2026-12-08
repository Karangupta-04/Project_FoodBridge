import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Utensils,
  Clock,
  CheckCircle2,
  Truck,
  MapPin,
  Search,
  Sparkles,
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
import { FoodImage } from '../components/common/FoodImage';
import { FoodMap } from '../components/map/FoodMap';
import { RequestFoodModal } from '../components/ngo/RequestFoodModal';

export function NgoDashboard() {
  const { profile } = useAuth();
  const [tab, setTab] = useState('requests'); // 'requests' | 'discover'
  const [requests, setRequests] = useState([]);
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedListing, setSelectedListing] = useState(null);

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
          <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
            NGO & Shelter Portal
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
            My Requests ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('discover')}
            className={tab === 'discover' ? 'btn-primary' : 'btn-secondary'}
          >
            <Search className="h-4 w-4" />
            Discover Surplus ({listings.length})
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Available Nearby"
          value={listings.length}
          hint="Open surplus batches"
          icon={Sparkles}
        />
        <StatCard
          label="Pending Approvals"
          value={pendingCount}
          hint="Waiting on providers"
          icon={Clock}
          accent="urgency"
        />
        <StatCard
          label="Incoming Rescues"
          value={activeDeliveries}
          hint="Approved or en route"
          icon={Truck}
        />
        <StatCard
          label="Meals Received"
          value={mealsReceived}
          hint="Completed distributions"
          icon={CheckCircle2}
        />
      </div>

      {tab === 'requests' ? (
        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-charcoal">
              Request & Delivery Tracker
            </h2>
            <Link to="/explore" className="text-xs font-semibold text-forest-600 hover:underline">
              Open full map explorer &rarr;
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
                title="No food requests submitted yet"
                description="Browse live surplus batches from local restaurants and hostels to request meals for your shelter."
                action={
                  <button
                    type="button"
                    onClick={() => setTab('discover')}
                    className="btn-primary"
                  >
                    Browse Available Surplus
                  </button>
                }
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {requests.map((req) => (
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
                            {formatRelativeTime(req.created_at)}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-base font-bold text-charcoal">
                          {req.listing?.title || 'Surplus Batch'}
                        </h3>
                        <p className="text-xs text-slate-600">
                          From{' '}
                          <span className="font-semibold">
                            {req.listing?.provider?.organization_name || 'Provider'}
                          </span>{' '}
                          &middot; {req.requested_servings} servings &middot;{' '}
                          {req.delivery_preference === 'volunteer'
                            ? 'Volunteer Courier'
                            : 'Self-Pickup'}
                        </p>
                        {req.provider_response_note && (
                          <p className="mt-1.5 text-xs text-forest-700">
                            Provider note: "{req.provider_response_note}"
                          </p>
                        )}
                        {req.delivery?.volunteer && (
                          <p className="mt-1 text-xs font-medium text-sky-700">
                            Assigned Volunteer: {req.delivery.volunteer.full_name} (
                            {req.delivery.volunteer.phone})
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2">
                      {req.status === 'approved' &&
                        req.delivery_preference === 'self_pickup' && (
                          <button
                            type="button"
                            onClick={() => handleConfirmSelfPickup(req)}
                            className="btn-primary text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Confirm Self-Pickup Received
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="mt-8 grid gap-6 lg:grid-cols-12">
          <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
            {listings.map((item) => {
              const urgency = getUrgencyMeta(item.expires_at);
              const dist = calculateDistanceKm(
                profile?.latitude,
                profile?.longitude,
                item.latitude,
                item.longitude
              );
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
                      {item.category} &middot; {item.servings_estimate} servings
                    </span>
                    <h3 className="mt-1 text-sm font-bold text-charcoal">{item.title}</h3>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.pickup_address}</span>
                      </span>
                      {dist !== null && (
                        <span className="shrink-0 font-bold text-charcoal">{dist} km</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={profile?.verification_status !== 'verified'}
                      onClick={() => setSelectedListing(item)}
                      className="btn-primary mt-4 w-full py-2 text-xs"
                    >
                      Request Batch
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-5">
            <div className="sticky top-20 card p-3">
              <FoodMap
                listings={listings}
                userLocation={{
                  latitude: profile?.latitude,
                  longitude: profile?.longitude,
                  label: profile?.organization_name || 'Your Shelter',
                }}
                heightClass="h-[500px]"
                onSelectListing={(item) => setSelectedListing(item)}
              />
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
