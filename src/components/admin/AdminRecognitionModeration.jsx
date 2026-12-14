import { useEffect, useState } from 'react';
import { Flag, Award, Gift, HeartHandshake, Lightbulb, ShieldAlert } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';

export function AdminRecognitionModeration({ adminProfile }) {
  const { t } = useLanguage();
  const [data, setData] = useState({
    flags: [],
    certificates: [],
    offers: [],
    notes: [],
    tips: [],
  });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('flags');
  const [reasonInput, setReasonInput] = useState('');
  const [busyId, setBusyId] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await dataService.getAdminRecognitionData();
      setData(res);
    } catch {
      // Non-blocking: admin dashboard continues working even if migration isn't applied yet
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFlagDecision = async (flagId, decision) => {
    const notes = reasonInput.trim() || `Admin marked as ${decision}`;
    setBusyId(flagId);
    setFeedback('');
    try {
      await dataService.adminReviewRankingFlag({
        flagId,
        decision,
        notes,
        adminProfile,
      });
      setReasonInput('');
      setFeedback(t('adminRecognition.actionSaved'));
      await loadData();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  };

  const handleRevokeCert = async (certificateId) => {
    const reason = reasonInput.trim() || 'Revoked by Platform Admin moderation';
    setBusyId(certificateId);
    setFeedback('');
    try {
      await dataService.adminRevokeCertificate({
        certificateId,
        reason,
        adminProfile,
      });
      setReasonInput('');
      setFeedback(t('adminRecognition.actionSaved'));
      await loadData();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  };

  const handleModerate = async (kind, id, action) => {
    setBusyId(id);
    setFeedback('');
    try {
      await dataService.adminModerateRecognition({
        kind,
        id,
        action,
        note: reasonInput.trim(),
      });
      setReasonInput('');
      setFeedback(t('adminRecognition.actionSaved'));
      await loadData();
    } catch (err) {
      setFeedback(err.message);
    } finally {
      setBusyId('');
    }
  };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-charcoal dark:text-slate-100">
            {t('adminRecognition.title')}
          </h2>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'flags', icon: Flag, count: data.flags.filter((f) => f.status === 'open').length },
            { key: 'certificates', icon: Award, count: data.certificates.length },
            { key: 'offers', icon: Gift, count: data.offers.length },
            { key: 'notes', icon: HeartHandshake, count: data.notes.length },
            { key: 'tips', icon: Lightbulb, count: data.tips.length },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                  tab === item.key
                    ? 'bg-forest-600 text-white'
                    : 'border border-slate-200 bg-canvas text-slate-600 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t(`adminRecognition.tabs.${item.key}`)} ({item.count})
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4">
        <input
          type="text"
          value={reasonInput}
          onChange={(e) => setReasonInput(e.target.value)}
          placeholder={t('adminRecognition.reasonPlaceholder')}
          className="input-field text-xs"
        />
      </div>

      {feedback && (
        <p className="mt-2 text-xs font-semibold text-forest-700 dark:text-forest-300">
          {feedback}
        </p>
      )}

      {loading ? (
        <div className="mt-4 h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      ) : (
        <div className="mt-4 space-y-3">
          {tab === 'flags' &&
            (data.flags.length === 0 ? (
              <p className="text-xs text-slate-500">{t('adminRecognition.emptyFlags')}</p>
            ) : (
              data.flags.map((flag) => (
                <div
                  key={flag.id}
                  className="rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-charcoal dark:text-slate-100">
                      {flag.userName || flag.category} · {flag.raw_value} ({t('adminRecognition.cappedAt')} {flag.capped_value})
                    </span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      {flag.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{flag.reason}</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === flag.id}
                      onClick={() => handleFlagDecision(flag.id, 'approved_full_credit')}
                      className="btn-primary text-[11px]"
                    >
                      {t('adminRecognition.approveFullCredit')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === flag.id}
                      onClick={() => handleFlagDecision(flag.id, 'kept_capped')}
                      className="btn-secondary text-[11px]"
                    >
                      {t('adminRecognition.keepCapped')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === flag.id}
                      onClick={() => handleFlagDecision(flag.id, 'excluded')}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                    >
                      {t('adminRecognition.excludeContribution')}
                    </button>
                  </div>
                </div>
              ))
            ))}

          {tab === 'certificates' &&
            (data.certificates.length === 0 ? (
              <p className="text-xs text-slate-500">{t('adminRecognition.emptyItems')}</p>
            ) : (
              data.certificates.map((cert) => (
                <div
                  key={cert.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div>
                    <p className="text-xs font-extrabold text-charcoal dark:text-slate-100">
                      {cert.certificate_code} — {cert.title}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {cert.issuingNgoName || cert.ngo_id} → {cert.recipientName || cert.recipient_id || cert.volunteer_id} ({cert.status})
                    </p>
                  </div>
                  {cert.status === 'active' && (
                    <button
                      type="button"
                      disabled={busyId === cert.id}
                      onClick={() => handleRevokeCert(cert.id)}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                    >
                      {t('adminRecognition.revokeCert')}
                    </button>
                  )}
                </div>
              ))
            ))}

          {tab === 'offers' &&
            (data.offers.length === 0 ? (
              <p className="text-xs text-slate-500">{t('adminRecognition.emptyItems')}</p>
            ) : (
              data.offers.map((offer) => (
                <div
                  key={offer.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div>
                    <p className="text-xs font-extrabold text-charcoal dark:text-slate-100">
                      {offer.title} ({offer.status})
                    </p>
                    <p className="text-[11px] text-slate-500">{offer.description}</p>
                  </div>
                  {offer.status !== 'moderated_removed' && (
                    <button
                      type="button"
                      disabled={busyId === offer.id}
                      onClick={() => handleModerate('offer', offer.id, 'remove')}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                    >
                      {t('adminRecognition.removeOffer')}
                    </button>
                  )}
                </div>
              ))
            ))}

          {tab === 'notes' &&
            (data.notes.length === 0 ? (
              <p className="text-xs text-slate-500">{t('adminRecognition.emptyItems')}</p>
            ) : (
              data.notes.map((note) => (
                <div
                  key={note.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div>
                    <p className="text-xs text-charcoal dark:text-slate-100">“{note.message}”</p>
                    <p className="text-[11px] text-slate-500">
                      {note.senderName || note.sender_role} ({note.moderation_status})
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {note.moderation_status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === note.id}
                          onClick={() => handleModerate('note', note.id, 'approve')}
                          className="btn-primary text-[11px]"
                        >
                          {t('adminRecognition.approveTip')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === note.id}
                          onClick={() => handleModerate('note', note.id, 'reject')}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                        >
                          {t('adminRecognition.rejectTip')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === note.id}
                        onClick={() =>
                          handleModerate(
                            'note',
                            note.id,
                            note.moderation_status === 'approved' ? 'hide' : 'restore'
                          )
                        }
                        className="btn-secondary text-[11px]"
                      >
                        {note.moderation_status === 'approved'
                          ? t('adminRecognition.hideItem')
                          : t('adminRecognition.restoreItem')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            ))}

          {tab === 'tips' &&
            (data.tips.length === 0 ? (
              <p className="text-xs text-slate-500">{t('adminRecognition.emptyItems')}</p>
            ) : (
              data.tips.map((tip) => (
                <div
                  key={tip.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <div>
                    <p className="text-xs text-charcoal dark:text-slate-100">{tip.tip_text}</p>
                    <p className="text-[11px] text-slate-500">
                      {tip.authorName || tip.category} ({tip.moderation_status})
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {tip.moderation_status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === tip.id}
                          onClick={() => handleModerate('tip', tip.id, 'approve')}
                          className="btn-primary text-[11px]"
                        >
                          {t('adminRecognition.approveTip')}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === tip.id}
                          onClick={() => handleModerate('tip', tip.id, 'reject')}
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700"
                        >
                          {t('adminRecognition.rejectTip')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === tip.id}
                        onClick={() =>
                          handleModerate(
                            'tip',
                            tip.id,
                            tip.moderation_status === 'approved' ? 'hide' : 'restore'
                          )
                        }
                        className="btn-secondary text-[11px]"
                      >
                        {tip.moderation_status === 'approved'
                          ? t('adminRecognition.hideItem')
                          : t('adminRecognition.restoreItem')}
                      </button>
                    )}
                  </div>
                </div>
              ))
            ))}
        </div>
      )}
    </section>
  );
}
