// Deterministic fixture test for the resCode-300 hold (round 8, 2026-12-06). No network, no spawned process,
// no real accounts: log lines are injected directly into the singleton's bounded buffer and runHeartbeatTick()
// is invoked synchronously. Run with: npx ts-node src/tests/autobot-rescode300.test.ts
import { AutoBotManager } from '../services/AutoBotManager';

let failures = 0;
function check(name: string, actual: unknown, expected: unknown): void {
  const ok = actual === expected;
  console.log((ok ? 'PASS' : 'FAIL') + '\t' + name + (ok ? '' : `\t(expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`));
  if (!ok) failures++;
}
function checkTrue(name: string, cond: boolean): void {
  console.log((cond ? 'PASS' : 'FAIL') + '\t' + name);
  if (!cond) failures++;
}

// AutoBotManager is a strict singleton (private constructor + static instance), so each "fresh" case below
// reuses that one instance with its mutable state reset to a known baseline, rather than constructing a second
// instance. A private-field cast (`as any`) is required to seed `recentLogs` directly: the only other way to
// get log lines into the buffer is through a real spawned child process, which this fixture test must not start.
function freshManager(): any {
  const inst: any = AutoBotManager.getInstance();
  inst.recentLogs = [];
  inst.logScanMark = 0;
  inst.consecutive300Count = 0;
  inst.isManualStopped = false;
  inst.isRunning = false;
  inst.currentProcess = null;
  inst.blockedReason = null;
  inst.nextAllowedAt = null;
  return inst;
}
// Pre-existing, unchanged behavior (runHeartbeatTick's own orphan check, not part of this fix): isRunning=true
// with no currentProcess is treated as a stale/orphaned state and is reset to false on the next tick. A case
// that wants to simulate "the bot is actively running" must give currentProcess a non-null stand-in, or that
// unrelated check — not the new resCode-300 logic — is what flips isRunning, producing a false signal here.
function markRunning(inst: any): void {
  inst.isRunning = true;
  inst.currentProcess = {} as any;
}
function inject(inst: any, lines: string[]): void {
  for (const l of lines) inst.recentLogs.push(l);
}

// Case A: 2 consecutive resCode=300 lines, below the threshold of 3 — must NOT hold.
{
  const inst = freshManager();
  markRunning(inst);
  inject(inst, [
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
  ]);
  inst.runHeartbeatTick(Date.now());
  check('A: 2 consecutive 300s does not hold (isManualStopped)', inst.isManualStopped, false);
  check('A: blockedReason still null', inst.blockedReason, null);
  check('A: isRunning unaffected', inst.isRunning, true);
}

// Case B: a 3rd consecutive resCode=300 line crosses the threshold — must hold persistently.
{
  const inst = freshManager();
  markRunning(inst);
  inject(inst, [
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
  ]);
  inst.runHeartbeatTick(Date.now());
  check('B: 3 consecutive 300s triggers the hold (isManualStopped)', inst.isManualStopped, true);
  check('B: isRunning stopped', inst.isRunning, false);
  check('B: nextAllowedAt stays null (persistent, not a timed cooldown)', inst.nextAllowedAt, null);
  checkTrue('B: blockedReason mentions resCode 300', !!inst.blockedReason && inst.blockedReason.includes('resCode 300'));
  // The message legitimately contains the words "expired session" and "ban" — it names and disclaims both
  // readings ("not confirmed to mean an expired session or an account ban"), so a bare substring match on
  // those words cannot distinguish a disclaimer from a claim. Checking for "not confirmed" is what matters.
  checkTrue('B: blockedReason disclaims (not asserts) a cause', inst.blockedReason!.includes('not confirmed to mean'));
  checkTrue('B: blockedReason says manual resume is required', inst.blockedReason!.includes('/api/bot/start'));
}

// Case C: a dispatch confirmation between two 300s resets the streak — 2+1 must NOT hold.
{
  const inst = freshManager();
  markRunning(inst);
  inject(inst, [
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
    '  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)',
  ]);
  inst.runHeartbeatTick(Date.now());
  inject(inst, ['  SMS Request response → HTTP 200: resCode=200 message=OK']);
  inst.runHeartbeatTick(Date.now());
  inject(inst, ['  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)']);
  inst.runHeartbeatTick(Date.now());
  check('C: streak reset by a dispatch confirmation (consecutive300Count)', inst.consecutive300Count, 1);
  check('C: still not held after the reset', inst.isManualStopped, false);
}

// Case D: once held, further 300 lines (e.g. late-arriving logs) do not re-trigger the stop/log spam.
{
  const inst = freshManager();
  markRunning(inst);
  inject(inst, Array(3).fill('  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)'));
  inst.runHeartbeatTick(Date.now());
  checkTrue('D: held after 3', inst.isManualStopped);
  const logsBefore = inst.recentLogs.length;
  inject(inst, ['  SMS Request response → HTTP 200: resCode=300 message=Upstream Server Rejection (300)']);
  inst.runHeartbeatTick(Date.now());
  check('D: no duplicate [HOLD] log line appended once already held', inst.recentLogs.length, logsBefore + 1 /* only the injected line */);
}

console.log(`RESULT failures=${failures}`);
process.exit(failures > 0 ? 1 : 0);
