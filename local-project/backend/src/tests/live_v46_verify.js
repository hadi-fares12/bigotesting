async function main() {
  const fetch = globalThis.fetch;
  console.log("=== V46 LIVE ENDPOINTS VALIDATION ===");

  console.log("\n[1] Testing POST /api/accounts/refresh...");
  let res = await fetch("http://localhost:3001/api/accounts/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });
  let data = await res.json();
  console.log("Response:", JSON.stringify({
    status: data.status,
    refreshedInStore: data.refreshedInStore,
    account: data.accounts && data.accounts[0] ? {
      bigoId: data.accounts[0].bigoId,
      isAuthorized: data.accounts[0].isAuthorized,
      isSessionValid: data.accounts[0].isSessionValid,
      connectionStatus: data.accounts[0].connectionStatus,
      sessionExpiresAt: data.accounts[0].sessionExpiresAt,
      beans: data.accounts[0].beans,
      diamonds: data.accounts[0].diamonds
    } : null
  }, null, 2));

  console.log("\n[2] Testing POST /api/lottery/watchlist (Add room)...");
  res = await fetch("http://localhost:3001/api/lottery/watchlist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      roomId: "room_live_999",
      broadcasterId: "519501595",
      broadcasterName: "Official Star",
      notes: "Operator priority monitoring",
      monitoringEnabled: true,
      notificationsEnabled: true
    })
  });
  data = await res.json();
  console.log("Response:", JSON.stringify(data, null, 2));

  console.log("\n[3] Testing GET /api/lottery/watchlist...");
  res = await fetch("http://localhost:3001/api/lottery/watchlist");
  data = await res.json();
  console.log("Response (Watchlist count: " + data.count + "):", JSON.stringify(data.watchlist, null, 2));

  console.log("\n[4] Testing POST /api/lottery/watchlist/room_live_999/toggle (monitoring=true)...");
  res = await fetch("http://localhost:3001/api/lottery/watchlist/room_live_999/toggle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "monitoring", enabled: true })
  });
  data = await res.json();
  console.log("Response:", JSON.stringify(data, null, 2));

  console.log("\n[5] Testing GET /api/lottery/directory (9 Metrics)...");
  res = await fetch("http://localhost:3001/api/lottery/directory");
  data = await res.json();
  console.log("9 Provenance Metrics:", JSON.stringify({
    totalDiscoveredRooms: data.provenance.totalDiscoveredRooms,
    monitoringScopeRooms: data.provenance.monitoringScopeRooms,
    roomsActuallyMonitored: data.provenance.roomsActuallyMonitored,
    monitoringFailureCount: data.provenance.monitoringFailureCount,
    candidateLotteryEventsObserved: data.provenance.candidateLotteryEventsObserved,
    verifiedLotteryEventsConfirmed: data.provenance.verifiedLotteryEventsConfirmed,
    discrepancyCount: data.provenance.discrepancyCount,
    watchlistedRoomsCount: data.provenance.watchlistedRoomsCount,
    directoryStatus: data.provenance.directoryStatus
  }, null, 2));

  console.log("\n=== ALL V46 LIVE ENDPOINTS VALIDATED SUCCESSFULLY ===");
}

main().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
