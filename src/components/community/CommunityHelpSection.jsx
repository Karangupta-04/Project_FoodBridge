import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  HeartHandshake,
  Plus,
  MapPin,
  Users,
  Clock,
  Truck,
  PackageCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  UtensilsCrossed,
  Loader2,
  Camera,
  ExternalLink,
  Navigation,
  Lock,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import {
  calculateDistanceKm,
  formatDateTime,
  formatRelativeTime,
  hasCapability,
  isValidCoordinates,
} from '../../utils/formatters';
import { EmptyState } from '../common/StatCard';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { CameraCaptureModal } from '../common/CameraCaptureModal';
import { InstantCommunityHelpModal } from './InstantCommunityHelpModal';

const REPORT_STATUS_STYLE = {
  active: 'bg-amber-100 text-amber-800 border-amber-200',
  matched: 'bg-sky-100 text-sky-800 border-sky-200',
  in_progress: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function CommunityHelpSection({ mode, profile, onOfferFoodBatch, onDataChanged }) {
  const { t } = useLanguage();
  const [reports, setReports] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [photoUrls, setPhotoUrls] = useState({});
  const [deliveryPhotoUrls, setDeliveryPhotoUrls] = useState({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showInstantModal, setShowInstantModal] = useState(false);
  const [verifyingAlloc, setVerifyingAlloc] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const loadCommunityData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [repRows, allocRows] = await Promise.all([
        dataService.listCommunityReports({ status: statusFilter }),
        dataService.listCommunityAllocations(),
      ]);
      setReports(repRows);
      setAllocations(allocRows);

      // Resolve signed URLs for report photos and delivery verification photos
      const [urlEntries, delUrlEntries] = await Promise.all([
        Promise.all(
          repRows.map(async (r) => {
            if (!r.photo_path) return [r.id, null];
            const url = await dataService.getCommunityReportPhotoUrl(r.photo_path);
            return [r.id, url];
          })
        ),
        Promise.all(
          allocRows
            .filter((a) => a.delivery_verification_photo_path)
            .map(async (a) => {
              const url = await dataService.getCommunityReportPhotoUrl(
                a.delivery_verification_photo_path
              );
              return [a.id, url];
            })
        ),
      ]);
      setPhotoUrls(Object.fromEntries(urlEntries));
      setDeliveryPhotoUrls(Object.fromEntries(delUrlEntries));
    } catch (err) {
      setError(err?.message || t('community.loadError'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, t]);

  useEffect(() => {
    loadCommunityData();
    const unsubscribe = dataService.subscribeToDeliveryUpdates(() => {
      loadCommunityData();
    });
    return unsubscribe;
  }, [loadCommunityData]);

  const allocationsByReport = useMemo(() => {
    const map = new Map();
    for (const a of allocations) {
      if (!map.has(a.community_report_id)) map.set(a.community_report_id, []);
      map.get(a.community_report_id).push(a);
    }
    return map;
  }, [allocations]);

  const handleRiderClaim = async (allocationId) => {
    setBusyId(allocationId);
    setError('');
    try {
      await dataService.claimCommunityCareAllocation(allocationId, profile);
      await loadCommunityData();
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || t('community.claimError'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRiderPickup = async (allocationId) => {
    setBusyId(allocationId);
    setError('');
    try {
      await dataService.pickupCommunityCareAllocation(allocationId, profile);
      await loadCommunityData();
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || t('community.pickupError'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRiderVerifyDelivery = async (photoBlob, notes) => {
    if (!verifyingAlloc) return;
    setBusyId(verifyingAlloc.id);
    setError('');
    try {
      const file =
        photoBlob instanceof File
          ? photoBlob
          : new File([photoBlob], `community-delivery-${Date.now()}.jpg`, {
              type: 'image/jpeg',
            });
      await dataService.verifyCommunityCareDelivery({
        allocationId: verifyingAlloc.id,
        photoFile: file,
        notes,
        volunteerProfile: profile,
      });
      setVerifyingAlloc(null);
      await loadCommunityData();
      onDataChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminStatus = async (reportId, nextStatus) => {
    setBusyId(reportId);
    setError('');
    try {
      await dataService.updateCommunityReportStatus(reportId, nextStatus, profile);
      await loadCommunityData();
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || t('community.statusUpdateError'));
    } finally {
      setBusyId(null);
    }
  };

  const isRider = mode === 'volunteer' && hasCapability(profile, 'volunteer');
  const isVerifiedProvider = mode === 'provider' && profile?.verification_status === 'verified';

  return (
    <CollapsibleSection
      id="community-help"
      className="mt-6"
      icon={HeartHandshake}
      title={t('community.sectionTitle')}
      subtitle={t(`community.roleSubtitle.${mode}`)}
      badge={reports.length}
      defaultOpen={false}
      headerAction={
        mode === 'volunteer' ? (
          <button
            type="button"
            onClick={() => setShowInstantModal(true)}
            className="btn-primary py-2 text-xs shadow-sm"
          >
            <Plus className="h-4 w-4" />
            {t('community.instantHelpButton')}
          </button>
        ) : null
      }
    >
      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {['all', 'active', 'matched', 'in_progress', 'completed'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              statusFilter === st
                ? 'bg-forest-600 text-white'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
            }`}
          >
            {t(`community.filters.${st}`)}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card mt-4 flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{t('community.loadingReports')}</span>
        </div>
      ) : reports.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={HeartHandshake}
            title={t('community.emptyTitle')}
            description={t('community.emptyDescription')}
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {reports.map((report) => {
            const linkedAllocs = allocationsByReport.get(report.id) || [];
            const distKm =
              profile &&
              isValidCoordinates(profile.latitude, profile.longitude) &&
              isValidCoordinates(report.latitude, report.longitude)
                ? calculateDistanceKm(
                    profile.latitude,
                    profile.longitude,
                    report.latitude,
                    report.longitude
                  )
                : null;
            const photoUrl = photoUrls[report.id];

            return (
              <div
                key={report.id}
                className="card flex flex-col overflow-hidden border border-slate-200/80 dark:border-slate-700/80"
              >
                <div className="relative h-44 w-full bg-slate-100 dark:bg-slate-800">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={report.report_code || 'Community Help'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      {t('community.photoProtected')}
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex items-center gap-1.5">
                    <span className="rounded-lg bg-charcoal/85 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur-sm">
                      {report.report_code || report.id.slice(0, 8)}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold capitalize ${
                        REPORT_STATUS_STYLE[report.status] || REPORT_STATUS_STYLE.active
                      }`}
                    >
                      {t(`community.statuses.${report.status}`)}
                    </span>
                  </div>
                  {distKm !== null && (
                    <span className="absolute bottom-3 right-3 rounded-lg bg-white/95 px-2 py-1 text-[11px] font-bold text-charcoal shadow-sm">
                      {distKm} km
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {(report.assistance_types || []).map((type) => (
                        <span
                          key={type}
                          className="rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-semibold text-forest-700 dark:bg-forest-900/40 dark:text-forest-300"
                        >
                          {t(`community.assistanceTypes.${type}`) !==
                          `community.assistanceTypes.${type}`
                            ? t(`community.assistanceTypes.${type}`)
                            : type}
                        </span>
                      ))}
                    </div>

                    <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <p className="flex items-start gap-1.5 font-medium">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
                        <span>{report.address}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        {report.people_count ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-charcoal dark:text-slate-200">
                            <Users className="h-3.5 w-3.5 text-forest-600" />
                            {report.people_count} {t('community.peopleUnit')}
                          </span>
                        ) : null}
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {formatDateTime(report.reported_at)} ({formatRelativeTime(report.reported_at, t)})
                        </span>
                      </div>
                    </div>

                    {report.description && (
                      <p className="line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                        {report.description}
                      </p>
                    )}

                    {/* Linked Community Care Allocations */}
                    {linkedAllocs.length > 0 && (
                      <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-800/60 dark:bg-emerald-950/20">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                          {t('community.matchedCareBatches')}
                        </p>
                        {linkedAllocs.map((alloc) => (
                          <div
                            key={alloc.id}
                            className="space-y-1.5 rounded-lg bg-white/90 p-2.5 text-xs shadow-sm dark:bg-slate-900/70"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-charcoal dark:text-white">
                                {alloc.listing?.title || t('community.foodBatch')}
                              </span>
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                {alloc.allocated_quantity} {t('common.servings')}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {t('community.providerLabel')}:{' '}
                              {alloc.provider?.organization_name || alloc.provider?.full_name || '—'}
                            </p>
                            <p className="text-[11px] font-semibold text-forest-700 dark:text-forest-300">
                              {t('community.allocationStatusLabel')}:{' '}
                              {t(`community.allocationStatuses.${alloc.allocation_status}`)}
                            </p>

                            {/* Direct Riding Saviour Pickup & Delivery Verification (No NGO step) */}
                            {isRider && alloc.allocation_status === 'allocated' && !alloc.volunteer_id && (
                              <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                                {alloc.listing?.pickup_address && (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                    {t('community.pickupFrom')}: {alloc.listing.pickup_address}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  disabled={busyId === alloc.id}
                                  onClick={() => handleRiderClaim(alloc.id)}
                                  className="btn-primary w-full py-1.5 text-xs"
                                >
                                  {busyId === alloc.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Truck className="h-3.5 w-3.5" />
                                  )}
                                  {t('community.claimPickup')}
                                </button>
                              </div>
                            )}

                            {isRider &&
                              alloc.volunteer_id === profile?.id &&
                              alloc.allocation_status === 'rider_assigned' && (
                                <div className="mt-2 space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                                  {isValidCoordinates(
                                    alloc.listing?.latitude,
                                    alloc.listing?.longitude
                                  ) && (
                                    <a
                                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                                        `${alloc.listing.latitude},${alloc.listing.longitude}`
                                      )}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="btn-secondary w-full justify-center py-1.5 text-[11px]"
                                    >
                                      <MapPin className="h-3 w-3 text-forest-600" />
                                      {t('community.navigateToProvider')}
                                      <ExternalLink className="h-3 w-3 opacity-70" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyId === alloc.id}
                                    onClick={() => handleRiderPickup(alloc.id)}
                                    className="btn-primary w-full py-1.5 text-xs"
                                  >
                                    {busyId === alloc.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <PackageCheck className="h-3.5 w-3.5" />
                                    )}
                                    {t('community.markPickedUp')}
                                  </button>
                                </div>
                              )}

                            {isRider &&
                              alloc.volunteer_id === profile?.id &&
                              alloc.allocation_status === 'picked_up' && (
                                <div className="mt-2 space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                                  {isValidCoordinates(report.latitude, report.longitude) && (
                                    <a
                                      href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                                        `${report.latitude},${report.longitude}`
                                      )}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="btn-secondary w-full justify-center py-1.5 text-[11px]"
                                    >
                                      <Navigation className="h-3 w-3 text-sky-600" />
                                      {t('community.navigateToPeople')}
                                      <ExternalLink className="h-3 w-3 opacity-70" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyId === alloc.id}
                                    onClick={() => setVerifyingAlloc({ ...alloc, report })}
                                    className="btn-primary w-full py-1.5 text-xs"
                                  >
                                    <Camera className="h-3.5 w-3.5" />
                                    {t('community.verifyDeliveryToPeople')}
                                  </button>
                                </div>
                              )}

                            {deliveryPhotoUrls[alloc.id] && (
                              <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 dark:border-slate-800">
                                <p className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {t('community.verifiedDeliveryProof')}
                                </p>
                                <img
                                  src={deliveryPhotoUrls[alloc.id]}
                                  alt="Delivery verification"
                                  className="h-24 w-full rounded-lg object-cover"
                                />
                              </div>
                            )}

                            {alloc.volunteer && (
                              <p className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                                <PackageCheck className="h-3 w-3 text-forest-600" />
                                {t('community.riderLabel')}: {alloc.volunteer.full_name}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Role-specific Footer Actions */}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    {mode === 'provider' &&
                      isVerifiedProvider &&
                      (report.status === 'active' &&
                      !linkedAllocs.some((a) => a.allocation_status !== 'cancelled') ? (
                        <button
                          type="button"
                          onClick={() => onOfferFoodBatch?.(report)}
                          className="btn-primary w-full py-2 text-xs"
                        >
                          <UtensilsCrossed className="h-3.5 w-3.5" />
                          {t('community.offerFoodBatch')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          {t('community.foodBatchLocked')}
                        </button>
                      ))}

                    {mode === 'admin' && (
                      <div className="flex w-full gap-2">
                        {report.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={busyId === report.id}
                            onClick={() => handleAdminStatus(report.id, 'completed')}
                            className="btn-primary flex-1 py-1.5 text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {t('community.markCompleted')}
                          </button>
                        )}
                        {report.status !== 'cancelled' && report.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={busyId === report.id}
                            onClick={() => handleAdminStatus(report.id, 'cancelled')}
                            className="btn-secondary flex-1 py-1.5 text-xs text-rose-700"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            {t('community.cancelReport')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {mode === 'volunteer' && (
        <>
          <InstantCommunityHelpModal
            isOpen={showInstantModal}
            onClose={() => setShowInstantModal(false)}
            profile={profile}
            onCreated={() => {
              loadCommunityData();
              onDataChanged?.();
            }}
          />
          <CameraCaptureModal
            isOpen={Boolean(verifyingAlloc)}
            stageBadgeText={t('community.deliveryVerificationBadge')}
            allowGalleryFallback={false}
            showNotesInput={true}
            notesPlaceholder={t('community.deliveryNotesPlaceholder')}
            title={t('community.verifyDeliveryCameraTitle')}
            subtitle={
              verifyingAlloc?.report?.report_code
                ? t('community.verifyDeliveryCameraSubtitle', {
                    code: verifyingAlloc.report.report_code,
                  })
                : undefined
            }
            submitLabel={t('community.submitDeliveryVerification')}
            onClose={() => setVerifyingAlloc(null)}
            onSubmit={handleRiderVerifyDelivery}
          />
        </>
      )}
    </CollapsibleSection>
  );
}
