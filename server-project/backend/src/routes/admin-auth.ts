/**
 * Admin Authentication — Google Authenticator (TOTP) + Password
 *
 * Authorized admin accounts are loaded from ADMIN_CREDS_JSON env var (JSON string).
 * Format: {"email1@example.com":["password1"],"email2@example.com":["password2"]}
 * If ADMIN_CREDS_JSON is not set, admin login is DISABLED (no hardcoded fallback).
 *
 * Any email not in the authorized list is strictly REJECTED.
 */

import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { writeFileAtomicSecure } from '../services/secureFile';

const router = Router();

// Authorized admin accounts loaded from env var — no hardcoded credentials
// Set ADMIN_CREDS_JSON={"email@example.com":["password"]} in the environment
function loadAdminAccounts(): Record<string, string[]> {
  const raw = process.env.ADMIN_CREDS_JSON;
  if (!raw) {
    // No credentials configured — admin login disabled
    return {};
  }
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      console.error('[admin-auth] ADMIN_CREDS_JSON is not a JSON object — admin login disabled');
      return {};
    }
    return parsed as Record<string, string[]>;
  } catch (e) {
    console.error('[admin-auth] ADMIN_CREDS_JSON parse error — admin login disabled:', e);
    return {};
  }
}
const ADMIN_ACCOUNTS: Record<string, string[]> = loadAdminAccounts();

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function isEmailAuthorized(email: string): boolean {
  return Boolean(ADMIN_ACCOUNTS[normalizeEmail(email)]);
}

/** Constant-time compare (both sides hashed so unequal lengths do not short-circuit). */
function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb) && String(a).length === String(b).length;
}

function verifyAdminPassword(email: string, candidate: string): boolean {
  const allowed = ADMIN_ACCOUNTS[normalizeEmail(email)];
  if (!allowed) {
    // Same work for an unknown email as for a known one (no timing oracle).
    safeEqual(candidate, 'x'.repeat(32));
    return false;
  }
  let ok = false;
  for (const p of allowed) if (safeEqual(String(p), candidate)) ok = true;
  return ok;
}

// ─── Storage path for TOTP secrets ───────────────────────────────────────────
// Release 8B (L6): the file holds TOTP seeds, so it is written 0600 (atomic temp + rename) in a 0700 directory.
const SECURE_DIR = path.join(process.cwd(), 'secure_storage');
const TOTP_FILE  = path.join(SECURE_DIR, 'admin_totp.json');

function loadTotpSecrets(): Record<string, string> {
  try {
    if (!fs.existsSync(TOTP_FILE)) return {};
    return JSON.parse(fs.readFileSync(TOTP_FILE, 'utf8'));
  } catch { return {}; }
}

function saveTotpSecrets(data: Record<string, string>) {
  writeFileAtomicSecure(TOTP_FILE, JSON.stringify(data, null, 2));
}

// ─── Release 8B (defect 6): rate limiting with lockout backoff ───────────────
// Failures are counted per client IP and per submitted email (whether or not that email is an admin, so the limiter
// itself is not an oracle). FAIL_LIMIT failures inside FAIL_WINDOW_MS lock the key; each further lockout doubles the
// lock time up to LOCK_MAX_MS. A success clears the email key (the IP key decays with the window).
export const AUTH_LIMITS = {
  EMAIL_FAIL_LIMIT: 5,
  IP_FAIL_LIMIT: 20,
  FAIL_WINDOW_MS: 15 * 60 * 1000,
  LOCK_BASE_MS: 60 * 1000,
  LOCK_MAX_MS: 60 * 60 * 1000,
  IP_REQUEST_LIMIT: 60, // any admin-auth request per IP per window (slows email probing on check-email)
};

interface Bucket { failures: number[]; lockedUntil: number; lockouts: number; requests: number[] }
const buckets = new Map<string, Bucket>();

function bucket(key: string): Bucket {
  let b = buckets.get(key);
  if (!b) { b = { failures: [], lockedUntil: 0, lockouts: 0, requests: [] }; buckets.set(key, b); }
  return b;
}

