import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { ROLE_META, hasCapability } from '../../utils/formatters';

export function ProtectedRoute({ allowedRoles = [], children }) {
  const { profile, loading, signOut } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-7xl items-center justify-center px-4">
        <div className="text-sm font-semibold text-slate-500">
          {t('common.loadingWorkspace')}
        </div>
      </div>
    );
  }

  if (!profile) {
    const authTarget = allowedRoles.includes('admin') ? '/auth?portal=admin' : '/auth';
    return <Navigate to={authTarget} replace />;
  }

  if (
    allowedRoles.length > 0 &&
    !allowedRoles.some((role) => hasCapability(profile, role))
  ) {
    if (allowedRoles.includes('admin')) {
      const roleLabel =
        t(`roles.${profile.role}.label`) !== `roles.${profile.role}.label`
          ? t(`roles.${profile.role}.label`)
          : profile.role;
      const fallbackPath = ROLE_META[profile.role]?.dashboardPath || '/';

      return (
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <div className="card border-amber-200/80 p-6 sm:p-8">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-charcoal">
                  {t('admin.accessRequiredTitle')}
                </h1>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {t('admin.accessRequiredDesc', {
                    email: profile.email,
                    role: roleLabel,
                  })}
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-200 bg-canvas p-4 text-xs dark:border-slate-700 dark:bg-[#101A16]">
              <p className="font-semibold text-charcoal">
                {t('admin.accessRequiredSqlHint')}
              </p>
              <pre className="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-300">
{`update public.profiles
set role = 'admin', verification_status = 'verified'
where email = '${profile.email}';`}
              </pre>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link to={fallbackPath} className="btn-secondary text-xs">
                <ArrowLeft className="h-3.5 w-3.5" />
                {t('admin.backToMyDashboard')}
              </Link>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  navigate('/auth?portal=admin');
                }}
                className="btn-primary text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                {t('admin.signOutToSwitchAdmin')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <Navigate to={ROLE_META[profile.role]?.dashboardPath || '/'} replace />
    );
  }

  return children;
}
