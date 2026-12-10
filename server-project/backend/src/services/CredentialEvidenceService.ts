/**
 * Release 7: credential-truth evidence store (the ONLY writer of credential_evidence / credential_state).
 *
 * Rules (DESIGN.md §1, AUDIT.md):
 * - PROVIDER_CHANGE_CONFIRMED is reachable ONLY from a stored PUpdatePasswordRes (URI 52253) with resCode 200 and
 *   parsedComplete=true. A local save, a bot claim, a login or a bind-status read can never produce it.
 * - A credential counts as VERIFIED only after a raw PCS_LoginLbsRes 200 for that very password, never via a cached
 *   session. A 401 marks the credential REJECTED and sets VERIFICATION_REQUIRED.
 * - No password, OTP, PIN, token or phone number is ever stored here or logged. Passwords are reduced to a 16-hex
 *   HMAC fingerprint keyed with a server secret; free-text notes are scrubbed of long digit runs.
 * - Storage: MariaDB tables credential_evidence / credential_state (CREATE TABLE IF NOT EXISTS only, see
 *   CREDENTIAL_TRUTH_SCHEMA_SQL / release7 migration) when DB_HOST/DB_USER are set; the JSON file
 *   data/credential_truth_store.json (0600, atomic) is always kept and is the fallback when the DB is unavailable.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { writeFileAtomicSecure } from './secureFile';

export const PASSWORD_STATES = [
  'LOCAL_PASSWORD_SAVED',
  'PROVIDER_CHANGE_REQUESTED',
  'PROVIDER_CHANGE_CONFIRMED',
  'PROVIDER_CHANGE_REJECTED',
  'VERIFICATION_REQUIRED',
  'UNKNOWN',
] as const;
export type PasswordState = (typeof PASSWORD_STATES)[number];
/** The change-related half of the password state (VERIFICATION_REQUIRED is an overlay, see passwordStateOf). */
export type PasswordChangeState = Exclude<PasswordState, 'VERIFICATION_REQUIRED'>;

export type LocalCredentialState =
  | 'NO_LOCAL_CREDENTIAL'
  | 'UNVERIFIED_LOCAL'
  | 'PROVIDER_ACCEPTED_CHANGE'
  | 'CREDENTIAL_VERIFIED'
  | 'CREDENTIAL_REJECTED';

export const FEATURE_STATES = ['NOT_CONFIGURED', 'OWNER_ACTION_REQUIRED', 'PROVIDER_CONFIRMED', 'UNKNOWN', 'FAILED'] as const;
export type FeatureState = (typeof FEATURE_STATES)[number];

export const RECOVERY_STATES = [
  'IDLE',
  'REQUESTED',
  'PROVIDER_ACCEPTED',
  'COOLDOWN',
  'PROVIDER_REJECTED',
  'REQUEST_FAILED',
  // QA-R7: names as specified by the owner (an accepted request is never "delivered"; receipt is owner-confirmed).
  'OWNER_CONFIRMED_RECEIPT',
  'OTP_VERIFIED',
  'LOGIN_COMPLETED',
  'SECOND_AUTH_REQUIRED',
  'OFFICIAL_APP_REQUIRED',
] as const;
export type RecoveryState = (typeof RECOVERY_STATES)[number];

export type EvidenceKind =
  | 'PASSWORD_CHANGE'
  | 'PASSWORD_LOGIN'
  | 'SMS_REQUEST'
  | 'SMS_LOGIN'
  | 'PAYPWD_STATUS'
  | 'BIND_STATUS'
  | 'LOCAL_WRITE'
  | 'LOCAL_WRITE_REFUSED';
export type EvidenceOutcome = 'PROVIDER_CONFIRMED' | 'PROVIDER_REJECTED' | 'NO_RESPONSE' | 'LOCAL_ONLY' | 'LOCAL_REFUSED';

export const URI_PUPDATE_PASSWORD = 51997;
export const URI_PUPDATE_PASSWORD_RES = 52253;
export const URI_LOGIN_LBS = 512257;
export const URI_LOGIN_LBS_RES = 512513;
export const URI_GET_PIN_CODE = 256001;
export const URI_GET_PIN_CODE_RES = 256257;
export const URI_CHECK_PAYPWD = 261121;
export const URI_CHECK_PAYPWD_RES = 261377;

export interface EvidenceInput {
  accountId: string;
  kind: EvidenceKind;
  outcome: EvidenceOutcome;
  requestUri?: number | null;
  responseUri?: number | null;
  resCode?: number | null;
  parsedComplete?: boolean;
  viaCachedSession?: boolean;
  /** Fingerprint from credentialFingerprint(); never a password. */
  credentialFp?: string | null;
  /** Generic provider boolean (e.g. isPayPwdSet). */
  flag?: boolean | null;
  initiatedBy: string;
  interactive?: boolean;
  note?: string | null;
}

export interface EvidenceRow {
  id: number;
  accountId: string;
  kind: EvidenceKind;
  outcome: EvidenceOutcome;
  requestUri: number | null;
  responseUri: number | null;
  resCode: number | null;
  parsedComplete: boolean;
  viaCachedSession: boolean;
  credentialFp: string | null;
  flag: boolean | null;
  initiatedBy: string;
  interactive: boolean;
  note: string | null;
  createdAt: string;
}

