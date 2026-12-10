/**
 * GREEDY ROUND ENGINE REMOVAL — REGRESSION SUITE
 *
 * Context: `backend/src/services/greedyRoundEngine.ts` contained a dormant `GreedyRoundEngine`
 * class whose `settleRound()` picked a winner via `Math.random()`, directly credited real
 * managed accounts' diamond/bean balances based on that fake outcome, and reported the result
 * to the Java provenance tracker tagged `fromUpstreamAuthorized: true`. It was confirmed
 * UNREACHABLE in live code: `.start()` was only ever called from
 * `backend/src/index.ts.bak_relogin` (not the live `index.ts`), and `.registerBet()` was only
 * ever called from `.bak_*` copies of `routes/api.ts` (not the live `api.ts`). The only live
 * call site was the read-only `GET /api/greedy-game/settlement` route, which called
 * `.getState()` on it.
 *
 * Because the ONLY live reference was that read-only `.getState()` path, the entire
 * `GreedyRoundEngine` class and its file were deleted outright (not isolated/no-op'd), and the
 * route handler was replaced with a static, honest, permanently-empty response in the same
 * shape the old (never-populated) engine state had.
 *
 * This suite verifies:
 * 1. `GET /api/greedy-game/settlement` still returns `success: true` and the expected static/
 *    empty shape (so existing frontend code reading this endpoint does not break).
 * 2. No file under `backend/src` (excluding `.bak_*` backups and this test file itself) still
 *    imports, constructs, or otherwise references the deleted `GreedyRoundEngine` class as a
 *    live code reference (grep-based; comments referencing the class name by way of
 *    explanation are tolerated, only `import ... GreedyRoundEngine` / `GreedyRoundEngine.`
 *    usages are treated as live references).
 * 3. The deleted service file itself no longer exists on disk.
 *
 * Run: $env:NODE_ENV='test'; npx ts-node src/tests/greedyRoundEngineRemoval.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import apiRouter from '../routes/api';

let server: http.Server;
let baseUrl = '';

async function httpJson(routePath: string): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${routePath}`);
  const data = await res.json();
  return { status: res.status, data };
}

describe('Greedy Round Engine Removal', () => {
  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    setTimeout(() => process.exit(0), 150);
  });

  it('1. the deleted greedyRoundEngine.ts service file no longer exists on disk', () => {
    const deletedPath = path.resolve(__dirname, '../services/greedyRoundEngine.ts');
    assert.strictEqual(fs.existsSync(deletedPath), false, `${deletedPath} should have been deleted`);
  });

  it('2. GET /greedy-game/settlement returns success:true with the expected static/empty shape', async () => {
    const { status, data } = await httpJson('/greedy-game/settlement');
    assert.strictEqual(status, 200);
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.currentRoundId, null);
    assert.strictEqual(data.roundSecondsLeft, 0);
    assert.strictEqual(data.activeBetsCount, 0);
    assert.deepStrictEqual(data.activeBets, []);
    assert.strictEqual(data.latestSettlement, null);
    assert.deepStrictEqual(data.settlementHistory, []);
  });

  it('3. POST /greedy-game/bet still refuses honestly and never claims a bet was registered', async () => {
    const res = await fetch(`${baseUrl}/greedy-game/bet`, { method: 'POST' });
    const data = await res.json();
    assert.strictEqual(res.status, 501);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.status, 'NOT_CONNECTED_TO_BIGO');
  });

  it('4. no live (non-.bak) file under backend/src imports or references the GreedyRoundEngine class as code', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const offenders: string[] = [];
    const selfFile = path.resolve(__filename);

    // Patterns that indicate an actual code reference (import, construction, static access),
    // as opposed to a prose comment that merely names the deleted class for explanatory
    // purposes (which is fine and expected in routes/api.ts and this test file).
    const liveReferencePattern = /\bimport\s*\{[^}]*GreedyRoundEngine[^}]*\}\s*from|GreedyRoundEngine\.(getInstance|TARGETS)\b|new\s+GreedyRoundEngine\b/;

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules') continue;
          walk(full);
        } else if (entry.isFile() && /\.(ts|js)$/.test(entry.name) && !entry.name.includes('.bak')) {
          if (path.resolve(full) === selfFile) continue;
          const content = fs.readFileSync(full, 'utf8');
          if (liveReferencePattern.test(content)) {
            offenders.push(full);
          }
        }
      }
    }

    walk(srcRoot);
    assert.deepStrictEqual(
      offenders,
      [],
      `Found live code references to the deleted GreedyRoundEngine class in: ${offenders.join(', ')}`
    );
  });
});
