import { useState } from 'react';
import { X, Truck, Store, AlertCircle, MapPin, Navigation } from 'lucide-react';
import { dataService } from '../../services/dataService';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  calculateDistanceKm,
  getUrgencyMeta,
  isValidCoordinates,
} from '../../utils/formatters';
import { FoodBridgeMap } from '../map/FoodBridgeMap';

export function RequestFoodModal({ listing, onClose, onSubmitted }) {
  const { profile } = useAuth();
  const { t } = useLanguage();
  const [servings, setServings] = useState(listing.servings_estimate || 10);
  const [deliveryPref, setDeliveryPref] = useState('volunteer');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const urgency = getUrgencyMeta(listing.expires_at, t);
  const distanceKm = profile
    ? calculateDistanceKm(
        profile.latitude,
        profile.longitude,
        listing.latitude,
        listing.longitude
      )
    : null;
  const hasCoords = isValidCoordinates(listing.latitude, listing.longitude);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (profile?.role === 'ngo' && (distanceKm === null || distanceKm > 10.0)) {
      setError(
        distanceKm === null
          ? 'Please set a valid NGO location in your profile before requesting food.'
          : `This surplus batch is ${distanceKm} km away, outside the 10 km NGO radius.`
      );
      return;
    }
    setSubmitting(true);
    try {
      await dataService.createRequest({
        listing,
        ngoProfile: profile,
        requested_servings: Number(servings),
        delivery_preference: deliveryPref,
        ngo_notes: notes,
      });
      onSubmitted?.();
    } catch (err) {
      setError(err.message || t('ngo.requestError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-charcoal/50 p-4 backdrop-blur-sm">
      <div className="my-auto max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${urgency.badgeClass}`}
            >
              {urgency.timeLeftText}
            </span>
            <h2 className="mt-2 text-lg font-extrabold text-charcoal">
              {t('ngo.modalTitle')}
            </h2>
            <p className="text-xs text-slate-500">
              {listing.title} &middot; {listing.provider?.organization_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Pickup Location Preview inside Modal */}
        <div className="mt-4 space-y-2 rounded-2xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-700 dark:bg-[#101A16]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-charcoal">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-forest-600" />
              <span className="line-clamp-1">{listing.pickup_address}</span>
            </span>
            <div className="flex items-center gap-2">
              {distanceKm !== null && (
                <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-700">
                  {t('common.kmAway', { distance: distanceKm })}
                </span>
              )}
              {hasCoords && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                    `${listing.latitude},${listing.longitude}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 hover:underline"
                >
                  <Navigation className="h-3 w-3" />
                  {t('common.directions')}
                </a>
              )}
            </div>
          </div>
          {hasCoords && (
            <FoodBridgeMap
              mode="browse"
              listings={[listing]}
              heightClass="h-36"
              enableSearch={false}
              enableCurrentLocation={false}
              showStyleToggle={false}
            />
          )}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              {t('ngo.servingsNeeded', { max: listing.servings_estimate })}
            </label>
            <input
              type="number"
              min={1}
              max={listing.servings_estimate}
              required
              value={servings}
              onChange={(e) => setServings(e.target.value)}
              className="input-field"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              {t('ngo.deliveryMethod')}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDeliveryPref('volunteer')}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition ${
                  deliveryPref === 'volunteer'
                    ? 'border-forest-600 bg-forest-50 font-bold text-forest-800'
                    : 'border-slate-200 bg-white text-charcoal'
                }`}
              >
                <Truck className="h-4 w-4 shrink-0" />
                <div>
                  <div>{t('ngo.ridingSaviorDelivery')}</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    {t('ngo.dispatchRidingSavior')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryPref('self_pickup')}
                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left text-xs transition ${
                  deliveryPref === 'self_pickup'
                    ? 'border-forest-600 bg-forest-50 font-bold text-forest-800'
                    : 'border-slate-200 bg-white text-charcoal'
                }`}
              >
                <Store className="h-4 w-4 shrink-0" />
                <div>
                  <div>{t('ngo.ngoSelfPickup')}</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    {t('ngo.teamCollectsDirectly')}
                  </div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              {t('ngo.coordinatorNote')}
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('ngo.coordinatorPlaceholder')}
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? t('ngo.submitting') : t('ngo.submitRequest')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
