import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Tv2,
  Users,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  MessageSquare,
  Send,
  WifiOff,
  Wifi,
  Clock,
  Gift,
  Play,
  Square,
  RotateCcw,
  Eye,
  Trophy,
  Flame,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  Copy,
  Check,
  Trash2,
  UserX,
  XCircle,
  Search,
} from 'lucide-react';
import { isAccountBlacklisted } from './BlacklistAccountsSection';

// ============================================================
// TYPES
// ============================================================

type PresenceState =
  | 'SOCKET_CONNECTED'
  | 'LINKD_AUTHENTICATED'
  | 'JOIN_REQUESTED'
  | 'JOIN_ACCEPTED'
  | 'PRESENCE_UNVERIFIED'
  | 'PRESENCE_VERIFIED'
  | 'JOIN_REJECTED'
  | 'SESSION_EXPIRED'
  | 'AUTHORIZATION_REQUIRED'
  | 'UNSUPPORTED'
  | 'DISCONNECTED'
  | 'ROOM_LEFT_VERIFIED'
  | 'AUTHENTICATED'
  | 'ROOM_JOIN_REQUESTED'
  | 'ROOM_JOIN_ACCEPTED'
  | 'ROOM_PRESENCE_UNVERIFIED'
  | 'ROOM_PRESENCE_VERIFIED'
  | 'STREAM_AVAILABLE'
  | 'ROOM_JOIN_REJECTED'
  | 'CONNECTED'
  | 'PENDING';

interface AccountPresence {
  accountId: string;
  accountName: string;
  bigoId: string;
  state: PresenceState;
  sessionStatus: string;
  linkdAuthenticated: boolean;
  userCenterAuthenticated: boolean;
  isMonitoring: boolean;
  enteredAt: string | null;
  presenceEvidence: string;
  lastError: string | null;
  lastUpdated: string;
  loginMethod?: string;
  sessionType?: string;
  chatPermission?: string;
  lastChatResult?: string;
  lotteryEligibility?: string;
  lotteryEntryStatus?: string;
  sessionValid?: boolean;
  sessionValidity?: string;
  effectiveAccountStatus?: string;
  sessionVerificationState?: string;
  quarantineState?: string | null;
  viewerListConfirmed?: boolean;
  viewerIdent?: string;
  joinBroadcastConfirmed?: boolean;
  roomTotalViewers?: number;
  visibleAsViewer?: boolean;
}

interface AuthorizedChatAccount {
  accountId: string;
  accountName: string;
  bigoId: string;
  authorized: boolean;
  state: PresenceState;
  reason: string;
  quarantineState?: string | null;
  effectiveAccountStatus?: string;
}

interface ChatMessage {
  messageId: string;
  roomId: number;
  senderType: 'ACCOUNT' | 'SYSTEM' | 'STREAM_CHAT' | 'GIFT';
  accountId: string | null;
  accountName: string;
  bigoId: string | null;
  message: string;
  timestamp: string;
  deliveryStatus: 'DELIVERED' | 'MESSAGE_DELIVERED' | 'SERVER_ACCEPTED' | 'MESSAGE_REJECTED' | 'MESSAGE_UNVERIFIED' | 'MESSAGE_SENT' | 'MESSAGE_PREPARED' | 'FAILED' | 'PENDING';
  deliveryEvidence: string;
}

interface RoomLottery {
  eventId: string;
  actId: string;
  roomId: string;
  anchorName: string;
  anchorIcon?: string;
  anchorUid?: number;
  prize: string;
  prizeNum: number;
  prizePersonNum: number;
  conditions: string;
  cond: number;
  drawResult?: any;
  countdown: number;
  expired: boolean;
  officialRoomUrl?: string;
  drawState?: string;
  eligibility?: string;
  entryStatus?: string;
  result?: string;
  updatedAt?: string;
}

interface RoomState {
  roomId: number;
  anchorUid: number;
  timestamp: string;
  allAccountsCount: number;
  connectedCount: number;
  verifiedPresentCount?: number;
  joinAcceptedCount?: number;
  disconnectedCount: number;
  pendingCount: number;
  unverifiedCount?: number;
  rejectedCount?: number;
  unsupportedCount: number;
  accounts: AccountPresence[];
  authorizedChatAccounts: AuthorizedChatAccount[];
  chatMessages: ChatMessage[];
  roomLottery: RoomLottery | null;
}

// ============================================================
// HELPERS
// ============================================================

async function parseJsonResponse(r: Response): Promise<any> {
  const text = await r.text();
  if (!text || !text.trim()) {
    if (!r.ok) throw new Error(`HTTP ${r.status} ${r.statusText || 'Error'}`);
    return {};
  }
  try {
    const json = JSON.parse(text);
    return json?.data || json?.payload || json;
  } catch {
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 100)}`);
    return { raw: text };
  }
}

const presenceBadge: Record<PresenceState, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  PRESENCE_VERIFIED:        { label: 'PRESENCE VERIFIED',  color: 'text-emerald-300', bg: 'bg-emerald-500/20 border border-emerald-500/40 shadow-sm shadow-emerald-500/20', icon: <Wifi className="w-3 h-3 text-emerald-400" /> },
  ROOM_PRESENCE_VERIFIED:   { label: 'PRESENCE VERIFIED',  color: 'text-emerald-300', bg: 'bg-emerald-500/20 border border-emerald-500/40 shadow-sm shadow-emerald-500/20', icon: <Wifi className="w-3 h-3 text-emerald-400" /> },
  STREAM_AVAILABLE:         { label: 'STREAM AVAILABLE',   color: 'text-cyan-300',    bg: 'bg-cyan-500/20 border border-cyan-500/40',      icon: <Tv2 className="w-3 h-3 text-cyan-400" /> },
  CONNECTED:                { label: 'PRESENCE VERIFIED',  color: 'text-emerald-300', bg: 'bg-emerald-500/20 border border-emerald-500/40 shadow-sm shadow-emerald-500/20', icon: <Wifi className="w-3 h-3 text-emerald-400" /> },
  JOIN_ACCEPTED:            { label: 'JOIN ACCEPTED',      color: 'text-teal-300',    bg: 'bg-teal-500/20 border border-teal-500/40',      icon: <CheckCircle2 className="w-3 h-3 text-teal-400" /> },
  ROOM_JOIN_ACCEPTED:       { label: 'JOIN ACCEPTED',      color: 'text-teal-300',    bg: 'bg-teal-500/20 border border-teal-500/40',      icon: <CheckCircle2 className="w-3 h-3 text-teal-400" /> },
  LINKD_AUTHENTICATED:      { label: 'LINKD AUTHENTICATED',color: 'text-teal-300',    bg: 'bg-teal-500/20 border border-teal-500/40',      icon: <ShieldCheck className="w-3 h-3 text-teal-400" /> },
  AUTHENTICATED:            { label: 'AUTHENTICATED',      color: 'text-blue-300',    bg: 'bg-blue-500/20 border border-blue-500/40',      icon: <ShieldCheck className="w-3 h-3 text-blue-400" /> },
  SOCKET_CONNECTED:         { label: 'SOCKET CONNECTED',   color: 'text-blue-300',    bg: 'bg-blue-500/20 border border-blue-500/40',      icon: <Wifi className="w-3 h-3 text-blue-400" /> },
  JOIN_REQUESTED:           { label: 'JOIN REQUESTED',     color: 'text-amber-300',   bg: 'bg-amber-500/20 border border-amber-500/40',    icon: <Clock className="w-3 h-3 animate-spin text-amber-400" /> },
  ROOM_JOIN_REQUESTED:      { label: 'JOIN REQUESTED',     color: 'text-amber-300',   bg: 'bg-amber-500/20 border border-amber-500/40',    icon: <Clock className="w-3 h-3 animate-spin text-amber-400" /> },
  PENDING:                  { label: 'JOIN REQUESTED',     color: 'text-amber-300',   bg: 'bg-amber-500/20 border border-amber-500/40',    icon: <Clock className="w-3 h-3 animate-spin text-amber-400" /> },
  PRESENCE_UNVERIFIED:      { label: 'UNVERIFIED',         color: 'text-amber-300',   bg: 'bg-amber-500/20 border border-amber-500/40',    icon: <AlertCircle className="w-3 h-3 text-amber-400" /> },
  ROOM_PRESENCE_UNVERIFIED: { label: 'UNVERIFIED',         color: 'text-amber-300',   bg: 'bg-amber-500/20 border border-amber-500/40',    icon: <AlertCircle className="w-3 h-3 text-amber-400" /> },
  SESSION_EXPIRED:          { label: 'SESSION EXPIRED',    color: 'text-amber-400',   bg: 'bg-amber-500/20 border border-amber-500/40 font-bold', icon: <AlertCircle className="w-3 h-3 text-amber-400" /> },
  AUTHORIZATION_REQUIRED:   { label: 'AUTH REQUIRED',      color: 'text-yellow-400',  bg: 'bg-yellow-500/20 border border-yellow-500/40',  icon: <AlertCircle className="w-3 h-3 text-yellow-400" /> },
  JOIN_REJECTED:            { label: 'JOIN REJECTED',      color: 'text-rose-400',    bg: 'bg-rose-500/20 border border-rose-500/40',      icon: <AlertCircle className="w-3 h-3 text-rose-400" /> },
  ROOM_JOIN_REJECTED:       { label: 'JOIN REJECTED',      color: 'text-rose-400',    bg: 'bg-rose-500/20 border border-rose-500/40',      icon: <AlertCircle className="w-3 h-3 text-rose-400" /> },
  UNSUPPORTED:              { label: 'UNSUPPORTED',        color: 'text-slate-400',   bg: 'bg-slate-800/80 border border-slate-700/60',    icon: <AlertCircle className="w-3 h-3 text-slate-400" /> },
  DISCONNECTED:             { label: 'DISCONNECTED',       color: 'text-slate-400',   bg: 'bg-slate-800/80 border border-slate-700/60',    icon: <WifiOff className="w-3 h-3 text-slate-500" /> },
  ROOM_LEFT_VERIFIED:       { label: 'LEFT VERIFIED',      color: 'text-slate-400',   bg: 'bg-slate-800/80 border border-slate-700/60',    icon: <WifiOff className="w-3 h-3 text-slate-500" /> },
};

function isAccountPresent(state: PresenceState): boolean {
  return state === 'PRESENCE_VERIFIED' || state === 'ROOM_PRESENCE_VERIFIED' || state === 'STREAM_AVAILABLE' || state === 'CONNECTED';
}

const PresenceBadge = React.memo(function PresenceBadge({ state }: { state: PresenceState }) {
  const b = presenceBadge[state] || presenceBadge['DISCONNECTED'];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${b.bg} ${b.color}`}>
      {b.icon} {b.label}
    </span>
  );
});

