import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { ROLE_META, hasCapability } from '../../utils/formatters';

export function ProtectedRoute({ allowedRoles = [], children }) {
  const { profile, loading } = useAuth();
  const { t } = useLanguage();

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
    return <Navigate to="/auth" replace />;
  }

  if (
    allowedRoles.length > 0 &&
    !allowedRoles.some((role) => hasCapability(profile, role))
  ) {
    return (
      <Navigate to={ROLE_META[profile.role]?.dashboardPath || '/'} replace />
    );
  }

  return children;
}