export interface RecoveryMeta {
  requestTimes: number[];
  lastAcceptedAt: number | null;
  cooldownReason: string | null;
  securityUid: string | null;
  /** businessType of the last request BIGO accepted (7 SMS login, 8 second auth). */
  lastRequestBusinessType: number | null;
  maskedPhone: string | null;
  history: { state: RecoveryState; at: string; resCode: number | null }[];
}

export interface CredentialStateRow {
  accountId: string;
  passwordChangeState: PasswordChangeState;
  passwordChangeEvidenceId: number | null;
  passwordChangeAt: string | null;
  passwordChangeResCode: number | null;
  verificationRequired: boolean;
  localCredentialState: LocalCredentialState;
  knownGoodFp: string | null;
  latch401: boolean;
  latch401Since: string | null;
  twofaState: FeatureState | null; // null = no provider evidence (view derives the default)
  twofaEvidenceId: number | null;
  walletpinState: FeatureState | null;
  walletpinEvidenceId: number | null;
  localWalletCodeOrigin: string;
  lastVerifiedAt: string | null;
  lastVerifiedResCode: number | null;
  lastVerifiedKind: string | null;
  lastErrorCode: number | null;
  lastErrorAt: string | null;
  lastErrorKind: string | null;
  recoveryState: RecoveryState;
  recoveryResCode: number | null;
  recoveryUpdatedAt: string | null;
  recoveryCooldownUntil: string | null;
  recoveryMeta: RecoveryMeta;
  updatedAt: string;
}

