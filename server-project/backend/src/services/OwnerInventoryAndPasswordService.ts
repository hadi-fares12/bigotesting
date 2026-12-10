import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { atomicWriteJson, maskPhoneNumber, sanitizeForAudit } from './AccountBotSafetyEngine';
import { appendFileSecure } from './secureFile';

export interface OwnerPhoneNumberRecord {
  id: string;
  countryCode: string;
  maskedPhone: string;
  phoneHash: string;
  ownershipType: 'OWNER_PRIVATE_VERIFIED' | 'PUBLIC_DISPOSABLE_UNTRUSTED';
  verifiedOwnership: boolean;
  secureForRecovery: boolean;
  source: string;
  availability: 'AVAILABLE' | 'ASSIGNED' | 'RESERVED' | 'RETIRED';
  assignedAccountId: string | null;
  addedAt: string;
  notes: string | null;
}

export interface PasswordOperationRecord {
  id: string;
  accountId: string;
  operation: 'PASSWORD_CHANGE_REQUEST' | 'LOCAL_VAULT_NOTE_UPDATE' | 'RECOVERY_HANDOFF_OPENED';
  providerAccepted: boolean;
  providerResCode: number | null;
  outcome: string;
  timestamp: string;
}

export interface AccountPasswordStatus {
  accountId: string;
  passwordStatus: 'CONFIRMED_CHANGED_UPSTREAM' | 'LOCAL_VAULT_PRESENT_UNVERIFIED_UPSTREAM' | 'NO_LOCAL_PASSWORD_RECORD';
  passwordSetupEligibility: 'OFFICIAL_BIGO_APP_REQUIRED';
  passwordChangeAvailability: 'OWNER_ASSISTED_OFFICIAL_APP_OR_AUTHORIZED_OTP';
  ownerVerificationRequired: boolean;
  lastConfirmedPasswordChangeAt: string | null;
  recoveryHandoffUrl: string;
  recoveryDeepLink: string;
  operationHistory: PasswordOperationRecord[];
}

const PUBLIC_DISPOSABLE_PATTERNS = /dogesms\.com|temporarynumber\.com|receive-smss\.com|quackr\.io|sms24|disposable|freesms|public/i;

const DEFAULT_INVENTORY_FILE = path.resolve(process.cwd(), 'data', 'owner_phone_inventory.json');
const DEFAULT_PWD_HISTORY_FILE = path.resolve(process.cwd(), 'data', 'password_ops_history.jsonl');

export class OwnerInventoryAndPasswordService {
  private static instance: OwnerInventoryAndPasswordService | null = null;
  private inventoryFile: string;
  private pwdHistoryFile: string;
  private inventory: Map<string, OwnerPhoneNumberRecord> = new Map();

  public static readonly PUBLIC_INFORMATIONAL_LINKS = [
    {
      label: 'DogeSMS Public Free SMS Page (Informational External Link Only)',
      url: 'https://www.dogesms.com/freesms/447462249778',
      ownershipType: 'PUBLIC_DISPOSABLE_UNTRUSTED',
      trustedForRecovery: false,
      autoScrapingDisabled: true,
      warning: 'Public temporary-SMS inbox — NOT a private owner number and NOT permitted for secure account recovery or automated registration.',
    },
  ];

  constructor(opts?: { inventoryFile?: string; pwdHistoryFile?: string }) {
    this.inventoryFile = opts?.inventoryFile || DEFAULT_INVENTORY_FILE;
    this.pwdHistoryFile = opts?.pwdHistoryFile || DEFAULT_PWD_HISTORY_FILE;
    this.loadInventory();
  }

  public static getInstance(): OwnerInventoryAndPasswordService {
    if (!OwnerInventoryAndPasswordService.instance) {
      OwnerInventoryAndPasswordService.instance = new OwnerInventoryAndPasswordService();
    }
    return OwnerInventoryAndPasswordService.instance;
  }

  private loadInventory(): void {
    try {
      if (!fs.existsSync(this.inventoryFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.inventoryFile, 'utf8'));
      if (Array.isArray(raw?.numbers)) {
        for (const item of raw.numbers) {
          if (item?.id) this.inventory.set(item.id, item);
        }
      }
    } catch {
      // Keep empty inventory on parse error
    }
  }

  private saveInventory(): void {
    try {
      atomicWriteJson(this.inventoryFile, {
        version: 1,
        updatedAt: new Date().toISOString(),
        numbers: Array.from(this.inventory.values()),
      });
    } catch {
      // Non-fatal
    }
  }

  public listInventory(): { numbers: OwnerPhoneNumberRecord[]; informationalLinks: typeof OwnerInventoryAndPasswordService.PUBLIC_INFORMATIONAL_LINKS } {
    return {
      numbers: Array.from(this.inventory.values()),
      informationalLinks: OwnerInventoryAndPasswordService.PUBLIC_INFORMATIONAL_LINKS,
    };
  }

