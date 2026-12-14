import { Sprout, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

export function Footer() {
  const { profile, isLiveBackend } = useAuth();
  const { t } = useLanguage();

  return (
    <footer className="mt-16 border-t border-slate-200/80 bg-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-forest text-white">
              <Sprout className="h-4 w-4" />
            </div>
            <span className="text-base font-extrabold text-brand-forest dark:text-slate-100">
              {t('common.appNameFirst')}
              <span className="text-brand-mint">{t('common.appNameSecond')}</span>
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">{t('common.tagline')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
          <Link to="/explore" className="hover:text-forest-600">
            {t('footer.surplusMap')}
          </Link>
          <Link to="/leaderboard" className="hover:text-forest-600">
            {t('nav.leaderboard')}
          </Link>
          <Link to="/auth" className="hover:text-forest-600">
            {t('footer.partnerPortal')}
          </Link>
          <Link
            to={profile?.role === 'admin' ? '/dashboard/admin' : '/auth?portal=admin'}
            className="hover:text-forest-600"
          >
            {t('footer.adminConsole')}
          </Link>
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <ShieldCheck className="h-4 w-4 text-forest-600" />
            {isLiveBackend ? t('footer.supabaseActive') : t('footer.demoActive')}
          </span>
        </div>
      </div>
    </footer>
  );
}
