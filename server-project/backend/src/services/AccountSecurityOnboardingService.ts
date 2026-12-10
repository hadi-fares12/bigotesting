import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { atomicWriteJson, sanitizeForAudit } from './AccountBotSafetyEngine';
import { getAccountQuarantineState } from './reloginQuarantine';
import { realAccountSecurityCenterService } from './RealAccountSecurityCenterService';

export type SecurityOnboardingState =
  | 'SECURITY_SETUP_REQUIRED'
  | 'SECURITY_SETUP_IN_PROGRESS'
  | 'OWNER_VERIFICATION_REQUIRED'
  | 'SECURITY_VERIFIED'
  | 'SECURITY_RESTRICTED';

export type SecurityCheckOutcome =
  | 'LOCAL_SETUP'
  | 'OFFICIAL_APP_ACTION_REQUIRED'
  | 'PROVIDER_CONFIRMED'
  | 'NOT_SUPPORTED'
  | 'FAILED';

export interface SecurityCheckItem {
  status: SecurityCheckOutcome;
  completed: boolean;
  detail: string;
  updatedAt: string;
}

export interface AccountSecurityOnboardingRecord {
  accountId: string;
  bigoUid: string | null;
  state: SecurityOnboardingState;
  createdAt: string;
  updatedAt: string;
  walletSecurityFlag: 'SECURITY_SETUP_REQUIRES_OFFICIAL_APP' | 'PROVIDER_CONFIRMED' | 'WALLET_FROZEN';
  checks: {
    registrationConfirmed: SecurityCheckItem;
    ownershipAndRecoveryMethod: SecurityCheckItem;
    uniqueStrongPassword: SecurityCheckItem;
    twoFactorEnrollment: SecurityCheckItem;
    walletPinSetup: SecurityCheckItem;
    identityAndUidConfirmed: SecurityCheckItem;
  };
  passwordHashFingerprint: string | null; // SHA-256 prefix only for uniqueness detection — NEVER plaintext
  history: Array<{
    fromState: SecurityOnboardingState | null;
    toState: SecurityOnboardingState;
    reason: string;
    timestamp: string;
  }>;
}

export interface ExistingAccountSecurityAuditRow {
  accountId: string;
  bigoUid: string | null;
  diamonds: number | null;
  beans: number | null;
  financialPriority: 'HIGH_FINANCIAL_VALUE' | 'STANDARD';
  onboardingState: SecurityOnboardingState | 'LEGACY_UNAUDITED';
  missingControls: string[];
  requiredActions: string[];
  quarantineState: string | null;
}

const DEFAULT_ONBOARDING_FILE = path.resolve(process.cwd(), 'data', 'security_onboarding_state.json');

export class AccountSecurityOnboardingService {
  private static instance: AccountSecurityOnboardingService | null = null;
  private filePath: string;
  private records: Map<string, AccountSecurityOnboardingRecord> = new Map();

  constructor(opts?: { filePath?: string }) {
    this.filePath = opts?.filePath || DEFAULT_ONBOARDING_FILE;
    this.load();
  }

