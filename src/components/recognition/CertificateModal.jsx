import { useEffect, useState } from 'react';
import { Award, X, CheckCircle2, AlertCircle, Truck, Utensils } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';

export function CertificateModal({
  open,
  onClose,
  ngoProfile,
  eligibleRiders = [],
  eligibleProviders = [],
  onIssued,
}) {
  const { t } = useLanguage();
  const [recipientRole, setRecipientRole] = useState('volunteer');
  const [selectedKey, setSelectedKey] = useState('');
  const [title, setTitle] = useState('Certificate of Community Appreciation');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successCode, setSuccessCode] = useState('');

  const riderOptions = eligibleRiders.map((r) => ({
    key: `delivery:${r.deliveryId}`,
    recipientId: r.volunteerId,
    recipientName: r.riderName,
    activityLabel: r.deliveryCode,
    deliveryId: r.deliveryId,
    requestId: null,
  }));

  const providerOptions = eligibleProviders.map((p) => ({
    key: p.activityKey || `${p.activityType || 'delivery'}:${p.deliveryId || p.requestId}`,
    recipientId: p.providerId,
    recipientName: p.providerName,
    activityLabel: p.activityCode,
    deliveryId: p.deliveryId || null,
    requestId: p.requestId || null,
  }));

  const activeOptions = recipientRole === 'provider' ? providerOptions : riderOptions;

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuccessCode('');
    if (recipientRole === 'volunteer' && riderOptions.length === 0 && providerOptions.length > 0) {
      setRecipientRole('provider');
      setSelectedKey(providerOptions[0].key);
    } else {
      setSelectedKey(activeOptions[0]?.key || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const opts = recipientRole === 'provider' ? providerOptions : riderOptions;
    if (!opts.some((o) => o.key === selectedKey)) {
      setSelectedKey(opts[0]?.key || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientRole, eligibleRiders, eligibleProviders]);

  if (!open) return null;

  const activeKey = selectedKey || activeOptions[0]?.key || '';
  const chosen = activeOptions.find((o) => o.key === activeKey);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!chosen) return;
    setSubmitting(true);
    setError('');
    try {
      const created = await dataService.issueCertificate({
        ngoProfile,
        recipientRole,
        recipientId: chosen.recipientId,
        deliveryId: chosen.deliveryId,
        requestId: chosen.requestId,
        title,
        message,
      });
      setSuccessCode(created.certificate_code);
      onIssued?.(created);
    } catch (err) {
      setError(err.message || t('recognition.certificateError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cert-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated dark:border-slate-700 dark:bg-[#13221C]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-forest-600 dark:text-forest-400" />
            <h2 id="cert-modal-title" className="text-lg font-extrabold text-charcoal dark:text-slate-100">
              {t('recognition.issueCertificateTitle')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {successCode ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50 p-4 text-xs font-semibold text-forest-800 dark:border-forest-800 dark:bg-forest-950/40 dark:text-forest-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p>{t('recognition.certificateIssuedSuccess')}</p>
                <p className="mt-1 font-mono font-bold">{successCode}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="btn-primary text-xs">
                {t('common.close')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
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
                  aria-selected={recipientRole === 'volunteer'}
                  onClick={() => setRecipientRole('volunteer')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    recipientRole === 'volunteer'
                      ? 'border-forest-600 bg-forest-600 text-white'
                      : 'border-slate-200 bg-canvas text-slate-700 dark:border-slate-700 dark:bg-[#111C17] dark:text-slate-300'
                  }`}
                >
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('roles.volunteer.label')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={recipientRole === 'provider'}
                  onClick={() => setRecipientRole('provider')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    recipientRole === 'provider'
                      ? 'border-forest-600 bg-forest-600 text-white'
                      : 'border-slate-200 bg-canvas text-slate-700 dark:border-slate-700 dark:bg-[#111C17] dark:text-slate-300'
                  }`}
                >
                  <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('roles.provider.label')}
                </button>
              </div>
            </div>

            {activeOptions.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-canvas p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#111C17] dark:text-slate-300">
                {recipientRole === 'provider'
                  ? t('recognition.noEligibleProvidersForCert')
                  : t('recognition.noEligibleRidersForCert')}
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {recipientRole === 'provider'
                      ? t('recognition.selectVerifiedProviderRescue')
                      : t('recognition.selectVerifiedDelivery')}
                  </label>
                  <select
                    value={activeKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                    className="input-field text-xs"
                  >
                    {activeOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.recipientName} —{' '}
                        {recipientRole === 'provider'
                          ? t('roles.provider.label')
                          : t('roles.volunteer.label')}{' '}
                        ({opt.activityLabel})
                      </option>
                    ))}
                  </select>
                </div>

                {chosen && (
                  <div className="rounded-xl border border-forest-200/80 bg-forest-50/50 px-3.5 py-2.5 text-xs dark:border-forest-800 dark:bg-forest-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {t('recognition.recipientSummaryName')}:{' '}
                        </span>
                        <span className="font-extrabold text-charcoal dark:text-slate-100">
                          {chosen.recipientName}
                        </span>
                      </div>
                      <span className="rounded-full border border-forest-200 bg-white px-2 py-0.5 text-[10px] font-bold text-forest-700 dark:border-forest-700 dark:bg-[#16221D] dark:text-forest-300">
                        {recipientRole === 'provider'
                          ? t('roles.provider.label')
                          : t('roles.volunteer.label')}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">{t('recognition.recipientSummaryActivity')}: </span>
                      <span className="font-mono font-bold">{chosen.activityLabel}</span>
                    </p>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {t('recognition.certificateTitleLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="input-field text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal dark:text-slate-200">
                    {t('recognition.certificateMessageLabel')}
                  </label>
                  <textarea
                    rows={3}
                    maxLength={280}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={t('recognition.certificateMessagePlaceholder')}
                    className="input-field text-xs"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="btn-secondary text-xs">
                {t('common.cancel')}
              </button>
              {activeOptions.length > 0 && (
                <button type="submit" disabled={submitting} className="btn-primary text-xs">
                  {submitting ? t('common.saving') : t('recognition.issueCertificateBtn')}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
