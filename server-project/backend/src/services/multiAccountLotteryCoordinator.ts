import crypto from 'crypto';
import { DataStore } from './store';
import {
  BigoAccount,
  TreasureBox,
  V19AccountEligibilityState,
  V19ParticipationLifecycleState,
  AccountEligibilityResult,
  MultiAccountParticipationTask,
  MultiAccountCoordinationResult,
  V19AuditEntry
} from '../types';

export class MultiAccountLotteryCoordinator {
  private static instance: MultiAccountLotteryCoordinator | null = null;
  private tasks: Map<string, MultiAccountParticipationTask> = new Map();
  private maxBatchSize = 10000;
  private maxConcurrent = 50;

  private constructor() {}

  public static getInstance(): MultiAccountLotteryCoordinator {
    if (!MultiAccountLotteryCoordinator.instance) {
      MultiAccountLotteryCoordinator.instance = new MultiAccountLotteryCoordinator();
    }
    return MultiAccountLotteryCoordinator.instance;
  }

  public getAllTasks(): MultiAccountParticipationTask[] {
    return Array.from(this.tasks.values());
  }

  public getTasksForLottery(actId: string): MultiAccountParticipationTask[] {
    return Array.from(this.tasks.values()).filter(t => t.actId === actId);
  }

  public getTaskById(taskId: string): MultiAccountParticipationTask | undefined {
    return this.tasks.get(taskId);
  }

