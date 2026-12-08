import { useState } from 'react';
import { X, Truck, Store, AlertCircle } from 'lucide-react';
import { dataService } from '../../services/dataService';
import { useAuth } from '../../context/AuthContext';
import { getUrgencyMeta } from '../../utils/formatters';

export function RequestFoodModal({ listing, onClose, onSubmitted }) {
  const { profile } = useAuth();
  const [servings, setServings] = useState(listing.servings_estimate || 10);
  const [deliveryPref, setDeliveryPref] = useState('volunteer');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const urgency = getUrgencyMeta(listing.expires_at);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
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
      setError(err.message || 'Could not submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-elevated">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${urgency.badgeClass}`}
            >
              {urgency.timeLeftText}
            </span>
            <h2 className="mt-2 text-lg font-extrabold text-charcoal">
              Request Surplus Food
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

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              Servings Needed (Max {listing.servings_estimate})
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
              Pickup / Delivery Method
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
                  <div>Volunteer Delivery</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    Dispatch community rider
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
                  <div>NGO Self-Pickup</div>
                  <div className="text-[10px] font-normal text-slate-500">
                    Our team collects directly
                  </div>
                </div>
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              Coordinator Note (Meal distribution plan or ETA)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Needed for tonight's 8:30 PM shelter dinner; we have thermal boxes ready."
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
