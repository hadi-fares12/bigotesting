import React from 'react';
import { CheckCircle2, AlertCircle, Radio, Lock, RefreshCw, LogOut, Terminal, Trash2 } from 'lucide-react';
import { BigoAccount, LiveRoom, WalletBalance, SystemHealthReport } from '../types';

export interface DashboardOverviewProps {
  accounts: BigoAccount[];
  connectedAccounts: BigoAccount[];
  balances: WalletBalance[];
  liveRooms: LiveRoom[];
  wsConnectedRooms: LiveRoom[];
  currentActiveAccount: BigoAccount | null;
  activeDiamondBal: WalletBalance | undefined;
  activeStudioBeanBal: WalletBalance | undefined;
  systemHealth: any;
  handleReconnectAccount: (id: string) => void;
  handleDisconnectAccount: (id: string) => void;
  handleViewDiagnostics: (accountId: string) => void;
  handleDeleteAccount: (id: string) => void;
  renderV5Badge: (status?: string | null) => React.ReactNode;
}

export default function DashboardOverview(props: DashboardOverviewProps) {
  const {
    accounts,
    connectedAccounts,
    balances,
    liveRooms,
    wsConnectedRooms,
    currentActiveAccount,
    activeDiamondBal,
    activeStudioBeanBal,
    systemHealth,
    handleReconnectAccount,
    handleDisconnectAccount,
    handleViewDiagnostics,
    handleDeleteAccount,
    renderV5Badge
  } = props;

  return (
            <div className="space-y-6">
              {/* Top KPI Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="ds-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Authenticated Accounts</span>
                    {renderV5Badge(connectedAccounts.length > 0 ? (connectedAccounts.some(a => a.lbsAuthenticated || a.authState === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LBS_AUTHENTICATED') ? 'LBS_AUTHENTICATED' : 'LIVE_VERIFIED') : 'AUTHORIZATION_REQUIRED')}
                  </div>
                  <div className="text-2xl font-bold text-ink">
                    {connectedAccounts.length} / {accounts.length}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    Source: {connectedAccounts.some(a => a.lbsAuthenticated || a.authState === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LBS_AUTHENTICATED') ? '164.90.64.227:14061 (PCS_LoginLbsRes URI 512513)' : 'ta.bigo.tv/.../usercenter/getUserInfo'}
                  </p>
                </div>

                <div className="ds-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Spendable Diamonds</span>
                    {renderV5Badge(activeDiamondBal?.externalStatus || (typeof currentActiveAccount?.diamonds === 'number' ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED'))}
                  </div>
                  <div className="text-xl font-bold text-indigo-300 font-mono">
                    {activeDiamondBal?.displayValue || (typeof currentActiveAccount?.diamonds === 'number' ? `${currentActiveAccount.diamonds} DIAMONDS` : 'REAL WALLET BALANCE UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    {currentActiveAccount?.displayName || 'Active Account'} (data.balance)
                  </p>
                </div>

                <div className="ds-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Public Studio Beans</span>
                    {renderV5Badge(activeStudioBeanBal?.externalStatus || (currentActiveAccount?.publicStudioBeans !== undefined && currentActiveAccount?.publicStudioBeans !== null ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE'))}
                  </div>
                  <div className="text-xl font-bold text-amber-300 font-mono">
                    {activeStudioBeanBal?.displayValue || currentActiveAccount?.publicStudioBeansDisplay || (currentActiveAccount?.publicStudioBeans !== undefined && currentActiveAccount?.publicStudioBeans !== null ? `${currentActiveAccount.publicStudioBeans} Beans` : 'DATA UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    {currentActiveAccount?.displayName || 'Active Account'} (OUserCenter/getUserInfoStudio)
                  </p>
                </div>

                <div className="ds-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Verified LIVE Rooms</span>
                    {renderV5Badge(liveRooms.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                  </div>
                  <div className="text-2xl font-bold text-ink">
                    {liveRooms.length} LIVE ({wsConnectedRooms.length} WS Linked)
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    Source: OInterfaceWeb/vedioList/11 &amp; wss.bigolive.tv
                  </p>
                </div>
              </div>

              {/* Verified Account & Currency Separation Audit Panel */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink">Verified Account &amp; Currency Provenance Summary</h3>
                    <p className="text-xs text-slate-400">
                      Strict separation of authenticated spendable Diamonds (`usercenter/getUserInfo`) and public Studio Beans (`OUserCenter/getUserInfoStudio`).
                    </p>
                  </div>
                  {renderV5Badge(connectedAccounts.length > 0 ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED')}
                </div>

                {accounts.length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-950 border border-slate-800 text-center text-sm text-slate-400">
                    No BIGO accounts linked. Go to the <strong>Accounts</strong> tab to authenticate via official BIGO phone login.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {accounts.map(acc => {
                      const dBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.currency === 'DIAMONDS' && !b.id.includes('STUDIO'));
                      const bBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.currency === 'BEANS' && !b.id.includes('STUDIO'));
                      const sBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.id.includes('STUDIO'));
                      return (
                        <div key={acc.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <img
                                src={acc.avatarUrl}
                                alt={acc.displayName}
                                className="w-11 h-11 rounded-full object-cover border border-slate-700"
                              />
                              <div>
                                <div className="font-bold text-ink flex items-center gap-2">
                                  <span>{acc.displayName}</span>
                                  {acc.level ? (
                                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono">
                                      Lv.{acc.level}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-xs font-mono">
                                  {acc.isIdentityVerified ? (
                                    <span className="text-emerald-400 flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                      Verified BIGO ID: @{acc.serverVerifiedBigoId} {acc.uid ? `(UID: ${acc.uid})` : ''}
                                    </span>
                                  ) : (
                                    <span className="text-amber-400 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-amber-400" />
                                      Provisional Identity: {acc.claimedBigoId ? `@${acc.claimedBigoId} (Unverified)` : `Unverified (${acc.phoneNumberMasked || acc.id})`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              {Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                    LBS Auth: ACCEPTED (UID {acc.serverVerifiedBigoId || acc.uid || acc.bigoId})
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700" title="Linkd IM gateway session awaiting connection">
                                    <Radio className="w-2.5 h-2.5 text-slate-400" />
                                    Linkd IM: LBS ASSIGNED (4 Clusters)
                                  </span>
                                </>
                              ) : (acc.userCenterAuthenticated && acc.connectionStatus === 'CONNECTED') ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                    Web UserCenter: AUTHENTICATED
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/20" title="Linkd RPC demands hardware TEE attestation (libanti.so)">
                                    <Lock className="w-2.5 h-2.5 text-amber-400" />
                                    Mobile Linkd: ATTESTATION REQUIRED
                                  </span>
                                </>
                              ) : (
                                renderV5Badge(acc.connectionStatus || acc.externalStatus)
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                              <div className="text-[11px] text-slate-400 flex items-center justify-between">
                                <span>Spendable Diamonds</span>
                                <span className="text-indigo-400 font-mono">AUTH WALLET</span>
                              </div>
                              <div className="text-base font-bold text-indigo-300 font-mono mt-1">
                                {dBal?.displayValue || (typeof acc.diamonds === 'number' ? `${acc.diamonds} DIAMONDS` : 'REAL WALLET BALANCE UNAVAILABLE')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-1 truncate">
                                Source: {dBal?.verificationSource || (typeof acc.diamonds === 'number' ? 'UserCenter (data.balance)' : 'Requires Authentication')}
                              </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                              <div className="text-[11px] text-slate-400 flex items-center justify-between">
                                <span>Studio Profile Beans</span>
                                <span className="text-amber-400 font-mono">PUBLIC STUDIO</span>
                              </div>
                              <div className="text-base font-bold text-amber-300 font-mono mt-1">
                                {sBal?.displayValue || acc.publicStudioBeansDisplay || (acc.publicStudioBeans !== undefined && acc.publicStudioBeans !== null ? `${acc.publicStudioBeans} Studio Beans` : 'DATA UNAVAILABLE')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-1 truncate">
                                Source: {sBal?.verificationSource || 'OUserCenter/getUserInfoStudio (data.bean)'}
                              </div>
                            </div>
                          </div>

                          <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between pt-1">
                            <span>Verified At: {acc.lastVerifiedAt ? new Date(acc.lastVerifiedAt).toLocaleString() : 'Not Verified'}</span>
                            <span>Session Expires: {acc.sessionExpiresAt ? new Date(acc.sessionExpiresAt).toLocaleDateString() : 'No Active Session'}</span>
                          </div>

                          <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 text-xs space-y-1.5 font-mono">
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Authentication Type:</span>
                              <span className="text-teal-300 font-semibold">{acc.authType || (acc.source === 'PHONE_BROWSER_LOGIN' ? 'WEB_ONLY' : 'MOBILE')}</span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>LBS Auth (URI 512513):</span>
                              <span className={Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? 'text-emerald-400' : (acc.authState === 'SERVER_REJECTED' ? 'text-rose-400' : 'text-amber-400')}>
                                {Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED')
                                  ? `ACCEPTED (UID: ${acc.serverVerifiedBigoId || acc.bigoId})`
                                  : (acc.authState === 'SERVER_REJECTED' ? 'SERVER REJECTED (401)' : 'NOT AUTHENTICATED')}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Linkd Gateway (URI 513047):</span>
                              <span className={Boolean(acc.linkdAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? 'text-indigo-400' : 'text-slate-400'}>
                                {Boolean(acc.linkdAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED')
                                  ? 'AUTHENTICATED'
                                  : (acc.linkdGatewayStatus || (acc.lbsAuthenticated ? 'NOT CONNECTED (LBS Assigned)' : 'NOT ESTABLISHED'))}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Lottery Directory (URI 479983):</span>
                              <span className={
                                acc.directoryLifecycleStatus === 'DIRECTORY_AVAILABLE' ? 'text-purple-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_PARTIAL' ? 'text-amber-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_PARSE_FAILED' ? 'text-rose-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_EMPTY_CONFIRMED' ? 'text-teal-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_UNVERIFIED' ? 'text-slate-400' :
                                (acc.lotteryDirectoryAuthorized ? 'text-purple-400' : 'text-slate-400')
                              }>
                                {acc.directoryLifecycleStatus === 'DIRECTORY_AVAILABLE'
                                  ? 'AVAILABLE'
                                  : (acc.directoryLifecycleStatus === 'DIRECTORY_PARTIAL'
                                      ? 'PARTIAL COVERAGE'
                                      : (acc.directoryLifecycleStatus === 'DIRECTORY_PARSE_FAILED'
                                          ? 'PARSE FAILED'
                                          : (acc.directoryLifecycleStatus === 'DIRECTORY_EMPTY_CONFIRMED'
                                              ? 'EMPTY CONFIRMED'
                                              : (acc.directoryLifecycleStatus === 'DIRECTORY_UNVERIFIED'
                                                  ? 'UNVERIFIED'
                                                  : (acc.lotteryDirectoryAuthorized ? 'AUTHORIZED' : 'UPSTREAM LINKD AUTH REQUIRED')))))}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Draw Participation (URI 336879):</span>
                              <span className={
                                (acc.participationAuthorized && acc.drawParticipationStatus === 'PARTICIPATION_CONFIRMED')
                                  ? 'text-emerald-400'
                                  : (acc.drawParticipationStatus === 'PARTICIPATION_REQUESTED' || acc.drawParticipationStatus === 'AWAITING_SERVER_CONFIRMATION'
                                      ? 'text-amber-400'
                                      : (acc.drawParticipationStatus === 'PARTICIPATION_NOT_REQUESTED' ? 'text-sky-400' : 'text-slate-400'))
                              }>
                                {(acc.participationAuthorized && acc.drawParticipationStatus === 'PARTICIPATION_CONFIRMED')
                                  ? 'CONFIRMED'
                                  : (acc.drawParticipationStatus === 'PARTICIPATION_NOT_REQUESTED'
                                      ? 'NOT REQUESTED'
                                      : (acc.drawParticipationStatus || 'NOT AUTHORIZED'))}
                              </span>
                            </div>
                          </div>

                          {acc.notes && (
                            <div className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
                              <span className="font-semibold">Notice:</span> {acc.notes}
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60">
                            <button
                              onClick={() => handleReconnectAccount(acc.id)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 transition-colors"
                              title="Reconnect mobile session"
                            >
                              <RefreshCw className="w-3 h-3 text-slate-400" />
                              Reconnect
                            </button>
                            <button
                              onClick={() => handleDisconnectAccount(acc.id)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 transition-colors"
                              title="Disconnect session"
                            >
                              <LogOut className="w-3 h-3 text-amber-400" />
                              Disconnect
                            </button>
                            <button
                              onClick={() => handleViewDiagnostics(acc.id)}
                              className="px-2.5 py-1 rounded bg-indigo-950/40 hover:bg-indigo-900/50 text-indigo-300 text-xs font-medium flex items-center gap-1 border border-indigo-800/40 transition-colors"
                              title="View sanitized authentication stage diagnostics"
                            >
                              <Terminal className="w-3 h-3 text-indigo-400" />
                              Diagnostics
                            </button>
                            <button
                              onClick={() => handleDeleteAccount(acc.id)}
                              className="ml-auto px-2.5 py-1 rounded bg-red-950/40 hover:bg-red-900/50 text-red-300 text-xs font-medium flex items-center gap-1 border border-red-800/40 transition-colors"
                              title="Remove account permanently"
                            >
                              <Trash2 className="w-3 h-3 text-red-400" />
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>



              {/* Upstream Integration Matrix Overview */}
              <div className="ds-card p-6 space-y-4">
                <h3 className="text-base font-bold text-ink">Upstream BIGO Service Verification Matrix</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {systemHealth && Object.entries(systemHealth.services as Record<string, any>).map(([key, svc]) => (
                    <div key={key} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200">{svc.name}</span>
                        {renderV5Badge(svc.externalStatus || svc.status)}
                      </div>
                      <p className="text-xs text-slate-400">{svc.details}</p>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between pt-1 border-t border-slate-900">
                        <span className="truncate max-w-[190px]">{svc.source || 'No external source'}</span>
                        <span>{svc.lastCheckedAt ? new Date(svc.lastCheckedAt).toLocaleTimeString() : 'N/A'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

  );
}
