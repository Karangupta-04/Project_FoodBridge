import { useEffect, useState } from 'react';
import { HeartHandshake, Send, AlertCircle, CheckCircle2, Truck, Utensils } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { formatRelativeTime } from '../../utils/formatters';

export function ThankYouNotesPanel({ profile, mode = 'volunteer' }) {
  const { t } = useLanguage();
  const [notes, setNotes] = useState([]);
  const [eligibleRiders, setEligibleRiders] = useState([]);
  const [eligibleProviders, setEligibleProviders] = useState([]);
  const [recipientCategory, setRecipientCategory] = useState('volunteer');
  const [recipientId, setRecipientId] = useState('');
  const [message, setMessage] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentMsg, setSentMsg] = useState('');

  // Only verified NGOs can send thank-you notes; Food Providers and Riding Saviors are recipients only.
  const canSend =
    mode === 'ngo' &&
    profile?.role === 'ngo' &&
    profile?.verification_status === 'verified';

  const loadData = async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const [noteList, riders, providers] = await Promise.all([
        dataService.listThankYouNotes(profile.id),
        canSend
          ? dataService.listEligibleRidersForNgo(profile.id).catch(() => [])
          : Promise.resolve([]),
        canSend
          ? dataService.listEligibleProvidersForNgo(profile.id).catch(() => [])
          : Promise.resolve([]),
      ]);
      setNotes(noteList || []);

      const uniqueRiders = [];
      const seenRiders = new Set();
      for (const r of riders || []) {
        if (r.volunteerId && !seenRiders.has(r.volunteerId)) {
          seenRiders.add(r.volunteerId);
          uniqueRiders.push({ id: r.volunteerId, name: r.riderName });
        }
      }
      setEligibleRiders(uniqueRiders);

      const uniqueProviders = [];
      const seenProviders = new Set();
      for (const p of providers || []) {
        if (p.providerId && !seenProviders.has(p.providerId)) {
          seenProviders.add(p.providerId);
          uniqueProviders.push({ id: p.providerId, name: p.providerName });
        }
      }
      setEligibleProviders(uniqueProviders);

      if (recipientCategory === 'volunteer' && uniqueRiders.length === 0 && uniqueProviders.length > 0) {
        setRecipientCategory('provider');
        setRecipientId(uniqueProviders[0].id);
      } else {
        const list = recipientCategory === 'provider' ? uniqueProviders : uniqueRiders;
        if (!list.some((item) => item.id === recipientId)) {
          setRecipientId(list[0]?.id || '');
        }
      }
    } catch {
      setNotes([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, mode]);

  const activeRecipients =
    recipientCategory === 'provider' ? eligibleProviders : eligibleRiders;

  useEffect(() => {
    if (!activeRecipients.some((r) => r.id === recipientId)) {
      setRecipientId(activeRecipients[0]?.id || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientCategory, eligibleRiders, eligibleProviders]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!canSend || !recipientId) return;
    setError('');
    setSentMsg('');
    setSending(true);
    try {
      await dataService.sendThankYouNote({
        senderProfile: profile,
        senderRole: 'ngo',
        recipientId,
        message,
        isPublic,
      });
      setMessage('');
      setSentMsg(t('recognition.notePendingModerationSuccess'));
      await loadData();
    } catch (err) {
      setError(err.message || t('recognition.noteError'));
    } finally {
      setSending(false);
    }
  };

  const visibleNotes = canSend
    ? notes.filter((n) => n.moderation_status === 'approved' || n.sender_id === profile?.id)
    : notes.filter((n) => n.moderation_status === 'approved');

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <HeartHandshake className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
        <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
          {t('recognition.thankYouTitle')}
        </h3>
      </div>

      {canSend && (
        <form
          onSubmit={handleSend}
          className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]"
        >
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {sentMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 px-3 py-2 text-xs font-semibold text-forest-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {sentMsg}
            </div>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-charcoal dark:text-slate-200">
              {t('recognition.recipientCategoryLabel')}
            </span>
            <div
              role="tablist"
              aria-label={t('recognition.recipientCategoryLabel')}
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={recipientCategory === 'volunteer'}
                onClick={() => setRecipientCategory('volunteer')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  recipientCategory === 'volunteer'
                    ? 'border-forest-600 bg-forest-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-300'
                }`}
              >
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                {t('roles.volunteer.label')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={recipientCategory === 'provider'}
                onClick={() => setRecipientCategory('provider')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  recipientCategory === 'provider'
                    ? 'border-forest-600 bg-forest-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-300'
                }`}
              >
                <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                {t('roles.provider.label')}
              </button>
            </div>
          </div>

          {activeRecipients.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {recipientCategory === 'provider'
                ? t('recognition.noEligibleProvidersForNote')
                : t('recognition.noEligibleRidersForNote')}
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {recipientCategory === 'provider'
                      ? t('recognition.selectProviderLabel')
                      : t('recognition.selectRiderLabel')}
                  </label>
                  <select
                    value={recipientId}
                    onChange={(e) => setRecipientId(e.target.value)}
                    className="input-field text-xs"
                  >
                    {activeRecipients.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isPublic}
                      onChange={(e) => setIsPublic(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-forest-600 focus:ring-forest-500"
                    />
                    {t('recognition.showOnWallLabel')}
                  </label>
                </div>
              </div>

              <div>
                <textarea
                  rows={2}
                  required
                  maxLength={280}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t('recognition.notePlaceholder')}
                  className="input-field text-xs"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-400">{message.length}/280</span>
                <button type="submit" disabled={sending} className="btn-primary text-xs">
                  <Send className="h-3.5 w-3.5" />
                  {t('recognition.sendNoteBtn')}
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {loading ? (
        <div className="mt-4 h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      ) : visibleNotes.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {t('recognition.thankYouEmpty')}
        </p>
      ) : (
        <div className="mt-4 space-y-2.5">
          {visibleNotes.map((n) => (
            <div
              key={n.id}
              className="rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-xs leading-relaxed text-charcoal dark:text-slate-200">
                  “{n.message}”
                </p>
                {n.moderation_status !== 'approved' && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {t('recognition.pendingModerationBadge')}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {n.senderName} → {n.recipientName}
                {n.recipientRole && t(`roles.${n.recipientRole}.label`) !== `roles.${n.recipientRole}.label`
                  ? ` (${t(`roles.${n.recipientRole}.label`)})`
                  : ''}{' '}
                &middot; {formatRelativeTime(n.created_at, t)}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
