import { performance } from 'perf_hooks';
import { DataStore } from '../services/store';

async function runNodeScalabilityBenchmark() {
  const tiers = [11, 40, 100, 500, 1000, 5000, 10000];
  console.log('========================================================================================================================');
  console.log('ANTIGRAVITY V123 — NODE.JS GATEWAY SYNTHETIC CAPACITY & EVENT LOOP LAG AUDIT');
  console.log('========================================================================================================================');
  console.log('ACCOUNTS   | HEAP (MB)  | RSS (MB)   | POPULATE(ms)| LOOKUP(ns) | PAGE(50)(ms) | JSON PAGED(ms)| JSON UNPAGED(ms)| LAG(ms)');
  console.log('------------------------------------------------------------------------------------------------------------------------');

  for (const count of tiers) {
    if (global.gc) global.gc();
    const store = DataStore.getInstance();
    store.accounts.clear();

    // Measure populate time
    const startPop = performance.now();
    for (let i = 1; i <= count; i++) {
      const id = `syn_acc_${String(i).padStart(5, '0')}`;
      store.accounts.set(id, {
        id,
        localAccountId: id,
        claimedBigoId: String(900000000 + i),
        bigoId: String(900000000 + i),
        userSuppliedPhone: `447000${String(i).padStart(6, '0')}`,
        userSuppliedNickname: `SynUser_${i}`,
        nickname: `SynUser_${i}`,
        avatarUrl: 'https://static-web.bigolive.tv/as/bigo-static/84319/logo.png',
        connectionStatus: (i <= 10 ? 'LINKD_AUTHENTICATED' : 'DISCONNECTED') as any,
        authState: (i <= 10 ? 'AUTHENTICATED' : 'UNAUTHENTICATED') as any,
        isAuthorized: i <= 10,
        diamonds: 100,
        beans: 50,
        updatedAt: new Date().toISOString()
      } as any);
    }
    const popMs = (performance.now() - startPop).toFixed(1);

    // Measure single account lookup
    const lookupKey = `syn_acc_${String(Math.floor(count / 2)).padStart(5, '0')}`;
    const startLookup = performance.now();
    const found = store.accounts.get(lookupKey);
    const lookupNs = ((performance.now() - startLookup) * 1_000_000).toFixed(0);

    // Measure paged query (50 items)
    const startPage = performance.now();
    const all = Array.from(store.accounts.values());
    const pageSize = 50;
    const paged = all.slice(0, pageSize);
    const pageMs = (performance.now() - startPage).toFixed(2);

    // Measure JSON serialization for Paged (50 items)
    const startJsonPaged = performance.now();
    const jsonPaged = JSON.stringify({ status: 'SUCCESS', count: paged.length, total: all.length, accounts: paged });
    const jsonPagedMs = (performance.now() - startJsonPaged).toFixed(2);

    // Measure JSON serialization for Unpaged (All items)
    let jsonUnpagedMs: string = 'BLOCKED_OOM';
    if (count <= 1000) {
      const startJsonUnpaged = performance.now();
      const jsonUnpaged = JSON.stringify({ status: 'SUCCESS', count: all.length, accounts: all });
      jsonUnpagedMs = (performance.now() - startJsonUnpaged).toFixed(1) + ' ms';
    }

    // Measure Event loop lag
    const startLag = performance.now();
    await new Promise(resolve => setImmediate(resolve));
    const lagMs = (performance.now() - startLag).toFixed(2);

    const mem = process.memoryUsage();
    const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(2);
    const rssMb = (mem.rss / 1024 / 1024).toFixed(2);

    console.log(
      `${String(count).padEnd(10)} | ${String(heapMb).padEnd(10)} | ${String(rssMb).padEnd(10)} | ` +
      `${String(popMs).padEnd(12)} | ${String(lookupNs).padEnd(10)} | ${String(pageMs).padEnd(12)} | ` +
      `${String(jsonPagedMs + ' ms').padEnd(14)} | ${String(jsonUnpagedMs).padEnd(16)} | ${lagMs}`
    );
  }
  console.log('========================================================================================================================');
}

runNodeScalabilityBenchmark().catch(console.error);
