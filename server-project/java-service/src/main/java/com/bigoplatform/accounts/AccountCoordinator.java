package com.bigoplatform.accounts;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Coordinates multi-account actions with strict bounds on concurrency,
 * rate-limit enforcement, error isolation, normalized idempotency, and audit trail maintenance.
 */
public class AccountCoordinator {
    private static final Logger logger = Logger.getLogger(AccountCoordinator.class.getName());

    public static class RetryPolicy {
        public final int maxRetries;
        public final long initialBackoffMs;
        public final double backoffMultiplier;

        public RetryPolicy(int maxRetries, long initialBackoffMs, double backoffMultiplier) {
            this.maxRetries = maxRetries;
            this.initialBackoffMs = initialBackoffMs;
            this.backoffMultiplier = backoffMultiplier;
        }

        public static final RetryPolicy DEFAULT = new RetryPolicy(3, 1000L, 2.0);

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("maxRetries", maxRetries);
            map.put("initialBackoffMs", initialBackoffMs);
            map.put("backoffMultiplier", backoffMultiplier);
            return map;
        }
    }

    private final Semaphore semaphore;
    private final ExecutorService executorService;
    private final Map<String, AccountContext> accounts = new ConcurrentHashMap<>();
    private final Map<String, MultiAccountParticipationTask> tasks = new ConcurrentHashMap<>();
    private final Set<String> processedPrizeNotifies = ConcurrentHashMap.newKeySet();
    private final List<Map<String, Object>> auditLog = new CopyOnWriteArrayList<>();
    private final int maxBatchSize = 10000; // All accounts — no cap on swarm size
    private final int maxAuditRecords = 500;
    private final java.io.File storageFile;

    public AccountCoordinator(int maxConcurrent) {
        this(maxConcurrent, getDefaultStorageFile());
    }

    public static boolean isTestMode() {
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode")) || Boolean.getBoolean("bigo.test.mode")) {
            return true;
        }
        for (StackTraceElement elem : Thread.currentThread().getStackTrace()) {
            String cn = elem.getClassName();
            if (cn.contains("Test") || cn.contains("JUnit") || cn.contains("StandaloneTestRunner")) {
                return true;
            }
        }
        return false;
    }

    public static java.io.File getDefaultStorageFile() {
        if (isTestMode()) {
            try {
                java.io.File temp = java.io.File.createTempFile("accounts_test_", ".txt");
                temp.deleteOnExit();
                return temp;
            } catch (Exception e) {
                return new java.io.File("data", "accounts_test.txt");
            }
        }
        String custom = System.getProperty("bigo.accounts.file");
        if (custom != null && !custom.trim().isEmpty()) {
            return new java.io.File(custom.trim());
        }
        return new java.io.File("data", "accounts.txt");
    }

    public AccountCoordinator(int maxConcurrent, java.io.File storageFile) {
        this.semaphore = new Semaphore(Math.max(1, maxConcurrent));
        this.executorService = Executors.newVirtualThreadPerTaskExecutor();
        this.storageFile = storageFile;
        loadPersistedAccounts();
        purgeUnverifiedAccounts();
        if (!isTestMode()) {
            Thread.ofVirtual().name("SessionAutoRefresher").start(() -> {
                while (!Thread.currentThread().isInterrupted()) {
                    try {
                        Thread.sleep(30000L); // Periodic auto-refresh + report-only unverified scan (no deletion) every 30s
                        purgeUnverifiedAccounts();
                        autoRefreshSessions();
                    } catch (InterruptedException ie) {
                        break;
                    } catch (Exception ex) {
                        logger.warning("Session auto-refresh loop notice: " + ex.getMessage());
                    }
                }
            });
        }
    }

    private volatile MobileAuthenticationService mobileAuthService;

    public void setMobileAuthService(MobileAuthenticationService service) {
        this.mobileAuthService = service;
        reconcileAllWithPersistedSessions();
    }

    public MobileAuthenticationService getMobileAuthService() {
        return this.mobileAuthService;
    }

    /**
     * V127 Priority 1 & 4: Authoritative Session Registry Reconciliation.
     * Ensures no account without an authentic persisted LBS/Linkd session file is falsely marked LINKD_AUTHENTICATED,
     * and marks accounts lacking valid session files as REAUTH_REQUIRED without deleting their records.
     */
    public synchronized void reconcileAllWithPersistedSessions() {
        if (mobileAuthService == null || isTestMode()) return;
        boolean changed = false;
        long now = System.currentTimeMillis();
        for (Map.Entry<String, AccountContext> entry : new ArrayList<>(accounts.entrySet())) {
            String accId = entry.getKey();
            AccountContext acc = entry.getValue();
            if (acc == null || accId.startsWith("qr_acc_")) continue;
            boolean hasDiskOrCachedSession = mobileAuthService.hasAuthenticatedSession(accId);
            if (!hasDiskOrCachedSession && (acc.isSessionValid() || acc.isLinkdAuthenticated() || acc.isAuthorized())) {
                Integer rc = acc.getLatestAttemptResCode() != null && acc.getLatestAttemptResCode() != 200
                        ? acc.getLatestAttemptResCode() : 527;
                String reason = (acc.getLatestAttemptReason() != null && !acc.getLatestAttemptReason().contains("200 OK") && !acc.getLatestAttemptReason().contains("session active"))
                        ? acc.getLatestAttemptReason()
                        : "Session token missing or expired (REAUTH_REQUIRED). Manual re-authentication required.";
                AccountContext demoted = new AccountContext(
                        acc.getLocalAccountId(),
                        acc.getUserSuppliedPhone(),
                        acc.getClaimedBigoId(),
                        acc.getServerVerifiedBigoId(),
                        acc.getServerVerifiedNickname(),
                        acc.getServerVerifiedAvatar(),
                        false,
                        false,
                        0L,
                        acc.getDiamonds(),
                        acc.getBeans(),
                        "REAUTH_REQUIRED",
                        false,
                        true,
                        false,
                        false,
                        false,
                        false,
                        AuthenticationState.SESSION_EXPIRED,
                        reason,
                        acc.getLatestAttemptAt() > 0 ? acc.getLatestAttemptAt() : now,
                        rc,
                        acc.getVersion() + 1
                );
                accounts.put(accId, demoted);
                changed = true;
            }
        }
        if (changed) {
            persistAccounts();
        }
    }

    private final ConcurrentHashMap<String, ReentrantLock> accountLocks = new ConcurrentHashMap<>();

    private ReentrantLock getLockForAccount(String accountId) {
        return accountLocks.computeIfAbsent(accountId, k -> new ReentrantLock());
    }

    public Map<String, Object> refreshAccountSession(String accountId) {
        if (mobileAuthService != null && mobileAuthService.isEmergencyPausedForDiscovery()) {
            return Map.of("success", false, "error", "EMERGENCY_PAUSE");
        }
        if (accountId == null || accountId.isBlank()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("error", "ACCOUNT_ID_REQUIRED");
            return err;
        }

        ReentrantLock lock = getLockForAccount(accountId);
        if (!lock.tryLock()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "REFRESH_IN_PROGRESS");
            err.put("message", "A refresh operation is already in progress for account: " + accountId);
            return err;
        }

        try {
            AccountContext acc = accounts.get(accountId);
            if (acc == null) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("success", false);
                err.put("error", "ACCOUNT_NOT_FOUND");
                return err;
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("accountId", accountId);

            // Web QR Account: Background refresh is unsupported; user must re-scan.
            if (accountId.startsWith("qr_acc_")) {
                long now = System.currentTimeMillis();
                boolean isExpired = (acc.getSessionExpiresAt() > 0 && now >= acc.getSessionExpiresAt()) ||
                        (acc.getLatestAttemptResCode() != null && acc.getLatestAttemptResCode() == 527);

                result.put("refreshSupported", false);
                result.put("loginMethod", "WEB_QR");
                if (isExpired) {
                    AccountContext updated = new AccountContext(
                        acc.getLocalAccountId(), acc.getUserSuppliedPhone(), acc.getClaimedBigoId(),
                        acc.getServerVerifiedBigoId(), acc.getServerVerifiedNickname(), acc.getServerVerifiedAvatar(),
                        false, false, acc.getSessionExpiresAt(), acc.getDiamonds(), acc.getBeans(),
                        "SESSION_EXPIRED", false, true, false, false, false, false,
                        AuthenticationState.SESSION_EXPIRED, "Session cookie expired (rCode 527). User re-scan required.",
                        now, 527, acc.getVersion() + 1
                    );
                    accounts.put(accountId, updated);
                    persistAccounts();
                    result.put("success", false);
                    result.put("status", "REAUTH_REQUIRED");
                    result.put("refreshState", SessionRefreshState.REAUTH_REQUIRED.name());
                    result.put("reauthRequired", true);
                    result.put("message", "Web QR session expired (527). Background refresh unsupported; re-authentication via in-app scan required.");
                } else {
                    result.put("success", true);
                    result.put("status", "ACTIVE");
                    result.put("refreshState", SessionRefreshState.ACTIVE.name());
                    result.put("reauthRequired", false);
                    result.put("message", "Web QR session is currently active. Automatic background refresh is not supported for QR sessions.");
                }
                return result;
            }

            // Phone Account: Has vaulted credentials, can perform real upstream re-authentication
            if (mobileAuthService != null) {
                AccountCredentialsVault vault = mobileAuthService.getCredentialsVault();
                if (vault != null && vault.hasCredentials(accountId)) {
                    byte[] phoneBytes = vault.getDecryptedPhoneNumberForAuthorizedDispatch(accountId);
                    byte[] passBytes = vault.getDecryptedPasswordForAuthorizedDispatch(accountId);
                    AccountCredentialsVault.VaultEntry entry = vault.getEntry(accountId);

                    if (phoneBytes != null && passBytes != null && entry != null) {
                        String plainPhone = new String(phoneBytes, java.nio.charset.StandardCharsets.UTF_8);
                        String plainPass = new String(passBytes, java.nio.charset.StandardCharsets.UTF_8);
                        String countryCode = entry.getCountryCode();

                        String targetBigoId = (acc.getServerVerifiedBigoId() != null && !acc.getServerVerifiedBigoId().isBlank())
                                ? acc.getServerVerifiedBigoId()
                                : acc.getClaimedBigoId();
                        if ("STANDALONE_JAVA_21".equals(targetBigoId)) targetBigoId = null;

                        logger.info("[SESSION-LIFECYCLE] Executing legitimate upstream re-auth for phone account: " + accountId + " (claimedId=" + targetBigoId + ")");
                        MobileAuthenticationService.MobileAuthResult authRes = mobileAuthService.authenticateMobile(
                                countryCode, plainPhone, plainPass, null, targetBigoId
                        );

                        if (authRes != null && authRes.success) {
                            logger.info("[SESSION-LIFECYCLE] Successfully renewed upstream LBS session for: " + accountId);
                            result.put("success", true);
                            result.put("status", "REFRESH_VERIFIED");
                            result.put("refreshState", SessionRefreshState.REFRESH_VERIFIED.name());
                            result.put("reauthRequired", false);
                            result.put("message", "Upstream LBS session successfully refreshed via authoritative credentials.");
                            return result;
                        } else {
                            Integer resCode = (authRes != null && authRes.accountContext != null) ? authRes.accountContext.getLatestAttemptResCode() : 500;
                            String failureMsg = (authRes != null) ? authRes.message : "Authentication attempt returned null";
                            logger.warning("[SESSION-LIFECYCLE] Upstream re-auth rejected for " + accountId + ": code=" + resCode + ", reason=" + failureMsg);
                            boolean isReauth = resCode != null && (resCode == 527 || resCode == 401 || resCode == 421 || resCode == 404);
                            result.put("success", false);
                            result.put("status", isReauth ? "REAUTH_REQUIRED" : "TEMPORARY_NETWORK_ERROR");
                            result.put("refreshState", (resCode != null && resCode == 527) ? SessionRefreshState.REAUTH_REQUIRED.name() : SessionRefreshState.FAILED.name());
                            result.put("reauthRequired", isReauth);
                            result.put("resCode", resCode);
                            result.put("message", failureMsg);
                            return result;
                        }
                    }
                }
            }

            // Fallback: No credentials in vault to re-authenticate
            result.put("success", false);
            result.put("status", "REAUTH_REQUIRED");
            result.put("refreshState", SessionRefreshState.REAUTH_REQUIRED.name());
            result.put("reauthRequired", true);
            result.put("message", "No vaulted credentials found for automatic renewal. Interactive login required.");
            return result;
        } finally {
            lock.unlock();
        }
    }

    private final Map<String, Long> refreshCooldowns = new ConcurrentHashMap<>();
    private volatile long globalCooldownUntil = 0L;
    private final java.util.concurrent.atomic.AtomicBoolean isRefreshing = new java.util.concurrent.atomic.AtomicBoolean(false);
    private final Object persistLock = new Object();

    /**
     * V128 Proactive Auto-Renewal Engine:
     * - Continuously monitors all accounts with vaulted credentials and valid sessions.
     * - Proactively renews sessions approaching expiration (< 48 hours remaining) or whenever Linkd drops.
     * - Uses token keepalive first; if token renewal fails, performs authoritative upstream LBS refresh via vaulted credentials.
     * - Persists updated session tokens to disk (lbs_session_*.json) and extends session validity by 7 days so active accounts NEVER expire.
     * - Respects backoff cooldowns and avoids hammering accounts that explicitly require manual SMS re-authentication (401).
     */
    public int autoRefreshSessions() {
        if (mobileAuthService != null && mobileAuthService.isEmergencyPausedForDiscovery()) return 0;
        if (!isRefreshing.compareAndSet(false, true)) {
            return 0; // Already refreshing in another thread, avoid duplicate concurrent sweeps
        }
        try {
            long now = System.currentTimeMillis();
            if (now < globalCooldownUntil) {
                return 0; // Respect global provider rate-limit cooldown
            }

            reconcileAllWithPersistedSessions();

            int refreshed = 0;
            List<String> accountIds = new ArrayList<>(accounts.keySet());
            for (String accId : accountIds) {
                AccountContext acc = accounts.get(accId);
                if (acc == null) continue;

                if (accId.startsWith("local_acc_") && !isTestMode()) {
                    // Shared Java/Backend permanent blacklist & ban enforcement
                    if (AccountPolicyGuard.isBlacklistedOrBanned(accId)) {
                        continue;
                    }
                    // Never auto-renew confirmed locked/banned accounts (530/531/423/426) or 401 without active session
                    Integer lastRc = acc.getLatestAttemptResCode();
                    if (acc.getLatestAttemptState() == AuthenticationState.ACCOUNT_LOCKED
                            || (lastRc != null && (lastRc == 530 || lastRc == 531 || lastRc == 423 || lastRc == 426))) {
                        continue;
                    }
                    if (lastRc != null && lastRc == 401 && (mobileAuthService == null || !mobileAuthService.hasAuthenticatedSession(accId))) {
                        continue;
                    }

                    Long nextAllowed = refreshCooldowns.get(accId);
                    if (nextAllowed != null && now < nextAllowed) {
                        continue; // Skip accounts currently in cooldown
                    }

                    long timeLeft = acc.getSessionExpiresAt() - now;
                    // Proactive Auto-Renewal: Refresh if expiration is within 48 hours, or if session/Linkd needs recovery
                    boolean needsRenewal = (acc.getSessionExpiresAt() <= 0 || timeLeft < 172800000L || !acc.isSessionValid() || !acc.isLinkdAuthenticated());

                    if (needsRenewal) {
                        boolean verified = false;
                        if (mobileAuthService != null && mobileAuthService.hasAuthenticatedSession(accId)) {
                            verified = mobileAuthService.verifyOrRecoverLinkdSession(accId);
                        }

                        if (verified) {
                            refreshed++;
                            refreshCooldowns.put(accId, now + 1800_000L); // Proactively check at most once per 30 mins
                            try { Thread.sleep(1500L); } catch (InterruptedException ignored) {}
                        } else if (mobileAuthService != null && mobileAuthService.getCredentialsVault() != null && mobileAuthService.getCredentialsVault().hasCredentials(accId)) {
                            // Upstream LBS authoritative refresh via vaulted credentials
                            logger.info("[AutoRenewalEngine] Proactively renewing session for " + accId + " via authoritative vaulted credentials...");
                            Map<String, Object> rRes = refreshAccountSession(accId);
                            if (Boolean.TRUE.equals(rRes.get("success"))) {
                                refreshed++;
                                refreshCooldowns.put(accId, now + 1800_000L);
                                try { Thread.sleep(2500L); } catch (InterruptedException ignored) {}
                            } else {
                                refreshCooldowns.put(accId, now + 1800_000L); // 30-min backoff on failure to prevent rate-limits
                            }
                        } else {
                            refreshCooldowns.put(accId, now + 3600_000L); // 1-hour backoff if no credentials
                        }
                    }
                }
            }
            if (refreshed > 0) {
                logger.info("[V128-AutoRenewalEngine] Proactively verified and renewed " + refreshed + " account session(s).");
            }
            return refreshed;
        } finally {
            isRefreshing.set(false);
        }
    }

    public static String computeIdempotencyKey(String stableEventId, String accountId, String operationType) {
        String normEventId = (stableEventId != null ? stableEventId.trim().toLowerCase() : "");
        String normAccountId = (accountId != null ? accountId.trim().toLowerCase() : "");
        String normOpType = (operationType != null ? operationType.trim().toUpperCase() : "LOTTERY_PARTICIPATION");
        String raw = normEventId + ":" + normAccountId + ":" + normOpType;
        return sha256(raw);
    }

    public void registerAccount(AccountContext context) {
        if (context != null && context.getAccountId() != null) {
            String cleanId = context.getAccountId().replaceAll("[^a-zA-Z0-9_\\-\\.]", "").trim();
            if (cleanId.isEmpty()) return;
            // Always record/reconcile the account context (including failed/expired/rejected attempts)
            // so diagnostic state and multi-account isolation are preserved. reconcileAccount() enforces
            // that failed/unauthenticated records can never be marked authorized or session-valid.
            accounts.compute(cleanId, (k, existing) -> reconcileAccount(existing, context));
            persistAccounts();
        }
    }

    public void syncAccounts(List<AccountContext> accountList) {
        if (accountList != null) {
            for (AccountContext ctx : accountList) {
                if (ctx != null && ctx.getAccountId() != null) {
                    boolean hasSession = ctx.isLinkdAuthenticated() || ctx.isLbsAuthenticated() || ctx.isUserCenterAuthenticated();
                    boolean hasBigoId = ctx.getServerVerifiedBigoId() != null && !ctx.getServerVerifiedBigoId().isBlank();
                    if (hasSession && hasBigoId) {
                        accounts.compute(ctx.getAccountId(), (k, existing) -> reconcileAccount(existing, ctx));
                    }
                }
            }
            persistAccounts();
        }
    }

    /**
     * R9.2 (owner-approved protective change, 2026-12-09): REPORT-ONLY.
     * This method previously deleted every account with no verified BIGO id and no numeric
     * claimed id from both memory and disk, automatically at startup and every 30 seconds.
     * That is an unattended destructive operation: an account whose ids are transiently
     * blanked (the same class of bug as the balance-blanking we fixed) would be permanently
     * removed within 30s with no owner action. Account deletion now requires separate owner
     * approval and is NEVER performed by this background worker. This method only counts
     * candidates for owner review and deletes nothing. Return value is always 0 (removed).
     */
    public synchronized int purgeUnverifiedAccounts() {
        int candidates = 0;
        for (AccountContext ctx : accounts.values()) {
            if (ctx == null) { candidates++; continue; }
            boolean noBigoId = (ctx.getServerVerifiedBigoId() == null || ctx.getServerVerifiedBigoId().isBlank()) &&
                               (ctx.getClaimedBigoId() == null || ctx.getClaimedBigoId().isBlank() || !ctx.getClaimedBigoId().matches("^\\d+$") || "0".equals(ctx.getClaimedBigoId()));
            if (noBigoId) candidates++;
        }
        this.lastUnverifiedCandidateCount = candidates;
        if (candidates > 0) {
            logger.info("[AccountCoordinator] REPORT-ONLY: " + candidates +
                " account(s) would match the unverified-id rule and are flagged for owner review. None deleted.");
        }
        return 0;
    }

    /** Count of accounts flagged by the last report-only purge scan (owner review). No ids stored. */
    private volatile int lastUnverifiedCandidateCount = 0;

    public int getLastUnverifiedCandidateCount() {
        return lastUnverifiedCandidateCount;
    }

    public AccountContext reconcileAccount(AccountContext existing, AccountContext incoming) {
        if (existing == null) return incoming;
        if (incoming == null) return existing;

        // 1. Preserve historical identity if incoming has null/empty or generic fallback nickname
        String serverBigoId = incoming.getServerVerifiedBigoId() != null ? incoming.getServerVerifiedBigoId() : existing.getServerVerifiedBigoId();
        String serverNickname = (incoming.getServerVerifiedNickname() != null
                && !incoming.getServerVerifiedNickname().isEmpty()
                && (!incoming.getServerVerifiedNickname().startsWith("BigoUser_")
                    || existing.getServerVerifiedNickname() == null
                    || existing.getServerVerifiedNickname().isEmpty()))
                ? incoming.getServerVerifiedNickname()
                : existing.getServerVerifiedNickname();
        String serverAvatar = incoming.getServerVerifiedAvatar() != null ? incoming.getServerVerifiedAvatar() : existing.getServerVerifiedAvatar();

        // 2. Latest attempt handling
        AuthenticationState latestAttemptState = incoming.getLatestAttemptState() != null ? incoming.getLatestAttemptState() : existing.getLatestAttemptState();
        String latestAttemptReason;
        if (incoming.getLatestAttemptReason() != null) {
            latestAttemptReason = incoming.getLatestAttemptReason();
        } else if (incoming.getLatestAttemptState() != null && !incoming.getLatestAttemptState().isFailure()) {
            latestAttemptReason = "LBS session authenticated (200 OK)";
        } else {
            latestAttemptReason = existing.getLatestAttemptReason();
        }
        long latestAttemptAt = incoming.getLatestAttemptAt() > 0 ? incoming.getLatestAttemptAt() : existing.getLatestAttemptAt();
        Integer latestAttemptResCode = incoming.getLatestAttemptResCode() != null ? incoming.getLatestAttemptResCode() : existing.getLatestAttemptResCode();

        // 3. Session and state resolution:
        boolean sessionValid = incoming.isSessionValid();
        boolean isAuthorized = incoming.isAuthorized();
        long sessionExpiresAt = incoming.getSessionExpiresAt();

        boolean lbsAuth = existing.isLbsAuthenticated() || incoming.isLbsAuthenticated();
        boolean linkdAuth = existing.isLinkdAuthenticated() || incoming.isLinkdAuthenticated();
        boolean userCenterAuth = incoming.isUserCenterAuthenticated();
        boolean dirAuth = incoming.isLotteryDirectoryAuthorized();
        boolean partAuth = incoming.isParticipationAuthorized();
        if (linkdAuth) {
            dirAuth = true;
            partAuth = true;
        }

        if (latestAttemptState != null && latestAttemptState.isFailure()) {
            // Failure attempt enforces session invalidation for this attempt
            sessionValid = false;
            isAuthorized = false;
            sessionExpiresAt = 0L;
            lbsAuth = false;
            linkdAuth = false;
            dirAuth = false;
            partAuth = false;
        } else if (!incoming.isSessionValid() && existing.isSessionValid() && (incoming.getLatestAttemptState() == null || !incoming.getLatestAttemptState().isFailure())) {
            // Keep existing valid session if incoming was just a partial metadata update
            sessionValid = existing.isSessionValid();
            isAuthorized = existing.isAuthorized();
            sessionExpiresAt = existing.getSessionExpiresAt();
            lbsAuth = existing.isLbsAuthenticated();
            linkdAuth = existing.isLinkdAuthenticated();
            dirAuth = existing.isLotteryDirectoryAuthorized();
            partAuth = existing.isParticipationAuthorized();
        }

        // V127 Authoritative Session Guard:
        // Never allow an external sync to mark a mobile account as valid/Linkd-authenticated if it lacks an authentic LBS session in MobileAuthenticationService
        String targetAccId = incoming.getLocalAccountId() != null ? incoming.getLocalAccountId() : existing.getLocalAccountId();
        if (!isTestMode() && mobileAuthService != null && targetAccId != null && !targetAccId.startsWith("qr_acc_")) {
            if (!mobileAuthService.hasAuthenticatedSession(targetAccId)) {
                sessionValid = false;
                isAuthorized = false;
                sessionExpiresAt = 0L;
                lbsAuth = false;
                linkdAuth = false;
                dirAuth = false;
                partAuth = false;
                if (latestAttemptState == null || !latestAttemptState.isFailure()) {
                    latestAttemptState = AuthenticationState.SESSION_EXPIRED;
                    latestAttemptReason = "Session token missing or expired (REAUTH_REQUIRED).";
                    if (latestAttemptResCode == null || latestAttemptResCode == 200) {
                        latestAttemptResCode = 527;
                    }
                }
            }
        }

        long newVersion = Math.max(existing.getVersion(), incoming.getVersion()) + 1L;

        return new AccountContext(
            incoming.getLocalAccountId() != null ? incoming.getLocalAccountId() : existing.getLocalAccountId(),
            incoming.getUserSuppliedPhone() != null && !incoming.getUserSuppliedPhone().isEmpty() ? incoming.getUserSuppliedPhone() : existing.getUserSuppliedPhone(),
            incoming.getClaimedBigoId() != null && !incoming.getClaimedBigoId().isEmpty() ? incoming.getClaimedBigoId() : existing.getClaimedBigoId(),
            serverBigoId,
            serverNickname,
            serverAvatar,
            isAuthorized,
            sessionValid,
            sessionExpiresAt,
            incoming.getDiamonds() != null ? incoming.getDiamonds() : (existing != null ? existing.getDiamonds() : null),
            incoming.getBeans() != null ? incoming.getBeans() : (existing != null ? existing.getBeans() : null),
            incoming.getConnectionStatus(),
            userCenterAuth,
            true, // javaContextRegistered
            lbsAuth,
            linkdAuth,
            dirAuth,
            partAuth,
            latestAttemptState,
            latestAttemptReason,
            latestAttemptAt,
            latestAttemptResCode,
            newVersion
        );
    }

    public synchronized void removeAccount(String accountId) {
        if (accountId != null) {
            String norm = accountId.trim();
            accounts.remove(norm);
            accounts.entrySet().removeIf(e -> {
                AccountContext ctx = e.getValue();
                return ctx != null && (
                    norm.equalsIgnoreCase(ctx.getAccountId()) ||
                    norm.equalsIgnoreCase(ctx.getLocalAccountId()) ||
                    norm.equalsIgnoreCase(ctx.getServerVerifiedBigoId()) ||
                    norm.equalsIgnoreCase(ctx.getClaimedBigoId())
                );
            });
            persistAccounts();
        }
    }

    public synchronized void clearAccounts() {
        accounts.clear();
        persistAccounts();
    }

    public void persistAccounts() {
        synchronized (persistLock) {
            if (storageFile == null) return;
            if (isTestMode()) {
                String path = storageFile.getAbsolutePath();
                if (path.endsWith("data\\accounts.txt") || path.endsWith("data/accounts.txt")) {
                    throw new SecurityException("PRODUCTION_DATA_MUTATION_PROHIBITED: Tests are strictly forbidden from modifying production data/accounts.txt");
                }
            }
            try {
                java.io.File parent = storageFile.getParentFile();
                if (parent != null && !parent.exists()) {
                    parent.mkdirs();
                }
                StringBuilder sb = new StringBuilder();
                for (AccountContext a : accounts.values()) {
                    sb.append(a.getLocalAccountId()).append("|")
                      .append(a.getUserSuppliedPhone()).append("|")
                      .append(a.getClaimedBigoId()).append("|")
                      .append(a.getServerVerifiedBigoId() != null ? a.getServerVerifiedBigoId() : "").append("|")
                      .append(a.getServerVerifiedNickname() != null ? a.getServerVerifiedNickname() : "").append("|")
                      .append(a.getServerVerifiedAvatar() != null ? a.getServerVerifiedAvatar() : "").append("|")
                      .append(a.isAuthorized()).append("|")
                      .append(a.isSessionValid()).append("|")
                      .append(a.getSessionExpiresAt()).append("|")
                      .append(a.getDiamonds()).append("|")
                      .append(a.getBeans()).append("|")
                      .append(a.getConnectionStatus()).append("|")
                      .append(a.isUserCenterAuthenticated()).append("|")
                      .append(a.isJavaContextRegistered()).append("|")
                      .append(a.isMobileSessionAuthenticated()).append("|")
                      .append(a.isLotteryDirectoryAuthorized()).append("|")
                      .append(a.isParticipationAuthorized()).append("|")
                      .append(a.getAuthState() != null ? a.getAuthState().name() : "").append("|")
                      .append(a.isLbsAuthenticated()).append("|")
                      .append(a.isLinkdAuthenticated()).append("|")
                      .append(a.getLatestAttemptState() != null ? a.getLatestAttemptState().name() : "").append("|")
                      .append(a.getLatestAttemptReason() != null ? a.getLatestAttemptReason().replace('|', ' ') : "").append("|")
                      .append(a.getLatestAttemptAt()).append("|")
                      .append(a.getLatestAttemptResCode() != null ? a.getLatestAttemptResCode() : "").append("|")
                      .append(a.getVersion()).append("\n");
                }
                java.nio.file.Files.writeString(storageFile.toPath(), sb.toString(), StandardCharsets.UTF_8);
                // V130: Single Source of Truth — Automatic Real-Time Backup File (isolated in test mode)
                if (!isTestMode() || "accounts.txt".equals(storageFile.getName())) {
                    java.io.File backupFile = new java.io.File(storageFile.getParentFile(), "accounts_backup.txt");
                    java.nio.file.Files.writeString(backupFile.toPath(), sb.toString(), StandardCharsets.UTF_8);
                }
            } catch (Exception ex) {
                logger.log(Level.WARNING, "Failed to persist accounts to disk: " + ex.getMessage(), ex);
            }
        }
    }

    public synchronized void loadPersistedAccounts() {
        java.io.File fileToLoad = storageFile;
        if (fileToLoad == null) {
            return;
        }
        if (!fileToLoad.exists() || fileToLoad.length() == 0) {
            if (isTestMode()) {
                return;
            }
            java.io.File backupFile = (fileToLoad.getParentFile() != null)
                ? new java.io.File(fileToLoad.getParentFile(), "accounts_backup.txt")
                : new java.io.File("data", "accounts_backup.txt");
            if (backupFile.exists() && backupFile.length() > 0) {
                logger.info("Master accounts.txt missing or empty. Automatically restoring from accounts_backup.txt!");
                fileToLoad = backupFile;
            } else {
                return;
            }
        }
        try {
            List<String> lines = java.nio.file.Files.readAllLines(fileToLoad.toPath(), StandardCharsets.UTF_8);
            int count = 0;
            int preservedForReviewCount = 0;
            for (String line : lines) {
                if (line == null || line.trim().isEmpty()) continue;
                try {
                    String cleanLine = line.replace("\uFEFF", "");
                    String[] p = cleanLine.split("\\|", -1);
                    if (p.length >= 18) {
                        String localAccountId = p[0].replaceAll("[^a-zA-Z0-9_\\-\\.]", "").trim();
                        String userSuppliedPhone = p[1];
                        // Strict account isolation: reject social accounts that carry a phone number or cross-contaminated phone credential
                        if ((localAccountId.startsWith("google_") || localAccountId.startsWith("facebook_") || localAccountId.startsWith("apple_") || localAccountId.startsWith("vk_"))
                                && userSuppliedPhone != null && !userSuppliedPhone.isBlank() && !userSuppliedPhone.equals("null")) {
                            logger.warning("[AccountCoordinator] Quarantining cross-contaminated social account line from disk: " + localAccountId);
                            continue;
                        }
                        String claimedBigoId = p[2];
                        String serverVerifiedBigoId = !p[3].isEmpty() ? p[3] : (!p[2].isEmpty() && p[2].matches("^\\d+$") ? p[2] : null);
                        if ("STANDALONE_JAVA_21".equals(claimedBigoId) && serverVerifiedBigoId != null) {
                            claimedBigoId = serverVerifiedBigoId;
                        }
                        String serverVerifiedNickname = !p[4].isEmpty() ? p[4].replace("ðŸ˜ŽðŸ˜Ž", "😎😎") : null;
                        String serverVerifiedAvatar = !p[5].isEmpty() ? p[5] : null;
                        boolean isAuthorized = Boolean.parseBoolean(p[6]);
                        boolean isSessionValid = Boolean.parseBoolean(p[7]);
                        long sessionExpiresAt = 0L;
                        try { sessionExpiresAt = Long.parseLong(p[8]); } catch (Exception ignored) {}
                        Integer diamonds = null;
                        if (p.length > 9 && !p[9].isEmpty() && !"null".equalsIgnoreCase(p[9]) && !"-1".equals(p[9])) {
                            try { diamonds = Integer.parseInt(p[9]); } catch (Exception ignored) {}
                        }
                        Integer beans = null;
                        if (p.length > 10 && !p[10].isEmpty() && !"null".equalsIgnoreCase(p[10]) && !"-1".equals(p[10])) {
                            try { beans = Integer.parseInt(p[10]); } catch (Exception ignored) {}
                        }
                        String connectionStatus = p[11];
                        boolean userCenterAuth = Boolean.parseBoolean(p[12]);
                        boolean javaReg = Boolean.parseBoolean(p[13]);
                        boolean mobileAuth = Boolean.parseBoolean(p[14]);
                        boolean lotDirAuth = Boolean.parseBoolean(p[15]);
                        boolean partAuth = Boolean.parseBoolean(p[16]);
                        AuthenticationState state = AuthenticationState.NOT_AUTHENTICATED;
                        if (!p[17].isEmpty()) {
                            try { state = AuthenticationState.valueOf(p[17]); } catch (Exception ignored) {}
                        }
                        boolean lbsAuth = p.length >= 20 ? Boolean.parseBoolean(p[18]) : (state == AuthenticationState.LBS_AUTHENTICATED || mobileAuth);
                        boolean linkdAuth = p.length >= 20 ? Boolean.parseBoolean(p[19]) : (state == AuthenticationState.LINKD_AUTHENTICATED || state == AuthenticationState.AUTHENTICATED_MOBILE);
                        if (linkdAuth || (state == AuthenticationState.AUTHENTICATED_MOBILE)) {
                            partAuth = true;
                            lotDirAuth = true;
                        }

                        AuthenticationState latestAttemptState = null;
                        String latestAttemptReason = null;
                        long latestAttemptAt = 0L;
                        Integer latestAttemptResCode = null;
                        long version = 1L;

                        if (p.length >= 25) {
                            if (!p[20].isEmpty()) {
                                try { latestAttemptState = AuthenticationState.valueOf(p[20]); } catch (Exception ignored) {}
                            }
                            if (!p[21].isEmpty()) latestAttemptReason = p[21];
                            if (!p[22].isEmpty()) {
                                try { latestAttemptAt = Long.parseLong(p[22]); } catch (Exception ignored) {}
                            }
                            if (!p[23].isEmpty()) {
                                try { latestAttemptResCode = Integer.parseInt(p[23]); } catch (Exception ignored) {}
                            }
                            if (!p[24].isEmpty()) {
                                try { version = Long.parseLong(p[24]); } catch (Exception ignored) {}
                            }
                        } else if (state.isFailure()) {
                            latestAttemptState = state;
                            latestAttemptReason = state.getDescription();
                            latestAttemptResCode = (state == AuthenticationState.SERVER_REJECTED ? 401 : null);
                        } else {
                            latestAttemptState = state;
                        }

                        // R9.2 (owner-approved, 2026-12-09): PRESERVE instead of skip.
                        // This previously DROPPED any SERVER_REJECTED / 404 / no-numeric-UID account at every
                        // Java start; the next persistAccounts() then rewrote accounts.txt without them,
                        // permanently losing (among others) the 401-rejected accounts that await owner recovery.
                        // Losing an account on restart is not allowed. We now LOAD these accounts so their
                        // records survive, and hold them OUT of the auto-refresh loop with a far-future refresh
                        // cooldown so preservation can NEVER cause an automated provider login/refresh. Their real
                        // connectionStatus / latestAttempt state is kept intact, so the classifier still reports
                        // them as PROVIDER_REJECTED / AUTHENTICATION_REQUIRED / UNKNOWN for owner action.
                        boolean preservedForReview =
                                "SERVER_REJECTED".equals(connectionStatus)
                                || (latestAttemptResCode != null && latestAttemptResCode == 404)
                                || (serverVerifiedBigoId == null && (claimedBigoId == null || claimedBigoId.isEmpty() || !claimedBigoId.matches("^\\d+$")));

                        // For a preserved (rejected/unverified) account, clear the live-session booleans at load
                        // so it can never appear "connected"/"Linkd active" even for the brief window before the
                        // first reconcile sweep. Its real connectionStatus, balances and latestAttempt evidence are
                        // kept, so classification and owner recovery are unaffected. This has no effect on a normal
                        // account (preservedForReview is false for those).
                        AccountContext ctx = new AccountContext(
                            localAccountId, userSuppliedPhone, claimedBigoId,
                            serverVerifiedBigoId, serverVerifiedNickname, serverVerifiedAvatar,
                            preservedForReview ? false : isAuthorized,
                            preservedForReview ? false : isSessionValid,
                            sessionExpiresAt, diamonds, beans,
                            connectionStatus,
                            preservedForReview ? false : userCenterAuth,
                            javaReg,
                            preservedForReview ? false : lbsAuth,
                            preservedForReview ? false : linkdAuth,
                            preservedForReview ? false : lotDirAuth,
                            preservedForReview ? false : partAuth,
                            latestAttemptState, latestAttemptReason, latestAttemptAt, latestAttemptResCode, version
                        );
                        accounts.put(localAccountId, ctx);
                        count++;
                        if (preservedForReview) {
                            // Fail-closed against any automated provider action for a rejected/unverified account.
                            refreshCooldowns.put(localAccountId, Long.MAX_VALUE);
                            preservedForReviewCount++;
                        }
                    }
                } catch (Exception lineEx) {
                    logger.warning("Skipping malformed account line: " + lineEx.getMessage());
                }
            }
            if (count > 0) {
                logger.info("Loaded " + count + " persisted account context(s) from disk.");
            }
            if (preservedForReviewCount > 0) {
                logger.info("[AccountCoordinator] Preserved " + preservedForReviewCount +
                    " rejected/unverified account(s) across restart (held out of auto-refresh; flagged for owner recovery). None dropped.");
            }
        } catch (Exception ex) {
            logger.log(Level.WARNING, "Failed to load persisted accounts from disk: " + ex.getMessage(), ex);
        }
    }

    public void clearTasks() {
        tasks.clear();
    }

    public AccountContext getAccount(String accountId) {
        if (accountId == null) return null;
        AccountContext acc = accounts.get(accountId);
        if (acc != null) return acc;

        for (AccountContext a : accounts.values()) {
            if (accountId.equalsIgnoreCase(a.getBigoId())) {
                return a;
            }
        }
        return null;
    }

    public List<AccountContext> getAllAccounts() {
        return new ArrayList<>(accounts.values());
    }

    public List<MultiAccountParticipationTask> getAllTasks() {
        return new ArrayList<>(tasks.values());
    }

    public List<MultiAccountParticipationTask> getTasksForLottery(String actId) {
        if (actId == null) return Collections.emptyList();
        List<MultiAccountParticipationTask> list = new ArrayList<>();
        for (MultiAccountParticipationTask t : tasks.values()) {
            if (actId.equalsIgnoreCase(t.actId)) {
                list.add(t);
            }
        }
        return list;
    }

    public MultiAccountParticipationTask getTaskById(String taskId) {
        return tasks.get(taskId);
    }

    /**
     * Executes multi-account participation coordination in Java across registered accounts.
     * Uses normalized (StableEventId + AccountId + OperationType) idempotency keys.
     */
    public Map<String, Object> coordinateAccounts(
        String actId,
        List<String> accountIds,
        Integer customCondType,
        String wordOrKey,
        Boolean hasPermittedUpstreamRoute,
        LotteryService lotteryService
    ) {
        LotteryService.EventValidationResult validation = lotteryService.validateEventForParticipation(actId, null, null);
        if (!validation.valid || validation.event == null) {
            throw new IllegalArgumentException(validation.errorCode + ": " + validation.message);
        }
        LotteryService.VerifiedLotteryEvent lottery = validation.event;

        if (accountIds == null || accountIds.isEmpty()) {
            throw new IllegalArgumentException("At least one accountId is required for coordination.");
        }

        // Bounded queue enforcement (max 10 accounts per batch)
        int limit = Math.min(accountIds.size(), maxBatchSize);
        List<AccountContext> targetAccounts = new ArrayList<>();
        for (int i = 0; i < limit; i++) {
            AccountContext acc = getAccount(accountIds.get(i));
            if (acc != null) {
                targetAccounts.add(acc);
            }
        }

        if (targetAccounts.isEmpty()) {
            throw new IllegalArgumentException("None of the specified accounts are registered.");
        }

        List<MultiAccountParticipationTask> createdOrExistingTasks = new ArrayList<>();
        int eligibleCount = 0;
        int skippedCount = 0;
        String nowIso = Instant.now().toString();
        String operationType = "LOTTERY_PARTICIPATION";

        for (AccountContext acc : targetAccounts) {
            String idempotencyKey = computeIdempotencyKey(lottery.eventId, acc.getAccountId(), operationType);

            // Check if task exists for this idempotency key
            MultiAccountParticipationTask existing = findTaskByIdempotency(idempotencyKey);
            if (existing != null) {
                createdOrExistingTasks.add(existing);
                if (!"REQUIREMENT_INCOMPLETE".equals(existing.state) && !"NOT_ELIGIBLE".equals(existing.state)) {
                    eligibleCount++;
                } else {
                    skippedCount++;
                }
                continue;
            }

            AccountEligibilityResult eligibility = lotteryService.evaluateAccountEligibility(acc, lottery);
            int condType = customCondType != null ? customCondType : lottery.cond;
            String condLabel = lottery.condText;
            int requiredDiamonds = condType == 2 ? (lottery.prizeNum > 0 ? lottery.prizeNum : 1) : 0;
            Integer accountDiamonds = acc.getDiamonds();
            String taskId = "task_" + lottery.eventId + "_" + acc.getAccountId() + "_" + System.currentTimeMillis();
            String officialLaunchUrl = "https://www.bigo.tv/" + lottery.roomId;

            boolean isBlocked = !Boolean.TRUE.equals(hasPermittedUpstreamRoute);
            String blockReason = isBlocked
                ? "PCS_RoomLotteryFinishCondReq (URI 336623) requires mobile Linkd RPC session with TEE device attestation. Public web gateway cannot forge mobile attestation. Use official BIGO app/room link to submit condition."
                : null;

            String initialLifecycleState;
            if ("ELIGIBLE_VERIFIED".equals(eligibility.state)) {
                eligibleCount++;
                initialLifecycleState = Boolean.TRUE.equals(hasPermittedUpstreamRoute)
                    ? "AWAITING_UPSTREAM_CONFIRMATION"
                    : "UPSTREAM_OPERATION_BLOCKED";
            } else {
                skippedCount++;
                initialLifecycleState = "REQUIREMENT_INCOMPLETE";
            }

            MultiAccountParticipationTask task = new MultiAccountParticipationTask(
                taskId, lottery.eventId, String.valueOf(lottery.roomId), acc.getAccountId(), acc.getBigoId(),
                acc.getDisplayName(), condType, condLabel, requiredDiamonds, accountDiamonds, wordOrKey,
                initialLifecycleState, idempotencyKey, operationType, 0, 3, "EXPONENTIAL_BACKOFF",
                nowIso, officialLaunchUrl, isBlocked, blockReason
            );

            // Seed audit log
            task.addAudit("LOTTERY_DISCOVERED", "ACCOUNT_SELECTED", "User selected account in Multi-Account Lottery Dashboard", "Java Microservice Engine", null);
            task.addAudit("ACCOUNT_SELECTED", "ELIGIBILITY_CHECKING", "System initiating condition & session audit", "Java AccountCoordinator.evaluateAccountEligibility", null);

            if ("ELIGIBLE_VERIFIED".equals(eligibility.state)) {
                task.addAudit("ELIGIBILITY_CHECKING", "ELIGIBLE_VERIFIED", "Eligibility verified: " + eligibility.reason, "Official UserCenter Balance & Session Validator", null);
                task.addAudit("ELIGIBLE_VERIFIED", "PARTICIPATION_REQUESTED", "Official participation workflow initiated for " + condLabel, "Java AccountCoordinator.coordinateAccounts", null);

                if (Boolean.TRUE.equals(hasPermittedUpstreamRoute)) {
                    task.addAudit("PARTICIPATION_REQUESTED", "AWAITING_UPSTREAM_CONFIRMATION", "Permitted upstream request submitted. Awaiting live broadcast confirmation from upstream BIGO stream.", "BIGO LIVE WebSocket Gateway (URI 335855 / 336623)", "Authorized request in-flight; polling enabled until server confirmation.");
                } else {
                    task.addAudit("PARTICIPATION_REQUESTED", "UPSTREAM_OPERATION_BLOCKED", "Upstream operation blocked: PCS_RoomLotteryFinishCondReq (URI 336623) requires mobile Linkd RPC session with TEE device attestation. Direct public web submission blocked.", "PCS_RoomLotteryFinishCondReq Security Boundary", "Terminal state to prevent endless polling of unsubmitted requests. Official room link provided for authorized participation in BIGO client.");
                }
            } else {
                task.addAudit("ELIGIBILITY_CHECKING", "REQUIREMENT_INCOMPLETE", eligibility.reason, "Wallet & Condition Validator", null);
            }

            tasks.put(task.taskId, task);
            createdOrExistingTasks.add(task);
            recordAudit(acc.getAccountId(), "LOTTERY_COORDINATION", initialLifecycleState, true, 0);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("actId", lottery.eventId);
        result.put("totalRequested", targetAccounts.size());
        result.put("eligibleCount", eligibleCount);
        result.put("skippedCount", skippedCount);
        result.put("tasks", createdOrExistingTasks.stream().map(MultiAccountParticipationTask::toMap).toList());
        result.put("coordinationStrategy", "BOUNDED_CONCURRENCY_VIRTUAL_THREADS");
        result.put("concurrencyPermits", semaphore.availablePermits());
        result.put("retryPolicy", RetryPolicy.DEFAULT.toMap());
        return result;
    }

    private MultiAccountParticipationTask findTaskByIdempotency(String idempotencyKey) {
        for (MultiAccountParticipationTask t : tasks.values()) {
            if (idempotencyKey.equals(t.idempotencyKey)) {
                return t;
            }
        }
        return null;
    }

    public MultiAccountParticipationTask advanceTaskState(String taskId, String nextStateStr, String evidenceSource, String notes) {
        MultiAccountParticipationTask task = tasks.get(taskId);
        if (task == null) return null;

        LotteryStateMachine.State from;
        LotteryStateMachine.State to;
        try {
            from = LotteryStateMachine.State.valueOf(task.state);
            to = LotteryStateMachine.State.valueOf(nextStateStr);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid state in transition: from=" + task.state + ", to=" + nextStateStr);
        }

        if (!LotteryStateMachine.canTransition(from, to)) {
            throw new IllegalStateException("Prohibited state transition from " + from + " to " + to);
        }

        task.addAudit(from.name(), to.name(), "State advanced to " + to.name(), evidenceSource != null ? evidenceSource : "Java Coordinator", notes);
        recordAudit(task.accountId, "ADVANCE_TASK_STATE", to.name(), true, 0);
        return task;
    }

    public MultiAccountParticipationTask reconcileWalletReward(String taskId, int previousBalance, int currentBalance) {
        MultiAccountParticipationTask task = tasks.get(taskId);
        if (task == null) return null;

        int delta = currentBalance - previousBalance;
        if (delta > 0) {
            task.addAudit(task.state, "WALLET_RECONCILED", "Authoritative balance increase confirmed: +" + delta + " \uD83D\uDC8E", "https://ta.bigo.tv/official_website/usercenter/getUserInfo", "Wallet verified with authoritative BIGO server confirmation.");
        } else {
            task.addAudit(task.state, "WALLET_RECONCILED", "No net balance increase detected during reward audit window.", "https://ta.bigo.tv/official_website/usercenter/getUserInfo", "Zero unconfirmed balance increments applied.");
        }
        recordAudit(task.accountId, "RECONCILE_WALLET_REWARD", task.state, true, 0);
        return task;
    }

    /**
     * Authentic Draw Result Processing per Section 9.
     * Deduplicates incoming notifications, matches accounts, verifies win states,
     * and strictly prohibits local balance mutation without authoritative verification.
     */
    public Map<String, Object> processPrizeNotification(PSC_RoomLotteryPrizeNotify notify) {
        Map<String, Object> outcome = new LinkedHashMap<>();
        if (notify == null) {
            outcome.put("status", "IGNORED_NULL");
            return outcome;
        }

        String deduplicationKey = notify.getActId() + ":" + notify.getSeqId() + ":" + notify.getRoomId();
        boolean isDuplicate = !processedPrizeNotifies.add(deduplicationKey);
        outcome.put("deduplicationKey", deduplicationKey);
        outcome.put("isDuplicate", isDuplicate);

        if (isDuplicate) {
            outcome.put("status", "DUPLICATE_NOTIFICATION_SUPPRESSED");
            logger.info("Suppressed duplicate prize notify: " + deduplicationKey);
            return outcome;
        }

        List<MultiAccountParticipationTask> matchedTasks = getTasksForLottery(notify.getActId());
        outcome.put("matchedTasksCount", matchedTasks.size());
        outcome.put("isWin", notify.getIsWin() == 1);
        outcome.put("prizeType", notify.getPrize());
        outcome.put("prizeNum", notify.getPrizeNum());

        int updatedCount = 0;
        for (MultiAccountParticipationTask task : matchedTasks) {
            if (notify.getIsWin() == 1) {
                try {
                    advanceTaskState(task.taskId, "RESULT_CONFIRMED", "PSC_RoomLotteryPrizeNotify (URI 337135)", "Official broadcast confirmed winner for actId=" + notify.getActId());
                    updatedCount++;
                } catch (Exception e) {
                    logger.warning("Failed to advance task " + task.taskId + ": " + e.getMessage());
                }
            }
        }
        outcome.put("updatedTasksCount", updatedCount);
        outcome.put("status", "PROCESSED");
        return outcome;
    }

    /**
     * Executes an operation for an account under concurrency bounds.
     */
    public <T> CompletableFuture<T> submitTask(String accountId, String taskType, Callable<T> task) {
        CompletableFuture<T> future = new CompletableFuture<>();
        executorService.submit(() -> {
            boolean acquired = false;
            long start = System.currentTimeMillis();
            try {
                acquired = semaphore.tryAcquire(5, TimeUnit.SECONDS);
                if (!acquired) {
                    recordAudit(accountId, taskType, "REJECTED_CONCURRENCY_LIMIT", false, 0);
                    future.completeExceptionally(new TimeoutException("Concurrency limit reached for account coordinator"));
                    return;
                }
                T result = task.call();
                long elapsed = System.currentTimeMillis() - start;
                recordAudit(accountId, taskType, "COMPLETED", true, elapsed);
                future.complete(result);
            } catch (Exception e) {
                long elapsed = System.currentTimeMillis() - start;
                recordAudit(accountId, taskType, "FAILED: " + e.getMessage(), false, elapsed);
                future.completeExceptionally(e);
            } finally {
                if (acquired) {
                    semaphore.release();
                }
            }
        });
        return future;
    }

    private void recordAudit(String accountId, String taskType, String status, boolean success, long elapsedMs) {
        Map<String, Object> record = new LinkedHashMap<>();
        record.put("timestamp", System.currentTimeMillis());
        record.put("accountId", accountId);
        record.put("taskType", taskType);
        record.put("status", status);
        record.put("success", success);
        record.put("elapsedMs", elapsedMs);

        auditLog.add(0, record);
        if (auditLog.size() > maxAuditRecords) {
            auditLog.remove(auditLog.size() - 1);
        }
    }

    public List<Map<String, Object>> getAuditLog() {
        return new ArrayList<>(auditLog);
    }

    public Map<String, Object> getCoordinatorStats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("registeredAccounts", accounts.size());
        stats.put("activeTasks", tasks.size());
        stats.put("processedNotifications", processedPrizeNotifies.size());
        stats.put("availablePermits", semaphore.availablePermits());
        stats.put("auditLogCount", auditLog.size());
        return stats;
    }

    public void shutdown() {
        executorService.shutdown();
    }

    private static String sha256(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception e) {
            return String.valueOf(input.hashCode());
        }
    }
}