function prune(list: number[], now: number): number[] {
  return list.filter((t) => now - t < AUTH_LIMITS.FAIL_WINDOW_MS);
}

function lockRemainingMs(key: string, now: number): number {
  const b = buckets.get(key);
  return b && b.lockedUntil > now ? b.lockedUntil - now : 0;
}

function recordFailure(key: string, limit: number, now: number): void {
  const b = bucket(key);
  b.failures = prune(b.failures, now);
  b.failures.push(now);
  if (b.failures.length >= limit) {
    b.lockouts += 1;
    b.lockedUntil = now + Math.min(AUTH_LIMITS.LOCK_BASE_MS * 2 ** (b.lockouts - 1), AUTH_LIMITS.LOCK_MAX_MS);
    b.failures = [];
  }
}

/** Test hook: clear limiter state. */
export function __resetAdminAuthLimiterForTests(): void { buckets.clear(); }

function clientIp(req: Request): string {
  const sock = req.socket?.remoteAddress || '';
  const loop = sock === '127.0.0.1' || sock === '::1' || sock === '::ffff:127.0.0.1';
  // Behind nginx (loopback peer) the client address is in X-Real-IP; never trust it from a non-loopback peer.
  const real = loop ? String(req.headers['x-real-ip'] || '').trim() : '';
  return real || sock || 'unknown';
}

const ipKey = (req: Request) => `ip:${clientIp(req)}`;
const emailKey = (email: string) => `email:${normalizeEmail(email) || '-'}`;

/** Uniform failure body for every admin-auth failure that depends on who the admin is. */
const AUTH_FAILED = {
  error: 'Sign-in failed. Check the email address, the authenticator code and the password, then try again.',
  code: 'ADMIN_AUTH_FAILED',
};

function sendAuthFailed(res: Response) {
  return res.status(401).json(AUTH_FAILED);
}

function sendLocked(res: Response, ms: number) {
  const secs = Math.max(1, Math.ceil(ms / 1000));
  res.setHeader('Retry-After', String(secs));
  return res.status(429).json({
    error: `Too many sign-in attempts. Try again in ${secs} seconds.`,
    code: 'ADMIN_AUTH_RATE_LIMITED',
    retryAfterSeconds: secs,
  });
}

/** Returns true (and answers 429) when the IP or the email is locked or the IP exceeded its request budget. */
function rejectIfLimited(req: Request, res: Response, email: string | null): boolean {
  const now = Date.now();
  const ipB = bucket(ipKey(req));
  ipB.requests = prune(ipB.requests, now);
  ipB.requests.push(now);
  if (ipB.requests.length > AUTH_LIMITS.IP_REQUEST_LIMIT) {
    sendLocked(res, AUTH_LIMITS.FAIL_WINDOW_MS - (now - ipB.requests[0]));
    return true;
  }
  const ms = Math.max(lockRemainingMs(ipKey(req), now), email ? lockRemainingMs(emailKey(email), now) : 0);
  if (ms > 0) { sendLocked(res, ms); return true; }
  return false;
}

function noteFailure(req: Request, email: string | null): void {
  const now = Date.now();
  recordFailure(ipKey(req), AUTH_LIMITS.IP_FAIL_LIMIT, now);
  if (email) recordFailure(emailKey(email), AUTH_LIMITS.EMAIL_FAIL_LIMIT, now);
}

function noteSuccess(email: string): void {
  const b = buckets.get(emailKey(email));
  if (b) { b.failures = []; }
}

// ─── Release 8B: out-of-band TOTP enrolment token ────────────────────────────
// An authorized admin email that has no authenticator yet can only be enrolled by (a) an admin who is already signed
// in, or (b) a caller presenting ADMIN_TOTP_ENROLLMENT_TOKEN (set by the owner on the server, >= 24 chars, delivered
// out of band). A token is single-use: its SHA-256 is recorded once an enrolment it started is completed.
const ENROLMENT_TOKEN_MIN = 24;
const USED_TOKENS_KEY = '__used_enrolment_tokens__';
const PENDING_TTL_MS = 15 * 60 * 1000;

