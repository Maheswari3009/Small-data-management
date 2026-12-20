import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  LogIn, Lock, UserCheck, AlertCircle, ShoppingBag, Mail,
  ShieldCheck, Store, Phone, User, ArrowLeft, CheckCircle2,
  RefreshCw, KeyRound, Eye, EyeOff, Clock, Globe
} from 'lucide-react';

const Login = () => {
  const [mode, setMode] = useState('login'); // 'login' | 'register'

  // Login State
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Registration Wizard State (1: Email OTP Send, 2: Verify OTP, 3: Complete Details)
  const [regStep, setRegStep] = useState(1);
  const [regEmail, setRegEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [regName, setRegName] = useState('');
  const [regShopName, setRegShopName] = useState('');
  const [regBranchName, setRegBranchName] = useState('');
  const [regContact, setRegContact] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [otpExpiryTimer, setOtpExpiryTimer] = useState(0);
  const [smtpConfigured, setSmtpConfigured] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [errMessage, setErrMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const { login, setUser, user, loading } = useAuth();
  const { language, setLanguage, languages, t, tError } = useLanguage();
  const navigate = useNavigate();

  // Redirect if already logged in
  useEffect(() => {
    if (!loading && user) {
      navigate(user.role === 'owner' ? '/owner' : '/worker', { replace: true });
    }
  }, [user, loading, navigate]);

  // Check SMTP configuration availability (returns boolean only — never secrets)
  useEffect(() => {
    fetch('/api/auth/otp-status')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && typeof data.smtp_configured === 'boolean') {
          setSmtpConfigured(data.smtp_configured);
        }
      })
      .catch(() => {});
  }, []);

  // Countdown timers
  useEffect(() => {
    if (resendTimer <= 0 && otpExpiryTimer <= 0) return;
    const tmr = setInterval(() => {
      setResendTimer(prev => (prev > 0 ? prev - 1 : 0));
      setOtpExpiryTimer(prev => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(tmr);
  }, [resendTimer, otpExpiryTimer]);

  const formatSeconds = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const resetMessages = () => {
    setErrMessage('');
    setSuccessMessage('');
  };

  const openRegistration = () => {
    setMode('register');
    setRegStep(1);
    setRegEmail('');
    setOtp('');
    setVerificationToken('');
    setRegName('');
    setRegShopName('');
    setRegBranchName('');
    setRegContact('');
    setRegPassword('');
    setRegConfirmPassword('');
    setResendTimer(0);
    setOtpExpiryTimer(0);
    resetMessages();
  };

  // Sign In Handler
  const handleLogin = async (e) => {
    e.preventDefault();
    resetMessages();
    if (!identifier.trim() || !password) {
      setErrMessage(t('auth.valMissingLogin'));
      return;
    }

    setSubmitting(true);
    try {
      const loggedInUser = await login(identifier.trim(), password);
      navigate(loggedInUser.role === 'owner' ? '/owner' : '/worker', { replace: true });
    } catch (err) {
      setErrMessage(tError(err.message, 'auth.valInvalidCreds'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 1: Send OTP to any valid email address
  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    resetMessages();
    const cleanEmail = regEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrMessage(t('auth.valInvalidEmail'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.retry_after) setResendTimer(data.retry_after);
        throw new Error(data.error || t('auth.valOtpSendFailed'));
      }
      setRegStep(2);
      setOtp('');
      setResendTimer(data.resend_cooldown_seconds || 60);
      setOtpExpiryTimer(data.expires_in_seconds || 600);
      setSuccessMessage(t('auth.valOtpSent', { email: cleanEmail }));
    } catch (err) {
      setErrMessage(tError(err.message, 'auth.valOtpSendFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 2: Verify OTP
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    resetMessages();
    if (!/^\d{6}$/.test(otp.trim())) {
      setErrMessage(t('auth.valInvalidOtp'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: regEmail.trim().toLowerCase(), otp: otp.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('auth.valOtpVerifyFailed'));

      setVerificationToken(data.verification_token);
      setRegStep(3);
      setSuccessMessage(t('auth.valOtpVerified'));
    } catch (err) {
      setErrMessage(tError(err.message, 'auth.valOtpVerifyFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  // Step 3: Complete Owner Registration
  const handleCompleteRegistration = async (e) => {
    e.preventDefault();
    resetMessages();

    if (!regName.trim() || !regShopName.trim() || !regContact.trim()) {
      setErrMessage(t('auth.valRequiredShopFields'));
      return;
    }
    if (regPassword.length < 8) {
      setErrMessage(t('auth.valPasswordMin'));
      return;
    }
    if (!/[A-Z]/.test(regPassword) || !/[a-z]/.test(regPassword) || !/\d/.test(regPassword)) {
      setErrMessage(t('auth.valPasswordComplexity'));
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrMessage(t('auth.valPasswordMismatch'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regEmail.trim().toLowerCase(),
          verification_token: verificationToken,
          name: regName.trim(),
          shop_name: regShopName.trim(),
          branch_name: regBranchName.trim() || 'Main Branch',
          contact: regContact.trim(),
          password: regPassword
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('auth.valRegistrationFailed'));

      setUser(data.user);
      navigate('/owner', { replace: true });
    } catch (err) {
      setErrMessage(tError(err.message, 'auth.valRegistrationFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10 relative overflow-hidden bg-[#030712]">
      {/* Language Switcher on Login Page */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-1 bg-slate-900/90 border border-slate-800 rounded-xl p-1">
        <Globe className="w-3.5 h-3.5 text-indigo-400 ml-1.5 mr-0.5" />
        {languages.map(l => (
          <button
            key={l.id}
            type="button"
            onClick={() => setLanguage(l.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
              language === l.id
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {l.native}
          </button>
        ))}
      </div>

      {/* Subtle Background Glow */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-md z-10">
        {/* Brand */}
        <div className="flex flex-col items-center mb-7">
          <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl mb-3 shadow-inner">
            <ShoppingBag className="w-9 h-9 text-indigo-400" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white font-outfit">
            Smart<span className="text-indigo-400">Retail</span>
          </h1>
          <p className="text-slate-400 text-sm mt-1 text-center">{t('app.tagline')}</p>
        </div>

        {/* Auth Card */}
        <div className="glass-panel rounded-2xl p-7 shadow-2xl border border-slate-800/80">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => { setMode('login'); resetMessages(); }}
              className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                mode === 'login'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {t('auth.signInTab')}
            </button>
            <button
              type="button"
              onClick={openRegistration}
              className={`py-2 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                mode === 'register'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {t('auth.registerTab')}
            </button>
          </div>

          {errMessage && (
            <div className="flex items-start gap-2.5 bg-red-500/10 border border-red-500/25 text-red-300 p-3 rounded-xl text-xs mb-5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{errMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="flex items-start gap-2.5 bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 p-3 rounded-xl text-xs mb-5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* SIGN IN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-slate-300 text-xs font-medium mb-1.5" htmlFor="identifier">
                  {t('auth.identifierLabel')}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-slate-500">
                    <UserCheck className="w-4 h-4" />
                  </span>
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    placeholder={t('auth.identifierPlaceholder')}
                    className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 pl-10 pr-4 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 text-sm"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 text-xs font-medium mb-1.5" htmlFor="password">
                  {t('auth.passwordLabel')}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-slate-500">
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder={t('auth.passwordPlaceholder')}
                    className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 pl-10 pr-10 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 text-sm"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(p => !p)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-500 hover:text-slate-300 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50 text-sm cursor-pointer"
              >
                {submitting ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>{t('auth.signInButton')}</span>
                  </>
                )}
              </button>

              <p className="text-center text-xs text-slate-400 pt-2">
                {t('auth.newOwnerPrompt')}{' '}
                <button
                  type="button"
                  onClick={openRegistration}
                  className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
                >
                  {t('auth.registerWithOtp')}
                </button>
              </p>
            </form>
          )}

          {/* OWNER REGISTRATION WITH EMAIL OTP */}
          {mode === 'register' && (
            <div>
              {/* Step Indicator */}
              <div className="flex items-center justify-between mb-5 px-1">
                {[
                  { n: 1, label: t('auth.stepEmail') },
                  { n: 2, label: t('auth.stepVerifyOtp') },
                  { n: 3, label: t('auth.stepShopSetup') }
                ].map((s, idx) => (
                  <React.Fragment key={s.n}>
                    <div className="flex items-center gap-1.5">
                      <span className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center border ${
                        regStep > s.n
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                          : regStep === s.n
                            ? 'bg-indigo-600 border-indigo-500 text-white'
                            : 'bg-slate-900 border-slate-700 text-slate-500'
                      }`}>
                        {regStep > s.n ? '✓' : s.n}
                      </span>
                      <span className={`text-[11px] font-medium ${regStep >= s.n ? 'text-slate-200' : 'text-slate-500'}`}>
                        {s.label}
                      </span>
                    </div>
                    {idx < 2 && <div className={`flex-1 h-px mx-2 ${regStep > s.n ? 'bg-emerald-500/50' : 'bg-slate-800'}`}></div>}
                  </React.Fragment>
                ))}
              </div>

              {!smtpConfigured && (
                <div className="bg-amber-500/10 border border-amber-500/25 text-amber-300 p-3 rounded-xl text-[11px] mb-4 leading-relaxed">
                  <strong>{t('auth.smtpSetupTitle')}</strong> {t('auth.smtpSetupBody')}
                </div>
              )}

              {/* STEP 1: Enter Email */}
              {regStep === 1 && (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="block text-slate-300 text-xs font-medium mb-1.5" htmlFor="register-email">
                      {t('auth.emailLabel')}
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-500">
                        <Mail className="w-4 h-4" />
                      </span>
                      <input
                        id="register-email"
                        name="new_owner_email"
                        type="email"
                        autoComplete="off"
                        required
                        placeholder={t('auth.emailPlaceholder')}
                        className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 pl-10 pr-4 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 text-sm"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        disabled={submitting}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      {t('auth.emailHint')}
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <Mail className="w-4 h-4" />
                        <span>{t('auth.sendOtp')}</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 2: Verify OTP */}
              {regStep === 2 && (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400 bg-slate-900/70 px-3 py-2 rounded-lg border border-slate-800">
                    <span className="truncate">{regEmail}</span>
                    <button
                      type="button"
                      onClick={() => { setRegStep(1); resetMessages(); }}
                      className="text-indigo-400 hover:text-indigo-300 font-medium ml-2 shrink-0 flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3 h-3" /> {t('auth.changeEmail')}
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-slate-300 text-xs font-medium">{t('auth.enterOtpLabel')}</label>
                      {otpExpiryTimer > 0 && (
                        <span className="text-[11px] text-amber-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {t('auth.expiresIn', { time: formatSeconds(otpExpiryTimer) })}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-500">
                        <KeyRound className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="000000"
                        className="w-full bg-slate-900 border border-slate-700/70 rounded-xl py-2.5 pl-10 pr-4 text-white text-center tracking-[0.5em] font-mono text-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        disabled={submitting}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || otp.length !== 6}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>{t('auth.verifyOtp')}</span>
                      </>
                    )}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      disabled={resendTimer > 0 || submitting}
                      onClick={handleSendOtp}
                      className="text-xs text-indigo-400 hover:text-indigo-300 disabled:text-slate-500 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {resendTimer > 0 ? t('auth.resendOtpIn', { seconds: resendTimer }) : t('auth.resendOtp')}
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 3: Owner & Shop Details + Password */}
              {regStep === 3 && (
                <form onSubmit={handleCompleteRegistration} className="space-y-3.5">
                  <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-lg">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t('auth.verifiedLabel')} <strong>{regEmail}</strong></span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.ownerNameLabel')}</label>
                      <div className="relative">
                        <User className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                        <input
                          type="text" required placeholder={t('auth.ownerNamePlaceholder')}
                          className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 pl-8 pr-3 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          value={regName} onChange={(e) => setRegName(e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.contactLabel')}</label>
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                        <input
                          type="tel" required placeholder={t('auth.contactPlaceholder')}
                          className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 pl-8 pr-3 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          value={regContact} onChange={(e) => setRegContact(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.shopNameLabel')}</label>
                      <div className="relative">
                        <Store className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                        <input
                          type="text" required placeholder={t('auth.shopNamePlaceholder')}
                          className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 pl-8 pr-3 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          value={regShopName} onChange={(e) => setRegShopName(e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.mainBranchLabel')}</label>
                      <input
                        type="text" placeholder={t('auth.mainBranchPlaceholder')}
                        className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 px-3 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        value={regBranchName} onChange={(e) => setRegBranchName(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.createPasswordLabel')}</label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                      <input
                        type={showRegPassword ? 'text' : 'password'} required
                        placeholder={t('auth.createPasswordPlaceholder')}
                        className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 pl-8 pr-9 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        value={regPassword} onChange={(e) => setRegPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword(p => !p)}
                        className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-300 cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 text-[11px] font-medium mb-1">{t('auth.confirmPasswordLabel')}</label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
                      <input
                        type={showRegPassword ? 'text' : 'password'} required
                        placeholder={t('auth.confirmPasswordPlaceholder')}
                        className="w-full bg-slate-900 border border-slate-700/70 rounded-lg py-2 pl-8 pr-3 text-white text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        value={regConfirmPassword} onChange={(e) => setRegConfirmPassword(e.target.value)}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer mt-1"
                  >
                    {submitting ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{t('auth.createAccountButton')}</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-500 mt-5">
          {t('app.timezoneNote')}
        </p>
      </div>
    </div>
  );
};

export default Login;
