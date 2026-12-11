import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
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
import { ROLE_META, isDualRoleUser } from '../../utils/formatters';
import { dataService } from '../../services/dataService';

export function Navbar() {
  const { profile, isLiveBackend, signInAsDemoPersona, signOut, resetDemo } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const navigate = useNavigate();

  const demoPersonas = !isLiveBackend ? dataService.getDemoPersonas() : [];
  const dashboardPath = profile ? ROLE_META[profile.role]?.dashboardPath || '/' : '/auth';
  const dualRole = isDualRoleUser(profile);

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
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} theme`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-canvas px-2.5 py-2 text-xs font-semibold text-charcoal shadow-sm transition hover:border-forest-400 hover:bg-forest-50/60 dark:border-slate-700 dark:bg-[#1B2923] dark:text-slate-100 dark:hover:border-forest-500"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-4 w-4 text-amber-400" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-forest-600" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-600 text-white shadow-sm">
              <Sprout className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-extrabold tracking-tight text-charcoal">
                Food<span className="text-forest-600">Bridge</span>
              </span>
            </div>
          </Link>

          <span
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold sm:inline-flex ${
              isLiveBackend
                ? 'border-forest-200 bg-forest-50 text-forest-700'
                : 'border-amber-200 bg-urgency-light text-urgency-dark'
            }`}
            title={
              isLiveBackend
                ? 'Connected to live Supabase PostgreSQL & Auth'
                : 'Running in interactive local Demo Mode (see SUPABASE_SETUP.md to connect backend)'
            }
          >
            {isLiveBackend ? (
              <>
                <Database className="h-3 w-3" />
                Supabase Live
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3" />
                Demo Mode
              </>
            )}
          </span>
        </div>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-6 md:flex">
          <NavLink
            to="/explore"
            className={({ isActive }) =>
              `text-sm font-semibold transition-colors ${
                isActive ? 'text-forest-600' : 'text-slate-600 hover:text-charcoal'
              }`
            }
          >
            Live Surplus Map
          </NavLink>

          {profile && dualRole ? (
            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-canvas p-1 dark:border-slate-700 dark:bg-[#16221D]">
              <NavLink
                to="/dashboard/provider"
                className={({ isActive }) =>
                  `rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-forest-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                  }`
                }
              >
                Provider
              </NavLink>
              <NavLink
                to="/dashboard/volunteer"
                className={({ isActive }) =>
                  `rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-forest-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                  }`
                }
              >
                Volunteer
              </NavLink>
            </div>
          ) : (
            profile && (
              <NavLink
                to={dashboardPath}
                className={({ isActive }) =>
                  `text-sm font-semibold transition-colors ${
                    isActive ? 'text-forest-600' : 'text-slate-600 hover:text-charcoal'
                  }`
                }
              >
                {ROLE_META[profile.role]?.shortLabel} Dashboard
              </NavLink>
            )
          )}

          {!isLiveBackend && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-canvas px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-forest-300"
              >
                Switch Demo Role
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>
              {switcherOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-elevated">
                  <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Instant Hackathon Personas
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
                          {ROLE_META[p.role]?.label}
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
                    Reset Demo Sample Data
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
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <Link to="/auth" className="btn-secondary py-2">
                Sign In
              </Link>
              <Link to="/auth?mode=signup" className="btn-primary py-2">
                Get Started
              </Link>
            </div>
          )}
        </nav>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 md:hidden"
          aria-label="Toggle menu"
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
              Live Surplus Map
            </Link>
            {profile && dualRole ? (
              <>
                <Link
                  to="/dashboard/provider"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-forest-50 px-3 py-2 text-sm font-semibold text-forest-700"
                >
                  My Provider Dashboard
                </Link>
                <Link
                  to="/dashboard/volunteer"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
                >
                  My Volunteer Dashboard
                </Link>
              </>
            ) : (
              profile && (
                <Link
                  to={dashboardPath}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-forest-50 px-3 py-2 text-sm font-semibold text-forest-700"
                >
                  {ROLE_META[profile.role]?.shortLabel} Dashboard
                </Link>
              )
            )}
            {profile && (
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="rounded-xl px-3 py-2 text-sm font-semibold text-charcoal hover:bg-slate-50"
              >
                Profile & Organization
              </Link>
            )}

            {!isLiveBackend && (
              <div className="rounded-xl border border-slate-200 bg-canvas p-3">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Quick Demo Role Switch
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
                      {ROLE_META[p.role]?.shortLabel}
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
                Sign Out
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Link
                  to="/auth"
                  onClick={() => setMobileOpen(false)}
                  className="btn-secondary justify-center"
                >
                  Sign In
                </Link>
                <Link
                  to="/auth?mode=signup"
                  onClick={() => setMobileOpen(false)}
                  className="btn-primary justify-center"
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