function sha256Hex(s: string): string {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

function usedTokenHashes(secrets: Record<string, string>): string[] {
  try { const v = JSON.parse(secrets[USED_TOKENS_KEY] || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

function validEnrolmentToken(candidate: unknown, secrets: Record<string, string>): string | null {
  const configured = String(process.env.ADMIN_TOTP_ENROLLMENT_TOKEN || '');
  if (configured.length < ENROLMENT_TOKEN_MIN) return null;
  const c = typeof candidate === 'string' ? candidate.trim() : '';
  if (!c || !safeEqual(c, configured)) return null;
  const h = sha256Hex(c);
  if (usedTokenHashes(secrets).includes(h)) return null;
  return h;
}

// ─── JWT (pure HMAC-SHA256) ───────────────────────────────────────────────────
const JWT_SECRET = process.env.ADMIN_JWT_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.ADMIN_JWT_SECRET && process.env.NODE_ENV !== 'test') {
  console.warn('[admin-auth] ADMIN_JWT_SECRET is not set: sessions use a per-process random key and end on every restart.');
}

function b64urlEncode(buf: Buffer | string): string {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - s.length % 4);
  return Buffer.from((s + pad).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function signJwt(payload: object): string {
  const header  = b64urlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body    = b64urlEncode(JSON.stringify(payload));
  const sig     = b64urlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): any | null {
  try {
    const [header, body, sig] = token.split('.');
    const expected = b64urlEncode(
      crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
    );
    if (typeof sig !== 'string' || !safeEqual(sig, expected)) return null;
    const payload = JSON.parse(b64urlDecode(body).toString());
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch { return null; }
}

// ─── TOTP (RFC 6238 / Google Authenticator compatible) ───────────────────────
function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(s: string): Buffer {
  const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0;
  const output: number[] = [];
  for (const ch of s.toUpperCase().replace(/=/g, '')) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function totpCode(secret: string, time?: number): string {
  const counter = Math.floor((time ?? Date.now() / 1000) / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(counter));
  const key  = base32Decode(secret);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24
              | (hmac[offset + 1] & 0xff) << 16
              | (hmac[offset + 2] & 0xff) << 8
              |  (hmac[offset + 3] & 0xff)) % 1000000;
  return code.toString().padStart(6, '0');
}

function verifyTotp(secret: string, token: string): boolean {
  const now = Date.now() / 1000;
  let ok = false;
  for (const delta of [-1, 0, 1]) {
    if (safeEqual(totpCode(secret, now + delta * 30), String(token))) ok = true;
  }
  return ok;
}

// ─── Release 8B: session token extraction and server-side revocation ─────────
const revokedSessions = new Map<string, number>(); // sha256(token) -> expiry ms

function sessionTokenOf(req: { headers: Record<string, any> }): string {
  const m = String(req.headers.cookie || '').match(/admin_token=([^;]+)/);
  return m ? m[1] : String(req.headers.authorization || '').replace('Bearer ', '');
}

function verifyAdminSession(token: string): any | null {
  if (!token) return null;
  const now = Date.now();
  for (const [h, exp] of revokedSessions) if (exp < now) revokedSessions.delete(h);
  if (revokedSessions.has(sha256Hex(token))) return null;
  const payload = verifyJwt(token);
  if (!payload || payload.role !== 'admin' || !isEmailAuthorized(payload.email)) return null;
  return payload;
}

// ─── Middleware: require valid admin JWT ──────────────────────────────────────
export function verifyAdminTotpForEmail(email: string, code: string): boolean {
  const cleanEmail = normalizeEmail(email);
  const cleanCode = String(code || '').trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) return false;
  const secrets = loadTotpSecrets();
  const secret = secrets[cleanEmail];
  if (!secret) return false;
  return verifyTotp(secret, cleanCode);
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const token = sessionTokenOf(req);
  if (!token) return res.status(401).json({ error: 'Admin authentication required' });
  const payload = verifyAdminSession(token);
  if (!payload) {
    return res.status(401).json({ error: 'Invalid or expired admin session' });
  }
  (req as any).adminEmail = payload.email;
  next();
}

export function isAdminTokenValid(cookieHeader?: string, authHeader?: string): boolean {
  return Boolean(verifyAdminSession(sessionTokenOf({ headers: { cookie: cookieHeader, authorization: authHeader } })));
}

/** Email of the administrator signed in on this request (valid admin session JWT), or null. */
function signedInAdminEmail(req: Request): string | null {
  const payload = verifyAdminSession(sessionTokenOf(req));
  return payload ? normalizeEmail(payload.email) : null;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * GET /api/admin/status
 */
router.get('/status', (req: Request, res: Response) => {
  const payload = verifyAdminSession(sessionTokenOf(req));
  if (!payload) return res.json({ authenticated: false });
  res.json({ authenticated: true, email: payload.email });
});

/**
 * GET /api/admin/accounts
 */
router.get('/accounts', (_req: Request, res: Response) => {
  // Security: Never expose admin email addresses to unauthenticated clients
  res.json({ status: 'SECURED', authMethod: 'GOOGLE_AUTHENTICATOR_2FA' });
});

/**
 * POST /api/admin/check-email
 * Release 8B: no longer an enumeration oracle. Every syntactically valid email gets the same answer; whether the
 * email is an administrator, and whether it has an authenticator, is never revealed here.
 */
router.post('/check-email', (req: Request, res: Response) => {
  const email = normalizeEmail(String(req.body?.email || ''));
  if (rejectIfLimited(req, res, null)) return;
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  res.json({
    accepted: true,
    email,
    nextStep: 'TOTP_CODE',
    enrolment: 'An administrator without an authenticator needs an enrolment token from the server owner, or a signed-in administrator.',
  });
});

/**
 * POST /api/admin/setup-totp
 * Release 8B (defect 6): a new authenticator is issued only to
 *   (a) an administrator already signed in (re-showing their own QR, or enrolling an authorized email that has none), or
 *   (b) a caller presenting the out-of-band ADMIN_TOTP_ENROLLMENT_TOKEN for an authorized email that has none.
 * A bare email (plus password) is never enough. Every refusal has the same uniform body.
 */
router.post('/setup-totp', async (req: Request, res: Response) => {
  const email = normalizeEmail(String(req.body?.email || ''));
  if (rejectIfLimited(req, res, email || null)) return;

  const secrets = loadTotpSecrets();
  const signedIn = signedInAdminEmail(req);
  const enrolled = Boolean(email && secrets[email]);
  const authorized = Boolean(email && isEmailAuthorized(email));

  let allowed = false;
  let tokenHash: string | null = null;
  if (authorized && enrolled) {
    // Re-show an enrolled secret only to the administrator signed in as this email.
    allowed = signedIn === email;
  } else if (authorized && !enrolled) {
    if (signedIn) allowed = true;
    else {
      tokenHash = validEnrolmentToken(req.body?.enrolmentToken, secrets);
      allowed = Boolean(tokenHash);
    }
  }
  if (!allowed) {
    noteFailure(req, email || null);
    return sendAuthFailed(res);
  }

  const secret = enrolled ? secrets[email] : generateTotpSecret();
  const issuer  = 'BIGO Live Pro';
  const label   = encodeURIComponent(`${issuer}:${email}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

  try {
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 300, margin: 2 });
    if (!enrolled) {
      secrets[`__pending__${email}`] = secret;
      secrets[`__pending_at__${email}`] = String(Date.now());
      if (tokenHash) secrets[`__pending_token__${email}`] = tokenHash;
      else delete secrets[`__pending_token__${email}`];
      saveTotpSecrets(secrets);
    }
    res.json({
      alreadyConfigured: enrolled,
      email,
      secret,
      qrCodeBase64: qrDataUrl,
      instructions: 'Open Google Authenticator → Add account → Scan QR code'
    });
  } catch (err: any) {
    res.status(500).json({ error: 'QR generation failed.' });
  }
});

/**
 * POST /api/admin/verify-totp
 */
router.post('/verify-totp', (req: Request, res: Response) => {
  const email = normalizeEmail(String(req.body?.email || ''));
  const code = String(req.body?.code || '').trim();
  if (rejectIfLimited(req, res, email || null)) return;

  if (!code || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'TOTP code must be exactly 6 digits' });
  }

  const secrets = loadTotpSecrets();
  let secret = email && isEmailAuthorized(email) ? secrets[email] : undefined;
  let isPending = false;
  if (!secret && email && isEmailAuthorized(email)) {
    const pending = secrets[`__pending__${email}`];
    const at = Number(secrets[`__pending_at__${email}`] || 0);
    if (pending && (!at || Date.now() - at <= PENDING_TTL_MS)) {
      secret = pending;
      isPending = true;
    }
  }

  // Unknown email, no authenticator, expired enrolment and wrong code all get the same answer.
  if (!secret || !verifyTotp(secret, code)) {
    noteFailure(req, email || null);
    return sendAuthFailed(res);
  }

  if (isPending) {
    secrets[email] = secret;
    const tokenHash = secrets[`__pending_token__${email}`];
    if (tokenHash) {
      const used = usedTokenHashes(secrets);
      if (!used.includes(tokenHash)) used.push(tokenHash);
      secrets[USED_TOKENS_KEY] = JSON.stringify(used);
    }
    delete secrets[`__pending__${email}`];
    delete secrets[`__pending_at__${email}`];
    delete secrets[`__pending_token__${email}`];
    saveTotpSecrets(secrets);
  }

  const totpToken = signJwt({ email, totpVerified: true, exp: Math.floor(Date.now() / 1000) + 300 });

  res.json({
    success: true,
    email,
    firstTimeSetup: isPending,
    totpToken
  });
});

/**
 * POST /api/admin/login
 * Release 8B: the session token is delivered only in the HttpOnly cookie (never in the body, so the dashboard keeps
 * nothing in localStorage). Every failure has the uniform body and counts toward the rate limit.
 */
router.post('/login', (req: Request, res: Response) => {
  const email = normalizeEmail(String(req.body?.email || ''));
  const { password, totpToken } = req.body || {};
  if (rejectIfLimited(req, res, email || null)) return;

  const totpPayload = typeof totpToken === 'string' && totpToken ? verifyJwt(totpToken) : null;
  const totpOk = Boolean(totpPayload && totpPayload.totpVerified && normalizeEmail(totpPayload.email) === email);
  const passwordOk = typeof password === 'string' && password.length > 0 && verifyAdminPassword(email, String(password).trim());
  if (!email || !isEmailAuthorized(email) || !totpOk || !passwordOk) {
    noteFailure(req, email || null);
    return sendAuthFailed(res);
  }
  noteSuccess(email);

  const sessionToken = signJwt({
    email,
    role: 'admin',
    jti: crypto.randomBytes(16).toString('hex'), // unique per session, so revoking one never revokes another
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 86400
  });

  const secure = (req as any).secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  res.setHeader('Set-Cookie', [
    `admin_token=${sessionToken}; HttpOnly; Path=/; Max-Age=86400; SameSite=Strict${secure ? '; Secure' : ''}`
  ]);

  res.json({
    success: true,
    email,
    expiresIn: 86400
  });
});

/**
 * POST /api/admin/logout
 */
router.post('/logout', (req: Request, res: Response) => {
  // Release 8B: revoke the presented session server-side (in memory, until its expiry) as well as clearing the cookie.
  const tok = sessionTokenOf(req);
  if (tok) {
    const p = verifyJwt(tok);
    if (p && p.role === 'admin') revokedSessions.set(sha256Hex(tok), Number(p.exp || 0) * 1000 || Date.now() + 86400000);
  }
  res.setHeader('Set-Cookie', ['admin_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict']);
  res.json({ success: true });
});

export default router;
