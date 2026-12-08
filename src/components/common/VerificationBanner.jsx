import { AlertCircle, ShieldAlert, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function VerificationBanner() {
  const { profile, isLiveBackend, signInAsDemoPersona } = useAuth();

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
              {isRejected
                ? 'Organization Verification Declined'
                : 'Account Pending Admin Verification'}
            </p>
            <p className="mt-0.5 text-xs opacity-90">
              {isRejected
                ? 'Please contact FoodBridge Trust & Safety or update your organization registration ID.'
                : 'You can explore the platform now. Publishing surplus listings or requesting food unlocks once an Administrator verifies your organization.'}
            </p>
          </div>
        </div>

        {!isLiveBackend && !isRejected && (
          <button
            type="button"
            onClick={() => signInAsDemoPersona('demo-admin-1')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-charcoal shadow-sm ring-1 ring-amber-300 transition hover:bg-amber-50"
          >
            Switch to Admin to Verify
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}

        {isLiveBackend && (
          <Link
            to="/profile"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-charcoal shadow-sm"
          >
            Review Profile
          </Link>
        )}
      </div>
    </div>
  );
}
