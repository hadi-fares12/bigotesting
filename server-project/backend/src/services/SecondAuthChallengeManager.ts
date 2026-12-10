import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { atomicWriteJson, sanitizeForAudit } from './AccountBotSafetyEngine';

export type SecondAuthChallengeStatus = 'PENDING' | 'VERIFIED' | 'EXPIRED' | 'FAILED' | 'CLEARED';

export interface SecondAuthChallengeRecord {
  challengeId: string;
  accountId: string;
  bigoUid: string | null;
  requestedMethod: string;
  supportedMethods: string[];
  auxFlag: number | null;
  maskedHint: string | null;
  challengeStatus: SecondAuthChallengeStatus;
  challengeTimestamp: string;
  expiresAt: string;
  verificationState:
    | 'SECOND_AUTH_REQUIRED'
    | 'AUTHENTICATED_VERIFIED'
    | 'CHALLENGE_EXPIRED'
    | 'CHALLENGE_FAILED'
    | 'PROVIDER_RESTRICTED';
  lastProviderError: string | null;
  providerResCode: number | null;
  handoffGuidance: {
    officialAppUrl: string;
    ownerActionRequired: boolean;
    summary: string;
  };
}

const DEFAULT_CHALLENGE_FILE = path.resolve(process.cwd(), 'data', 'second_auth_challenges.json');
const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes if provider omits explicit expiry

export class SecondAuthChallengeManager {
  private static instance: SecondAuthChallengeManager | null = null;
  private filePath: string;
  private challenges: Map<string, SecondAuthChallengeRecord> = new Map();

  constructor(opts?: { filePath?: string }) {
    this.filePath = opts?.filePath || DEFAULT_CHALLENGE_FILE;
    this.load();
  }