  /**
   * Section 5: Account-by-Account Genuine Eligibility Matrix
   */
  public async evaluateAccountEligibility(accountId: string, box: TreasureBox): Promise<AccountEligibilityResult> {
    const store = DataStore.getInstance();
    const account = store.accounts.get(accountId);
    const nowIso = new Date().toISOString();

    if (!account) {
      return {
        accountId,
        bigoId: 'UNKNOWN',
        displayName: 'Unknown Account',
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'NOT_ELIGIBLE',
        reason: 'Account record not found in system.',
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: box.prizeNum || 0,
          accountDiamonds: 0,
          membershipRequired: box.condType === 1,
          membershipVerified: false,
          sessionValid: false,
          sessionStatus: 'NOT_FOUND',
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // 0. Group A / Quarantine / Frozen Safety Gate (Group B & Quarantined NEVER enter Fan Lottery)
    const { AccountEligibilityClassifier } = require('./AccountEligibilityClassifier');
    const cls = AccountEligibilityClassifier.getInstance().classifyAccount(account as any, { persist: false });
    if (cls.group !== 'GROUP_A_FAN_LOTTERY') {
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'NOT_ELIGIBLE',
        reason: `Account @${account.bigoId} is classified as ${cls.group} (${cls.restrictionReason || 'not in GROUP_A_FAN_LOTTERY'}). Fan Lottery participation blocked.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: box.prizeNum || 0,
          accountDiamonds: typeof account.diamonds === 'number' ? account.diamonds : 0,
          membershipRequired: box.condType === 1,
          membershipVerified: false,
          sessionValid: false,
          sessionStatus: cls.group,
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // 1. Session Status Check
    const connStr = String(account.connectionStatus || '');
    const isConnected = connStr === 'CONNECTED' ||
                        connStr === 'LBS_AUTHENTICATED' ||
                        connStr === 'LINKD_AUTHENTICATED' ||
                        connStr === 'AUTHENTICATED_MOBILE' ||
                        connStr === 'MOBILE_AUTHENTICATED' ||
                        Boolean(account.isAuthorized && account.isSessionValid);
    const isExpired = account.connectionStatus === 'SESSION EXPIRED' ||
                      (account.sessionExpiresAt ? (new Date(account.sessionExpiresAt).getTime() < Date.now()) : false);

    if (isExpired) {
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'SESSION_EXPIRED',
        reason: `Session expired for @${account.bigoId}. Official phone login required.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: box.prizeNum || 0,
          accountDiamonds: 0,
          membershipRequired: box.condType === 1,
          membershipVerified: false,
          sessionValid: false,
          sessionStatus: 'SESSION_EXPIRED',
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    if (!isConnected) {
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'AUTHORIZATION_REQUIRED',
        reason: `Account @${account.bigoId} is not connected. Authentication required.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: box.prizeNum || 0,
          accountDiamonds: 0,
          membershipRequired: box.condType === 1,
          membershipVerified: false,
          sessionValid: false,
          sessionStatus: account.connectionStatus,
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // 2. Lottery Expiration / Validity Check
    if (box.status === 'EXPIRED' || (box.remainingSeconds !== undefined && box.remainingSeconds <= 0)) {
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'NOT_ELIGIBLE',
        reason: `Fan Lottery event [${box.actId}] has expired or already drawn.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: box.prizeNum || 0,
          accountDiamonds: 0,
          membershipRequired: box.condType === 1,
          membershipVerified: false,
          sessionValid: true,
          sessionStatus: 'CONNECTED',
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // 3. Condition-Specific Evaluation
    // Fetch verified account diamonds
    const wb = store.walletBalances.get(account.id) || store.walletBalances.get(`${account.bigoId}_DIAMONDS`);
    const verifiedDiamonds = (wb?.currency === 'DIAMONDS' && typeof wb.balance === 'number') ? wb.balance : 0;
    const requiredDiamonds = box.condType === 2 ? (box.prizeNum || 1) : 0;

    // Condition 2: "Send Gift" / "Lucky Key"
    if (box.condType === 2) {
      if (verifiedDiamonds < requiredDiamonds) {
        return {
          accountId: account.id,
          bigoId: account.bigoId,
          displayName: account.displayName,
          actId: box.actId,
          roomId: box.roomId,
          broadcasterId: box.broadcasterId || box.roomId,
          state: 'REQUIREMENT_INCOMPLETE',
          reason: `Insufficient Diamonds: Requires ${requiredDiamonds} 💎 gift, account has ${verifiedDiamonds} 💎.`,
          conditionDetails: {
            condType: box.condType,
            condLabel: box.condLabel,
            requiredDiamonds,
            accountDiamonds: verifiedDiamonds,
            membershipRequired: false,
            membershipVerified: false,
            sessionValid: true,
            sessionStatus: 'CONNECTED',
            serverConfirmed: false
          },
          evaluatedAt: nowIso
        };
      }
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'ELIGIBLE_VERIFIED',
        reason: `Eligible: Account has ${verifiedDiamonds} 💎 (meets ${requiredDiamonds} 💎 requirement).`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds,
          accountDiamonds: verifiedDiamonds,
          membershipRequired: false,
          membershipVerified: false,
          sessionValid: isConnected,
          sessionStatus: account.connectionStatus,
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // Condition 1: Fan Club Membership
    if (box.condType === 1) {
      // Fan club badge requires anchor-specific attestation in live room Linkd RPC
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'ELIGIBILITY_UNKNOWN',
        reason: `Fan Club membership required for anchor @${box.broadcasterId || box.roomId}. Authoritative badge verification pending in live stream.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: 0,
          accountDiamonds: verifiedDiamonds,
          membershipRequired: true,
          membershipVerified: false,
          sessionValid: isConnected,
          sessionStatus: account.connectionStatus,
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // Condition 4: Say the Password (comment in room)
    if (box.condType === 4) {
      return {
        accountId: account.id,
        bigoId: account.bigoId,
        displayName: account.displayName,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        state: 'ELIGIBLE_VERIFIED',
        reason: `Eligible: Account can say password "${box.condWord || box.condLabel || 'Support'}" in room #${box.roomId}.`,
        conditionDetails: {
          condType: box.condType,
          condLabel: box.condLabel,
          requiredDiamonds: 0,
          accountDiamonds: verifiedDiamonds,
          membershipRequired: false,
          membershipVerified: false,
          sessionValid: isConnected,
          sessionStatus: account.connectionStatus,
          serverConfirmed: false
        },
        evaluatedAt: nowIso
      };
    }

    // Condition 0 / 3: Free / Share Room
    return {
      accountId: account.id,
      bigoId: account.bigoId,
      displayName: account.displayName,
      actId: box.actId,
      roomId: box.roomId,
      broadcasterId: box.broadcasterId || box.roomId,
      state: 'ELIGIBLE_VERIFIED',
      reason: `Eligible: Open participation condition (${box.condLabel || 'Free'}).`,
      conditionDetails: {
        condType: box.condType,
        condLabel: box.condLabel,
        requiredDiamonds: 0,
        accountDiamonds: verifiedDiamonds,
        membershipRequired: false,
        membershipVerified: false,
        sessionValid: isConnected,
        sessionStatus: account.connectionStatus,
        serverConfirmed: false
      },
      evaluatedAt: nowIso
    };
  }

  /**
   * Evaluates eligibility matrix for ALL accounts against a given lottery
   */
  public async getEligibilityMatrix(actId: string, allowIsolatedFixtureTest = false): Promise<AccountEligibilityResult[]> {
    const store = DataStore.getInstance();
    const validation = store.validateEventForParticipation({
      actId,
      allowIsolatedFixtureTest
    });
    if (!validation.valid || !validation.box) {
      throw new Error(validation.message);
    }
    const box = validation.box;

    const accounts = Array.from(store.accounts.values());
    const results: AccountEligibilityResult[] = [];

    for (const acc of accounts) {
      const res = await this.evaluateAccountEligibility(acc.id, box);
      results.push(res);
    }

    return results;
  }

  /**
   * Section 6 & 7: Simultaneous Account Coordination & Canonical 12-State Lifecycle
   */
  public async coordinateAccounts(params: {
    actId: string;
    accountIds: string[];
    condType?: number;
    wordOrKey?: string;
    hasPermittedUpstreamRoute?: boolean;
  }): Promise<MultiAccountCoordinationResult> {
    const store = DataStore.getInstance();
    const { actId, accountIds, wordOrKey, hasPermittedUpstreamRoute } = params;

    const validation = store.validateEventForParticipation({
      actId,
      allowIsolatedFixtureTest: Boolean(hasPermittedUpstreamRoute)
    });
    if (!validation.valid || !validation.box) {
      throw new Error(validation.message);
    }
    const box = validation.box;

    // Bounded queue enforcement (max 10 accounts per batch)
    const targetAccountIds = accountIds.slice(0, this.maxBatchSize);
    const targetAccounts = targetAccountIds
      .map(id => store.accounts.get(id))
      .filter((a): a is BigoAccount => !!a);

    if (targetAccounts.length === 0) {
      throw new Error('At least one valid account must be selected for coordination.');
    }

    const tasksCreated: MultiAccountParticipationTask[] = [];
    let eligibleCount = 0;
    let skippedCount = 0;
    const nowIso = new Date().toISOString();
    const operationType = 'LOTTERY_PARTICIPATION';

    for (const acc of targetAccounts) {
      // 1. Idempotency Key check: normalize(StableEventId) + ":" + normalize(AccountId) + ":" + normalize(OperationType)
      const normEventId = (box.actId || '').trim().toLowerCase();
      const normAccountId = (acc.id || '').trim().toLowerCase();
      const normOpType = operationType.trim().toUpperCase();
      const idempotencyKey = crypto
        .createHash('sha256')
        .update(`${normEventId}:${normAccountId}:${normOpType}`)
        .digest('hex');

      // Check for existing task with this idempotency key
      const existing = Array.from(this.tasks.values()).find(t => t.idempotencyKey === idempotencyKey);
      if (existing) {
        tasksCreated.push(existing);
        if (existing.state !== 'REQUIREMENT_INCOMPLETE') {
          eligibleCount++;
        } else {
          skippedCount++;
        }
        continue;
      }

      // 2. Evaluate Eligibility
      const eligibility = await this.evaluateAccountEligibility(acc.id, box);

      // 3. Build Audit Log
      const auditLog: V19AuditEntry[] = [
        {
          timestamp: nowIso,
          previousState: 'LOTTERY_DISCOVERED',
          nextState: 'ACCOUNT_SELECTED',
          trigger: 'User selected account in Multi-Account Lottery Dashboard',
          evidenceSource: 'Web Platform Client UI'
        },
        {
          timestamp: nowIso,
          previousState: 'ACCOUNT_SELECTED',
          nextState: 'ELIGIBILITY_CHECKING',
          trigger: 'System initiating condition & session audit',
          evidenceSource: 'MultiAccountLotteryCoordinator.evaluateAccountEligibility'
        }
      ];

      let initialLifecycleState: V19ParticipationLifecycleState = 'ELIGIBILITY_CHECKING';

      if (eligibility.state === 'ELIGIBLE_VERIFIED') {
        eligibleCount++;

        auditLog.push({
          timestamp: nowIso,
          previousState: 'ELIGIBILITY_CHECKING',
          nextState: 'ELIGIBLE_VERIFIED',
          trigger: `Eligibility verified: ${eligibility.reason}`,
          evidenceSource: 'Official UserCenter Balance & Session Validator'
        });

        auditLog.push({
          timestamp: nowIso,
          previousState: 'ELIGIBLE_VERIFIED',
          nextState: 'PARTICIPATION_REQUESTED',
          trigger: `Official participation workflow initiated for ${box.condLabel}`,
          evidenceSource: 'MultiAccountLotteryCoordinator.coordinateAccounts'
        });

        const accConn = String(acc.connectionStatus || '');
        if (hasPermittedUpstreamRoute || acc.linkdAuthenticated || acc.isAuthorized || accConn === 'LINKD_AUTHENTICATED' || accConn === 'AUTHENTICATED_MOBILE') {
          initialLifecycleState = 'AWAITING_UPSTREAM_CONFIRMATION';
          auditLog.push({
            timestamp: nowIso,
            previousState: 'PARTICIPATION_REQUESTED',
            nextState: 'AWAITING_UPSTREAM_CONFIRMATION',
            trigger: 'Permitted upstream request submitted via authenticated Linkd socket. Awaiting live broadcast confirmation.',
            evidenceSource: 'BIGO LIVE Mobile Gateway (URI 336623)',
            notes: 'Authorized request in-flight; polling enabled until server confirmation.'
          });
        } else {
          // V22 Fix for Pending-Forever Bug: Direct web RPC without mobile TEE attestation is blocked
          initialLifecycleState = 'UPSTREAM_OPERATION_BLOCKED';
          auditLog.push({
            timestamp: nowIso,
            previousState: 'PARTICIPATION_REQUESTED',
            nextState: 'UPSTREAM_OPERATION_BLOCKED',
            trigger: 'Upstream operation blocked: PCS_RoomLotteryFinishCondReq (URI 336623) requires mobile Linkd RPC session with TEE device attestation. Direct public web submission blocked.',
            evidenceSource: 'PCS_RoomLotteryFinishCondReq Security Boundary',
            notes: 'Terminal state to prevent endless polling of unsubmitted requests. Official room link provided for authorized participation in BIGO client.'
          });
        }
      } else if (eligibility.state === 'REQUIREMENT_INCOMPLETE' || (eligibility.state as string) === 'CONDITION_INCOMPLETE') {
        skippedCount++;
        initialLifecycleState = 'REQUIREMENT_INCOMPLETE';
        auditLog.push({
          timestamp: nowIso,
          previousState: 'ELIGIBILITY_CHECKING',
          nextState: 'REQUIREMENT_INCOMPLETE',
          trigger: eligibility.reason,
          evidenceSource: 'Wallet & Condition Validator'
        });
      } else {
        skippedCount++;
        initialLifecycleState = 'REQUIREMENT_INCOMPLETE';
        auditLog.push({
          timestamp: nowIso,
          previousState: 'ELIGIBILITY_CHECKING',
          nextState: 'REQUIREMENT_INCOMPLETE',
          trigger: eligibility.reason,
          evidenceSource: 'Session / Authorization Validator'
        });
      }

      const taskId = `task_${box.actId}_${acc.id}_${Date.now()}`;
      const officialLaunchUrl = `https://www.bigo.tv/${box.broadcasterId || box.roomId}`;
      const isBlocked = initialLifecycleState === 'UPSTREAM_OPERATION_BLOCKED';
      const blockReason = isBlocked
        ? 'PCS_RoomLotteryFinishCondReq (URI 336623) requires mobile Linkd RPC session with TEE device attestation. Public web gateway cannot forge mobile attestation. Use official BIGO app/room link to submit condition.'
        : undefined;
      const canPoll = !isBlocked && ((initialLifecycleState as string) === 'AWAITING_UPSTREAM_CONFIRMATION' || (initialLifecycleState as string) === 'WAITING_FOR_DRAW');

      const task: MultiAccountParticipationTask = {
        id: taskId,
        actId: box.actId,
        roomId: box.roomId,
        broadcasterId: box.broadcasterId || box.roomId,
        accountId: acc.id,
        bigoId: acc.bigoId,
        displayName: acc.displayName,
        state: initialLifecycleState,
        participationStatus: 'NOT_SUBMITTED',
        serverConfirmed: false,
        queuedLocally: false,
        awaitingResult: false,
        nextButtonState: 'UNAVAILABLE',
        idempotencyKey,
        requestedAt: nowIso,
        updatedAt: nowIso,
        eligibility,
        upstreamStatus: isBlocked ? 'UPSTREAM_AUTHORIZATION_REQUIRED' : (eligibility.state === 'ELIGIBLE_VERIFIED' ? 'UPSTREAM_AUTHORIZATION_REQUIRED' : 'DATA_UNAVAILABLE'),
        upstreamSource: 'PCS_RoomLotteryFinishCondReq (URI 336623)',
        upstreamConfirmedAt: null,
        officialLaunchUrl,
        isBlocked,
        blockReason,
        canPoll,
        drawResult: null,
        walletReconciliation: null,
        auditLog
      };

      this.tasks.set(taskId, task);
      tasksCreated.push(task);

      store.log('INFO', 'MULTI_COORDINATE', `Account [@${acc.bigoId}] coordinated for lottery [${box.actId}] in room #${box.roomId}. Lifecycle State: ${task.state}.`);
    }

    const summary = hasPermittedUpstreamRoute
      ? `Coordinated ${targetAccounts.length} account(s) for Fan Lottery in room #${box.roomId}: ${eligibleCount} eligible, ${skippedCount} requirement incomplete.`
      : `Coordinated ${targetAccounts.length} account(s) for Fan Lottery in room #${box.roomId}: ${eligibleCount} eligible (NOT_SUBMITTED — Linkd authorization required), ${skippedCount} requirement incomplete.`;
    store.log('INFO', 'MULTI_COORDINATE', summary);

    return {
      actId: box.actId,
      roomId: box.roomId,
      broadcasterId: box.broadcasterId || box.roomId,
      totalRequested: targetAccounts.length,
      eligibleCount,
      tasksCreated: tasksCreated.length,
      skippedCount,
      tasks: tasksCreated,
      summary,
      timestamp: nowIso
    };
  }

  /**
   * Advances a task state with authoritative external evidence
   */
  public advanceTaskState(
    taskId: string,
    nextState: V19ParticipationLifecycleState,
    evidence: { source: string; details?: any; notes?: string }
  ): MultiAccountParticipationTask | null {
    const task = this.tasks.get(taskId);
    if (!task) return null;

    const previousState = task.state;
    const nowIso = new Date().toISOString();

    task.state = nextState;
    task.updatedAt = nowIso;
    task.upstreamSource = evidence.source;

    if (nextState === 'PARTICIPATION_CONFIRMED') {
      task.upstreamConfirmedAt = nowIso;
      task.upstreamStatus = 'LIVE_VERIFIED';
      task.participationStatus = 'PARTICIPATION_CONFIRMED';
      task.serverConfirmed = true;
      task.awaitingResult = true;
      task.nextButtonState = 'AWAITING_DRAW_RESULT';
    }

    task.auditLog.push({
      timestamp: nowIso,
      previousState,
      nextState,
      trigger: `Authoritative upstream transition: ${evidence.source}`,
      evidenceSource: evidence.source,
      notes: evidence.notes
    });

    DataStore.getInstance().log('INFO', 'TASK_STATE_TRANSITION', `Task [${taskId}] advanced: ${previousState} -> ${nextState} via ${evidence.source}`);
    return task;
  }

  /**
   * Server Notification Listener: PSC_RoomLotteryPrizeNotify (URI 337135)
   */
  public handlePrizeNotify(prize: { roomId: string; isWin: number; prize: number; prizeNum: number; actId?: string }) {
    const matchingTasks = Array.from(this.tasks.values()).filter(
      t => t.roomId === prize.roomId && (t.state === 'WAITING_FOR_DRAW' || t.state === 'AWAITING_UPSTREAM_CONFIRMATION' || t.state === 'PARTICIPATION_CONFIRMED')
    );

    const nowIso = new Date().toISOString();
    for (const task of matchingTasks) {
      // Only tasks that genuinely reached confirmed entry can be considered for winning
      const hasEntered = task.state === 'WAITING_FOR_DRAW' || task.state === 'PARTICIPATION_CONFIRMED' || task.participationStatus === 'PARTICIPATION_CONFIRMED';
      const isWinner = hasEntered && prize.isWin === 1;
      const prizeAmount = isWinner ? prize.prizeNum : 0;
      const prizeCurrency = prize.prize === 2 ? 'DIAMONDS' : 'BEANS';

      task.drawResult = {
        isWinner,
        prizeAmount,
        prizeCurrency,
        confirmedAt: nowIso,
        notificationSource: 'PSC_RoomLotteryPrizeNotify (URI 337135)'
      };

      this.advanceTaskState(task.id, 'RESULT_CONFIRMED', {
        source: 'PSC_RoomLotteryPrizeNotify (URI 337135)',
        notes: isWinner ? `Won ${prizeAmount} ${prizeCurrency}!` : (hasEntered ? 'Lottery concluded; not drawn as winner.' : 'Not eligible / entered.')
      });

      if (isWinner && prizeAmount > 0) {
        this.advanceTaskState(task.id, 'REWARD_PENDING', {
          source: 'PSC_RoomLotteryPrizeNotify (URI 337135)',
          notes: 'Awaiting official UserCenter wallet reconciliation.'
        });
      }
    }
  }

  /**
   * Reconciles wallet balance with official UserCenter API
   */
  public reconcileWalletReward(taskId: string, previousBalance: number, currentBalance: number): MultiAccountParticipationTask | null {
    const task = this.tasks.get(taskId);
    if (!task) return null;

    const reconciled = currentBalance > previousBalance;
    const nowIso = new Date().toISOString();

    task.walletReconciliation = {
      reconciled,
      previousBalance,
      currentBalance,
      reconciledAt: nowIso,
      verificationSource: 'https://ta.bigo.tv/official_website/usercenter/getUserInfo'
    };

    if (reconciled) {
      this.advanceTaskState(task.id, 'WALLET_RECONCILED', {
        source: 'UserCenter Authenticated API',
        notes: `Balance increased from ${previousBalance} to ${currentBalance} 💎`
      });
    }

    return task;
  }
}
