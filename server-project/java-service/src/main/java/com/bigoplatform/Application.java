package com.bigoplatform;

import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.api.*;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpServer;

import java.net.InetSocketAddress;
import java.util.concurrent.Executors;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Main entrypoint for BIGO Standalone Java Microservice (Java 21).
 * Provides low-latency, zero-emulator protocol handling,
 * state machine coordination, and statistical analytics.
 */
public class Application {
    private static final Logger logger = Logger.getLogger(Application.class.getName());

    public static void main(String[] args) {
        System.setProperty("sun.net.httpserver.drainAmount", "0");

        // High-performance non-blocking asynchronous log handler for Java 21 virtual threads
        // Completely prevents ConsoleHandler ReentrantLock contention between virtual threads and HTTP dispatcher
        Logger rootLogger = Logger.getLogger("");
        for (java.util.logging.Handler h : rootLogger.getHandlers()) {
            rootLogger.removeHandler(h);
        }
        java.util.concurrent.BlockingQueue<java.util.logging.LogRecord> logQueue = new java.util.concurrent.LinkedBlockingQueue<>(10000);
        java.util.logging.SimpleFormatter formatter = new java.util.logging.SimpleFormatter();
        Thread logWorker = new Thread(() -> {
            while (true) {
                try {
                    java.util.logging.LogRecord record = logQueue.take();
                    System.out.print(formatter.format(record));
                } catch (InterruptedException ignored) {
                    break;
                } catch (Exception ignored) {}
            }
        }, "AsyncLogWorker");
        logWorker.setDaemon(true);
        logWorker.start();

        rootLogger.addHandler(new java.util.logging.Handler() {
            @Override
            public void publish(java.util.logging.LogRecord record) {
                if (record != null) {
                    logQueue.offer(record);
                }
            }
            @Override
            public void flush() {}
            @Override
            public void close() throws SecurityException {}
        });

        // Global uncaught exception handler: prevent any virtual thread or background task from crashing JVM
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            logger.log(Level.WARNING, "Uncaught exception in thread " + t.getName() + ": " + e.getMessage(), e);
        });

        try {
            logger.info("Initializing BIGO Java Microservice (Java 21)...");

            AppConfig config = new AppConfig();
            AuthInterceptor authInterceptor = new AuthInterceptor(config);
            LotteryService lotteryService = new LotteryService();
            AccountCoordinator coordinator = new AccountCoordinator(config.getMaxConcurrent());
            com.bigoplatform.security.UnidbgBridgeClient unidbgClient = new com.bigoplatform.security.UnidbgBridgeClient(config.getUnidbgBridgeUrl());

            com.bigoplatform.accounts.AccountCredentialsVault credentialsVault = new com.bigoplatform.accounts.AccountCredentialsVault();
            com.bigoplatform.accounts.AccountSessionManager sessionManager = new com.bigoplatform.accounts.AccountSessionManager();
            com.bigoplatform.accounts.AuthenticationDiagnostics authDiagnostics = new com.bigoplatform.accounts.AuthenticationDiagnostics();
            com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService = new com.bigoplatform.accounts.MobileAuthenticationService(
                    credentialsVault, sessionManager, authDiagnostics, coordinator, unidbgClient, new com.bigoplatform.accounts.MobileLinkdClient(unidbgClient), lotteryService
            );

            // Prepare dynamic Fan Group Lottery service for active room discovery
            coordinator.setMobileAuthService(mobileAuthService);
            lotteryService.setAccountCoordinator(coordinator);
            lotteryService.setMobileAuthService(mobileAuthService);
            lotteryService.setDirectoryState(com.bigoplatform.lottery.DirectoryLifecycleState.DIRECTORY_UNVERIFIED);

            // Provider-safety state (directory circuit, account restrictions, operator emergency pause) persisted in
            // data/provider_safety_state.json. MobileAuthenticationService has already restored the circuit and the
            // restrictions from it; the emergency pause is re-applied below, before the auto-participate scheduler starts.
            com.bigoplatform.safety.ProviderSafetyStateStore providerSafetyStore = mobileAuthService.getProviderSafetyStateStore();
            logger.info("[Application] Provider safety state: " + providerSafetyStore.snapshot());

            // Prime directory state strictly based on genuine account authorization (Zero fabricated empty responses)
            boolean hasLinkdAuth = false;
            for (com.bigoplatform.accounts.AccountContext ctx : coordinator.getAllAccounts()) {
                if (ctx.isLinkdAuthenticated()) {
                    hasLinkdAuth = true;
                    break;
                }
            }
            if (hasLinkdAuth) {
                lotteryService.setDirectoryState(com.bigoplatform.lottery.DirectoryLifecycleState.DIRECTORY_UNVERIFIED);
            } else {
                lotteryService.setDirectoryState(com.bigoplatform.lottery.DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED);
            }

            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", config.getPort()), 1024);

            AccountHandler accountHandler = new AccountHandler(authInterceptor, coordinator, mobileAuthService);
            LotteryMatrixHandler matrixHandler = new LotteryMatrixHandler(authInterceptor, lotteryService, coordinator);
            com.bigoplatform.lottery.LotteryToolsViewModelService lotteryViewModelService =
                    new com.bigoplatform.lottery.LotteryToolsViewModelService(lotteryService, coordinator);
            com.bigoplatform.greedy.GreedyGamePortService greedyGamePortService =
                    new com.bigoplatform.greedy.GreedyGamePortService(coordinator);
            mobileAuthService.setLotteryViewModelService(lotteryViewModelService);
            mobileAuthService.setGreedyGamePortService(greedyGamePortService);
            AndroidPortViewModelHandler androidPortHandler = new AndroidPortViewModelHandler(
                    authInterceptor, coordinator, lotteryViewModelService, greedyGamePortService, unidbgClient
            );

            // Startup Linkd directory initialization using an existing cached LBS session token.
            // Strict Anti-Relogin Policy: Under NO circumstance will the system auto-reconnect or auto-relogin accounts whose session has ended.
            Thread.ofVirtual().start(() -> {
                try {
                    Thread.sleep(1000L);
                    for (com.bigoplatform.accounts.AccountContext ctx : coordinator.getAllAccounts()) {
                        String accId = ctx.getLocalAccountId();
                        if (mobileAuthService.hasCachedLbsSession(accId)) {
                            logger.info("[Application] Initializing Linkd directory using cached LBS session for: " + accId);
                            // Release 5: automated (forceManual=false), so it honours the operator emergency pause,
                            // the 6h directory circuit and the refresh backoff. Before, forceManual=true bypassed all three.
                            mobileAuthService.refreshLiveDirectoryFromLinkd(false);
                            break; // Single directory refresh is sufficient
                        }
                    }
                } catch (Exception autoEx) {
                    logger.warning("[Application] Startup Linkd directory check notice: " + autoEx.getMessage());
                }
            });

            // V60 Scheduled Automatic Fan Lottery Directory Refresh (60s, with bounded backoff)
            java.util.concurrent.ScheduledExecutorService autoRefreshScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "bigo-v60-lottery-auto-refresh");
                t.setDaemon(true);
                return t;
            });
            autoRefreshScheduler.scheduleWithFixedDelay(() -> {
                try {
                    mobileAuthService.refreshLiveDirectoryFromLinkd(false);
                } catch (Exception ex) {
                    logger.warning("[Application] Scheduled auto-refresh tick error: " + ex.getMessage());
                }
            }, 10L, 45L, java.util.concurrent.TimeUnit.SECONDS);

            // V124: Scheduled Automatic Fan Lottery Participation Sweep
            // Gated strictly by isAutoParticipateEnabled() and !isEmergencyPaused()
            java.util.concurrent.ScheduledExecutorService autoParticipateScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "bigo-v122-lottery-auto-participate");
                t.setDaemon(true);
                return t;
            });
            // The persisted operator emergency pause is restored first, then the scheduler starts.
            com.bigoplatform.safety.ProviderSafetyStartup.restoreThenScheduleAutoParticipate(providerSafetyStore, lotteryService, autoParticipateScheduler, () -> {
                try {
                    if (lotteryService.isEmergencyPaused() || !lotteryService.isAutoParticipateEnabled()) {
                        return; // Default safe idle: operator activation required
                    }
                    int confirmed = lotteryService.autoParticipateAllEligible(mobileAuthService, coordinator);
                    if (confirmed > 0) {
                        logger.info("[Application] Participation sweep confirmed " + confirmed + " draw entries.");
                    }
                } catch (Exception ex) {
                    logger.warning("[Application] Scheduled auto-participate tick error: " + ex.getMessage());
                }
            }, 5L, 15L, java.util.concurrent.TimeUnit.SECONDS);

            LotteryDirectoryHandler directoryHandler = new LotteryDirectoryHandler(
                    authInterceptor, lotteryService, unidbgClient, mobileAuthService, coordinator
            );
            directoryHandler.setProviderSafetyStateStore(providerSafetyStore);

            // Register Internal REST Routes
            server.createContext("/internal/app/state", androidPortHandler);
            server.createContext("/internal/lottery/viewmodel", androidPortHandler);
            server.createContext("/internal/greedy/state", androidPortHandler);
            server.createContext("/internal/health", new HealthHandler(authInterceptor, config, coordinator));
            server.createContext("/internal/accounts", accountHandler);
            server.createContext("/internal/accounts/clean-invalid", accountHandler);
            server.createContext("/internal/accounts/sync", accountHandler);
            server.createContext("/internal/accounts/mobile-login", accountHandler);
            server.createContext("/internal/accounts/sms-request", accountHandler);
            server.createContext("/internal/accounts/sms-heal-queue", accountHandler);
            server.createContext("/internal/accounts/forgot-password", accountHandler); // V119: Dedicated forgot-password OTP route (businessType=9)
            server.createContext("/internal/accounts/sms-login", accountHandler);
            server.createContext("/internal/accounts/google-login", accountHandler);
            server.createContext("/internal/accounts/social-login", accountHandler);
            server.createContext("/internal/accounts/verify", accountHandler);
            server.createContext("/internal/accounts/reconnect", accountHandler);
            server.createContext("/internal/accounts/wallet", accountHandler);
            server.createContext("/internal/accounts/paypwd-status", accountHandler);
            server.createContext("/internal/accounts/wallet-history", accountHandler);
            server.createContext("/internal/accounts/profile", accountHandler);
            server.createContext("/internal/accounts/profile-update", accountHandler);
            server.createContext("/internal/accounts/disconnect", accountHandler);
            server.createContext("/internal/accounts/diagnostics", accountHandler);
            server.createContext("/internal/accounts/vault-summary", accountHandler);
            server.createContext("/internal/accounts/sessions", accountHandler);
            server.createContext("/internal/accounts/control-center", accountHandler);
            server.createContext("/internal/accounts/refresh", accountHandler);
            server.createContext("/internal/accounts/providers", accountHandler);
            server.createContext("/internal/accounts/error-catalog", accountHandler);
            server.createContext("/internal/accounts/switch", accountHandler);
            server.createContext("/internal/accounts/sign-out", accountHandler);
            server.createContext("/internal/auth/initiate", accountHandler);
            server.createContext("/internal/auth/callback", accountHandler);
            server.createContext("/internal/auth/status", accountHandler);
            server.createContext("/internal/auth/bind", accountHandler);
            server.createContext("/internal/auth/sign-out", accountHandler);
            server.createContext("/internal/unidbg/status", new UnidbgStatusHandler(authInterceptor, unidbgClient));
            server.createContext("/internal/lottery/capabilities", new LotteryCapabilitiesHandler(authInterceptor));
            server.createContext("/internal/lottery/decode", new LotteryDecodeHandler(authInterceptor, lotteryService));
            server.createContext("/internal/lottery/eligibility/evaluate", new EligibilityHandler(authInterceptor, lotteryService, coordinator));
            server.createContext("/internal/lottery/matrix", matrixHandler);
            server.createContext("/internal/lottery/coordinate", matrixHandler);
            server.createContext("/internal/lottery/tasks", matrixHandler);
            server.createContext("/internal/lottery/task/advance", matrixHandler);
            server.createContext("/internal/lottery/task/reconcile", matrixHandler);
            server.createContext("/internal/lottery/prize/notify", matrixHandler);
            server.createContext("/internal/lottery/participate", new LotteryParticipateHandler(authInterceptor, coordinator, lotteryService, mobileAuthService));
            server.createContext("/internal/lottery/directory", directoryHandler);
            server.createContext("/internal/lottery/refresh", directoryHandler);
            server.createContext("/internal/lottery/auto-refresh", directoryHandler);
            server.createContext("/internal/lottery/notifications", directoryHandler);
            server.createContext("/internal/lottery/room-entry", directoryHandler);
            server.createContext("/internal/lottery/in-room", directoryHandler);
            server.createContext("/internal/lottery/condition-action", directoryHandler); // V62
            server.createContext("/internal/lottery/session-status", directoryHandler); // V62
            server.createContext("/internal/lottery/finish-condition", directoryHandler); // V63
            server.createContext("/internal/lottery/auto-participate-eligible", directoryHandler); // V72
            server.createContext("/internal/lottery/auto-participate-job", directoryHandler); // V109
            server.createContext("/internal/lottery/emergency-pause", directoryHandler); // V124
            server.createContext("/internal/lottery/safety-status", directoryHandler); // V124
            server.createContext("/internal/lottery/room-presence", directoryHandler); // V70
            server.createContext("/internal/lottery/claim-reward", directoryHandler); // V70
            server.createContext("/internal/lottery/participation-monitor", directoryHandler); // V71
            server.createContext("/internal/lottery/probe-anchors", new LotteryProberHandler(authInterceptor, lotteryService));
            LotteryWatchlistHandler watchlistHandler = new LotteryWatchlistHandler(authInterceptor, lotteryService);
            server.createContext("/internal/lottery/watchlist", watchlistHandler);
            server.createContext("/internal/lottery/watchlist/toggle", watchlistHandler);
            server.createContext("/internal/lottery/manual-review", watchlistHandler);
            server.createContext("/internal/greedy/capabilities", new GreedyCapabilitiesHandler(authInterceptor));
            server.createContext("/internal/greedy/decode", new GreedyDecodeHandler(authInterceptor));
            server.createContext("/internal/greedy/analytics", new GreedyAnalyticsHandler(authInterceptor));

            // V65: My Lotteries — per-account participation history with event enrichment
            MyLotteriesHandler myLotteriesHandler = new MyLotteriesHandler(authInterceptor, lotteryService);
            server.createContext("/internal/my-lotteries", myLotteriesHandler);

            // V73: All-Account Live Room Manager & Live Room Chat Service
            com.bigoplatform.room.LiveRoomManagerService liveRoomManagerService =
                    new com.bigoplatform.room.LiveRoomManagerService(coordinator, lotteryService, mobileAuthService);
            accountHandler.setLiveRoomManagerService(liveRoomManagerService);
            LiveRoomManagerHandler liveRoomHandler = new LiveRoomManagerHandler(authInterceptor, liveRoomManagerService);
            server.createContext("/internal/room-manager", liveRoomHandler);

            // Restart recovery + supervised reconnect of operator-requested room monitoring.
            // Only monitoring that BIGO admitted is stored; provider verdicts (kick/436/527/535) are never retried;
            // transient failures back off (1 min doubling to 30 min, 8 attempts max); at most 12 reconnects per 30s tick,
            // 4 concurrent. Disable with BIGO_MONITOR_RECOVERY=off.
            com.bigoplatform.room.RoomMonitoringRecovery monitoringRecovery =
                    new com.bigoplatform.room.RoomMonitoringRecovery(new java.io.File("data", "room_monitoring_state.json"));
            monitoringRecovery.load();
            liveRoomManagerService.setMonitoringRecovery(monitoringRecovery);
            if (!"off".equalsIgnoreCase(System.getenv("BIGO_MONITOR_RECOVERY"))) {
                java.util.concurrent.ScheduledExecutorService monitoringSupervisor = Executors.newSingleThreadScheduledExecutor(r -> {
                    Thread t = new Thread(r, "room-monitoring-supervisor");
                    t.setDaemon(true);
                    return t;
                });
                monitoringSupervisor.scheduleWithFixedDelay(() -> {
                    try {
                        liveRoomManagerService.superviseMonitoring();
                    } catch (Throwable t) {
                        logger.warning("[MonitoringSupervisor] tick failed: " + t);
                    }
                }, 90L, 30L, java.util.concurrent.TimeUnit.SECONDS);
            } else {
                logger.warning("[MonitoringSupervisor] BIGO_MONITOR_RECOVERY=off - monitoring will not be restored after restart");
            }
            server.createContext("/internal/session-status",
                    new com.bigoplatform.api.SessionStatusHandler(authInterceptor, coordinator, mobileAuthService, liveRoomManagerService));

            // V108: Authentic BIGO Family Clan Service (Linkd TCP RPC URIs 676847, 231919, 469743, 469231)
            com.bigoplatform.family.FamilyService familyService = new com.bigoplatform.family.FamilyService(coordinator, mobileAuthService);
            FamilyHandler familyHandler = new FamilyHandler(authInterceptor, familyService);
            server.createContext("/internal/family", familyHandler);
            server.createContext("/internal/family/search", familyHandler);
            server.createContext("/internal/family/ranks", familyHandler);
            server.createContext("/internal/family/details", familyHandler);
            server.createContext("/internal/family/members", familyHandler);
            server.createContext("/internal/family/my-status", familyHandler);

            // Genuine Gift Catalogue Linkd Path (PCS_GetGiftListV10Req 289261 -> PCS_GetGiftInfoReq 324333)
            server.createContext("/internal/gifts/catalog", new GiftCatalogHandler(authInterceptor, mobileAuthService));

            // Virtual-thread-per-task executor for internal HTTP REST API so slow upstream socket calls never starve /internal/health or /internal/accounts
            server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());

            server.start();

            logger.info("=============================================================");
            logger.info(" BIGO Java Microservice running on http://127.0.0.1:" + config.getPort());
            logger.info(" Java Version: " + System.getProperty("java.version") + " (" + System.getProperty("java.vendor") + ")");
            logger.info(" Concurrency Limit: " + config.getMaxConcurrent() + " concurrent account tasks");
            logger.info(" Production Mode: NO Android emulator, NO ADB, NO Frida");
            logger.info("=============================================================");

            // Graceful shutdown
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                logger.info("Shutting down Java Microservice gracefully...");
                try {
                    credentialsVault.persistToDisk();
                    coordinator.persistAccounts();
                } catch (Exception ignored) {}
                try {
                    mobileAuthService.getLinkdClient().closeAllRoomSessions(20_000L);
                } catch (Exception ignored) {}
                server.stop(1);
                coordinator.shutdown();
                logger.info("Java Microservice stopped.");
            }));

            // Keep non-daemon main thread alive indefinitely (since Java 21 virtual threads are daemons)
            while (true) {
                try {
                    Thread.sleep(60_000L);
                } catch (Throwable ignored) {
                    // Ignore all interrupts and keep running indefinitely
                }
            }

        } catch (Exception e) {
            logger.log(Level.SEVERE, "Failed to start Java microservice", e);
            System.exit(1);
        }
    }
}