  public static getInstance(): SecondAuthChallengeManager {
    if (!SecondAuthChallengeManager.instance) {
      SecondAuthChallengeManager.instance = new SecondAuthChallengeManager();
    }
    return SecondAuthChallengeManager.instance;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (raw && typeof raw === 'object' && raw.challenges && typeof raw.challenges === 'object') {
        for (const [accId, rec] of Object.entries(raw.challenges)) {
          if (rec && typeof rec === 'object') {
            this.challenges.set(accId, rec as SecondAuthChallengeRecord);
          }
        }
      }
    } catch {
      // Keep empty map on unreadable state
    }
  }

  private save(): void {
    try {
      const obj: Record<string, SecondAuthChallengeRecord> = {};
      for (const [k, v] of this.challenges.entries()) {
        obj[k] = v;
      }
      atomicWriteJson(this.filePath, {
        version: 1,
        updatedAt: new Date().toISOString(),
        challenges: obj,
      });
    } catch {
      // Non-fatal persistence guard
    }
  }

  /**
   * Records a per-account 421 Second Authentication challenge.
   * Strictly scoped to accountId; never stores raw OTPs or security passwords.
   */
  public recordChallenge(params: {
    accountId: string;
    bigoUid?: string | number | null;
    requestedMethod?: string;
    supportedMethods?: string[];
    auxFlag?: number | null;
    maskedHint?: string | null;
    expiresInMs?: number;
    lastProviderError?: string | null;
    providerResCode?: number | null;
  }): SecondAuthChallengeRecord {
    const now = Date.now();
    const uidStr = params.bigoUid !== undefined && params.bigoUid !== null && String(params.bigoUid).trim() !== '' && String(params.bigoUid) !== '0'
      ? String(params.bigoUid).trim()
      : null;

    const methods = Array.isArray(params.supportedMethods) && params.supportedMethods.length > 0
      ? params.supportedMethods.map(String)
      : ['PROVIDER_2FA_VERIFICATION'];

    const rec: SecondAuthChallengeRecord = {
      challengeId: `ch_${crypto.randomBytes(8).toString('hex')}`,
      accountId: params.accountId,
      bigoUid: uidStr,
      requestedMethod: params.requestedMethod || methods[0],
      supportedMethods: methods,
      auxFlag: typeof params.auxFlag === 'number' ? params.auxFlag : null,
      maskedHint: params.maskedHint ? String(sanitizeForAudit(params.maskedHint)) : null,
      challengeStatus: 'PENDING',
      challengeTimestamp: new Date(now).toISOString(),
      expiresAt: new Date(now + (params.expiresInMs || DEFAULT_TTL_MS)).toISOString(),
      verificationState: 'SECOND_AUTH_REQUIRED',
      lastProviderError: params.lastProviderError ? String(sanitizeForAudit(params.lastProviderError)) : 'Second Authentication Required (421)',
      providerResCode: typeof params.providerResCode === 'number' ? params.providerResCode : 421,
      handoffGuidance: {
        officialAppUrl: 'https://www.bigo.tv/',
        ownerActionRequired: true,
        summary: uidStr
          ? `Account owner verification required for UID ${uidStr}. Complete via supported provider method (${methods.join(', ')}) or official BIGO LIVE app.`
          : `Account owner verification required. Complete via supported provider method (${methods.join(', ')}) or official BIGO LIVE app.`,
      },
    };

    this.challenges.set(params.accountId, rec);
    this.save();
    return { ...rec };
  }

  public getChallenge(accountId: string, nowMs: number = Date.now()): SecondAuthChallengeRecord | null {
    const rec = this.challenges.get(accountId);
    if (!rec) return null;
    if (rec.challengeStatus === 'PENDING' && new Date(rec.expiresAt).getTime() <= nowMs) {
      rec.challengeStatus = 'EXPIRED';
      rec.verificationState = 'CHALLENGE_EXPIRED';
      this.challenges.set(accountId, rec);
      this.save();
    }
    return { ...rec };
  }

  /**
   * Validates that a challenge belongs strictly to this accountId (and optional challengeId/UID) and has not expired.
   * Prevents cross-account challenge reuse.
   */
  public validateChallengeForAccount(params: {
    accountId: string;
    challengeId?: string | null;
    securityUid?: string | number | null;
    nowMs?: number;
  }): { valid: boolean; code: string; reason: string; challenge?: SecondAuthChallengeRecord } {
    const nowMs = params.nowMs ?? Date.now();

    // Check if caller passed a challengeId belonging to a DIFFERENT account
    if (params.challengeId) {
      for (const [ownerAccId, rec] of this.challenges.entries()) {
        if (rec.challengeId === params.challengeId && ownerAccId !== params.accountId) {
          return {
            valid: false,
            code: 'CHALLENGE_ACCOUNT_MISMATCH',
            reason: `Challenge ${params.challengeId} belongs to another account and cannot be reused for ${params.accountId}.`,
          };
        }
      }
    }

    const rec = this.getChallenge(params.accountId, nowMs);
    if (!rec) {
      return {
        valid: false,
        code: 'CHALLENGE_NOT_FOUND',
        reason: `No active 2FA challenge exists for account ${params.accountId}.`,
      };
    }

    if (params.challengeId && rec.challengeId !== params.challengeId) {
      return {
        valid: false,
        code: 'CHALLENGE_ID_MISMATCH',
        reason: `Provided challengeId does not match the active challenge for account ${params.accountId}.`,
      };
    }

    if (rec.challengeStatus === 'EXPIRED' || new Date(rec.expiresAt).getTime() <= nowMs) {
      rec.challengeStatus = 'EXPIRED';
      rec.verificationState = 'CHALLENGE_EXPIRED';
      this.challenges.set(params.accountId, rec);
      this.save();
      return {
        valid: false,
        code: 'CHALLENGE_EXPIRED',
        reason: `The 2FA challenge for account ${params.accountId} has expired. Re-initiate login to request a fresh challenge.`,
        challenge: rec,
      };
    }

    if (rec.challengeStatus !== 'PENDING') {
      return {
        valid: false,
        code: 'CHALLENGE_NOT_PENDING',
        reason: `Challenge for account ${params.accountId} is in state ${rec.challengeStatus}, not PENDING.`,
        challenge: rec,
      };
    }

    if (params.securityUid && rec.bigoUid && String(params.securityUid).trim() !== rec.bigoUid) {
      return {
        valid: false,
        code: 'CHALLENGE_UID_MISMATCH',
        reason: `Provided Security UID does not match the UID (${rec.bigoUid}) bound to this account's 2FA challenge.`,
        challenge: rec,
      };
    }

    return { valid: true, code: 'OK', reason: 'Challenge valid for account.', challenge: rec };
  }

  public markVerified(accountId: string): void {
    const rec = this.challenges.get(accountId);
    if (!rec) return;
    rec.challengeStatus = 'VERIFIED';
    rec.verificationState = 'AUTHENTICATED_VERIFIED';
    rec.lastProviderError = null;
    this.challenges.set(accountId, rec);
    this.save();
  }

  public markFailed(accountId: string, errorMessage: string, resCode?: number | null): void {
    const rec = this.challenges.get(accountId);
    if (!rec) return;
    rec.challengeStatus = 'FAILED';
    rec.verificationState = 'CHALLENGE_FAILED';
    rec.lastProviderError = String(sanitizeForAudit(errorMessage));
    if (typeof resCode === 'number') rec.providerResCode = resCode;
    this.challenges.set(accountId, rec);
    this.save();
  }

  public clearChallenge(accountId: string): void {
    const rec = this.challenges.get(accountId);
    if (!rec) return;
    rec.challengeStatus = 'CLEARED';
    this.challenges.set(accountId, rec);
    this.save();
  }

  public listPendingChallenges(nowMs: number = Date.now()): SecondAuthChallengeRecord[] {
    const out: SecondAuthChallengeRecord[] = [];
    for (const accId of this.challenges.keys()) {
      const rec = this.getChallenge(accId, nowMs);
      if (rec && rec.challengeStatus === 'PENDING') {
        out.push(rec);
      }
    }
    return out;
  }
}
