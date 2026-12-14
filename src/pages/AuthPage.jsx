import { useState, useEffect, useRef } from 'react';
import HCaptcha from '@hcaptcha/react-hcaptcha';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sprout,
  Mail,
  Lock,
  User,
  Building2,
  Phone,
  FileBadge2,
  Sparkles,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { ROLE_META } from '../utils/formatters';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const isAdminPortal = searchParams.get('portal') === 'admin';
  const initialMode =
    !isAdminPortal && searchParams.get('mode') === 'signup' ? 'signup' : 'signin';

  const { profile, isLiveBackend, signIn, signUp, signInAsDemoPersona } = useAuth();
  const { theme } = useTheme();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [mode, setMode] = useState(initialMode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const captchaRef = useRef(null);

  const [form, setForm] = useState({
    email: '',
    password: '',
    full_name: '',
    organization_name: '',
    registration_number: '',
    role: 'provider',
    phone: '',
    address: 'Indiranagar, Bengaluru',
    latitude: 12.9716,
    longitude: 77.5946,
  });

  useEffect(() => {
    const qMode = searchParams.get('mode');
    if (searchParams.get('portal') === 'admin') {
      setMode('signin');
    } else if (qMode === 'signup' || qMode === 'signin') {
      setMode(qMode);
    }
  }, [searchParams]);

    useEffect(() => {
    if (profile) {
      navigate(ROLE_META[profile.role]?.dashboardPath || '/');
    }
  }, [profile, navigate]);

  useEffect(() => {
    setCaptchaToken('');
  }, [theme]);

  const demoPersonas = !isLiveBackend ? dataService.getDemoPersonas() : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (mode === 'signup' && form.role === 'ngo' && !form.registration_number.trim()) {
      setError('Please enter your NGO Registration ID.');
      return;
    }
    if (isLiveBackend && !captchaToken) {
      setError(t('auth.completeCaptchaError'));
      return;
    }
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const loggedIn = await signIn(
          {
            email: form.email,
            password: form.password,
          },
          captchaToken
        );
        navigate(ROLE_META[loggedIn.role]?.dashboardPath || '/');
      } else {
        const res = await signUp(form, captchaToken);
        if (res.needsEmailConfirmation) {
          setNotice(t('auth.confirmEmailNotice'));
          setMode('signin');
        } else if (res.profile) {
          navigate(ROLE_META[res.profile.role]?.dashboardPath || '/');
        }
      }
    } catch (err) {
      setError(err.message || t('auth.authFailedError'));
    } finally {
      captchaRef.current?.resetCaptcha();
      setCaptchaToken('');
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (persona) => {
    setError('');
    const p = await signInAsDemoPersona(persona.id);
    navigate(ROLE_META[p.role]?.dashboardPath || '/');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left column: Form */}
        <div className="lg:col-span-7">
          <div className="card p-6 sm:p-8">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest-600 text-white">
                <Sprout className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold text-charcoal">
                  {mode === 'signin' ? t('auth.signInHeading') : t('auth.signUpHeading')}
                </h1>
                <p className="text-xs text-slate-500">
                  {isLiveBackend ? t('auth.liveSubheading') : t('auth.demoSubheading')}
                </p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 rounded-xl bg-canvas p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  captchaRef.current?.resetCaptcha();
                  setCaptchaToken('');
                }}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'signin'
                    ? 'bg-white text-charcoal shadow-sm'
                    : 'text-slate-500 hover:text-charcoal'
                }`}
              >
                {t('auth.signInTab')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  captchaRef.current?.resetCaptcha();
                  setCaptchaToken('');
                }}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'signup'
                    ? 'bg-white text-charcoal shadow-sm'
                    : 'text-slate-500 hover:text-charcoal'
                }`}
              >
                {t('auth.registerTab')}
              </button>
            </div>

            {isAdminPortal && mode === 'signin' && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-forest-200 bg-forest-50 p-3 text-xs font-medium text-forest-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t('auth.adminSignInBanner')}</span>
              </div>
            )}

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-forest-200 bg-forest-50 p-3 text-xs font-medium text-forest-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'signup' && (
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    {t('auth.selectRole')}
                  </label>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {['provider', 'ngo', 'volunteer'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setForm({ ...form, role: r })}
                        className={`rounded-xl border p-3 text-left transition ${
                          form.role === r
                            ? 'border-forest-600 bg-forest-50 ring-1 ring-forest-600'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold text-charcoal">
                          {t(`roles.${r}.label`)}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {r === 'provider'
                            ? t('auth.roleCardProviderSub')
                            : r === 'ngo'
                            ? t('auth.roleCardNgoSub')
                            : t('auth.roleCardVolunteerSub')}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className={mode === 'signin' ? 'sm:col-span-2' : ''}>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    {t('auth.emailLabel')}
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder={t('auth.emailPlaceholder')}
                      className="input-field pl-10"
                    />
                  </div>
                </div>

                <div className={mode === 'signin' ? 'sm:col-span-2' : ''}>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    {t('auth.passwordLabel')}
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="password"
                      required={isLiveBackend || mode === 'signup'}
                      minLength={6}
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      placeholder="••••••••"
                      className="input-field pl-10"
                    />
                  </div>
                </div>
              </div>

              {mode === 'signup' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {t('auth.fullNameLabel')}
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={form.full_name}
                          onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                          placeholder={t('auth.fullNamePlaceholder')}
                          className="input-field pl-10"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {form.role === 'volunteer'
                          ? t('auth.vehicleLabel')
                          : t('auth.orgNameLabel')}
                      </label>
                      <div className="relative">
                        <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={form.organization_name}
                          onChange={(e) =>
                            setForm({ ...form, organization_name: e.target.value })
                          }
                          placeholder={
                            form.role === 'provider'
                              ? t('auth.orgPlaceholderProvider')
                              : form.role === 'ngo'
                              ? t('auth.orgPlaceholderNgo')
                              : t('auth.orgPlaceholderVolunteer')
                          }
                          className="input-field pl-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {form.role === 'provider'
? t('auth.fssaiIdLabel')
                          : form.role === 'ngo'
                          ? t('auth.ngoIdLabel')
                          : t('auth.volunteerIdLabel')}
                      </label>
                      <div className="relative">
                        <FileBadge2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          required={form.role === 'ngo'}
                          value={form.registration_number}
                          onChange={(e) =>
                            setForm({ ...form, registration_number: e.target.value })
                          }
                          placeholder={
                            form.role === 'provider'
                              ? 'FSSAI-21224019... (optional)'
                              : form.role === 'ngo'
                              ? 'Registration ID....'
                              : 'ID(Optional)'
                          }
                          className="input-field pl-10"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {t('auth.phoneLabel')}
                      </label>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="tel"
                          required
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                          placeholder="+91 98450 11223"
                          className="input-field pl-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                      {t('auth.pinLocationLabel')}
                    </label>
                    <FoodBridgeMap
                      mode="picker"
                      latitude={form.latitude}
                      longitude={form.longitude}
                      address={form.address}
                      enableSearch={true}
                      enableCurrentLocation={true}
                      enableNearbyPlaces={true}
                      heightClass="h-56 sm:h-64"
                      onLocationChange={(lat, lng) =>
                        setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))
                      }
                      onAddressChange={(resolvedAddress) => {
                        if (resolvedAddress) {
                          setForm((prev) => ({ ...prev, address: resolvedAddress }));
                        }
                      }}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                      {t('auth.addressLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder={t('auth.addressPlaceholder')}
                      className="input-field"
                    />
                  </div>
                </>
                           )}

              {isLiveBackend && (
                <div className="my-4 flex justify-center">
                  <HCaptcha
                    key={theme}
                    ref={captchaRef}
                    sitekey={import.meta.env.VITE_HCAPTCHA_SITE_KEY}
                    theme={theme}
                    onVerify={(token) => setCaptchaToken(token)}
                    onExpire={() => setCaptchaToken('')}
                    onError={() => setCaptchaToken('')}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || (isLiveBackend && !captchaToken)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0D110F] px-5 py-3 text-sm font-semibold text-[#FAF8F4] shadow-sm transition hover:bg-forest-600 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-forest-500 dark:hover:bg-forest-400"
              >
                {submitting
                  ? t('common.pleaseWait')
                  : mode === 'signin'
                  ? t('auth.signInTab')
                  : t('auth.createAccount')}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        {/* Right column: Demo Mode & Trust Context */}
        <div className="space-y-5 lg:col-span-5">
          {!isLiveBackend ? (
            <div className="card border-amber-200/80 bg-white p-6">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-urgency-light px-2.5 py-1 text-[11px] font-bold text-urgency-dark">
                <Sparkles className="h-3.5 w-3.5" />
                {t('auth.demoBadge')}
              </div>
              <h2 className="mt-3 text-lg font-extrabold text-charcoal">
                {t('auth.demoHeading')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {t('auth.demoDesc')}
              </p>

              <div className="mt-4 space-y-2.5">
                {demoPersonas.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleDemoLogin(p)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-canvas p-3.5 text-left transition hover:border-forest-500 hover:bg-forest-50/50"
                  >
                    <div>
                      <div className="text-xs font-bold text-forest-700">
                        {t(`roles.${p.role}.label`)}
                      </div>
                      <div className="text-sm font-bold text-charcoal">
                        {p.organization_name}
                      </div>
                      <div className="text-[11px] text-slate-500">{p.email}</div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-forest-600" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="card p-6">
                <h2 className="text-lg font-extrabold text-charcoal">
                  {t('auth.liveHeading')}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">
                  {t('auth.liveDesc')}
                </p>
              </div>

              <div className="card border-forest-200/80 p-6">
                <h3 className="text-sm font-extrabold text-charcoal">
                  {t('auth.adminPortalTitle')}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {t('auth.adminPortalDesc')}
                </p>
                <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-300">
{`update public.profiles
set role = 'admin', verification_status = 'verified'
where email = 'your-admin@example.com';`}
                </pre>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-[#2C5546] bg-[#1F4437] p-6 text-[#FAF8F4] shadow-card">
            <h3 className="text-base font-bold text-[#EAE5DB]">{t('auth.trustTitle')}</h3>
            <ul className="mt-3 space-y-2.5 text-xs text-[#DAE5DF]">
              <li>{t('auth.trustBullet1')}</li>
              <li>{t('auth.trustBullet2')}</li>
              <li>{t('auth.trustBullet3')}</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
