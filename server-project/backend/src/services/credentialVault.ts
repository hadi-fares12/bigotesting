import fs from 'fs';
import path from 'path';
import { CryptoUtil } from './crypto';
import { writeFileAtomicSecure, ensureSecureDir } from './secureFile';

export interface StoredAccountSecrets {
  accountPassword?: string;
  walletCode?: string;
  walletCodeSource?: string;
  updatedAt: string;
}

const SECRET_KEYS = [
  'password',
  'accountPassword',
  'payPassword',
  'walletCode',
  'privateKey',
  'masterKey',
] as const;

/**
 * AES-256-GCM encrypted credential vault isolated from public DataStore.accounts
 * and store_state.json. Prevents password/secret exposure in API responses,
 * disk JSON snapshots, and account exports while preserving login/relogin capability.
 */
export class CredentialVault {
  private static instance: CredentialVault;
  private readonly vaultFile: string;
  private secrets: Map<string, StoredAccountSecrets> = new Map();

  private constructor() {
    const dir = path.join(process.cwd(), 'secure_storage');
    ensureSecureDir(dir); // Release 8B (L5): 0700
    this.vaultFile = path.join(dir, 'account_credentials.enc');
    this.loadFromDisk();
  }

  public static getInstance(): CredentialVault {
    if (!CredentialVault.instance) {
      CredentialVault.instance = new CredentialVault();
    }
    return CredentialVault.instance;
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.vaultFile)) return;
      const raw = fs.readFileSync(this.vaultFile, 'utf8').trim();
      if (!raw) return;
      const decrypted = CryptoUtil.decrypt(raw);
      if (!decrypted) return;
      const parsed = JSON.parse(decrypted);
      if (parsed && typeof parsed === 'object') {
        for (const [accId, entry] of Object.entries(parsed)) {
          if (entry && typeof entry === 'object') {
            this.secrets.set(accId, entry as StoredAccountSecrets);
          }
        }
      }
    } catch (err: any) {
      console.warn(`[CredentialVault] Load notice: ${err.message}`);
    }
  }

  private persistToDisk(): void {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const plain = JSON.stringify(Object.fromEntries(this.secrets.entries()));
      const encrypted = CryptoUtil.encrypt(plain);
      if (encrypted) {
        // Release 8B (L5): atomic temp + rename, mode 0600 (was a non-atomic write at the default mode, 644 on prod).
        writeFileAtomicSecure(this.vaultFile, encrypted);
      }
    } catch (err: any) {
      console.warn(`[CredentialVault] Persist notice: ${err.message}`);
    }
  }

  public setCredentials(
    accountId: string,
    creds: { accountPassword?: string | null; walletCode?: string | null; walletCodeSource?: string | null }
  ): void {
    if (!accountId) return;
    const prev = this.secrets.get(accountId) || { updatedAt: new Date().toISOString() };
    let changed = false;

    if (creds.accountPassword && creds.accountPassword !== prev.accountPassword) {
      prev.accountPassword = String(creds.accountPassword);
      changed = true;
    }
    if (creds.walletCode && creds.walletCode !== prev.walletCode) {
      prev.walletCode = String(creds.walletCode);
      changed = true;
    }
    if (creds.walletCodeSource && creds.walletCodeSource !== prev.walletCodeSource) {
      prev.walletCodeSource = String(creds.walletCodeSource);
      changed = true;
    }

    if (changed) {
      prev.updatedAt = new Date().toISOString();
      this.secrets.set(accountId, prev);
      this.persistToDisk();
    }
  }

  /**
   * Release 7: writes only the fields that are currently EMPTY in the vault. Used for unverified sources (legacy
   * store_state, MariaDB hydration): they can never replace a known-good / provider-confirmed credential.
   */
  public fillMissingCredentials(
    accountId: string,
    creds: { accountPassword?: string | null; walletCode?: string | null; walletCodeSource?: string | null }
  ): void {
    if (!accountId) return;
    const prev = this.secrets.get(accountId);
    const patch: { accountPassword?: string | null; walletCode?: string | null; walletCodeSource?: string | null } = {};
    if (creds.accountPassword && !prev?.accountPassword) patch.accountPassword = creds.accountPassword;
    if (creds.walletCode && !prev?.walletCode) {
      patch.walletCode = creds.walletCode;
      if (creds.walletCodeSource) patch.walletCodeSource = creds.walletCodeSource;
    }
    if (patch.accountPassword || patch.walletCode) this.setCredentials(accountId, patch);
  }

  public getWalletCodeSource(accountId: string): string | null {
    return this.secrets.get(accountId)?.walletCodeSource || null;
  }

  public getPassword(accountId: string): string | null {
    return this.secrets.get(accountId)?.accountPassword || null;
  }

  public getWalletCode(accountId: string): string | null {
    return this.secrets.get(accountId)?.walletCode || null;
  }

  public hasPassword(accountId: string): boolean {
    return Boolean(this.secrets.get(accountId)?.accountPassword);
  }

  public hasWalletCode(accountId: string): boolean {
    return Boolean(this.secrets.get(accountId)?.walletCode);
  }

  /**
   * Migrates any secret fields found on a raw account object into the encrypted vault
   * and returns a sanitized copy with all secret keys removed.
   */
  public extractAndStripSecrets<T extends Record<string, any>>(acc: T): T {
    if (!acc || typeof acc !== 'object') return acc;
    const accountId = String(acc.id || acc.localAccountId || '');
    const pwd = acc.accountPassword || acc.password || null;
    const wCode = acc.walletCode || acc.payPassword || null;
    const wSrc = acc.walletCodeSource || null;

    if (accountId && (pwd || wCode)) {
      // Release 7: a secret found on a raw record (legacy store/DB/bot data) is unverified. It may fill an EMPTY vault
      // slot but never overwrite an existing value (which may be the provider-confirmed credential).
      this.fillMissingCredentials(accountId, {
        accountPassword: pwd,
        walletCode: wCode,
        walletCodeSource: wSrc,
      });
    }

    const sanitized: Record<string, any> = { ...acc };
    for (const k of SECRET_KEYS) {
      if (k in sanitized) {
        delete sanitized[k];
      }
    }
    return sanitized as T;
  }
}
