import { useState, useEffect, useCallback } from 'react';
import {
  X,
  Camera,
  MapPin,
  LocateFixed,
  Clock,
  Users,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { reverseGeocode } from '../../services/geocodingService';
import {
  COMMUNITY_ASSISTANCE_TYPES,
  formatCoordinates,
  formatDateTime,
  isValidCoordinates,
} from '../../utils/formatters';
import { CameraCaptureModal } from '../common/CameraCaptureModal';

export function InstantCommunityHelpModal({ isOpen, onClose, profile, onCreated }) {
  const { t } = useLanguage();
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [showCamera, setShowCamera] = useState(false);
  const [description, setDescription] = useState('');
  const [peopleCount, setPeopleCount] = useState('');
  const [assistanceTypes, setAssistanceTypes] = useState(['Food']);
  const [latitude, setLatitude] = useState(null);
  const [longitude, setLongitude] = useState(null);
  const [address, setAddress] = useState('');
  const [reportedAt, setReportedAt] = useState(() => new Date().toISOString());
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const detectLocation = useCallback(async () => {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError(t('community.gpsUnsupported'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setLatitude(lat);
        setLongitude(lng);
        setReportedAt(new Date().toISOString());
        try {
          const rev = await reverseGeocode(lat, lng);
          setAddress(rev?.fullAddress || rev?.name || formatCoordinates(lat, lng));
        } catch {
          setAddress(formatCoordinates(lat, lng));
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err?.message || t('community.gpsPermissionDenied')
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [t]);

  useEffect(() => {
    if (isOpen) {
      setReportedAt(new Date().toISOString());
      detectLocation();
    }
  }, [isOpen, detectLocation]);

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith('blob:')) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  if (!isOpen) return null;

  const toggleAssistance = (type) => {
    setAssistanceTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]
    );
  };

  const handleCameraCapture = async (blob) => {
    const file =
      blob instanceof File
        ? blob
        : new File([blob], `community-help-${Date.now()}.jpg`, { type: 'image/jpeg' });
    if (photoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreview);
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setShowCamera(false);
    setFormError('');
  };

  const clearPhoto = () => {
    if (photoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreview);
    }
    setPhotoFile(null);
    setPhotoPreview('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!photoFile) {
      setFormError(t('community.photoRequired'));
      return;
    }
    if (assistanceTypes.length === 0) {
      setFormError(t('community.assistanceRequiredError'));
      return;
    }
    if (!isValidCoordinates(latitude, longitude)) {
      setFormError(t('community.gpsRequiredError'));
      return;
    }

    setSubmitting(true);
    try {
      const created = await dataService.createCommunityReport(
        {
          photoFile,
          description: description.trim() || null,
          people_count: peopleCount ? Number(peopleCount) : null,
          assistance_types: assistanceTypes,
          latitude,
          longitude,
          address: address.trim() || formatCoordinates(latitude, longitude),
        },
        profile
      );
      clearPhoto();
      setDescription('');
      setPeopleCount('');
      setAssistanceTypes(['Food']);
      onCreated?.(created);
      onClose?.();
    } catch (err) {
      setFormError(err?.message || t('community.submitError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/60 p-4 backdrop-blur-sm">
        <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#14201B]">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-forest-700 dark:bg-forest-900/40 dark:text-forest-300">
                <MapPin className="h-3 w-3" />
                {t('community.instantReportBadge')}
              </span>
              <h2 className="mt-1 text-xl font-extrabold text-charcoal dark:text-white">
                {t('community.instantReportTitle')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('community.instantReportSubtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {formError && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-5">
            {/* Photograph (Required) */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-charcoal dark:text-slate-200">
                {t('community.photoLabel')} <span className="text-rose-600">*</span>
              </label>
              {photoPreview ? (
                <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                  <img
                    src={photoPreview}
                    alt="Community Help preview"
                    className="h-52 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg bg-charcoal/80 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t('community.retakePhoto')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCamera(true)}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-forest-300 bg-forest-50/50 p-6 text-center transition hover:border-forest-500 hover:bg-forest-50 dark:border-forest-700 dark:bg-forest-950/30"
                >
                  <Camera className="h-7 w-7 text-forest-600 dark:text-forest-400" />
                  <span className="text-xs font-bold text-forest-800 dark:text-forest-300">
                    {t('community.captureCamera')}
                  </span>
                </button>
              )}
            </div>

            {/* Assistance Required */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-charcoal dark:text-slate-200">
                {t('community.assistanceRequiredLabel')} <span className="text-rose-600">*</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {COMMUNITY_ASSISTANCE_TYPES.map((type) => {
                  const active = assistanceTypes.includes(type);
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => toggleAssistance(type)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-forest-600 bg-forest-600 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-forest-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {t(`community.assistanceTypes.${type}`) !== `community.assistanceTypes.${type}`
                        ? t(`community.assistanceTypes.${type}`)
                        : type}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* People Count (Optional) & Auto Timestamp */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-charcoal dark:text-slate-200">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5 text-forest-600" />
                    {t('community.peopleCountLabel')}
                  </span>
                </label>
                <input
                  type="number"
                  min={1}
                  value={peopleCount}
                  onChange={(e) => setPeopleCount(e.target.value)}
                  placeholder={t('community.peopleCountPlaceholder')}
                  className="input-field"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-charcoal dark:text-slate-200">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-forest-600" />
                    {t('community.dateTimeLabel')}
                  </span>
                </label>
                <div className="input-field flex items-center bg-slate-50 text-xs font-medium text-slate-600 dark:bg-slate-900/50 dark:text-slate-300">
                  {formatDateTime(reportedAt)}
                </div>
              </div>
            </div>

            {/* Description (Optional) */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-charcoal dark:text-slate-200">
                {t('community.descriptionLabel')}
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('community.descriptionPlaceholder')}
                className="input-field"
              />
            </div>

            {/* Auto-detected GPS & Reverse-geocoded Address */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-900/40">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-charcoal dark:text-slate-200">
                  <LocateFixed className="h-4 w-4 text-forest-600" />
                  {t('community.deviceLocationTitle')}
                </span>
                <button
                  type="button"
                  onClick={detectLocation}
                  disabled={locating}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-forest-700 hover:bg-forest-50 dark:border-slate-700 dark:bg-slate-800 dark:text-forest-300"
                >
                  {locating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <LocateFixed className="h-3 w-3" />
                  )}
                  {t('community.refreshGps')}
                </button>
              </div>

              {locationError ? (
                <p className="mt-2 text-xs font-medium text-rose-700">{locationError}</p>
              ) : locating ? (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('community.fetchingGps')}
                </p>
              ) : isValidCoordinates(latitude, longitude) ? (
                <div className="mt-2 space-y-1 text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {address || formatCoordinates(latitude, longitude)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    GPS: {latitude.toFixed(5)}, {longitude.toFixed(5)}
                  </p>
                </div>
              ) : (
                <p className="mt-2 text-xs text-slate-500">{t('community.gpsPending')}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button type="button" onClick={onClose} className="btn-secondary">
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={submitting || locating}
                className="btn-primary disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t('community.submittingReport')}
                  </>
                ) : (
                  t('community.submitReport')
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {showCamera && (
        <CameraCaptureModal
          isOpen={showCamera}
          stageBadgeText={t('community.instantReportBadge')}
          onClose={() => setShowCamera(false)}
          onSubmit={handleCameraCapture}
          title={t('community.cameraTitle')}
          subtitle={t('community.cameraSubtitle')}
          submitLabel={t('community.usePhoto')}
          allowGalleryFallback={false}
        />
      )}
    </>
  );
}