/** Additive schema: CREATE TABLE IF NOT EXISTS only. Identical to release7/migration_credential_truth.sql. */
export const CREDENTIAL_TRUTH_SCHEMA_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS credential_evidence (
  id                 BIGINT AUTO_INCREMENT PRIMARY KEY,
  account_id         VARCHAR(64)  NOT NULL,
  kind               VARCHAR(32)  NOT NULL,
  request_uri        INT          NULL,
  response_uri       INT          NULL,
  res_code           INT          NULL,
  parsed_complete    TINYINT(1)   NOT NULL DEFAULT 0,
  outcome            VARCHAR(40)  NOT NULL,
  via_cached_session TINYINT(1)   NOT NULL DEFAULT 0,
  credential_fp      CHAR(16)     NULL,
  flag               TINYINT(1)   NULL,
  initiated_by       VARCHAR(64)  NOT NULL,
  interactive        TINYINT(1)   NOT NULL DEFAULT 0,
  note               VARCHAR(200) NULL,
  local_ref          BIGINT       NULL,
  created_at         DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_credential_evidence_account (account_id, kind, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS credential_state (
  account_id                  VARCHAR(64)  NOT NULL PRIMARY KEY,
  password_state              VARCHAR(40)  NOT NULL DEFAULT 'UNKNOWN',
  password_change_state       VARCHAR(40)  NOT NULL DEFAULT 'UNKNOWN',
  password_state_evidence_id  BIGINT       NULL,
  password_change_at          DATETIME(3)  NULL,
  password_change_res_code    INT          NULL,
  verification_required       TINYINT(1)   NOT NULL DEFAULT 0,
  local_credential_state      VARCHAR(40)  NOT NULL DEFAULT 'UNVERIFIED_LOCAL',
  known_good_fp               CHAR(16)     NULL,
  latch_401                   TINYINT(1)   NOT NULL DEFAULT 0,
  latch_401_since             DATETIME(3)  NULL,
  twofa_state                 VARCHAR(40)  NULL,
  twofa_evidence_id           BIGINT       NULL,
  walletpin_state             VARCHAR(40)  NULL,
  walletpin_evidence_id       BIGINT       NULL,
  local_wallet_code_origin    VARCHAR(32)  NOT NULL DEFAULT 'LOCAL_FABRICATED',
  last_verified_at            DATETIME(3)  NULL,
  last_verified_res_code      INT          NULL,
  last_verified_kind          VARCHAR(32)  NULL,
  last_error_code             INT          NULL,
  last_error_at               DATETIME(3)  NULL,
  last_error_kind             VARCHAR(32)  NULL,
  recovery_state              VARCHAR(40)  NOT NULL DEFAULT 'IDLE',
  recovery_res_code           INT          NULL,
  recovery_updated_at         DATETIME(3)  NULL,
  recovery_cooldown_until     DATETIME(3)  NULL,
  recovery_meta               TEXT         NULL,
  updated_at                  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const MAX_JSON_EVIDENCE = 5000;
const MAX_RECOVERY_HISTORY = 20;

/** First 16 hex of HMAC-SHA256(server key, password). Never reversible to the password; never logged. */
export function credentialFingerprint(password: string): string {
  const secret = process.env.ENCRYPTION_MASTER_KEY || process.env.JWT_SECRET || 'bigogreedy-local-credential-fp';
  const key = crypto.createHash('sha256').update(`credential-fp:${secret}`).digest();
  return crypto.createHmac('sha256', key).update(String(password)).digest('hex').slice(0, 16);
}

/** Removes anything that looks like a phone, OTP, PIN or secret assignment from free text. */
export function scrubNote(note: unknown): string | null {
  if (note === null || note === undefined) return null;
  let s = String(note);
  s = s.replace(/(otp|pin|pincode|password|passwd|pwd|token|secret|cookie)\s*[:=]\s*\S+/gi, '$1=[REDACTED]');
  s = s.replace(/(otp|pin|pincode|code)\s+\S*\d\S*/gi, '$1 [REDACTED]');
  s = s.replace(/\+?\d[\d\s-]{6,}\d/g, '[REDACTED_NUMBER]');
  // any remaining run of 4+ digits could be an OTP / PIN / phone fragment
  s = s.replace(/\d{4,}/g, '[REDACTED_NUMBER]');
  return s.slice(0, 200);
}

/** Same derivation as store.ts generateBigoWalletPin(id): used ONLY to recognise fabricated local codes. */
function derivedLocalWalletCode(seed: string): string {
  const hash = crypto.createHash('md5').update(String(seed) + '_bigo_pay_pwd_v2').digest('hex');
  return String((parseInt(hash.substring(0, 8), 16) % 900000) + 100000);
}

/**
 * Origin of a locally stored wallet_code. It is NEVER a provider PIN state: the md5-derived value is LOCAL_FABRICATED,
 * an owner-typed value OWNER_ENTERED_UNVERIFIED, anything else LOCAL_UNVERIFIED_NOT_A_PIN.
 */
export function classifyLocalWalletCode(accountId: string, code: string | null | undefined, source?: string | null): string {
  if (!code) return 'NONE';
  if (code === derivedLocalWalletCode(accountId)) return 'LOCAL_FABRICATED';
  if (source === 'OWNER_ENTERED_UNVERIFIED') return 'OWNER_ENTERED_UNVERIFIED';
  return 'LOCAL_UNVERIFIED_NOT_A_PIN';
}

export function passwordStateOf(row: Pick<CredentialStateRow, 'verificationRequired' | 'passwordChangeState'>): PasswordState {
  return row.verificationRequired ? 'VERIFICATION_REQUIRED' : row.passwordChangeState;
}

/** True only for a stored PUpdatePasswordRes 52253 with resCode 200 and a complete parse. */
export function isConfirmedPasswordChangeEvidence(ev: Pick<EvidenceRow, 'kind' | 'outcome' | 'responseUri' | 'resCode' | 'parsedComplete'>): boolean {
  return ev.kind === 'PASSWORD_CHANGE' && ev.outcome === 'PROVIDER_CONFIRMED' && ev.responseUri === URI_PUPDATE_PASSWORD_RES
    && ev.resCode === 200 && ev.parsedComplete === true;
}

/** Raw provider login success for THIS credential (not via a cached session). */
export function isLegitimateLoginVerification(ev: Pick<EvidenceRow, 'kind' | 'outcome' | 'resCode' | 'viaCachedSession'>): boolean {
  return (ev.kind === 'PASSWORD_LOGIN' || ev.kind === 'SMS_LOGIN') && ev.outcome === 'PROVIDER_CONFIRMED'
    && !ev.viaCachedSession && ev.resCode === 200; // QA-R7: strictly a raw 200 (resCode 0 is not a verification)
}

export function emptyRecoveryMeta(): RecoveryMeta {
  return { requestTimes: [], lastAcceptedAt: null, cooldownReason: null, securityUid: null, lastRequestBusinessType: null, maskedPhone: null, history: [] };
}

export function defaultStateRow(accountId: string, nowIso: string): CredentialStateRow {
  return {
    accountId,
    passwordChangeState: 'UNKNOWN',
    passwordChangeEvidenceId: null,
    passwordChangeAt: null,
    passwordChangeResCode: null,
    verificationRequired: false,
    localCredentialState: 'UNVERIFIED_LOCAL',
    knownGoodFp: null,
    latch401: false,
    latch401Since: null,
    twofaState: null,
    twofaEvidenceId: null,
    walletpinState: null,
    walletpinEvidenceId: null,
    localWalletCodeOrigin: 'NONE',
    lastVerifiedAt: null,
    lastVerifiedResCode: null,
    lastVerifiedKind: null,
    lastErrorCode: null,
    lastErrorAt: null,
    lastErrorKind: null,
    recoveryState: 'IDLE',
    recoveryResCode: null,
    recoveryUpdatedAt: null,
    recoveryCooldownUntil: null,
    recoveryMeta: emptyRecoveryMeta(),
    updatedAt: nowIso,
  };
}

/** Normalises an input into a stored row: whitelisted fields only, outcome downgraded when the proof is incomplete. */
export function normaliseEvidence(input: EvidenceInput, id: number, nowIso: string): EvidenceRow {
  const fp = typeof input.credentialFp === 'string' && /^[0-9a-f]{16}$/.test(input.credentialFp) ? input.credentialFp : null;
  const row: EvidenceRow = {
    id,
    accountId: String(input.accountId || '').trim().slice(0, 64),
    kind: input.kind,
    outcome: input.outcome,
    requestUri: typeof input.requestUri === 'number' ? input.requestUri : null,
    responseUri: typeof input.responseUri === 'number' ? input.responseUri : null,
    resCode: typeof input.resCode === 'number' && Number.isFinite(input.resCode) ? input.resCode : null,
    parsedComplete: input.parsedComplete === true,
    viaCachedSession: input.viaCachedSession === true,
    credentialFp: fp,
    flag: typeof input.flag === 'boolean' ? input.flag : null,
    initiatedBy: String(input.initiatedBy || 'system').slice(0, 64),
    interactive: input.interactive === true,
    note: scrubNote(input.note),
    createdAt: nowIso,
  };
  // A PASSWORD_CHANGE claimed as confirmed without the full 52253/200/parsed proof is not a confirmation.
  if (row.kind === 'PASSWORD_CHANGE' && row.outcome === 'PROVIDER_CONFIRMED' && !isConfirmedPasswordChangeEvidence(row)) {
    row.outcome = row.responseUri === URI_PUPDATE_PASSWORD_RES ? 'PROVIDER_REJECTED' : 'NO_RESPONSE';
  }
  // A login "success" through a cached session or with a non-success code is not a provider confirmation.
  if ((row.kind === 'PASSWORD_LOGIN' || row.kind === 'SMS_LOGIN') && row.outcome === 'PROVIDER_CONFIRMED'
    && !isLegitimateLoginVerification(row)) {
    row.outcome = row.viaCachedSession ? 'LOCAL_ONLY' : 'PROVIDER_REJECTED';
  }
  // Local kinds can only ever be local.
  if ((row.kind === 'LOCAL_WRITE' || row.kind === 'LOCAL_WRITE_REFUSED') && row.outcome !== 'LOCAL_REFUSED') {
    row.outcome = 'LOCAL_ONLY';
  }
  return row;
}

/** Pure transition: applies one stored evidence row to a state row. */
export function applyEvidence(prev: CredentialStateRow, ev: EvidenceRow): CredentialStateRow {
  const s: CredentialStateRow = { ...prev, recoveryMeta: { ...prev.recoveryMeta } };
  const at = ev.createdAt;
  const providerError = ev.outcome === 'PROVIDER_REJECTED' && ev.resCode !== null;
  if (providerError) {
    s.lastErrorCode = ev.resCode;
    s.lastErrorAt = at;
    s.lastErrorKind = ev.kind;
  }
  switch (ev.kind) {
    case 'PASSWORD_CHANGE':
      if (isConfirmedPasswordChangeEvidence(ev)) {
        s.passwordChangeState = 'PROVIDER_CHANGE_CONFIRMED';
        s.localCredentialState = 'PROVIDER_ACCEPTED_CHANGE';
      } else if (ev.outcome === 'PROVIDER_REJECTED' && ev.responseUri === URI_PUPDATE_PASSWORD_RES) {
        s.passwordChangeState = 'PROVIDER_CHANGE_REJECTED';
      } else if (ev.outcome === 'NO_RESPONSE') {
        s.passwordChangeState = 'PROVIDER_CHANGE_REQUESTED';
      } else {
        break; // e.g. refused before dispatch: no change state
      }
      s.passwordChangeEvidenceId = ev.id;
      s.passwordChangeAt = at;
      s.passwordChangeResCode = ev.resCode;
      break;
    case 'PASSWORD_LOGIN':
      if (isLegitimateLoginVerification(ev)) {
        s.localCredentialState = 'CREDENTIAL_VERIFIED';
        if (ev.credentialFp) s.knownGoodFp = ev.credentialFp;
        s.verificationRequired = false;
        s.lastVerifiedAt = at;
        s.lastVerifiedResCode = ev.resCode;
        s.lastVerifiedKind = ev.kind;
        if (ev.interactive && ev.resCode === 200) {
          s.latch401 = false;
          s.latch401Since = null;
        }
      } else if (ev.outcome === 'PROVIDER_REJECTED' && ev.resCode === 401) {
        s.localCredentialState = 'CREDENTIAL_REJECTED';
        s.verificationRequired = true;
        if (!s.latch401) {
          s.latch401 = true;
          s.latch401Since = at;
        }
      } else if (ev.outcome === 'PROVIDER_REJECTED' && ev.resCode === 421) {
        s.verificationRequired = true;
        s.twofaState = 'OWNER_ACTION_REQUIRED';
        s.twofaEvidenceId = ev.id;
      }
      break;
    case 'SMS_LOGIN':
      // Proves the session (owner holds the phone), never the stored password.
      if (isLegitimateLoginVerification(ev)) {
        s.lastVerifiedAt = at;
        s.lastVerifiedResCode = ev.resCode;
        s.lastVerifiedKind = ev.kind;
        if (ev.flag === true) { // Java reported credentialLatchCleared
          s.latch401 = false;
          s.latch401Since = null;
        }
        if (s.localCredentialState === 'CREDENTIAL_REJECTED') s.verificationRequired = true;
      } else if (ev.outcome === 'PROVIDER_REJECTED' && ev.resCode === 421) {
        s.twofaState = 'OWNER_ACTION_REQUIRED';
        s.twofaEvidenceId = ev.id;
      }
      break;
    case 'PAYPWD_STATUS':
      if (ev.outcome === 'PROVIDER_CONFIRMED' && ev.resCode === 200 && ev.flag !== null) {
        s.walletpinState = ev.flag ? 'PROVIDER_CONFIRMED' : 'NOT_CONFIGURED';
        s.walletpinEvidenceId = ev.id;
      } else if (providerError) {
        s.walletpinState = 'FAILED';
        s.walletpinEvidenceId = ev.id;
      }
      break;
    case 'LOCAL_WRITE_REFUSED':
      break; // nothing was written: audit only
    case 'LOCAL_WRITE':
      // A local-only claim never upgrades anything; it only labels an otherwise unknown change state.
      if (s.passwordChangeState === 'UNKNOWN' || s.passwordChangeState === 'LOCAL_PASSWORD_SAVED') {
        s.passwordChangeState = 'LOCAL_PASSWORD_SAVED';
        s.passwordChangeEvidenceId = ev.id;
        s.passwordChangeAt = at;
        s.passwordChangeResCode = null;
      }
      break;
    default:
      break;
  }
  s.updatedAt = at;
  return s;
}

export interface StorageStatus {
  jsonFile: string;
  dbConfigured: boolean;
  dbAvailable: boolean;
  lastDbError: string | null;
}

type Pool = { query: (sql: string, params?: any[]) => Promise<any> };

export class CredentialEvidenceService {
  private static instance: CredentialEvidenceService | null = null;
  private readonly file: string;
  private readonly now: () => number;
  private states = new Map<string, CredentialStateRow>();
  private evidence: EvidenceRow[] = [];
  private nextId = 1;
  private pool: Pool | null = null;
  private dbConfigured = false;
  private dbAvailable = false;
  private schemaReady: Promise<boolean> | null = null;
  private lastDbError: string | null = null;

  constructor(opts: { file?: string; now?: () => number; pool?: Pool | null } = {}) {
    this.file = opts.file || process.env.CREDENTIAL_TRUTH_FILE || path.resolve(process.cwd(), 'data', 'credential_truth_store.json');
    this.now = opts.now || (() => Date.now());
    this.load();
    if (opts.pool !== undefined) {
      this.pool = opts.pool;
      this.dbConfigured = Boolean(opts.pool);
    } else {
      this.initPoolFromEnv();
    }
  }

  static getInstance(): CredentialEvidenceService {
    if (!CredentialEvidenceService.instance) CredentialEvidenceService.instance = new CredentialEvidenceService();
    return CredentialEvidenceService.instance;
  }

  /** Test hook. */
  static setInstanceForTests(svc: CredentialEvidenceService | null): void {
    CredentialEvidenceService.instance = svc;
  }

  private nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  private initPoolFromEnv(): void {
    if (!process.env.DB_HOST || !process.env.DB_USER) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mysql = require('mysql2/promise');
      this.pool = mysql.createPool({
        host: process.env.DB_HOST,
        port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'bigogreedy',
        charset: 'utf8mb4',
        connectionLimit: 2,
        timezone: 'Z',
      });
      this.dbConfigured = true;
    } catch (e: any) {
      this.lastDbError = e?.message || 'mysql2 unavailable';
      this.pool = null;
    }
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return;
      for (const [id, row] of Object.entries(parsed.states || {})) {
        const base = defaultStateRow(id, this.nowIso());
        const r = row as Partial<CredentialStateRow>;
        this.states.set(id, { ...base, ...r, accountId: id, recoveryMeta: { ...emptyRecoveryMeta(), ...(r.recoveryMeta || {}) } });
      }
      if (Array.isArray(parsed.evidence)) this.evidence = parsed.evidence as EvidenceRow[];
      this.nextId = Math.max(Number(parsed.nextId) || 1, ...this.evidence.map((e) => e.id + 1), 1);
    } catch (e: any) {
      // Unreadable file: start empty in memory but never overwrite the evidence; copy it aside first.
      try { fs.copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`); } catch { /* keep going */ }
      console.warn(`[CredentialEvidence] Could not read ${path.basename(this.file)}; copied aside, starting empty.`);
    }
  }

  private persistJson(): void {
    try {
      const payload = {
        version: 1,
        savedAt: this.nowIso(),
        nextId: this.nextId,
        states: Object.fromEntries(this.states.entries()),
        evidence: this.evidence.slice(-MAX_JSON_EVIDENCE),
      };
      writeFileAtomicSecure(this.file, JSON.stringify(payload)); // Release 8B: 0600 file in a 0700 dir
    } catch (e: any) {
      console.warn(`[CredentialEvidence] JSON persist failed: ${e?.message}`);
    }
  }

  /** CREATE TABLE IF NOT EXISTS (additive only). Resolves false when the DB is not usable. */
  ensureSchema(): Promise<boolean> {
    if (!this.pool) return Promise.resolve(false);
    if (!this.schemaReady) {
      const pool = this.pool;
      this.schemaReady = (async () => {
        try {
          for (const sql of CREDENTIAL_TRUTH_SCHEMA_SQL) await pool.query(sql);
          this.dbAvailable = true;
          this.lastDbError = null;
          return true;
        } catch (e: any) {
          this.dbAvailable = false;
          this.lastDbError = e?.message || String(e);
          this.schemaReady = null; // retry on the next write
          return false;
        }
      })();
    }
    return this.schemaReady;
  }

  private async mirrorToDb(ev: EvidenceRow | null, st: CredentialStateRow): Promise<void> {
    if (!this.pool) return;
    if (!(await this.ensureSchema())) return;
    try {
      const toDt = (iso: string | null) => (iso ? new Date(iso) : null);
      if (ev) {
        await this.pool.query(
          `INSERT INTO credential_evidence (account_id, kind, request_uri, response_uri, res_code, parsed_complete, outcome,
             via_cached_session, credential_fp, flag, initiated_by, interactive, note, local_ref, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [ev.accountId, ev.kind, ev.requestUri, ev.responseUri, ev.resCode, ev.parsedComplete ? 1 : 0, ev.outcome,
            ev.viaCachedSession ? 1 : 0, ev.credentialFp, ev.flag === null ? null : (ev.flag ? 1 : 0), ev.initiatedBy,
            ev.interactive ? 1 : 0, ev.note, ev.id, toDt(ev.createdAt)]
        );
      }
      await this.pool.query(
        `INSERT INTO credential_state (account_id, password_state, password_change_state, password_state_evidence_id,
           password_change_at, password_change_res_code, verification_required, local_credential_state, known_good_fp,
           latch_401, latch_401_since, twofa_state, twofa_evidence_id, walletpin_state, walletpin_evidence_id,
           local_wallet_code_origin, last_verified_at, last_verified_res_code, last_verified_kind, last_error_code,
           last_error_at, last_error_kind, recovery_state, recovery_res_code, recovery_updated_at, recovery_cooldown_until,
           recovery_meta)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE password_state=VALUES(password_state), password_change_state=VALUES(password_change_state),
           password_state_evidence_id=VALUES(password_state_evidence_id), password_change_at=VALUES(password_change_at),
           password_change_res_code=VALUES(password_change_res_code), verification_required=VALUES(verification_required),
           local_credential_state=VALUES(local_credential_state), known_good_fp=VALUES(known_good_fp),
           latch_401=VALUES(latch_401), latch_401_since=VALUES(latch_401_since), twofa_state=VALUES(twofa_state),
           twofa_evidence_id=VALUES(twofa_evidence_id), walletpin_state=VALUES(walletpin_state),
           walletpin_evidence_id=VALUES(walletpin_evidence_id), local_wallet_code_origin=VALUES(local_wallet_code_origin),
           last_verified_at=VALUES(last_verified_at), last_verified_res_code=VALUES(last_verified_res_code),
           last_verified_kind=VALUES(last_verified_kind), last_error_code=VALUES(last_error_code),
           last_error_at=VALUES(last_error_at), last_error_kind=VALUES(last_error_kind), recovery_state=VALUES(recovery_state),
           recovery_res_code=VALUES(recovery_res_code), recovery_updated_at=VALUES(recovery_updated_at),
           recovery_cooldown_until=VALUES(recovery_cooldown_until), recovery_meta=VALUES(recovery_meta)`,
        [st.accountId, passwordStateOf(st), st.passwordChangeState, st.passwordChangeEvidenceId, toDt(st.passwordChangeAt),
          st.passwordChangeResCode, st.verificationRequired ? 1 : 0, st.localCredentialState, st.knownGoodFp,
          st.latch401 ? 1 : 0, toDt(st.latch401Since), st.twofaState, st.twofaEvidenceId, st.walletpinState,
          st.walletpinEvidenceId, st.localWalletCodeOrigin, toDt(st.lastVerifiedAt), st.lastVerifiedResCode,
          st.lastVerifiedKind, st.lastErrorCode, toDt(st.lastErrorAt), st.lastErrorKind, st.recoveryState,
          st.recoveryResCode, toDt(st.recoveryUpdatedAt), toDt(st.recoveryCooldownUntil), JSON.stringify(st.recoveryMeta)]
      );
      this.dbAvailable = true;
      this.lastDbError = null;
    } catch (e: any) {
      this.dbAvailable = false;
      this.lastDbError = e?.message || String(e);
      console.warn('[CredentialEvidence] MariaDB mirror unavailable; JSON fallback kept.');
    }
  }

  getStorageStatus(): StorageStatus {
    return { jsonFile: path.basename(this.file), dbConfigured: this.dbConfigured, dbAvailable: this.dbAvailable, lastDbError: this.lastDbError };
  }

  getState(accountId: string): CredentialStateRow {
    const id = String(accountId || '').trim();
    return this.states.get(id) || defaultStateRow(id, this.nowIso());
  }

  hasState(accountId: string): boolean {
    return this.states.has(String(accountId || '').trim());
  }

  listEvidence(accountId: string, limit = 20): EvidenceRow[] {
    const id = String(accountId || '').trim();
    return this.evidence.filter((e) => e.accountId === id).slice(-limit).reverse();
  }

  private commit(st: CredentialStateRow, ev: EvidenceRow | null): void {
    this.states.set(st.accountId, st);
    if (ev) {
      this.evidence.push(ev);
      if (this.evidence.length > MAX_JSON_EVIDENCE * 2) this.evidence = this.evidence.slice(-MAX_JSON_EVIDENCE);
    }
    this.persistJson();
    void this.mirrorToDb(ev, st);
  }

  /** Records one evidence row and applies its transition. Returns the stored row and the new state. */
  record(input: EvidenceInput): { evidence: EvidenceRow; state: CredentialStateRow } {
    const accountId = String(input?.accountId || '').trim();
    if (!accountId) throw new Error('accountId required');
    const ev = normaliseEvidence({ ...input, accountId }, this.nextId++, this.nowIso());
    const next = applyEvidence(this.getState(accountId), ev);
    this.commit(next, ev);
    return { evidence: ev, state: next };
  }

  /** Mirrors Java's latch view (Java is the source of truth for the latch itself). */
  syncLatch(accountId: string, latched: boolean, sinceIso: string | null): void {
    const prev = this.getState(accountId);
    if (prev.latch401 === latched && (!latched || prev.latch401Since)) return;
    const next = { ...prev, latch401: latched, latch401Since: latched ? (prev.latch401Since || sinceIso || this.nowIso()) : null, updatedAt: this.nowIso() };
    if (latched) next.verificationRequired = true;
    this.commit(next, null);
  }

  setLocalWalletCodeOrigin(accountId: string, origin: string): void {
    const prev = this.getState(accountId);
    if (prev.localWalletCodeOrigin === origin) return;
    this.commit({ ...prev, localWalletCodeOrigin: origin, updatedAt: this.nowIso() }, null);
  }

  /** Recovery bookkeeping (state machine lives in OwnerRecoveryService). */
  setRecovery(accountId: string, patch: { state: RecoveryState; resCode?: number | null; cooldownUntil?: string | null; meta?: Partial<RecoveryMeta> }): CredentialStateRow {
    const prev = this.getState(accountId);
    const at = this.nowIso();
    const meta: RecoveryMeta = { ...prev.recoveryMeta, ...(patch.meta || {}) };
    meta.history = [...(meta.history || []), { state: patch.state, at, resCode: patch.resCode ?? null }].slice(-MAX_RECOVERY_HISTORY);
    const next: CredentialStateRow = {
      ...prev,
      recoveryState: patch.state,
      recoveryResCode: patch.resCode ?? null,
      recoveryUpdatedAt: at,
      recoveryCooldownUntil: patch.cooldownUntil === undefined ? prev.recoveryCooldownUntil : patch.cooldownUntil,
      recoveryMeta: meta,
      updatedAt: at,
    };
    this.commit(next, null);
    return next;
  }

  /** Automated password relogins must skip these accounts (P11): Node never re-sends a rejected/unknown password. */
  blocksAutomatedRelogin(accountId: string): boolean {
    if (!this.hasState(accountId)) return false;
    const s = this.getState(accountId);
    return s.latch401 || s.localCredentialState === 'CREDENTIAL_REJECTED' || s.verificationRequired
      || s.passwordChangeState === 'PROVIDER_CHANGE_REQUESTED';
  }

  /** True when a provider accepted a login or registration for this account within the window (P6). */
  hasRecentProviderAcceptance(accountId: string, windowMs: number): boolean {
    const cutoff = this.now() - windowMs;
    return this.evidence.some((e) => e.accountId === accountId && isLegitimateLoginVerification(e)
      && new Date(e.createdAt).getTime() >= cutoff);
  }

  /** Counts per state over the given account ids (dashboard overview). */
  countStates(accountIds: string[]): Record<string, Record<string, number>> {
    const out: Record<string, Record<string, number>> = { password: {}, localCredential: {}, recovery: {} };
    for (const id of accountIds) {
      const s = this.getState(id);
      const p = passwordStateOf(s);
      out.password[p] = (out.password[p] || 0) + 1;
      out.localCredential[s.localCredentialState] = (out.localCredential[s.localCredentialState] || 0) + 1;
      out.recovery[s.recoveryState] = (out.recovery[s.recoveryState] || 0) + 1;
    }
    return out;
  }
}

// ------------------------------------------------------------------------------------- dashboard view (pure)

export type SessionEvidenceState = 'CONNECTED_VERIFIED' | 'RESTORED_UNVERIFIED' | 'SECOND_AUTH_REQUIRED' | 'DISCONNECTED' | 'EXPIRED' | 'UNKNOWN';

/**
 * Current authenticated-session evidence for one account record. RESTORED_UNVERIFIED (a session loaded from disk or
 * MariaDB after a restart that has not talked to Linkd since) is NEVER connected. CONNECTED_VERIFIED needs a verified
 * session AND a verified Linkd connection (same rule as /account-security/summary sessionsActive).
 */
export function classifySessionEvidence(a: any): { state: SessionEvidenceState; connected: boolean; evidence: string } {
  const cs = String(a?.connectionStatus || '');
  const ss = String(a?.authenticationSessionStatus || '');
  const ls = String(a?.linkdConnectionStatus || '');
  if (cs === 'RESTORED_UNVERIFIED' || ss === 'SESSION_RESTORED_UNVERIFIED' || ls === 'NOT_CONNECTED_SINCE_RESTART') {
    return { state: 'RESTORED_UNVERIFIED', connected: false, evidence: 'Session restored from storage; not verified with Linkd since restart' };
  }
  if (ss === 'SECOND_AUTH_REQUIRED') return { state: 'SECOND_AUTH_REQUIRED', connected: false, evidence: 'Provider requires second authentication (421)' };
  if ((ss === 'AUTHENTICATED_VERIFIED' || ss === 'EXPIRING') && ls === 'CONNECTED_VERIFIED') {
    return { state: 'CONNECTED_VERIFIED', connected: true, evidence: String(a?.linkdEvidence || 'PCS_LoginLinkdRes (URI 513047) 200') };
  }
  if (cs === 'SESSION EXPIRED' || cs === 'SESSION_EXPIRED' || ss === 'EXPIRED' || a?.authState === 'SESSION_EXPIRED') {
    return { state: 'EXPIRED', connected: false, evidence: 'Session expired' };
  }
  if (ss || ls || cs) return { state: 'DISCONNECTED', connected: false, evidence: `connection=${cs || '-'} session=${ss || '-'} linkd=${ls || '-'}` };
  return { state: 'UNKNOWN', connected: false, evidence: 'No session evidence' };
}

export interface TruthInputs {
  account: any;
  state: CredentialStateRow;
  hasLocalPassword: boolean;
  localWalletCodeOrigin: string;
  blacklisted: boolean;
  /** Java latch view for the account, or null when Java was unreachable. */
  javaLatch: { latched: boolean; since: string | null; resCode: number | null } | null;
  latchFailClosedAll: boolean;
  /** Existing security-center record (provider evidence only is used). */
  securityRecord?: { walletPinStatus?: string | null; lastProviderVerifiedAtUtc?: string | null } | null;
}

export function maskPhoneForView(a: any): string | null {
  const masked = String(a?.phoneNumberMasked || '');
  if (masked && masked.includes('*')) return masked;
  const raw = String(a?.userSuppliedPhone || '').replace(/\D/g, '');
  if (raw.length >= 6) return `+${raw.slice(0, 2)}****${raw.slice(-2)}`;
  return null;
}

/** One dashboard row. Never contains a password, OTP, PIN, token or unmasked phone. */
export function buildTruthRow(i: TruthInputs) {
  const s = i.state;
  const latched = i.javaLatch ? i.javaLatch.latched : s.latch401;
  const passwordState = passwordStateOf({ ...s, verificationRequired: s.verificationRequired || latched });
  const localCredential: LocalCredentialState = !i.hasLocalPassword && s.localCredentialState === 'UNVERIFIED_LOCAL'
    ? 'NO_LOCAL_CREDENTIAL'
    : (latched && s.localCredentialState !== 'CREDENTIAL_REJECTED' ? 'CREDENTIAL_REJECTED' : s.localCredentialState);

  // 2FA: provider evidence wins; without it a live account needs the owner (official app), a restricted one is unknown.
  const twofa: FeatureState = s.twofaState || (i.blacklisted ? 'UNKNOWN' : 'OWNER_ACTION_REQUIRED');
  let walletPin: FeatureState = s.walletpinState || (i.blacklisted ? 'UNKNOWN' : 'OWNER_ACTION_REQUIRED');
  if (!s.walletpinState && i.securityRecord?.walletPinStatus === 'PROVIDER_CONFIRMED') walletPin = 'PROVIDER_CONFIRMED';
  if (!s.walletpinState && i.securityRecord?.walletPinStatus === 'NOT_SET_CONFIRMED') walletPin = 'NOT_CONFIGURED';

  const session = classifySessionEvidence(i.account);
  const ownerActions: string[] = [];
  if (latched) ownerActions.push('CREDENTIAL_LATCH_401_OWNER_INTERACTIVE_LOGIN');
  if (i.latchFailClosedAll) ownerActions.push('CREDENTIAL_LATCH_STATE_UNREADABLE_OPERATOR_REVIEW');
  if (passwordState === 'VERIFICATION_REQUIRED' && !latched) ownerActions.push('PASSWORD_VERIFICATION_REQUIRED');
  if (passwordState === 'PROVIDER_CHANGE_REQUESTED') ownerActions.push('PASSWORD_CHANGE_OUTCOME_UNKNOWN_VERIFY_LOGIN');
  if (s.passwordChangeState === 'PROVIDER_CHANGE_CONFIRMED' && localCredential !== 'CREDENTIAL_VERIFIED') ownerActions.push('VERIFY_NEW_PASSWORD_BY_LOGIN');
  if (session.state === 'SECOND_AUTH_REQUIRED' || s.recoveryState === 'SECOND_AUTH_REQUIRED') ownerActions.push('SECOND_AUTH_REQUIRED');
  if (twofa === 'OWNER_ACTION_REQUIRED') ownerActions.push('2FA_OFFICIAL_APP_REQUIRED');
  if (walletPin === 'OWNER_ACTION_REQUIRED') ownerActions.push('WALLET_PIN_OFFICIAL_APP_REQUIRED');
  if (s.recoveryState === 'OFFICIAL_APP_REQUIRED') ownerActions.push('RECOVERY_HANDOFF_OFFICIAL_APP_REQUIRED');
  if (i.blacklisted) ownerActions.push('PROVIDER_RESTRICTED_OFFICIAL_APP_APPEAL');

  return {
    accountId: String(i.account?.id || s.accountId),
    displayName: i.account?.displayName || null,
    bigoId: i.account?.serverVerifiedBigoId || null,
    maskedPhone: maskPhoneForView(i.account),
    blacklisted: i.blacklisted,
    localCredential: { state: localCredential, hasLocalPassword: i.hasLocalPassword, knownGoodFingerprintStored: Boolean(s.knownGoodFp) },
    password: {
      state: passwordState,
      changeState: s.passwordChangeState,
      changeConfirmed: s.passwordChangeState === 'PROVIDER_CHANGE_CONFIRMED',
      changeEvidence: s.passwordChangeEvidenceId
        ? { at: s.passwordChangeAt, resCode: s.passwordChangeResCode, responseUri: s.passwordChangeState === 'LOCAL_PASSWORD_SAVED' ? null : URI_PUPDATE_PASSWORD_RES }
        : null,
    },
    lastProviderVerification: s.lastVerifiedAt ? { at: s.lastVerifiedAt, resCode: s.lastVerifiedResCode, kind: s.lastVerifiedKind } : null,
    lastError: s.lastErrorCode !== null
      ? { resCode: s.lastErrorCode, at: s.lastErrorAt, kind: s.lastErrorKind }
      : (i.javaLatch?.latched ? { resCode: i.javaLatch.resCode ?? 401, at: i.javaLatch.since, kind: 'PASSWORD_LOGIN' } : null),
    twoFactor: { state: twofa, providerEvidence: Boolean(s.twofaState) },
    walletPin: { state: walletPin, providerEvidence: Boolean(s.walletpinState) || ['PROVIDER_CONFIRMED', 'NOT_SET_CONFIRMED'].includes(String(i.securityRecord?.walletPinStatus || '')), localCode: i.localWalletCodeOrigin },
    latch401: { latched, since: latched ? (i.javaLatch?.since || s.latch401Since) : null, source: i.javaLatch ? 'JAVA' : 'NODE_MIRROR' },
    session,
    recovery: { state: s.recoveryState, lastResCode: s.recoveryResCode, cooldownUntil: s.recoveryCooldownUntil, updatedAt: s.recoveryUpdatedAt },
    ownerActionRequired: ownerActions,
  };
}
