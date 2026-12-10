/**
 * InRoomLotteryView.tsx — BIGO LIVE V62 Dynamic In-Room Fan Lottery
 *
 * Visual/behavioural reference: BIGO LIVE Android screenshots (session_capture/screens/).
 * Layout: LotteryToolsJoinLotteryDialog + LotteryJoinCondView + LotteryToolsButtonView
 *
 * CRITICAL: Every field displayed here comes exclusively from the genuine Java 21
 * /api/lottery/in-room endpoint (VerifiedLotteryEvent). Zero hardcoded prizes,
 * broadcaster names, event IDs, passwords, countdowns, or recipients counts.
 *
 * V62 condition mapping (from Android source):
 *   cond=0 → COLLECT  — "Receive" button (R.string.c0q). Click BEFORE draw countdown.
 *   cond=1 → GIFT     — "Send Gift" (skipped — Diamonds unavailable)
 *   cond=2 → SHARE    — "Share the room" (R.string.d_8)
 *   cond=3 → PASSWORD — "Say the password" (R.string.d_7)
 *   cond=4,5 → FOLLOW — advisory only
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Gift,
  Share2,
  UserPlus,
  MessageSquare,
  Clock,
  Users,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Smartphone,
  Trophy,
  Flame,
  ChevronDown,
  Copy,
  Check,
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES  (mirror com.bigoplatform.lottery.LotteryService.VerifiedLotteryEvent)
// ─────────────────────────────────────────────────────────────────────────────

export interface InRoomLotteryData {
  status: string;
  hasActiveLottery: boolean;
  roomId: string;
  roomIdNum: string | number;
  broadcasterUid: string;
  broadcasterNickname: string | null;
  broadcasterAvatar: string | null;
  officialWebRoomUrl: string;
  officialDeepLinkUrl: string;

  // Only populated when hasActiveLottery=true
  eventId: string | null;
  actualEventId: string | null;
  prizeAmount: number | null;
  prizeCurrency: string | null;
  prizeSummary: string | null;
  recipientsCount: number | null;
  recipientsText: string | null;
  countdown: number;
  drawCountdown: number;
  expirationTime: string | null;
  expiresAt: number | null;
  conditionType: number | null;
  conditionText: string | null;
  conditionLabel: string | null;
  passkey: string | null;
  giftId: number | null;
  meetCondNum: number;
  joinType: number;
  selfDefinePrize: string;
  drawResult: string | null;
  winnerUids: string[];
  verifiedReward: string | null;
  source: string | null;
  verificationStatus: string | null;
  stale: boolean;

  // Android dialog spec
  dialogSpec: {
    androidDialogClass: string;
    topTitle: string;
    conditionSectionTitle: string;
    tipsText: string;
    completedConditionText: string;
    actionRequired: 'COLLECT' | 'GIFT' | 'SHARE' | 'PASSWORD' | 'FOLLOW' | 'NONE';
    actionButtonLabel: string;
  } | null;

  // Participation state (from Java ParticipationRecord)
  participationStatus: string;
  serverConfirmed: boolean;
  roomEntryMarksParticipation: boolean;

  event: Record<string, unknown> | null;
}

interface InRoomLotteryViewProps {
  roomId?: string | number;
  eventId?: string;
  accountId?: string;
  onClose?: () => void;
  embedded?: boolean; // if true, renders inline without overlay
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function formatCountdown(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function condIcon(condType: number | null) {
  switch (condType) {
    case 1: return <Gift className="w-4 h-4" />;
    case 2: return <Share2 className="w-4 h-4" />;
    case 3: return <MessageSquare className="w-4 h-4" />;
    case 4: return <Clock className="w-4 h-4" />;
    default: return <CheckCircle2 className="w-4 h-4" />;
  }
}

function condBadgeColor(condType: number | null): string {
  switch (condType) {
    case 1: return 'bg-pink-500/20 text-pink-200 border-pink-500/30';
    case 2: return 'bg-blue-500/20 text-blue-200 border-blue-500/30';
    case 3: return 'bg-purple-500/20 text-purple-200 border-purple-500/30';
    case 4: return 'bg-teal-500/20 text-teal-200 border-teal-500/30';
    default: return 'bg-green-500/20 text-green-200 border-green-500/30';
  }
}

function statusBadge(participationStatus: string, serverConfirmed: boolean) {
  // V65: Full 6-stage participation status display matching ParticipationRecord.ParticipationState
  if (participationStatus === 'NOT_SUBMITTED' || participationStatus === 'PARTICIPATION_NOT_REQUESTED' || participationStatus === 'ELIGIBILITY_VERIFIED') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-slate-600/50 text-slate-300 border border-slate-500/40">ACTION_REQUIRED</span>;
  }
  if (participationStatus === 'AWAITING_CONFIRMATION' || participationStatus === 'PARTICIPATION_REQUESTED' || participationStatus === 'AWAITING_SERVER_CONFIRMATION') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-300 border border-yellow-500/40 animate-pulse">AWAITING_CONFIRMATION</span>;
  }
  if (participationStatus === 'PARTICIPATION_CONFIRMED' && serverConfirmed) {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 inline-block w-fit">✓ TASK_COMPLETED</span>
        <span className="text-[11px] text-green-300/80 italic leading-tight">The task has been completed. Please wait in the livestreaming for the lottery result.</span>
      </div>
    );
  }
  if (participationStatus === 'WAITING_FOR_DRAW') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40">⏳ WAITING_FOR_DRAW</span>;
  }
  if (participationStatus === 'RESULT_CONFIRMED') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40">📊 RESULT_VERIFIED</span>;
  }
  if (participationStatus === 'REWARD_VERIFIED') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">🏆 REWARD_VERIFIED</span>;
  }
  if (participationStatus === 'UPSTREAM_REQUEST_REJECTED' || participationStatus === 'PARTICIPATION_REJECTED') {
    return <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/40">Rejected</span>;
  }
  return <span className="text-xs px-2 py-0.5 rounded-full bg-slate-600/50 text-slate-400">{participationStatus}</span>;
}

// ─────────────────────────────────────────────────────────────────────────────
// AVATAR
// ─────────────────────────────────────────────────────────────────────────────

const BroadcasterAvatar: React.FC<{ url: string | null; name: string | null; size?: string }> = ({ url, name, size = 'w-12 h-12' }) => {
  const [err, setErr] = useState(false);
  if (url && !err) {
    return (
      <img
        src={url}
        alt={name ?? 'Broadcaster'}
        className={`${size} rounded-full object-cover ring-2 ring-teal-400/40`}
        onError={() => setErr(true)}
      />
    );
  }
  const initials = name ? name.substring(0, 2).toUpperCase() : '??';
  return (
    <div className={`${size} rounded-full bg-gradient-to-br from-teal-500 to-blue-600 flex items-center justify-center ring-2 ring-teal-400/40`}>
      <span className="text-white font-bold text-sm">{initials}</span>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// CONDITION DISPLAY (mirrors LotteryJoinCondView)
// V62: Full interactive COLLECT / SHARE / PASSWORD / GIFT-SKIP / FOLLOW panels
// ─────────────────────────────────────────────────────────────────────────────

interface ConditionPanelProps {
  data: InRoomLotteryData;
  countdown: number; // live ticking countdown from parent
  accountId?: string;
}

const ConditionPanel: React.FC<ConditionPanelProps> = ({ data, countdown, accountId }) => {
  const [receiveRequested, setReceiveRequested] = useState(false);
  const [conditionActionStatus, setConditionActionStatus] = useState<string>('NOT_SUBMITTED');
  const [actionWorking, setActionWorking] = useState(false);
  const [copiedPasskey, setCopiedPasskey] = useState(false);

  const handleCopyPasskey = (passkey: string) => {
    navigator.clipboard.writeText(passkey);
    setCopiedPasskey(true);
    setTimeout(() => setCopiedPasskey(false), 2500);
  };

  // Reset state when the event changes
  useEffect(() => {
    setReceiveRequested(false);
    setConditionActionStatus('NOT_SUBMITTED');
    setCopiedPasskey(false);
  }, [data.eventId]);

  if (!data.hasActiveLottery || data.conditionType == null) {
    return null;
  }

  const condText = data.conditionText ?? data.conditionLabel ?? '—';
  const cond = data.conditionType;
  const isCollect  = cond === 0 || cond === 4; // cond=4 is countdown-based Receive in Android V90 reference
  const isGift     = cond === 1;
  const isShare    = cond === 2;
  const isPassword = cond === 3;
  const isFollow   = cond === 5;

  const handleConditionAction = async (actionType: string) => {
    if (!data?.eventId) return;
    if (actionType === 'COLLECT' && receiveRequested) return; // duplicate guard
    setActionWorking(true);
    try {
      const isShareAction = actionType.startsWith('SHARE');
      const isPassAction = actionType.startsWith('PASSWORD');
      const isCollectAction = actionType === 'COLLECT';

      // Record condition action opened (V62)
      await fetch('/api/lottery/condition-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: data.eventId,
          roomId: data.roomId,
          accountId,
          actionType,
        }),
      });

      // An app/web handoff only navigates the operator; it is not proof that the
      // user shared the stream or sent the passkey. Never submit a completion
      // request just because the link was clicked.
      if (actionType.endsWith('_HANDOFF')) {
        setConditionActionStatus('AWAITING_EXTERNAL_VERIFICATION');
        return;
      }
      if (!accountId) {
        setConditionActionStatus('AUTHORIZATION_REQUIRED');
        return;
      }

      // Submit condition completion attempt (V63 PCS_RoomLotteryFinishCondReq)
      const condRes = await fetch('/api/lottery/finish-condition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: data.eventId,
          roomId: data.roomId,
          accountId,
          condType: data.conditionType,
          content: isPassAction ? (data.passkey || '') : '',
          shareRoom: isShareAction,
        }),
      });
      const r = await condRes.json();
      if (isCollectAction && condRes.ok && r.success === true) {
        // Request success is not evidence of winning or an independently verified draw entry.
        setReceiveRequested(true);
      }
      setConditionActionStatus(condRes.ok && r.success === true
        ? (r.participationStatus || 'CONDITION_REQUEST_ACKNOWLEDGED')
        : 'ACTION_REJECTED');
    } catch {
      // action failed — keep existing state
    } finally {
      setActionWorking(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-600/40 bg-slate-800/60 overflow-hidden">
      {/* Title row — mirrors tv_lottery_tools_join_top_title (hidden or styled for collect if no cond) */}
      {!isCollect && (
        <div className="px-4 pt-3 pb-2 flex items-center gap-2 border-b border-slate-700/40">
          <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
            {data.dialogSpec?.conditionSectionTitle ?? 'Lottery conditions'}
          </span>
          {data.meetCondNum > 0 && (
            <span className="ml-auto text-xs text-slate-400 flex items-center gap-1">
              <Users className="w-3 h-3" /> {data.meetCondNum} met
            </span>
          )}
        </div>
      )}

      <div className="p-4 space-y-3">

        {/* ── COLLECT condition (cond=0 or cond=4) ────────────────────────────────────── */}
        {/* Android LotteryJoinCondView: no condition panel for cond=0.
            Android LotteryToolsButtonView:
            - state y=6: drawCountdown > 0 -> disabled "Receive(MM:SS)"
            - state y=7: drawCountdown <= 0 -> enabled "Receive"
            - state y=8: after click -> disabled "Entered"
        */}
        {isCollect && (
          <div className="space-y-3">
            {/* Countdown running: disabled button with countdown (button state y=6) */}
            {!receiveRequested && countdown > 0 && (
              <button
                disabled
                className="w-full py-2.5 px-4 rounded-lg bg-slate-700 text-slate-400 font-semibold text-sm cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Clock className="w-4 h-4" /> Receive ({formatCountdown(countdown)})
              </button>
            )}
            {/* Countdown finished: enabled Receive button (button state y=7, R.string.c0q) */}
            {!receiveRequested && countdown <= 0 && (
              <button
                disabled={actionWorking || !accountId}
                onClick={() => handleConditionAction('COLLECT')}
                className="w-full py-2.5 px-4 rounded-lg bg-green-600 hover:bg-green-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-lg shadow-green-900/30"
              >
                {actionWorking
                  ? <><RefreshCw className="w-4 h-4 animate-spin" /> Sending Receive request…</>
                  : <><CheckCircle2 className="w-4 h-4" /> Receive</>}
              </button>
            )}
            {/* After collecting: entered state (button state y=8) */}
            {receiveRequested && (
              <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-900/30 border border-emerald-500/40 text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="text-sm font-medium">Receive request accepted — entry and reward still require independent verification</span>
              </div>
            )}
            <p className="text-xs text-slate-500">
              {countdown > 0
                ? "The Receive button unlocks when the countdown reaches 00:00."
                : "Click Receive when available; a successful request is not proof of a draw entry or reward."}
            </p>
          </div>
        )}

        {/* ── GIFT condition (cond=1) — skipped ────────────────────────────── */}
        {isGift && (
          <div className="space-y-2">
            <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border ${condBadgeColor(1)}`}>
              <Gift className="w-4 h-4 shrink-0" />
              <span className="text-sm">
                {condText}
                {data.giftId ? (
                  <span className="ml-2 text-xs opacity-70">(Gift ID: {data.giftId})</span>
                ) : null}
              </span>
            </div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-900/20 border border-amber-500/30 text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="text-xs">Gift condition — skipped (Diamonds required)</span>
            </div>
          </div>
        )}

        {/* ── SHARE condition (cond=2) ──────────────────────────────────────── */}
        {isShare && (
          <div className="space-y-3">
            <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border ${condBadgeColor(2)}`}>
              <Share2 className="w-4 h-4 shrink-0" />
              <span className="text-sm">{condText}</span>
            </div>

            {/* Handoff to Official BIGO LIVE App */}
            <div className="space-y-2">
              <a
                href={data.officialDeepLinkUrl}
                onClick={() => handleConditionAction('SHARE_APP_HANDOFF')}
                className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-lg shadow-blue-900/30"
              >
                <Smartphone className="w-4 h-4 text-cyan-300" /> Open in BIGO App to Share
              </a>
              <a
                href={data.officialWebRoomUrl + '?from=share'}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleConditionAction('SHARE_WEB_HANDOFF')}
                className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors flex items-center justify-center gap-1.5 border border-slate-700/60"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Web Livestream
              </a>
            </div>

            {/* Truthful Status Indicator */}
            {conditionActionStatus === 'PARTICIPATION_CONFIRMED' ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-950/40 border border-emerald-500/30 text-xs text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>The task has been completed. Please wait in the livestreaming for the lottery result.</span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center gap-2 text-amber-300 font-medium">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Official App Handoff Required</span>
                </div>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  BIGO requires room sharing to be executed inside the official livestream. Tap <strong className="text-slate-200">Open in BIGO App to Share</strong>. The system will automatically reconcile your completion status when confirmed by BIGO.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── PASSWORD condition (cond=3) ───────────────────────────────────── */}
        {isPassword && (
          <div className="space-y-3">
            <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border ${condBadgeColor(3)}`}>
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span className="text-sm">{condText}</span>
            </div>

            {/* Passkey display with 1-click Copy button */}
            {data.passkey && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-purple-950/40 border border-purple-500/40">
                <div className="flex flex-col min-w-0">
                  <span className="text-[10px] uppercase font-bold text-purple-300 tracking-wider">Required Passkey</span>
                  <code className="font-mono text-purple-100 font-bold text-base truncate select-all">
                    {data.passkey}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyPasskey(data.passkey || '')}
                  className="px-3 py-1.5 rounded-lg bg-purple-600/80 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition shadow"
                >
                  {copiedPasskey ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-green-300" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy Passkey
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Handoff to Official BIGO LIVE App */}
            <div className="space-y-2">
              <a
                href={data.officialDeepLinkUrl}
                onClick={() => handleConditionAction('PASSWORD_APP_HANDOFF')}
                className="w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 shadow-lg shadow-purple-900/30"
              >
                <Smartphone className="w-4 h-4 text-purple-200" /> Open in BIGO App to Chat
              </a>
              <a
                href={data.officialWebRoomUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleConditionAction('PASSWORD_WEB_HANDOFF')}
                className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors flex items-center justify-center gap-1.5 border border-slate-700/60"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Web Livestream
              </a>
            </div>

            {/* Truthful Status Indicator */}
            {conditionActionStatus === 'PARTICIPATION_CONFIRMED' ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-950/40 border border-emerald-500/30 text-xs text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>The task has been completed. Please wait in the livestreaming for the lottery result.</span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center gap-2 text-amber-300 font-medium">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Official App Handoff Required</span>
                </div>
                <p className="text-slate-400 text-[11px] leading-relaxed">
                  BIGO restricts lottery passkey verification to the live room chat. Copy the passkey above, tap <strong className="text-slate-200">Open in BIGO App to Chat</strong>, and paste it into the broadcaster's room chat. The system will auto-reconcile your completion status when confirmed by BIGO.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── FOLLOW condition (cond=5) ───────────────────────────────────── */}
        {isFollow && (
          <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border ${condBadgeColor(4)}`}>
            <UserPlus className="w-4 h-4 shrink-0" />
            <span className="text-sm">{condText}</span>
          </div>
        )}

        {/* Tips text — matches Android "Tips: Participants must be in the livestream when the lottery drew." */}
        <p className="text-xs text-slate-500 leading-relaxed">
          {data.dialogSpec?.tipsText ?? 'Tips: Participants must be in the livestream when the lottery drew.'}
        </p>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// DRAW RESULT PANEL (mirrors LotteryToolsRewardDialog)
