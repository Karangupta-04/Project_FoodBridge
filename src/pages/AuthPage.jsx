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
import { dataService } from '../services/dataService';
import { ROLE_META } from '../utils/formatters';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';

  const { profile, isLiveBackend, signIn, signUp, signInAsDemoPersona } = useAuth();
  const { theme } = useTheme();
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
    if (qMode === 'signup' || qMode === 'signin') {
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
      setError('Please complete the captcha');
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
          setNotice(
            'Account created! Check your inbox to confirm your email address, then sign in.'
          );
          setMode('signin');
        } else if (res.profile) {
          navigate(ROLE_META[res.profile.role]?.dashboardPath || '/');
        }
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check your details.');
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
                  {mode === 'signin' ? 'Sign in to FoodBridge' : 'Create Partner Account'}
                </h1>
                <p className="text-xs text-slate-500">
                  {isLiveBackend
                    ? 'Authenticated via Supabase Auth & Row Level Security'
                    : 'Running in Local Demo Mode — no external setup required'}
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
                Sign In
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
                Register Organization
              </button>
            </div>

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
                    Select Your Role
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
                          {ROLE_META[r].label}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {r === 'provider'
                            ? 'Share surplus food'
                            : r === 'ngo'
                            ? 'Request meals'
                            : 'Deliver pickups'}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className={mode === 'signin' ? 'sm:col-span-2' : ''}>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      placeholder="you@organization.org"
                      className="input-field pl-10"
                    />
                  </div>
                </div>

                <div className={mode === 'signin' ? 'sm:col-span-2' : ''}>
                  <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                    Password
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
                        Contact Full Name
                      </label>
                      <div className="relative">
                        <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={form.full_name}
                          onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                          placeholder="Ananya Deshmukh"
                          className="input-field pl-10"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-charcoal">
                        {form.role === 'volunteer'
                          ? 'Vehicle / Fleet Label'
                          : 'Organization Name'}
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
                              ? 'GreenLeaf Bistro'
                              : form.role === 'ngo'
                              ? 'HopeHaven Shelter'
                              : 'EV Scooter / Van'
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
                          ? 'FSSAI / License ID (Optional)'
                          : form.role === 'ngo'
                          ? 'NGO Registration ID'
                          : 'Driver / Volunteer ID (Optional)'}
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
                        Phone Number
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
                      Pin &amp; Search Organization Location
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
                      Street Address / Locality (editable)
                    </label>
                    <input
                      type="text"
                      required
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="100 Feet Road, Indiranagar, Bengaluru"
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
                className="btn-primary w-full justify-center py-3"
              >
                {submitting
                  ? 'Please wait...'
                  : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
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
                Hackathon Demo Mode Active
              </div>
              <h2 className="mt-3 text-lg font-extrabold text-charcoal">
                Instant 1-Click Persona Login
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Supabase environment variables are not configured yet, so FoodBridge is
                running with a local persistent demo database. Click any role below to test
                the full workflow immediately:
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
                        {ROLE_META[p.role]?.label}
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
            <div className="card p-6">
              <h2 className="text-lg font-extrabold text-charcoal">
                Connected to Live Supabase
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Your session, organization verification status, listings, requests, and
                food images are backed by Supabase Auth, PostgreSQL Row Level Security, and
                Supabase Storage.
              </p>
            </div>
          )}

          <div className="card bg-forest-900 p-6 text-white">
            <h3 className="text-base font-bold">Trust & Food Safety Verification</h3>
            <ul className="mt-3 space-y-2.5 text-xs text-forest-100">
              <li>• Food Providers & NGOs undergo Admin verification before transacting.</li>
              <li>• Every batch carries an expiry countdown and dietary allergen tags.</li>
              <li>• Volunteer handoffs are logged end-to-end for full auditability.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