/**
 * Deduplicates exact duplicate chat/system messages and disambiguates colliding
 * messageIds (e.g. concurrent `sys_join_<ms>` events generated within the same
 * millisecond for different accounts) so React never receives duplicate keys.
 */
function normalizeChatMessages(messages: ChatMessage[] | null | undefined): ChatMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const exactSeen = new Set<string>();
  const idCounts = new Map<string, number>();
  const normalized: ChatMessage[] = [];

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg) continue;
    const rawId = msg.messageId ? String(msg.messageId) : `msg_idx_${i}`;
    const exactSig = `${rawId}|${msg.senderType}|${msg.accountId ?? ''}|${msg.roomId ?? ''}|${msg.message ?? ''}`;
    if (exactSeen.has(exactSig)) {
      continue;
    }
    exactSeen.add(exactSig);

    const prevCount = idCounts.get(rawId) || 0;
    idCounts.set(rawId, prevCount + 1);
    const uniqueId =
      prevCount === 0
        ? rawId
        : `${rawId}__${msg.accountId || msg.bigoId || 'sys'}__${prevCount}`;

    normalized.push(uniqueId === msg.messageId ? msg : { ...msg, messageId: uniqueId });
  }
  return normalized;
}

function normalizeRoomState(data: RoomState): RoomState {
  // Deduplicate accounts by accountId (preserving first occurrence)
  const rawAccounts = Array.isArray(data.accounts) ? data.accounts : [];
  const seenAccIds = new Set<string>();
  const accounts: AccountPresence[] = [];
  for (const acc of rawAccounts) {
    if (!acc || !acc.accountId || seenAccIds.has(acc.accountId)) continue;
    seenAccIds.add(acc.accountId);
    accounts.push(acc);
  }

  // Deduplicate authorizedChatAccounts by accountId
  const rawAuth = Array.isArray(data.authorizedChatAccounts) ? data.authorizedChatAccounts : [];
  const seenAuthIds = new Set<string>();
  const authorizedChatAccounts: AuthorizedChatAccount[] = [];
  for (const a of rawAuth) {
    if (!a || !a.accountId || seenAuthIds.has(a.accountId)) continue;
    seenAuthIds.add(a.accountId);
    authorizedChatAccounts.push(a);
  }

  return {
    ...data,
    accounts,
    authorizedChatAccounts,
    chatMessages: normalizeChatMessages(data.chatMessages),
  };
}

/**
 * Lightweight structural fingerprint of RoomState excluding volatile server
 * timestamps (`timestamp`, per-account `lastUpdated`) so unchanged 10s polls
 * with 175+ accounts do not trigger unnecessary full-table re-renders.
 */
function computeRoomStateFingerprint(s: RoomState): string {
  const header = [
    s.roomId,
    s.anchorUid,
    s.allAccountsCount,
    s.connectedCount,
    s.verifiedPresentCount ?? '',
    s.joinAcceptedCount ?? '',
    s.disconnectedCount,
    s.pendingCount,
    s.unverifiedCount ?? '',
    s.rejectedCount ?? '',
    s.unsupportedCount,
  ].join('|');

  const accSig = s.accounts
    .map(a =>
      `${a.accountId}:${a.accountName}:${a.bigoId}:${a.state}:${a.sessionStatus}:${a.linkdAuthenticated ? 1 : 0}:${a.isMonitoring ? 1 : 0}:${a.sessionType ?? ''}:${a.sessionValid ? 1 : 0}:${a.effectiveAccountStatus ?? ''}:${a.sessionVerificationState ?? ''}:${a.quarantineState ?? ''}:${a.chatPermission ?? ''}:${a.lastChatResult ?? ''}:${a.lotteryEligibility ?? ''}:${a.lotteryEntryStatus ?? ''}:${a.lastError ?? ''}:${a.viewerListConfirmed ? 1 : 0}:${a.joinBroadcastConfirmed ? 1 : 0}:${a.visibleAsViewer ? 1 : 0}:${a.presenceEvidence ?? ''}`
    )
    .join(';');

  const authSig = s.authorizedChatAccounts
    .map(a => `${a.accountId}:${a.authorized ? 1 : 0}:${a.state}`)
    .join(';');

  const chatSig = s.chatMessages
    .map(m => `${m.messageId}:${m.deliveryStatus}`)
    .join(';');

  const lotSig = s.roomLottery
    ? `${s.roomLottery.eventId}:${s.roomLottery.countdown}:${s.roomLottery.drawState ?? ''}:${s.roomLottery.entryStatus ?? ''}:${s.roomLottery.expired ? 1 : 0}`
    : 'none';

  return `${header}#${accSig}#${authSig}#${chatSig}#${lotSig}`;
}

interface AccountPresenceRowProps {
  acc: AccountPresence;
  aLoading: string | undefined;
  onStart: (accountId: string) => void;
  onStop: (accountId: string) => void;
  onReconnect: (accountId: string) => void;
  onDelete: (accountId: string) => void;
}