// ─────────────────────────────────────────────────────────────────────────────

const DrawResultPanel: React.FC<{ data: InRoomLotteryData }> = ({ data }) => {
  if (!data.drawResult) return null;

  const isWinner = data.verifiedReward != null && data.winnerUids.length > 0;

  return (
    <div className={`rounded-xl border p-4 space-y-2 ${isWinner ? 'bg-amber-900/20 border-amber-500/40' : 'bg-slate-800/60 border-slate-600/40'}`}>
      <div className="flex items-center gap-2">
        <Trophy className={`w-5 h-5 ${isWinner ? 'text-amber-400' : 'text-slate-400'}`} />
        <span className="font-semibold text-sm">
          {data.drawResult === 'DRAWN' ? 'Draw Complete' : 'Draw Result'}
        </span>
        {isWinner && <span className="ml-auto text-xs text-amber-300 bg-amber-900/40 px-2 py-0.5 rounded-full border border-amber-500/30">🏆 Winner</span>}
      </div>
      {data.verifiedReward && (
        <p className="text-sm text-slate-200">Verified reward: <span className="font-semibold text-emerald-300">{data.verifiedReward}</span></p>
      )}
      {data.winnerUids.length > 0 && (
        <p className="text-xs text-slate-400">Winners: {data.winnerUids.join(', ')}</p>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

const InRoomLotteryView: React.FC<InRoomLotteryViewProps> = ({
  roomId,
  eventId,
  accountId,
  onClose,
  embedded = false,
}) => {
  const [data, setData] = useState<InRoomLotteryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const countdownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Fetch from Java via Node.js /api/lottery/in-room ─────────────────────
  const fetchInRoom = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {};
      if (roomId) body.roomId = String(roomId);
      if (eventId) body.eventId = eventId;
      if (accountId) body.accountId = accountId;

      const res = await fetch('/api/lottery/in-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as any).message || `HTTP ${res.status}`);
      }
      const json: InRoomLotteryData = await res.json();
      setData(json);
      setCountdown(json.countdown ?? 0);
    } catch (e: any) {
      setError(e.message ?? 'Failed to load lottery data from Java service');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [roomId, eventId, accountId]);

  // ── Initial fetch + periodic poll (every 15s, silent) ────────────────────
  useEffect(() => {
    fetchInRoom(false);
    pollRef.current = setInterval(() => fetchInRoom(true), 15_000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchInRoom]);

  // Tick once per second without recreating the timer on each countdown update.
  // Polling above refreshes the authoritative value; the UI never invents a new event.
  useEffect(() => {
    countdownRef.current = setInterval(() => {
      setCountdown(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => { if (countdownRef.current) clearInterval(countdownRef.current); };
  }, []);

  // Sync countdown when new data arrives
  useEffect(() => {
    if (data?.countdown != null) setCountdown(data.countdown);
  }, [data?.countdown]);

  // ─────────────────────────────────────────────────────────────────────────
  // Render helpers
  // ─────────────────────────────────────────────────────────────────────────

  const renderInner = () => {
    if (loading) {
      return (
        <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
          <RefreshCw className="w-8 h-8 animate-spin text-teal-400" />
          <span className="text-sm">Fetching live lottery from Java service…</span>
        </div>
      );
    }

    if (error) {
      return (
        <div className="flex flex-col items-center justify-center py-10 gap-3">
          <AlertCircle className="w-8 h-8 text-red-400" />
          <p className="text-sm text-red-300 text-center max-w-xs">{error}</p>
          <button
            onClick={() => fetchInRoom(false)}
            className="mt-2 px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm text-white transition-colors"
          >
            Retry
          </button>
        </div>
      );
    }

    if (!data) return null;

    const hasLottery = data.hasActiveLottery;

    return (
      <div className="flex flex-col gap-4">

        {/* ── Broadcaster header (matches YYAvatar + tv_user_name) ─────── */}
        <div className="flex items-center gap-3">
          <BroadcasterAvatar url={data.broadcasterAvatar} name={data.broadcasterNickname} />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-white truncate">
              {data.broadcasterNickname ?? 'Broadcaster'}
            </p>
            <p className="text-xs text-slate-400 truncate">UID {data.broadcasterUid}</p>
          </div>
          {/* Countdown — matches tv_count_down_time */}
          {hasLottery && (
            <div className="flex flex-col items-end shrink-0">
              <div className={`font-mono text-lg font-bold tabular-nums ${countdown > 60 ? 'text-teal-400' : countdown > 30 ? 'text-yellow-400' : 'text-red-400 animate-pulse'}`}>
                {formatCountdown(countdown)}
              </div>
              <div className="flex items-center gap-1 text-xs text-slate-500">
                <Clock className="w-3 h-3" />
                remaining
              </div>
            </div>
          )}
        </div>

        {/* ── Top title (mirrors tv_lottery_tools_join_top_title) ───────── */}
        {hasLottery && (
          <div className="text-center py-1">
            <p className="text-sm font-medium text-slate-200">
              {data.dialogSpec?.topTitle ?? 'Complete missions and divide rewards'}
            </p>
          </div>
        )}

        {/* ── Prize display (mirrors iv_reward_icon + tv_prize_content + tv_total_prize_people) */}
        {hasLottery ? (
          <div className="flex items-center gap-4 px-4 py-3 rounded-xl bg-gradient-to-r from-teal-900/50 to-blue-900/40 border border-teal-500/30">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shrink-0">
              <span className="text-lg">💎</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-white tabular-nums">
                  {data.prizeAmount != null ? data.prizeAmount : '—'}
                </span>
                <span className="text-sm text-slate-300">
                  {data.prizeCurrency ?? ''}
                </span>
              </div>
              {/* tv_total_prize_people: "X people can receive" */}
              {data.recipientsText != null ? (
                <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                  <Users className="w-3 h-3" />
                  {data.recipientsText}
                </p>
              ) : (
                <p className="text-xs text-slate-500 italic">Recipients count not available</p>
              )}
              {/* selfDefinePrize */}
              {data.selfDefinePrize && (
                <p className="text-xs text-teal-300 mt-0.5">{data.selfDefinePrize}</p>
              )}
            </div>
            {/* Verification badge */}
            <div className="shrink-0">
              {data.stale ? (
                <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-500/20 text-yellow-300 border border-yellow-500/30">STALE</span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">✓ VERIFIED</span>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center py-8 space-y-2">
            <Flame className="w-10 h-10 text-slate-600 mx-auto" />
            <p className="text-slate-400 text-sm font-medium">No active lottery in this room</p>
            <p className="text-xs text-slate-500">The Java service has not received a verified lottery event for this room from upstream Linkd.</p>
          </div>
        )}

        {/* ── Condition panel (mirrors LotteryJoinCondView) ────────────── */}
        {hasLottery && <ConditionPanel data={data} countdown={countdown} accountId={accountId} />}

        {/* ── Draw result (mirrors LotteryToolsRewardDialog) ───────────── */}
        {hasLottery && <DrawResultPanel data={data} />}

        {/* ── Participation status badge (matches tv_prize_content_other area) */}
        {hasLottery && (
          <div className="flex items-center justify-between px-1">
            {statusBadge(data.participationStatus, data.serverConfirmed)}
            <span className="text-xs text-slate-600">
              {data.roomEntryMarksParticipation === false
                ? 'Opening this room ≠ participation'
                : ''}
            </span>
          </div>
        )}

        {/* ── Completed-condition notice (matches Android "Task has been completed…") */}
        {hasLottery && data.serverConfirmed && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-emerald-900/20 border border-emerald-500/30 text-sm text-emerald-200">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" />
            <span>
              {data.dialogSpec?.completedConditionText ?? 'The task has been completed. Please wait in the livestreaming for the lottery result.'}
            </span>
          </div>
        )}

        {/* ── Action buttons (mirrors LotteryToolsButtonView) ─────────── */}
        {hasLottery && (
          <div className="space-y-2">
            {/* Primary open-room button */}
            <a
              href={data.officialWebRoomUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-gradient-to-r from-teal-500 to-blue-500 hover:from-teal-400 hover:to-blue-400 text-white font-semibold text-sm transition-all shadow-lg shadow-teal-900/30 active:scale-95"
            >
              <ExternalLink className="w-4 h-4" />
              Open Live Room
            </a>

            {/* Deep-link (mobile app) */}
            <a
              href={data.officialDeepLinkUrl}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-slate-700/60 hover:bg-slate-600/60 border border-slate-600/40 text-slate-200 text-sm transition-colors"
            >
              <Smartphone className="w-4 h-4 text-teal-400" />
              Open in BIGO App
              <span className="text-xs text-slate-500 ml-1">({data.officialDeepLinkUrl.slice(0, 32)}…)</span>
            </a>
          </div>
        )}

        {/* ── Source & event meta (collapsible) ────────────────────────── */}
        {hasLottery && (
          <div className="border border-slate-700/40 rounded-xl overflow-hidden">
            <button
              className="w-full flex items-center justify-between px-4 py-2.5 text-xs text-slate-400 hover:bg-slate-800/60 transition-colors"
              onClick={() => setShowDetails(d => !d)}
            >
              <span>Event source details</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showDetails ? 'rotate-180' : ''}`} />
            </button>
            {showDetails && (
              <div className="px-4 py-3 space-y-1.5 border-t border-slate-700/40 text-xs text-slate-400 font-mono bg-slate-900/40">
                <div><span className="text-slate-500">eventId:</span> <span className="text-slate-200 select-all break-all">{data.eventId ?? '—'}</span></div>
                <div><span className="text-slate-500">roomId:</span> <span className="text-slate-200">{data.roomId}</span></div>
                <div><span className="text-slate-500">source:</span> <span className="text-slate-300 break-all">{data.source ?? '—'}</span></div>
                <div><span className="text-slate-500">verificationStatus:</span> <span className="text-slate-300">{data.verificationStatus ?? '—'}</span></div>
                <div><span className="text-slate-500">expiresAt:</span> <span className="text-slate-300">{data.expirationTime ?? '—'}</span></div>
              </div>
            )}
          </div>
        )}

        {/* ── Manual refresh ────────────────────────────────────────────── */}
        <button
          onClick={() => fetchInRoom(false)}
          className="flex items-center justify-center gap-1.5 w-full py-2 text-xs text-slate-500 hover:text-slate-300 transition-colors"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh from Java service
        </button>
      </div>
    );
  };

  // ── Sheet / Overlay wrapper (mirrors BottomDialog / bottom sheet) ─────────
  if (!embedded) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center">
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          onClick={onClose}
        />
        {/* Bottom sheet */}
        <div className="relative z-10 w-full max-w-md bg-[#1a2235] rounded-t-2xl border border-slate-700/50 shadow-2xl">
          {/* Drag handle */}
          <div className="flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 rounded-full bg-slate-600" />
          </div>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-700/40">
            <span className="font-semibold text-white text-base">Fan Group Lottery</span>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-700/60 text-slate-400 hover:text-white transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
          {/* Body */}
          <div className="px-5 py-4 max-h-[80vh] overflow-y-auto">
            {renderInner()}
          </div>
        </div>
      </div>
    );
  }

  // ── Embedded card mode ────────────────────────────────────────────────────
  return (
    <div className="w-full bg-[#1a2235] rounded-2xl border border-slate-700/50 shadow-xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-700/40 bg-slate-800/40">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-teal-400" />
          <span className="font-semibold text-white text-sm">Fan Group Lottery</span>
          {data?.hasActiveLottery && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 animate-pulse">
              LIVE
            </span>
          )}
        </div>
        {onClose && (
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-700/50 text-slate-400 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="px-5 py-4">
        {renderInner()}
      </div>
    </div>
  );
};

export default InRoomLotteryView;
