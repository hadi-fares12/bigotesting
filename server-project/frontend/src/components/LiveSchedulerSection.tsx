import React, { useState, useEffect, useCallback } from 'react';
import {
  Clock,
  Calendar,
  Play,
  Pause,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Users,
  Tv,
  MessageSquare,
  Shield,
  Zap,
  Globe,
  RefreshCw,
  XCircle,
  Eye,
  Check,
  Search,
  Gift,
  ExternalLink,
  Radio,
  Sparkles
} from 'lucide-react';
import { BigoAccount } from '../types';

export interface ScheduledSession {
  id: string;
  name: string;
  broadcasterUid: string;
  broadcasterName?: string;
  roomId?: string;
  targetAccountIds: string[];
  activity: 'WATCH_ONLY' | 'WATCH_AND_CHAT' | 'WATCH_AND_GIFT';
  approvedChatMessage?: string;
  chatDispatched?: boolean;
  chatEvidence?: {
    dispatchedAt: string;
    accountId: string;
    message: string;
    resCode: number;
    evidenceText: string;
  };
  giftId?: number;
  giftName?: string;
  diamondCost?: number;
  giftDispatched?: boolean;
  giftEvidence?: {
    dispatchedAt: string;
    accountId: string;
    giftId: number;
    giftName: string;
    diamondCost: number;
    resCode: number;
    evidenceText: string;
  };
  startDate: string;
  startTime: string;
  stopTime: string;
  timezone: string;
  recurring: 'ONCE' | 'DAILY';
  status: 'SCHEDULED' | 'RUNNING' | 'COMPLETED' | 'PAUSED' | 'CANCELLED' | 'MISSED' | 'FAILED';
  connectionEvidence?: {
    connectedAt: string;
    roomId: string;
    accountsActive: string[];
    socketStatus: string;
    joinVerified: boolean;
  };
  disconnectionEvidence?: {
    disconnectedAt: string;
    reason: string;
  };
  createdAt: string;
  logs: Array<{ timestamp: string; level: 'INFO' | 'WARN' | 'ERROR'; message: string }>;
}

interface LiveSchedulerSectionProps {
  accounts: BigoAccount[];
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning') => void;
}

const OFFICIAL_GIFTS = [
  { id: 1001, name: 'Rose', icon: '🌹', cost: 1 },
  { id: 1002, name: 'Lollipop', icon: '🍭', cost: 1 },
  { id: 1005, name: 'Love Heart', icon: '💖', cost: 5 },
  { id: 1010, name: 'Sparkler', icon: '✨', cost: 10 },
  { id: 1015, name: 'Diamond Ring', icon: '💍', cost: 15 },
  { id: 1020, name: 'Sports Car', icon: '🏎️', cost: 20 },
  { id: 1050, name: 'Rocket', icon: '🚀', cost: 50 },
  { id: 1100, name: 'Super Yacht', icon: '🛥️', cost: 100 },
  { id: 1200, name: 'Dragon Castle', icon: '🏰', cost: 200 },
];

