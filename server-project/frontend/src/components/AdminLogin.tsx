/**
 * AdminLogin.tsx — BIGOGREEDY administrator sign-in with authenticator verification
 */

import React, { useState, useEffect, useRef } from 'react';
import { Shield, Lock, Eye, EyeOff, RefreshCw, CheckCircle, AlertCircle, Smartphone, ArrowRight, XCircle, QrCode } from 'lucide-react';

interface Props {
  onSuccess: () => void;
}

type Step = 'google-signin' | 'qr-scan' | 'totp-code' | 'password';

export default function AdminLogin({ onSuccess }: Props) {
  const [step, setStep]                 = useState<Step>('google-signin');
  const [inputEmail, setInputEmail]     = useState('');
  const [selectedEmail, setEmail]       = useState('');
  const [qrBase64, setQrBase64]         = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [totpInput, setTotpInput]       = useState('');
  const [totpToken, setTotpToken]       = useState('');
  const [password, setPassword]         = useState('');
  const [showPwd, setShowPwd]           = useState(false);
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');
  const [unauthorizedMsg, setUnauthorizedMsg] = useState('');
  const [firstTimeDone, setFirstTimeDone] = useState(false);
  const [enrolmentToken, setEnrolmentToken] = useState('');
  const [showEnrolment, setShowEnrolment] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const totpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'google-signin') {
      setTimeout(() => emailInputRef.current?.focus(), 200);
    } else if (step === 'totp-code') {
      setTimeout(() => totpRef.current?.focus(), 200);
    }
  }, [step]);

  // Release 8B: a new authenticator needs the out-of-band enrolment token from the server owner
  // (or an administrator who is already signed in). A bare email is never enough.
  async function loadQrCode(emailToUse: string) {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/setup-totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: emailToUse, showQr: true, enrolmentToken: enrolmentToken.trim() })
      });
      const data = await res.json();
      if (data.qrCodeBase64) {
        setQrBase64(data.qrCodeBase64);
        setManualSecret(data.secret || '');
        setEnrolmentToken('');
        setShowEnrolment(false);
        setStep('qr-scan');
      } else {
        setError(data.error || 'Could not generate QR code.');
      }
    } catch {
      setError('Unable to fetch QR code from server.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const email = inputEmail.trim().toLowerCase();

    if (!email) {
      setError('Enter your BIGOGREEDY administrator email.');
      return;
    }

    if (!email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    setError('');
    setUnauthorizedMsg('');
    setLoading(true);

    try {
      const checkRes = await fetch('/api/admin/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const checkData = await checkRes.json().catch(() => ({}));

      // Release 8B: the server no longer says whether an email is an administrator or has an authenticator.
      // Every valid email continues to the code step; failures are reported uniformly later.
      if (!checkRes.ok || !checkData.accepted) {
        setError(checkData.error || 'Unable to continue. Please try again.');
        setLoading(false);
        return;
      }

      setEmail(email);
      setStep('totp-code');
    } catch {
      setError('Unable to reach server. Please check your network connection.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyTotp() {
    if (totpInput.length !== 6) return setError('Enter the 6-digit code from your authenticator app');
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/verify-totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: selectedEmail, code: totpInput })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Sign-in failed.');
        setLoading(false);
        return;
      }
      setTotpToken(data.totpToken);
      if (data.firstTimeSetup) setFirstTimeDone(true);
      setStep('password');
    } catch {
      setError('Network error during verification.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin() {
    if (!password) return setError('Enter your admin password');
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: selectedEmail, password, totpToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Sign-in failed.');
        setLoading(false);
        return;
      }
      // Release 8B: the session lives only in the HttpOnly admin_token cookie set by the server.
      // Nothing is kept in localStorage; remove a token left there by an older build.
      try { localStorage.removeItem('admin_token'); } catch { /* storage unavailable */ }
      setPassword('');
      setTotpToken('');
      onSuccess();
    } catch {
      setError('Network error during login.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-[#F8FAFC] flex items-center justify-center z-50 p-4">
      {/* Soft Light Pastel Mesh */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(99,102,241,0.09) 0%, transparent 45%), radial-gradient(circle at 80% 80%, rgba(14,165,233,0.09) 0%, transparent 45%)'
        }}
      />

      <div className="relative bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-200/70 w-full max-w-md mx-auto overflow-hidden">
        {/* Administrator sign-in */}
        <div className="bg-gradient-to-b from-slate-50 to-white p-7 pb-5 text-center border-b border-slate-100">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-white border border-slate-200 rounded-2xl mb-3 shadow-sm">
            <Shield className="w-7 h-7 text-slate-700" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">BIGOGREEDY admin sign-in</h1>
          <p className="text-slate-500 text-xs mt-1">Use your BIGOGREEDY admin password and authenticator code.</p>
        </div>

        <div className="p-6">
          {/* Unauthorized Rejection Error Alert */}
          {unauthorizedMsg && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-4 text-right space-y-1.5">
              <div className="flex items-center justify-end gap-2 text-red-600 font-bold text-xs">
                <span>تم رفض الوصول • حساب غير مصرح به</span>
                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
              </div>
              <p className="text-red-700 text-xs leading-relaxed" dir="rtl">
                {unauthorizedMsg}
              </p>
              {error && (
                <p className="text-red-500 text-[11px] font-mono pt-1 border-t border-red-200 text-left" dir="ltr">
                  {error}
                </p>
              )}
            </div>
          )}

          {/* General Error Notice */}
          {!unauthorizedMsg && error && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 mb-4 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: Google Account Input */}
          {step === 'google-signin' && (
            <form onSubmit={handleGoogleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Administrator email
                </label>
                <input
                  ref={emailInputRef}
                  type="email"
                  autoComplete="email"
                  value={inputEmail}
                  onChange={e => {
                    setInputEmail(e.target.value);
                    setError('');
                    setUnauthorizedMsg('');
                  }}
                  placeholder="admin@example.invalid"
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 rounded-xl px-4 py-3 text-sm outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all placeholder:text-slate-400"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Restricted to authorized administrators.
                </p>
              </div>

              <div className="pt-2 flex items-center justify-between">
                <span className="text-xs text-slate-400">2-Step Verification required</span>
                <button
                  type="submit"
                  disabled={loading || !inputEmail.trim()}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-xs px-5 py-2.5 rounded-xl transition-all shadow-sm flex items-center gap-2"
                >
                  {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Next</span>}
                  {!loading && <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </div>
            </form>
          )}

          {/* STEP 2a: Authenticator setup QR code */}
          {step === 'qr-scan' && (
            <div>
              <div className="text-center mb-4">
                <div className="inline-flex items-center justify-center w-11 h-11 bg-indigo-50 border border-indigo-100 rounded-2xl mb-2">
                  <QrCode className="w-5 h-5 text-indigo-600" />
                </div>
                <h2 className="text-slate-900 font-bold text-sm">Scan the QR code with your authenticator app</h2>
                <p className="text-slate-500 text-xs mt-1" dir="rtl">
                  افتح تطبيق المصادقة وامسح رمز الـ QR أدناه
                </p>
              </div>

              {qrBase64 ? (
                <div className="flex justify-center mb-4">
                  <div className="p-3 bg-white border-2 border-slate-200 rounded-2xl shadow-sm">
                    <img src={qrBase64} alt="Authenticator setup QR code" className="w-52 h-52 block" />
                  </div>
                </div>
              ) : (
                <div className="p-4 mb-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs text-center">
                  Loading QR code...
                </div>
              )}

              {manualSecret && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 mb-4 text-center">
                  <p className="text-slate-500 text-[11px] mb-1">Or enter this setup key manually:</p>
                  <p className="text-indigo-700 font-mono text-xs font-bold tracking-wider select-all break-all">
                    {manualSecret}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setStep('totp-code')}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl font-semibold text-xs transition-colors shadow-sm"
              >
                I Have Scanned the QR Code — Enter 6-Digit Code →
              </button>
            </div>
          )}

          {/* STEP 2b: Enter 6-digit Authenticator Code */}
          {step === 'totp-code' && (
            <div>
              <div className="text-center mb-4">
                <div className="inline-flex items-center justify-center w-11 h-11 bg-indigo-50 border border-indigo-100 rounded-2xl mb-2">
                  <Smartphone className="w-5 h-5 text-indigo-600" />
                </div>
                <h2 className="text-slate-900 font-bold text-sm">2-Step Verification</h2>
                <p className="text-slate-500 text-xs mt-1">
                  Enter the 6-digit code from <strong>your authenticator app</strong>
                </p>
              </div>

              <input
                ref={totpRef}
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpInput}
                onChange={e => {
                  setTotpInput(e.target.value.replace(/\D/g, ''));
                  setError('');
                }}
                onKeyDown={e => e.key === 'Enter' && handleVerifyTotp()}
                placeholder="000000"
                className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-center text-3xl font-mono tracking-[0.4em] rounded-xl py-3 px-4 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-slate-300 placeholder:tracking-normal placeholder:text-sm mb-4"
              />

              <button
                type="button"
                onClick={handleVerifyTotp}
                disabled={loading || totpInput.length !== 6}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white py-2.5 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Verify Code</span>
              </button>

              {!showEnrolment ? (
                <button
                  type="button"
                  onClick={() => { setShowEnrolment(true); setError(''); }}
                  disabled={loading}
                  className="w-full mt-2.5 py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>First-time authenticator setup (enrolment token required)</span>
                </button>
              ) : (
                <div className="mt-2.5 p-3 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2">
                  <p className="text-[11px] text-indigo-800">
                    Enter the one-time enrolment token you received from the server owner. Without it no authenticator can be set up.
                  </p>
                  <input
                    type="password"
                    autoComplete="off"
                    value={enrolmentToken}
                    onChange={e => { setEnrolmentToken(e.target.value); setError(''); }}
                    placeholder="Enrolment token"
                    className="w-full bg-white border border-indigo-200 text-slate-900 rounded-lg px-3 py-2 text-xs font-mono outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => loadQrCode(selectedEmail)}
                    disabled={loading || !enrolmentToken.trim()}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Show setup QR code</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setStep('google-signin');
                  setTotpInput('');
                  setError('');
                }}
                className="w-full text-slate-400 hover:text-slate-600 text-xs mt-3 transition-colors text-center"
              >
                ← Use a different account
              </button>
            </div>
          )}

          {/* STEP 3: Admin Password */}
          {step === 'password' && (
            <div>
              <div className="text-center mb-4">
                <div className="inline-flex items-center justify-center w-11 h-11 bg-emerald-50 border border-emerald-200 rounded-2xl mb-2">
                  <CheckCircle className="w-5 h-5 text-emerald-600" />
                </div>
                <h2 className="text-slate-900 font-bold text-sm">
                  {firstTimeDone ? '2FA Successfully Configured!' : 'Identity Verified'}
                </h2>
                <p className="text-slate-500 text-xs mt-1">Enter your admin password to sign in</p>
              </div>

              <div className="relative mb-4">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={e => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  placeholder="Enter admin password"
                  autoFocus
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 rounded-xl py-2.5 pl-10 pr-10 text-sm outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-slate-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd(v => !v)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="button"
                onClick={handleLogin}
                disabled={loading || !password}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white py-2.5 rounded-xl font-semibold text-xs transition-colors flex items-center justify-center gap-2 shadow-sm"
              >
                {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Shield className="w-3.5 h-3.5" />}
                <span>Sign in to Dashboard</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('google-signin');
                  setPassword('');
                  setError('');
                }}
                className="w-full text-slate-400 hover:text-slate-600 text-xs mt-3 transition-colors text-center"
              >
                ← Use a different account
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 px-6 py-3 bg-slate-50 flex items-center justify-between text-slate-500 text-[11px]">
          <span>Authenticator verification required</span>
          <span>BIGO Live Pro • HTTPS</span>
        </div>
      </div>
    </div>
  );
}
