import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, CheckCircle2, Printer, ShieldAlert, ArrowLeft } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';

export function CertificateVerifyPage() {
  const { code } = useParams();
  const { t } = useLanguage();
  const [cert, setCert] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    dataService
      .verifyCertificate(code)
      .then((res) => {
        if (active) setCert(res);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link to="/leaderboard" className="btn-secondary text-xs">
          <ArrowLeft className="h-3.5 w-3.5" />
          {t('journey.viewLeaderboard')}
        </Link>
        {cert && cert.status === 'active' && (
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('recognition.printCertificate')}
          </button>
        )}
      </div>

      {loading ? (
        <div className="card h-64 animate-pulse p-8" />
      ) : error || !cert ? (
        <div className="card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-xl font-extrabold text-charcoal dark:text-slate-100">
            {t('recognition.certificateNotFound')}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('recognition.certificateNotFoundDesc')}
          </p>
        </div>
      ) : (
        <div className="card relative overflow-hidden border-2 border-forest-600/30 p-8 sm:p-12 print:border-forest-700 print:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5 dark:border-slate-700">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-forest text-white">
                <Award className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-extrabold uppercase tracking-widest text-forest-700 dark:text-forest-400">
                  {t('journey.title')}
                </p>
                <p className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                  {cert.certificateCode}
                </p>
              </div>
            </div>

            {cert.status === 'active' ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-xs font-bold text-forest-800 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-200">
                <CheckCircle2 className="h-4 w-4" />
                {t('recognition.certificateValid')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                <ShieldAlert className="h-4 w-4" />
                {t('recognition.certificateRevoked')}
              </span>
            )}
          </div>

          <div className="py-8 text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              {t('recognition.presentedTo')}
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-brand-forest dark:text-slate-100">
              {cert.recipientDisplayName}
            </h1>
            {cert.recipientRole && (
              <span className="mt-2 inline-flex items-center rounded-full border border-forest-200 bg-forest-50 px-2.5 py-0.5 text-[11px] font-bold text-forest-700 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-300">
                {cert.recipientRole === 'provider'
                  ? t('roles.provider.label')
                  : t('roles.volunteer.label')}
              </span>
            )}
            <p className="mt-4 text-lg font-bold text-charcoal dark:text-slate-200">
              {cert.title}
            </p>
            {cert.message && (
              <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                “{cert.message}”
              </p>
            )}
            {cert.status === 'revoked' && cert.revokeReason && (
              <p className="mx-auto mt-4 max-w-lg rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700">
                {t('recognition.revokedReasonLabel')}: {cert.revokeReason}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
            <div>
              <span className="font-semibold text-slate-400">{t('recognition.issuedBy')}: </span>
              <span className="font-bold text-charcoal dark:text-slate-100">
                {cert.issuingNgoName}
              </span>
            </div>
            <div>
              <span className="font-semibold text-slate-400">{t('recognition.issuedOn')}: </span>
              <span className="font-bold text-charcoal dark:text-slate-100">
                {new Date(cert.issuedAt).toLocaleDateString()}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
