import { useEffect, useState } from 'react';
import { ShieldCheck, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import {
  ROLE_META,
  CAPABILITY_META,
  getProfileCapabilities,
} from '../utils/formatters';
import { StatusBadge } from '../components/common/StatusBadge';
import { VerificationBanner } from '../components/common/VerificationBanner';
import { DualRoleWorkspaceBar } from '../components/common/DualRoleWorkspaceBar';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';
import { MyBadgesSection } from '../components/journey/MyBadgesSection';
import { ThankYouNotesPanel } from '../components/recognition/ThankYouNotesPanel';

export function ProfilePage() {
  const { profile, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [form, setForm] = useState({
    full_name: profile?.full_name || '',
    organization_name: profile?.organization_name || '',
    phone: profile?.phone || '',
    address: profile?.address || '',
    capacity_note: profile?.capacity_note || '',
    leaderboard_visible: profile?.leaderboard_visible !== false,
    latitude: profile?.latitude ?? 12.9716,
    longitude: profile?.longitude ?? 77.5946,
  });

  useEffect(() => {
    if (!profile) return;
    setForm({
      full_name: profile.full_name || '',
      organization_name: profile.organization_name || '',
      phone: profile.phone || '',
      address: profile.address || '',
      capacity_note: profile.capacity_note || '',
      leaderboard_visible: profile.leaderboard_visible !== false,
      latitude: profile.latitude ?? 12.9716,
      longitude: profile.longitude ?? 77.5946,
    });
  }, [profile]);

  if (!profile) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      await dataService.updateProfile(profile.id, form);
      try {
        await dataService.setLeaderboardVisibility(profile.id, form.leaderboard_visible);
      } catch {
        // Non-blocking if Live DB migration is not yet applied
      }
      await refreshProfile();
      setSavedMsg(t('profile.savedSuccess'));
    } catch (err) {
      setErrorMsg(err.message || t('profile.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const activeCapabilities = getProfileCapabilities(profile);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <VerificationBanner />
      <DualRoleWorkspaceBar activeMode="profile" />

      <div className="card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
              {t('profile.primaryRoleLabel')}: {t(`roles.${profile.role}.label`)}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold text-charcoal">
              {profile.organization_name || profile.full_name}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {profile.email} &middot; {t('profile.idLabel')}: {profile.registration_number || t('profile.notProvided')}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">
                {t('profile.activeCapabilitiesLabel')}:
              </span>
              {activeCapabilities.map((cap) => (
                <span
                  key={cap}
                  className="inline-flex items-center rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700"
                >
                  {t(`roles.${cap}.label`) !== `roles.${cap}.label`
                    ? t(`roles.${cap}.label`)
                    : CAPABILITY_META[cap]?.label || ROLE_META[cap]?.label || cap}
                </span>
              ))}
            </div>
          </div>
          <StatusBadge status={profile.verification_status} />
        </div>

        {savedMsg && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 px-4 py-3 text-xs font-semibold text-forest-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {savedMsg}
          </div>
        )}

        {errorMsg && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                {t('profile.contactName')}
              </label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                {t('profile.orgFleetName')}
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
                {t('profile.phoneNumber')}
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
                {t('profile.capacityNotes')}
              </label>
              <input
                type="text"
                value={form.capacity_note}
                onChange={(e) => setForm({ ...form, capacity_note: e.target.value })}
                placeholder={t('profile.capacityPlaceholder')}
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              {t('profile.orgMapLocation')}
            </label>
            <FoodBridgeMap
              mode="picker"
              latitude={form.latitude}
              longitude={form.longitude}
              address={form.address}
              enableSearch={true}
              enableCurrentLocation={true}
              enableNearbyPlaces={true}
              heightClass="h-64 sm:h-72"
              onLocationChange={(lat, lng) =>
                setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))
              }
              onAddressChange={(resolvedAddress) => {
                if (resolvedAddress) {
                  setForm((prev) => ({ ...prev, address: resolvedAddress }));
                }
              }}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-charcoal">
              {t('profile.addressEditable')}
            </label>
            <input
              type="text"
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder={t('profile.addressPlaceholder')}
              className="input-field"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-canvas p-3.5 dark:border-slate-700 dark:bg-[#111C17]">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={form.leaderboard_visible}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, leaderboard_visible: e.target.checked }))
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-forest-600 focus:ring-forest-500"
              />
              <div>
                <span className="block text-xs font-bold text-charcoal dark:text-slate-100">
                  {t('profile.leaderboardVisibilityLabel')}
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                  {t('profile.leaderboardVisibilityHint')}
                </span>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-forest-600" />
              {t('profile.governanceNote')}
            </span>
            <button type="submit" disabled={saving} className="btn-primary">
              <Save className="h-4 w-4" />
              {saving ? t('common.saving') : t('common.saveChanges')}
            </button>
          </div>
        </form>
      </div>

      {profile.role !== 'admin' && (
        <div className="mt-6 space-y-6">
          <MyBadgesSection profile={profile} />
          {(profile.role === 'volunteer' || profile.role === 'provider') && (
            <ThankYouNotesPanel profile={profile} mode={profile.role} />
          )}
        </div>
      )}
    </div>
  );
}
