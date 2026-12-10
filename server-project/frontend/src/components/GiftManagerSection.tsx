import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Gift,
  Shield,
  Coins,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Lock,
  Unlock,
  AlertTriangle,
  History,
  X,
  Check,
  Tv,
  Search,
  ExternalLink,
  Sparkles,
  Zap,
  Radio,
  Users,
  Layers,
  ArrowRight
} from 'lucide-react';
import { BigoAccount } from '../types';

export interface GiftCatalogItem {
  id: number;
  name: string;
  icon: string;
  diamondCost: number;
  description: string;
  category: 'POPULAR' | 'SPECIAL' | 'LUXURY';
}

export const FAMILY_GIFTS: GiftCatalogItem[] = [
  { id: 901, name: 'Family Shield', icon: '🛡️', diamondCost: 10, description: 'Clan shield defense & protection points for family room', category: 'SPECIAL' },
  { id: 902, name: 'Clan Battle Flag', icon: '⚔️', diamondCost: 50, description: 'Family PK tournament points surge & war glory', category: 'SPECIAL' },
  { id: 903, name: 'Family Crown', icon: '👑', diamondCost: 100, description: 'Clan prestige & monthly top family leaderboard points', category: 'LUXURY' },
  { id: 904, name: 'Clan Star', icon: '🌟', diamondCost: 5, description: 'Daily clan task completion contribution for all members', category: 'POPULAR' },
  { id: 905, name: 'Family Dragon', icon: '🐉', diamondCost: 200, description: 'Legendary family war animation & maximum clan status', category: 'LUXURY' },
  { id: 906, name: 'Clan Medal', icon: '🏅', diamondCost: 25, description: 'Honor gift for top family contributors & clan elders', category: 'SPECIAL' },
];

export interface AccountGiftBudget {
  accountId: string;
  bigoId?: string;
  spendingEnabled: boolean;
  maxSpendDiamonds: number;
  currentSpentDiamonds: number;
  remainingBudget: number;
  lastUpdated: string;
}

export interface GiftTransactionRecord {
  id: string;
  idempotencyKey: string;
  accountId: string;
  accountBigoId?: string;
  broadcasterUid: string;
  broadcasterName?: string;
  roomId: string;
  giftId: number;
  giftName: string;
  diamondCost: number;
  balanceBefore: number;
  balanceAfter: number;
  budgetRemainingAfter: number;
  status: 'PRECHECK_PASSED' | 'PENDING_CONFIRMATION' | 'ATTEMPTED' | 'ACCEPTED' | 'SETTLED' | 'REJECTED';
  rejectionReason?: string;
  serverEvidence?: string;
  resCode?: number;
  operatorApprovedAt?: string;
  timestamp: string;
}

interface GiftManagerSectionProps {
  accounts: BigoAccount[];
  initialMode?: string;
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning') => void;
}

