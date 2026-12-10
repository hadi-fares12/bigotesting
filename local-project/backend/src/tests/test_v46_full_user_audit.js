async function runAudit() {
  const fetch = globalThis.fetch;
  console.log("================================================================================");
  console.log("  BIGO LIVE V46 — FULL ACCOUNT (70097279), LOTTERY & GREEDY VERIFICATION AUDIT  ");
  console.log("================================================================================");

  // 1. Check Accounts List
  console.log("\n[1] Querying GET /api/accounts...");
  let res = await fetch("http://localhost:3001/api/accounts");
  let accData = await res.json();
  const acc = accData.accounts ? accData.accounts.find(a => a.bigoId === "519501595" || a.id.includes("7279")) : null;
  console.log("Account 70097279 Audit:", JSON.stringify({
    found: Boolean(acc),
    id: acc?.id,
    serverVerifiedBigoId: acc?.serverVerifiedBigoId,
    displayName: acc?.displayName,
    connectionStatus: acc?.connectionStatus,
    authState: acc?.authState,
    isAuthorized: acc?.isAuthorized,
    isSessionValid: acc?.isSessionValid,
    sessionExpiresAt: acc?.sessionExpiresAt,
    sessionExpiresReadable: acc?.sessionExpiresAt ? new Date(acc.sessionExpiresAt).toISOString() : null,
    beans: acc?.beans,
    diamonds: acc?.diamonds,
    assignedGatewayCount: acc?.assignedGatewayCount,
    lbsAuthenticated: acc?.lbsAuthenticated,
    linkdAuthenticated: acc?.linkdAuthenticated,
    lotteryDirectoryAuthorized: acc?.lotteryDirectoryAuthorized,
    participationAuthorized: acc?.participationAuthorized
  }, null, 2));

  // 2. Refresh Account Sessions
  console.log("\n[2] Testing POST /api/accounts/refresh...");
  res = await fetch("http://localhost:3001/api/accounts/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });
  let refData = await res.json();
  console.log("Refresh Result:", JSON.stringify({
    status: refData.status,
    refreshedInStore: refData.refreshedInStore,
    refreshedAccount: refData.accounts && refData.accounts[0] ? {
      bigoId: refData.accounts[0].bigoId,
      isAuthorized: refData.accounts[0].isAuthorized,
      isSessionValid: refData.accounts[0].isSessionValid,
      sessionExpiresAt: refData.accounts[0].sessionExpiresAt
    } : null
  }, null, 2));

  // 3. Check Fan Lottery Directory & Coverage
  console.log("\n[3] Testing GET /api/lottery/directory...");
  res = await fetch("http://localhost:3001/api/lottery/directory");
  let lotData = await res.json();
  console.log("Lottery Directory Provenance:", JSON.stringify({
    status: lotData.status,
    count: lotData.count,
    directoryLifecycleStatus: lotData.directoryLifecycleStatus,
    directoryStatus: lotData.data?.directoryStatus,
    provenance: {
      totalDiscoveredRooms: lotData.data?.provenance?.totalDiscoveredRooms,
      monitoringScopeRooms: lotData.data?.provenance?.monitoringScopeRooms,
      roomsActuallyMonitored: lotData.data?.provenance?.roomsActuallyMonitored,
      watchlistedRoomsCount: lotData.data?.provenance?.watchlistedRoomsCount,
      eventsCurrentlyActive: lotData.data?.provenance?.eventsCurrentlyActive,
      dataSourceClassification: lotData.data?.provenance?.dataSourceClassification
    }
  }, null, 2));

  // 4. Check My Lottery Watchlist
  console.log("\n[4] Testing GET /api/lottery/watchlist...");
  res = await fetch("http://localhost:3001/api/lottery/watchlist");
  let wlData = await res.json();
  console.log("Watchlist Result:", JSON.stringify({
    count: wlData.count,
    activeMonitoringCount: wlData.activeMonitoringCount,
    watchlist: wlData.watchlist
  }, null, 2));

  // 5. Check Greedy Game H5 Configuration
  console.log("\n[5] Testing GET /api/greedy-game/h5-config...");
  res = await fetch("http://localhost:3001/api/greedy-game/h5-config");
  let greedyCfg = await res.json();
  console.log("Greedy H5 Config:", JSON.stringify({
    status: greedyCfg.status,
    displayName: greedyCfg.data?.gameIdentity?.displayName,
    activityId: greedyCfg.data?.gameIdentity?.activityId,
    linkUrl: greedyCfg.data?.entranceInfoV6?.linkUrl,
    deepLink: greedyCfg.data?.entranceInfoV6?.deepLink,
    choicesCount: greedyCfg.data?.publishedChoices?.length
  }, null, 2));

  // 6. Check Greedy Launch URL for Authenticated Account
  console.log("\n[6] Testing POST /api/greedy-game/launch-url...");
  res = await fetch("http://localhost:3001/api/greedy-game/launch-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bigoId: "519501595" })
  });
  let greedyLaunch = await res.json();
  console.log("Greedy Launch URL:", JSON.stringify({
    status: greedyLaunch.status,
    data: greedyLaunch.data
  }, null, 2));

  // 7. Check Java Statistical Greedy Engine
  console.log("\n[7] Testing POST /api/java/greedy/analytics...");
  res = await fetch("http://localhost:3001/api/java/greedy/analytics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      history: [1, 2, 1, 3, 5, 2, 1, 4, 1, 6]
    })
  });
  let javaGreedy = await res.json();
  console.log("Java Statistical Analytics Result:", JSON.stringify({
    sampleRounds: javaGreedy.sampleRounds,
    recommendation: javaGreedy.recommendation,
    choicesSample: javaGreedy.choices && javaGreedy.choices.slice(0, 3)
  }, null, 2));

  console.log("\n================================================================================");
  console.log("  ALL ENDPOINTS TESTED & SYSTEM AUDIT COMPLETED  ");
  console.log("================================================================================");
}

runAudit().catch(err => {
  console.error("Audit failed:", err);
  process.exit(1);
});
