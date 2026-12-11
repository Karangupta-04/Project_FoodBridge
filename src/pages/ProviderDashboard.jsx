import { useEffect, useState, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Plus,
  Package,
  Clock,
  CheckCircle2,
  XCircle,
  UploadCloud,
  Trash2,
  MapPin,
  UtensilsCrossed,
  Inbox,
  AlertCircle,
  Pencil,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dataService } from '../services/dataService';
import {
  FOOD_CATEGORIES,
  DIETARY_OPTIONS,
  getUrgencyMeta,
  formatRelativeTime,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { FoodImage } from '../components/common/FoodImage';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { DualRoleWorkspaceBar } from '../components/common/DualRoleWorkspaceBar';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';

const toLocalDatetimeInput = (isoOrDate) => {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
};

const defaultExpiryLocal = (hoursAhead = 4) => {
  return toLocalDatetimeInput(Date.now() + hoursAhead * 3600 * 1000);
};

export function ProviderDashboard() {
  const { profile } = useAuth();
  const location = useLocation();
  const [listings, setListings] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingListingId, setEditingListingId] = useState(null);
  const [editingImageUrl, setEditingImageUrl] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');

  const [form, setForm] = useState({
    title: '',
    description: '',
    category: 'Cooked Meals',
    dietary_tags: ['Vegetarian'],
    quantity_value: 30,
    quantity_unit: 'meals',
    servings_estimate: 30,
    prepared_at: toLocalDatetimeInput(Date.now()),
    expires_at: defaultExpiryLocal(4),
    pickup_address: profile?.address || '100 Feet Road, Indiranagar, Bengaluru',
    latitude: profile?.latitude || 12.9784,
    longitude: profile?.longitude || 77.6408,
    pickup_instructions: '',
    availability_status: 'available',
  });

  useEffect(() => {
    if (location.hash === '#my-listings') {
      const el = document.getElementById('my-listings');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  const loadData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setActionError('');
    try {
      const [allListings, providerReqs] = await Promise.all([
        dataService.listListings({ includeAll: true }),
        dataService.listRequests({ providerId: profile.id }),
      ]);
      setListings(allListings.filter((l) => l.provider_id === profile.id));
      setRequests(providerReqs);
    } catch (err) {
      setActionError(err.message || 'Could not load your surplus listings and requests.');
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleDietary = (tag) => {
    setForm((prev) => ({
      ...prev,
      dietary_tags: prev.dietary_tags.includes(tag)
        ? prev.dietary_tags.filter((t) => t !== tag)
        : [...prev.dietary_tags, tag],
    }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const resetForm = useCallback(() => {
    setEditingListingId(null);
    setEditingImageUrl('');
    setImageFile(null);
    setImagePreview('');
    setFormError('');
    setForm({
      title: '',
      description: '',
      category: 'Cooked Meals',
      dietary_tags: ['Vegetarian'],
      quantity_value: 30,
      quantity_unit: 'meals',
      servings_estimate: 30,
      prepared_at: toLocalDatetimeInput(Date.now()),
      expires_at: defaultExpiryLocal(4),
      pickup_address: profile?.address || '100 Feet Road, Indiranagar, Bengaluru',
      latitude: profile?.latitude || 12.9784,
      longitude: profile?.longitude || 77.6408,
      pickup_instructions: '',
      availability_status: 'available',
    });
  }, [profile]);

  const startCreateListing = () => {
    if (showForm && !editingListingId) {
      setShowForm(false);
      return;
    }
    resetForm();
    setShowForm(true);
  };

  const startEditListing = (item) => {
    setFormError('');
    setEditingListingId(item.id);
    setEditingImageUrl(item.image_url || '');
    setImageFile(null);
    setImagePreview(item.image_url || '');
    setForm({
      title: item.title || '',
      description: item.description || '',
      category: item.category || 'Cooked Meals',
      dietary_tags: Array.isArray(item.dietary_tags) ? item.dietary_tags : [],
      quantity_value: item.quantity_value || 10,
      quantity_unit: item.quantity_unit || 'meals',
      servings_estimate: item.servings_estimate || 10,
      prepared_at: toLocalDatetimeInput(item.prepared_at || item.created_at) || toLocalDatetimeInput(Date.now()),
      expires_at: toLocalDatetimeInput(item.expires_at) || defaultExpiryLocal(4),
      pickup_address: item.pickup_address || profile?.address || '',
      latitude: item.latitude ?? profile?.latitude ?? 12.9784,
      longitude: item.longitude ?? profile?.longitude ?? 77.6408,
      pickup_instructions: item.pickup_instructions || '',
      availability_status: item.status || 'available',
    });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveListing = async (e) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      let uploadedUrl =
        editingImageUrl ||
        'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=900&q=80';
      if (imageFile) {
        uploadedUrl = await dataService.uploadFoodImage(imageFile, profile.id);
      }

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        dietary_tags: form.dietary_tags,
        quantity_value: Number(form.quantity_value),
        quantity_unit: form.quantity_unit,
        servings_estimate: Number(form.servings_estimate),
        prepared_at: form.prepared_at
          ? new Date(form.prepared_at).toISOString()
          : new Date().toISOString(),
        expires_at: new Date(form.expires_at).toISOString(),
        pickup_address: form.pickup_address.trim(),
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        pickup_instructions: form.pickup_instructions.trim(),
        image_url: uploadedUrl,
      };

      if (editingListingId) {
        const editableStatus = ['available', 'cancelled', 'expired'].includes(
          form.availability_status
        )
          ? { status: form.availability_status }
          : {};
        await dataService.updateListing(
          editingListingId,
          { ...payload, ...editableStatus },
          profile
        );
      } else {
        await dataService.createListing(payload, profile);
      }

      setShowForm(false);
      resetForm();
      await loadData();
    } catch (err) {
      setFormError(
        err.message ||
          (editingListingId
            ? 'Failed to update surplus food listing.'
            : 'Failed to publish surplus food listing.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (request, decision) => {
    setActionError('');
    try {
      await dataService.respondToRequest({
        request,
        decision,
        providerProfile: profile,
        responseNote:
          decision === 'approved'
            ? 'Batch reserved! Please follow pickup bay instructions.'
            : 'Unable to fulfill this request right now.',
      });
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Could not update request status.');
    }
  };

  const handleStatusChange = async (listingId, nextStatus) => {
    setActionError('');
    try {
      await dataService.updateListingStatus(listingId, nextStatus, profile);
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Could not update listing availability.');
    }
  };

  const handleDelete = async (listingId) => {
    setActionError('');
    try {
      await dataService.deleteListing(listingId, profile);
      await loadData();
    } catch (err) {
      setActionError(err.message || 'Could not delete food listing.');
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const activeCount = listings.filter((l) =>
    ['available', 'requested', 'reserved', 'in_transit'].includes(l.status)
  ).length;
  const completedMeals = listings
    .filter((l) => l.status === 'completed')
    .reduce((sum, l) => sum + (Number(l.servings_estimate) || 0), 0);

  const visibleListings =
    statusFilter === 'all'
      ? listings
      : listings.filter((l) => l.status === statusFilter);

  const isVerified = profile?.verification_status === 'verified';

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <VerificationBanner />
      <DualRoleWorkspaceBar activeMode="provider" />

      {actionError && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
            {profile?.role === 'volunteer'
              ? 'Food Provider Workspace • Dual-Role Mode'
              : 'Food Provider Workspace'}
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
            {profile?.organization_name || profile?.full_name}
          </h1>
        </div>
        <button
          type="button"
          disabled={!isVerified}
          onClick={startCreateListing}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" />
          {showForm && !editingListingId ? 'Close Listing Form' : 'Post Surplus Food'}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Active Batches"
          value={activeCount}
          hint="Available, reserved, or en route"
          icon={Package}
        />
        <StatCard
          label="Pending NGO Requests"
          value={pendingRequests.length}
          hint="Awaiting your approval"
          icon={Inbox}
          accent="urgency"
        />
        <StatCard
          label="Completed Rescues"
          value={listings.filter((l) => l.status === 'completed').length}
          hint="Successfully handed off"
          icon={CheckCircle2}
        />
        <StatCard
          label="Meals Donated"
          value={completedMeals}
          hint="Verified servings delivered"
          icon={UtensilsCrossed}
        />
      </div>

      {/* New / Edit Surplus Listing Form */}
      {showForm && (
        <form onSubmit={handleSaveListing} className="card mt-6 p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-charcoal">
                {editingListingId
                  ? 'Edit Surplus Food Batch & Pickup Location'
                  : 'Publish New Surplus Food Batch'}
              </h2>
              <p className="text-xs text-slate-500">
                Add clear food safety details, serving counts, pickup deadline, and exact map pin.
              </p>
            </div>
          </div>

          {formError && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {formError}
            </div>
          )}

          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  Food Batch Title
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Evening Catering Surplus: Veg Biryani & Raita"
                  className="input-field"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  Description & Packaging Details
                </label>
                <textarea
                  rows={3}
                  required
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Describe freshness, storage temperature, and container type..."
                  className="input-field"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Category
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="input-field"
                  >
                    {FOOD_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Quantity & Unit
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      required
                      value={form.quantity_value}
                      onChange={(e) =>
                        setForm({ ...form, quantity_value: e.target.value })
                      }
                      className="input-field w-24"
                    />
                    <select
                      value={form.quantity_unit}
                      onChange={(e) =>
                        setForm({ ...form, quantity_unit: e.target.value })
                      }
                      className="input-field"
                    >
                      <option value="meals">meals</option>
                      <option value="kg">kg</option>
                      <option value="packs">packs</option>
                      <option value="trays">trays</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Estimated Servings
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.servings_estimate}
                    onChange={(e) =>
                      setForm({ ...form, servings_estimate: e.target.value })
                    }
                    className="input-field"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Preparation Time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={form.prepared_at}
                    onChange={(e) => setForm({ ...form, prepared_at: e.target.value })}
                    className="input-field"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Safe Pickup Deadline (Best Before)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={form.expires_at}
                    onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className={editingListingId ? '' : 'sm:col-span-2'}>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Pickup Instructions
                  </label>
                  <input
                    type="text"
                    value={form.pickup_instructions}
                    onChange={(e) =>
                      setForm({ ...form, pickup_instructions: e.target.value })
                    }
                    placeholder="Service gate B, ask for shift lead"
                    className="input-field"
                  />
                </div>

                {editingListingId &&
                  ['available', 'cancelled', 'expired'].includes(
                    form.availability_status
                  ) && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        Food Availability
                      </label>
                      <select
                        value={form.availability_status}
                        onChange={(e) =>
                          setForm({ ...form, availability_status: e.target.value })
                        }
                        className="input-field"
                      >
                        <option value="available">Available for Requests</option>
                        <option value="cancelled">Paused / Unavailable</option>
                        <option value="expired">Expired / Closed</option>
                      </select>
                    </div>
                  )}
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold text-charcoal">
                  Dietary & Allergen Tags
                </label>
                <div className="flex flex-wrap gap-2">
                  {DIETARY_OPTIONS.map((tag) => {
                    const active = form.dietary_tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleDietary(tag)}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          active
                            ? 'border-forest-600 bg-forest-50 text-forest-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  Food Photo (Optional)
                </label>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-canvas p-4 text-center transition hover:border-forest-400">
                  {imagePreview ? (
                    <img
                      src={imagePreview}
                      alt="Food preview"
                      className="h-36 w-full rounded-xl object-cover"
                    />
                  ) : (
                    <>
                      <UploadCloud className="h-7 w-7 text-forest-600" />
                      <span className="mt-2 text-xs font-semibold text-charcoal">
                        Click to upload photo
                      </span>
                      <span className="mt-0.5 text-[11px] text-slate-500">
                        PNG/JPG • Stored via Supabase Storage or Demo cache
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  Search &amp; Pin Pickup Location
                </label>
                <FoodBridgeMap
                  key={editingListingId || 'new-listing'}
                  mode="picker"
                  latitude={form.latitude}
                  longitude={form.longitude}
                  address={form.pickup_address}
                  enableSearch={true}
                  enableCurrentLocation={true}
                  enableNearbyPlaces={true}
                  heightClass="h-52 sm:h-56"
                  onLocationChange={(lat, lng) =>
                    setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))
                  }
                  onAddressChange={(resolvedAddress) => {
                    if (resolvedAddress) {
                      setForm((prev) => ({ ...prev, pickup_address: resolvedAddress }));
                    }
                  }}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  Pickup Address (editable)
                </label>
                <input
                  type="text"
                  required
                  value={form.pickup_address}
                  onChange={(e) => setForm({ ...form, pickup_address: e.target.value })}
                  placeholder="Building, street, sector, landmark..."
                  className="input-field"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting
                ? editingListingId
                  ? 'Saving...'
                  : 'Publishing...'
                : editingListingId
                ? 'Save Listing Changes'
                : 'Publish Surplus Batch'}
            </button>
          </div>
        </form>
      )}

      {/* Incoming NGO Requests */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-charcoal">
            Incoming NGO Requests ({pendingRequests.length} pending)
          </h2>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-6 text-xs text-slate-500">
            No pending NGO requests right now. New requests on your active listings appear here
            for instant approval.
          </div>
        ) : (
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {pendingRequests.map((req) => (
              <div key={req.id} className="card border-amber-200/80 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={req.status} />
                      <span className="text-[11px] text-slate-400">
                        {formatRelativeTime(req.created_at)}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-charcoal">
                      {req.ngo?.organization_name || req.ngo?.full_name}
                    </h3>
                    <p className="text-xs font-medium text-forest-700">
                      Requesting {req.requested_servings} servings &middot;{' '}
                      {req.delivery_preference === 'volunteer'
                        ? 'Needs Volunteer Courier'
                        : 'NGO Self-Pickup'}
                    </p>
                  </div>
                </div>

                <div className="mt-3 rounded-xl bg-canvas p-3 text-xs text-slate-600">
                  <div className="font-semibold text-charcoal">{req.listing?.title}</div>
                  {req.ngo_notes && <p className="mt-1 italic">"{req.ngo_notes}"</p>}
                  <p className="mt-1 text-[11px] text-slate-500">
                    NGO Reg: {req.ngo?.registration_number || 'Verified'} &middot;{' '}
                    {req.ngo?.phone}
                  </p>
                </div>

                <div className="mt-4 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleRespond(req, 'approved')}
                    className="btn-primary flex-1 py-2 text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Accept & Reserve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(req, 'rejected')}
                    className="btn-secondary py-2 text-xs text-rose-700 hover:border-rose-300"
                  >
                    <XCircle className="h-4 w-4" />
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* My Listings */}
      <section id="my-listings" className="mt-10 scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-charcoal">My Surplus Listings</h2>
          <div className="flex flex-wrap gap-1.5">
            {['all', 'available', 'requested', 'reserved', 'in_transit', 'completed', 'cancelled'].map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition ${
                    statusFilter === st
                      ? 'bg-forest-600 text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              )
            )}
          </div>
        </div>

        {loading ? (
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="card h-64 animate-pulse bg-slate-100" />
            ))}
          </div>
        ) : visibleListings.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={Package}
              title="No listings in this view"
              description="Post a surplus food batch to notify verified NGOs and shelters nearby."
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {visibleListings.map((item) => {
              const urgency = getUrgencyMeta(item.expires_at);
              return (
                <div key={item.id} className="card flex flex-col overflow-hidden">
                  <div className="relative">
                    <FoodImage
                      src={item.image_url}
                      alt={item.title}
                      className="h-36 w-full object-cover"
                    />
                    <div className="absolute left-3 top-3">
                      <StatusBadge status={item.status} />
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                      <span>{item.category}</span>
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <Clock className="h-3 w-3" />
                        {urgency.timeLeftText}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-charcoal">{item.title}</h3>
                    <p className="mt-1 text-xs font-semibold text-forest-700">
                      {item.servings_estimate} servings ({item.quantity_value}{' '}
                      {item.quantity_unit})
                    </p>
                    <div className="mt-2 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.pickup_address}</span>
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <div className="flex flex-wrap items-center gap-3">
                        {['available', 'requested'].includes(item.status) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditListing(item)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:text-forest-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            {item.status === 'available' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(item.id, 'cancelled')}
                                className="text-xs font-semibold text-slate-500 hover:text-charcoal"
                              >
                                Pause
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleStatusChange(item.id, 'expired')}
                              className="text-xs font-semibold text-slate-500 hover:text-charcoal"
                            >
                              Mark Expired
                            </button>
                          </>
                        ) : ['cancelled', 'expired'].includes(item.status) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => startEditListing(item)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:text-forest-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            {new Date(item.expires_at).getTime() > Date.now() && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(item.id, 'available')}
                                className="text-xs font-semibold text-forest-700 hover:text-forest-800"
                              >
                                Mark Available
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Posted {formatRelativeTime(item.created_at)}
                          </span>
                        )}
                      </div>

                      {['available', 'expired', 'cancelled'].includes(item.status) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
