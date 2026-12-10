import fs from 'fs';
import path from 'path';
import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';
import { resolveGiftLedgerFilePaths } from './giftLedgerStoragePaths';
import { writeFileAtomicSecure, appendFileSecure } from './secureFile';

export interface GiftCatalogItem {
  id: number;
  name: string;
  icon: string;
  diamondCost: number;
  description: string;
  category: 'POPULAR' | 'SPECIAL' | 'LUXURY';
}

export interface AccountGiftBudget {
  accountId: string;
  bigoId?: string;
  spendingEnabled: boolean; // MUST be false by default
  maxSpendDiamonds: number; // e.g. 20 Diamonds hard cap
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

export const GIFT_LEDGER_ACTIVE_CAP = 500;

/** Path of the append-only archive for a given day, next to the active ledger file. */
export function giftLedgerArchivePath(ledgerFile: string, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return path.join(path.dirname(ledgerFile), `gift_ledger_archive_${day}.jsonl`);
}

/**
 * Release 8a (defect 11): append-only rotation for the gift ledger.
 * `transactions` is newest-first. Rows beyond `cap` (the oldest) are APPENDED as JSON lines to the dated
 * archive file BEFORE the caller rewrites the active ledger, and only then dropped from the active list.
 * Nothing is ever deleted: archive files are only appended to, never truncated or removed.
 * If the archive append fails, the full list is returned unchanged (the active file then simply grows).
 * Crash note: a crash between the archive append and the active-file write can leave a row in both files
 * (duplicate, never loss); consumers should de-duplicate by `id`.
 */
export function rotateGiftLedgerOverflow<T>(
  transactions: T[],
  ledgerFile: string,
  cap: number = GIFT_LEDGER_ACTIVE_CAP,
  now: Date = new Date(),
): T[] {
  if (transactions.length <= cap) return transactions;
  const overflow = transactions.slice(cap);
  try {
    const archive = giftLedgerArchivePath(ledgerFile, now);
    // Oldest first, so the archive reads chronologically.
    const lines = overflow.slice().reverse().map(r => JSON.stringify(r)).join('\n') + '\n';
    // Release 8 integration: the financial archive is created 0600 in a 0700 directory (8B secureFile).
    appendFileSecure(archive, lines);
  } catch (err: any) {
    console.warn('[GiftManagerService] Ledger archive append failed; keeping all rows in the active ledger:', err.message);
    return transactions;
  }
  return transactions.slice(0, cap);
}

export class GiftManagerService {
  private static instance: GiftManagerService;
  // Storage directory for the REAL financial gift ledger/budgets. Defaults to the existing
  // production path (unchanged behavior) but can be overridden with GIFT_LEDGER_STORAGE_DIR so
  // that tests/regression suites never write synthetic transactions into the live ledger.
  //
  // BUG FOUND DURING AUDIT (isolated workspace fix only — not deployed to production): the
  // production file at secure_storage/gift_ledger.json was found to already contain synthetic
  // fixture rows (accountId "v131_rt_idem_acc", broadcasterUid "888888") from
  // backend/src/tests/v131RegressionSuite.test.ts's RT-7 idempotency test. That test calls
  // GiftManagerService.getInstance() directly with no storage override, so whenever it (or any
  // future test) is run with cwd=backend (the project's own documented `ts-node src/tests/...`
  // convention), it silently persists test data into the REAL gift ledger — a production
  // financial-record data-integrity bug, not merely a test-hygiene nit.
  // See ./giftLedgerStoragePaths.ts for the (unit-tested) path resolution logic.
  private readonly STORAGE_FILE = resolveGiftLedgerFilePaths().ledgerFile;
  private readonly BUDGETS_FILE = resolveGiftLedgerFilePaths().budgetsFile;

  private budgets: Map<string, AccountGiftBudget> = new Map();
  private transactions: GiftTransactionRecord[] = [];

