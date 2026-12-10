/**
 * Release 8B (defect 4): the /api gate.
 *
 * Before: any loopback request without X-Forwarded-For / X-Real-IP skipped admin auth for every /api route
 * (bot start/config, PATCH credentials, exports, chat), so every local user, the spawned bot child and any SSRF from
 * local tooling had full admin power.
 *
 * Now:
 * - Loopback is never trusted by itself.
 * - An internal caller authenticates with the header `X-Internal-Api-Secret: <INTERNAL_API_SECRET>`, compared in
 *   constant time, and must also come from loopback without proxy headers (nginx always adds them). The secret is
 *   accepted in that one header only: never in the query string, never as a Bearer token (an admin JWT slot).
 * - If INTERNAL_API_SECRET is unset or shorter than 32 characters, the internal path is disabled (fail closed).
 * - Everything else needs an admin session (requireAdminAuth), except /api/admin/* (login flow, protected there)
 *   and /api/system/health.
 * - /api/system/health stays reachable without auth for monitors (pm2, uptime checks), but an unauthenticated call
 *   gets `{ status: 'ok' }` only. The full report is served to an admin session or an internal caller.
 */
import crypto from 'crypto';
import http from 'http';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

export const INTERNAL_SECRET_HEADER = 'x-internal-api-secret';
export const MIN_INTERNAL_SECRET_LENGTH = 32;
export const HEALTH_PATH = '/system/health';

export function configuredInternalSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const s = String(env.INTERNAL_API_SECRET || '');
  return s.length >= MIN_INTERNAL_SECRET_LENGTH ? s : null;
}

/** Constant-time string compare (hash both sides so length differences do not leak through timingSafeEqual). */
export function constantTimeEquals(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb) && String(a).length === String(b).length;
}

export function isLoopbackDirect(req: http.IncomingMessage): boolean {
  const ip = req.socket?.remoteAddress || '';
  const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  return loopback && !req.headers['x-forwarded-for'] && !req.headers['x-real-ip'];
}

/** True only for a direct loopback request carrying the configured internal secret in the dedicated header. */
export function isAuthenticatedInternalRequest(req: http.IncomingMessage, env: NodeJS.ProcessEnv = process.env): boolean {
  const expected = configuredInternalSecret(env);
  if (!expected) return false;
  if (!isLoopbackDirect(req)) return false;
  const raw = req.headers[INTERNAL_SECRET_HEADER];
  const supplied = Array.isArray(raw) ? raw[0] : raw;
  if (typeof supplied !== 'string' || !supplied) return false;
  return constantTimeEquals(supplied, expected);
}

type AdminCheck = (cookieHeader?: string, authHeader?: string) => boolean;

/**
 * Build the /api gate. `requireAdminAuth` and `isAdminTokenValid` come from routes/admin-auth (injected so the gate
 * can be unit-tested without importing the whole API router).
 */
export function createApiAuthGate(
  requireAdminAuth: RequestHandler,
  isAdminTokenValid: AdminCheck,
  env: NodeJS.ProcessEnv = process.env,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/admin/')) return next();
    if (req.path === HEALTH_PATH) {
      const authed = isAuthenticatedInternalRequest(req, env)
        || isAdminTokenValid(req.headers.cookie, req.headers.authorization as string | undefined);
      if (authed) return next();
      // Liveness only: no counts, versions, accounts, hosts or timings for unauthenticated callers.
      return res.status(200).json({ status: 'ok' });
    }
    if (isAuthenticatedInternalRequest(req, env)) {
      (req as any).internalCaller = true;
      return next();
    }
    return requireAdminAuth(req, res, next);
  };
}
