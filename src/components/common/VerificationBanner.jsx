import { AlertCircle, ShieldAlert, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

export function VerificationBanner() {
  const { profile, isLiveBackend, signInAsDemoPersona } = useAuth();
  const { t } = useLanguage();

  if (!profile || profile.verification_status === 'verified') return null;

  const isRejected = profile.verification_status === 'rejected';

  return (
    <div
      className={`mb-6 rounded-2xl border p-4 ${
        isRejected
          ? 'border-rose-200 bg-rose-50 text-rose-900'
          : 'border-amber-200 bg-urgency-light text-amber-950'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {isRejected ? (
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          ) : (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          )}
          <div>
            <p className="text-sm font-bold">
              {isRejected ? t('verification.declinedTitle') : t('verification.pendingTitle')}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {isRejected ? t('verification.declinedDesc') : t('verification.pendingDesc')}
            </p>
            {isRejected && profile.rejection_reason && (
              <p className="mt-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-xs font-semibold text-rose-900">
                <span className="font-bold">{t('verification.reasonLabel')}</span>{' '}
                {profile.rejection_reason}
              </p>
            )}
          </div>
        </div>

        {!isLiveBackend && !isRejected && (
          <button
            type="button"
            onClick={() => signInAsDemoPersona('demo-admin-1')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-charcoal shadow-sm ring-1 ring-amber-300 transition hover:bg-amber-50"
          >
            {t('verification.switchToAdmin')}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}

        {isLiveBackend && (
          <Link
            to="/profile"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-charcoal shadow-sm"
          >
            {t('verification.reviewProfile')}
          </Link>
        )}
      </div>
    </div>
  );
}