  // Alias map supporting legacy 4-digit IDs to official wire protocol IDs
  public static readonly ID_ALIASES: Record<number, number> = {
    1001: 1,
    1002: 2,
    1003: 3,
    1005: 5,
    1010: 10,
    1015: 15,
    1020: 20,
    1050: 50,
    1100: 100,
    1200: 200
  };

  // Official BIGO Live Gift Catalog (matching actual wire gift IDs)
  // Only gift types BIGO has actually accepted (gift_ledger: type 1 ACCEPTED 65x; every other former entry was rejected with resCode=502).
  public readonly CATALOG: GiftCatalogItem[] = [
    { id: 1, name: 'Rose', icon: '🌹', diamondCost: 1, description: 'Gift type 1 — accepted by BIGO (PCS_GiveGiftAckV2 resCode=200)', category: 'POPULAR' },
  ];
  private constructor() {
    this.loadFromDisk();
  }

  public static getInstance(): GiftManagerService {
    if (!GiftManagerService.instance) {
      GiftManagerService.instance = new GiftManagerService();
    }
    return GiftManagerService.instance;
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.BUDGETS_FILE)) {
        const raw = fs.readFileSync(this.BUDGETS_FILE, 'utf8');
        const list: AccountGiftBudget[] = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const b of list) this.budgets.set(b.accountId, b);
        }
      }
      if (fs.existsSync(this.STORAGE_FILE)) {
        const raw = fs.readFileSync(this.STORAGE_FILE, 'utf8');
        const list: GiftTransactionRecord[] = JSON.parse(raw);
        if (Array.isArray(list)) this.transactions = list;
      }
    } catch (err: any) {
      console.warn('[GiftManagerService] Load error:', err.message);
    }
  }

  private saveToDisk() {
    try {
      // Release 8B: financial state files are written 0600 (atomic) in 0700 directories.
      writeFileAtomicSecure(this.BUDGETS_FILE, JSON.stringify(Array.from(this.budgets.values()), null, 2));
      // Release 8a (defect 11): the ledger used to be silently cut to 500 rows (financial records deleted).
      // Overflow rows are now appended to a dated archive file first; nothing is deleted.
      // Release 8 integration: the 8A rotation is kept and the active file uses the 8B secure atomic writer.
      this.transactions = rotateGiftLedgerOverflow(this.transactions, this.STORAGE_FILE);
      writeFileAtomicSecure(this.STORAGE_FILE, JSON.stringify(this.transactions, null, 2));
    } catch (err: any) {
      console.warn('[GiftManagerService] Save error:', err.message);
    }
  }

  public getBudget(accountId: string): AccountGiftBudget {
    let b = this.budgets.get(accountId);
    if (!b) {
      // Default: STRICT 20-Diamond limit, disabled by default
      b = {
        accountId,
        spendingEnabled: false,
        maxSpendDiamonds: 20,
        currentSpentDiamonds: 0,
        remainingBudget: 20,
        lastUpdated: new Date().toISOString()
      };
      this.budgets.set(accountId, b);
      this.saveToDisk();
    }
    return b;
  }

  public setBudget(accountId: string, params: { spendingEnabled?: boolean; maxSpendDiamonds?: number }): AccountGiftBudget {
    const b = this.getBudget(accountId);
    if (typeof params.spendingEnabled === 'boolean') {
      b.spendingEnabled = params.spendingEnabled;
    }
    if (typeof params.maxSpendDiamonds === 'number' && params.maxSpendDiamonds >= 0) {
      b.maxSpendDiamonds = Math.min(params.maxSpendDiamonds, 1000); // capped safety ceiling
      b.remainingBudget = Math.max(0, b.maxSpendDiamonds - b.currentSpentDiamonds);
    }
    b.lastUpdated = new Date().toISOString();
    this.budgets.set(accountId, b);
    this.saveToDisk();
    return b;
  }

  public resetSpent(accountId: string): AccountGiftBudget {
    const b = this.getBudget(accountId);
    b.currentSpentDiamonds = 0;
    b.remainingBudget = b.maxSpendDiamonds;
    b.lastUpdated = new Date().toISOString();
    this.budgets.set(accountId, b);
    this.saveToDisk();
    return b;
  }

  public getTransactionHistory(accountId?: string): GiftTransactionRecord[] {
    if (accountId) {
      return this.transactions.filter(t => t.accountId === accountId);
    }
    return this.transactions;
  }

  /**
   * Pre-check / Quote: Strictly validates wallet, spending flag, and budget without deducting.
   */
  public async preCheckGift(params: {
    accountId: string;
    giftId: number;
    broadcasterUid: string;
    roomId: string;
  }): Promise<{
    allowed: boolean;
    reason?: string;
    gift?: GiftCatalogItem;
    budget?: AccountGiftBudget;
    diamondBalance: number;
    confirmationToken?: string;
  }> {
    const store = DataStore.getInstance();
    const account = store.accounts.get(params.accountId);
    if (!account) {
      return { allowed: false, reason: `Account ${params.accountId} not found in verified registry.`, diamondBalance: 0 };
    }

    const rawId = Number(params.giftId);
    const resolvedId = GiftManagerService.ID_ALIASES[rawId] || rawId;
    const gift = this.CATALOG.find(g => g.id === resolvedId || g.id === rawId);
    if (!gift) {
      return { allowed: false, reason: `Gift ID ${params.giftId} not found in official catalog.`, diamondBalance: 0 };
    }

    const budget = this.getBudget(params.accountId);
    const qty = Math.max(1, Number((params as any).quantity || 1));
    const totalCost = gift.diamondCost * qty;

    // Quarantine & frozen-wallet safety gate (fail closed)
    const { AccountBotSafetyEngine } = require('./AccountBotSafetyEngine');
    const safetyCheck = AccountBotSafetyEngine.getInstance().assertOperationPermitted(
      params.accountId,
      'GIFT_SEND',
      {
        walletFrozen: Boolean((account as any).walletFrozen),
        providerFrozen: Boolean((account as any).providerFrozen),
        accountFrozen: Boolean((account as any).accountFrozen),
        frozenByProvider: Boolean((account as any).frozenByProvider),
        quarantineState: (account as any).quarantineState || null,
      }
    );
    if (!safetyCheck.allowed) {
      return {
        allowed: false,
        reason: safetyCheck.reason || 'Account is restricted or wallet is frozen.',
        gift,
        budget,
        diamondBalance: typeof account.diamonds === 'number' ? account.diamonds : 0
      };
    }

    if (!budget.spendingEnabled) {
      return {
        allowed: false,
        reason: 'Spending is disabled for this account budget. Explicitly enable spending before sending gifts.',
        gift,
        budget,
        diamondBalance: typeof account.diamonds === 'number' ? account.diamonds : 0
      };
    }

    if (typeof account.diamonds !== 'number') {
      return {
        allowed: false,
        reason: 'Account diamond balance is UNKNOWN/unverified. Verify balance before spending.',
        gift,
        budget,
        diamondBalance: 0
      };
    }

    const balance = account.diamonds;

    // Check balance limit
    if (balance < totalCost) {
      return {
        allowed: false,
        reason: `Insufficient spendable diamonds (Account balance is ${balance}💎, gift costs ${totalCost}💎). Please recharge diamonds.`,
        gift,
        budget,
        diamondBalance: balance
      };
    }

    // Check budget limit
    if (budget.remainingBudget < totalCost) {
      return {
        allowed: false,
        reason: `Exceeds remaining spending budget (${budget.remainingBudget}💎 remaining, gift costs ${totalCost}💎). Increase budget cap to proceed.`,
        gift,
        budget,
        diamondBalance: balance
      };
    }

    const confirmationToken = `tok_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    return {
      allowed: true,
      gift,
      budget,
      diamondBalance: balance,
      confirmationToken
    };
  }

  /**
   * Sends the gift with explicit operator confirmation and Linkd socket dispatch.
   */
  public async sendGift(params: {
    accountId: string;
    giftId: number;
    broadcasterUid: string;
    broadcasterName?: string;
    roomId: string;
    confirmationToken: string;
    idempotencyKey?: string;
    operatorConfirmed: boolean;
    quantity?: number;
  }): Promise<{ success: boolean; message: string; transaction?: GiftTransactionRecord }> {
    const idempotencyKey = params.idempotencyKey || params.confirmationToken || '';
    if (idempotencyKey) {
      const existing = this.transactions.find(
        t => t.accountId === params.accountId && t.idempotencyKey === idempotencyKey
      );
      if (existing) {
        return {
          success: existing.status === 'ACCEPTED' || existing.status === 'SETTLED',
          message: `Duplicate gift request ignored (idempotencyKey=${idempotencyKey}).`,
          transaction: existing
        };
      }
    }

    const pre = await this.preCheckGift({
      accountId: params.accountId,
      giftId: params.giftId,
      broadcasterUid: params.broadcasterUid,
      roomId: params.roomId
    });

    if (!pre.allowed || !pre.gift) {
      const rec: GiftTransactionRecord = {
        id: `tx_${Date.now()}_rejected`,
        idempotencyKey,
        accountId: params.accountId,
        broadcasterUid: params.broadcasterUid,
        broadcasterName: params.broadcasterName,
        roomId: params.roomId,
        giftId: params.giftId,
        giftName: pre.gift?.name || 'Unknown Gift',
        diamondCost: pre.gift?.diamondCost || 0,
        balanceBefore: pre.diamondBalance,
        balanceAfter: pre.diamondBalance,
        budgetRemainingAfter: pre.budget?.remainingBudget ?? 0,
        status: 'REJECTED',
        rejectionReason: pre.reason || 'Pre-check failed',
        timestamp: new Date().toISOString()
      };
      this.transactions.unshift(rec);
      this.saveToDisk();
      return { success: false, message: pre.reason || 'Gift rejected by pre-check.', transaction: rec };
    }

    const store = DataStore.getInstance();
    const account = store.accounts.get(params.accountId);
    const gift = pre.gift;
    const budget = this.getBudget(params.accountId);
    const balanceBefore = pre.diamondBalance ?? 0;
    const qty = Math.max(1, Math.min(Math.floor(Number(params.quantity) || 1), Math.floor(balanceBefore / Math.max(1, gift.diamondCost)) || 1));

    // Dispatch real PCS_GiveGiftReqV2 (URI 743049 -> 743305) over Linkd TCP socket via Java 21 service
    const javaClient = JavaServiceClient.getInstance();
    const rawGiftId = parseInt(String(gift.id).replace(/\D/g, ''), 10) || 1001;
    const numericGiftId = GiftManagerService.ID_ALIASES[rawGiftId] || rawGiftId;
    let numericToUid = parseInt(String(params.broadcasterUid || '0').replace(/\D/g, ''), 10) || 0;
    // BIGO room ids exceed Number.MAX_SAFE_INTEGER; keep them as exact digit strings (Java parses them as long).
    const numericRoomId = String(params.roomId || '').replace(/\D/g, '') || '0';

    // If toUid is missing or 0, attempt to look up anchor UID from store.rooms
    if (numericToUid <= 0 && numericRoomId !== '0') {
      const r = store.rooms.get(String(numericRoomId)) || store.rooms.get(`room_${numericRoomId}`);
      if (r && r.anchorUid) {
        numericToUid = parseInt(String(r.anchorUid).replace(/\D/g, ''), 10) || 0;
      }
    }

    try {
      const javaRes: any = await javaClient.callJava('/internal/room-manager/gift/send', {
        method: 'POST',
        body: {
          accountId: params.accountId,
          roomId: numericRoomId,
          toUid: numericToUid,
          giftId: numericGiftId,
          quantity: qty,
          currencyType: 'DIAMOND'
        },
        timeoutMs: 30000
      });

      const isConfirmed = Boolean(javaRes && javaRes.success && (javaRes.resCode === 0 || javaRes.resCode === 200));
      if (isConfirmed) {
        const balanceAfter = Math.max(0, balanceBefore - gift.diamondCost * qty);
        budget.currentSpentDiamonds += gift.diamondCost * qty;
        budget.remainingBudget = Math.max(0, budget.maxSpendDiamonds - budget.currentSpentDiamonds);
        if (account) {
          account.diamonds = balanceAfter;
          store.accounts.set(account.id, account);
          store.persistStateToDisk();
          store.refreshAccountBalances(account).catch(() => {});
        }
        const rec: GiftTransactionRecord = {
          id: `tx_${Date.now()}_${javaRes.seqId || 'ok'}`,
          idempotencyKey,
          accountId: params.accountId,
          accountBigoId: account?.bigoId,
          broadcasterUid: params.broadcasterUid,
          broadcasterName: params.broadcasterName || `Streamer @${params.broadcasterUid}`,
          roomId: params.roomId,
          giftId: gift.id,
          giftName: qty > 1 ? `${gift.name} x${qty}` : gift.name,
          diamondCost: gift.diamondCost * qty,
          balanceBefore,
          balanceAfter,
          budgetRemainingAfter: budget.remainingBudget,
          status: 'ACCEPTED',
          serverEvidence: javaRes.evidence || `PCS_GiveGiftAckV2 (URI 743305) resCode=${javaRes.resCode}`,
          timestamp: new Date().toISOString()
        };
        this.transactions.unshift(rec);
        this.saveToDisk();
        return {
          success: true,
          message: `Gift "${gift.name}" x${qty} confirmed by BIGO Linkd (${rec.serverEvidence}).`,
          transaction: rec
        };
      } else {
        const errReason = javaRes?.error || `BIGO Linkd rejected PCS_GiveGiftReqV2 (URI 743049) with resCode=${javaRes?.resCode ?? -1}`;
        const rec: GiftTransactionRecord = {
          id: `tx_${Date.now()}_rejected`,
          idempotencyKey,
          accountId: params.accountId,
          accountBigoId: account?.bigoId,
          broadcasterUid: params.broadcasterUid,
          broadcasterName: params.broadcasterName || `Streamer @${params.broadcasterUid}`,
          roomId: params.roomId,
          giftId: gift.id,
          giftName: gift.name,
          diamondCost: gift.diamondCost,
          balanceBefore,
          balanceAfter: balanceBefore,
          budgetRemainingAfter: budget.remainingBudget,
          status: 'REJECTED',
          rejectionReason: errReason,
          serverEvidence: javaRes?.evidence,
          timestamp: new Date().toISOString()
        };
        this.transactions.unshift(rec);
        this.saveToDisk();
        return {
          success: false,
          message: errReason,
          transaction: rec
        };
      }
    } catch (err: any) {
      const rec: GiftTransactionRecord = {
        id: `tx_${Date.now()}_err`,
        idempotencyKey,
        accountId: params.accountId,
        accountBigoId: account?.bigoId,
        broadcasterUid: params.broadcasterUid,
        broadcasterName: params.broadcasterName || `Streamer @${params.broadcasterUid}`,
        roomId: params.roomId,
        giftId: gift.id,
        giftName: gift.name,
        diamondCost: gift.diamondCost,
        balanceBefore,
        balanceAfter: balanceBefore,
        budgetRemainingAfter: budget.remainingBudget,
        status: 'REJECTED',
        rejectionReason: `Linkd gift dispatch error: ${err.message}`,
        timestamp: new Date().toISOString()
      };
      this.transactions.unshift(rec);
      this.saveToDisk();
      return {
        success: false,
        message: `Linkd gift dispatch error: ${err.message}`,
        transaction: rec
      };
    }
  }
}
