import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AutoBotManager } from '../services/AutoBotManager';
import { LotteryScannerService } from '../services/lotteryScanner';
import { LiveSchedulerService } from '../services/liveSchedulerService';

async function runTests() {
  process.env.NODE_ENV = 'test';
  const prevBotPassword = process.env.BOT_PASSWORD;
  delete process.env.BOT_PASSWORD;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigogreedy-v132-bot-test-'));
  const botStatePath = path.join(tmpDir, 'auto_bot_state.json');
  const scannerStatePath = path.join(tmpDir, 'lottery_scanner_state.json');
  const schedulesPath = path.join(tmpDir, 'live_schedules.json');
  const schedulerStatePath = path.join(tmpDir, 'live_scheduler_state.json');

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      throw err;
    }
  };

  console.log('=== V132 BOT SYSTEM VERIFICATION SUITE (ISOLATED NODE_ENV=test) ===');

  try {
    // 1. Source hygiene: zero hardcoded password defaults in Bot components
    await test('1. No hardcoded plaintext password in AutoBotManager, AutoBotSection, or auto-signup-bot.js', () => {
      const legacyNeedle = ['H@', '2025', '-lb'].join('');
      const requiredFiles = [
        path.resolve(__dirname, '../services/AutoBotManager.ts'),
        path.resolve(__dirname, '../../../frontend/src/components/AutoBotSection.tsx')
      ];
      const optionalFiles = [
        path.resolve(__dirname, '../../scripts/auto-signup-bot.js')
      ];
      for (const filePath of requiredFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        assert.strictEqual(
          content.includes(legacyNeedle),
          false,
          `Hardcoded credential found in ${path.basename(filePath)}`
        );
      }
      for (const filePath of optionalFiles) {
        if (fs.existsSync(filePath)) {
          const content = fs.readFileSync(filePath, 'utf8');
          assert.strictEqual(
            content.includes(legacyNeedle),
            false,
            `Hardcoded credential found in ${path.basename(filePath)}`
          );
        }
      }
    });

    // 2. AutoBotManager: fails truthfully when BOT_PASSWORD is missing & never leaks password
    await test('2. AutoBotManager fails truthfully without BOT_PASSWORD and never exposes or persists plaintext password', () => {
      const bot = AutoBotManager.resetInstanceForTest(botStatePath);
      const initialCfg = bot.getConfig();
      assert.strictEqual(initialCfg.password, '', 'getConfig() must never expose plaintext password');
      assert.strictEqual(initialCfg.passwordConfigured, false, 'passwordConfigured should be false when env unset');
      assert.strictEqual(initialCfg.dailyAutoRun, false, 'dailyAutoRun must default to false');

      const startRes = bot.startBot();
      assert.strictEqual(startRes.success, false, 'startBot() must fail truthfully when BOT_PASSWORD is missing');
      assert.ok(startRes.message.includes('BOT_PASSWORD'), 'Error message must mention BOT_PASSWORD');

      const status = bot.getStatus();
      assert.strictEqual(status.isRunning, false);
      assert.ok(status.lastError && status.lastError.includes('BOT_PASSWORD'), 'lastError must be recorded truthfully');
      assert.ok(status.recentLogs.some(l => l.includes('BOT_PASSWORD')), 'recentLogs must record truthful error');

      // Setting password via config must NOT expose it in getConfig() or persist it to disk
      const updatedCfg = bot.updateConfig({ password: 'synthetic-ephemeral-test-secret', targetCount: 10 });
      assert.strictEqual(updatedCfg.password, '', 'getConfig() must mask/omit password even after updateConfig');
      assert.strictEqual(updatedCfg.passwordConfigured, true, 'passwordConfigured should be true after updateConfig');

      const persistedRaw = fs.readFileSync(botStatePath, 'utf8');
      assert.strictEqual(
        persistedRaw.includes('synthetic-ephemeral-test-secret'),
        false,
        'Persisted state file must NEVER contain plaintext password'
      );
      bot.dispose();
    });

    // 3. AutoBotManager: explicit stop state persists across simulated restart
    await test('3. AutoBotManager explicit stop state persists across simulated server restart', () => {
      const bot1 = AutoBotManager.resetInstanceForTest(botStatePath);
      bot1.updateConfig({ dailyAutoRun: true, dailyRunHour: 5, dailyRunMinute: 30 });
      assert.strictEqual(bot1.getStatus().dailyAutoRun, true);
      assert.strictEqual(bot1.getStatus().explicitlyStopped, false);
      assert.ok(bot1.getStatus().nextScheduledRun !== null);

      const stopRes = bot1.stopBot();
      assert.strictEqual(stopRes.success, true);
      const stoppedStatus = bot1.getStatus();
      assert.strictEqual(stoppedStatus.isRunning, false);
      assert.strictEqual(stoppedStatus.explicitlyStopped, true);
      assert.strictEqual(stoppedStatus.dailyAutoRun, false);
      assert.strictEqual(stoppedStatus.nextScheduledRun, null);
      assert.ok(stoppedStatus.lastStoppedAt !== null);

      // Simulate server restart by re-instantiating from persisted state file
      const bot2 = AutoBotManager.resetInstanceForTest(botStatePath);
      const restartedStatus = bot2.getStatus();
      assert.strictEqual(restartedStatus.isRunning, false, 'Restarted bot must not be running');
      assert.strictEqual(restartedStatus.explicitlyStopped, true, 'explicitlyStopped must persist across restart');
      assert.strictEqual(restartedStatus.dailyAutoRun, false, 'dailyAutoRun must remain disabled after restart');
      assert.strictEqual(restartedStatus.nextScheduledRun, null, 'No daily run may be scheduled after explicit stop');
      bot2.dispose();
    });

    // 4. LotteryScannerService: start/stop transitions, cleanup, and boot guard across restart
    await test('4. LotteryScannerService start/stop transitions and startOnBoot respects persisted explicit stop', () => {
      const scanner1 = LotteryScannerService.resetInstanceForTest(scannerStatePath);
      scanner1.start(60000, true);
      let status = scanner1.getStatus();
      assert.strictEqual(status.isRunning, true, 'Scanner should be running after start()');
      assert.strictEqual(status.explicitlyStopped, false);

      scanner1.stop();
      status = scanner1.getStatus();
      assert.strictEqual(status.isRunning, false, 'Scanner must report isRunning=false after stop()');
      assert.strictEqual(status.explicitlyStopped, true, 'Scanner must record explicitlyStopped=true');
      assert.strictEqual(status.status, 'IDLE', 'Scanner status must be IDLE after stop()');
      assert.ok(status.lastStoppedAt !== null);

      // Simulate server restart + boot hook (index.ts calls startOnBoot)
      const scanner2 = LotteryScannerService.resetInstanceForTest(scannerStatePath);
      const booted = scanner2.startOnBoot(60000);
      assert.strictEqual(booted, false, 'startOnBoot() MUST NOT auto-start an explicitly stopped scanner');
      const restartedStatus = scanner2.getStatus();
      assert.strictEqual(restartedStatus.isRunning, false);
      assert.strictEqual(restartedStatus.explicitlyStopped, true);

      // Operator explicitly re-enabling via start() clears stop flag
      scanner2.start(60000, true);
      assert.strictEqual(scanner2.getStatus().isRunning, true);
      assert.strictEqual(scanner2.getStatus().explicitlyStopped, false);
      scanner2.stop();
    });

    // 5. LiveSchedulerService: start/stop transitions, schedule lifecycle & persistent stop across restart
    await test('5. LiveSchedulerService start/stop, schedule lifecycle, and restart persistence', async () => {
      const sched1 = LiveSchedulerService.resetInstanceForTest(schedulesPath, schedulerStatePath);
      const startRes = sched1.startScheduler();
      assert.strictEqual(startRes.success, true);
      assert.strictEqual(startRes.isRunning, true);
      assert.strictEqual(sched1.getStatus().explicitlyStopped, false);

      // Create, pause, resume, cancel a synthetic schedule
      const created = sched1.createSchedule({
        name: 'Synthetic Test Watch',
        broadcasterUid: '999000111',
        targetAccountIds: ['acc_synthetic_1'],
        activity: 'WATCH_ONLY',
        startDate: '2099-01-01',
        startTime: '10:00',
        stopTime: '11:00',
        recurring: 'ONCE'
      });
      assert.strictEqual(created.status, 'SCHEDULED');

      const paused = sched1.pauseSchedule(created.id);
      assert.strictEqual(paused?.status, 'PAUSED');

      const resumed = sched1.resumeSchedule(created.id);
      assert.strictEqual(resumed?.status, 'SCHEDULED');

      const cancelled = await sched1.cancelSchedule(created.id);
      assert.strictEqual(cancelled?.status, 'CANCELLED');
      assert.ok((cancelled?.logs.length || 0) >= 4, 'Truthful schedule activity log history must be recorded');

      // Stop scheduler globally and verify persistence across restart
      const stopRes = sched1.stopScheduler();
      assert.strictEqual(stopRes.success, true);
      assert.strictEqual(stopRes.isRunning, false);
      assert.strictEqual(stopRes.explicitlyStopped, true);

      const sched2 = LiveSchedulerService.resetInstanceForTest(schedulesPath, schedulerStatePath);
      const restartedStatus = sched2.getStatus();
      assert.strictEqual(restartedStatus.isRunning, false, 'Scheduler must not auto-start after explicit stop');
      assert.strictEqual(restartedStatus.explicitlyStopped, true);
      assert.strictEqual(restartedStatus.enabled, false);
      assert.strictEqual(sched2.getSchedule(created.id)?.status, 'CANCELLED', 'Schedule state must persist across restart');
      sched2.dispose();
    });

    console.log(`\nALL ${passed} V132 BOT SYSTEM VERIFICATION TESTS PASSED!`);
  } finally {
    if (prevBotPassword !== undefined) {
      process.env.BOT_PASSWORD = prevBotPassword;
    } else {
      delete process.env.BOT_PASSWORD;
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('V132 Bot System Verification FAILED:', err);
    process.exit(1);
  });
