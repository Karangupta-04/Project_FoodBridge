import { useState } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import {
  formatDateTime,
  formatDeliveryCode,
  getDeliveryStatus,
  getImageComparisonStatus,
} from '../../utils/formatters';
import { StatusBadge } from './StatusBadge';

export function DeliveryVerificationCard({
  delivery,
  canViewPhotos = false,
  compact = false,
}) {
  const { t } = useLanguage();
  const [photosOpen, setPhotosOpen] = useState(false);
  const [photoUrls, setPhotoUrls] = useState({ rider: null, ngo: null });
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState('');

  if (!delivery) return null;

  const deliveryCode = formatDeliveryCode(delivery);
  const deliveryStatus = getDeliveryStatus(delivery);
  const comparisonStatus = getImageComparisonStatus(delivery);
  const hasRiderPhoto = Boolean(delivery.rider_photo_path);
  const hasNgoPhoto = Boolean(delivery.ngo_photo_path);
  const hasScore =
    delivery.similarity_score !== null && delivery.similarity_score !== undefined;

  const togglePhotos = async (e) => {
    if (e) e.stopPropagation();
    if (photosOpen) {
      setPhotosOpen(false);
      return;
    }
    setPhotosOpen(true);
    setLoadingPhotos(true);
    setPhotoError('');
    try {
      const [riderUrl, ngoUrl] = await Promise.all([
        hasRiderPhoto
          ? dataService.getVerificationPhotoUrl(delivery.rider_photo_path)
          : Promise.resolve(null),
        hasNgoPhoto
          ? dataService.getVerificationPhotoUrl(delivery.ngo_photo_path)
          : Promise.resolve(null),
      ]);
      setPhotoUrls({ rider: riderUrl, ngo: ngoUrl });
    } catch (err) {
      setPhotoError(err?.message || t('verificationCard.photoLoadError'));
    } finally {
      setLoadingPhotos(false);
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl border border-slate-200/90 bg-canvas p-3.5 text-xs dark:border-slate-700 dark:bg-[#101A16] ${
        compact ? '' : 'mt-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
          {t('verificationCard.deliveryIdLabel')}: {deliveryCode}
        </span>

        {canViewPhotos && (hasRiderPhoto || hasNgoPhoto) && (
          <button
            type="button"
            onClick={togglePhotos}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-forest-700 hover:border-forest-300 dark:border-slate-700 dark:bg-[#15201B] dark:text-forest-400"
          >
            {photosOpen ? (
              <>
                <EyeOff className="h-3 w-3" />
                {t('verificationCard.hidePhotos')}
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" />
                {t('verificationCard.viewPhotos')}
              </>
            )}
          </button>
        )}
      </div>

      {/* Independent Status Badges — NEVER combined */}
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#15201B]">
          <span className="text-[11px] font-bold text-slate-500">
            {t('verificationCard.deliveryStatusLabel')}
          </span>
          <StatusBadge status={deliveryStatus} domain="delivery" />
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#15201B]">
          <span className="text-[11px] font-bold text-slate-500">
            {t('verificationCard.imageComparisonStatusLabel')}
          </span>
          <StatusBadge status={comparisonStatus} domain="comparison" />
        </div>
      </div>

      {/* Photo & Score Summary */}
      <div className="mt-2.5 grid gap-2 text-[11px] sm:grid-cols-3">
        <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5 dark:bg-[#15201B]/80">
          {hasRiderPhoto ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-forest-600" />
          ) : (
            <Clock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-charcoal">
              {t('verificationCard.riderPhotoLabel')}:{' '}
              <span className={hasRiderPhoto ? 'text-forest-700' : 'text-amber-700'}>
                {hasRiderPhoto
                  ? t('verificationCard.submitted')
                  : t('verificationCard.pending')}
              </span>
            </p>
            {delivery.rider_verified_at && (
              <p className="truncate text-[10px] text-slate-400">
                {formatDateTime(delivery.rider_verified_at)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5 dark:bg-[#15201B]/80">
          {hasNgoPhoto ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-forest-600" />
          ) : (
            <Camera className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-charcoal">
              {t('verificationCard.ngoPhotoLabel')}:{' '}
              <span className={hasNgoPhoto ? 'text-forest-700' : 'text-amber-700'}>
                {hasNgoPhoto
                  ? t('verificationCard.submitted')
                  : t('verificationCard.pending')}
              </span>
            </p>
            {delivery.ngo_verified_at && (
              <p className="truncate text-[10px] text-slate-400">
                {formatDateTime(delivery.ngo_verified_at)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-white/80 px-2.5 py-1.5 dark:bg-[#15201B]/80">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
          <div className="min-w-0">
            <p className="font-semibold text-charcoal">
              {t('verificationCard.similarityScoreLabel')}:{' '}
              <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                {hasScore ? `${Math.round(Number(delivery.similarity_score))}%` : '—'}
              </span>
            </p>
            {delivery.comparison_completed_at && (
              <p className="truncate text-[10px] text-slate-400">
                {formatDateTime(delivery.comparison_completed_at)}
              </p>
            )}
          </div>
        </div>
      </div>

      {hasScore && (
        <p className="mt-2 flex items-start gap-1.5 text-[10px] text-slate-500">
          <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
          <span>{t('verificationCard.nonConclusiveNote')}</span>
        </p>
      )}

      {comparisonStatus === 'Not Matched' && (
        <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('verificationCard.notMatchedNote')}</span>
        </div>
      )}

      {comparisonStatus === 'Comparison Failed' && (
        <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{t('verificationCard.comparisonFailedNote')}</span>
        </div>
      )}

      {delivery.admin_review_notes && (
        <div className="mt-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-[#15201B] dark:text-slate-300">
          <span className="font-bold">{t('verificationCard.adminReviewNotesLabel')}: </span>
          {delivery.admin_review_notes}
        </div>
      )}

      {photosOpen && canViewPhotos && (
        <div className="mt-3 border-t border-slate-200/80 pt-3 dark:border-slate-700">
          {photoError && (
            <p className="mb-2 text-[11px] font-medium text-rose-700">{photoError}</p>
          )}
          {loadingPhotos ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="h-36 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
              <div className="h-36 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-[#15201B]">
                <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                  {t('verificationCard.riderPhotoTitle')}
                </p>
                {photoUrls.rider ? (
                  <img
                    src={photoUrls.rider}
                    alt={t('verificationCard.riderPhotoTitle')}
                    className="h-40 w-full rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-40 items-center justify-center rounded-lg bg-slate-100 text-[11px] text-slate-400 dark:bg-slate-800">
                    {t('verificationCard.notSubmittedYet')}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-[#15201B]">
                <p className="mb-1.5 text-[11px] font-bold text-slate-600">
                  {t('verificationCard.ngoPhotoTitle')}
                </p>
                {photoUrls.ngo ? (
                  <img
                    src={photoUrls.ngo}
                    alt={t('verificationCard.ngoPhotoTitle')}
                    className="h-40 w-full rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-40 items-center justify-center rounded-lg bg-slate-100 text-[11px] text-slate-400 dark:bg-slate-800">
                    {t('verificationCard.notSubmittedYet')}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