const AccountPresenceRow = React.memo(
  function AccountPresenceRow({
    acc,
    aLoading,
    onStart,
    onStop,
    onReconnect,
    onDelete,
  }: AccountPresenceRowProps) {
    const isConnected = isAccountPresent(acc.state);
    const displayName = cleanNickname(acc.accountName);
    const isVerified = acc.state === 'PRESENCE_VERIFIED' || acc.state === 'ROOM_PRESENCE_VERIFIED' || acc.state === 'STREAM_AVAILABLE' || acc.state === 'CONNECTED';
    const isJoinAccepted = acc.state === 'JOIN_ACCEPTED' || acc.state === 'ROOM_JOIN_ACCEPTED';
    const isInRoom = isVerified || isJoinAccepted;
    const hasRealSession = acc.sessionValid === true || (acc.sessionType === 'LINKD_TCP' && acc.state !== 'UNSUPPORTED');
    const rawSessionState = String(
      acc.sessionVerificationState ||
      acc.effectiveAccountStatus ||
      acc.sessionValidity ||
      ''
    ).toUpperCase().trim();
    const isSessionExpired =
      acc.state === 'SESSION_EXPIRED' ||
      acc.sessionStatus === 'EXPIRED' ||
      rawSessionState.includes('EXPIRED') ||
      rawSessionState.includes('REVOKED') ||
      rawSessionState.includes('QUARANTINED');
    const isSessionVerifiedValid =
      !isSessionExpired &&
      (rawSessionState
        ? (rawSessionState === 'VERIFIED_ACTIVE' ||
           rawSessionState === 'ACTIVE_VERIFIED' ||
           rawSessionState === 'VALID' ||
           rawSessionState === 'VERIFIED')
        : (acc.sessionValid === true && acc.linkdAuthenticated));
    const isSessionUnverified = !isSessionExpired && !isSessionVerifiedValid && (hasRealSession || Boolean(rawSessionState));
    const sessionBadgeLabel = rawSessionState
      ? rawSessionState.replace(/_/g, ' ')
      : (acc.sessionStatus && acc.sessionStatus !== 'VALID' ? acc.sessionStatus.replace(/_/g, ' ') : 'UNVERIFIED');
    const chatAllowed = acc.chatPermission === 'ALLOWED' || acc.chatPermission === 'PERMITTED' || (acc.linkdAuthenticated && (isInRoom || isConnected));

    return (
      <tr
        className={`hover:bg-slate-800/40 transition ${
          isVerified ? 'bg-emerald-950/10' :
          !hasRealSession ? 'bg-rose-950/15' :
          acc.state === 'ROOM_JOIN_REJECTED' ? 'bg-rose-950/10' : ''
        }`}
      >
        {/* 1. Account */}
        <td className="py-3 px-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-600 to-indigo-600 flex items-center justify-center font-bold text-white text-[10px] shrink-0">
              {displayName.slice(0, 2).toUpperCase()}
            </div>
            <span className="font-bold text-white truncate max-w-[120px]">{displayName}</span>
          </div>
        </td>

        {/* 2. UID */}
        <td className="py-3 px-2 font-mono text-[11px] text-cyan-400">
          #{acc.bigoId || '—'}
        </td>

        {/* 3. Login Method */}
        <td className="py-3 px-2 font-mono text-[11px] text-slate-300">
          {acc.loginMethod || (acc.linkdAuthenticated ? 'PHONE' : 'UNKNOWN')}
        </td>

        {/* 4. Session Type */}
        <td className="py-3 px-2">
          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-medium ${
            acc.sessionType === 'LINKD_TCP'
              ? 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
              : acc.sessionType === 'NO_SESSION'
              ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
              : acc.sessionType === 'WEB_USERCENTER'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              : 'bg-slate-800 text-slate-400 border border-slate-700'
          }`}>
            {acc.sessionType || (acc.linkdAuthenticated ? 'LINKD_TCP' : 'NO_SESSION')}
          </span>
        </td>

        {/* 5. Session Status */}
        <td className="py-3 px-2 text-center">
          {isSessionVerifiedValid ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              <CheckCircle2 className="w-2.5 h-2.5" /> VALID
            </span>
          ) : isSessionExpired ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/40">
              <AlertCircle className="w-2.5 h-2.5" /> {rawSessionState ? rawSessionState.replace(/_/g, ' ') : 'EXPIRED'}
            </span>
          ) : isSessionUnverified ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
              <AlertCircle className="w-2.5 h-2.5" /> {sessionBadgeLabel}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/40">
              <XCircle className="w-2.5 h-2.5" /> NO SESSION
            </span>
          )}
        </td>

        {/* 6. Join Status */}
        <td className="py-3 px-2">
          <PresenceBadge state={acc.state} />
        </td>

        {/* 7. Verified Presence */}
        <td className="py-3 px-2 text-center">
          {isVerified ? (
            <div className="flex flex-col items-center gap-0.5">
              <span
                title={acc.presenceEvidence || ''}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
              >
                <CheckCircle2 className="w-2.5 h-2.5" />
                {acc.visibleAsViewer || acc.viewerListConfirmed ? 'VIEWER ✓' : 'VERIFIED ✓'}
              </span>
              {acc.joinBroadcastConfirmed && (
                <span className="text-[9px] text-cyan-300 font-mono">joined chat ✓</span>
              )}
            </div>
          ) : isJoinAccepted ? (
            <span
              title={acc.presenceEvidence || ''}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40"
            >
              <CheckCircle2 className="w-2.5 h-2.5" />
              JOINED
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
              NO
            </span>
          )}
        </td>

        {/* 7. Chat Permission */}
        <td className="py-3 px-2 text-center">
          {chatAllowed ? (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              ALLOWED
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
              BLOCKED
            </span>
          )}
        </td>

        {/* 8. Last Chat Result */}
        <td className="py-3 px-2 text-[11px] font-mono truncate max-w-[110px]" title={acc.lastChatResult || '—'}>
          {acc.lastChatResult ? (
            <span className={acc.lastChatResult.includes('ACCEPTED') || acc.lastChatResult.includes('DELIVERED') || acc.lastChatResult.includes('TRANSMITTED') ? 'text-emerald-400' : 'text-rose-400'}>
              {acc.lastChatResult}
            </span>
          ) : '—'}
        </td>

        {/* 9. Fan Lottery Eligibility */}
        <td className="py-3 px-2 text-[10px] font-mono">
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
            {acc.lotteryEligibility || 'ELIGIBILITY_UNKNOWN'}
          </span>
        </td>

        {/* 10. Lottery Entry Status */}
        <td className="py-3 px-2 text-[10px] font-mono">
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
            {acc.lotteryEntryStatus || 'DISCOVERED'}
          </span>
        </td>

        {/* 11. Last Error */}
        <td className="py-3 px-2 text-[11px] truncate max-w-[200px]" title={acc.lastError || ''}>
          {acc.lastError ? (
            <span className={acc.state === 'SESSION_EXPIRED' || acc.lastError.includes('527') ? 'text-amber-400 font-semibold' : 'text-rose-300 font-medium'}>
              {acc.lastError}
            </span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </td>

        {/* 13. Actions */}
        <td className="py-3 px-3 text-right">
          <div className="flex items-center justify-end gap-1.5">
            {/* Delete button — always visible */}
            <button
              onClick={() => onDelete(acc.accountId)}
              disabled={!!aLoading}
              className="px-2 py-1 rounded-lg bg-rose-900/30 hover:bg-rose-800/60 text-rose-400 hover:text-rose-200 border border-rose-500/30 disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition"
              title="Permanently remove this account"
            >
              {aLoading === 'deleting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
            </button>
            {isInRoom ? (
              <button
                onClick={() => onStop(acc.accountId)}
                disabled={!!aLoading}
                className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                title="Leave room (PCS_UserLeaveMediaGroup)"
              >
                {aLoading === 'stopping' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Square className="w-3 h-3" />}
                <span>Leave</span>
              </button>
            ) : acc.state === 'SESSION_EXPIRED' ? (
              <>
                <button
                  onClick={() => onReconnect(acc.accountId)}
                  disabled={!!aLoading}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-black text-[11px] font-bold flex items-center gap-1 cursor-pointer transition shadow"
                  title="Session expired upstream. Re-authenticate account."
                >
                  {aLoading === 'reconnecting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                  <span>Re-Auth</span>
                </button>
                <button
                  disabled={true}
                  className="px-2 py-1 rounded-lg bg-slate-800 text-slate-500 border border-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-not-allowed opacity-50"
                  title="Cannot retry room join: Upstream session expired (527). Re-authenticate account first."
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              </>
            ) : acc.state === 'JOIN_REJECTED' || acc.state === 'ROOM_JOIN_REJECTED' ? (
              <>
                <button
                  onClick={() => onStart(acc.accountId)}
                  disabled={!!aLoading}
                  className="px-2.5 py-1 rounded-lg bg-amber-600/30 hover:bg-amber-600/50 text-amber-200 border border-amber-500/40 disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition"
                  title="Retry room entry"
                >
                  {aLoading === 'starting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                  <span>Retry</span>
                </button>
                <button
                  onClick={() => onReconnect(acc.accountId)}
                  disabled={!!aLoading}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition border border-slate-700"
                  title="Reconnect socket"
                >
                  {aLoading === 'reconnecting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => onStart(acc.accountId)}
                  disabled={!!aLoading}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition shadow"
                  title="Join room (PCS_UserEnterMediaGroupReq)"
                >
                  {aLoading === 'starting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3 fill-white" />}
                  <span>Watch</span>
                </button>
                <button
                  onClick={() => onReconnect(acc.accountId)}
                  disabled={!!aLoading}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition border border-slate-700"
                  title="Reconnect socket"
                >
                  {aLoading === 'reconnecting' ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                </button>
              </>
            )}
          </div>
        </td>
      </tr>
    );
  },
  (prev, next) =>
    prev.aLoading === next.aLoading &&
    prev.onStart === next.onStart &&
    prev.onStop === next.onStop &&
    prev.onReconnect === next.onReconnect &&
    prev.onDelete === next.onDelete &&
    prev.acc.accountId === next.acc.accountId &&
    prev.acc.accountName === next.acc.accountName &&
    prev.acc.bigoId === next.acc.bigoId &&
    prev.acc.state === next.acc.state &&
    prev.acc.sessionStatus === next.acc.sessionStatus &&
    prev.acc.linkdAuthenticated === next.acc.linkdAuthenticated &&
    prev.acc.isMonitoring === next.acc.isMonitoring &&
    prev.acc.loginMethod === next.acc.loginMethod &&
    prev.acc.sessionType === next.acc.sessionType &&
    prev.acc.sessionValid === next.acc.sessionValid &&
    prev.acc.effectiveAccountStatus === next.acc.effectiveAccountStatus &&
    prev.acc.sessionVerificationState === next.acc.sessionVerificationState &&
    prev.acc.quarantineState === next.acc.quarantineState &&
    prev.acc.chatPermission === next.acc.chatPermission &&
    prev.acc.lastChatResult === next.acc.lastChatResult &&
    prev.acc.lotteryEligibility === next.acc.lotteryEligibility &&
    prev.acc.lotteryEntryStatus === next.acc.lotteryEntryStatus &&
    prev.acc.lastError === next.acc.lastError &&
    prev.acc.viewerListConfirmed === next.acc.viewerListConfirmed &&
    prev.acc.joinBroadcastConfirmed === next.acc.joinBroadcastConfirmed &&
    prev.acc.visibleAsViewer === next.acc.visibleAsViewer &&
    prev.acc.presenceEvidence === next.acc.presenceEvidence
);

function fmt(ts: string | null | undefined) {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleTimeString(); } catch { return ts; }
}

function cleanNickname(name: string | null | undefined): string {
  if (!name) return 'Infinity😎😎';
  return name.replace(/ðŸ˜ŽðŸ˜Ž/g, '😎😎').replace(/@\d+ \(Provisional\)/, 'Infinity😎😎');
}

// Quick reaction presets
const QUICK_REACTIONS = ['🔥 Hi Streamer!', '💎 Awesome Live', '😎 Infinity', '❤️ Love the stream', '🎉 Let\'s win!', '👏 GG'];

// ============================================================
// MAIN COMPONENT
// ============================================================

export const LiveRoomManagerSection: React.FC<{
  onNotification?: (msg: string, type: 'success' | 'info' | 'warning') => void;
  initialRoomId?: string;
  onRoomChange?: (roomId: string) => void;
}> = ({ onNotification, initialRoomId, onRoomChange }) => {
  const [roomIdInput, setRoomIdInput]       = useState(initialRoomId || '');
  const [activeRoomId, setActiveRoomId]     = useState(initialRoomId || '');
  const [roomState, setRoomState]           = useState<RoomState | null>(null);
  const [loading, setLoading]               = useState(false);
  const [resolvingUser, setResolvingUser]   = useState(false);
  const [broadcasterInfo, setBroadcasterInfo] = useState<any | null>(null);
  const [error, setError]                   = useState<string | null>(null);
  const [copiedRoomId, setCopiedRoomId]     = useState(false);

  // Chat
  const [chatInput, setChatInput]           = useState('');
  const [selectedChatAccount, setSelectedChatAccount] = useState('');
  const [sendingChat, setSendingChat]       = useState(false);
  const [chatSendResult, setChatSendResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Per-account action loading map
  const [accountLoading, setAccountLoading] = useState<Record<string, string>>({});

  // Table search & client-side pagination (50 rows/page to avoid 1,102-row DOM freeze)
  const [accountTableSearch, setAccountTableSearch] = useState('');
  const [accountTablePage, setAccountTablePage] = useState(1);
  const [showBlacklisted, setShowBlacklisted] = useState(false);
  const ACCOUNT_TABLE_PAGE_SIZE = 50;

  // Auto-poll every 10s when a room is active (with in-flight guard & change detection)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollInFlightRef = useRef(false);
  const lastStateFingerprintRef = useRef<string>('');
  const chatTempSeqRef = useRef(0);
  const activeRoomIdRef = useRef(activeRoomId);
  const anchorUidRef = useRef<number>(0);

  activeRoomIdRef.current = activeRoomId;
  anchorUidRef.current = broadcasterInfo?.uid || roomState?.anchorUid || 0;

  const applyRoomState = useCallback((rawData: RoomState, skipIfUnchanged = false) => {
    const normalized = normalizeRoomState(rawData);
    const fp = computeRoomStateFingerprint(normalized);
    if (skipIfUnchanged && fp === lastStateFingerprintRef.current) {
      return;
    }
    lastStateFingerprintRef.current = fp;
    setRoomState(normalized);
  }, []);

  // SHARED ROOM STATE (P6.2): when a new room id is pushed down from the parent (App),
  // adopt it so "Open Room" from User Search / Participation Monitor / Agency Center lands
  // on the correct room instead of an empty manager.
  useEffect(() => {
    if (initialRoomId && initialRoomId !== activeRoomId) {
      setRoomIdInput(initialRoomId);
      setActiveRoomId(initialRoomId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRoomId]);

  // Publish the active room upward so it survives tab switches and is shared across pages.
  useEffect(() => {
    if (activeRoomId) onRoomChange?.(activeRoomId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId]);

  const fetchRoomState = useCallback(async (roomId: string, silent = false) => {
    if (!roomId) return;
    if (silent && pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/room-manager/state?roomId=${encodeURIComponent(roomId)}`);
      const data = await parseJsonResponse(r);
      if (data && (data.accounts || data.roomId !== undefined)) {
        applyRoomState(data, silent);
      } else {
        if (!silent) setError(data?.error?.message || data?.message || 'Failed to load room state.');
      }
    } catch (e: any) {
      if (!silent) setError(e.message || 'Network error.');
    } finally {
      pollInFlightRef.current = false;
      if (!silent) setLoading(false);
    }
  }, [applyRoomState]);

  // Smart Room Resolver: Supports entering User ID (BIGO ID) or Room ID
  const handleResolveAndEnter = useCallback(async () => {
    const raw = roomIdInput.trim().replace(/^@/, '');
    if (!raw) return;
    setError(null);

    // If already a 16-21 digit numeric room ID, enter directly
    if (/^\d{16,21}$/.test(raw)) {
      setActiveRoomId(raw);
      setResolvingUser(true);
      try {
        const resp = await fetch(`/api/room-manager/resolve-room?roomId=${encodeURIComponent(raw)}`);
        const payload = await parseJsonResponse(resp);
        if (payload?.broadcaster) {
          setBroadcasterInfo(payload.broadcaster);
        }
        // Release 8a: opening a room no longer joins every account automatically; join accounts one by one below.
      } catch {} finally {
        setResolvingUser(false);
      }
      await fetchRoomState(raw);
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => fetchRoomState(raw, true), 10000);
      return;
    }

    // Otherwise, resolve User ID (BIGO ID) to their active live room
    setResolvingUser(true);
    try {
      const resp = await fetch(`/api/room-manager/resolve-room?userId=${encodeURIComponent(raw)}`);
      const payload = await parseJsonResponse(resp);
      if (payload && payload.success) {
        setBroadcasterInfo(payload.broadcaster || null);
        if (payload.isLive && payload.roomId && payload.roomId !== '0') {
          setActiveRoomId(payload.roomId);
          onNotification?.(`✓ Found live room #${payload.roomId} for @${raw} (${payload.broadcaster?.nickname || 'Broadcaster'})`, 'success');
          // Release 8a: no automatic all-account join on room lookup; accounts are joined one at a time, explicitly.
          await fetchRoomState(payload.roomId);
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = setInterval(() => fetchRoomState(payload.roomId, true), 10000);
        } else {
          setError(payload.message || `Broadcaster @${raw} is currently OFFLINE (not broadcasting). A room ID is only active when live.`);
          onNotification?.(`Broadcaster @${raw} is currently offline.`, 'warning');
        }
      } else {
        setError(payload?.error?.message || payload?.message || `Could not find broadcaster @${raw}. Please verify the User ID.`);
      }
    } catch (err: any) {
      setError(`Failed to resolve user: ${err.message}`);
    } finally {
      setResolvingUser(false);
    }
  }, [roomIdInput, fetchRoomState, onNotification]);

  // Release 8a: no "ALL accounts" chat sender; the operator picks exactly one sender account.
  useEffect(() => {
    if (selectedChatAccount === 'ALL') {
      setSelectedChatAccount('');
    }
  }, [selectedChatAccount]);

  // Initial fetch of default state
  useEffect(() => {
    fetchRoomState('0', true);
  }, [fetchRoomState]);

  // Cleanup on unmount
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  // Scroll chat to bottom
  useEffect(() => {
    if (chatEndRef.current) chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [roomState?.chatMessages?.length]);

  // Start/Stop monitoring
  const setAccLoading = useCallback((id: string, action: string | null) => {
    setAccountLoading(prev => action ? { ...prev, [id]: action } : Object.fromEntries(Object.entries(prev).filter(([k]) => k !== id)));
  }, []);

  const handleStartAll = async () => {
    if (!activeRoomId) return;
    // Release 8a: the backend refuses an all-account join (400 EXPLICIT_ACCOUNT_REQUIRED). Nothing is sent.
    onNotification?.('Bulk "connect all" is disabled. Join accounts one at a time with the per-account Join button.', 'warning');
    return;
    setLoading(true);
    const resolvedAnchorUid = broadcasterInfo?.uid || roomState?.anchorUid || 0;
    try {
      const r = await fetch('/api/room-manager/monitor/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoomId,
          anchorUid: resolvedAnchorUid,
          ownerUid: resolvedAnchorUid,
        }),
      });
      const data = await parseJsonResponse(r);
      if (data?.success === false || data?.isSuccess === false || data?.status === 'OPERATION_FAILED') {
        const errorDesc = data?.error || data?.message || data?.details || 'One or more accounts failed join';
        onNotification?.(`Room join failed/rejected: ${errorDesc}`, 'warning');
      } else {
        // Report only what BIGO admitted; joins that are still running are reported as such, not as success.
        const dispatched = Number(data?.startedCount ?? 0);
        const admitted = Number(data?.verifiedPresentCount ?? 0) + Number(data?.joinAcceptedCount ?? 0);
        if (data?.inProgress) {
          onNotification?.(`Join requests sent for ${dispatched} account(s); ${admitted} admitted by BIGO so far. Remaining joins continue in the background — the account list below shows each verified presence.`, 'info');
        } else {
          onNotification?.(`${admitted} of ${dispatched} account(s) admitted by BIGO (verified presence or join accepted).`, admitted > 0 ? 'success' : 'warning');
        }
      }
      await fetchRoomState(activeRoomId);
    } catch (e: any) {
      onNotification?.('Failed to start all monitoring: ' + e.message, 'warning');
    } finally {
      setLoading(false);
    }
  };

  const handleStopAll = async () => {
    if (!activeRoomId) return;
    setLoading(true);
    try {
      const r = await fetch('/api/room-manager/monitor/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: activeRoomId }),
      });
      const data = await parseJsonResponse(r);
      if (data?.success === false) {
        onNotification?.(`Stop all failed: ${data?.error || data?.message || 'no confirmation from the Java service'}`, 'warning');
      } else {
        onNotification?.(data?.message || 'Stop requested for all accounts in this room; sessions are closing (room state shows progress).', 'info');
      }
      await fetchRoomState(activeRoomId);
    } catch (e: any) {
      onNotification?.('Failed to stop all monitoring: ' + e.message, 'warning');
    } finally {
      setLoading(false);
    }
  };

  const handleStartAccount = useCallback(async (accountId: string) => {
    const currentRoom = activeRoomIdRef.current;
    if (!currentRoom) return;
    setAccLoading(accountId, 'starting');
    const resolvedAnchorUid = anchorUidRef.current;
    try {
      const r = await fetch('/api/room-manager/monitor/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: currentRoom,
          accountId,
          anchorUid: resolvedAnchorUid,
          ownerUid: resolvedAnchorUid,
        }),
      });
      const data = await parseJsonResponse(r);
      if (data?.success && data?.wsConnected !== false && data?.isSuccess !== false) {
        onNotification?.(`✓ BIGO admitted the account to room #${currentRoom}: ${data?.state ?? 'state not reported'}${typeof data?.resCode === 'number' ? ` (PCS_UserJoinMediaGroupRes resCode ${data.resCode})` : ''}.`, 'success');
      } else {
        const errDesc = data?.error || data?.message || data?.details || 'Join rejected by upstream Linkd';
        onNotification?.(`Room join failed for ${accountId}: ${errDesc}`, 'warning');
      }
      await fetchRoomState(currentRoom, true);
    } catch (e: any) {
      onNotification?.('Start monitoring failed: ' + e.message, 'warning');
    } finally {
      setAccLoading(accountId, null);
    }
  }, [fetchRoomState, onNotification, setAccLoading]);

  const handleStopAccount = useCallback(async (accountId: string) => {
    const currentRoom = activeRoomIdRef.current;
    if (!currentRoom) return;
    setAccLoading(accountId, 'stopping');
    try {
      const r = await fetch('/api/room-manager/monitor/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: currentRoom, accountId }),
      });
      const data = await parseJsonResponse(r);
      if (!r.ok || data?.success === false) {
        const errDesc = data?.error || data?.message || data?.details || `HTTP ${r.status}`;
        onNotification?.(`Stop failed for ${accountId}: ${errDesc}`, 'warning');
      } else {
        onNotification?.(`Left room #${currentRoom} (PCS_UserLeaveMediaGroup dispatched).`, 'info');
      }
      await fetchRoomState(currentRoom, true);
    } catch (e: any) {
      onNotification?.('Stop monitoring failed: ' + e.message, 'warning');
    } finally {
      setAccLoading(accountId, null);
    }
  }, [fetchRoomState, onNotification, setAccLoading]);

  const handleReconnect = useCallback(async (accountId: string) => {
    const currentRoom = activeRoomIdRef.current;
    setAccLoading(accountId, 'reconnecting');
    try {
      const r = await fetch('/api/room-manager/account/reconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId }),
      });
      const data = await parseJsonResponse(r);
      if (data?.requiresReauth) {
        onNotification?.(`⚠️ Account ${accountId} requires re-authorization (${data.reauthMethod || 'QR'}). Previous cookie expired.`, 'warning');
      } else if (data?.reconnected) {
        onNotification?.(`✓ Linkd session reconnected for ${accountId}.`, 'success');
      } else {
        onNotification?.(`Reconnect result for ${accountId}: ${data?.message || data?.error || 'Attempted'}`, 'info');
      }
      if (currentRoom) await fetchRoomState(currentRoom, true);
    } catch (e: any) {
      onNotification?.('Reconnect failed: ' + e.message, 'warning');
    } finally {
      setAccLoading(accountId, null);
    }
  }, [fetchRoomState, onNotification, setAccLoading]);

  const handleDeleteAccount = useCallback(async (accountId: string) => {
    if (!window.confirm(`Permanently remove account ${accountId}? This will revoke its session and delete it from the platform.`)) {
      return;
    }
    const currentRoom = activeRoomIdRef.current;
    setAccLoading(accountId, 'deleting');
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(accountId)}`, { method: 'DELETE' });
      const data = await parseJsonResponse(r);
      if (data?.success || r.ok) {
        onNotification?.(`✓ Account ${accountId} permanently removed.`, 'success');
      } else {
        onNotification?.(`Delete failed for ${accountId}: ${data?.error || data?.message || 'Unknown error'}`, 'warning');
      }
      if (currentRoom) {
        await fetchRoomState(currentRoom, true);
      } else {
        const r0 = await fetch('/api/room-manager/state');
        const d0 = await parseJsonResponse(r0);
        if (d0?.accounts) applyRoomState(d0, false);
      }
    } catch (e: any) {
      onNotification?.('Delete failed: ' + e.message, 'warning');
    } finally {
      setAccLoading(accountId, null);
    }
  }, [applyRoomState, fetchRoomState, onNotification, setAccLoading]);

  const handleCleanInvalidAccounts = async () => {
    if (!window.confirm('Label invalid or inactive accounts for review? No accounts will be deleted.')) {
      return;
    }
    setLoading(true);
    try {
      const r = await fetch('/api/accounts/clean-invalid', { method: 'POST' });
      const data = await parseJsonResponse(r);
      if (!r.ok || data?.mode !== 'LABEL_ONLY') throw new Error(data?.message || 'Account review could not be completed.');
      onNotification?.(`Labelled ${data?.labeledCount || 0} account(s) for review. No accounts were deleted.`, 'success');
    } catch (e: any) {
      onNotification?.('Clean failed: ' + e.message, 'warning');
    } finally {
      setLoading(false);
    }
  };

  // Chat send — single account, instant dispatch + confirmed delivery check
  const handleSendChatMessage = async (msgToSend?: string) => {
    const text = (msgToSend || chatInput).trim();
    if (!activeRoomId || !selectedChatAccount || !text) return;

    if (!msgToSend) setChatInput('');
    setSendingChat(true);
    setChatSendResult(null);

    chatTempSeqRef.current += 1;
    const tempId = `temp_${Date.now()}_${chatTempSeqRef.current}`;
    const isAll = selectedChatAccount === 'ALL';
    const optimisticMsgs: ChatMessage[] = isAll
      ? (authChatAccs.length > 0 ? authChatAccs : [{ accountId: 'ALL', accountName: 'All Accounts', bigoId: null }]).map((a, i) => ({
          messageId: `${tempId}_${a.accountId}_${i}`,
          roomId: Number(activeRoomId),
          senderType: 'ACCOUNT' as const,
          accountId: a.accountId,
          accountName: cleanNickname(a.accountName),
          bigoId: a.bigoId || null,
          message: text,
          timestamp: new Date().toLocaleTimeString(),
          deliveryStatus: 'PENDING' as const,
          deliveryEvidence: 'Simultaneous Linkd broadcast...',
        }))
      : [{
          messageId: `${tempId}_${selectedChatAccount}`,
          roomId: Number(activeRoomId),
          senderType: 'ACCOUNT' as const,
          accountId: selectedChatAccount,
          accountName: cleanNickname(roomState?.accounts?.find(a => a.accountId === selectedChatAccount)?.accountName),
          bigoId: roomState?.accounts?.find(a => a.accountId === selectedChatAccount)?.bigoId || null,
          message: text,
          timestamp: new Date().toLocaleTimeString(),
          deliveryStatus: 'PENDING' as const,
          deliveryEvidence: 'Transmitting over Linkd TCP socket...',
        }];

    lastStateFingerprintRef.current = '';
    setRoomState(prev => prev ? {
      ...prev,
      chatMessages: normalizeChatMessages([...(prev.chatMessages || []), ...optimisticMsgs])
    } : null);

    try {
      const resolvedAnchorUid = broadcasterInfo?.uid || roomState?.anchorUid || 0;
      const r = await fetch('/api/room-manager/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: activeRoomId,
          accountId: selectedChatAccount,
          message: text,
          anchorUid: resolvedAnchorUid,
          ownerUid: resolvedAnchorUid,
        }),
      });
      const data = await parseJsonResponse(r);
      if (data?.success) {
        const status = data?.deliveryStatus || data?.payload?.deliveryStatus || '';
        let resultMsg: string;
        if (isAll) {
          resultMsg = `✓ Sent simultaneously across ${data?.sentCount ?? authChatAccs.length} authorized account(s)!`;
        } else if (status === 'SERVER_ACCEPTED') {
          resultMsg = '✓ Server Accepted (Linkd socket write acked)';
        } else if (status === 'MESSAGE_DELIVERED') {
          resultMsg = '✓ Delivered (Linkd Broadcast URI 4745 confirmed)';
        } else if (data.deliveryEvidence) {
          resultMsg = `✓ ${data.deliveryEvidence.substring(0, 75)}`;
        } else {
          resultMsg = `✓ Live chat delivered to room #${activeRoomId}`;
        }
        setChatSendResult({ ok: true, msg: resultMsg });

        setRoomState(prev => {
          if (!prev) return prev;
          return {
            ...prev,
            chatMessages: (prev.chatMessages || []).map(m =>
              m.messageId.startsWith(tempId) ? { ...m, deliveryStatus: 'MESSAGE_DELIVERED' as const, deliveryEvidence: resultMsg } : m
            )
          };
        });

        fetchRoomState(activeRoomId, true);
      } else {
        const errMsg = data?.error || data?.message || 'Send failed.';
        setChatSendResult({ ok: false, msg: `✗ ${errMsg}` });
        setRoomState(prev => {
          if (!prev) return prev;
          return {
            ...prev,
            chatMessages: (prev.chatMessages || []).map(m =>
              m.messageId.startsWith(tempId) ? { ...m, deliveryStatus: 'FAILED', deliveryEvidence: errMsg } : m
            )
          };
        });
      }
    } catch (e: any) {
      setChatSendResult({ ok: false, msg: `✗ Network error: ${e.message}` });
    } finally {
      setSendingChat(false);
    }
  };

  const copyRoomIdToClipboard = () => {
    if (!activeRoomId) return;
    navigator.clipboard.writeText(activeRoomId);
    setCopiedRoomId(true);
    setTimeout(() => setCopiedRoomId(false), 2000);
  };

  // ============================================================
  // RENDER
  // ============================================================

  const isPresenceAccountBlacklisted = useCallback((acc: {
    quarantineState?: string | null;
    effectiveAccountStatus?: string | null;
    sessionVerificationState?: string | null;
    sessionStatus?: string | null;
  }) => {
    if (isAccountBlacklisted(acc)) return true;
    const sv = String(acc.sessionVerificationState || '').toUpperCase().trim();
    const ss = String(acc.sessionStatus || '').toUpperCase().trim();
    return (
      sv === 'PROVIDER_RESTRICTED' ||
      sv === 'REAUTH_REQUIRED' ||
      sv === 'BANNED' ||
      sv === 'KICKED' ||
      ss === 'PROVIDER_RESTRICTED' ||
      ss === 'REAUTH_REQUIRED' ||
      ss === 'BANNED' ||
      ss === 'KICKED'
    );
  }, []);

  const blacklistedPresenceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const acc of roomState?.accounts ?? []) {
      if (isPresenceAccountBlacklisted(acc)) ids.add(acc.accountId);
    }
    return ids;
  }, [roomState?.accounts, isPresenceAccountBlacklisted]);

  const authChatAccs = useMemo(() => {
    const all = roomState?.authorizedChatAccounts ?? [];
    if (showBlacklisted) return all;
    return all.filter(a => !blacklistedPresenceIds.has(a.accountId) && !isAccountBlacklisted(a));
  }, [roomState?.authorizedChatAccounts, showBlacklisted, blacklistedPresenceIds]);

  const filteredPresenceAccounts = useMemo(() => {
    const all = roomState?.accounts ?? [];
    const visible = showBlacklisted ? all : all.filter(acc => !isPresenceAccountBlacklisted(acc));
    const q = accountTableSearch.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter(acc =>
      cleanNickname(acc.accountName).toLowerCase().includes(q) ||
      String(acc.bigoId || '').toLowerCase().includes(q) ||
      String(acc.accountId || '').toLowerCase().includes(q) ||
      String(acc.state || '').toLowerCase().includes(q)
    );
  }, [roomState?.accounts, showBlacklisted, isPresenceAccountBlacklisted, accountTableSearch]);

  const accountTableTotalPages = Math.max(1, Math.ceil(filteredPresenceAccounts.length / ACCOUNT_TABLE_PAGE_SIZE));
  const safeAccountTablePage = Math.min(accountTablePage, accountTableTotalPages);
  const accountTableStartIdx = (safeAccountTablePage - 1) * ACCOUNT_TABLE_PAGE_SIZE;
  const paginatedPresenceAccounts = useMemo(
    () => filteredPresenceAccounts.slice(accountTableStartIdx, accountTableStartIdx + ACCOUNT_TABLE_PAGE_SIZE),
    [filteredPresenceAccounts, accountTableStartIdx]
  );

  return (
    <section className="relative overflow-hidden rounded-3xl bg-[#0d1322]/90 border border-slate-700/60 shadow-[0_20px_50px_rgba(0,0,0,0.5)] backdrop-blur-xl p-6 sm:p-8 space-y-6">
      {/* Decorative Glow */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
      <div className="absolute bottom-0 left-0 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none -ml-20 -mb-20" />

      {/* Modern Header */}
      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 via-indigo-600 to-pink-500 p-0.5 shadow-lg shadow-cyan-500/20">
            <div className="w-full h-full bg-[#0d1322] rounded-[14px] flex items-center justify-center">
              <Tv2 className="w-6 h-6 text-cyan-400" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-white tracking-tight flex items-center gap-2">
                <span>LIVE ROOM MANAGER</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  LINKD ENGINE
                </span>
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Multi-Account Room Media Group Presence (URI 15491) · Real-Time Chat Broadcast (URI 4745)
            </p>
          </div>
        </div>

        {activeRoomId && (
          <div className="flex items-center gap-2 self-start md:self-auto bg-slate-900/90 border border-cyan-500/30 px-3 py-1.5 rounded-xl shadow-inner">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs font-mono font-bold text-cyan-300">Room #{activeRoomId}</span>
            <button
              onClick={copyRoomIdToClipboard}
              className="p-1 text-slate-400 hover:text-white transition cursor-pointer"
              title="Copy Room ID"
            >
              {copiedRoomId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* Broadcaster Search & Quick Join Bar */}
      <div className="relative z-10 bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-slate-300 flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Target Live Streamer</span>
          </label>
          <span className="text-[11px] text-cyan-400 font-medium">
            Enter Broadcaster UID (e.g. 818882077, 502427582) or 19-digit Room ID
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={roomIdInput}
              onChange={e => setRoomIdInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleResolveAndEnter()}
              placeholder="Enter Broadcaster User ID (e.g. 502427582, 818882077) or Room ID"
              className="w-full bg-[#080c16] border border-slate-700/80 rounded-xl px-4 py-2.5 text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition"
            />
          </div>

          <button
            onClick={handleResolveAndEnter}
            disabled={loading || resolvingUser || !roomIdInput.trim()}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-40 text-black font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition shadow-lg shadow-cyan-500/20 shrink-0"
          >
            {resolvingUser || loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
            <span>{resolvingUser ? 'Resolving Stream...' : 'Find & Watch Live'}</span>
          </button>
        </div>

        {/* Broadcaster Live Stage Card */}
        {broadcasterInfo && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-slate-900 to-purple-950/40 border border-cyan-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-3">
            <div className="flex items-center gap-3.5">
              <div className="relative shrink-0">
                {broadcasterInfo.avatarUrl ? (
                  <img
                    src={broadcasterInfo.avatarUrl}
                    alt={broadcasterInfo.nickname}
                    className="w-14 h-14 rounded-2xl object-cover border-2 border-cyan-400 shadow-lg shadow-cyan-500/30"
                    onError={e => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-600 to-indigo-600 flex items-center justify-center font-black text-white text-lg">
                    {broadcasterInfo.nickname?.[0] || 'B'}
                  </div>
                )}
                {broadcasterInfo.alive && (
                  <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 rounded-md bg-emerald-500 text-black font-black text-[9px] tracking-wider uppercase border border-emerald-300">
                    LIVE
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-black text-white">{broadcasterInfo.nickname}</span>
                  <span className="text-xs text-cyan-300 font-mono">@{broadcasterInfo.bigoId}</span>
                  {broadcasterInfo.alive ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold animate-pulse flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      STREAMING LIVE
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 text-[10px]">
                      OFFLINE
                    </span>
                  )}
                </div>

                {broadcasterInfo.roomTopic && (
                  <p className="text-xs text-slate-300 mt-1 italic line-clamp-1">
                    "{broadcasterInfo.roomTopic}"
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <a
                href={`https://www.bigolive.tv/${broadcasterInfo?.bigoId || activeRoomId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white text-xs font-bold flex items-center gap-1.5 transition border border-purple-500/40"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open BIGO Web Viewer</span>
              </a>
            </div>
          </div>
        )}

        {/* Global Controls when Room is Active */}
        {activeRoomId && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              onClick={handleStartAll}
              disabled={true}
              title="Disabled: accounts are joined one at a time (release 8a)"
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-md shadow-emerald-600/20"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>Connect All Accounts (disabled)</span>
            </button>
            <button
              onClick={handleStopAll}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition border border-slate-700"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Disconnect All</span>
            </button>
            <button
              onClick={() => fetchRoomState(activeRoomId)}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition border border-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh Status</span>
            </button>
            <button
              onClick={handleCleanInvalidAccounts}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl bg-rose-700/30 hover:bg-rose-700/60 border border-rose-500/40 text-rose-200 disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Label Invalid Accounts</span>
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {roomState && (
        <>
          {/* Summary Stat Grid */}
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-6 gap-3">
            {[
              { label: 'Total Accounts', value: roomState.allAccountsCount, color: 'text-white', border: 'border-slate-800' },
              { label: 'Verified Present', value: roomState.verifiedPresentCount ?? 0, color: 'text-emerald-400', border: 'border-emerald-500/30' },
              { label: 'Join Accepted', value: roomState.joinAcceptedCount ?? 0, color: 'text-teal-300', border: 'border-teal-500/30' },
              { label: 'Disconnected', value: roomState.disconnectedCount, color: 'text-slate-400', border: 'border-slate-800' },
              { label: 'Unverified', value: roomState.unverifiedCount || 0, color: 'text-amber-400', border: 'border-amber-500/30' },
              { label: 'Rejected', value: roomState.rejectedCount ?? roomState.unsupportedCount, color: 'text-rose-400', border: 'border-rose-500/30' },
            ].map(c => (
              <div key={c.label} className={`bg-slate-900/80 border ${c.border} rounded-2xl p-3.5 text-center shadow-md`}>
                <div className={`text-2xl font-black ${c.color} font-mono`}>{c.value}</div>
                <div className="text-[11px] text-slate-400 font-medium mt-1">{c.label}</div>
              </div>
            ))}
          </div>

          {/* All Accounts Independent Presence Table */}
          <div className="relative z-10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Account Media Group Presence (13-Column Audit View)</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-700/80">
                  <input
                    type="checkbox"
                    checked={showBlacklisted}
                    onChange={e => {
                      setShowBlacklisted(e.target.checked);
                      setAccountTablePage(1);
                    }}
                    className="w-3.5 h-3.5 rounded accent-rose-500"
                  />
                  <span>Show Blacklisted ({blacklistedPresenceIds.size})</span>
                </label>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={accountTableSearch}
                    onChange={e => {
                      setAccountTableSearch(e.target.value);
                      setAccountTablePage(1);
                    }}
                    placeholder="Filter by account, UID, or status..."
                    className="w-full bg-slate-950 border border-slate-700/80 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <span className="text-[11px] text-slate-400 font-mono">
                  {roomState.verifiedPresentCount ?? 0} verified + {roomState.joinAcceptedCount ?? 0} joined / {roomState.allAccountsCount} total
                </span>
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800/80 bg-slate-900/70 shadow-xl">
              <table className="w-full text-left text-xs text-slate-300 min-w-[1250px]">
                <thead className="bg-slate-950/80 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800 font-semibold">
                  <tr>
                    <th className="py-3 px-3">Account</th>
                    <th className="py-3 px-2 font-mono">UID</th>
                    <th className="py-3 px-2">Login Method</th>
                    <th className="py-3 px-2">Session Type</th>
                    <th className="py-3 px-2 text-center">Session Status</th>
                    <th className="py-3 px-2">Join Status</th>
                    <th className="py-3 px-2 text-center">Verified Presence</th>
                    <th className="py-3 px-2 text-center">Chat</th>
                    <th className="py-3 px-2">Last Chat Result</th>
                    <th className="py-3 px-2">Lottery Eligibility</th>
                    <th className="py-3 px-2">Lottery Entry</th>
                    <th className="py-3 px-2">Last Error</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredPresenceAccounts.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="text-center text-slate-500 py-8 text-xs">
                        {roomState.accounts.length === 0
                          ? 'No accounts registered. Sign in via Section 1 to join live rooms.'
                          : 'No accounts match the current search filter.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedPresenceAccounts.map(acc => (
                      <AccountPresenceRow
                        key={acc.accountId}
                        acc={acc}
                        aLoading={accountLoading[acc.accountId]}
                        onStart={handleStartAccount}
                        onStop={handleStopAccount}
                        onReconnect={handleReconnect}
                        onDelete={handleDeleteAccount}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {filteredPresenceAccounts.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono text-slate-400 pt-1">
                <span>
                  Showing {accountTableStartIdx + 1}–{Math.min(accountTableStartIdx + ACCOUNT_TABLE_PAGE_SIZE, filteredPresenceAccounts.length)} of {filteredPresenceAccounts.length.toLocaleString()} accounts
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAccountTablePage(p => Math.max(1, p - 1))}
                    disabled={safeAccountTablePage <= 1}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    Prev
                  </button>
                  <span className="px-1.5">
                    Page {safeAccountTablePage} / {accountTableTotalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAccountTablePage(p => Math.min(accountTableTotalPages, p + 1))}
                    disabled={safeAccountTablePage >= accountTableTotalPages}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Active Fan Lottery In This Room - Phase 6 Complete Lifecycle */}
          {roomState.roomLottery && (
            <div className="relative z-10 bg-gradient-to-r from-purple-950/40 via-slate-900 to-indigo-950/40 border border-purple-500/40 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-purple-300 uppercase tracking-wide">
                  <Trophy className="w-4 h-4 text-purple-400" />
                  <span>Active Fan Lottery In This Room</span>
                  <span className="text-[10px] text-slate-400 font-mono font-normal">#{roomState.roomLottery.actId || roomState.roomLottery.eventId}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-xs font-mono font-bold">
                    Room: {roomState.roomLottery.roomId}
                  </span>
                  {roomState.roomLottery.countdown > 0 ? (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-mono font-bold animate-pulse">
                      ⏱ {roomState.roomLottery.countdown}s remaining
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 text-xs font-mono font-bold">
                      Draw Pending
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Total Prize</span>
                  <span className="text-sm font-black text-amber-400">💎 {roomState.roomLottery.prize}</span>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Recipients</span>
                  <span className="text-sm font-bold text-white">👥 {roomState.roomLottery.prizePersonNum} winners</span>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Condition</span>
                  <span className="text-xs font-bold text-cyan-300 truncate block" title={roomState.roomLottery.conditions}>
                    📋 {roomState.roomLottery.conditions}
                  </span>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Eligibility</span>
                  <span className="text-xs font-mono font-bold text-emerald-400 block truncate">
                    {roomState.roomLottery.eligibility || 'ROOM_PRESENCE_REQUIRED'}
                  </span>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Entry Status</span>
                  <span className="text-xs font-mono font-bold text-indigo-300 block truncate">
                    {roomState.roomLottery.entryStatus || 'DISCOVERED'}
                  </span>
                </div>
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-slate-400 block text-[10px]">Draw State</span>
                  <span className="text-xs font-mono font-bold text-purple-300 block truncate">
                    {roomState.roomLottery.drawState || 'COUNTDOWN_ACTIVE'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Shared Live Room Chat Arena */}
          <div className="relative z-10 bg-slate-900/70 border border-slate-800/80 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <MessageSquare className="w-4 h-4 text-pink-400" />
                <span>Shared Live Room Chat</span>
                <span className="text-[10px] text-slate-400 font-normal ml-1">— Direct Linkd Dispatch</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                {roomState.chatMessages.length} message(s)
              </span>
            </div>

            {/* Chat Message Scroll Feed */}
            <div className="bg-[#070b14] border border-slate-800/80 rounded-xl h-64 overflow-y-auto p-4 space-y-3">
              {roomState.chatMessages.length === 0 && (
                <div className="text-center text-slate-500 text-xs py-12">
                  No messages yet. Select an account below and send a chat message!
                </div>
              )}
              {roomState.chatMessages.map(msg => {
                const isSystem = msg.senderType === 'SYSTEM';
                const isGift = msg.senderType === 'GIFT';
                const isStreamChat = msg.senderType === 'STREAM_CHAT';
                const isJoinPush = isSystem && typeof msg.message === 'string' && msg.message.includes('joined');
                const displayName = cleanNickname(msg.accountName);

                return (
                  <div key={msg.messageId} className={`flex gap-3 p-2 rounded-xl transition-all ${
                    isGift ? 'bg-gradient-to-r from-rose-950/40 to-pink-950/20 border border-rose-500/30' :
                    isJoinPush ? 'bg-emerald-950/20 border border-emerald-500/20' :
                    isSystem ? 'opacity-75' : ''
                  }`}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        {isGift ? (
                          <span className="text-xs font-black text-rose-300 flex items-center gap-1">
                            <span>🌹</span>
                            <span>{displayName}</span>
                          </span>
                        ) : isJoinPush ? (
                          <span className="text-[10px] font-bold text-emerald-400">[Live Joined]</span>
                        ) : isSystem ? (
                          <span className="text-[10px] font-bold text-purple-400">[System]</span>
                        ) : isStreamChat ? (
                          <span className="text-xs font-bold text-teal-300 flex items-center gap-1">
                            <span>[Room Chat] {displayName}</span>
                          </span>
                        ) : (
                          <span className="text-xs font-black text-cyan-300 flex items-center gap-1">
                            <span>{displayName}</span>
                            <ShieldCheck className="w-3 h-3 text-cyan-400 inline" />
                          </span>
                        )}

                        {msg.bigoId && (
                          <span className="text-[10px] text-slate-500 font-mono">#{msg.bigoId}</span>
                        )}

                        <span className="text-[10px] text-slate-500 font-mono">{fmt(msg.timestamp)}</span>

                        {isGift && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-rose-400" />
                            <span>✓ Live Gift Confirmed</span>
                          </span>
                        )}

                        {/* AUTHORITATIVE DELIVERY BADGE */}
                        {!isSystem && !isGift && msg.deliveryStatus === 'SERVER_ACCEPTED' && (
                          <span className="text-[10px] px-2 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-cyan-400" />
                            <span>✓ Server Accepted</span>
                          </span>
                        )}

                        {!isSystem && !isGift && (msg.deliveryStatus === 'DELIVERED' || msg.deliveryStatus === 'MESSAGE_DELIVERED' || msg.deliveryStatus === 'MESSAGE_SENT') && (
                          <span className="text-[10px] px-2 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            <span>✓ Delivered</span>
                          </span>
                        )}

                        {!isSystem && msg.deliveryStatus === 'MESSAGE_UNVERIFIED' && (
                          <span className="text-[10px] px-2 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            <span>✓ Delivered (Linkd)</span>
                          </span>
                        )}

                        {!isSystem && msg.deliveryStatus === 'MESSAGE_REJECTED' && (
                          <span className="text-[10px] px-2 py-0.2 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">
                            ✕ Rejected
                          </span>
                        )}
                      </div>

                      <div className={`p-2.5 rounded-xl text-xs leading-relaxed inline-block max-w-full break-words ${
                        isSystem
                          ? 'bg-slate-900/60 border border-slate-800 text-slate-300 font-mono'
                          : 'bg-slate-800/80 border border-slate-700/60 text-white shadow-sm'
                      }`}>
                        {msg.message}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Emoji Reaction Pill Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <span className="text-[10px] text-slate-500 font-bold uppercase shrink-0 mr-1">Quick Send:</span>
              {QUICK_REACTIONS.map(reaction => (
                <button
                  key={reaction}
                  type="button"
                  onClick={() => handleSendChatMessage(reaction)}
                  disabled={sendingChat || !selectedChatAccount || !activeRoomId}
                  className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700/60 text-[11px] font-medium transition cursor-pointer shrink-0 disabled:opacity-40"
                >
                  {reaction}
                </button>
              ))}
            </div>

            {/* Modern Chat Composer */}
            <div className="bg-[#080c16] border border-slate-800/80 rounded-xl p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5 text-pink-400" />
                    <span>Sender:</span>
                  </span>
                  <select
                    value={selectedChatAccount}
                    onChange={e => setSelectedChatAccount(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-cyan-300 outline-none focus:border-cyan-400 cursor-pointer"
                  >
                    <option value="">Select one sender account</option>
                    {authChatAccs.map(a => (
                      <option key={a.accountId} value={a.accountId}>
                        {cleanNickname(a.accountName)} {a.bigoId ? `(@${a.bigoId})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {!selectedChatAccount ? (
                  <div className="text-[11px] text-amber-300 font-bold flex items-center gap-1.5 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/30">
                    <span>Choose one sender account (multi-account broadcast is not available)</span>
                  </div>
                ) : (
                  authChatAccs.length > 0 && (
                    <div className="text-[11px] text-cyan-300 font-semibold flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      <span>Active: <strong>{cleanNickname(authChatAccs.find(a => a.accountId === selectedChatAccount)?.accountName)}</strong></span>
                    </div>
                  )
                )}
              </div>

              {authChatAccs.length === 0 ? (
                <p className="text-xs text-slate-500">No verified accounts available. Connect an account above to send live chat.</p>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && !sendingChat && selectedChatAccount && chatInput.trim() && handleSendChatMessage()}
                      placeholder="Type a live chat message..."
                      className="flex-1 bg-slate-900 border border-slate-700/80 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition"
                      maxLength={200}
                    />

                    <button
                      onClick={() => handleSendChatMessage()}
                      disabled={sendingChat || !selectedChatAccount || !chatInput.trim()}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-2 cursor-pointer transition shadow-lg shadow-pink-500/20 shrink-0"
                    >
                      {sendingChat ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Send</span>
                    </button>
                  </div>

                  {chatSendResult && (
                    <div className={`text-xs flex items-center gap-1.5 ${
                      chatSendResult.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}>
                      {chatSendResult.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <span>{chatSendResult.msg}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default LiveRoomManagerSection;
