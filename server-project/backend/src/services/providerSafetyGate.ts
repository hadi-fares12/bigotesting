/**
 * Release 8a: Node-side view of the Java provider-safety gate.
 *
 * Java owns the emergency pause (persisted in provider_safety_state.json), the directory circuit, the LBS breaker and
 * the credential latch. Node automation (participate fan-out, room manager, live scheduler, wallet sync) used to ignore
 * all of them. This helper asks Java's loopback `/internal/lottery/safety-status` (local reads only on the Java side,
 * no provider traffic) and FAILS CLOSED: if Java cannot be asked, the answer is "blocked".
 *
 * It can only refuse. It never enables or starts anything.
 */
import { JavaServiceClient } from './javaServiceClient';

export interface ProviderSafetyDecision {
  allowed: boolean;
  reason: string | null;
  checkedAt: string;
  source: 'JAVA_SAFETY_STATUS' | 'FAIL_CLOSED';
}

const CACHE_MS = 3000;
let cached: { at: number; decision: ProviderSafetyDecision } | null = null;

/** Pure: turns a Java safety-status body into a decision. Unknown or malformed input is blocked. */
export function decideFromSafetyStatus(body: any, nowMs: number = Date.now()): ProviderSafetyDecision {
  const checkedAt = new Date(nowMs).toISOString();
  if (!body || typeof body !== 'object') {
    return { allowed: false, reason: 'PROVIDER_SAFETY_STATUS_UNREADABLE', checkedAt, source: 'FAIL_CLOSED' };
  }
  const persisted = body.providerSafetyState || {};
  if (body.emergencyPaused === true) return { allowed: false, reason: 'EMERGENCY_PAUSE', checkedAt, source: 'JAVA_SAFETY_STATUS' };
  if (persisted.emergencyPaused === true) return { allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE', checkedAt, source: 'JAVA_SAFETY_STATUS' };
  if (persisted.directoryCircuitOpen === true) return { allowed: false, reason: 'DIRECTORY_CIRCUIT_OPEN', checkedAt, source: 'JAVA_SAFETY_STATUS' };
  if (body.providerDispatchBlocked === true) {
    return { allowed: false, reason: String(body.providerDispatchBlockReason || 'PROVIDER_DISPATCH_BLOCKED'), checkedAt, source: 'JAVA_SAFETY_STATUS' };
  }
  if (typeof body.emergencyPaused !== 'boolean') {
    return { allowed: false, reason: 'PROVIDER_SAFETY_STATUS_UNREADABLE', checkedAt, source: 'FAIL_CLOSED' };
  }
  return { allowed: true, reason: null, checkedAt, source: 'JAVA_SAFETY_STATUS' };
}

/** Asks Java (loopback) whether provider traffic may be sent now. Fails closed. Cached for 3 s. */
export async function checkProviderSafety(opts: { fresh?: boolean } = {}): Promise<ProviderSafetyDecision> {
  const now = Date.now();
  if (!opts.fresh && cached && now - cached.at < CACHE_MS) return cached.decision;
  let decision: ProviderSafetyDecision;
  try {
    const body = await JavaServiceClient.getInstance().callJava('/internal/lottery/safety-status', { method: 'GET', timeoutMs: 3000 });
    decision = decideFromSafetyStatus(body, now);
  } catch (_err: any) {
    decision = { allowed: false, reason: 'PROVIDER_SAFETY_STATUS_UNAVAILABLE', checkedAt: new Date(now).toISOString(), source: 'FAIL_CLOSED' };
  }
  cached = { at: now, decision };
  return decision;
}

/** Test hook. */
export function resetProviderSafetyCacheForTest(): void {
  cached = null;
}

/** Standard HTTP refusal body (423) for a blocked operation. Nothing was sent. */
export function providerSafetyRefusal(decision: ProviderSafetyDecision, operation: string) {
  return {
    success: false,
    error: 'BLOCKED_BY_PROVIDER_SAFETY',
    errorCode: 'BLOCKED_BY_PROVIDER_SAFETY',
    blockReason: decision.reason,
    operation,
    noNetworkCall: true,
    message: `Nothing was sent to BIGO: ${operation} is blocked by the provider-safety gate (${decision.reason}). `
      + 'Clear the emergency pause / breaker explicitly before retrying.',
  };
}