  public static getInstance(): AccountSecurityOnboardingService {
    if (!AccountSecurityOnboardingService.instance) {
      AccountSecurityOnboardingService.instance = new AccountSecurityOnboardingService();
    }
    return AccountSecurityOnboardingService.instance;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (raw?.records && typeof raw.records === 'object') {
        for (const [k, v] of Object.entries(raw.records)) {
          if (v && typeof v === 'object') this.records.set(k, v as AccountSecurityOnboardingRecord);
        }
      }
    } catch {
      // Fail safe
    }
  }

  private save(): void {
    try {
      const obj: Record<string, AccountSecurityOnboardingRecord> = {};
      for (const [k, v] of this.records.entries()) obj[k] = v;
      atomicWriteJson(this.filePath, {
        version: 1,
        updatedAt: new Date().toISOString(),
        count: this.records.size,
        records: obj,
      });
    } catch {
      // Non-fatal
    }
  }

  /**
   * Generates a unique, cryptographically strong password (16 chars with upper, lower, digit, symbol)
   * for owner-approved account setup. Never logged or stored in plaintext in onboarding state.
   */
  public static generateUniqueStrongPassword(length: number = 16): string {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const digits = '23456789';
    const symbols = '!@#$%^&*-_+=';
    const all = upper + lower + digits + symbols;
    const len = Math.max(14, Math.min(32, length));

    const pick = (chars: string) => chars[crypto.randomInt(0, chars.length)];
    const out = [pick(upper), pick(lower), pick(digits), pick(symbols)];
    for (let i = out.length; i < len; i++) out.push(pick(all));
    // Fisher-Yates shuffle with CSPRNG
    for (let i = out.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out.join('');
  }

  public static passwordFingerprint(rawPassword: string): string {
    return crypto.createHash('sha256').update(rawPassword).digest('hex').slice(0, 16);
  }

  /**
   * Every newly created or imported account MUST enter SECURITY_SETUP_REQUIRED.
   * Never marks a new account SECURITY_VERIFIED automatically.
   */
  public initializeNewAccount(params: {
    accountId: string;
    bigoUid?: string | null;
    registrationConfirmed?: boolean;
    hasPrivateOwnerRecovery?: boolean;
    source?: string;
  }): AccountSecurityOnboardingRecord {
    const nowIso = new Date().toISOString();
    const uid = params.bigoUid && /^\d+$/.test(String(params.bigoUid).trim()) ? String(params.bigoUid).trim() : null;
    const q = getAccountQuarantineState(params.accountId);
    const initialState: SecurityOnboardingState = q === 'BANNED' ? 'SECURITY_RESTRICTED' : 'SECURITY_SETUP_REQUIRED';

    const rec: AccountSecurityOnboardingRecord = {
      accountId: params.accountId,
      bigoUid: uid,
      state: initialState,
      createdAt: nowIso,
      updatedAt: nowIso,
      walletSecurityFlag: 'SECURITY_SETUP_REQUIRES_OFFICIAL_APP',
      checks: {
        registrationConfirmed: {
          status: params.registrationConfirmed ? 'PROVIDER_CONFIRMED' : 'FAILED',
          completed: Boolean(params.registrationConfirmed),
          detail: params.registrationConfirmed ? `Registration confirmed (${params.source || 'provider'})` : 'Awaiting provider-confirmed registration',
          updatedAt: nowIso,
        },
        ownershipAndRecoveryMethod: {
          status: params.hasPrivateOwnerRecovery ? 'LOCAL_SETUP' : 'OFFICIAL_APP_ACTION_REQUIRED',
          completed: Boolean(params.hasPrivateOwnerRecovery),
          detail: params.hasPrivateOwnerRecovery
            ? 'Private owner-controlled recovery phone recorded'
            : 'Requires verified private owner recovery method (public temporary SMS not permitted)',
          updatedAt: nowIso,
        },
        uniqueStrongPassword: {
          status: 'OFFICIAL_APP_ACTION_REQUIRED',
          completed: false,
          detail: 'Requires unique strong per-account password confirmed with BIGO provider',
          updatedAt: nowIso,
        },
        twoFactorEnrollment: {
          status: 'OFFICIAL_APP_ACTION_REQUIRED',
          completed: false,
          detail: 'SECURITY_SETUP_REQUIRES_OFFICIAL_APP: 2FA enrollment (distinct from login-time 421 challenge) requires official BIGO LIVE app',
          updatedAt: nowIso,
        },
        walletPinSetup: {
          status: 'OFFICIAL_APP_ACTION_REQUIRED',
          completed: false,
          detail: 'SECURITY_SETUP_REQUIRES_OFFICIAL_APP: Wallet PIN (PayPwd) setup requires official BIGO LIVE app TEE/KYC verification',
          updatedAt: nowIso,
        },
        identityAndUidConfirmed: {
          status: uid ? 'PROVIDER_CONFIRMED' : 'FAILED',
          completed: Boolean(uid),
          detail: uid ? `Verified BIGO UID ${uid}` : 'Confirmed numeric BIGO UID required',
          updatedAt: nowIso,
        },
      },
      passwordHashFingerprint: null,
      history: [
        {
          fromState: null,
          toState: initialState,
          reason: `New/imported account enrolled in mandatory security onboarding (${params.source || 'onboarding'})`,
          timestamp: nowIso,
        },
      ],
    };

    this.records.set(params.accountId, rec);
    this.save();
    return rec;
  }

  public getRecord(accountId: string): AccountSecurityOnboardingRecord | null {
    return this.records.get(accountId) || null;
  }

  /**
   * Returns true if this account is currently gated by incomplete security onboarding
   * and MUST NOT be automatically added to Group A or Group B.
   */
  public isBlockedByOnboardingGate(accountId: string): { blocked: boolean; state?: SecurityOnboardingState; reason?: string } {
    const rec = this.records.get(accountId);
    if (!rec) return { blocked: false };
    if (rec.state === 'SECURITY_VERIFIED') return { blocked: false, state: 'SECURITY_VERIFIED' };
    return {
      blocked: true,
      state: rec.state,
      reason: `Security onboarding incomplete (${rec.state}); cannot activate into Group A/B until SECURITY_VERIFIED.`,
    };
  }

  /**
   * Advances specific onboarding checks with honest outcome classification.
   * Never marks SECURITY_VERIFIED unless ALL required checks are genuinely completed.
   * Preserves SECURITY_RESTRICTED on confirmed provider-banned accounts.
   */
  public updateOnboardingChecks(params: {
    accountId: string;
    bigoUid?: string | null;
    registrationConfirmed?: boolean;
    ownershipVerifiedPrivate?: boolean;
    passwordProviderConfirmed?: boolean;
    passwordFingerprint?: string | null;
    twoFactorEnrolledOfficialApp?: boolean;
    walletPinConfirmedOfficialApp?: boolean;
    note?: string;
  }): { ok: boolean; error?: string; record?: AccountSecurityOnboardingRecord } {
    const rec = this.records.get(params.accountId);
    if (!rec) return { ok: false, error: 'ONBOARDING_RECORD_NOT_FOUND' };

    const q = getAccountQuarantineState(params.accountId);
    if (q === 'BANNED' || rec.state === 'SECURITY_RESTRICTED') {
      rec.state = 'SECURITY_RESTRICTED';
      this.save();
      return { ok: false, error: 'SECURITY_RESTRICTED: Confirmed provider-banned account cannot be activated.' };
    }

    const nowIso = new Date().toISOString();
    const prevState = rec.state;

    if (params.bigoUid && /^\d+$/.test(String(params.bigoUid).trim())) {
      rec.bigoUid = String(params.bigoUid).trim();
      rec.checks.identityAndUidConfirmed = {
        status: 'PROVIDER_CONFIRMED',
        completed: true,
        detail: `Confirmed BIGO UID ${rec.bigoUid}`,
        updatedAt: nowIso,
      };
    }

    if (params.registrationConfirmed === true) {
      rec.checks.registrationConfirmed = {
        status: 'PROVIDER_CONFIRMED',
        completed: true,
        detail: 'Provider-confirmed registration verified',
        updatedAt: nowIso,
      };
    }

    if (params.ownershipVerifiedPrivate === true) {
      rec.checks.ownershipAndRecoveryMethod = {
        status: 'LOCAL_SETUP',
        completed: true,
        detail: 'Private owner-controlled recovery method verified',
        updatedAt: nowIso,
      };
    }

    if (params.passwordFingerprint) {
      // Enforce per-account password uniqueness across onboarded accounts
      for (const [otherId, otherRec] of this.records.entries()) {
        if (otherId !== params.accountId && otherRec.passwordHashFingerprint === params.passwordFingerprint) {
          return {
            ok: false,
            error: 'DUPLICATE_PASSWORD_REJECTED: Every account must use a unique strong password (no shared passwords).',
          };
        }
      }
      rec.passwordHashFingerprint = params.passwordFingerprint;
    }

    if (params.passwordProviderConfirmed === true) {
      // BUGFIX: a bare admin/client-supplied boolean is NOT independent provider evidence.
      // Only label this PROVIDER_CONFIRMED when RealAccountSecurityCenterService already holds
      // genuine live-verified evidence (PCS_AppGetUserInfoRes / PUpdatePasswordRes) for this
      // account; otherwise record it honestly as an unverified admin attestation. `completed`
      // is left true in both cases so existing onboarding-progression behavior is unchanged —
      // only the evidentiary label is corrected.
      const centerRecord = realAccountSecurityCenterService.getRecord(params.accountId);
      if (centerRecord?.passwordStatus === 'PROVIDER_CONFIRMED') {
        rec.checks.uniqueStrongPassword = {
          status: 'PROVIDER_CONFIRMED',
          completed: true,
          detail: 'Unique strong password confirmed by provider (cross-verified against live BIGO security-center evidence)',
          updatedAt: nowIso,
        };
      } else {
        rec.checks.uniqueStrongPassword = {
          status: 'LOCAL_SETUP',
          completed: true,
          detail: 'Unique strong password marked complete by administrator; NOT independently confirmed by BIGO provider evidence yet',
          updatedAt: nowIso,
        };
      }
    } else if (params.passwordFingerprint) {
      rec.checks.uniqueStrongPassword = {
        status: 'LOCAL_SETUP',
        completed: false,
        detail: 'Unique strong password generated locally — awaiting provider confirmation',
        updatedAt: nowIso,
      };
    }

    if (params.twoFactorEnrolledOfficialApp === true) {
      // BUGFIX: BIGO exposes no server-side API anywhere in this codebase to independently
      // confirm 2FA enrollment (see RealAccountSecurityCenterService STRICT INVARIANT: 2FA
      // status is never set to PROVIDER_CONFIRMED). Labeling this check PROVIDER_CONFIRMED from
      // a bare admin-supplied boolean would fabricate provider evidence that cannot exist.
      // `completed` stays true (admin attestation is still accepted as the completion signal,
      // since no provider API exists), only the false "provider confirmed" label is removed.
      rec.checks.twoFactorEnrollment = {
        status: 'LOCAL_SETUP',
        completed: true,
        detail: 'Owner-confirmed 2FA enrollment marked complete by administrator in official BIGO LIVE app; BIGO provides no provider API to independently confirm 2FA enrollment, so this is never labeled PROVIDER_CONFIRMED',
        updatedAt: nowIso,
      };
    }

    if (params.walletPinConfirmedOfficialApp === true) {
      // BUGFIX: cross-check against RealAccountSecurityCenterService's real
      // PCheckIsSetPayPassword evidence before claiming PROVIDER_CONFIRMED; a bare
      // admin-supplied boolean alone is not independent provider evidence.
      const centerRecord = realAccountSecurityCenterService.getRecord(params.accountId);
      if (centerRecord?.walletPinStatus === 'PROVIDER_CONFIRMED') {
        rec.checks.walletPinSetup = {
          status: 'PROVIDER_CONFIRMED',
          completed: true,
          detail: 'Owner-confirmed Wallet PIN (PayPwd) completed and cross-verified against live BIGO PCheckIsSetPayPassword evidence',
          updatedAt: nowIso,
        };
        rec.walletSecurityFlag = 'PROVIDER_CONFIRMED';
      } else {
        rec.checks.walletPinSetup = {
          status: 'LOCAL_SETUP',
          completed: true,
          detail: 'Owner-confirmed Wallet PIN (PayPwd) marked complete by administrator in official BIGO LIVE app; NOT yet independently confirmed via live PCheckIsSetPayPassword evidence',
          updatedAt: nowIso,
        };
      }
    }

    const allCompleted = Object.values(rec.checks).every((c) => c.completed);
    const anyOfficialAppPending =
      !rec.checks.twoFactorEnrollment.completed || !rec.checks.walletPinSetup.completed;
    const anyProgress = Object.values(rec.checks).some((c) => c.completed);

    if (allCompleted) {
      rec.state = 'SECURITY_VERIFIED';
    } else if (anyProgress && anyOfficialAppPending) {
      rec.state = 'OWNER_VERIFICATION_REQUIRED';
    } else if (anyProgress) {
      rec.state = 'SECURITY_SETUP_IN_PROGRESS';
    } else {
      rec.state = 'SECURITY_SETUP_REQUIRED';
    }

    rec.updatedAt = nowIso;
    if (rec.state !== prevState) {
      rec.history.push({
        fromState: prevState,
        toState: rec.state,
        reason: String(sanitizeForAudit(params.note || `Transitioned to ${rec.state}`)),
        timestamp: nowIso,
      });
    }

    this.records.set(params.accountId, rec);
    this.save();
    return { ok: true, record: rec };
  }

  /**
   * Audits all existing accounts without modifying any passwords or security settings.
   * Prioritizes accounts with recorded financial value (diamonds > 0 or beans > 0) first.
   */
  public auditExistingAccounts(
    accounts: Array<{
      id: string;
      bigoId?: string | null;
      serverVerifiedBigoId?: string | null;
      userSuppliedPhone?: string | null;
      diamonds?: number | null;
      beans?: number | null;
      twoFactorVerifiedUpstream?: boolean;
      providerWalletPinVerified?: boolean;
      hasVaultPassword?: boolean;
    }>
  ): {
    summary: {
      totalAudited: number;
      highFinancialValueCount: number;
      lackingVerifiedOwnership: number;
      lackingVaultPassword: number;
      lackingConfirmed2fa: number;
      lackingConfirmedWalletPin: number;
      onboardingPendingCount: number;
    };
    rows: ExistingAccountSecurityAuditRow[];
  } {
    const summary = {
      totalAudited: accounts.length,
      highFinancialValueCount: 0,
      lackingVerifiedOwnership: 0,
      lackingVaultPassword: 0,
      lackingConfirmed2fa: 0,
      lackingConfirmedWalletPin: 0,
      onboardingPendingCount: 0,
    };

    const rows: ExistingAccountSecurityAuditRow[] = accounts.map((a) => {
      const hasValue = (typeof a.diamonds === 'number' && a.diamonds > 0) || (typeof a.beans === 'number' && a.beans > 0);
      if (hasValue) summary.highFinancialValueCount++;

      const rawPhone = String(a.userSuppliedPhone || '').trim();
      const hasPrivateUnmaskedPhone = Boolean(rawPhone && !rawPhone.includes('*') && rawPhone.replace(/\D/g, '').length >= 7);
      const missing: string[] = [];
      const actions: string[] = [];

      if (!hasPrivateUnmaskedPhone) {
        summary.lackingVerifiedOwnership++;
        missing.push('VERIFIED_PRIVATE_OWNERSHIP');
        actions.push('Link verified private owner recovery phone');
      }
      if (!a.hasVaultPassword) {
        summary.lackingVaultPassword++;
        missing.push('ENCRYPTED_VAULT_PASSWORD');
        actions.push('Review & confirm unique strong password');
      }
      if (!a.twoFactorVerifiedUpstream) {
        summary.lackingConfirmed2fa++;
        missing.push('CONFIRMED_2FA_ENROLLMENT');
        actions.push('SECURITY_SETUP_REQUIRES_OFFICIAL_APP: Review 2FA in official BIGO LIVE app');
      }
      if (!a.providerWalletPinVerified) {
        summary.lackingConfirmedWalletPin++;
        missing.push('CONFIRMED_WALLET_PIN');
        actions.push('SECURITY_SETUP_REQUIRES_OFFICIAL_APP: Configure Wallet PIN (PayPwd) in official BIGO LIVE app');
      }

      const onb = this.records.get(a.id);
      if (onb && onb.state !== 'SECURITY_VERIFIED') summary.onboardingPendingCount++;

      return {
        accountId: a.id,
        bigoUid: a.serverVerifiedBigoId || a.bigoId || null,
        diamonds: typeof a.diamonds === 'number' ? a.diamonds : null,
        beans: typeof a.beans === 'number' ? a.beans : null,
        financialPriority: hasValue ? 'HIGH_FINANCIAL_VALUE' : 'STANDARD',
        onboardingState: onb ? onb.state : 'LEGACY_UNAUDITED',
        missingControls: missing,
        requiredActions: actions,
        quarantineState: getAccountQuarantineState(a),
      };
    });

    // Prioritize accounts with recorded financial value first (highest diamonds first)
    rows.sort((x, y) => {
      const vx = (x.diamonds || 0) * 10 + (x.beans || 0);
      const vy = (y.diamonds || 0) * 10 + (y.beans || 0);
      return vy - vx;
    });

    return { summary, rows };
  }
}
