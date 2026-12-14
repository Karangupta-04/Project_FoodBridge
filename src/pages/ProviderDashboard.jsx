import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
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
  HeartHandshake,
  Globe,
  Bell,
  Users,
  Lock,
  Award,
  ExternalLink as ExternalIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { JourneyProgressPanel } from '../components/journey/JourneyProgressPanel';
import { SponsorshipOffersPanel } from '../components/recognition/SponsorshipOffersPanel';
import { ThankYouNotesPanel } from '../components/recognition/ThankYouNotesPanel';
import {
  FOOD_CATEGORIES,
  DIETARY_OPTIONS,
  getUrgencyMeta,
  formatDateTime,
  formatRelativeTime,
} from '../utils/formatters';
import { StatCard, EmptyState } from '../components/common/StatCard';
import { StatusBadge } from '../components/common/StatusBadge';
import { FoodImage } from '../components/common/FoodImage';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { DualRoleWorkspaceBar } from '../components/common/DualRoleWorkspaceBar';
import { DeliveryVerificationCard } from '../components/common/DeliveryVerificationCard';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';
import { getDeliveryStatus, getImageComparisonStatus } from '../utils/formatters';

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
  const { t } = useLanguage();
  const location = useLocation();
  const [listings, setListings] = useState([]);
  const [requests, setRequests] = useState([]);
  const [nearbyNgoCounts, setNearbyNgoCounts] = useState(new Map());
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [lockedDistributionType, setLockedDistributionType] = useState(null);
  const [editingListingId, setEditingListingId] = useState(null);
  const [editingImageUrl, setEditingImageUrl] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [myCertificates, setMyCertificates] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const fileInputRef = useRef(null);

  const [form, setForm] = useState({
    title: '',
    description: '',
    food_preparation_type: '',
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
      const [allListings, providerReqs, notifs] = await Promise.all([
        dataService.listListings({ includeAll: true }),
        dataService.listRequests({ providerId: profile.id }),
        dataService.listNotifications(profile.id),
      ]);
      const own = allListings.filter((l) => l.provider_id === profile.id);
      setListings(own);
      setRequests(providerReqs);
      setNotifications(notifs || []);
      if (own.length > 0) {
        const counts = await dataService.getProviderNearbyNgoCounts(own.map((l) => l.id));
        setNearbyNgoCounts(counts);
      } else {
        setNearbyNgoCounts(new Map());
      }
      dataService
        .listMyCertificates(profile.id)
        .then((certs) =>
          setMyCertificates(
            (certs || []).filter(
              (c) =>
                (c.recipient_id || c.volunteer_id) === profile.id &&
                (c.recipientRole === 'provider' || c.recipient_role === 'provider')
            )
          )
        )
        .catch(() => setMyCertificates([]));
    } catch (err) {
      setActionError(err.message || 'Could not load your surplus listings and requests.');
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
    if (imagePreview?.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleRemovePhoto = () => {
    if (imagePreview?.startsWith('blob:')) {
      URL.revokeObjectURL(imagePreview);
    }
    setImageFile(null);
    setImagePreview('');
    setEditingImageUrl('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const resetForm = useCallback(() => {
    setEditingListingId(null);
    setLockedDistributionType(null);
    setEditingImageUrl('');
    setImageFile(null);
    setImagePreview((prev) => {
      if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setFormError('');
    setForm({
      title: '',
      description: '',
      food_preparation_type: '',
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
    if (!isVerified) {
      setActionError(t('provider.verificationRequiredHint'));
      return;
    }
    if (showForm && !editingListingId) {
      setShowForm(false);
      return;
    }
    resetForm();
    setShowForm(true);
  };

  const startEditListing = (item) => {
    if (!isVerified) {
      setActionError(t('provider.verificationRequiredHint'));
      return;
    }
    setFormError('');
    setEditingListingId(item.id);
    setEditingImageUrl(item.image_url || '');
    setImageFile(null);
    setImagePreview(item.image_url || '');
    setForm({
      title: item.title || '',
      description: item.description || '',
      food_preparation_type: item.food_preparation_type || '',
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

  const handleOfferFoodBatch = (report) => {
    if (!isVerified) {
      setActionError(t('provider.verificationRequiredHint'));
      return;
    }
    resetForm();
    setLockedDistributionType('community_care');
    setForm((prev) => ({
      ...prev,
      distribution_type: 'community_care',
      communityAllocations: [
        {
          community_report_id: report.id,
          allocated_quantity: Math.max(1, Number(report.people_count || 1)),
        },
      ],
    }));
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveListing = async (e) => {
    e.preventDefault();
    if (!form.food_preparation_type) {
      setFormError(t('provider.foodPreparationRequired'));
      return;
    }
    if (!isVerified) {
      setFormError(t('provider.verificationRequiredHint'));
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      let uploadedUrl = editingImageUrl || null;
      if (imageFile) {
        uploadedUrl = await dataService.uploadFoodImage(imageFile, profile.id);
      }

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        food_preparation_type: form.food_preparation_type,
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
            ? t('provider.updateFailed')
            : t('provider.publishFailed'))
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
            ? t('provider.defaultApproveNote')
            : t('provider.defaultRejectNote'),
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
  const trackedDeliveries = requests.filter((r) => r.delivery);
  const trackedSelfPickups = requests.filter(
    (r) =>
      r.delivery_preference === 'self_pickup' &&
      ['approved', 'completed'].includes(r.status)
  );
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

      {notifications.filter((n) => !n.is_read).length > 0 && (
        <div className="mb-5 space-y-2">
          {notifications
            .filter((n) => !n.is_read)
            .slice(0, 3)
            .map((notif) => (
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
                  onClick={async () => {
                    await dataService.markNotificationRead(notif.id);
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
                    );
                  }}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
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
            {t('provider.workspaceLabel')}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight text-charcoal sm:text-3xl">
              {profile?.organization_name || profile?.full_name}
            </h1>
            {profile?.verification_status && (
              <StatusBadge status={profile.verification_status} />
            )}
          </div>
          {!isVerified && (
            <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
              {t('provider.verificationRequiredHint')}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={!isVerified}
          onClick={startCreateListing}
          title={!isVerified ? t('provider.verificationRequiredHint') : undefined}
          className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {showForm && !editingListingId ? t('provider.closeForm') : t('provider.postSurplus')}
        </button>
      </div>

      {/* KPI Cards */}
      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t('provider.activeBatches')}
          value={activeCount}
          hint={t('provider.activeBatchesHint')}
          icon={Package}
        />
        <StatCard
          label={t('provider.pendingRequests')}
          value={pendingRequests.length}
          hint={t('provider.pendingRequestsHint')}
          icon={Inbox}
          accent="urgency"
        />
        <StatCard
          label={t('provider.completedRescues')}
          value={listings.filter((l) => l.status === 'completed').length}
          hint={t('provider.completedRescuesHint')}
          icon={CheckCircle2}
        />
        <StatCard
          label={t('provider.mealsDonated')}
          value={completedMeals}
          hint={t('provider.mealsDonatedHint')}
          icon={UtensilsCrossed}
        />
      </div>

      {/* New / Edit Surplus Listing Form */}
      {showForm && (
        <form
          onSubmit={handleSaveListing}
          onInvalidCapture={(event) => {
            if (event.target.name === 'food_preparation_type') {
              setFormError(t('provider.foodPreparationRequired'));
            }
          }}
          className="card mt-6 p-6 sm:p-8"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-charcoal">
                {editingListingId
                  ? t('provider.editBatchHeading')
                  : t('provider.newBatchHeading')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('provider.batchSubheading')}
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
                  {t('provider.batchTitle')}
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder={t('provider.batchTitlePlaceholder')}
                  className="input-field"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('provider.descriptionLabel')}
                </label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder={t('provider.descriptionPlaceholder')}
                  className="input-field"
                />
              </div>

              <fieldset>
                <legend className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('provider.foodPreparationType')} <span className="text-rose-600">*</span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {['cooked', 'raw'].map((type) => (
                    <label
                      key={type}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm font-semibold transition ${
                        form.food_preparation_type === type
                          ? 'border-forest-600 bg-forest-50 text-forest-800 ring-1 ring-forest-600'
                          : 'border-slate-200 bg-white text-charcoal hover:border-forest-400'
                      }`}
                    >
                      <input
                        type="radio"
                        name="food_preparation_type"
                        value={type}
                        required
                        checked={form.food_preparation_type === type}
                        onChange={(event) => {
                          setForm({ ...form, food_preparation_type: event.target.value });
                          setFormError('');
                        }}
                        className="h-4 w-4 accent-forest-600"
                      />
                      {t(`foodPreparationTypes.${type}`)}
                    </label>
                  ))}
                </div>
                {formError && !form.food_preparation_type && (
                  <p className="mt-1.5 text-xs font-medium text-rose-700" role="alert">
                    {t('provider.foodPreparationRequired')}
                  </p>
                )}
              </fieldset>

              <fieldset>
                <legend className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('community.whoCanAccessLabel')} <span className="text-rose-600">*</span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                      form.distribution_type === 'community_care'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-100'
                        : 'border-slate-200 bg-white text-charcoal hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="distribution_type"
                      value="community_care"
                      required
                      disabled={Boolean(editingListingId)}
                      checked={form.distribution_type === 'community_care'}
                      onChange={(e) => {
                        setForm({ ...form, distribution_type: e.target.value });
                        setFormError('');
                      }}
                      className="mt-1 h-4 w-4 accent-emerald-600"
                    />
                    <div className="space-y-0.5">
                      <span className="flex items-center gap-1.5 text-sm font-bold">
                        <HeartHandshake className="h-4 w-4 text-emerald-600" />
                        {t('community.optionCommunityCare')}
                      </span>
                      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {t('community.optionCommunityCareDesc')}
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 rounded-xl border p-3.5 transition ${
                      lockedDistributionType === 'community_care'
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 text-slate-400 opacity-65 dark:border-slate-800 dark:bg-slate-900/30 dark:text-slate-500'
                        : form.distribution_type === 'open_to_all'
                        ? 'cursor-pointer border-forest-600 bg-forest-50 text-forest-950 ring-1 ring-forest-600 dark:bg-forest-950/40 dark:text-forest-100'
                        : 'cursor-pointer border-slate-200 bg-white text-charcoal hover:border-forest-400 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="distribution_type"
                      value="open_to_all"
                      required
                      disabled={Boolean(editingListingId) || lockedDistributionType === 'community_care'}
                      checked={form.distribution_type === 'open_to_all'}
                      onChange={(e) => {
                        if (lockedDistributionType === 'community_care') return;
                        setForm({ ...form, distribution_type: e.target.value });
                        setFormError('');
                      }}
                      className="mt-1 h-4 w-4 accent-forest-600"
                    />
                    <div className="space-y-0.5">
                      <span className="flex items-center gap-1.5 text-sm font-bold">
                        {lockedDistributionType === 'community_care' ? (
                          <Lock className="h-4 w-4 text-slate-400" />
                        ) : (
                          <Globe className="h-4 w-4 text-forest-600" />
                        )}
                        {t('community.optionOpenToAll')}
                      </span>
                      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {lockedDistributionType === 'community_care'
                          ? t('community.lockedForCommunityHelp')
                          : t('community.optionOpenToAllDesc')}
                      </p>
                    </div>
                  </label>
                </div>
              </fieldset>

              {form.distribution_type === 'community_care' && !editingListingId && (
                <CommunityCareMatcher
                  providerLat={form.latitude}
                  providerLng={form.longitude}
                  servingsEstimate={form.servings_estimate}
                  selectedAllocations={form.communityAllocations}
                  onChangeAllocations={(next) =>
                    setForm((prev) => ({ ...prev, communityAllocations: next }))
                  }
                />
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    {t('provider.categoryLabel')}
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="input-field"
                  >
                    {FOOD_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t(`categories.${c}`) !== `categories.${c}` ? t(`categories.${c}`) : c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    {t('provider.quantityUnitLabel')}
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
                      <option value="meals">{t('units.meals')}</option>
                      <option value="kg">{t('units.kg')}</option>
                      <option value="packs">{t('units.packs')}</option>
                      <option value="trays">{t('units.trays')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    {t('provider.estimatedServings')}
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
                    {t('provider.preparationTime')}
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
                    {t('provider.pickupDeadline')}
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
                    {t('provider.pickupInstructions')}
                  </label>
                  <input
                    type="text"
                    value={form.pickup_instructions}
                    onChange={(e) =>
                      setForm({ ...form, pickup_instructions: e.target.value })
                    }
                    placeholder={t('provider.pickupInstructionsPlaceholder')}
                    className="input-field"
                  />
                </div>

                {editingListingId &&
                  ['available', 'cancelled', 'expired'].includes(
                    form.availability_status
                  ) && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {t('provider.foodAvailability')}
                      </label>
                      <select
                        value={form.availability_status}
                        onChange={(e) =>
                          setForm({ ...form, availability_status: e.target.value })
                        }
                        className="input-field"
                      >
                        <option value="available">{t('provider.availabilityAvailable')}</option>
                        <option value="cancelled">{t('provider.availabilityPaused')}</option>
                        <option value="expired">{t('provider.availabilityExpired')}</option>
                      </select>
                    </div>
                  )}
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold text-charcoal">
                  {t('provider.dietaryTags')}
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
                        {t(`dietary.${tag}`) !== `dietary.${tag}` ? t(`dietary.${tag}`) : tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('provider.foodPhoto')}
                </label>
                {imagePreview ? (
                  <div className="space-y-2 rounded-2xl border border-slate-200 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
                    <img
                      src={imagePreview}
                      alt={form.title || t('provider.foodPhoto')}
                      className="h-40 w-full rounded-xl object-cover"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-900/60 dark:bg-[#15201B] dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('provider.removePhoto')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-canvas p-5 text-center transition hover:border-forest-400 dark:border-slate-700 dark:bg-[#101A16]">
                    <UploadCloud className="h-7 w-7 text-forest-600" />
                    <span className="mt-2 text-xs font-semibold text-charcoal">
                      {t('provider.uploadPhotoPrompt')}
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">
                      {t('provider.uploadPhotoHint')}
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                  {t('provider.searchPinPickup')}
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
                  {t('provider.pickupAddressEditable')}
                </label>
                <input
                  type="text"
                  required
                  value={form.pickup_address}
                  onChange={(e) => setForm({ ...form, pickup_address: e.target.value })}
                  placeholder={t('provider.pickupAddressPlaceholder')}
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
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting
                ? editingListingId
                  ? t('common.saving')
                  : t('provider.publishing')
                : editingListingId
                ? t('provider.saveListingChanges')
                : t('provider.publishBatch')}
            </button>
          </div>
        </form>
      )}

      {/* Incoming NGO Requests */}
      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-charcoal">
            {t('provider.incomingRequests', { count: pendingRequests.length })}
          </h2>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-6 text-xs text-slate-500">
            {t('provider.noPendingRequests')}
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
                        {formatRelativeTime(req.created_at, t)}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-charcoal">
                      {req.ngo?.organization_name || req.ngo?.full_name}
                    </h3>
                    <p className="text-xs font-medium text-forest-700">
                      {t('provider.requestingServings', { count: req.requested_servings })} &middot;{' '}
                      {req.delivery_preference === 'volunteer'
                        ? t('provider.needsRidingSavior')
                        : t('provider.ngoSelfPickup')}
                    </p>
                  </div>
                </div>

                <div className="mt-3 rounded-xl bg-canvas p-3 text-xs text-slate-600">
                  <div className="font-semibold text-charcoal">{req.listing?.title}</div>
                  {req.ngo_notes && <p className="mt-1 italic">"{req.ngo_notes}"</p>}
                  <p className="mt-1 text-[11px] text-slate-500">
                    {t('provider.ngoReg')}: {req.ngo?.registration_number || t('statuses.verified')} &middot;{' '}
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
                    {t('provider.acceptReserve')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(req, 'rejected')}
                    className="btn-secondary py-2 text-xs text-rose-700 hover:border-rose-300"
                  >
                    <XCircle className="h-4 w-4" />
                    {t('provider.decline')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Delivery & Verification Tracking */}
      {trackedDeliveries.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-charcoal">
            {t('provider.deliveryTrackingHeading', { count: trackedDeliveries.length })}
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {trackedDeliveries.map((req) => {
              const delStatus = getDeliveryStatus(req.delivery);
              const compStatus = getImageComparisonStatus(req.delivery);
              const isVerified = delStatus === 'Verified';
              return (
                <div key={req.id} className="card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-charcoal">
                      {req.listing?.title || t('ngo.surplusBatchFallback')}
                    </h3>
                    {isVerified ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('provider.successfullyDeliveredVerified')}
                      </span>
                    ) : delStatus === 'Delivered' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        {t('provider.deliveredAwaitingVerification')}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {req.ngo?.organization_name || req.ngo?.full_name} &middot;{' '}
                    {t('common.servingsCount', { count: req.requested_servings })}
                    {req.delivery?.volunteer
                      ? ` · ${t('roles.volunteer.label')}: ${req.delivery.volunteer.full_name}`
                      : ''}
                  </p>
                  {compStatus === 'Review Required' && (
                    <p className="mt-1.5 text-[11px] font-medium text-amber-700">
                      {t('provider.underAdminReviewHint')}
                    </p>
                  )}
                  <DeliveryVerificationCard delivery={req.delivery} canViewPhotos={false} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* NGO Self-Pickup Tracking (No provider photo required) */}
      {trackedSelfPickups.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-extrabold text-charcoal">
            {t('provider.selfPickupTrackingHeading', { count: trackedSelfPickups.length })}
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {trackedSelfPickups.map((req) => {
              const pickupStatus = req.pickup_status || 'pending_pickup';
              const verStatus = req.image_verification_status || 'pending';
              const isCompleted =
                pickupStatus === 'completed' &&
                ['verified', 'manually_approved'].includes(verStatus);
              return (
                <div key={req.id} className="card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-charcoal">
                      {req.listing?.title || t('ngo.surplusBatchFallback')}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={pickupStatus} />
                      <StatusBadge status={verStatus} />
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {req.ngo?.organization_name || req.ngo?.full_name} &middot;{' '}
                    {t('common.servingsCount', { count: req.requested_servings })} &middot;{' '}
                    {t('provider.ngoSelfPickup')}
                  </p>
                  <div className="mt-3 rounded-xl bg-canvas p-3 text-xs text-slate-600 dark:bg-[#101A16] dark:text-slate-300">
                    {isCompleted ? (
                      <p className="font-semibold text-forest-700 dark:text-forest-400">
                        <CheckCircle2 className="mr-1.5 inline h-3.5 w-3.5" />
                        {t('provider.selfPickupCompletedByNgo')}
                        {req.verified_at ? ` (${formatDateTime(req.verified_at)})` : ''}
                      </p>
                    ) : verStatus === 'review_required' ? (
                      <p className="font-medium text-amber-700">
                        {t('provider.underAdminReviewHint')}
                      </p>
                    ) : (
                      <p className="text-slate-500">
                        {t('provider.selfPickupAwaitingNgoCamera')}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* My Listings */}
      <section id="my-listings" className="mt-10 scroll-mt-24">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-charcoal">{t('provider.myListings')}</h2>
          <div className="flex flex-wrap gap-1.5">
            {['all', 'available', 'requested', 'reserved', 'in_transit', 'completed', 'cancelled'].map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    statusFilter === st
                      ? 'bg-forest-600 text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st === 'all' ? t('provider.filterAll') : t(`statuses.${st}`)}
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
              title={t('provider.emptyListingsTitle')}
              description={t('provider.emptyListingsDesc')}
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {visibleListings.map((item) => {
              const urgency = getUrgencyMeta(item.expires_at, t);
              const nearbyCount = nearbyNgoCounts.get(item.id);
              const activeReq = requests.find(
                (r) =>
                  r.listing_id === item.id &&
                  ['pending', 'approved', 'in_transit'].includes(r.status)
              );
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
                      <span>
                        {item.food_preparation_type
                          ? t(`foodPreparationTypes.${item.food_preparation_type}`)
                          : t('foodPreparationTypes.unclassified')}
                        {' · '}{t(`categories.${item.category}`) !== `categories.${item.category}` ? t(`categories.${item.category}`) : item.category}
                      </span>
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <Clock className="h-3 w-3" />
                        {urgency.timeLeftText}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-charcoal">{item.title}</h3>
                    <p className="mt-1 text-xs font-semibold text-forest-700">
                      {t('common.servingsCount', { count: item.servings_estimate })} ({item.quantity_value}{' '}
                      {t(`units.${item.quantity_unit}`) !== `units.${item.quantity_unit}` ? t(`units.${item.quantity_unit}`) : item.quantity_unit})
                    </p>
                    <div className="mt-2 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.pickup_address}</span>
                    </div>
                    {(item.distribution_type || 'open_to_all') === 'open_to_all' &&
                      nearbyCount !== undefined && (
                        <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                          <Users className="h-3 w-3" />
                          {t('provider.nearbyEligibleNgos', { count: nearbyCount })}
                        </p>
                      )}
                    {activeReq && (
                      <p className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                        <Lock className="h-3 w-3 shrink-0" />
                        {t('provider.lockedByNgo', {
                          ngo: activeReq.ngo?.organization_name || activeReq.ngo?.full_name || 'NGO',
                        })}
                      </p>
                    )}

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
                              {t('common.edit')}
                            </button>
                            {item.status === 'available' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(item.id, 'cancelled')}
                                className="text-xs font-semibold text-slate-500 hover:text-charcoal"
                              >
                                {t('provider.pauseListing')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleStatusChange(item.id, 'expired')}
                              className="text-xs font-semibold text-slate-500 hover:text-charcoal"
                            >
                              {t('provider.markExpired')}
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
                              {t('common.edit')}
                            </button>
                            {new Date(item.expires_at).getTime() > Date.now() && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(item.id, 'available')}
                                className="text-xs font-semibold text-forest-700 hover:text-forest-800"
                              >
                                {t('provider.markAvailable')}
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {t('provider.postedAgo', { time: formatRelativeTime(item.created_at, t) })}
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
                          {t('common.delete')}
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

      {/* Food Rescue Journey & Riding Savior Appreciation (isolated) */}
      <div className="mt-8 space-y-6">
        <JourneyProgressPanel profile={profile} role="provider" />

        <section className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
              {t('recognition.myCertificatesTitle')}
            </h3>
          </div>
          {myCertificates.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {t('recognition.providerCertificatesEmpty')}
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
          <SponsorshipOffersPanel profile={profile} mode="provider" />
          <ThankYouNotesPanel profile={profile} mode="provider" />
        </div>
      </div>
    </div>
  );
}
