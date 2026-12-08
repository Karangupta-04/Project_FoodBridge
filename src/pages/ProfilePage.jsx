import { useState } from 'react';
import { ShieldCheck, Save, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { dataService } from '../services/dataService';
import { ROLE_META } from '../utils/formatters';
import { StatusBadge } from '../components/common/StatusBadge';
import { LocationPickerMap } from '../components/map/LocationPickerMap';

export function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [form, setForm] = useState({
    full_name: profile?.full_name || '',
    organization_name: profile?.organization_name || '',
    phone: profile?.phone || '',
    address: profile?.address || '',
    capacity_note: profile?.capacity_note || '',
    latitude: profile?.latitude || 12.9716,
    longitude: profile?.longitude || 77.5946,
  });

  if (!profile) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await dataService.updateProfile(profile.id, form);
      await refreshProfile();
      setSavedMsg('Profile updated successfully.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
              {ROLE_META[profile.role]?.label}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold text-charcoal">
              {profile.organization_name || profile.full_name}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {profile.email} &middot; ID: {profile.registration_number || 'Not provided'}
            </p>
          </div>
          <StatusBadge status={profile.verification_status} />
        </div>

        {savedMsg && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-xs font-semibold text-forest-700">
            <CheckCircle2 className="h-4 w-4" />
            {savedMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                Contact Name
              </label>
              <input
                type="text"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                Organization / Fleet Name
              </label>
              <input
                type="text"
                value={form.organization_name}
                onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                className="input-field"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                Phone Number
              </label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                Capacity / Logistics Notes
              </label>
              <input
                type="text"
                value={form.capacity_note}
                onChange={(e) => setForm({ ...form, capacity_note: e.target.value })}
                placeholder="Cold storage, daily meals served, vehicle size..."
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              Address
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="input-field"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              Organization Map Coordinates
            </label>
            <LocationPickerMap
              latitude={form.latitude}
              longitude={form.longitude}
              onChange={(lat, lng) =>
                setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))
              }
              heightClass="h-52"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-forest-600" />
              Role & verification status are governed by Admin policy.
            </span>
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