  /**
   * Registers an owner-controlled phone number.
   * Strictly refuses marking public/disposable SMS sources as verified or secure for recovery.
   */
  public registerPhoneNumber(params: {
    countryCode: string;
    phoneNumber: string;
    source: string;
    verifiedOwnership?: boolean;
    assignedAccountId?: string | null;
    notes?: string | null;
  }): { ok: boolean; error?: string; record?: OwnerPhoneNumberRecord } {
    const cc = String(params.countryCode || '').replace(/\D/g, '');
    const digits = String(params.phoneNumber || '').replace(/\D/g, '');
    const source = String(params.source || '').trim();
    if (!cc || digits.length < 6) {
      return { ok: false, error: 'Valid countryCode and full unmasked phoneNumber (>= 6 digits) are required.' };
    }
    if (String(params.phoneNumber).includes('*')) {
      return { ok: false, error: 'Masked phone numbers cannot be registered as verified owner inventory.' };
    }

    const isPublicDisposable = PUBLIC_DISPOSABLE_PATTERNS.test(source) || PUBLIC_DISPOSABLE_PATTERNS.test(String(params.notes || ''));
    if (isPublicDisposable && params.verifiedOwnership) {
      return {
        ok: false,
        error: 'PUBLIC_DISPOSABLE_NOT_TRUSTED: Public temporary-SMS numbers cannot be marked as verified private ownership or secure recovery numbers.',
      };
    }

    const full = `${cc}${digits}`;
    const phoneHash = crypto.createHash('sha256').update(full).digest('hex').slice(0, 16);
    const id = `own_num_${phoneHash}`;
    const rec: OwnerPhoneNumberRecord = {
      id,
      countryCode: cc,
      maskedPhone: maskPhoneNumber(full) || `+${cc}****${digits.slice(-4)}`,
      phoneHash,
      ownershipType: isPublicDisposable ? 'PUBLIC_DISPOSABLE_UNTRUSTED' : 'OWNER_PRIVATE_VERIFIED',
      verifiedOwnership: !isPublicDisposable && Boolean(params.verifiedOwnership),
      secureForRecovery: !isPublicDisposable && Boolean(params.verifiedOwnership),
      source: source || 'OWNER_DIRECT',
      availability: params.assignedAccountId ? 'ASSIGNED' : 'AVAILABLE',
      assignedAccountId: params.assignedAccountId || null,
      addedAt: new Date().toISOString(),
      notes: params.notes ? String(sanitizeForAudit(params.notes)) : null,
    };

    this.inventory.set(id, rec);
    this.saveInventory();
    return { ok: true, record: rec };
  }

  public recordPasswordOperation(params: {
    accountId: string;
    operation: PasswordOperationRecord['operation'];
    providerAccepted: boolean;
    providerResCode?: number | null;
    outcome: string;
  }): PasswordOperationRecord {
    const entry: PasswordOperationRecord = {
      id: `pwdop_${crypto.randomBytes(6).toString('hex')}`,
      accountId: params.accountId,
      operation: params.operation,
      providerAccepted: Boolean(params.providerAccepted),
      providerResCode: typeof params.providerResCode === 'number' ? params.providerResCode : null,
      outcome: String(sanitizeForAudit(params.outcome)),
      timestamp: new Date().toISOString(),
    };
    try {
      appendFileSecure(this.pwdHistoryFile, `${JSON.stringify(entry)}\n`); // Release 8B: 0600 file, 0700 dir
    } catch {
      // Non-fatal
    }
    return entry;
  }

  public getPasswordHistory(accountId: string, limit: number = 20): PasswordOperationRecord[] {
    try {
      if (!fs.existsSync(this.pwdHistoryFile)) return [];
      const lines = fs.readFileSync(this.pwdHistoryFile, 'utf8').trim().split('\n').filter(Boolean);
      const matches: PasswordOperationRecord[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as PasswordOperationRecord;
          if (parsed.accountId === accountId) matches.push(parsed);
        } catch {}
      }
      return matches.slice(-limit).reverse();
    } catch {
      return [];
    }
  }

  /**
   * Computes honest per-account password management status.
   * NEVER claims CONFIRMED_CHANGED_UPSTREAM unless an upstream provider-accepted change was recorded.
   */
  public getPasswordStatus(accountId: string, hasLocalVaultPassword: boolean): AccountPasswordStatus {
    const history = this.getPasswordHistory(accountId, 20);
    const lastConfirmed = history.find((h) => h.operation === 'PASSWORD_CHANGE_REQUEST' && h.providerAccepted === true);

    return {
      accountId,
      passwordStatus: lastConfirmed
        ? 'CONFIRMED_CHANGED_UPSTREAM'
        : (hasLocalVaultPassword ? 'LOCAL_VAULT_PRESENT_UNVERIFIED_UPSTREAM' : 'NO_LOCAL_PASSWORD_RECORD'),
      passwordSetupEligibility: 'OFFICIAL_BIGO_APP_REQUIRED',
      passwordChangeAvailability: 'OWNER_ASSISTED_OFFICIAL_APP_OR_AUTHORIZED_OTP',
      ownerVerificationRequired: true,
      lastConfirmedPasswordChangeAt: lastConfirmed ? lastConfirmed.timestamp : null,
      recoveryHandoffUrl: 'https://activity.bigo.tv/live/security/find-password',
      recoveryDeepLink: 'bigolive://security/recovery',
      operationHistory: history,
    };
  }
}
