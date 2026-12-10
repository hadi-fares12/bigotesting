import React, { useState, useEffect } from 'react';
import { Bell, Trash2, Gift, Radio, Award, Lock, AlertTriangle, CheckCircle2, Settings2, Send, Loader2 } from 'lucide-react';
import { PlatformNotification, TreasureBox } from '../types';

export interface NotificationsCenterProps {
  notifications: PlatformNotification[];
  unreadNotificationsCount: number;
  treasureBoxes: TreasureBox[];
  handleClearNotifications: () => void;
  handleMarkNotificationRead: (id: string) => void;
  handleSelectLotteryForDetails: (boxId: string) => void;
  setActiveTab: (tab: string) => void;
}

export default function NotificationsCenter(props: NotificationsCenterProps) {
  const {
    notifications,
    unreadNotificationsCount,
    treasureBoxes,
    handleClearNotifications,
    handleMarkNotificationRead,
    handleSelectLotteryForDetails,
    setActiveTab
  } = props;


  const [ntfyConfig, setNtfyConfig] = useState<any>(null);
  const [ntfySaving, setNtfySaving] = useState(false);
  const [ntfyTesting, setNtfyTesting] = useState(false);
  const [ntfyMsg, setNtfyMsg] = useState('');

  useEffect(() => {
    fetch('/api/ntfy/config')
      .then(r => r.json())
      .then(setNtfyConfig)
      .catch(() => {});
  }, []);

  const saveNtfyConfig = async () => {
    if (!ntfyConfig) return;
    setNtfySaving(true);
    try {
      // Backend only registers POST /api/ntfy/config (see backend/src/routes/api.ts);
      // there is no PUT handler for this route, so a PUT here would 404 and the
      // save would silently fail. POST also matches the convention used by every
      // other config-save endpoint in this API (e.g. /bot/config, /settings, /gifts/budget/:id).
      const r = await fetch('/api/ntfy/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ntfyConfig),
      });
      const d = await r.json();
      if (d.success) { setNtfyConfig(d.config); setNtfyMsg('✅ Saved!'); }
      else setNtfyMsg('❌ Save failed');
    } catch { setNtfyMsg('❌ Save failed'); }
    setNtfySaving(false);
    setTimeout(() => setNtfyMsg(''), 3000);
  };

  const testNtfy = async () => {
    setNtfyTesting(true);
    try {
      const r = await fetch('/api/ntfy/test', { method: 'POST' });
      const d = await r.json();
      setNtfyMsg(d.success ? '✅ Test sent!' : `❌ ${d.message}`);
    } catch { setNtfyMsg('❌ Test failed'); }
    setNtfyTesting(false);
    setTimeout(() => setNtfyMsg(''), 5000);
  };

  return (
            <div className="space-y-6">
              {/* Header Card */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-ink flex items-center gap-2">
                      <Bell className="w-5 h-5 text-indigo-400" />
                      Account Notification &amp; Real-Time Alert Center
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                      Automated high-priority notifications for Fan Lottery discoveries, account condition eligibility, draw winner results, session expirations, and security alerts across all linked BIGO accounts.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {notifications.length > 0 && (
                      <button
                        onClick={handleClearNotifications}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs border border-slate-700 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All
                      </button>
                    )}
                  </div>
                </div>

                {/* KPI Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Total Alerts</p>
                    <p className="text-lg font-bold text-ink">{notifications.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Unread Alerts</p>
                    <p className={`text-lg font-bold ${unreadNotificationsCount > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                      {unreadNotificationsCount}
                    </p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Lottery Discoveries</p>
                    <p className="text-lg font-bold text-purple-400">
                      {notifications.filter(n => n.type === 'LOTTERY_DISCOVERED').length}
                    </p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Eligible Events</p>
                    <p className="text-lg font-bold text-emerald-400">
                      {notifications.filter(n => n.type === 'LOTTERY_ELIGIBLE').length}
                    </p>
                  </div>
                </div>
              </div>


              {/* Ntfy Push Notification Configuration */}
              <div className="ds-card p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-ink flex items-center gap-2">
                      <Send className="w-5 h-5 text-indigo-400" />
                      Ntfy Push Notifications — BigoDiamonds
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Receive instant push notifications on your phone/PC via ntfy.sh when lottery wins, balance changes, or wallet deductions occur.
                    </p>
                  </div>
                  {ntfyConfig && (
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <span className="text-xs text-slate-400">Enabled</span>
                      <div
                        className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer ${ntfyConfig.enabled ? 'bg-indigo-500' : 'bg-slate-700'}`}
                        onClick={() => setNtfyConfig((p: any) => ({ ...p, enabled: !p.enabled }))}
                      >
                        <div className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${ntfyConfig.enabled ? 'translate-x-5' : ''}`} />
                      </div>
                    </label>
                  )}
                </div>

                {ntfyConfig === null ? (
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading ntfy configuration...
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-300">Ntfy Server URL</label>
                        <input
                          type="text"
                          value={ntfyConfig.serverUrl || ''}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, serverUrl: e.target.value }))}
                          placeholder="https://ntfy.sh"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-sm font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-slate-300">Topic Name</label>
                        <input
                          type="text"
                          value={ntfyConfig.topic || ''}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, topic: e.target.value }))}
                          placeholder="BigoDiamonds"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-sm font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1 md:col-span-2">
                        <label className="text-xs font-medium text-slate-300">Access Token <span className="text-slate-500">(optional, for private topics)</span></label>
                        <input
                          type="password"
                          value={ntfyConfig.token || ''}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, token: e.target.value }))}
                          placeholder="Leave blank for public topics"
                          className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 text-sm font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-4 pt-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ntfyConfig.notifyOnWin ?? true}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, notifyOnWin: e.target.checked }))}
                          className="w-4 h-4 rounded accent-indigo-500"
                        />
                        <span className="text-xs text-slate-300">Lottery Wins</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ntfyConfig.notifyOnBalanceChange ?? true}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, notifyOnBalanceChange: e.target.checked }))}
                          className="w-4 h-4 rounded accent-indigo-500"
                        />
                        <span className="text-xs text-slate-300">Balance Changes (Diamonds &amp; Beans)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ntfyConfig.notifyOnTransaction ?? true}
                          onChange={e => setNtfyConfig((p: any) => ({ ...p, notifyOnTransaction: e.target.checked }))}
                          className="w-4 h-4 rounded accent-indigo-500"
                        />
                        <span className="text-xs text-slate-300">Wallet Deductions</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-3 pt-2">
                      <button
                        onClick={saveNtfyConfig}
                        disabled={ntfySaving}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm transition-all"
                      >
                        {ntfySaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Settings2 className="w-4 h-4" />}
                        Save Configuration
                      </button>
                      <button
                        onClick={testNtfy}
                        disabled={ntfyTesting || !ntfyConfig.enabled}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-semibold text-sm border border-slate-700 transition-all"
                      >
                        {ntfyTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Send Test
                      </button>
                      {ntfyMsg && (
                        <span className={`text-sm font-medium ${ntfyMsg.startsWith('✅') ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {ntfyMsg}
                        </span>
                      )}
                    </div>

                    <div className="mt-3 p-3 rounded-lg bg-slate-950/60 border border-slate-800 text-xs text-slate-400 space-y-1">
                      <p className="font-medium text-slate-300">How to receive notifications:</p>
                      <p>1. Install the <span className="text-indigo-400 font-mono">ntfy</span> app (Android / iOS / Desktop)</p>
                      <p>2. Subscribe to topic: <span className="font-mono text-amber-300">{ntfyConfig.topic || 'BigoDiamonds'}</span></p>
                      <p>3. Enable notifications above and click Save, then Send Test</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Notifications List */}
              <div className="space-y-3">
                {notifications.length === 0 ? (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
                    <Bell className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">No Notifications Received</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      When active Fan Lotteries are discovered in monitored rooms, or when an account becomes eligible or wins a draw, real-time alerts will appear here.
                    </p>
                  </div>
                ) : (
                  notifications.map((notif) => {
                    const isUnread = !notif.read;
                    let badgeClass = 'bg-slate-800 text-slate-300 border-slate-700';
                    let IconComponent = Bell;

                    if (notif.type === 'LOTTERY_ELIGIBLE') {
                      badgeClass = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
                      IconComponent = Gift;
                    } else if (notif.type === 'LOTTERY_DISCOVERED') {
                      badgeClass = 'bg-purple-500/15 text-purple-300 border-purple-500/40';
                      IconComponent = Radio;
                    } else if (notif.type === 'LOTTERY_WON') {
                      badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                      IconComponent = Award;
                    } else if (notif.type === 'SESSION_EXPIRED') {
                      badgeClass = 'bg-rose-500/15 text-rose-300 border-rose-500/40';
                      IconComponent = Lock;
                    } else if (notif.type === 'SECURITY_ALERT') {
                      badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                      IconComponent = AlertTriangle;
                    }

                    return (
                      <div
                        key={notif.id}
                        className={`bg-slate-900 border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                          isUnread ? 'border-teal-500/40 bg-slate-900/90 shadow-md' : 'border-slate-800 opacity-80'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <div className={`p-2.5 rounded-lg border ${badgeClass} shrink-0 mt-0.5`}>
                            <IconComponent className="w-4 h-4" />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}`}>
                                {notif.type.replace(/_/g, ' ')}
                              </span>
                              {isUnread && (
                                <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" title="Unread" />
                              )}
                              <h4 className="text-sm font-bold text-ink">{notif.title}</h4>
                              <span className="text-[11px] text-slate-500 font-mono">
                                {new Date(notif.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">{notif.message}</p>
                            <div className="flex items-center gap-2 pt-1 text-[11px] font-mono text-slate-400 flex-wrap">
                              {notif.bigoId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Account: @{notif.bigoId}
                                </span>
                              )}
                              {notif.roomId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Room: {notif.roomId}
                                </span>
                              )}
                              {notif.actId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Act: {notif.actId}
                                </span>
                              )}
                              {notif.prizeAmount !== undefined && (
                                <span className="bg-emerald-950/40 text-emerald-300 px-2 py-0.5 rounded border border-emerald-800/40">
                                  Prize: {notif.prizeAmount} {notif.prizeCurrency || 'DIAMONDS'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                          {isUnread && (
                            <button
                              onClick={() => handleMarkNotificationRead(notif.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
                              Mark Read
                            </button>
                          )}
                          {notif.roomId && (
                            <button
                              onClick={() => {
                                const box = treasureBoxes.find(b => b.roomId === notif.roomId);
                                if (box) handleSelectLotteryForDetails(box.id);
                                else setActiveTab('lottery');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs text-white font-medium flex items-center gap-1 shadow-sm"
                            >
                              <Gift className="w-3.5 h-3.5" />
                              Inspect
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

  );
}