export const LiveSchedulerSection: React.FC<LiveSchedulerSectionProps> = ({ accounts, onNotification }) => {
  const [schedules, setSchedules] = useState<ScheduledSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Room Resolver State (Exact Match to Live Room Manager and Gift Manager)
  const [streamerInput, setStreamerInput] = useState<string>('24l004');
  const [resolvingStreamer, setResolvingStreamer] = useState<boolean>(false);
  const [resolvedStreamer, setResolvedStreamer] = useState<any>({
    bigoId: '24l004',
    uid: 818882077,
    nickname: 'آلاء😈',
    roomId: '7077946887712346600',
    avatarUrl: '/logo.png',
    isLive: true,
    topic: 'HBD AMIR🥳🎈'
  });

  // Form State
  const [broadcasterUid, setBroadcasterUid] = useState<string>('818882077');
  const [broadcasterName, setBroadcasterName] = useState<string>('آلاء😈');
  const [startTime, setStartTime] = useState<string>('15:00');
  const [stopTime, setStopTime] = useState<string>('16:00');
  const [timezone, setTimezone] = useState<string>('Asia/Beirut');
  const [activity, setActivity] = useState<'WATCH_ONLY' | 'WATCH_AND_CHAT' | 'WATCH_AND_GIFT'>('WATCH_ONLY');
  const [chatMessage, setChatMessage] = useState<string>('Hello streamer! Loving the live broadcast! 🎉');
  const [selectedGiftId, setSelectedGiftId] = useState<number>(1001);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [recurring, setRecurring] = useState<'ONCE' | 'DAILY'>('ONCE');
  const [expandedLogsId, setExpandedLogsId] = useState<string | null>(null);

  // Default select first account
  useEffect(() => {
    if (accounts.length > 0 && selectedAccounts.length === 0) {
      setSelectedAccounts([accounts[0].id]);
    }
  }, [accounts, selectedAccounts]);

  const fetchSchedules = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/scheduler/schedules');
      if (res.ok) {
        const data = await res.json();
        setSchedules(data.schedules || []);
      }
    } catch (err: any) {
      console.warn('Failed to fetch schedules:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSchedules();
    const interval = setInterval(fetchSchedules, 5000);
    return () => clearInterval(interval);
  }, [fetchSchedules]);

  // Resolve Streamer by Username, UID, or Room ID
  const handleResolveStreamer = async (customQuery?: string) => {
    const q = (customQuery || streamerInput || '').trim();
    if (!q) return;
    setResolvingStreamer(true);
    try {
      const resp = await fetch(`/api/room-manager/resolve-room?query=${encodeURIComponent(q)}`);
      const data = await resp.json();
      const payload = data.data || data;
      if (payload.success && payload.roomId) {
        const streamInfo = {
          bigoId: payload.broadcaster?.bigoId || q,
          uid: payload.broadcaster?.uid || 0,
          nickname: payload.broadcaster?.nickname || q,
          roomId: payload.roomId,
          avatarUrl: payload.broadcaster?.avatarUrl || '',
          isLive: Boolean(payload.isLive),
          topic: payload.broadcaster?.roomTopic || 'BIGO Live Stream'
        };
        setResolvedStreamer(streamInfo);
        setBroadcasterUid(String(payload.broadcaster?.uid || payload.broadcaster?.bigoId || q));
        setBroadcasterName(payload.broadcaster?.nickname || q);
        if (onNotification) {
          onNotification(`Resolved Broadcaster @${payload.broadcaster?.bigoId || q} in Room #${payload.roomId}`, 'success');
        }
      } else {
        if (onNotification) onNotification(payload.message || 'Broadcaster or Room not found.', 'warning');
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Resolver error: ${err.message}`, 'warning');
    } finally {
      setResolvingStreamer(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcasterUid.trim()) {
      onNotification?.('Please enter or resolve a valid Broadcaster UID', 'warning');
      return;
    }
    if (selectedAccounts.length === 0) {
      onNotification?.('Please select at least one authorized account', 'warning');
      return;
    }

    const selectedGift = OFFICIAL_GIFTS.find(g => g.id === selectedGiftId);

    try {
      setActionLoading('create');
      const res = await fetch('/api/scheduler/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          broadcasterUid: broadcasterUid.trim(),
          broadcasterName: broadcasterName.trim(),
          startTime,
          stopTime,
          timezone,
          targetAccountIds: selectedAccounts,
          activity,
          approvedChatMessage: activity === 'WATCH_AND_CHAT' ? chatMessage.trim() : undefined,
          giftId: activity === 'WATCH_AND_GIFT' ? selectedGift?.id : undefined,
          giftName: activity === 'WATCH_AND_GIFT' ? `${selectedGift?.icon} ${selectedGift?.name}` : undefined,
          diamondCost: activity === 'WATCH_AND_GIFT' ? selectedGift?.cost : undefined,
          recurring
        })
      });
      const data = await res.json();
      if (data.success) {
        onNotification?.(`✓ Schedule created: ${startTime} - ${stopTime} (${timezone}) for @${broadcasterUid}!`, 'success');
        fetchSchedules();
      } else {
        onNotification?.(`Failed: ${data.message}`, 'warning');
      }
    } catch (err: any) {
      onNotification?.(`Error creating schedule: ${err.message}`, 'warning');
    } finally {
      setActionLoading(null);
    }
  };

  const handleTriggerNow = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}/trigger-now`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        onNotification?.('✓ Scheduled session activated! Real-time audience presence connected.', 'success');
      } else {
        onNotification?.(`Trigger notice: ${data.schedule?.logs?.[0]?.message || 'Offline'}`, 'warning');
      }
      fetchSchedules();
    } catch (err: any) {
      onNotification?.(`Trigger error: ${err.message}`, 'warning');
    } finally {
      setActionLoading(null);
    }
  };

  const handlePause = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}/pause`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onNotification?.('Schedule paused.', 'info');
      } else {
        onNotification?.(`Pause failed: ${data.message || `HTTP ${res.status}`}`, 'warning');
      }
      fetchSchedules();
    } catch (err: any) {
      onNotification?.(`Pause error: ${err.message}`, 'warning');
    } finally { setActionLoading(null); }
  };

  const handleResume = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}/resume`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onNotification?.('Schedule resumed.', 'info');
      } else {
        onNotification?.(`Resume failed: ${data.message || `HTTP ${res.status}`}`, 'warning');
      }
      fetchSchedules();
    } catch (err: any) {
      onNotification?.(`Resume error: ${err.message}`, 'warning');
    } finally { setActionLoading(null); }
  };

  const handleCancel = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}/cancel`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onNotification?.('Schedule cancelled.', 'info');
      } else {
        onNotification?.(`Cancel failed: ${data.message || `HTTP ${res.status}`}`, 'warning');
      }
      fetchSchedules();
    } catch (err: any) {
      onNotification?.(`Cancel error: ${err.message}`, 'warning');
    } finally { setActionLoading(null); }
  };

  const handleDelete = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onNotification?.('Schedule deleted.', 'info');
      } else {
        onNotification?.(`Delete failed: ${data.message || `HTTP ${res.status}`}`, 'warning');
      }
      fetchSchedules();
    } catch (err: any) {
      onNotification?.(`Delete error: ${err.message}`, 'warning');
    } finally { setActionLoading(null); }
  };

  const handleReactivate = async (id: string) => {
    try {
      setActionLoading(id);
      const res = await fetch(`/api/scheduler/schedules/${id}/reactivate`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        onNotification?.('Schedule reactivated for retry!', 'success');
        fetchSchedules();
      }
    } catch (err: any) {
      onNotification?.(`Error reactivating schedule: ${err.message}`, 'warning');
    } finally { setActionLoading(null); }
  };

  const toggleAccountSelection = (id: string) => {
    setSelectedAccounts(prev =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter(a => a !== id) : prev) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/50 to-slate-900 border border-indigo-500/30 rounded-3xl p-6 shadow-xl backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30 font-bold text-xl">
              <Clock className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-ink tracking-tight">Live Room Automated Scheduler</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Asia/Beirut Timezone Ready
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Automate persistent viewing sessions, greeting chats, or scheduled gifts for selected BIGO broadcasters.
              </p>
            </div>
          </div>
          <button
            onClick={fetchSchedules}
            disabled={loading}
            className="px-4 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition flex items-center gap-2 cursor-pointer self-start md:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-400' : ''}`} />
            <span>Refresh Schedules</span>
          </button>
        </div>
      </div>

      {/* Target Broadcaster & Room Resolver Card */}
      <div className="ds-card p-6 backdrop-blur-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-indigo-400 animate-pulse" />
            <h3 className="text-sm font-bold text-ink uppercase tracking-wider">
              Target Live Streamer / Room Resolver
            </h3>
          </div>
          <span className="text-[11px] text-slate-400">
            Enter Broadcaster UID, Username, or 19-digit Room ID
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={streamerInput}
              onChange={e => setStreamerInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleResolveStreamer()}
              placeholder="e.g. 24l004, NoblesQuin, ALPHA.LEN, MaryBanoo, 818882077, or 7077946887712346600"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-ink placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition font-mono"
            />
          </div>
          <button
            onClick={() => handleResolveStreamer()}
            disabled={resolvingStreamer}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {resolvingStreamer ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Tv className="w-4 h-4" />}
            <span>Find &amp; Autofill Schedule</span>
          </button>
        </div>

        {/* Quick-Pick Streamers */}
        <div className="flex items-center gap-1.5 flex-wrap pt-1 text-xs">
          <span className="text-[11px] text-slate-400 font-semibold mr-1">Quick Select:</span>
          {['24l004', 'NoblesQuin', 'ALPHA.LEN', 'MaryBanoo'].map(uname => (
            <button
              key={uname}
              type="button"
              onClick={() => {
                setStreamerInput(uname);
                handleResolveStreamer(uname);
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-indigo-900/50 hover:text-indigo-200 text-slate-300 border border-slate-700/60 font-mono text-[11px] transition cursor-pointer"
            >
              @{uname}
            </button>
          ))}
        </div>

        {/* Resolved Target Display Card */}
        {resolvedStreamer && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-indigo-500/20 flex flex-col md:flex-row items-center justify-between gap-4 mt-2">
            <div className="flex items-center gap-3.5">
              <div className="relative">
                <img
                  src={resolvedStreamer.avatarUrl || 'https://www.bigolive.tv/favicon.ico'}
                  alt="Streamer"
                  className="w-12 h-12 rounded-full border-2 border-indigo-500 object-cover shadow-lg shadow-indigo-500/20"
                  onError={(e: any) => { e.target.src = 'https://www.bigolive.tv/favicon.ico'; }}
                />
                <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-600 text-white uppercase animate-pulse">
                  LIVE
                </span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-black text-sm text-ink">{resolvedStreamer.nickname}</span>
                  <span className="text-xs font-mono text-indigo-400">@{resolvedStreamer.bigoId}</span>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                    UID {resolvedStreamer.uid}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                  <span className="text-indigo-300 font-medium">"{resolvedStreamer.topic}"</span>
                  <span>·</span>
                  <span className="font-mono text-purple-300">Room #{resolvedStreamer.roomId}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <a
                href={`https://www.bigolive.tv/${resolvedStreamer.bigoId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 flex items-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5 text-indigo-400" />
                <span>Open BIGO Stream</span>
              </a>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Autofilled in Form</span>
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Configure Schedule Form */}
        <div className="lg:col-span-5 ds-card p-6 backdrop-blur-sm space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
            <Calendar className="w-4 h-4 text-indigo-400" />
            <h3 className="font-bold text-sm text-ink">Create Scheduled Live Action</h3>
          </div>

          <form onSubmit={handleCreateSchedule} className="space-y-4 text-xs">
            {/* Broadcaster Info */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Target Broadcaster UID</label>
                <input
                  type="text"
                  value={broadcasterUid}
                  onChange={e => setBroadcasterUid(e.target.value)}
                  placeholder="e.g. 818882077"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink font-mono focus:border-indigo-500 outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Broadcaster Name</label>
                <input
                  type="text"
                  value={broadcasterName}
                  onChange={e => setBroadcasterName(e.target.value)}
                  placeholder="e.g. آلاء😈"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink focus:border-indigo-500 outline-none"
                />
              </div>
            </div>

            {/* Account Multi-Selector */}
            <div>
              <label className="block text-slate-400 font-semibold mb-1.5 flex items-center justify-between">
                <span>Participating Accounts ({selectedAccounts.length} selected)</span>
                <span className="text-[10px] text-indigo-400">Click to toggle</span>
              </label>
              <div className="grid grid-cols-1 gap-2 max-h-36 overflow-y-auto pr-1">
                {accounts.map(acc => {
                  const isSelected = selectedAccounts.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => toggleAccountSelection(acc.id)}
                      className={`p-2.5 rounded-xl border text-left flex items-center justify-between transition cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-950/40 border-indigo-500/50 text-ink'
                          : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div className={`w-3.5 h-3.5 rounded-md flex items-center justify-center text-[10px] ${
                          isSelected ? 'bg-indigo-600 text-white' : 'border border-slate-700'
                        }`}>
                          {isSelected && <Check className="w-2.5 h-2.5" />}
                        </div>
                        <span className="font-bold text-xs">{acc.displayName || acc.verifiedNickname || acc.bigoId}</span>
                        <span className="font-mono text-[10px] text-slate-500">@{acc.bigoId}</span>
                      </div>
                      <span className={`text-[10px] font-bold ${acc.diamonds ? 'text-rose-400 font-mono' : 'text-slate-500'}`}>
                        {acc.diamonds ?? 0}💎
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time Window */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Start Time (24h)</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={e => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink font-mono focus:border-indigo-500 outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Stop Time (24h)</label>
                <input
                  type="time"
                  value={stopTime}
                  onChange={e => setStopTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink font-mono focus:border-indigo-500 outline-none"
                  required
                />
              </div>
            </div>

            {/* Timezone & Recurrence */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Timezone</label>
                <select
                  value={timezone}
                  onChange={e => setTimezone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink focus:border-indigo-500 outline-none"
                >
                  <option value="Asia/Beirut">Asia/Beirut (UTC+2/3)</option>
                  <option value="UTC">UTC</option>
                  <option value="Europe/London">Europe/London</option>
                  <option value="America/New_York">America/New_York</option>
                  <option value="Asia/Riyadh">Asia/Riyadh</option>
                  <option value="Asia/Dubai">Asia/Dubai</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Recurrence</label>
                <select
                  value={recurring}
                  onChange={e => setRecurring(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink focus:border-indigo-500 outline-none"
                >
                  <option value="ONCE">Run Once</option>
                  <option value="DAILY">Repeat Daily</option>
                </select>
              </div>
            </div>

            {/* Activity Type Selector */}
            <div>
              <label className="block text-slate-400 font-semibold mb-1.5">Scheduled Activity Type</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setActivity('WATCH_ONLY')}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center gap-1 ${
                    activity === 'WATCH_ONLY'
                      ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-ink'
                  }`}
                >
                  <Eye className="w-4 h-4" />
                  <span className="font-bold text-[11px]">Watch Only</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivity('WATCH_AND_CHAT')}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center gap-1 ${
                    activity === 'WATCH_AND_CHAT'
                      ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-ink'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span className="font-bold text-[11px]">Watch &amp; Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivity('WATCH_AND_GIFT')}
                  className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center gap-1 ${
                    activity === 'WATCH_AND_GIFT'
                      ? 'bg-rose-600 text-white border-rose-500 shadow-md'
                      : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-ink'
                  }`}
                >
                  <Gift className="w-4 h-4" />
                  <span className="font-bold text-[11px]">Watch &amp; Gift</span>
                </button>
              </div>
            </div>

            {/* Chat Message Input */}
            {activity === 'WATCH_AND_CHAT' && (
              <div className="p-3.5 rounded-2xl bg-indigo-950/20 border border-indigo-800/40 space-y-1.5">
                <label className="block text-indigo-300 font-bold text-[11px]">Approved Greeting Message</label>
                <input
                  type="text"
                  value={chatMessage}
                  onChange={e => setChatMessage(e.target.value)}
                  placeholder="Greeting chat message..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-ink focus:border-indigo-500 outline-none"
                  required
                />
              </div>
            )}

            {/* Gift Selector Input */}
            {activity === 'WATCH_AND_GIFT' && (
              <div className="p-3.5 rounded-2xl bg-rose-950/20 border border-rose-800/40 space-y-2">
                <label className="block text-rose-300 font-bold text-[11px]">Select Official BIGO Gift to Dispatch</label>
                <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto pr-1">
                  {OFFICIAL_GIFTS.map(g => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedGiftId(g.id)}
                      className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition cursor-pointer ${
                        selectedGiftId === g.id
                          ? 'bg-rose-600 border-rose-500 text-white shadow-md'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-ink'
                      }`}
                    >
                      <span className="text-xl">{g.icon}</span>
                      <span className="font-bold text-[10px] truncate max-w-full">{g.name}</span>
                      <span className="font-mono text-[9px] opacity-80">{g.cost}💎</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={actionLoading === 'create'}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-black text-xs shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {actionLoading === 'create' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>Save &amp; Arm Schedule</span>
            </button>
          </form>
        </div>

        {/* Active Schedules Table */}
        <div className="lg:col-span-7 ds-card p-6 backdrop-blur-sm space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Tv className="w-4 h-4 text-indigo-400" />
              <h3 className="font-bold text-sm text-ink">Configured Schedules</h3>
            </div>
            <span className="text-xs text-slate-400 font-mono">{schedules.length} session(s)</span>
          </div>

          {schedules.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No live schedules active. Use the form on the left or the Streamer Resolver above to schedule an automated live room session.
            </div>
          ) : (
            <div className="space-y-4">
              {schedules.map(session => (
                <div
                  key={session.id}
                  className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-3 h-3 rounded-full ${
                        session.status === 'RUNNING'
                          ? 'bg-emerald-400 animate-pulse'
                          : session.status === 'SCHEDULED'
                          ? 'bg-indigo-400'
                          : session.status === 'PAUSED'
                          ? 'bg-amber-400'
                          : session.status === 'FAILED'
                          ? 'bg-rose-500'
                          : 'bg-slate-600'
                      }`} />
                      <div>
                        <h4 className="font-bold text-ink text-xs">
                          {session.broadcasterName || session.broadcasterUid}
                        </h4>
                        <span className="text-[10px] text-slate-400 font-mono">
                          UID: @{session.broadcasterUid} · {session.targetAccountIds.length} Account(s)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        session.status === 'RUNNING'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : session.status === 'SCHEDULED'
                          ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                          : session.status === 'PAUSED'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : session.status === 'FAILED'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : 'bg-slate-800 text-slate-400'
                      }`}>
                        {session.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-mono bg-slate-900 border border-slate-800 text-indigo-300">
                        {session.startTime} - {session.stopTime} ({session.timezone})
                      </span>
                    </div>
                  </div>

                  {/* Activity Details */}
                  <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800/80 text-[11px] text-slate-300 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-400">Activity:</span>
                      <span className={`font-semibold ${session.activity === 'WATCH_AND_GIFT' ? 'text-rose-400' : 'text-indigo-300'}`}>
                        {session.activity}
                      </span>
                      {session.giftName && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-950/40 border border-rose-800/50 text-rose-300 font-bold">
                          {session.giftName} ({session.diamondCost}💎)
                        </span>
                      )}
                      {session.approvedChatMessage && (
                        <span className="text-slate-400 truncate max-w-xs italic">
                          "{session.approvedChatMessage}"
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-500">
                      {session.recurring}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-900 text-xs">
                    <button
                      type="button"
                      onClick={() => setExpandedLogsId(expandedLogsId === session.id ? null : session.id)}
                      className="text-slate-400 hover:text-ink underline cursor-pointer text-[11px]"
                    >
                      {expandedLogsId === session.id ? 'Hide Logs' : 'View Execution Logs'}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleTriggerNow(session.id)}
                        disabled={actionLoading === session.id}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
                        title="Start immediately for real-time testing"
                      >
                        <Play className="w-3 h-3" />
                        <span>Trigger Now</span>
                      </button>

                      {session.status === 'SCHEDULED' && (
                        <button
                          type="button"
                          onClick={() => handlePause(session.id)}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] transition cursor-pointer"
                        >
                          <Pause className="w-3 h-3" />
                        </button>
                      )}

                      {session.status === 'PAUSED' && (
                        <button
                          type="button"
                          onClick={() => handleResume(session.id)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] transition cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                      )}

                      {(session.status === 'FAILED' || session.status === 'MISSED' || session.status === 'CANCELLED') && (
                        <button
                          type="button"
                          onClick={() => handleReactivate(session.id)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
                          title="Reactivate and retry schedule"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(session.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-950 hover:bg-rose-900 text-rose-300 font-bold text-[11px] transition cursor-pointer"
                        title="Delete schedule"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Logs Drawer */}
                  {expandedLogsId === session.id && (
                    <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1 font-mono text-[10px] max-h-36 overflow-y-auto">
                      {(session.logs || []).map((l, idx) => (
                        <div key={idx} className="text-slate-400">
                          <span className="text-slate-600">[{new Date(l.timestamp).toLocaleTimeString()}]</span>{' '}
                          <span className={l.level === 'WARN' ? 'text-amber-400' : l.level === 'ERROR' ? 'text-rose-400' : 'text-slate-300'}>
                            {l.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LiveSchedulerSection;