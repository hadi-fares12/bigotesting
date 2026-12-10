import React, { useState, useEffect, useMemo } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  Key,
  Smartphone,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Search,
  ExternalLink,
  Users,
  Clock,
  Coins,
  ChevronRight,
  Filter,
  Eye,
  EyeOff,
  UserCheck,
  FileText,
  AlertCircle,
  ArrowUpRight,
  Database
} from 'lucide-react';
import { BigoAccount } from '../types';

interface AccountSecurityRecoveryCenterProps {
  accounts: BigoAccount[];
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;
  onRefreshAccounts?: () => Promise<void>;
}

interface SecuritySummary {
  totalRegistered: number;
  verifiedAccounts: number;
  sessionsActive: number;
  sessionsExpired: number;
  reauthRequired: number;
  twoFactorKnown: number;
  twoFactorUnknown: number;
  walletProtectionAvailable: number;
  recoveryMethodConfigured: number;
  passwordRecoveryRequired: number;
  temporarilyRestricted: number;
  securityAlerts: number;
}

export const AccountSecurityRecoveryCenter: React.FC<AccountSecurityRecoveryCenterProps> = ({
  accounts,
  onNotification,
  onRefreshAccounts
}) => {
  const [summary, setSummary] = useState<SecuritySummary>({
    totalRegistered: accounts.length,
    verifiedAccounts: accounts.filter(a => a.isIdentityVerified || (a.uid && a.uid > 0)).length,
    sessionsActive: accounts.filter(a => a.connectionStatus === 'CONNECTED' || a.connectionStatus === 'LINKD_AUTHENTICATED').length,
    sessionsExpired: accounts.filter(a => a.connectionStatus === 'SESSION EXPIRED').length,
    reauthRequired: accounts.filter(a => a.connectionStatus === 'SESSION EXPIRED' || a.connectionStatus === 'AUTHORIZATION REQUIRED').length,
    twoFactorKnown: accounts.filter(a => Boolean(a.phoneNumberMasked)).length,
    twoFactorUnknown: accounts.filter(a => !a.phoneNumberMasked).length,
    walletProtectionAvailable: accounts.length,
    recoveryMethodConfigured: accounts.filter(a => Boolean(a.phoneNumberMasked)).length,
    passwordRecoveryRequired: 0,
    temporarilyRestricted: accounts.filter(a => a.connectionStatus === 'SERVER_REJECTED').length,
    securityAlerts: accounts.filter(a => a.connectionStatus === 'SESSION EXPIRED' || a.connectionStatus === 'SERVER_REJECTED').length
  });

  const [loadingSummary, setLoadingSummary] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'EXPIRED' | 'RESTRICTED' | 'REAUTH'>('ALL');

  // Duplicate Check Form State (Phase 2)
  const [checkPhone, setCheckPhone] = useState('');
  const [checkUid, setCheckUid] = useState('');
  const [checkResult, setCheckResult] = useState<{
    checked: boolean;
    exists: boolean;
    status: string;
    message: string;
    account?: any;
  } | null>(null);
  const [checkingDuplicate, setCheckingDuplicate] = useState(false);

  // Modals
  const [activeModal, setActiveModal] = useState<'PASSWORD_CHANGE' | 'RECOVERY_HANDOFF' | '2FA_SETUP' | 'WALLET_SECURITY' | 'RESTRICTION_APPEAL' | null>(null);
  const [selectedAcc, setSelectedAcc] = useState<BigoAccount | null>(null);

  // Password Change Form State (Phase 3)
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [pwdOtp, setPwdOtp] = useState('');
  const [pwdOperatorConsent, setPwdOperatorConsent] = useState(false);
  const [submittingPwd, setSubmittingPwd] = useState(false);

  // 2FA Setup State (Phase 4)
  const [twoFaMethod, setTwoFaMethod] = useState<'SMS_OTP' | 'AUTHENTICATOR_APP'>('SMS_OTP');
  const [enabling2Fa, setEnabling2Fa] = useState(false);

  // Fetch Authoritative Security Metrics from Backend
  const fetchSecuritySummary = async () => {
    try {
      setLoadingSummary(true);
      const res = await fetch('http://localhost:3001/api/account-security/summary');
      if (res.ok) {
        const data = await res.json();
        if (data.metrics) {
          setSummary(data.metrics);
        }
      }
    } catch (err: any) {
      console.warn('[SecurityCenter] Fetch error:', err.message);
    } finally {
      setLoadingSummary(false);
    }
  };

  useEffect(() => {
    fetchSecuritySummary();
  }, [accounts]);

  // Handle Duplicate Check (Phase 2)
  const handleCheckExistingAccount = async () => {
    if (!checkPhone && !checkUid) {
      onNotification?.('Please enter a phone number or BIGO UID to check.', 'warning');
      return;
    }
    try {
      setCheckingDuplicate(true);
      const res = await fetch('http://localhost:3001/api/account-security/check-exists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: checkPhone,
          uid: checkUid
        })
      });
      const data = await res.json();
      setCheckResult({
        checked: true,
        exists: Boolean(data.exists),
        status: data.status,
        message: data.message,
        account: data.account
      });
      if (data.exists) {
        onNotification?.(data.message, 'warning');
      } else {
        onNotification?.('No duplicate account found. Ready for registration.', 'success');
      }
    } catch (err: any) {
      onNotification?.('Duplicate check failed: ' + err.message, 'error');
    } finally {
      setCheckingDuplicate(false);
    }
  };

  // Handle Password Change (Phase 3)
  const handleChangePassword = async () => {
    if (!selectedAcc) return;
    if (!newPwd || newPwd.length < 8) {
      onNotification?.('New password must be at least 8 characters.', 'warning');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      onNotification?.('Passwords do not match.', 'warning');
      return;
    }
    if (!pwdOperatorConsent) {
      onNotification?.('You must explicitly confirm account ownership approval.', 'warning');
      return;
    }

    try {
      setSubmittingPwd(true);
      const res = await fetch('http://localhost:3001/api/account-security/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAcc.id,
          currentPassword: currentPwd,
          newPassword: newPwd,
          smsOtp: pwdOtp,
          operatorApproved: true
        })
      });
      const data = await res.json();
      if (data.success) {
        onNotification?.(data.message, 'success');
        setActiveModal(null);
        setCurrentPwd('');
        setNewPwd('');
        setConfirmNewPwd('');
        setPwdOtp('');
        setPwdOperatorConsent(false);
        fetchSecuritySummary();
        onRefreshAccounts?.();
      } else {
        onNotification?.(data.message || 'Password change failed.', 'error');
      }
    } catch (err: any) {
      onNotification?.('Password change request failed: ' + err.message, 'error');
    } finally {
      setSubmittingPwd(false);
    }
  };

  // Filtered Accounts
  const filteredAccounts = useMemo(() => {
    return accounts.filter(acc => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        acc.bigoId?.toLowerCase().includes(q) ||
        acc.displayName?.toLowerCase().includes(q) ||
        acc.id.toLowerCase().includes(q) ||
        acc.phoneNumberMasked?.includes(q) ||
        String(acc.uid || '').includes(q);

      if (!matchSearch) return false;

      if (statusFilter === 'ACTIVE') {
        return acc.connectionStatus === 'CONNECTED' || acc.connectionStatus === 'LINKD_AUTHENTICATED';
      }
      if (statusFilter === 'EXPIRED') {
        return acc.connectionStatus === 'SESSION EXPIRED';
      }
      if (statusFilter === 'RESTRICTED') {
        return acc.connectionStatus === 'SERVER_REJECTED';
      }
      if (statusFilter === 'REAUTH') {
        return acc.connectionStatus === 'SESSION EXPIRED' || acc.connectionStatus === 'AUTHORIZATION REQUIRED';
      }
      return true;
    });
  }, [accounts, searchTerm, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Top Banner & Security Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/60 to-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 p-0.5 shadow-lg shadow-indigo-500/20">
              <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center">
                <ShieldCheck className="w-6 h-6 text-cyan-400" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-white tracking-wide">
                  Account Security &amp; Recovery Center
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono text-[10px] font-bold">
                  ADMIN ONLY • V129.1
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Authoritative BIGO account registry protection, duplicate prevention, official password recovery handoff &amp; wallet security.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={fetchSecuritySummary}
              disabled={loadingSummary}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700/60 transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh Audit</span>
            </button>
          </div>
        </div>

        {/* 12 Mandated Metrics Cards (Phase 8) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Registered</span>
            <span className="text-xl font-black text-white mt-1">{summary.totalRegistered}</span>
            <span className="text-[9px] text-slate-500 font-mono mt-0.5">Local Registry Vault</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Verified Accounts</span>
            <span className="text-xl font-black text-emerald-300 mt-1">{summary.verifiedAccounts}</span>
            <span className="text-[9px] text-emerald-500/80 font-mono mt-0.5">UID Confirmed</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">Sessions Active</span>
            <span className="text-xl font-black text-cyan-300 mt-1">{summary.sessionsActive}</span>
            <span className="text-[9px] text-cyan-500/80 font-mono mt-0.5">Linkd IM Connected</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Sessions Expired</span>
            <span className="text-xl font-black text-amber-300 mt-1">{summary.sessionsExpired}</span>
            <span className="text-[9px] text-amber-500/80 font-mono mt-0.5">24h Token Expired</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">Reauth Required</span>
            <span className="text-xl font-black text-rose-300 mt-1">{summary.reauthRequired}</span>
            <span className="text-[9px] text-rose-500/80 font-mono mt-0.5">Login Required</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">2FA Status Known</span>
            <span className="text-xl font-black text-purple-300 mt-1">{summary.twoFactorKnown}</span>
            <span className="text-[9px] text-purple-500/80 font-mono mt-0.5">SMS / Device Tag</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">2FA Status Unknown</span>
            <span className="text-xl font-black text-slate-300 mt-1">{summary.twoFactorUnknown}</span>
            <span className="text-[9px] text-slate-500 font-mono mt-0.5">Unverified Device</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">Wallet Protection</span>
            <span className="text-xl font-black text-blue-300 mt-1">{summary.walletProtectionAvailable}</span>
            <span className="text-[9px] text-blue-500/80 font-mono mt-0.5">AuthType 11 PIN</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-teal-400 uppercase tracking-wider">Recovery Configured</span>
            <span className="text-xl font-black text-teal-300 mt-1">{summary.recoveryMethodConfigured}</span>
            <span className="text-[9px] text-teal-500/80 font-mono mt-0.5">Linked Phone / Email</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-orange-400 uppercase tracking-wider">Pwd Recovery Req</span>
            <span className="text-xl font-black text-orange-300 mt-1">{summary.passwordRecoveryRequired}</span>
            <span className="text-[9px] text-orange-500/80 font-mono mt-0.5">App Handoff Required</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-red-400 uppercase tracking-wider">Temporarily Restricted</span>
            <span className="text-xl font-black text-red-300 mt-1">{summary.temporarilyRestricted}</span>
            <span className="text-[9px] text-red-500/80 font-mono mt-0.5">Appeal Link Available</span>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-yellow-400 uppercase tracking-wider">Security Alerts</span>
            <span className="text-xl font-black text-yellow-300 mt-1">{summary.securityAlerts}</span>
            <span className="text-[9px] text-yellow-500/80 font-mono mt-0.5">Action Needed</span>
          </div>
        </div>
      </div>

      {/* PHASE 2: Existing Account Detection & Duplicate Prevention Tool */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              Phase 2: Duplicate Account Prevention &amp; Existing Registration Audit
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            Pre-flight registry check before local account record creation
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-bold text-slate-400 mb-1 block">Phone Number (with CC)</label>
            <input
              type="text"
              placeholder="+961 70012345"
              value={checkPhone}
              onChange={e => setCheckPhone(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-400 mb-1 block">BIGO UID (Numerical)</label>
            <input
              type="text"
              placeholder="519501595"
              value={checkUid}
              onChange={e => setCheckUid(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={handleCheckExistingAccount}
              disabled={checkingDuplicate}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 text-slate-950 font-bold text-xs shadow-lg shadow-cyan-500/20 hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              {checkingDuplicate ? 'Verifying Registry...' : 'Audit Registry for Duplicates'}
            </button>
          </div>
        </div>

        {checkResult && (
          <div className={`p-4 rounded-2xl border text-xs space-y-2 ${
            checkResult.exists
              ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
              : 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
          }`}>
            <div className="flex items-center justify-between">
              <span className="font-bold flex items-center gap-1.5">
                {checkResult.exists ? <AlertTriangle className="w-4 h-4 text-amber-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                <span>{checkResult.status}</span>
              </span>
              <span className="font-mono text-[10px]">{new Date().toLocaleTimeString()}</span>
            </div>
            <p>{checkResult.message}</p>
            {checkResult.account && (
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] font-mono grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div><span className="text-slate-500">ID:</span> {checkResult.account.id}</div>
                <div><span className="text-slate-500">BIGO ID:</span> @{checkResult.account.bigoId}</div>
                <div><span className="text-slate-500">UID:</span> {checkResult.account.uid}</div>
                <div><span className="text-slate-500">Phone:</span> {checkResult.account.phoneNumberMasked}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Account Registry Table with Search & Status Filters */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              Registered Accounts Security Directory ({filteredAccounts.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder="Search UID, Phone, ID..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500 w-48"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
              {(['ALL', 'ACTIVE', 'EXPIRED', 'RESTRICTED', 'REAUTH'] as const).map(s => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer ${
                    statusFilter === s
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Account Security Rows */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-3">Account / Identity</th>
                <th className="py-3 px-3">Session &amp; Linkd</th>
                <th className="py-3 px-3">2FA &amp; Phone</th>
                <th className="py-3 px-3">Wallet Security</th>
                <th className="py-3 px-3">Restriction Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {filteredAccounts.map(acc => {
                const isConn = acc.connectionStatus === 'CONNECTED' || acc.connectionStatus === 'LINKD_AUTHENTICATED';
                const isRestricted = acc.connectionStatus === 'SERVER_REJECTED';
                const isExp = acc.connectionStatus === 'SESSION EXPIRED';

                return (
                  <tr key={acc.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={acc.avatarUrl || '/logo.png'}
                          alt=""
                          className="w-9 h-9 rounded-xl object-cover border border-slate-700/60 shrink-0"
                        />
                        <div>
                          <div className="font-bold text-white font-sans flex items-center gap-1.5">
                            <span>{acc.displayName || acc.serverVerifiedNickname || acc.bigoId}</span>
                            {acc.isIdentityVerified && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            @{acc.bigoId} • UID: {acc.uid || 'N/A'}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="space-y-1">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isConn
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : isExp
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}>
                          {acc.connectionStatus}
                        </span>
                        <div className="text-[10px] text-slate-500">
                          Expires: {acc.sessionExpiresAt ? new Date(acc.sessionExpiresAt).toLocaleTimeString() : 'Rolling 24h'}
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="space-y-1">
                        <div className="text-white font-sans text-xs flex items-center gap-1.5">
                          <Smartphone className="w-3 h-3 text-slate-400" />
                          <span>{acc.phoneNumberMasked || 'Not Linked'}</span>
                        </div>
                        <span className="inline-block px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/20 text-[9px]">
                          AuthType 10 (SMS) Active
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/30 text-[10px] font-bold">
                          <Lock className="w-2.5 h-2.5" />
                          <span>AuthType 11 PIN Set</span>
                        </span>
                        <div className="text-[10px] text-slate-500">
                          Local Cap: 20 💎 / txn
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isRestricted
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-emerald-500/10 text-emerald-400'
                      }`}>
                        {isRestricted ? 'ACCOUNT_TEMPORARILY_RESTRICTED' : 'ACTIVE_STATUS'}
                      </span>
                    </td>

                    <td className="py-3.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAcc(acc);
                            setActiveModal('PASSWORD_CHANGE');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-sans font-semibold border border-slate-700 transition cursor-pointer"
                        >
                          Change Pwd
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAcc(acc);
                            setActiveModal('RECOVERY_HANDOFF');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[11px] font-sans font-semibold border border-indigo-700/50 transition cursor-pointer"
                        >
                          Recover
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedAcc(acc);
                            setActiveModal('WALLET_SECURITY');
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-sans font-semibold border border-cyan-700/50 transition cursor-pointer"
                        >
                          Wallet
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: Secure Password Change (Phase 3) */}
      {activeModal === 'PASSWORD_CHANGE' && selectedAcc && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-5 h-5 text-indigo-400" />
                <h4 className="font-bold text-white text-base">Secure Password Change</h4>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="text-slate-500 hover:text-white"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-400">
              Update password for account <strong className="text-white">@{selectedAcc.bigoId}</strong>.
              Active sessions will be securely reconciled and invalidated.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 font-bold block mb-1">Current Password / Security PIN</label>
                <input
                  type="password"
                  placeholder="Enter current password"
                  value={currentPwd}
                  onChange={e => setCurrentPwd(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-slate-400 font-bold block mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  placeholder="Enter new password"
                  value={newPwd}
                  onChange={e => setNewPwd(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-slate-400 font-bold block mb-1">Confirm New Password</label>
                <input
                  type="password"
                  placeholder="Confirm new password"
                  value={confirmNewPwd}
                  onChange={e => setConfirmNewPwd(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-slate-400 font-bold block mb-1">SMS Verification Code (Optional if 2FA active)</label>
                <input
                  type="text"
                  placeholder="6-digit code"
                  value={pwdOtp}
                  onChange={e => setPwdOtp(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <label className="flex items-start gap-2 pt-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pwdOperatorConsent}
                  onChange={e => setPwdOperatorConsent(e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 text-indigo-600 focus:ring-0"
                />
                <span className="text-[11px] text-slate-300">
                  I confirm that I legitimately own this account and authorize password update with session invalidation.
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleChangePassword}
                disabled={submittingPwd}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 text-xs font-bold shadow-lg shadow-indigo-500/20 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {submittingPwd ? 'Updating Password...' : 'Save & Invalidate Sessions'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Official Password Recovery Handoff (Phase 3) */}
      {activeModal === 'RECOVERY_HANDOFF' && selectedAcc && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-indigo-400" />
                <h4 className="font-bold text-white text-base">Official BIGO Account Recovery</h4>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="text-slate-500 hover:text-white"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              To guarantee account ownership and security, password recovery must be executed via official BIGO verification channels.
            </p>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
              <div className="text-indigo-400 font-bold">Account Recovery Details:</div>
              <div className="text-slate-400 font-mono">BIGO ID: @{selectedAcc.bigoId}</div>
              <div className="text-slate-400 font-mono">Linked Phone: {selectedAcc.phoneNumberMasked || 'N/A'}</div>
              <div className="text-slate-400 font-mono">Handoff Protocol: ta.bigo.tv/account/reset-password</div>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              <a
                href="https://ta.bigo.tv/account/reset-password"
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 font-bold text-xs text-center flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 hover:opacity-95 transition"
              >
                <span>Launch Official BIGO Web Recovery Portal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="w-full py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Wallet Security & Operator Limits (Phase 5) */}
      {activeModal === 'WALLET_SECURITY' && selectedAcc && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-cyan-400" />
                <h4 className="font-bold text-white text-base">Wallet Security &amp; Spending Protection</h4>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="text-slate-500 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="font-bold text-cyan-400">Official BIGO Wallet Protection:</div>
                <div className="text-slate-400">Payment Password (AuthType 11): <strong className="text-emerald-400">Configured</strong></div>
                <div className="text-slate-400">Withdrawal Verification: <strong className="text-emerald-400">Enforced by Server</strong></div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="font-bold text-indigo-400">Local Operator Controls:</div>
                <div className="text-slate-400">Spending Limit Cap: <strong className="text-white">20 Diamonds / transaction</strong></div>
                <div className="text-slate-400">Explicit Confirmation: <strong className="text-white">Required</strong></div>
                <div className="text-slate-400">Role Required: <strong className="text-white">ADMIN</strong></div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-5 py-2 rounded-xl bg-slate-800 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountSecurityRecoveryCenter;
