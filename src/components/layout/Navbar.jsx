import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Sprout,
  Menu,
  X,
  LogOut,
  UserCircle2,
  Database,
  Sparkles,
  RotateCcw,
  ChevronDown,
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { ROLE_META, hasCapability } from '../../utils/formatters';
import { dataService } from '../../services/dataService';

export function Navbar() {
  const {
    profile,
    isLiveBackend,
    signInAsDemoPersona,
    signOut,
    resetDemo,
    activateCapability,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switchingRole, setSwitchingRole] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const demoPersonas = !isLiveBackend ? dataService.getDemoPersonas() : [];
  const dashboardPath = profile ? ROLE_META[profile.role]?.dashboardPath || '/' : '/auth';
  const canSwitchProviderVolunteer = Boolean(
    profile && ['provider', 'volunteer'].includes(profile.role)
  );

  const handleWorkspaceSwitch = async (targetRole) => {
    const targetPath =
      targetRole === 'volunteer' ? '/dashboard/volunteer' : '/dashboard/provider';
    if (!profile) return;
    if (hasCapability(profile, targetRole)) {
      setMobileOpen(false);
      navigate(targetPath);
      return;
    }
    if (switchingRole) return;
    setSwitchingRole(targetRole);
    try {
      await activateCapability(targetRole);
      setMobileOpen(false);
      navigate(targetPath);
    } catch {
      setMobileOpen(false);
      navigate(dashboardPath);
    } finally {
      setSwitchingRole('');
    }
  };

  const handleDemoSwitch = async (persona) => {
    await signInAsDemoPersona(persona.id);
    setSwitcherOpen(false);
    setMobileOpen(false);
    navigate(ROLE_META[persona.role]?.dashboardPath || '/');
  };

  const handleSignOut = async () => {
    await signOut();
    setMobileOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/95 shadow-[0_1px_8px_rgba(7,59,42,0.04)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t('nav.switchToLight') : t('nav.switchToDark')}
            title={theme === 'dark' ? t('nav.switchToLight') : t('nav.switchToDark')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-canvas px-2.5 py-2 text-xs font-semibold text-charcoal shadow-sm transition hover:border-forest-400 hover:bg-forest-50/60 dark:border-slate-700 dark:bg-[#1B2923] dark:text-slate-100 dark:hover:border-forest-500"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-4 w-4 text-amber-400" />
                <span className="hidden sm:inline">{t('nav.light')}</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-forest-600" />
                <span className="hidden sm:inline">{t('nav.dark')}</span>
              </>
            )}
          </button>

          {/* Language Switcher: EN | हिंदी */}
          <div
            role="group"
            aria-label={t('nav.switchLanguageLabel')}
            title={t('nav.switchLanguageLabel')}
            className="inline-flex items-center rounded-xl border border-slate-200 bg-canvas p-0.5 shadow-sm dark:border-slate-700 dark:bg-[#1B2923]"
          >
            <button
              type="button"
              onClick={() => setLanguage('en')}
              aria-pressed={language === 'en'}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                language === 'en'
                  ? 'bg-forest-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-charcoal dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              EN
            </button>
            <span className="px-0.5 text-[11px] text-slate-300 dark:text-slate-600">|</span>
            <button
              type="button"
              onClick={() => setLanguage('hi')}
              aria-pressed={language === 'hi'}
              className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                language === 'hi'
                  ? 'bg-forest-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-charcoal dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              हिंदी
            </button>
          </div>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-forest text-white shadow-sm">
              <Sprout className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-extrabold tracking-tight text-brand-forest dark:text-slate-100 sm:text-lg">
                {t('common.appNameFirst')}
                <span className="text-brand-mint">{t('common.appNameSecond')}</span>
              </span>
            </div>
          </Link>

          <span
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold lg:inline-flex ${
              isLiveBackend
                ? 'border-forest-200 bg-forest-50 text-forest-700'
                : 'border-amber-200 bg-urgency-light text-urgency-dark'
            }`}
            title={isLiveBackend ? t('nav.supabaseTitle') : t('nav.demoTitle')}
          >
            {isLiveBackend ? (
              <>
                <Database className="h-3 w-3" />
                {t('nav.supabaseLive')}
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3" />
                {t('nav.demoMode')}
              </>
            )}
          </span>
        </div>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-5 md:flex">
          <NavLink
            to="/explore"
            className={({ isActive }) =>
              `whitespace-nowrap text-sm font-semibold transition-colors ${
                isActive ? 'text-forest-600' : 'text-slate-600 hover:text-charcoal'
              }`
            }
          >
            {t('nav.liveSurplusMap')}
          </NavLink>
          <NavLink
            to="/leaderboard"
            className={({ isActive }) =>
              `whitespace-nowrap text-sm font-semibold transition-colors ${
                isActive ? 'text-forest-600' : 'text-slate-600 hover:text-charcoal'
              }`
            }
          >
            {t('nav.leaderboard')}
          </NavLink>

          {profile && canSwitchProviderVolunteer ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-canvas p-1 dark:border-slate-700 dark:bg-[#16221D]">
              <button
                type="button"
                disabled={Boolean(switchingRole) || profile.verification_status === 'rejected'}
                onClick={() => handleWorkspaceSwitch('provider')}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  location.pathname === '/dashboard/provider'
                    ? 'bg-forest-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                }`}
              >
                {switchingRole === 'provider'
                  ? t('dualRole.activating')
                  : t('roles.provider.shortLabel')}
              </button>
              <button
                type="button"
                disabled={Boolean(switchingRole) || profile.verification_status === 'rejected'}
                onClick={() => handleWorkspaceSwitch('volunteer')}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  location.pathname === '/dashboard/volunteer'
                    ? 'bg-forest-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                }`}
              >
                {switchingRole === 'volunteer'
                  ? t('dualRole.activating')
                  : t('roles.volunteer.shortLabel')}
              </button>
            </div>
          ) : (
            profile && (
              <NavLink
                to={dashboardPath}
                className={({ isActive }) =>
                  `whitespace-nowrap text-sm font-semibold transition-colors ${
                    isActive ? 'text-forest-600' : 'text-slate-600 hover:text-charcoal'
                  }`
                }
              >
                {t('nav.roleDashboard', {
                  role: t(`roles.${profile.role}.shortLabel`),
                })}
              </NavLink>
            )
          )}

          {!isLiveBackend && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-canvas px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-forest-300"
              >
                {t('nav.switchDemoRole')}
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>
              {switcherOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-elevated">
                  <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {t('nav.instantPersonas')}
                  </div>
                  {demoPersonas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleDemoSwitch(p)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        profile?.id === p.id
                          ? 'bg-forest-50 font-bold text-forest-700'
                          : 'text-charcoal hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{p.organization_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {t(`roles.${p.role}.label`)}
                        </div>
                      </div>
                      {profile?.id === p.id && (
                        <span className="h-2 w-2 rounded-full bg-forest-600" />
                      )}
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      resetDemo();
                      setSwitcherOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t('nav.resetDemoData')}
                  </button>
                </div>
              )}
            </div>
          )}

          {profile ? (
            <div className="flex items-center gap-2 border-l border-slate-200 pl-4">
              <Link
                to="/profile"
                className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-charcoal transition hover:bg-slate-100"
              >
                <UserCircle2 className="h-4 w-4 text-forest-600" />
                <span className="max-w-[140px] truncate">
                  {profile.organization_name || profile.full_name}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-charcoal"
                title={t('nav.signOut')}
                aria-label={t('nav.signOut')}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <Link
                to="/auth"
                className="btn-secondary whitespace-nowrap rounded-full px-4 py-2 text-brand-forest hover:border-brand-forest/40"
              >
                {t('nav.signIn')}
              </Link>
              <Link
                to="/auth?mode=signup"
                className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-brand-forest px-5 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-forest-800 focus:outline-none focus:ring-2 focus:ring-brand-mint focus:ring-offset-2"
              >
                {t('nav.getStarted')}
              </Link>
            </div>
          )}
        </nav>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 md:hidden"
          aria-label={t('nav.toggleMenu')}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            <Link
              to="/explore"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-charcoal hover:bg-slate-50"
            >
              {t('nav.liveSurplusMap')}
            </Link>
            <Link
              to="/leaderboard"
              onClick={() => setMobileOpen(false)}
              className="rounded-xl px-3 py-2 text-sm font-semibold text-charcoal hover:bg-slate-50"
            >
              {t('nav.leaderboard')}
            </Link>
            {profile && canSwitchProviderVolunteer ? (
              <>
                <button
                  type="button"
                  disabled={Boolean(switchingRole) || profile.verification_status === 'rejected'}
                  onClick={() => handleWorkspaceSwitch('provider')}
                  className={`rounded-xl px-3 py-2 text-left text-sm font-semibold ${
                    location.pathname === '/dashboard/provider'
                      ? 'bg-forest-600 text-white'
                      : 'bg-forest-50 text-forest-700'
                  }`}
                >
                  {t('dualRole.myProviderDashboard')}
                </button>
                <button
                  type="button"
                  disabled={Boolean(switchingRole) || profile.verification_status === 'rejected'}
                  onClick={() => handleWorkspaceSwitch('volunteer')}
                  className={`rounded-xl px-3 py-2 text-left text-sm font-semibold ${
                    location.pathname === '/dashboard/volunteer'
                      ? 'bg-sky-600 text-white'
                      : 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200'
                  }`}
                >
                  {t('dualRole.myVolunteerDashboard')}
                </button>
              </>
            ) : (
              profile && (
                <Link
                  to={dashboardPath}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-forest-50 px-3 py-2 text-sm font-semibold text-forest-700"
                >
                  {t('nav.roleDashboard', {
                    role: t(`roles.${profile.role}.shortLabel`),
                  })}
                </Link>
              )
            )}
            {profile && (
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2 text-sm font-semibold text-charcoal hover:bg-slate-50"
              >
                {t('nav.profileOrg')}
              </Link>
            )}

            {!isLiveBackend && (
              <div className="rounded-xl border border-slate-200 bg-canvas p-3">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {t('nav.quickDemoSwitch')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {demoPersonas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleDemoSwitch(p)}
                      className={`rounded-lg border px-2.5 py-2 text-left text-xs font-semibold ${
                        profile?.id === p.id
                          ? 'border-forest-600 bg-forest-50 text-forest-700'
                          : 'border-slate-200 bg-white text-charcoal'
                      }`}
                    >
                      {t(`roles.${p.role}.shortLabel`)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {profile ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-secondary w-full justify-center"
              >
                <LogOut className="h-4 w-4" />
                {t('nav.signOut')}
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Link
                  to="/auth"
                  onClick={() => setMobileOpen(false)}
                  className="btn-secondary justify-center"
                >
                  {t('nav.signIn')}
                </Link>
                <Link
                  to="/auth?mode=signup"
                  onClick={() => setMobileOpen(false)}
                  className="btn-primary justify-center"
                >
                  {t('nav.getStarted')}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
