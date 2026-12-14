import { useEffect, useState } from 'react';
import { Gift, Check, X, PackageCheck, Plus, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';

const OFFER_TYPES = ['fuel_voucher', 'meal_coupon', 'safety_gear', 'delivery_gear', 'other'];

export function SponsorshipOffersPanel({ profile, mode = 'volunteer' }) {
  const { t } = useLanguage();
  const [offers, setOffers] = useState([]);
  const [eligibleRiders, setEligibleRiders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [volunteerId, setVolunteerId] = useState('');
  const [offerType, setOfferType] = useState('meal_coupon');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [terms, setTerms] = useState('');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadData = async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const [offerList, riders] = await Promise.all([
        dataService.listSponsorshipOffers(profile.id),
        mode === 'provider'
          ? dataService.listEligibleRidersForProvider(profile.id).catch(() => [])
          : Promise.resolve([]),
      ]);
      setOffers(offerList || []);
      setEligibleRiders(riders || []);
      if (!volunteerId && riders?.length > 0) {
        setVolunteerId(riders[0].volunteerId);
      }
    } catch {
      setOffers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, mode]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setBusyId('create');
    try {
      await dataService.createSponsorshipOffer({
        providerProfile: profile,
        volunteerId,
        offerType,
        title,
        description,
        terms,
      });
      setTitle('');
      setDescription('');
      setTerms('');
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(err.message || t('recognition.offerError'));
    } finally {
      setBusyId('');
    }
  };

  const handleStatus = async (offerId, nextStatus) => {
    setBusyId(offerId);
    setError('');
    try {
      await dataService.updateSponsorshipOfferStatus(offerId, nextStatus, profile?.id);
      await loadData();
    } catch (err) {
      setError(err.message || t('recognition.offerError'));
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
          <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
            {t('recognition.sponsorshipTitle')}
          </h3>
        </div>
        {mode === 'provider' && profile?.verification_status === 'verified' && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="btn-secondary text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('recognition.newOfferBtn')}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {t('recognition.sponsorshipSubtitle')}
      </p>

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {showForm && mode === 'provider' && (
        <form
          onSubmit={handleCreate}
          className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]"
        >
          {eligibleRiders.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('recognition.noEligibleRidersForOffer')}
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {t('recognition.selectRiderLabel')}
                  </label>
                  <select
                    value={volunteerId}
                    onChange={(e) => setVolunteerId(e.target.value)}
                    className="input-field text-xs"
                  >
                    {eligibleRiders.map((r) => (
                      <option key={r.volunteerId} value={r.volunteerId}>
                        {r.riderName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {t('recognition.offerTypeLabel')}
                  </label>
                  <select
                    value={offerType}
                    onChange={(e) => setOfferType(e.target.value)}
                    className="input-field text-xs"
                  >
                    {OFFER_TYPES.map((ot) => (
                      <option key={ot} value={ot}>
                        {t(`recognition.offerTypes.${ot}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                  {t('recognition.offerTitleLabel')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                  {t('recognition.offerDescLabel')}
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                  {t('recognition.offerTermsLabel')}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={terms}
                  onChange={(e) => setTerms(e.target.value)}
                  placeholder={t('recognition.offerTermsPlaceholder')}
                  className="input-field text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="btn-secondary text-xs"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'create'}
                  className="btn-primary text-xs"
                >
                  {t('recognition.sendOfferBtn')}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {loading ? (
        <div className="mt-4 h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      ) : offers.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {t('recognition.sponsorshipEmpty')}
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {offers.map((offer) => (
            <div
              key={offer.id}
              className="rounded-2xl border border-slate-200/80 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="inline-flex rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-700 dark:bg-forest-900/40 dark:text-forest-300">
                    {t(`recognition.offerTypes.${offer.offer_type}`)}
                  </span>
                  <h4 className="mt-1.5 text-sm font-extrabold text-charcoal dark:text-slate-100">
                    {offer.title}
                  </h4>
                  <p className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {mode === 'provider'
                      ? `${t('recognition.forRider')}: ${offer.volunteerName}`
                      : `${t('recognition.fromProvider')}: ${offer.providerName}`}
                  </p>
                </div>
                <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-200">
                  {t(`recognition.offerStatuses.${offer.status}`)}
                </span>
              </div>

              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{offer.description}</p>
              {offer.terms && (
                <p className="mt-1 text-[11px] italic text-slate-500 dark:text-slate-400">
                  {t('recognition.termsPrefix')}: {offer.terms}
                </p>
              )}

              {mode === 'volunteer' && offer.status === 'offered' && offer.volunteer_id === profile.id && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => handleStatus(offer.id, 'accepted')}
                    className="btn-primary text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {t('recognition.acceptOffer')}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => handleStatus(offer.id, 'declined')}
                    className="btn-secondary text-xs"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t('recognition.declineOffer')}
                  </button>
                </div>
              )}

              {mode === 'provider' && offer.status === 'accepted' && offer.provider_id === profile.id && (
                <div className="mt-3">
                  <button
                    type="button"
                    disabled={busyId === offer.id}
                    onClick={() => handleStatus(offer.id, 'fulfilled')}
                    className="btn-primary text-xs"
                  >
                    <PackageCheck className="h-3.5 w-3.5" />
                    {t('recognition.markFulfilled')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
