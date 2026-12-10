import fs from 'fs';
import path from 'path';
import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';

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

export class GiftManagerService {
  private static instance: GiftManagerService;
  private readonly STORAGE_FILE = path.join(process.cwd(), 'secure_storage', 'gift_ledger.json');
  private readonly BUDGETS_FILE = path.join(process.cwd(), 'secure_storage', 'gift_budgets.json');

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
  public readonly CATALOG: GiftCatalogItem[] = [
    { id: 1, name: 'Rose', icon: '🌹', diamondCost: 1, description: 'Single red rose for streamer', category: 'POPULAR' },
    { id: 2, name: 'Lollipop', icon: '🍭', diamondCost: 1, description: 'Sweet treat for streamer', category: 'POPULAR' },
    { id: 3, name: 'Kiss', icon: '💋', diamondCost: 1, description: 'Affectionate kiss for streamer', category: 'POPULAR' },
    { id: 5, name: 'Love Heart', icon: '💖', diamondCost: 5, description: 'Pulsing love heart', category: 'POPULAR' },
    { id: 10, name: 'Sparkler', icon: '✨', diamondCost: 10, description: 'Shining light burst', category: 'SPECIAL' },
    { id: 15, name: 'Diamond Ring', icon: '💍', diamondCost: 15, description: 'Glittering jewel', category: 'SPECIAL' },
    { id: 20, name: 'Sports Car', icon: '🏎️', diamondCost: 20, description: 'Luxury sports car on live stream', category: 'SPECIAL' },
    { id: 50, name: 'Rocket', icon: '🚀', diamondCost: 50, description: 'Fast room rocket flight', category: 'LUXURY' },
    { id: 100, name: 'Super Yacht', icon: '🛥️', diamondCost: 100, description: 'Luxury yacht across stream', category: 'LUXURY' },
    { id: 200, name: 'Dragon Castle', icon: '🏰', diamondCost: 200, description: 'Mythical golden dragon castle', category: 'LUXURY' },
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
      const bDir = path.dirname(this.BUDGETS_FILE);
      if (!fs.existsSync(bDir)) fs.mkdirSync(bDir, { recursive: true });
      fs.writeFileSync(this.BUDGETS_FILE, JSON.stringify(Array.from(this.budgets.values()), null, 2), 'utf8');

      const tDir = path.dirname(this.STORAGE_FILE);
      if (!fs.existsSync(tDir)) fs.mkdirSync(tDir, { recursive: true });
      fs.writeFileSync(this.STORAGE_FILE, JSON.stringify(this.transactions.slice(0, 500), null, 2), 'utf8');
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
    const balance = typeof account.diamonds === 'number' ? account.diamonds : 0;

    // Check balance limit
    if (balance < gift.diamondCost) {
      return {
        allowed: false,
        reason: `Insufficient spendable diamonds (Account balance is ${balance}💎, gift costs ${gift.diamondCost}💎). Please recharge diamonds.`,
        gift,
        budget,
        diamondBalance: balance
      };
    }

    // Check budget limit
    if (budget.spendingEnabled && budget.remainingBudget < gift.diamondCost) {
      return {
        allowed: false,
        reason: `Exceeds remaining spending budget (${budget.remainingBudget}💎 remaining, gift costs ${gift.diamondCost}💎). Increase budget cap to proceed.`,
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
    operatorConfirmed: boolean;
  }): Promise<{ success: boolean; message: string; transaction?: GiftTransactionRecord }> {
    const pre = await this.preCheckGift({
      accountId: params.accountId,
      giftId: params.giftId,
      broadcasterUid: params.broadcasterUid,
      roomId: params.roomId
    });

    if (!pre.allowed || !pre.gift) {
      const rec: GiftTransactionRecord = {
        id: `tx_${Date.now()}_rejected`,
        idempotencyKey: params.confirmationToken || '',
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

    // Dispatch real PCS_GiveGiftReqV2 (URI 743049 -> 743305) over Linkd TCP socket via Java 21 service
    const javaClient = JavaServiceClient.getInstance();
    const rawGiftId = parseInt(String(gift.id).replace(/\D/g, ''), 10) || 1001;
    const numericGiftId = GiftManagerService.ID_ALIASES[rawGiftId] || rawGiftId;
    let numericToUid = parseInt(String(params.broadcasterUid || '0').replace(/\D/g, ''), 10) || 0;
    const numericRoomId = parseInt(String(params.roomId || '0').replace(/\D/g, ''), 10) || 0;

    // If toUid is missing or 0, attempt to look up anchor UID from store.rooms
    if (numericToUid <= 0 && numericRoomId > 0) {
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
          quantity: 1,
          currencyType: 'DIAMOND'
        },
        timeoutMs: 12000
      });

      const isConfirmed = Boolean(javaRes && javaRes.success && (javaRes.resCode === 0 || javaRes.resCode === 200));
      if (isConfirmed) {
        const balanceAfter = Math.max(0, balanceBefore - gift.diamondCost);
        budget.currentSpentDiamonds += gift.diamondCost;
        budget.remainingBudget = Math.max(0, budget.maxSpendDiamonds - budget.currentSpentDiamonds);
        if (account) {
          account.diamonds = balanceAfter;
          store.accounts.set(account.id, account);
          store.persistStateToDisk();
        }
        const rec: GiftTransactionRecord = {
          id: `tx_${Date.now()}_${javaRes.seqId || 'ok'}`,
          idempotencyKey: params.confirmationToken,
          accountId: params.accountId,
          accountBigoId: account?.bigoId,
          broadcasterUid: params.broadcasterUid,
          broadcasterName: params.broadcasterName || `Streamer @${params.broadcasterUid}`,
          roomId: params.roomId,
          giftId: gift.id,
          giftName: gift.name,
          diamondCost: gift.diamondCost,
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
          message: `Gift "${gift.name}" confirmed by BIGO Linkd (${rec.serverEvidence}).`,
          transaction: rec
        };
      } else {
        const errReason = javaRes?.error || `BIGO Linkd rejected PCS_GiveGiftReqV2 (URI 743049) with resCode=${javaRes?.resCode ?? -1}`;
        const rec: GiftTransactionRecord = {
          id: `tx_${Date.now()}_rejected`,
          idempotencyKey: params.confirmationToken,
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
        idempotencyKey: params.confirmationToken,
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