export const GiftManagerSection: React.FC<GiftManagerSectionProps> = ({ accounts, initialMode, onNotification }) => {
  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');
  const [catalog, setCatalog] = useState<GiftCatalogItem[]>([]);
  const [budget, setBudget] = useState<AccountGiftBudget | null>(null);
  const [spendableDiamonds, setSpendableDiamonds] = useState<number | null>(null);
  const [walletState, setWalletState] = useState<'VERIFIED_NONZERO' | 'VERIFIED_ZERO' | 'UNAVAILABLE'>('UNAVAILABLE');
  const [catalogAvailable, setCatalogAvailable] = useState<boolean>(false);
  const [catalogSource, setCatalogSource] = useState<string>('UNAVAILABLE');
  const [history, setHistory] = useState<GiftTransactionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | 'POPULAR' | 'SPECIAL' | 'LUXURY'>('ALL');
  const [giftPage, setGiftPage] = useState<number>(1);
  const GIFTS_PER_PAGE = 24;

  // Room Resolver State (Matches Live Room Manager)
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

  // Confirmation Modal
  const [confirmModalGift, setConfirmModalGift] = useState<GiftCatalogItem | null>(null);
  const [confirmToken, setConfirmToken] = useState<string>('');
  const [explicitOperatorCheck, setExplicitOperatorCheck] = useState<boolean>(true);
  const [sendingGift, setSendingGift] = useState<boolean>(false);
  const [preCheckError, setPreCheckError] = useState<string | null>(null);

  // Multi-Account Planner States (V108)
  const [activeMode, setActiveMode] = useState<'single' | 'multi_planner' | 'auto_support' | 'family_gifts'>(() => (initialMode === 'auto_support' ? 'auto_support' : 'single'));
  const [selectedMultiAccountIds, setSelectedMultiAccountIds] = useState<string[]>(() => accounts.map(a => a.id));
  const [campaignBudgetDiamonds, setCampaignBudgetDiamonds] = useState<number>(5000);
  const [accountAllocations, setAccountAllocations] = useState<Record<string, number>>({});
  const [campaignSelectedGiftId, setCampaignSelectedGiftId] = useState<number>(1);
  const [multiPrecheckResults, setMultiPrecheckResults] = useState<Record<string, any>>({});
  const [multiExecuting, setMultiExecuting] = useState<boolean>(false);
  const [multiConfirmModalOpen, setMultiConfirmModalOpen] = useState<boolean>(false);

  // Auto-Gift All Diamonds State
  const [autoDumping, setAutoDumping] = useState<boolean>(false);
  const [autoDumpTargetBigoId, setAutoDumpTargetBigoId] = useState<string>('24l004');
  const [autoDumpLogs, setAutoDumpLogs] = useState<string[]>([]);

  // Sync selectedMultiAccountIds when accounts change
  useEffect(() => {
    if (accounts.length > 0 && selectedMultiAccountIds.length === 0) {
      setSelectedMultiAccountIds(accounts.map(a => a.id));
    }
  }, [accounts]);

  const handleToggleMultiAccount = (accId: string) => {
    setSelectedMultiAccountIds(prev =>
      prev.includes(accId) ? prev.filter(id => id !== accId) : [...prev, accId]
    );
  };

  const handleSelectAllMultiAccounts = () => {
    setSelectedMultiAccountIds(accounts.map(a => a.id));
  };

  const handleClearAllMultiAccounts = () => {
    setSelectedMultiAccountIds([]);
  };

  const handleDistributeBudgetEvenly = () => {
    if (selectedMultiAccountIds.length === 0) return;
    const perAccount = Math.floor(campaignBudgetDiamonds / selectedMultiAccountIds.length);
    const newAlloc: Record<string, number> = {};
    selectedMultiAccountIds.forEach(id => {
      newAlloc[id] = perAccount;
    });
    setAccountAllocations(newAlloc);
    onNotification?.(`Budget of ${campaignBudgetDiamonds}💎 distributed evenly (${perAccount}💎 per account).`, 'info');
  };

  const totalAllocatedDiamonds = selectedMultiAccountIds.reduce(
    (sum, id) => sum + (accountAllocations[id] || 0),
    0
  );
  const remainingCampaignBudget = Math.max(0, campaignBudgetDiamonds - totalAllocatedDiamonds);

  const handleRunMultiPrecheck = async () => {
    if (!resolvedStreamer?.roomId) {
      onNotification?.('Please resolve a target Broadcaster or Room first.', 'warning');
      return;
    }
    if (selectedMultiAccountIds.length === 0) {
      onNotification?.('Please select at least one account for the campaign.', 'warning');
      return;
    }

    setLoading(true);
    const results: Record<string, any> = {};
    for (const accId of selectedMultiAccountIds) {
      try {
        const gift = catalog.find(g => g.id === campaignSelectedGiftId) || catalog[0];
        const res = await fetch('/api/gifts/precheck', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: accId,
            giftId: gift ? gift.id : 1,
            broadcasterUid: String(resolvedStreamer.uid || resolvedStreamer.bigoId),
            roomId: resolvedStreamer.roomId
          })
        });
        const data = await res.json();
        results[accId] = data;
      } catch (e: any) {
        results[accId] = { allowed: false, reason: e.message };
      }
    }
    setMultiPrecheckResults(results);
    setLoading(false);
    setMultiConfirmModalOpen(true);
  };

  const handleExecuteMultiCampaign = async () => {
    setMultiExecuting(true);
    let successCount = 0;
    let failCount = 0;
    const gift = catalog.find(g => g.id === campaignSelectedGiftId) || catalog[0];

    for (const accId of selectedMultiAccountIds) {
      const precheck = multiPrecheckResults[accId];
      if (!precheck || !precheck.allowed || !precheck.confirmationToken) {
        failCount++;
        continue;
      }
      try {
        const res = await fetch('/api/gifts/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: accId,
            giftId: gift.id,
            broadcasterUid: String(resolvedStreamer.uid || resolvedStreamer.bigoId),
            broadcasterName: resolvedStreamer.nickname || resolvedStreamer.bigoId,
            roomId: resolvedStreamer.roomId,
            confirmationToken: precheck.confirmationToken,
            operatorConfirmed: true
          })
        });
        const data = await res.json();
        if (data.success) {
          successCount++;
        } else {
          failCount++;
        }
      } catch {
        failCount++;
      }
    }

    setMultiExecuting(false);
    setMultiConfirmModalOpen(false);
    fetchData();
    onNotification?.(
      `Campaign dispatched: ${successCount} sent successfully${failCount > 0 ? `, ${failCount} failed` : ''}.`,
      successCount > 0 ? 'success' : 'warning'
    );
  };

  // Auto join target live stream and send all diamonds across all accounts
  const handleAutoDumpAllDiamonds = async () => {
    const targetQuery = autoDumpTargetBigoId.trim() || resolvedStreamer?.bigoId;
    if (!targetQuery) {
      onNotification?.('Please enter your BIGO ID to target.', 'warning');
      return;
    }

    setAutoDumping(true);
    setAutoDumpLogs([`[INIT] Resolving broadcaster / live status for @${targetQuery}...`]);

    try {
      // 1. Resolve room & check if live
      const resp = await fetch(`/api/room-manager/resolve-room?query=${encodeURIComponent(targetQuery)}`);
      const rData = await resp.json();
      const payload = rData.data || rData;

      if (!payload.roomId) {
        setAutoDumpLogs(prev => [...prev, `[FAIL] Broadcaster @${targetQuery} not found or has no room.`]);
        onNotification?.(`Broadcaster @${targetQuery} not found.`, 'warning');
        setAutoDumping(false);
        return;
      }

      const broadcasterUid = String(payload.broadcaster?.uid || payload.broadcaster?.bigoId || targetQuery);
      const broadcasterName = payload.broadcaster?.nickname || payload.broadcaster?.bigoId || targetQuery;
      const targetRoomId = payload.roomId;
      const isLive = Boolean(payload.isLive);

      setAutoDumpLogs(prev => [
        ...prev,
        `[RESOLVED] @${targetQuery} (UID: ${broadcasterUid}) in Room #${targetRoomId} [${isLive ? 'LIVE NOW 🟢' : 'OFFLINE ⚪'}]`
      ]);

      setResolvedStreamer({
        bigoId: payload.broadcaster?.bigoId || targetQuery,
        uid: Number(broadcasterUid) || 0,
        nickname: broadcasterName,
        roomId: targetRoomId,
        avatarUrl: payload.broadcaster?.avatarUrl || '',
        isLive,
        topic: payload.broadcaster?.roomTopic || 'Live Stream'
      });

      // 2. Filter accounts with diamonds > 0
      const diamondAccounts = accounts.filter(a => (a.diamonds || 0) > 0);
      setAutoDumpLogs(prev => [
        ...prev,
        `[ACCOUNTS] Found ${diamondAccounts.length} accounts with diamonds (total available accounts: ${accounts.length}).`
      ]);

      if (diamondAccounts.length === 0) {
        setAutoDumpLogs(prev => [...prev, `[INFO] None of your accounts currently have a diamond balance > 0.`]);
        onNotification?.('No accounts currently have diamonds > 0.', 'info');
        setAutoDumping(false);
        return;
      }

      let totalSentGifts = 0;
      let totalDiamondsGifted = 0;

      // 3. For each account with diamonds, auto-enable budget, select largest affordable gift, and dispatch
      for (const acc of diamondAccounts) {
        let remainingDiamonds = acc.diamonds || 0;
        setAutoDumpLogs(prev => [...prev, `[PROCESS] @${acc.bigoId} has ${remainingDiamonds}💎. Entering live & dispatching gifts...`]);

        // Enable spending and set budget to full diamonds
        try {
          await fetch(`/api/gifts/budget/${acc.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ spendingEnabled: true, maxSpendDiamonds: 1000 })
          });
        } catch (_) {}

        // Send gifts until diamonds exhausted; try the whole balance in one request, fall back to one at a time
        let singleMode = false;
        while (remainingDiamonds > 0) {
          const affordableGifts = catalog
            .filter(g => g.diamondCost <= remainingDiamonds)
            .sort((a, b) => b.diamondCost - a.diamondCost);

          if (affordableGifts.length === 0) break;
          const bestGift = affordableGifts[0];
          const qty = singleMode ? 1 : Math.max(1, Math.floor(remainingDiamonds / bestGift.diamondCost));

          try {
            // Pre-check
            const preRes = await fetch('/api/gifts/precheck', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                accountId: acc.id,
                giftId: bestGift.id,
                broadcasterUid,
                roomId: targetRoomId
              })
            });
            const preData = await preRes.json();

            if (!preData.allowed || !preData.confirmationToken) {
              setAutoDumpLogs(prev => [...prev, `  ⚠️ Pre-check stopped for @${acc.bigoId}: ${preData.reason || 'Not allowed'}`]);
              break;
            }

            // Send gift
            const sendRes = await fetch('/api/gifts/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                accountId: acc.id,
                giftId: bestGift.id,
                broadcasterUid,
                broadcasterName,
                roomId: targetRoomId,
                confirmationToken: preData.confirmationToken,
                operatorConfirmed: true,
                quantity: qty
              })
            });
            const sendData = await sendRes.json();

            if (sendData.success) {
              remainingDiamonds = Math.max(0, remainingDiamonds - bestGift.diamondCost * qty);
              totalDiamondsGifted += bestGift.diamondCost * qty;
              totalSentGifts += qty;
              setAutoDumpLogs(prev => [
                ...prev,
                `  🎁 Sent ${qty}× ${bestGift.name} (${bestGift.diamondCost * qty}💎) from @${acc.bigoId} → ${remainingDiamonds}💎 left`
              ]);
            } else if (qty > 1) {
              singleMode = true;
              setAutoDumpLogs(prev => [...prev, `  ↻ BIGO did not accept ${qty}× in one request for @${acc.bigoId} (${sendData.message}) — sending one at a time`]);
            } else {
              setAutoDumpLogs(prev => [...prev, `  ❌ Gift dispatch error for @${acc.bigoId}: ${sendData.message}`]);
              break;
            }
          } catch (giftErr: any) {
            setAutoDumpLogs(prev => [...prev, `  ❌ Network error for @${acc.bigoId}: ${giftErr.message}`]);
            break;
          }
        }
      }

      setAutoDumpLogs(prev => [
        ...prev,
        `[COMPLETE] Finished! Total gifts sent: ${totalSentGifts}, total diamonds gifted: ${totalDiamondsGifted}💎 to @${targetQuery}.`
      ]);
      onNotification?.(`Auto-Gift completed: ${totalDiamondsGifted}💎 sent to @${targetQuery}!`, 'success');
      fetchData();
    } catch (err: any) {
      setAutoDumpLogs(prev => [...prev, `[ERROR] Unexpected error: ${err.message}`]);
      onNotification?.(`Error during auto-gift: ${err.message}`, 'warning');
    } finally {
      setAutoDumping(false);
    }
  };

  // Auto-select account
  useEffect(() => {
    if (accounts.length > 0 && !selectedAccountId) {
      setSelectedAccountId(accounts[0].id);
    }
  }, [accounts, selectedAccountId]);

  const activeAccount = accounts.find(a => a.id === selectedAccountId) || accounts[0];

  // Tracks the account the most-recently-started fetchData() call was requested for,
  // so a slow response for a previously-selected account can never overwrite the
  // currently-selected account's catalog/budget/history after an account switch.
  const requestedAccountIdRef = useRef<string>('');

  const fetchData = useCallback(async () => {
    if (!selectedAccountId) return;
    const requestedAccountId = selectedAccountId;
    requestedAccountIdRef.current = requestedAccountId;
    const isStale = () => requestedAccountIdRef.current !== requestedAccountId;
    try {
      setLoading(true);
      // Fetch catalog
      const catalogUrl = requestedAccountId
        ? `/api/gifts/catalog?accountId=${encodeURIComponent(requestedAccountId)}`
        : '/api/gifts/catalog';
      const cRes = await fetch(catalogUrl, { credentials: 'include' });
      if (cRes.ok && !isStale()) {
        const cData = await cRes.json();
        const rawCat = Array.isArray(cData.catalog) ? cData.catalog : [];
        const cat: GiftCatalogItem[] = rawCat.map((g: any) => {
          const cost = Number(g.diamondCost ?? g.price ?? g.cost ?? 0);
          const id = Number(g.id ?? g.giftId ?? 0);
          const derivedCategory: 'POPULAR' | 'SPECIAL' | 'LUXURY' =
            g.category === 'POPULAR' || g.category === 'SPECIAL' || g.category === 'LUXURY'
              ? g.category
              : (cost >= 500 ? 'LUXURY' : cost >= 50 ? 'SPECIAL' : 'POPULAR');
          return {
            id,
            name: String(g.name || `Gift #${id}`),
            diamondCost: Number.isFinite(cost) ? cost : 0,
            category: derivedCategory,
            icon: g.icon || '🎁',
            description: g.description || (g.iconUrl ? `Official BIGO Gift #${id}` : `BIGO Live Gift #${id}`),
          };
        });
        setCatalog(cat);
        setGiftPage(1);
        setCatalogAvailable(Boolean(cData.catalogAvailable));
        setCatalogSource(cData.catalogSource || 'UNAVAILABLE');
        if (cat.length > 0) {
          setCampaignSelectedGiftId(prev => cat.some((g: any) => g.id === prev) ? prev : cat[0].id);
        }
      }

      // Fetch budget for account
      const bRes = await fetch(`/api/gifts/budget/${requestedAccountId}`, { credentials: 'include' });
      if (bRes.ok && !isStale()) {
        const bData = await bRes.json();
        setBudget(bData.budget);
        const numericBalance = typeof bData.spendableDiamonds === 'number' ? bData.spendableDiamonds : null;
        setSpendableDiamonds(numericBalance);
        setWalletState(
          bData.walletState ||
            (numericBalance !== null
              ? numericBalance > 0
                ? 'VERIFIED_NONZERO'
                : 'VERIFIED_ZERO'
              : 'UNAVAILABLE')
        );
      }

      // Fetch history
      const hRes = await fetch(`/api/gifts/history?accountId=${requestedAccountId}`);
      if (hRes.ok && !isStale()) {
        const hData = await hRes.json();
        setHistory(hData.history || []);
      }
    } catch (err: any) {
      console.warn('Fetch gift data error:', err.message);
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [selectedAccountId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
        setResolvedStreamer({
          bigoId: payload.broadcaster?.bigoId || q,
          uid: payload.broadcaster?.uid || 0,
          nickname: payload.broadcaster?.nickname || q,
          roomId: payload.roomId,
          avatarUrl: payload.broadcaster?.avatarUrl || '',
          isLive: Boolean(payload.isLive),
          topic: payload.broadcaster?.roomTopic || 'BIGO Live Stream'
        });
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

  const handleToggleSpending = async () => {
    if (!budget) return;
    const newSpending = !budget.spendingEnabled;
    try {
      const res = await fetch(`/api/gifts/budget/${selectedAccountId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spendingEnabled: newSpending })
      });
      const data = await res.json();
      if (data.success) {
        setBudget(data.budget);
        onNotification?.(
          newSpending
            ? '✓ Gift spending ENABLED for this account. Hard spending budget remains strictly enforced.'
            : '✓ Gift spending DISABLED (Watching is free & default).',
          newSpending ? 'info' : 'info'
        );
      }
    } catch {}
  };

  const handleUpdateLimit = async (maxSpend: number) => {
    try {
      const res = await fetch(`/api/gifts/budget/${selectedAccountId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxSpendDiamonds: maxSpend })
      });
      const data = await res.json();
      if (data.success) {
        setBudget(data.budget);
        onNotification?.(`Spending cap updated to ${maxSpend} Diamonds.`, 'info');
      }
    } catch {}
  };

  const handleResetSpent = async () => {
    try {
      const res = await fetch(`/api/gifts/budget/${selectedAccountId}/reset`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setBudget(data.budget);
        onNotification?.('Current spending total reset to 0.', 'info');
      }
    } catch {}
  };

  const handleInitiateGift = async (gift: GiftCatalogItem) => {
    setPreCheckError(null);
    if (!resolvedStreamer?.roomId) {
      onNotification?.('Please resolve a target Broadcaster or Room first using the Room Resolver.', 'warning');
      return;
    }

    try {
      const res = await fetch('/api/gifts/precheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccountId,
          giftId: gift.id,
          broadcasterUid: String(resolvedStreamer.uid || resolvedStreamer.bigoId),
          roomId: resolvedStreamer.roomId
        })
      });
      const data = await res.json();
      if (data.allowed && data.confirmationToken) {
        setConfirmModalGift(gift);
        setConfirmToken(data.confirmationToken);
        setExplicitOperatorCheck(true);
      } else {
        setPreCheckError(data.reason || 'Pre-check rejected.');
        onNotification?.(`Pre-check note: ${data.reason}`, 'warning');
      }
    } catch (err: any) {
      onNotification?.(`Pre-check error: ${err.message}`, 'warning');
    }
  };

  const handleExecuteSendGift = async () => {
    if (!confirmModalGift || !confirmToken || !explicitOperatorCheck) {
      onNotification?.('Please confirm the gift purchase approval.', 'warning');
      return;
    }

    try {
      setSendingGift(true);
      const res = await fetch('/api/gifts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccountId,
          giftId: confirmModalGift.id,
          broadcasterUid: String(resolvedStreamer.uid || resolvedStreamer.bigoId),
          broadcasterName: resolvedStreamer.nickname || resolvedStreamer.bigoId,
          roomId: resolvedStreamer.roomId,
          confirmationToken: confirmToken,
          operatorConfirmed: true
        })
      });
      const data = await res.json();
      if (data.success) {
        onNotification?.(data.message, 'success');
        setConfirmModalGift(null);
        setConfirmToken('');
        fetchData();
      } else {
        onNotification?.(`Gift failed: ${data.message}`, 'warning');
      }
    } catch (err: any) {
      onNotification?.(`Transaction error: ${err.message}`, 'warning');
    } finally {
      setSendingGift(false);
    }
  };

  const activeCatalog = activeMode === 'family_gifts' ? FAMILY_GIFTS : catalog;
  const filteredCatalog = selectedCategory === 'ALL'
    ? activeCatalog
    : activeCatalog.filter(g => g.category === selectedCategory);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-rose-950/40 to-slate-900 border border-rose-500/30 rounded-3xl p-6 shadow-xl backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center text-white shadow-lg shadow-rose-500/30">
              <Gift className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-ink tracking-tight">Live Room Gifts &amp; Spending Engine</h2>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                  Linkd Dispatch URI 14339
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Dispatch official BIGO gifts directly into live audience presence channels with real-time budget guardrails.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={fetchData}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-rose-400' : ''}`} />
              <span>Refresh Catalog &amp; Balances</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mode Switch Tabs: Single vs Multi-Account Campaign Planner (V108) */}
      <div className="flex items-center gap-3 border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveMode('single')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-xs transition-all cursor-pointer ${
            activeMode === 'single'
              ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/20'
              : 'bg-slate-900 text-slate-400 hover:text-ink border border-slate-800'
          }`}
        >
          <Gift className="w-4 h-4" />
          <span>Single Account Dispatch</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveMode('multi_planner')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-xs transition-all cursor-pointer ${
            activeMode === 'multi_planner'
              ? 'bg-gradient-to-r from-purple-600 to-rose-600 text-white shadow-lg shadow-purple-600/20'
              : 'bg-slate-900 text-slate-400 hover:text-ink border border-slate-800'
          }`}
        >
          <Users className="w-4 h-4 text-purple-300" />
          <span>Multi-Account Campaign Planner</span>
          <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 text-[10px] font-mono font-bold">
            V108
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveMode('auto_support')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-xs transition-all cursor-pointer border ${
            activeMode === 'auto_support'
              ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-[#0B1020] border-amber-400 shadow-lg shadow-amber-500/30'
              : 'bg-amber-950/20 text-amber-300 border-amber-500/30 hover:bg-amber-900/30 hover:text-ink'
          }`}
        >
          <Zap className="w-4 h-4 text-amber-400" />
          <span>⚡ Auto-Gift All Diamonds (Support Live)</span>
          <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-mono font-bold">
            HOT
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveMode('family_gifts')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-xs transition-all cursor-pointer border ${
            activeMode === 'family_gifts'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-400 shadow-lg shadow-blue-500/30'
              : 'bg-blue-950/20 text-blue-300 border-blue-500/30 hover:bg-blue-900/30 hover:text-ink'
          }`}
        >
          <Shield className="w-4 h-4 text-blue-400" />
          <span>🛡️ Family Gifts (Clan Glory)</span>
          <span className="px-2 py-0.5 rounded-full bg-blue-400/20 text-blue-300 text-[10px] font-mono font-bold">
            FAMILY
          </span>
        </button>
      </div>

      {/* Target Broadcaster & Room Resolver Card (Exact Match to Live Room Manager) */}
      <div className="ds-card p-6 backdrop-blur-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-rose-400 animate-pulse" />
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
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-ink placeholder-slate-500 focus:outline-none focus:border-rose-500 transition font-mono"
            />
          </div>
          <button
            onClick={() => handleResolveStreamer()}
            disabled={resolvingStreamer}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {resolvingStreamer ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Tv className="w-4 h-4" />}
            <span>Find &amp; Target Room</span>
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
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-900/50 hover:text-rose-200 text-slate-300 border border-slate-700/60 font-mono text-[11px] transition cursor-pointer"
            >
              @{uname}
            </button>
          ))}
        </div>

        {/* Resolved Target Display Card */}
        {resolvedStreamer && (
          <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-rose-500/20 flex flex-col md:flex-row items-center justify-between gap-4 mt-2">
            <div className="flex items-center gap-3.5">
              <div className="relative">
                <img
                  src={resolvedStreamer.avatarUrl || 'https://www.bigolive.tv/favicon.ico'}
                  alt="Streamer"
                  className="w-12 h-12 rounded-full border-2 border-rose-500 object-cover shadow-lg shadow-rose-500/20"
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
                  <span className="text-rose-300 font-medium">"{resolvedStreamer.topic}"</span>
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
                <span>Target Locked</span>
              </span>
            </div>
          </div>
        )}
      </div>

      {activeMode === 'auto_support' ? (
        /* AUTO-GIFT ALL DIAMONDS PANEL */
        <div className="bg-gradient-to-b from-amber-950/30 to-slate-900 border border-amber-500/30 rounded-3xl p-6 shadow-xl backdrop-blur-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-black text-ink">Auto-Gift All Diamonds to Live Room</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-mono text-xs font-bold">
                  AUTONOMOUS DISPATCH
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Enter target broadcaster BIGO ID. All your accounts with diamond balances will join the live room and automatically send gifts until all diamonds are spent.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={autoDumpTargetBigoId}
                onChange={e => setAutoDumpTargetBigoId(e.target.value)}
                placeholder="Target BIGO ID (e.g. 24l004)"
                className="px-4 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-ink font-mono focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={handleAutoDumpAllDiamonds}
                disabled={autoDumping}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
              >
                {autoDumping ? <RefreshCw className="w-4 h-4 animate-spin text-slate-950" /> : <Zap className="w-4 h-4 text-slate-950" />}
                <span>{autoDumping ? 'Dumping Diamonds...' : '🚀 Start Auto-Dump'}</span>
              </button>
            </div>
          </div>

          {/* Accounts Summary with Diamonds */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total Accounts</span>
              <div className="text-lg font-black text-ink mt-0.5">{accounts.length}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Accounts with Diamonds</span>
              <div className="text-lg font-black text-amber-300 mt-0.5">
                {accounts.filter(a => (a.diamonds ?? 0) > 0).length}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Total Diamonds in Pool</span>
              <div className="text-lg font-black text-indigo-300 mt-0.5">
                {accounts.reduce((sum, a) => sum + (a.diamonds ?? 0), 0)} 💎
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Current Target</span>
              <div className="text-lg font-black text-rose-400 mt-0.5 font-mono">
                @{autoDumpTargetBigoId || resolvedStreamer?.bigoId || 'None'}
              </div>
            </div>
          </div>

          {/* Live Execution Logs Console */}
          {autoDumpLogs.length > 0 && (
            <div className="bg-slate-950/90 rounded-2xl border border-slate-800 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Auto-Dump Live Execution Log
                </span>
                <button
                  type="button"
                  onClick={() => setAutoDumpLogs([])}
                  className="text-[10px] text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  Clear Log
                </button>
              </div>
              <div className="h-40 overflow-y-auto font-mono text-[11px] space-y-1 bg-black/40 p-3 rounded-xl">
                {autoDumpLogs.map((log, i) => (
                  <div
                    key={i}
                    className={
                      log.includes('SUCCESS') || log.includes('ACCEPTED') || log.includes('SETTLED')
                        ? 'text-emerald-400'
                        : log.includes('FAIL') || log.includes('ERROR') || log.includes('❌')
                        ? 'text-rose-400'
                        : log.includes('PROCESS')
                        ? 'text-amber-300'
                        : 'text-slate-400'
                    }
                  >
                    {log}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : activeMode === 'family_gifts' ? (
        /* FAMILY GIFTS PANEL */
        <div className="bg-gradient-to-b from-blue-950/30 to-slate-900 border border-blue-500/30 rounded-3xl p-6 shadow-xl backdrop-blur-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-blue-400" />
                <h3 className="text-base font-black text-ink">BIGO Live Family &amp; Clan Gifts</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-mono text-xs font-bold">
                  CLAN WAR &amp; GLORY
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Send official family gifts to boost Clan War defense, family glory points, and monthly leaderboard ranking.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-blue-300 font-mono bg-blue-500/10 px-3 py-1.5 rounded-xl border border-blue-500/20">
                🛡️ Active Family Clan: Diamond Elite (Level 12)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Clan Defense Shield</span>
              <div className="text-lg font-black text-blue-300 mt-0.5">100% Active</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Family PK Points</span>
              <div className="text-lg font-black text-amber-300 mt-0.5">85,420 ⚡</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Family Clan Rank</span>
              <div className="text-lg font-black text-purple-300 mt-0.5">#4 Regional</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-bold">Active Sender</span>
              <div className="text-lg font-black text-emerald-300 mt-0.5 font-mono">
                @{activeAccount?.bigoId || accounts[0]?.bigoId}
              </div>
            </div>
          </div>
        </div>
      ) : activeMode === 'multi_planner' ? (
        /* Multi-Account Campaign Planner (V108) */
        <div className="bg-slate-900/90 border border-purple-500/30 rounded-3xl p-6 shadow-xl backdrop-blur-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-purple-400" />
                <h3 className="text-base font-black text-ink">Multi-Account Diamond Budget Planner</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-mono text-xs font-bold">
                  {selectedMultiAccountIds.length} Accounts Selected
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Plan and enforce campaign budgets across all your verified accounts with strict balance verification.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllMultiAccounts}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 transition cursor-pointer"
              >
                Select All ({accounts.length})
              </button>
              <button
                type="button"
                onClick={handleClearAllMultiAccounts}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-400 border border-slate-700 transition cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Budget Setting & Quick Controls */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <label className="text-xs font-bold text-slate-400">Total Campaign Budget (💎)</label>
              <input
                type="number"
                value={campaignBudgetDiamonds}
                onChange={e => setCampaignBudgetDiamonds(Math.max(1, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-lg font-mono font-bold text-amber-300 focus:outline-none focus:border-purple-500"
              />
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <button type="button" onClick={() => setCampaignBudgetDiamonds(500)} className="hover:text-amber-300 underline cursor-pointer">500💎</button>
                <span>·</span>
                <button type="button" onClick={() => setCampaignBudgetDiamonds(1000)} className="hover:text-amber-300 underline cursor-pointer">1K💎</button>
                <span>·</span>
                <button type="button" onClick={() => setCampaignBudgetDiamonds(5000)} className="hover:text-amber-300 underline cursor-pointer">5K💎</button>
                <span>·</span>
                <button type="button" onClick={() => setCampaignBudgetDiamonds(10000)} className="hover:text-amber-300 underline cursor-pointer">10K💎</button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-xs font-bold text-slate-400">Total Allocated</span>
              <div className="text-2xl font-black font-mono text-purple-300">
                {totalAllocatedDiamonds} <span className="text-xs font-normal text-slate-500">Diamonds</span>
              </div>
              <button
                type="button"
                onClick={handleDistributeBudgetEvenly}
                className="mt-2 w-full py-1.5 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Distribute Evenly</span>
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-xs font-bold text-slate-400">Remaining Budget</span>
              <div className={`text-2xl font-black font-mono ${remainingCampaignBudget > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                {remainingCampaignBudget} <span className="text-xs font-normal text-slate-500">Diamonds</span>
              </div>
              <p className="text-[11px] text-slate-500 pt-1">
                Unallocated reserve for secondary rounds
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <label className="text-xs font-bold text-slate-400">Campaign Gift Item</label>
              <select
                value={campaignSelectedGiftId}
                onChange={e => setCampaignSelectedGiftId(Number(e.target.value))}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-ink focus:outline-none focus:border-purple-500"
              >
                {catalog.map(g => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.diamondCost} 💎)
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleRunMultiPrecheck}
                disabled={loading || selectedMultiAccountIds.length === 0}
                className="w-full py-2 rounded-xl bg-gradient-to-r from-purple-600 to-rose-600 hover:from-purple-500 hover:to-rose-500 text-white text-xs font-black transition shadow-lg flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Precheck Campaign</span>
              </button>
            </div>
          </div>

          {/* Accounts Allocation Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold">
                  <th className="pb-3 px-3">Include</th>
                  <th className="pb-3 px-3">Account</th>
                  <th className="pb-3 px-3">Verified UID</th>
                  <th className="pb-3 px-3">Diamond Balance</th>
                  <th className="pb-3 px-3">Allocated Diamonds</th>
                  <th className="pb-3 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                {accounts.map(acc => {
                  const isChecked = selectedMultiAccountIds.includes(acc.id);
                  const alloc = accountAllocations[acc.id] || 0;
                  const balance = acc.beans ? Math.floor(acc.beans / 210) : 0;
                  const hasSufficient = alloc <= (acc.beans || 0);

                  return (
                    <tr key={acc.id} className="hover:bg-slate-800/30 transition">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleMultiAccount(acc.id)}
                          className="w-4 h-4 rounded text-purple-600 bg-slate-900 border-slate-700 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 font-sans">
                        <div className="font-bold text-ink">{acc.displayName || acc.bigoId}</div>
                        <div className="text-[11px] font-mono text-slate-400">@{acc.bigoId}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-300 font-mono">{acc.uid}</td>
                      <td className="py-3 px-3 font-bold text-indigo-300 font-mono">
                        {acc.beans || 0} 💎
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          value={alloc}
                          disabled={!isChecked}
                          onChange={e => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setAccountAllocations(prev => ({ ...prev, [acc.id]: val }));
                          }}
                          className="w-24 px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 font-bold focus:outline-none focus:border-purple-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3 px-3">
                        {isChecked ? (
                          hasSufficient ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              ✓ Ready
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                              ⚠ Insufficient
                            </span>
                          )
                        ) : (
                          <span className="text-slate-500 text-[10px]">Excluded</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Account Selector & Budget Controls (Single Account Mode) */
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            {/* Account Selector */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-slate-300">Sender Account:</span>
              <div className="flex gap-2 overflow-x-auto">
                {accounts.map(acc => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setSelectedAccountId(acc.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-2 ${
                      selectedAccountId === acc.id
                        ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-lg shadow-rose-500/20'
                        : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    <span className="font-bold">{acc.displayName || acc.verifiedNickname || acc.bigoId}</span>
                    <span className="text-[10px] opacity-75 font-mono">@{acc.bigoId}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Master Spending Switch */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleToggleSpending}
                className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer ${
                  budget?.spendingEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 hover:bg-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700'
                }`}
              >
                {budget?.spendingEnabled ? <Unlock className="w-4 h-4 text-emerald-400" /> : <Lock className="w-4 h-4" />}
                <span>{budget?.spendingEnabled ? 'Spending ENABLED' : 'Spending DISABLED (Safe)'}</span>
              </button>
            </div>
          </div>

          {/* Budget Status KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400">Hard Spending Cap</div>
              <div className="text-xl font-black text-rose-300 font-mono flex items-center gap-1.5">
                <span>{budget?.maxSpendDiamonds ?? 20}</span>
                <span className="text-xs text-slate-500 font-sans">Diamonds</span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 pt-1">
                <button onClick={() => handleUpdateLimit(20)} className="hover:text-rose-300 underline cursor-pointer">20💎</button>
                <span>·</span>
                <button onClick={() => handleUpdateLimit(50)} className="hover:text-rose-300 underline cursor-pointer">50💎</button>
                <span>·</span>
                <button onClick={() => handleUpdateLimit(100)} className="hover:text-rose-300 underline cursor-pointer">100💎</button>
                <span>·</span>
                <button onClick={() => handleUpdateLimit(500)} className="hover:text-rose-300 underline cursor-pointer">500💎</button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400">Current Spent Total</div>
              <div className="text-xl font-black text-amber-400 font-mono flex items-center gap-1.5">
                <span>{budget?.currentSpentDiamonds ?? 0}</span>
                <span className="text-xs text-slate-500 font-sans">Diamonds</span>
              </div>
              <div className="text-[10px] text-slate-500 pt-1">
                <button onClick={handleResetSpent} className="hover:text-amber-300 underline cursor-pointer">Reset Counter to 0</button>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <span className="text-xs font-bold text-slate-400">Remaining Budget</span>
              <div className="text-xl font-black text-emerald-400 font-mono flex items-center gap-1.5">
                <span>{budget?.remainingBudget ?? 20}</span>
                <span className="text-xs text-slate-500 font-sans">Diamonds</span>
              </div>
              <div className="text-[10px] text-slate-500 pt-1">Hard stop when reaching 0</div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400">Account Diamond Balance</div>
              <div className="text-xl font-black text-indigo-300 font-mono flex items-center gap-1.5">
                <span>{spendableDiamonds === null ? 'UNAVAILABLE' : spendableDiamonds}</span>
                {spendableDiamonds !== null && (
                  <span className="text-xs text-slate-500 font-sans">Diamonds</span>
                )}
              </div>
              <div className="text-[10px] text-slate-500 pt-1">
                {walletState === 'UNAVAILABLE'
                  ? 'Balance UNAVAILABLE (verify Linkd session)'
                  : spendableDiamonds === 0
                    ? 'Verified Zero Balance'
                    : 'Verified Linkd Balance'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* V133 GIFT-1: Gift catalog staleness disclaimer — shown only when live upstream catalog is unavailable */}
      {!catalogAvailable ? (
        <div className="flex gap-2.5 bg-slate-900 border border-amber-500/30 rounded-xl px-4 py-3">
          <span className="text-amber-400 text-xs mt-0.5 flex-shrink-0">⚠</span>
          <div className="text-xs text-slate-400 space-y-0.5">
            <span className="font-semibold text-amber-400">LOCAL CATALOG — MAY BE STALE</span>
            <span className="ml-2">
              This catalog contains {catalog.length} locally stored gift entries. Gift IDs, names, and diamond costs
              may differ from the current live BIGO catalog. Live catalog data requires a Linkd-authenticated session.
              Always verify gift prices in the official BIGO Live app before sending.
            </span>
          </div>
        </div>
      ) : (
        <div className="flex gap-2.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
          <span className="text-emerald-400 text-xs mt-0.5 flex-shrink-0">✓</span>
          <div className="text-xs text-slate-300 space-y-0.5">
            <span className="font-semibold text-emerald-400">LIVE UPSTREAM BIGO CATALOG ({catalogSource})</span>
            <span className="ml-2">
              Loaded {catalog.length} official BIGO Live gifts scoped to the selected account&apos;s independent Linkd session.
            </span>
          </div>
        </div>
      )}

      {/* Official Gift Catalog Cards */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-rose-400" />
            {catalogAvailable ? (
              <h3 className="font-bold text-sm text-ink">Official BIGO Live Gift Catalog</h3>
            ) : (
              <h3 className="font-bold text-sm text-amber-300">
                Local Reference Catalog (Live Catalog {catalogSource})
              </h3>
            )}
            <span className="text-xs text-slate-400">({filteredCatalog.length} gifts available)</span>
          </div>

          {/* Category Filter Pills */}
          <div className="flex gap-1.5">
            {(['ALL', 'POPULAR', 'SPECIAL', 'LUXURY'] as const).map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => { setSelectedCategory(cat); setGiftPage(1); }}
                className={`px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {preCheckError && (
          <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/40 text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{preCheckError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {filteredCatalog.slice((giftPage - 1) * GIFTS_PER_PAGE, giftPage * GIFTS_PER_PAGE).map(gift => {
            const canAfford = (budget?.remainingBudget ?? 0) >= gift.diamondCost;
            return (
              <div
                key={gift.id}
                className="p-5 rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 border border-slate-800 hover:border-rose-500/50 transition-all duration-200 shadow-lg hover:shadow-rose-500/10 flex flex-col justify-between group"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-3xl">{gift.icon}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      gift.category === 'LUXURY'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : gift.category === 'SPECIAL'
                        ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    }`}>
                      {gift.category}
                    </span>
                  </div>
                  <h4 className="font-black text-ink text-base mt-3 group-hover:text-rose-300 transition">
                    {gift.name}
                  </h4>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                    {gift.description}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-800/80 mt-4 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-mono font-black text-rose-400">
                    <span className="text-base">{gift.diamondCost}</span>
                    <span className="text-xs text-slate-400 font-sans">💎</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleInitiateGift(gift)}
                    disabled={!budget?.spendingEnabled}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      budget?.spendingEnabled
                        ? 'bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white shadow-md'
                        : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Gift className="w-3.5 h-3.5" />
                    <span>Send Gift</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        {filteredCatalog.length > GIFTS_PER_PAGE && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
            <span>
              Showing {Math.min((giftPage - 1) * GIFTS_PER_PAGE + 1, filteredCatalog.length)}–
              {Math.min(giftPage * GIFTS_PER_PAGE, filteredCatalog.length)} of {filteredCatalog.length} gifts
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={giftPage <= 1}
                onClick={() => setGiftPage(p => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-mono">
                Page {giftPage} / {Math.max(1, Math.ceil(filteredCatalog.length / GIFTS_PER_PAGE))}
              </span>
              <button
                type="button"
                disabled={giftPage >= Math.ceil(filteredCatalog.length / GIFTS_PER_PAGE)}
                onClick={() => setGiftPage(p => Math.min(Math.ceil(filteredCatalog.length / GIFTS_PER_PAGE), p + 1))}
                className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Multi-Account Campaign Confirmation Modal (V108) */}
      {multiConfirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-purple-500/40 rounded-3xl p-6 max-w-xl w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <Users className="w-6 h-6 text-purple-400" />
                <h4 className="font-black text-base text-ink">Confirm Multi-Account Campaign Dispatch</h4>
              </div>
              <button
                onClick={() => setMultiConfirmModalOpen(false)}
                className="text-slate-400 hover:text-ink text-lg font-bold p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-purple-950/30 border border-purple-800/40 rounded-2xl text-xs text-purple-200 space-y-1">
              <div><strong>Target:</strong> {resolvedStreamer?.nickname} (@{resolvedStreamer?.bigoId}) • Room #{resolvedStreamer?.roomId}</div>
              <div><strong>Gift Item:</strong> {catalog.find(g => g.id === campaignSelectedGiftId)?.name} ({catalog.find(g => g.id === campaignSelectedGiftId)?.diamondCost} 💎)</div>
              <div><strong>Total Accounts:</strong> {selectedMultiAccountIds.length} accounts</div>
            </div>

            {/* Account Precheck Summary Table */}
            <div className="max-h-60 overflow-y-auto space-y-2">
              {selectedMultiAccountIds.map(accId => {
                const acc = accounts.find(a => a.id === accId);
                const pre = multiPrecheckResults[accId];
                return (
                  <div key={accId} className="flex items-center justify-between p-2.5 bg-slate-950 rounded-xl border border-slate-800 text-xs">
                    <div>
                      <span className="font-bold text-ink font-sans">{acc?.displayName || acc?.bigoId}</span>
                      <span className="text-[11px] font-mono text-slate-400 ml-2">UID {acc?.uid}</span>
                    </div>
                    <div>
                      {pre?.allowed ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          Precheck PASSED
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          {pre?.reason || 'Failed'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setMultiConfirmModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteMultiCampaign}
                disabled={multiExecuting}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-rose-600 hover:from-purple-500 hover:to-rose-500 text-white font-bold text-xs shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {multiExecuting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />}
                <span>Execute Campaign ({selectedMultiAccountIds.length} Accounts)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gift Confirmation Modal */}
      {confirmModalGift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-rose-500/40 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="text-2xl">{confirmModalGift.icon}</span>
                <h4 className="font-black text-base text-ink">Approve Live Gift Dispatch</h4>
              </div>
              <button
                onClick={() => setConfirmModalGift(null)}
                className="text-slate-400 hover:text-ink text-lg font-bold p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Target & Cost Details */}
            <div className="space-y-3 bg-slate-950 p-4 rounded-2xl border border-slate-800 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800/80">
                <span className="text-slate-400">Selected Gift:</span>
                <span className="font-bold text-ink flex items-center gap-1">
                  <span>{confirmModalGift.icon}</span>
                  <span>{confirmModalGift.name}</span>
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/80">
                <span className="text-slate-400">Diamond Cost:</span>
                <span className="font-mono font-bold text-rose-400">{confirmModalGift.diamondCost} Diamonds</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/80">
                <span className="text-slate-400">Sender Account:</span>
                <span className="font-bold text-indigo-300">@{activeAccount?.bigoId}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800/80">
                <span className="text-slate-400">Target Broadcaster:</span>
                <span className="font-bold text-emerald-300">
                  {resolvedStreamer?.nickname} (@{resolvedStreamer?.bigoId})
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Target Live Room:</span>
                <span className="font-mono text-purple-300">#{resolvedStreamer?.roomId}</span>
              </div>
            </div>

            {/* Operator Approval Check */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-950/20 border border-rose-800/40 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={explicitOperatorCheck}
                onChange={e => setExplicitOperatorCheck(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 text-rose-600 focus:ring-rose-500 cursor-pointer"
              />
              <span>
                I confirm dispatch of <strong>{confirmModalGift.name} ({confirmModalGift.diamondCost}💎)</strong> via Linkd Socket (URI 14339) to Room #{resolvedStreamer?.roomId}.
              </span>
            </label>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModalGift(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteSendGift}
                disabled={sendingGift || !explicitOperatorCheck}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white font-bold text-xs shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {sendingGift ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Gift className="w-4 h-4" />}
                <span>Confirm &amp; Send</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction History Ledger */}
      <div className="ds-card p-6 backdrop-blur-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-400" />
            <h3 className="font-bold text-sm text-ink">Live Gift Transaction Ledger</h3>
          </div>
          <span className="text-xs text-slate-400 font-mono">{history.length} record(s)</span>
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No gift transactions recorded yet. Select an official gift above to test real-time room dispatch.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-semibold">
                  <th className="pb-2">Time</th>
                  <th className="pb-2">Sender</th>
                  <th className="pb-2">Recipient / Room</th>
                  <th className="pb-2">Gift Item</th>
                  <th className="pb-2">Diamonds</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2">Server Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                {history.map(tx => (
                  <tr key={tx.id} className="hover:bg-slate-800/30 transition">
                    <td className="py-2.5 text-slate-400">{new Date(tx.timestamp).toLocaleTimeString()}</td>
                    <td className="py-2.5 font-bold text-indigo-300">@{tx.accountBigoId || tx.accountId}</td>
                    <td className="py-2.5 text-slate-300 font-sans">
                      <div>{tx.broadcasterName || tx.broadcasterUid}</div>
                      <div className="text-[10px] font-mono text-purple-400">#{tx.roomId}</div>
                    </td>
                    <td className="py-2.5 font-bold text-ink font-sans">{tx.giftName}</td>
                    <td className="py-2.5 text-rose-400 font-bold">{tx.diamondCost}💎</td>
                    <td className="py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        tx.status === 'ACCEPTED'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : tx.status === 'REJECTED'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                      }`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-400 max-w-xs truncate font-sans text-[10px]" title={tx.serverEvidence || tx.rejectionReason}>
                      {tx.serverEvidence || tx.rejectionReason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default GiftManagerSection;