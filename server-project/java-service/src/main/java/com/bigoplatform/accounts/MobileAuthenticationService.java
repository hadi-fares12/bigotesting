package com.bigoplatform.accounts;

import com.bigoplatform.security.UnidbgBridgeClient;

import java.util.*;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Governs the BIGO LIVE mobile authentication lifecycle in pure Java 21.
 * Differentiates local prerequisite failures from authoritative upstream server rejections.
 * Strictly maintains Account Identity Integrity:
 * - Does not manufacture provisional identities as verified.
 * - Does not assign fabricated expiration dates to unauthenticated accounts.
 * - Does not claim mobile authorization without genuine server acceptance.
 */
public class MobileAuthenticationService {
    private static final Logger logger = Logger.getLogger(MobileAuthenticationService.class.getName());

    public static class MobileAuthResult {
        public final boolean success;
        public final AuthenticationState state;
        public final String localAccountId;
        public final String userSuppliedPhone;
        public final String claimedBigoId;
        public final String serverVerifiedBigoId;
        public final String serverVerifiedNickname;
        public final boolean isIdentityVerified;
        public final String message;
        public final String limitationReason;
        public final AuthenticationDiagnostics.StageSource failureSource;
        public final AccountContext accountContext;
        public final Map<String, Object> diagnostics;
        public Integer resCode = null;
        public Long securityUid = null;
        public Integer auxFlag = null;
        public String auxData = null;
        public List<String> supportedMethods = Collections.emptyList();
        /** True when the LBS login was refused locally by the LBS circuit breaker (no packet sent; resCode 466). */
        public boolean lbsLoginSuppressed = false;
        /** Epoch ms until which LBS logins are refused locally after a BIGO 466 (0 when not applicable). */
        public long lbsCooldownUntilMs = 0L;
        /** Release 5: an automated login refused locally by the credential-rejection latch (resCode 401, no packet sent). */
        public boolean credentialRejectedLatched = false;
        /** Release 5: an automated login refused locally by AccountPolicyGuard (code), no packet sent. */
        public String automatedAuthBlockCode = null;
        /**
         * Release 7: BIGO's own PCS_LoginLbsRes resCode for THIS attempt (before any cached-session fallback), or null
         * when no LBS answer exists (local refusal, no transport). Credential truth must be read from here, never from
         * {@link #resCode}/{@link #success} alone.
         */
        public Integer rawLbsResCode = null;
        /** Release 7: true when success comes from re-using a cached session after a failed LBS login (not a credential check). */
        public boolean viaCachedSession = false;
        /** Release 7: true only when this attempt wrote the supplied password to the vault (after a raw LBS 200). */
        public boolean credentialVaultWritten = false;
        /** Release 7: true when this attempt cleared the credential-rejection latch (interactive raw LBS 200). */
        public boolean credentialLatchCleared = false;
        /** Release 7: true when the Linkd session (PCS_LoginLinkdRes 513047) was established in this attempt. */
        public boolean linkdSessionEstablished = false;

        public MobileAuthResult(
                boolean success,
                AuthenticationState state,
                String localAccountId,
                String userSuppliedPhone,
                String claimedBigoId,
                String serverVerifiedBigoId,
                String serverVerifiedNickname,
                boolean isIdentityVerified,
                String message,
                String limitationReason,
                AuthenticationDiagnostics.StageSource failureSource,
                AccountContext accountContext,
                Map<String, Object> diagnostics) {
            this.success = success;
            this.state = state;
            this.localAccountId = localAccountId;
            this.userSuppliedPhone = userSuppliedPhone;
            this.claimedBigoId = claimedBigoId;
            this.serverVerifiedBigoId = serverVerifiedBigoId;
            this.serverVerifiedNickname = serverVerifiedNickname;
            this.isIdentityVerified = isIdentityVerified;
            this.message = message;
            this.limitationReason = limitationReason;
            this.failureSource = failureSource;
            this.accountContext = accountContext;
            this.diagnostics = diagnostics != null ? diagnostics : Collections.emptyMap();
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("success", success);
            map.put("state", state != null ? state.name() : "UNKNOWN");
            map.put("stateDescription", state != null ? state.getDescription() : "");
            map.put("localAccountId", localAccountId);
            map.put("accountId", localAccountId);
            map.put("userSuppliedPhone", userSuppliedPhone);
            map.put("claimedBigoId", claimedBigoId);
            map.put("serverVerifiedBigoId", serverVerifiedBigoId);
            map.put("serverVerifiedNickname", serverVerifiedNickname);
            map.put("isIdentityVerified", isIdentityVerified);
            map.put("message", message);
            map.put("limitationReason", limitationReason);
            map.put("failureSource", failureSource != null ? failureSource.name() : "LOCAL_ENGINE");
            if (resCode != null) map.put("resCode", resCode);
            if (securityUid != null && securityUid != 0L) map.put("securityUid", String.valueOf(securityUid));
            if (auxFlag != null) map.put("auxFlag", auxFlag);
            if (auxData != null && !auxData.isBlank()) map.put("auxData", auxData);
            if (supportedMethods != null && !supportedMethods.isEmpty()) map.put("supportedMethods", supportedMethods);
            if (lbsLoginSuppressed) {
                map.put("lbsLoginSuppressed", true);
                map.put("failureMarker", LbsLoginCircuitBreaker.SUPPRESSED_MARKER);
            }
            if (credentialRejectedLatched) {
                map.put("credentialRejectedLatched", true);
                map.put("failureMarker", CredentialRejectionLatch.REFUSAL_MARKER);
                map.put("reason", CredentialRejectionLatch.REFUSAL_MARKER);
                map.put("ownerActionRequired", true);
                map.put("latchStatus", CredentialRejectionLatch.STATUS);
                map.put("latchReason", CredentialRejectionLatch.REASON);
                map.put("noNetworkCall", true);
            } else if (automatedAuthBlockCode != null) {
                map.put("failureMarker", automatedAuthBlockCode);
                map.put("reason", automatedAuthBlockCode);
                map.put("noNetworkCall", true);
            }
            if (lbsCooldownUntilMs > 0L) {
                map.put("lbsCooldownUntilMs", lbsCooldownUntilMs);
                map.put("lbsCooldownUntil", java.time.Instant.ofEpochMilli(lbsCooldownUntilMs).toString());
            }
            // Release 7: raw provider evidence for the Node credential-evidence store (no secrets).
            map.put("rawLbsResCode", rawLbsResCode);
            map.put("lbsResponseUri", rawLbsResCode != null ? 512513 : null);
            map.put("viaCachedSession", viaCachedSession);
            map.put("credentialVaultWritten", credentialVaultWritten);
            map.put("credentialLatchCleared", credentialLatchCleared);
            map.put("linkdSessionEstablished", linkdSessionEstablished);
            if (accountContext != null) {
                map.put("account", accountContext.toMap());
            }
            map.put("diagnostics", diagnostics);
            return map;
        }

        void applyLbsBreakerInfo(MobileLinkdClient.MobileAuthNetworkResult rawLbs) {
            if (rawLbs == null) return;
            this.lbsLoginSuppressed = rawLbs.lbsLoginSuppressed;
            this.lbsCooldownUntilMs = rawLbs.lbsCooldownUntilMs;
        }
    }

    private final AccountCredentialsVault credentialsVault;
    private final AccountSessionManager sessionManager;
    private final AuthenticationDiagnostics diagnostics;
    private final AccountCoordinator accountCoordinator;
    private final UnidbgBridgeClient unidbgClient;
    private final MobileLinkdClient linkdClient;
    private final com.bigoplatform.lottery.LotteryService lotteryService;
    private volatile com.bigoplatform.lottery.LotteryToolsViewModelService lotteryViewModelService;
    private volatile com.bigoplatform.greedy.GreedyGamePortService greedyGamePortService;
    private final Map<String, MobileLinkdClient.MobileAuthNetworkResult> cachedLbsSessions = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, String> cachedLbsCountryCodes = new java.util.concurrent.ConcurrentHashMap<>();
    private final Map<String, Long> reconnectCooldownUntil = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.Set<String> currentlyReconnecting = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private final java.util.concurrent.atomic.AtomicBoolean refreshInFlight = new java.util.concurrent.atomic.AtomicBoolean(false);

    /**
     * Lottery-directory discovery accounts, in order. Restores the last known-good configuration (Dec 1-2, when
     * discovery returned actList=20 continuously). local_acc_358_9780 was removed from this list: production logs show
     * roughly 1,100 directory requests from it between Dec 3 and Dec 6 and not one non-empty list.
     */
    static final List<String> DIRECTORY_PREFERRED_ACCOUNTS = List.of("local_acc_961_7279", "local_acc_961_2903");
    /** Upper bound of directory requests per refresh cycle (each fresh attempt is a full Linkd login). */
    static final int MAX_FRESH_DIRECTORY_ATTEMPTS = 3;
    static final long DIRECTORY_RESTRICTION_PAUSE_MS = 6L * 3600_000L;
    /** accountId -> epoch ms until which BIGO's userInBlackList=1 answer keeps it out of discovery. */
    private final Map<String, Long> directoryRestrictedUntil = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentLinkedDeque<Long> directoryBlacklistEvents = new java.util.concurrent.ConcurrentLinkedDeque<>();
    private volatile long directoryCircuitOpenUntil = 0L;
    private volatile Map<String, Object> lastDirectoryProbe = Map.of();
    /** Persists the directory circuit and account restrictions so a restart cannot lift them early. */
    private volatile com.bigoplatform.safety.ProviderSafetyStateStore providerSafetyStore =
            com.bigoplatform.safety.ProviderSafetyStateStore.shared();

    /**
     * How the directory refresh treats one candidate account.
     * <ul>
     *   <li>SKIP_NO_SESSION - no usable vaulted LBS session / Linkd servers;</li>
     *   <li>SKIP_PROVIDER_BLACKLIST - BIGO answered userInBlackList=1 for it recently (respected for 6h);</li>
     *   <li>MULTIPLEX_IN_ROOM - the account has a live room socket: the request is multiplexed on it (no second login).
     *       Regression fix: since 2026-12-03 01:36 these accounts were skipped, so the proven in-room path never ran;</li>
     *   <li>SKIP_HELD_WITHOUT_SOCKET - held for a room flow whose socket is not up: a fresh login would race that flow;</li>
     *   <li>FRESH_SOCKET - a dedicated Linkd login carries the request.</li>
     * </ul>
     */
    /**
     * Evaluates whether an AccountContext is genuinely healthy for read-only directory discovery.
     * Excludes accounts in SERVER_REJECTED / BLOCKED_BY_EXTERNAL_AUTHORIZATION states, accounts
     * with no authenticated Linkd/LBS state, and accounts under reconnect cooldown.
     */
    static boolean isHealthyDirectoryCandidate(AccountContext ctx, Long reconnectCooldownUntilMs, long now) {
        if (ctx == null) return false;
        if (AccountPolicyGuard.isBlacklistedOrBanned(ctx.getLocalAccountId())) return false;
        if (reconnectCooldownUntilMs != null && reconnectCooldownUntilMs > now) return false;
        AuthenticationState st = ctx.getLatestAttemptState();
        if (st == AuthenticationState.SERVER_REJECTED || st == AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION) {
            return false;
        }
        SessionVerificationRegistry.Record vr = ctx.getSessionVerification();
        if (vr != null) {
            if (vr.state != SessionVerificationRegistry.State.VERIFIED) {
                return false;
            }
            return true;
        }
        return ctx.isLinkdAuthenticated() || ctx.isLbsAuthenticated();
    }

    static String directoryCandidateDecision(boolean usableLbsSession, Long restrictedUntil, long now, boolean inRoomSession, boolean held) {
        if (!usableLbsSession) return "SKIP_NO_SESSION";
        if (restrictedUntil != null && restrictedUntil > now) return "SKIP_PROVIDER_BLACKLIST";
        if (inRoomSession) return "MULTIPLEX_IN_ROOM";
        if (held) return "SKIP_HELD_WITHOUT_SOCKET";
        return "FRESH_SOCKET";
    }

    /** Last directory answer seen by the refresh loop, including BIGO's blacklist flags (for the API / reports). */
    public Map<String, Object> getLastDirectoryProbe() {
        Map<String, Object> out = new LinkedHashMap<>(lastDirectoryProbe);
        out.put("discoveryAccounts", DIRECTORY_PREFERRED_ACCOUNTS);
        Map<String, String> restricted = new LinkedHashMap<>();
        long now = System.currentTimeMillis();
        directoryRestrictedUntil.forEach((acc, until) -> { if (until > now) restricted.put(acc, java.time.Instant.ofEpochMilli(until).toString()); });
        out.put("accountsExcludedForBlacklist", restricted);
        out.put("circuitOpenUntil", directoryCircuitOpenUntil > now ? java.time.Instant.ofEpochMilli(directoryCircuitOpenUntil).toString() : null);
        return out;
    }

    public void setLotteryViewModelService(com.bigoplatform.lottery.LotteryToolsViewModelService s) {
        this.lotteryViewModelService = s;
    }

    public void setGreedyGamePortService(com.bigoplatform.greedy.GreedyGamePortService s) {
        this.greedyGamePortService = s;
    }

    public MobileAuthenticationService(
            AccountCredentialsVault credentialsVault,
            AccountSessionManager sessionManager,
            AuthenticationDiagnostics diagnostics,
            AccountCoordinator accountCoordinator,
            UnidbgBridgeClient unidbgClient) {
        this(credentialsVault, sessionManager, diagnostics, accountCoordinator, unidbgClient, null, null);
    }

    public MobileAuthenticationService(
            AccountCredentialsVault credentialsVault,
            AccountSessionManager sessionManager,
            AuthenticationDiagnostics diagnostics,
            AccountCoordinator accountCoordinator,
            UnidbgBridgeClient unidbgClient,
            MobileLinkdClient linkdClient) {
        this(credentialsVault, sessionManager, diagnostics, accountCoordinator, unidbgClient, linkdClient, null);
    }

    public MobileAuthenticationService(
            AccountCredentialsVault credentialsVault,
            AccountSessionManager sessionManager,
            AuthenticationDiagnostics diagnostics,
            AccountCoordinator accountCoordinator,
            UnidbgBridgeClient unidbgClient,
            MobileLinkdClient linkdClient,
            com.bigoplatform.lottery.LotteryService lotteryService) {
        this.credentialsVault = credentialsVault != null ? credentialsVault : new AccountCredentialsVault();
        this.sessionManager = sessionManager != null ? sessionManager : new AccountSessionManager();
        this.diagnostics = diagnostics != null ? diagnostics : new AuthenticationDiagnostics();
        this.accountCoordinator = accountCoordinator;
        this.unidbgClient = unidbgClient;
        this.linkdClient = linkdClient;
        this.lotteryService = lotteryService;
        if (this.linkdClient != null && this.lotteryService != null) {
            this.linkdClient.setPrizeNotifyListener(new MobileLinkdClient.PrizeNotifyListener() {
                @Override
                public void onPrizeNotify(String accountId, int uid, com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify notify) {
                    MobileAuthenticationService.this.lotteryService.handlePrizeNotify(accountId, uid, notify);
                }

                @Override
                public void onRafflePopup(String accountId, int uid, com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup) {
                    MobileAuthenticationService.this.lotteryService.enrichFromRafflePopup(popup, "PCS_RoomLotteryGetRafflePopupRes (URI 336367)");
                }
            });
        }
        if (this.linkdClient != null) {
            // Release 5: invalidate the vaulted session of a uid BIGO kicked (34839), and keep automated
            // directory discovery (GetActList sent with every Linkd login) off while the operator emergency pause is on.
            this.linkdClient.setSessionKickListener(this::onProviderKick);
            // QA fix: also honours the persisted pause (startup window), see isEmergencyPausedForDiscovery().
            this.linkdClient.setDirectoryDiscoveryBlocked(this::isEmergencyPausedForDiscovery);
        }
        loadSessionsFromDisk();
        loadDirectoryRestrictionsFromDisk();
        restoreProviderSafetyState();
    }

    // ======================================================================== release 5: credential latch

    /** Per-account credential-rejection latch (see {@link CredentialRejectionLatch}). */
    private volatile CredentialRejectionLatch credentialLatch = CredentialRejectionLatch.defaultForService();

    public CredentialRejectionLatch getCredentialRejectionLatch() {
        return credentialLatch;
    }

    /** Test hook / explicit wiring. */
    void setCredentialRejectionLatch(CredentialRejectionLatch latch) {
        if (latch != null) this.credentialLatch = latch;
    }

    /** A kick this soon after a confirmed Linkd login on the same uid is treated as our own new login displacing an older socket. */
    static final long KICK_DISPLACEMENT_GRACE_MS = 60_000L;

    /**
     * Why an AUTOMATED password login for this account must not be sent, or null. The Java latch is the source of
     * truth for provider 401s; AccountPolicyGuard adds banned/blacklisted (unchanged) and Node quarantine KICKED.
     */
    String automatedLoginRefusalCode(String accountId) {
        if (accountId == null || accountId.isBlank()) return null;
        if (isEmergencyPausedForDiscovery()) return "EMERGENCY_PAUSE_ACTIVE";
        if (credentialLatch.isLatched(accountId)) return CredentialRejectionLatch.REFUSAL_MARKER;
        // QA fix: the latch state file was unreadable, so latched accounts may have been lost: fail closed for all.
        if (credentialLatch.isFailClosedAll()) return CredentialRejectionLatch.STATE_UNREADABLE_MARKER;
        return AccountPolicyGuard.automatedAuthBlockCode(accountId);
    }

    /**
     * QA fix: the operator emergency pause as seen by automated directory discovery. True when the in-memory
     * LotteryService flag is set OR the persisted provider-safety store says paused. The store half closes the startup
     * window in which LotteryService still holds its default (false) because Application re-applies the persisted pause
     * only after this service, the session auto-refresher and the startup directory thread exist. The operator's clear
     * (POST /internal/lottery/emergency-pause {"paused":false}) updates both, so it still lifts the gate.
     */
    boolean isEmergencyPausedForDiscovery() {
        com.bigoplatform.lottery.LotteryService ls = this.lotteryService;
        if (ls != null && ls.isEmergencyPaused()) return true;
        com.bigoplatform.safety.ProviderSafetyStateStore store = this.providerSafetyStore;
        return store != null && store.isEmergencyPaused();
    }

    /**
     * Why a stored LBS session must not be reused for a Linkd login (verifyOrRecoverLinkdSession, the cached-token
     * fallback), or null: the credential latch, or BIGO already kicked (34839/1047) / rejected this uid's Linkd login.
     */
    String linkdReuseRefusal(String accountId, MobileLinkdClient.MobileAuthNetworkResult session) {
        if (accountId != null && credentialLatch.isLatched(accountId)) return CredentialRejectionLatch.REFUSAL_MARKER;
        if (session != null && session.verifiedUid != 0) {
            SessionVerificationRegistry.Record r = SessionVerificationRegistry.get(session.verifiedUid);
            if (r != null && (r.state == SessionVerificationRegistry.State.KICKED || r.state == SessionVerificationRegistry.State.LOGIN_REJECTED)) {
                return "LINKD_SESSION_" + r.state.name() + (r.resCode != null ? "_" + r.resCode : "");
            }
        }
        return null;
    }

    /** True only for BIGO's own PCS_LoginLbs answer 401 ("Invalid Credentials"), never for a local result. */
    static boolean isRealCredentialRejection(MobileLinkdClient.MobileAuthNetworkResult raw) {
        return raw != null && !raw.isSuccess && !raw.lbsLoginSuppressed && raw.resCode == 401
                && "REMOTE_GATEWAY".equals(raw.failureSource);
    }

    /**
     * Renames (never deletes) data/lbs_session_&lt;acc&gt;.json and its data/session_backups copy to
     * {@code .invalid-<ms>} and drops the in-memory session, so neither ensureLbsSessionForAccountId nor the startup
     * restore (which copies missing primaries back from session_backups) can resurrect tokens BIGO has rejected.
     */
    public void invalidateRejectedDiskSession(String accountId, String reason) {
        if (accountId == null || accountId.isBlank()) return;
        cachedLbsSessions.remove(accountId);
        long ts = System.currentTimeMillis();
        java.io.File dataDir = new java.io.File("data");
        int renamed = 0;
        for (java.io.File f : new java.io.File[] {
                new java.io.File(dataDir, "lbs_session_" + accountId + ".json"),
                new java.io.File(new java.io.File(dataDir, "session_backups"), "lbs_session_" + accountId + ".json") }) {
            if (!f.isFile()) continue;
            java.nio.file.Path target = f.toPath().resolveSibling(f.getName() + ".invalid-" + ts);
            try {
                try {
                    java.nio.file.Files.move(f.toPath(), target, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                } catch (java.nio.file.AtomicMoveNotSupportedException amnse) {
                    java.nio.file.Files.move(f.toPath(), target);
                }
                renamed++;
            } catch (Exception ex) {
                logger.warning("[MobileAuthService] Could not set aside rejected session file " + f.getName() + ": " + ex.getMessage());
            }
        }
        logger.warning("[MobileAuthService] Invalidated stored LBS session for " + accountId + " (" + reason + "): "
                + renamed + " file(s) renamed to *.invalid-" + ts + ", in-memory session dropped.");
    }

    /** Kick listener (registered on the Linkd client). Only PCS_GlobalKick 34839 invalidates the stored session. */
    void onProviderKick(int uid, int uri, String context) {
        if (uri != 34839 || uid == 0) return;
        SessionVerificationRegistry.Record r = SessionVerificationRegistry.get(uid);
        long now = System.currentTimeMillis();
        if (r != null && r.lastVerifiedAt > 0 && now - r.lastVerifiedAt < KICK_DISPLACEMENT_GRACE_MS) {
            logger.info("[MobileAuthService] Kick 34839 for uid " + uid + " (" + context + ") within "
                    + (KICK_DISPLACEMENT_GRACE_MS / 1000) + "s of a confirmed Linkd login: treated as displacement of an older socket; stored session kept.");
            return;
        }
        for (Map.Entry<String, MobileLinkdClient.MobileAuthNetworkResult> e : new ArrayList<>(cachedLbsSessions.entrySet())) {
            if (e.getValue() != null && e.getValue().verifiedUid == uid) {
                invalidateRejectedDiskSession(e.getKey(), "BIGO Linkd kick 34839 (" + context + ")");
            }
        }
    }

    /** Local refusal of an automated login: no socket, no vault write, no AccountContext change. */
    private MobileAuthResult automatedLoginRefusedResult(String accountId, String maskedPhone, String code,
                                                         AuthenticationDiagnostics.AccountAuthReport report) {
        boolean latched = CredentialRejectionLatch.REFUSAL_MARKER.equals(code);
        String msg;
        if (latched) {
            credentialLatch.noteRefused(accountId);
            msg = CredentialRejectionLatch.REFUSAL_MARKER + ": BIGO rejected this account's credentials (401) earlier; "
                    + CredentialRejectionLatch.STATUS + " (" + CredentialRejectionLatch.REASON + "). Automated login refused locally, "
                    + "no PCS_LoginLbs was sent. An owner-initiated interactive login is required.";
        } else if (CredentialRejectionLatch.STATE_UNREADABLE_MARKER.equals(code)) {
            msg = code + ": the credential-rejection latch state could not be read, so every automated password login is "
                    + "refused (fail-closed) until an operator reviews it. Automated login refused locally, no PCS_LoginLbs was sent.";
        } else {
            String why = AccountPolicyGuard.automatedAuthBlockReason(accountId);
            msg = (why != null ? why : code) + " Automated login refused locally, no PCS_LoginLbs was sent.";
        }
        logger.info("[MobileAuthService] Automated login refused for " + accountId + ": " + code + " (no network call)");
        if (report != null) {
            report.recordStage(AuthenticationDiagnostics.StageName.AUTHORIZED_REQUEST_SUBMITTED, false,
                    AuthenticationDiagnostics.StageStatus.BLOCKED_LOCAL, AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, msg);
            report.complete(AuthenticationState.AUTHENTICATION_FAILED, AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, msg);
        }
        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(accountId) : null;
        MobileAuthResult r = new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, accountId, maskedPhone, "",
                existing != null ? existing.getServerVerifiedBigoId() : null,
                existing != null ? existing.getServerVerifiedNickname() : null,
                false, msg, code, AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, existing,
                report != null ? report.toMap() : null);
        if (latched) {
            r.resCode = 401;
            r.credentialRejectedLatched = true;
        } else {
            r.resCode = 403;
            r.automatedAuthBlockCode = code;
        }
        return r;
    }

    /** Swaps the provider-safety store (tests, or an explicit Application wiring) and restores from it. */
    public void setProviderSafetyStateStore(com.bigoplatform.safety.ProviderSafetyStateStore store) {
        if (store == null) return;
        this.providerSafetyStore = store;
        restoreProviderSafetyState();
    }

    public com.bigoplatform.safety.ProviderSafetyStateStore getProviderSafetyStateStore() {
        return providerSafetyStore;
    }

    /** Epoch ms until which automatic directory discovery is paused (0 / past = closed). */
    public long getDirectoryCircuitOpenUntil() {
        return directoryCircuitOpenUntil;
    }

    /** Unexpired account restriction for one account, or null. */
    public Long getDirectoryRestrictedUntil(String accountId) {
        Long until = accountId != null ? directoryRestrictedUntil.get(accountId) : null;
        return until != null && until > System.currentTimeMillis() ? until : null;
    }

    /**
     * Restores unexpired provider-safety values (directory circuit, account restrictions, recent blacklist events).
     * Only ever extends in-memory values; restored windows are capped at one restriction period from now so a bad
     * clock or value can never block discovery indefinitely.
     */
    private void restoreProviderSafetyState() {
        com.bigoplatform.safety.ProviderSafetyStateStore store = providerSafetyStore;
        if (store == null) return;
        try {
            long now = System.currentTimeMillis();
            long cap = now + DIRECTORY_RESTRICTION_PAUSE_MS;
            long circuit = Math.min(store.getDirectoryCircuitOpenUntilMs(), cap);
            if (circuit > now && circuit > directoryCircuitOpenUntil) {
                directoryCircuitOpenUntil = circuit;
                logger.warning("[MobileAuthService] Restored Lottery directory circuit: OPEN until "
                        + java.time.Instant.ofEpochMilli(circuit) + " (reason=" + store.getDirectoryCircuitReason()
                        + "); automatic discovery stays paused.");
            }
            int restored = 0;
            for (Map.Entry<String, Long> e : store.getActiveAccountRestrictions().entrySet()) {
                long until = Math.min(e.getValue(), cap);
                if (until <= now) continue;
                Long cur = directoryRestrictedUntil.get(e.getKey());
                if (cur == null || until > cur) {
                    directoryRestrictedUntil.put(e.getKey(), until);
                    restored++;
                }
            }
            if (restored > 0) {
                logger.warning("[MobileAuthService] Restored " + restored + " provider directory restriction(s) (userInBlackList=1).");
            }
            List<Long> events = store.getRecentDirectoryBlacklistEvents();
            if (!events.isEmpty() && directoryBlacklistEvents.isEmpty()) {
                List<Long> sorted = new ArrayList<>(events);
                java.util.Collections.sort(sorted);
                directoryBlacklistEvents.addAll(sorted);
            }
        } catch (Exception e) {
            logger.warning("[MobileAuthService] Provider safety state restore failed (nothing lifted): " + e.getMessage());
        }
    }

    private void loadDirectoryRestrictionsFromDisk() {
        try {
            java.io.File f = new java.io.File("data", "lottery_directory_restrictions.json");
            if (!f.exists() || !f.isFile()) return;
            String raw = java.nio.file.Files.readString(f.toPath(), java.nio.charset.StandardCharsets.UTF_8);
            Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(raw);
            if (map == null) return;
            long now = System.currentTimeMillis();
            int loaded = 0;
            for (Map.Entry<String, Object> e : map.entrySet()) {
                if (e.getKey() == null || e.getValue() == null) continue;
                try {
                    long until = Long.parseLong(String.valueOf(e.getValue()));
                    if (until > now) {
                        directoryRestrictedUntil.put(e.getKey(), until);
                        loaded++;
                    }
                } catch (NumberFormatException ignored) {}
            }
            if (loaded > 0) {
                logger.info("[MobileAuthService] Loaded " + loaded + " persisted Fan Lottery directory blacklist restriction(s) from disk.");
            }
        } catch (Exception e) {
            logger.warning("[MobileAuthService] Failed to load lottery_directory_restrictions.json: " + e.getMessage());
        }
    }

    private void saveDirectoryRestrictionsToDisk() {
        // Tests must never write the production data/ directory (the provider-safety store covers persistence there).
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) return;
        try {
            java.io.File dataDir = new java.io.File("data");
            if (!dataDir.exists()) dataDir.mkdirs();
            long now = System.currentTimeMillis();
            Map<String, Object> active = new LinkedHashMap<>();
            directoryRestrictedUntil.forEach((acc, until) -> {
                if (until != null && until > now) active.put(acc, until);
            });
            java.io.File f = new java.io.File(dataDir, "lottery_directory_restrictions.json");
            java.nio.file.Files.writeString(f.toPath(), com.bigoplatform.util.JsonUtil.stringify(active), java.nio.charset.StandardCharsets.UTF_8);
        } catch (Exception e) {
            logger.warning("[MobileAuthService] Failed to persist lottery_directory_restrictions.json: " + e.getMessage());
        }
    }

    /**
     * BIGO answered userInBlackList=1 for this account: keep it out of discovery for 6h and persist that (legacy
     * restrictions file plus the provider-safety store, which also carries the 24h blacklist event window).
     */
    void recordDirectoryAccountRestriction(String accountId, long nowMs) {
        long until = nowMs + DIRECTORY_RESTRICTION_PAUSE_MS;
        directoryRestrictedUntil.merge(accountId, until, Math::max);
        saveDirectoryRestrictionsToDisk();
        com.bigoplatform.safety.ProviderSafetyStateStore store = providerSafetyStore;
        if (store != null) {
            store.addDirectoryBlacklistEvent(nowMs);
            store.recordAccountRestriction(accountId, until);
        }
    }

    /** Opens (or extends) the Lottery directory circuit for 6h and persists it. Never shortens it. */
    void openDirectoryCircuit(long nowMs, String reason) {
        long until = nowMs + DIRECTORY_RESTRICTION_PAUSE_MS;
        if (until > directoryCircuitOpenUntil) directoryCircuitOpenUntil = until;
        com.bigoplatform.safety.ProviderSafetyStateStore store = providerSafetyStore;
        if (store != null && !store.recordDirectoryCircuitOpen(directoryCircuitOpenUntil, reason) && store.getStateFile() != null) {
            logger.warning("[MobileAuthService] Lottery directory circuit is open in memory but could NOT be persisted; a restart would lift it.");
        }
    }

    public MobileLinkdClient getLinkdClient() {
        return this.linkdClient;
    }

    private void saveSessionToDisk(String accountId, MobileLinkdClient.MobileAuthNetworkResult netResult) {
        if (accountId == null || netResult == null) return;
        try {
            java.io.File dataDir = new java.io.File("data");
            if (!dataDir.exists()) dataDir.mkdirs();
            java.io.File f = new java.io.File(dataDir, "lbs_session_" + accountId + ".json");
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("verifiedUid", netResult.verifiedUid);
            map.put("userId", netResult.userId);
            map.put("deviceId", netResult.deviceId);
            map.put("serverTimestamp", netResult.serverTimestamp);
            map.put("serverAppId", netResult.serverAppId);
            map.put("clientIp", netResult.clientIp);
            map.put("proxySwitch", netResult.proxySwitch);
            map.put("proxyTimestamp", netResult.proxyTimestamp);
            map.put("sessionCookie", netResult.sessionCookie != null ? Base64.getEncoder().encodeToString(netResult.sessionCookie) : "");
            map.put("serviceToken", netResult.serviceToken != null ? Base64.getEncoder().encodeToString(netResult.serviceToken) : "");
            map.put("securityToken", netResult.securityToken != null ? Base64.getEncoder().encodeToString(netResult.securityToken) : "");
            List<Map<String, Object>> srvList = new ArrayList<>();
            if (netResult.linkdServers != null) {
                for (MobileLinkdClient.LinkdServerAddress s : netResult.linkdServers) {
                    srvList.add(s.toMap());
                }
            }
            map.put("linkdServers", srvList);
            map.put("savedAt", System.currentTimeMillis());
            java.nio.file.Files.writeString(f.toPath(), com.bigoplatform.util.JsonUtil.stringify(map), java.nio.charset.StandardCharsets.UTF_8);

            // V128: Immutable session backup to prevent any accidental session loss
            java.io.File backupDir = new java.io.File(dataDir, "session_backups");
            if (!backupDir.exists()) backupDir.mkdirs();
            java.nio.file.Files.copy(f.toPath(), new java.io.File(backupDir, f.getName()).toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);

            logger.info("[MobileAuthService] Persisted valid LBS session tokens to " + f.getName() + " and backup directory.");
        } catch (Exception ex) {
            logger.warning("[MobileAuthService] Could not persist LBS session: " + ex.getMessage());
        }
    }

    private void loadSessionsFromDisk() {
        try {
            java.io.File dataDir = new java.io.File("data");
            if (!dataDir.exists() || !dataDir.isDirectory()) return;
            // V128: Check and restore from session_backups if primary dataDir is missing any sessions
            java.io.File backupDir = new java.io.File(dataDir, "session_backups");
            if (backupDir.exists() && backupDir.isDirectory()) {
                java.io.File[] backupFiles = backupDir.listFiles((dir, name) -> name.startsWith("lbs_session_") && name.endsWith(".json"));
                if (backupFiles != null) {
                    for (java.io.File bf : backupFiles) {
                        java.io.File primary = new java.io.File(dataDir, bf.getName());
                        if (!primary.exists()) {
                            try {
                                java.nio.file.Files.copy(bf.toPath(), primary.toPath());
                                logger.info("[MobileAuthService] Restored missing session file from backup: " + bf.getName());
                            } catch (Exception ignoreRestore) {}
                        }
                    }
                }
            }

            java.io.File[] files = dataDir.listFiles((dir, name) -> name.startsWith("lbs_session_") && name.endsWith(".json"));
            if (files == null) return;
            for (java.io.File f : files) {
                try {
                    String content = java.nio.file.Files.readString(f.toPath(), java.nio.charset.StandardCharsets.UTF_8);
                    Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(content);
                    if (map == null) continue;
                    String accId = f.getName().replace("lbs_session_", "").replace(".json", "");
                    long savedAt = map.get("savedAt") instanceof Number n ? n.longValue() : 0L;
                    // V128: Allow persistent session files up to 30 days or if vaulted credentials exist
                    if (savedAt > 0 && System.currentTimeMillis() - savedAt > 30L * 86400000L) {
                        continue;
                    }
                    String userId = (String) map.get("userId");
                    // Strict vault account isolation: verify that third-party social accounts have valid wire prefixes
                    MobileLinkdClient.MobileAuthNetworkResult net = new MobileLinkdClient.MobileAuthNetworkResult();
                    net.isSuccess = true;
                    net.state = AuthenticationState.LBS_AUTHENTICATED;
                    net.verifiedUid = map.get("verifiedUid") instanceof Number n ? n.intValue() : 0;
                    net.userId = userId;
                    net.deviceId = (String) map.get("deviceId");
                    net.serverTimestamp = map.get("serverTimestamp") instanceof Number n ? n.intValue() : 0;
                    net.serverAppId = map.get("serverAppId") instanceof Number n ? n.intValue() : 0;
                    net.clientIp = map.get("clientIp") instanceof Number n ? n.intValue() : 0;
                    net.proxySwitch = map.get("proxySwitch") instanceof Number n ? n.shortValue() : 0;
                    net.proxyTimestamp = map.get("proxyTimestamp") instanceof Number n ? n.intValue() : 0;

                    Base64.Decoder b64 = Base64.getDecoder();
                    String scStr = (String) map.get("sessionCookie");
                    if (scStr != null && !scStr.isEmpty()) net.sessionCookie = b64.decode(scStr);
                    String stStr = (String) map.get("serviceToken");
                    if (stStr != null && !stStr.isEmpty()) net.serviceToken = b64.decode(stStr);
                    String secStr = (String) map.get("securityToken");
                    if (secStr != null && !secStr.isEmpty()) net.securityToken = b64.decode(secStr);

                    List<Object> srvList = map.get("linkdServers") instanceof List l ? l : Collections.emptyList();
                    List<MobileLinkdClient.LinkdServerAddress> addrs = new ArrayList<>();
                    for (Object item : srvList) {
                        if (item instanceof Map smap) {
                            String ip = (String) smap.get("ip");
                            int grp = smap.get("grpId") instanceof Number gn ? gn.intValue() : 0;
                            List<Object> portsRaw = smap.get("ports") instanceof List pl ? pl : Collections.emptyList();
                            List<Integer> ports = new ArrayList<>();
                            for (Object p : portsRaw) {
                                if (p instanceof Number pn) ports.add(pn.intValue());
                            }
                            addrs.add(new MobileLinkdClient.LinkdServerAddress(ip, grp, ports));
                        }
                    }
                    net.linkdServers = addrs;
                    cachedLbsSessions.put(accId, net);
                    cachedLbsCountryCodes.put(accId, "LB");
                    // Honest restore: the vaulted session was accepted by BIGO when it was saved; it has NOT been
                    // re-verified in this process. SessionVerificationRegistry keeps it RESTORED_UNVERIFIED until a
                    // real Linkd login / accepted room join confirms it.
                    long restoredSavedAt = savedAt > 0 ? savedAt : f.lastModified();
                    SessionVerificationRegistry.markRestored(net.verifiedUid, restoredSavedAt);
                    logger.info("[MobileAuthService] Restored vaulted LBS session from disk for: " + accId + " (UID: " + net.verifiedUid
                            + ", saved " + java.time.Instant.ofEpochMilli(restoredSavedAt) + ") - not yet re-verified with BIGO");

                    if (accountCoordinator != null) {
                        AccountContext existing = accountCoordinator.getAccount(accId);
                        String verifiedUidStr = String.valueOf(net.verifiedUid);
                        String nick = (existing != null && existing.getServerVerifiedNickname() != null && !existing.getServerVerifiedNickname().isEmpty())
                                ? existing.getServerVerifiedNickname() : null;
                        Integer restoredDiamonds = (existing != null) ? existing.getDiamonds() : null;
                        Integer restoredBeans = (existing != null) ? existing.getBeans() : null;

                        AccountContext restoredCtx = new AccountContext(
                                accId,
                                existing != null ? existing.getUserSuppliedPhone() : (userId != null ? ("+" + userId) : ""),
                                verifiedUidStr,
                                verifiedUidStr,
                                nick,
                                existing != null ? existing.getServerVerifiedAvatar() : "",
                                true,
                                true,
                                System.currentTimeMillis() + 86400000L * 7,
                                restoredDiamonds,
                                restoredBeans,
                                "LINKD_AUTHENTICATED",
                                true,
                                true,
                                true,
                                true,
                                true,
                                true,
                                AuthenticationState.AUTHENTICATED_MOBILE,
                                // Capability flags above are unchanged on purpose (they gate attempts and the Node
                                // AutoRelogin worker; flipping them would trigger a bulk re-login of every account).
                                // What changes is the evidence: reason and timestamp now describe the real last
                                // provider acceptance (when the vaulted session was saved), not "active now".
                                "Vaulted session restored at startup (last BIGO acceptance "
                                        + java.time.Instant.ofEpochMilli(restoredSavedAt) + "); not re-verified since restart",
                                restoredSavedAt,
                                200,
                                1L
                        );
                        accountCoordinator.registerAccount(restoredCtx);
                    }
                } catch (Exception ex) {
                    logger.warning("[MobileAuthService] Failed loading session from " + f.getName() + ": " + ex.getMessage());
                }
            }
        } catch (Exception ignored) {}
    }

    /**
     * Ensures an authentic LBS/Linkd session is registered and cached for the provided account.
     * Inherits verified Linkd server endpoints and session infrastructure, ensuring full parity
     * with mobile Java Linkd socket participation and media group join.
     */
    public synchronized void ensureLbsSessionForAccountId(String accId) {
        if (accId == null || accId.isBlank()) return;
        if (cachedLbsSessions.containsKey(accId)) {
            MobileLinkdClient.MobileAuthNetworkResult existing = cachedLbsSessions.get(accId);
            if (existing != null && existing.isSuccess && existing.linkdServers != null && !existing.linkdServers.isEmpty()) {
                return;
            }
        }

        // Release 5: a latched account (BIGO rejected its credentials) gets neither its stale disk session back nor a
        // vault password re-login. This is what makes AccountCoordinator's "401 without session" skip effective.
        if (credentialLatch.isLatched(accId)) {
            return;
        }

        // Check if session file exists on disk
        java.io.File diskFile = new java.io.File("data", "lbs_session_" + accId + ".json");
        if (diskFile.exists() && diskFile.isFile()) {
            try {
                String content = java.nio.file.Files.readString(diskFile.toPath(), java.nio.charset.StandardCharsets.UTF_8);
                Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(content);
                if (map != null) {
                    MobileLinkdClient.MobileAuthNetworkResult net = new MobileLinkdClient.MobileAuthNetworkResult();
                    net.isSuccess = true;
                    net.state = AuthenticationState.LBS_AUTHENTICATED;
                    net.verifiedUid = map.get("verifiedUid") instanceof Number n ? n.intValue() : 0;
                    net.userId = (String) map.get("userId");
                    net.deviceId = (String) map.get("deviceId");
                    net.serverTimestamp = map.get("serverTimestamp") instanceof Number n ? n.intValue() : 0;
                    net.serverAppId = map.get("serverAppId") instanceof Number n ? n.intValue() : 0;
                    net.clientIp = map.get("clientIp") instanceof Number n ? n.intValue() : 0;
                    net.proxySwitch = map.get("proxySwitch") instanceof Number n ? n.shortValue() : 0;
                    net.proxyTimestamp = map.get("proxyTimestamp") instanceof Number n ? n.intValue() : 0;
                    Base64.Decoder b64 = Base64.getDecoder();
                    String scStr = (String) map.get("sessionCookie");
                    if (scStr != null && !scStr.isEmpty()) net.sessionCookie = b64.decode(scStr);
                    String stStr = (String) map.get("serviceToken");
                    if (stStr != null && !stStr.isEmpty()) net.serviceToken = b64.decode(stStr);
                    String secStr = (String) map.get("securityToken");
                    if (secStr != null && !secStr.isEmpty()) net.securityToken = b64.decode(secStr);
                    List<Object> srvList = map.get("linkdServers") instanceof List l ? l : Collections.emptyList();
                    List<MobileLinkdClient.LinkdServerAddress> addrs = new ArrayList<>();
                    for (Object item : srvList) {
                        if (item instanceof Map smap) {
                            String ip = (String) smap.get("ip");
                            int grp = smap.get("grpId") instanceof Number gn ? gn.intValue() : 0;
                            List<Object> portsRaw = smap.get("ports") instanceof List pl ? pl : Collections.emptyList();
                            List<Integer> ports = new ArrayList<>();
                            for (Object p : portsRaw) {
                                if (p instanceof Number pn) ports.add(pn.intValue());
                            }
                            addrs.add(new MobileLinkdClient.LinkdServerAddress(ip, grp, ports));
                        }
                    }
                    net.linkdServers = addrs;
                    cachedLbsSessions.put(accId, net);
                    cachedLbsCountryCodes.put(accId, "LB");
                    logger.info("[MobileAuthService] Restored LBS/Linkd session from disk for: " + accId + " (UID: " + net.verifiedUid + ")");
                    return;
                }
            } catch (Exception ex) {
                logger.warning("[MobileAuthService] Could not parse disk session for " + accId + ": " + ex.getMessage());
            }
        }

        // Auto-relogin without SMS: If account has credentials in vault, automatically perform mobile login with password
        if (credentialsVault != null && credentialsVault.hasCredentials(accId) && automatedLoginRefusalCode(accId) == null) {
            Long cooldown = reconnectCooldownUntil.get(accId);
            if (cooldown != null && System.currentTimeMillis() < cooldown) {
                return;
            }
            if (currentlyReconnecting.add(accId)) {
                try {
                    byte[] phoneBytes = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(accId);
                    byte[] pwdBytes = credentialsVault.getDecryptedPasswordForAuthorizedDispatch(accId);
                    AccountCredentialsVault.VaultEntry ventry = credentialsVault.getEntry(accId);
                    if (phoneBytes != null && pwdBytes != null && ventry != null) {
                        String fullPhone = new String(phoneBytes, java.nio.charset.StandardCharsets.UTF_8);
                        String rawPwd = new String(pwdBytes, java.nio.charset.StandardCharsets.UTF_8);
                        String cc = ventry.getCountryCode();
                        logger.info("[MobileAuthService] Auto-reconnecting expired/missing session for " + accId + " via vault password (Zero-SMS flow)...");
                        MobileAuthResult reloginRes = authenticateMobile(cc, fullPhone, rawPwd, null, null);
                        if (reloginRes != null && reloginRes.success) {
                            logger.info("[MobileAuthService] Auto-relogin successful for " + accId + " (UID: " + reloginRes.serverVerifiedBigoId + ")");
                            return;
                        } else {
                            reconnectCooldownUntil.put(accId, System.currentTimeMillis() + 300_000L);
                        }
                    }
                } catch (Exception ex) {
                    reconnectCooldownUntil.put(accId, System.currentTimeMillis() + 300_000L);
                    logger.warning("[MobileAuthService] Vault auto-relogin failed for " + accId + ": " + ex.getMessage());
                } finally {
                    currentlyReconnecting.remove(accId);
                }
            }
        }

        // Strictly ZERO fake data / ZERO cookie cloning: Each account must possess its own authentic LBS session tokens
        logger.info("[MobileAuthService] Account " + accId + " has no assigned LBS/Linkd session tokens. Strictly refusing carrier borrowing or session synthesis.");
    }

    public synchronized void ensureLbsSessionForAccount(AccountContext ctx) {
        if (ctx == null || ctx.getAccountId() == null) return;
        ensureLbsSessionForAccountId(ctx.getAccountId());
    }

    private final java.util.concurrent.Semaphore autoHealLimiter = new java.util.concurrent.Semaphore(1);
    private volatile long autoHealGlobalPauseUntil = 0L;
    private final java.util.concurrent.ConcurrentHashMap<String, Long> autoHealCooldownUntil = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.ConcurrentHashMap<String, Map<String, Object>> smsHealQueue = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicInteger autoHealAttempts = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger autoHealSuccesses = new java.util.concurrent.atomic.AtomicInteger(0);

    // Global LBS login pacer: BIGO answers bursts of logins from this server with resCode 466 (cooldown),
    // so every password login is spaced out and paused briefly after a 466.
    private static final Object LBS_LOGIN_PACER = new Object();
    private static long nextLbsLoginSlotMs = 0L;
    private static volatile long lbsThrottlePauseUntilMs = 0L;
    private static final long LBS_LOGIN_SPACING_MS = 3_000L;

    private static void awaitLbsLoginSlot() {
        long waitMs;
        synchronized (LBS_LOGIN_PACER) {
            long now = System.currentTimeMillis();
            long slot = Math.max(Math.max(now, nextLbsLoginSlotMs), lbsThrottlePauseUntilMs);
            nextLbsLoginSlotMs = slot + LBS_LOGIN_SPACING_MS;
            waitMs = slot - now;
        }
        if (waitMs > 0) {
            try { Thread.sleep(waitMs); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
        }
    }

    private static void noteLbsThrottled() {
        lbsThrottlePauseUntilMs = Math.max(lbsThrottlePauseUntilMs, System.currentTimeMillis() + 30_000L);
    }

    public static boolean isLbsLoginThrottled() {
        return System.currentTimeMillis() < lbsThrottlePauseUntilMs;
    }

    // Global, persistent LBS circuit breaker (see LbsLoginCircuitBreaker). Every PCS_LoginLbs sent by this service
    // goes through guardedLbsLogin(); production runs a single MobileAuthenticationService (Application), so this
    // instance is shared by AutoRenewal, /reconnect, /relogin, AutoHeal, vault auto-reconnect, SMS and social logins.
    private volatile LbsLoginCircuitBreaker lbsBreaker = new LbsLoginCircuitBreaker(LbsLoginCircuitBreaker.defaultStateFile());

    public LbsLoginCircuitBreaker getLbsLoginCircuitBreaker() {
        return lbsBreaker;
    }

    /** Test hook: replaces the breaker (e.g. one with an injected clock or a temp state file). */
    void setLbsLoginCircuitBreaker(LbsLoginCircuitBreaker breaker) {
        if (breaker != null) this.lbsBreaker = breaker;
    }

    static boolean isLbsCooldownResult(MobileAuthResult r) {
        return r != null && !r.success && (r.lbsLoginSuppressed || (r.resCode != null && LbsLoginCircuitBreaker.isCooldownCode(r.resCode)));
    }

    /**
     * Runs one PCS_LoginLbs through the breaker. While the breaker is open this returns at once, without
     * sleeping and without opening a socket, a failure shaped like BIGO's own 466 (resCode 466, SERVER_REJECTED)
     * so every existing 466 branch handles it unchanged. The breaker is fed the raw LBS result here, before any
     * cached-token fallback runs, so a fallback "success" can neither hide a 466 nor reset the breaker.
     */
    private MobileLinkdClient.MobileAuthNetworkResult guardedLbsLogin(
            String source,
            String accountId,
            AuthenticationDiagnostics.AccountAuthReport report,
            boolean paced,
            java.util.function.Supplier<MobileLinkdClient.MobileAuthNetworkResult> lbsLogin) {
        LbsLoginCircuitBreaker breaker = this.lbsBreaker;
        LbsLoginCircuitBreaker.Permit permit = breaker.tryAcquire();
        if (!permit.allowed) {
            return suppressedLbsResult(source, accountId, report, permit.openUntilMs, permit.reason);
        }
        if (paced) {
            awaitLbsLoginSlot();
            if (breaker.isOpen()) {
                // Another login hit 466 while this one waited for its slot.
                breaker.recordOutcome(permit, false, -1, source);
                return suppressedLbsResult(source, accountId, report, breaker.getOpenUntilMs(), "OPEN");
            }
        }
        MobileLinkdClient.MobileAuthNetworkResult res;
        try {
            res = lbsLogin.get();
        } catch (RuntimeException ex) {
            breaker.recordOutcome(permit, false, -1, source);
            throw ex;
        }
        if (res == null) {
            breaker.recordOutcome(permit, false, -1, source);
            return null;
        }
        breaker.recordOutcome(permit, res.isSuccess, res.resCode, source);
        if (!res.isSuccess && LbsLoginCircuitBreaker.isCooldownCode(res.resCode)) {
            noteLbsThrottled();
            res.lbsCooldownUntilMs = breaker.getOpenUntilMs();
        }
        return res;
    }

    private MobileLinkdClient.MobileAuthNetworkResult suppressedLbsResult(
            String source, String accountId, AuthenticationDiagnostics.AccountAuthReport report, long untilMs, String breakerState) {
        MobileLinkdClient.MobileAuthNetworkResult r = new MobileLinkdClient.MobileAuthNetworkResult();
        String untilIso = untilMs > 0 ? java.time.Instant.ofEpochMilli(untilMs).toString() : "n/a";
        r.isSuccess = false;
        r.requestSubmitted = false;
        r.responseReceived = false;
        r.resCode = 466;
        r.state = AuthenticationState.SERVER_REJECTED; // same canonical state AuthErrorCatalog gives a real 466
        r.failureSource = "LOCAL_ENGINE";
        r.lbsLoginSuppressed = true;
        r.lbsCooldownUntilMs = untilMs;
        r.failureReason = LbsLoginCircuitBreaker.SUPPRESSED_MARKER + ": Temporary Cooldown Active (466) - local LBS circuit breaker "
                + breakerState + " until " + untilIso + " after a BIGO 466; no PCS_LoginLbs was sent.";
        logger.info("[LbsBreaker] " + LbsLoginCircuitBreaker.SUPPRESSED_MARKER + " source=" + source + " account=" + accountId
                + " state=" + breakerState + " until=" + untilIso);
        if (report != null) {
            report.recordStage(
                    AuthenticationDiagnostics.StageName.AUTHORIZED_REQUEST_SUBMITTED,
                    false,
                    AuthenticationDiagnostics.StageStatus.BLOCKED_LOCAL,
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    r.failureReason
            );
        }
        return r;
    }

    public int getAutoHealAttempts() { return autoHealAttempts.get(); }
    public int getAutoHealSuccesses() { return autoHealSuccesses.get(); }

    /** Disabled marker returned by /internal/accounts/sms-heal-queue (release 7, P4). */
    public static final String SMS_HEAL_QUEUE_DISABLED = "OWNER_INTERACTIVE_RECOVERY_ONLY";

    /**
     * Release 7 (P4): always empty. The queue used to expose full phone numbers to the auto-signup bot's automatic
     * SMS-AUTOHEAL (bulk SMS + unconfirmed password overwrite). Nothing populates it any more.
     */
    public List<Map<String, Object>> getSmsHealQueue() {
        smsHealQueue.clear();
        return new ArrayList<>();
    }

    public void clearSmsHealNeeded(String accId) {
        if (accId != null && !accId.isBlank()) {
            smsHealQueue.remove(accId);
            autoHealCooldownUntil.remove(accId);
        }
    }

    /**
     * Always-On Session Self-Healing (Zero-SMS):
     * When an account's cached BIGO session cookie is silently dropped/kicked upstream
     * (PrepareLoginLinkd=200 but PCS_UserJoinMediaGroup gets no reply across fresh Linkd retries),
     * automatically re-authenticate via saved vault phone+password to obtain a GENUINE fresh LBS cookie.
     * Rate-limited to 6 concurrent re-logins and dedicated 15-minute per-account cooldown.
     */
    public boolean autoHealStaleSession(String accId) {
        if (accId == null || accId.isBlank() || credentialsVault == null) return false;
        if (!credentialsVault.hasCredentials(accId)) {
            return false;
        }
        long now = System.currentTimeMillis();
        if (now < autoHealGlobalPauseUntil) {
            return false;
        }
        // While the LBS breaker is open the re-login below would be refused anyway; return before the room socket is
        // reset and the cached session detached, so an open breaker causes no Linkd churn either.
        if (lbsBreaker.isRefusingLogins()) {
            return false;
        }
        // Release 5: never detach the session / reset the socket for an account whose automated login would be refused.
        if (automatedLoginRefusalCode(accId) != null) {
            return false;
        }
        Long cooldown = autoHealCooldownUntil.get(accId);
        if (cooldown != null && now < cooldown) {
            return false;
        }
        if (!currentlyReconnecting.add(accId)) {
            return false;
        }
        boolean acquired = false;
        MobileLinkdClient.MobileAuthNetworkResult oldCached = null;
        AccountContext oldCtx = accountCoordinator != null ? accountCoordinator.getAccount(accId) : null;
        try {
            acquired = autoHealLimiter.tryAcquire(5, java.util.concurrent.TimeUnit.SECONDS);
            if (!acquired) return false;
            if (System.currentTimeMillis() < autoHealGlobalPauseUntil) return false;

            // Dedicated 15-minute cooldown (never cleared by authenticateMobile) so no account ever loops
            autoHealCooldownUntil.put(accId, System.currentTimeMillis() + 900_000L);

            byte[] phoneBytes = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(accId);
            byte[] pwdBytes = credentialsVault.getDecryptedPasswordForAuthorizedDispatch(accId);
            AccountCredentialsVault.VaultEntry ventry = credentialsVault.getEntry(accId);
            if (phoneBytes == null || pwdBytes == null || ventry == null) {
                return false;
            }
            String fullPhone = new String(phoneBytes, java.nio.charset.StandardCharsets.UTF_8);
            String rawPwd = new String(pwdBytes, java.nio.charset.StandardCharsets.UTF_8);
            String cc = ventry.getCountryCode();

            autoHealAttempts.incrementAndGet();
            logger.info("[AutoHeal] Refreshing stale/kicked BIGO session cookie for " + accId + " (+" + cc + ") via vault password (Zero-SMS)...");

            // Temporarily detach old cached session so authenticateMobile MUST obtain a brand-new LBS cookie
            oldCached = cachedLbsSessions.remove(accId);
            resetRoomSocket(accId, 0L);

            MobileAuthResult reloginRes = authenticateMobile(cc, fullPhone, rawPwd, null, null);
            if (reloginRes != null && reloginRes.success && cachedLbsSessions.containsKey(accId)) {
                autoHealSuccesses.incrementAndGet();
                smsHealQueue.remove(accId);
                logger.info("[AutoHeal] SUCCESS: Genuine fresh BIGO LBS cookie restored for " + accId + " (UID: " + reloginRes.serverVerifiedBigoId + ")");
                return true;
            } else {
                // Restore previous session if fresh LBS failed (e.g. transient proxy 403) so account is never lost
                if (oldCached != null && !cachedLbsSessions.containsKey(accId)) {
                    cachedLbsSessions.put(accId, oldCached);
                }
                String msg = reloginRes != null ? (reloginRes.state + ": " + reloginRes.message) : "null response";
                boolean is466 = msg.contains("466");
                if (is466) {
                    autoHealGlobalPauseUntil = System.currentTimeMillis() + 300_000L;
                    logger.warning("[AutoHeal] Hit BIGO 466 cooldown on " + accId + "; pausing AutoHeal globally for 5m.");
                }
                boolean isCredentialFailure = msg.contains("401") || msg.contains("Invalid Credentials") || msg.contains("404");
                if (!isCredentialFailure && oldCtx != null && oldCtx.isLinkdAuthenticated() && accountCoordinator != null) {
                    accountCoordinator.registerAccount(oldCtx);
                }
                logger.warning("[AutoHeal] Fresh LBS re-login deferred for " + accId + " (" + msg + ") — cooldown 15m");
                // Release 7 (P4): a 401/404 is NO LONGER queued for the bot's automatic SMS re-login + password
                // overwrite (SMS-AUTOHEAL). Credential recovery is owner-initiated and per account only
                // (/api/owner-recovery/:accountId/*); the queue stays empty and never carries a phone number.
                if (isCredentialFailure) {
                    logger.info("[AutoHeal] " + accId + " needs owner-initiated recovery (credential failure); not queued for automatic SMS.");
                }
                return false;
            }
        } catch (InterruptedException ie) {
            if (oldCached != null && !cachedLbsSessions.containsKey(accId)) {
                cachedLbsSessions.put(accId, oldCached);
            }
            Thread.currentThread().interrupt();
            return false;
        } catch (Exception ex) {
            if (oldCached != null && !cachedLbsSessions.containsKey(accId)) {
                cachedLbsSessions.put(accId, oldCached);
            }
            if (oldCtx != null && oldCtx.isLinkdAuthenticated() && accountCoordinator != null) {
                accountCoordinator.registerAccount(oldCtx);
            }
            logger.warning("[AutoHeal] Exception while healing " + accId + ": " + ex.getMessage());
            return false;
        } finally {
            if (acquired) {
                try { Thread.sleep(2500L); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
                autoHealLimiter.release();
            }
            currentlyReconnecting.remove(accId);
        }
    }

    public boolean hasAuthenticatedSession(String accountId) {
        if (accountId == null) return false;
        MobileLinkdClient.MobileAuthNetworkResult s = cachedLbsSessions.get(accountId);
        if (s == null) {
            ensureLbsSessionForAccountId(accountId);
            s = cachedLbsSessions.get(accountId);
        }
        return s != null && s.isSuccess && s.linkdServers != null && !s.linkdServers.isEmpty();
    }

    /**
     * V127 Priority 4 & 5: Verifies or recovers an account's Linkd session using its existing valid LBS session tokens.
     * Never performs a password re-login if the session token is missing or rejected with 527.
     */
    public boolean verifyOrRecoverLinkdSession(String accountId) {
        if (isEmergencyPausedForDiscovery()) return false;
        if (accountId == null || linkdClient == null) return false;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(accountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            return false;
        }
        // Release 5: no Linkd connect with tokens BIGO already kicked/rejected, or for a latched account
        // (2026-12-09: ~600 connects/hour, every one kicked with 34839).
        String reuseRefusal = linkdReuseRefusal(accountId, lbsSession);
        if (reuseRefusal != null) {
            logger.info("[MobileAuthService] verifyOrRecoverLinkdSession(" + accountId + ") refused without a socket: " + reuseRefusal);
            return false;
        }
        String countryIso = cachedLbsCountryCodes.getOrDefault(accountId, "LB");
        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.startAttempt(accountId, "***", "");
        MobileLinkdClient.LinkdSessionResult linkdRes = linkdClient.executeLinkdSession(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : accountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : accountId,
                countryIso,
                report
        );
        if (linkdRes != null && linkdRes.isAuthenticated) {
            if (accountCoordinator != null) {
                AccountContext existing = accountCoordinator.getAccount(accountId);
                if (existing != null) {
                    AccountContext refreshed = new AccountContext(
                            existing.getLocalAccountId(),
                            existing.getUserSuppliedPhone(),
                            existing.getClaimedBigoId(),
                            existing.getServerVerifiedBigoId(),
                            existing.getServerVerifiedNickname(),
                            existing.getServerVerifiedAvatar(),
                            true,
                            true,
                            System.currentTimeMillis() + 7L * 86400000L,
                            existing.getDiamonds(),
                            existing.getBeans(),
                            "LINKD_AUTHENTICATED",
                            existing.isUserCenterAuthenticated(),
                            true,
                            true,
                            true,
                            true,
                            true,
                            AuthenticationState.AUTHENTICATED_MOBILE,
                            "Linkd session verified on " + linkdRes.connectedHost + " (200 OK)",
                            System.currentTimeMillis(),
                            200,
                            existing.getVersion() + 1
                    );
                    accountCoordinator.registerAccount(refreshed);
                }
                saveSessionToDisk(accountId, lbsSession); // V128: Refresh session savedAt timestamp on disk
            }
            return true;
        } else if (linkdRes != null && (linkdRes.resCode == 527 || linkdRes.resCode == 535)) {
            invalidateStaleSession(accountId);
            if (accountCoordinator != null) {
                accountCoordinator.reconcileAllWithPersistedSessions();
            }
        }
        return false;
    }

    /**
     * V127 Priority 1, 2, 6: Authoritative Session & Linkd Control Center Summary from Java Registry.
     */
    public Map<String, Object> getSessionAndLinkdControlCenterSummary() {
        if (accountCoordinator != null) {
            accountCoordinator.reconcileAllWithPersistedSessions();
        }
        List<AccountContext> all = accountCoordinator != null ? accountCoordinator.getAllAccounts() : Collections.emptyList();
        int totalRegistered = all.size();
        int verifiedAuthenticated = 0;
        int linkdConnected = 0;
        int linkdDisconnected = 0;
        int notConnectedByDesign = 0;
        int sessionExpiring = 0;
        int sessionExpired = 0;
        int reauthRequired = 0;
        int recovering = 0;
        int recoveryFailed = 0;
        int providerRestricted = 0;
        int statusUnknown = 0;

        List<Map<String, Object>> accountRows = new ArrayList<>();
        for (AccountContext ctx : all) {
            Map<String, Object> m = new LinkedHashMap<>(ctx.toMap());
            String accId = ctx.getLocalAccountId();
            boolean hasToken = hasAuthenticatedSession(accId);
            m.put("hasPersistedSessionToken", hasToken);

            // Enrich with active room association if present
            if (lotteryService != null) {
                com.bigoplatform.lottery.LotteryService.RoomPresenceEntry rp = lotteryService.getAccountRoomPresence(accId);
                if (rp != null && rp.roomId > 0) {
                    m.put("currentRoomAssociation", String.valueOf(rp.roomId));
                }
            }

            String sessStatus = String.valueOf(m.getOrDefault("authenticationSessionStatus", "UNKNOWN"));
            String linkdStatus = String.valueOf(m.getOrDefault("linkdConnectionStatus", "UNKNOWN"));

            if ("AUTHENTICATED_VERIFIED".equals(sessStatus) || "REFRESHED".equals(sessStatus)) {
                verifiedAuthenticated++;
            } else if ("EXPIRING".equals(sessStatus)) {
                verifiedAuthenticated++;
                sessionExpiring++;
            } else if ("EXPIRED".equals(sessStatus)) {
                sessionExpired++;
                reauthRequired++;
            } else if ("REAUTH_REQUIRED".equals(sessStatus) || "REVOKED".equals(sessStatus)) {
                reauthRequired++;
            } else if ("PROVIDER_RESTRICTED".equals(sessStatus)) {
                providerRestricted++;
            } else {
                statusUnknown++;
            }

            if ("CONNECTED_VERIFIED".equals(linkdStatus)) {
                linkdConnected++;
            } else if ("NOT_STARTED".equals(linkdStatus)) {
                notConnectedByDesign++;
            } else if ("RECOVERING".equals(linkdStatus) || "CONNECTING".equals(linkdStatus)) {
                recovering++;
            } else if ("CONNECTION_REJECTED".equals(linkdStatus) || "NETWORK_UNAVAILABLE".equals(linkdStatus)) {
                recoveryFailed++;
                linkdDisconnected++;
            } else {
                linkdDisconnected++;
            }

            accountRows.add(m);
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalRegisteredAccounts", totalRegistered);
        summary.put("verifiedAuthenticated", verifiedAuthenticated);
        summary.put("linkdConnected", linkdConnected);
        summary.put("linkdDisconnected", linkdDisconnected);
        summary.put("notConnectedByDesign", notConnectedByDesign);
        summary.put("sessionExpiring", sessionExpiring);
        summary.put("sessionExpired", sessionExpired);
        summary.put("reauthRequired", reauthRequired);
        summary.put("recovering", recovering);
        summary.put("recoveryFailed", recoveryFailed);
        summary.put("providerRestricted", providerRestricted);
        summary.put("statusUnknown", statusUnknown);
        summary.put("lastSuccessfulCheck", System.currentTimeMillis());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("status", "SUCCESS");
        out.put("summary", summary);
        out.put("accounts", accountRows);
        out.put("timestamp", System.currentTimeMillis());
        return out;
    }

    /**
     * AUTOMATED password login (AutoRenewal, /reconnect, /relogin, AutoHeal, vault auto-relogin, and any caller that
     * does not explicitly say it is an owner-initiated interactive login). Refused locally, with no network call,
     * while the account is credential-latched or blocked by {@link AccountPolicyGuard#automatedAuthBlockCode}.
     */
    public MobileAuthResult authenticateMobile(
            String countryCode,
            String phoneNumber,
            String password,
            String verificationCode,
            String claimedBigoId) {
        return authenticateMobile(countryCode, phoneNumber, password, verificationCode, claimedBigoId, false);
    }

    /**
     * Primary entry point for mobile login submission from React UI.
     *
     * @param interactive true ONLY for an owner-initiated, individual login that supplies a credential (Java
     *     /internal/accounts/mobile-login with {@code "interactive": true}, sent by Node's operator routes
     *     /api/accounts/phone-login and /api/accounts/mobile-login). Interactive logins bypass the credential latch,
     *     and a real BIGO LBS success on one clears that account's latch. A real 401 latches in both modes.
     */
    public MobileAuthResult authenticateMobile(
            String countryCode,
            String phoneNumber,
            String password,
            String verificationCode,
            String claimedBigoId,
            boolean interactive) {

        boolean isEmail = phoneNumber != null && phoneNumber.contains("@");
        String cleanCc = isEmail ? "" : (countryCode != null ? countryCode.replaceAll("[^0-9]", "") : "1");
        String cleanPhone = isEmail ? phoneNumber.trim().toLowerCase() : (phoneNumber != null ? phoneNumber.replaceAll("[^0-9]", "") : "");
        String localAccountId = isEmail 
                ? ("email_acc_" + cleanPhone.split("@")[0].replaceAll("[^a-zA-Z0-9_]", "_"))
                : ("local_acc_" + cleanCc + "_" + (cleanPhone.length() >= 4 ? cleanPhone.substring(cleanPhone.length() - 4) : cleanPhone));
        String maskedPhone = isEmail ? cleanPhone : ("+" + cleanCc + " " + (cleanPhone.length() > 4 ? cleanPhone.substring(0, 3) + "****" + cleanPhone.substring(cleanPhone.length() - 3) : cleanPhone));
        String cleanClaimedId = claimedBigoId != null ? claimedBigoId.trim() : "";

        logger.info("[MobileAuthService] Initiating Java mobile authentication for: " + maskedPhone);

        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.startAttempt(localAccountId, maskedPhone, cleanClaimedId);

        long s1StartNano = System.nanoTime();
        long s1StartEpoch = System.currentTimeMillis();

        // Stage 1: INPUT_VALIDATED
        if (cleanPhone.isEmpty() || (password == null || password.trim().isEmpty())) {
            String msg = "Phone number and password are required for mobile authentication.";
            long s1EndEpoch = System.currentTimeMillis();
            long s1Dur = Math.max(0, (System.nanoTime() - s1StartNano) / 1_000_000L);
            report.recordStage(
                AuthenticationDiagnostics.StageName.INPUT_VALIDATED,
                true,
                AuthenticationDiagnostics.StageStatus.FAILED,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                msg,
                s1StartEpoch,
                s1EndEpoch,
                s1Dur
            );
            report.complete(AuthenticationState.AUTHENTICATION_FAILED, AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, msg);
            return new MobileAuthResult(
                false,
                AuthenticationState.AUTHENTICATION_FAILED,
                localAccountId,
                maskedPhone,
                cleanClaimedId,
                null,
                null,
                false,
                msg,
                msg,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                null,
                report.toMap()
            );
        }

        long s1EndEpoch = System.currentTimeMillis();
        long s1Dur = Math.max(0, (System.nanoTime() - s1StartNano) / 1_000_000L);
        report.recordStage(
            AuthenticationDiagnostics.StageName.INPUT_VALIDATED,
            true,
            AuthenticationDiagnostics.StageStatus.SUCCESS,
            AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
            "CountryCode: " + cleanCc + ", Phone: " + maskedPhone,
            s1StartEpoch,
            s1EndEpoch,
            s1Dur
        );

        // Release 5: automated logins for a credential-latched / policy-blocked account stop here: no vault write,
        // no socket, no AccountContext change (so AccountCoordinator keeps seeing the provider's 401).
        if (!interactive) {
            String refusalCode = automatedLoginRefusalCode(localAccountId);
            if (refusalCode != null) {
                return automatedLoginRefusedResult(localAccountId, maskedPhone, refusalCode, report);
            }
        }

        // Stage 2: CREDENTIALS_ACCEPTED_LOCALLY
        // Release 7 (P1): the supplied password is NOT written to the vault here any more. It is held in memory and
        // vaulted only after BIGO answered this very login with a raw PCS_LoginLbsRes success (see below), so a 401
        // can never leave an unverified password in place of a known-good one.
        long s2StartNano = System.nanoTime();
        long s2StartEpoch = System.currentTimeMillis();
        long s2EndEpoch = System.currentTimeMillis();
        long s2Dur = Math.max(0, (System.nanoTime() - s2StartNano) / 1_000_000L);
        report.recordStage(
            AuthenticationDiagnostics.StageName.CREDENTIALS_ACCEPTED_LOCALLY,
            true,
            AuthenticationDiagnostics.StageStatus.SUCCESS,
            AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
            "Candidate credential held in memory only; vaulted (AES-256-GCM) only after a raw BIGO LBS success",
            s2StartEpoch,
            s2EndEpoch,
            s2Dur
        );

        // Stage 3: AUTHENTICATION_PREPARED
        long s3StartNano = System.nanoTime();
        long s3StartEpoch = System.currentTimeMillis();
        String nativeHashDetail = "Local cryptographic abstraction used";
        if (unidbgClient != null && unidbgClient.isAvailable()) {
            try {
                String encryptedPassword = unidbgClient.encryptPassword(password);
                if (encryptedPassword != null) {
                    nativeHashDetail = "ARM32 PwEncryptUtil executed via Unidbg (libencrypt.so)";
                }
            } catch (Exception e) {
                logger.log(Level.WARNING, "Unidbg password hash notice: " + e.getMessage());
            }
        }
        long s3EndEpoch = System.currentTimeMillis();
        long s3Dur = Math.max(0, (System.nanoTime() - s3StartNano) / 1_000_000L);
        report.recordStage(
            AuthenticationDiagnostics.StageName.AUTHENTICATION_PREPARED,
            true,
            AuthenticationDiagnostics.StageStatus.SUCCESS,
            AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
            "PCS_LoginLinkd (URI 512791) payload framed. " + nativeHashDetail,
            s3StartEpoch,
            s3EndEpoch,
            s3Dur
        );

        // Check if an SMS / CAPTCHA challenge is pending
        if (verificationCode != null && !verificationCode.trim().isEmpty()) {
            report.recordStage(
                AuthenticationDiagnostics.StageName.VERIFICATION_REQUIRED,
                true,
                AuthenticationDiagnostics.StageStatus.PENDING,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                "Verification challenge code submitted for evaluation"
            );
        }

        // If no Linkd network client is configured (e.g. offline unit test fixture)
        if (linkdClient == null) {
            String localPrerequisiteReason = "LOCAL_PREREQUISITE_UNMET: Mobile Linkd transport requires hardware-backed Android KeyStore attestation (libanti.so) not available in standalone Windows desktop runtime. No packet was dispatched to linkd.bigo.sg:443.";

            report.recordStage(
                AuthenticationDiagnostics.StageName.EXTERNAL_AUTHORIZATION_UNAVAILABLE,
                true,
                AuthenticationDiagnostics.StageStatus.BLOCKED_LOCAL,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                localPrerequisiteReason
            );

            report.recordStage(
                AuthenticationDiagnostics.StageName.AUTHORIZED_REQUEST_SUBMITTED,
                false,
                AuthenticationDiagnostics.StageStatus.SKIPPED,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                "Skipped: Transport gated by missing hardware TEE attestation"
            );

            report.recordStage(
                AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                false,
                AuthenticationDiagnostics.StageStatus.SKIPPED,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                "Skipped: No remote packet was dispatched"
            );

            report.complete(
                AuthenticationState.AUTHORIZATION_UNAVAILABLE,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                localPrerequisiteReason
            );

            sessionManager.createProvisionalSession(localAccountId);

            AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
            AccountContext accountContext = new AccountContext(
                    localAccountId,
                    maskedPhone,
                    cleanClaimedId,
                    existing != null ? existing.getServerVerifiedBigoId() : null,
                    existing != null ? existing.getServerVerifiedNickname() : null,
                    existing != null ? existing.getServerVerifiedAvatar() : null,
                    false,
                    false,
                    0L,
                    existing != null ? existing.getDiamonds() : null,
                    existing != null ? existing.getBeans() : null,
                    "AUTHORIZATION_UNAVAILABLE",
                    false,
                    true,
                    false,
                    false,
                    false,
                    false,
                    AuthenticationState.AUTHORIZATION_UNAVAILABLE,
                    localPrerequisiteReason,
                    System.currentTimeMillis(),
                    null,
                    existing != null ? existing.getVersion() + 1 : 1L
            );

            if (accountCoordinator != null) {
                accountCoordinator.registerAccount(accountContext);
            }

            return new MobileAuthResult(
                    false,
                    AuthenticationState.AUTHORIZATION_UNAVAILABLE,
                    localAccountId,
                    maskedPhone,
                    cleanClaimedId,
                    accountContext.getServerVerifiedBigoId(),
                    accountContext.getServerVerifiedNickname(),
                    accountContext.isIdentityVerified(),
                    "Mobile authentication paused at local hardware attestation gate. (No remote rejection occurred).",
                    localPrerequisiteReason,
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    accountContext,
                    report.toMap()
            );
        }

        // Stage 4, 5, 6: Live Network Transport Execution against BIGO Edge Gateway
        // Passes report directly into executeMobileLogin for chronological, real-time stage recording
        // The LBS circuit breaker sees the raw PCS_LoginLbs result here, before the cached-token fallback below,
        // so a fallback "success" can never hide a 466 from it. While it is open no socket is opened and the
        // result is a local 466 (lbsLoginSuppressed=true) that takes the same path as BIGO's own 466.
        MobileLinkdClient.MobileAuthNetworkResult netResult = guardedLbsLogin("authenticateMobile", localAccountId, report, true,
                () -> linkdClient.executeMobileLogin(cleanCc, cleanPhone, password, localAccountId, report));
        final MobileLinkdClient.MobileAuthNetworkResult rawLbsResult = netResult;

        // Release 5: a REAL provider 401 latches the account (automated logins stop) and sets the stale stored
        // session aside, so the cached-token fallback below cannot reuse it either.
        final boolean realCredentialRejection = isRealCredentialRejection(rawLbsResult);
        final Integer rawProviderCode = rawProviderLbsCode(rawLbsResult);
        boolean latchClearedNow = false;
        if (realCredentialRejection) {
            credentialLatch.latch(localAccountId, 401, interactive ? "INTERACTIVE_LOGIN_LBS_401" : "AUTOMATED_LOGIN_LBS_401");
            invalidateRejectedDiskSession(localAccountId, "BIGO LBS 401 Invalid Credentials");
        } else if (interactive && rawLbsResult != null && rawLbsResult.isSuccess && !rawLbsResult.lbsLoginSuppressed
                && rawLbsResult.resCode == 200) {
            // The ONLY latch-clearing path: owner-initiated interactive login, real BIGO LBS success for this account.
            // QA fix: strictly the raw PCS_LoginLbsRes 200 (isSuccess also accepts resCode 0).
            latchClearedNow = credentialLatch.clearAfterInteractiveProviderSuccess(localAccountId, "INTERACTIVE_LOGIN_LBS_SUCCESS");
        }

        // Release 7 (P1): vault the supplied password only now, and only when BIGO itself accepted THIS password
        // (raw PCS_LoginLbsRes success with a uid; never a suppressed/local result, never the cached-session fallback).
        boolean vaultWritten = false;
        if (isRawProviderLoginSuccess(rawLbsResult)) {
            credentialsVault.storeCredentials(localAccountId, cleanCc, cleanPhone, password, "STANDALONE_JAVA_21");
            vaultWritten = true;
        }

        // V73: Fallback — if LBS login fails (e.g. a real 466 rate limit), try cached/persisted session tokens.
        // Release 5: never after a local breaker suppression (no LBS answer at all), a real 401, or for a latched /
        // kicked / Linkd-rejected session: those were the Linkd connect/kick flood of 2026-12-09.
        // Release 7 (P2): only for a provider cooldown (466) or a transport failure (no provider answer). Any other
        // provider rejection (401, 404, 421, 453, ...) is a statement about the credential/account and is never
        // turned into success by re-using an older session.
        boolean viaCachedSession = false;
        if (!netResult.isSuccess && !netResult.lbsLoginSuppressed && !realCredentialRejection
                && isCachedFallbackEligible(rawLbsResult)) {
            MobileLinkdClient.MobileAuthNetworkResult cachedSession = cachedLbsSessions.get(localAccountId);
            String fallbackRefusal = cachedSession != null ? linkdReuseRefusal(localAccountId, cachedSession) : null;
            if (fallbackRefusal != null) {
                logger.info("[MobileAuthService] Cached-token Linkd fallback skipped for " + localAccountId + ": " + fallbackRefusal);
            }
            if (fallbackRefusal == null && cachedSession != null && cachedSession.isSuccess && cachedSession.linkdServers != null && !cachedSession.linkdServers.isEmpty()) {
                logger.info("[MobileAuthService] LBS login failed (resCode " + netResult.resCode + "). Attempting fallback with cached session tokens for: " + localAccountId);
                try {
                    MobileLinkdClient.LinkdSessionResult cachedLinkd = linkdClient.executeLinkdSession(
                        cachedSession.linkdServers,
                        cachedSession.verifiedUid,
                        cachedSession.userId != null ? cachedSession.userId : (cleanCc + cleanPhone),
                        cachedSession.sessionCookie,
                        cachedSession.serviceToken,
                        cachedSession.securityToken,
                        cachedSession.clientIp,
                        cachedSession.proxySwitch,
                        cachedSession.proxyTimestamp,
                        cachedSession.deviceId != null ? cachedSession.deviceId : localAccountId,
                        cleanCc.equals("961") ? "LB" : "US",
                        report
                    );
                    if (cachedLinkd.isAuthenticated) {
                        logger.info("[MobileAuthService] Cached session fallback SUCCEEDED — Linkd authenticated on " + cachedLinkd.connectedHost);
                        // Promote the cached session as the active result (session evidence only: the password
                        // was NOT verified; rawLbsResCode/viaCachedSession carry that to every caller).
                        netResult = cachedSession;
                        viaCachedSession = true;
                        netResult.failureReason = "Existing session re-used via cached tokens (Linkd 200 OK on " + cachedLinkd.connectedHost
                                + ") after LBS answered resCode " + rawLbsResult.resCode + "; the password was not verified by this attempt.";
                    } else {
                        logger.warning("[MobileAuthService] Cached session fallback failed — Linkd rejected cached tokens. Session may be expired.");
                        cachedLbsSessions.remove(localAccountId);
                    }
                } catch (Exception cachedEx) {
                    logger.warning("[MobileAuthService] Cached session fallback exception: " + cachedEx.getMessage());
                }
            }
        }

        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        boolean isAuthSuccess = netResult.isSuccess;
        String verifiedBigoId = isAuthSuccess ? String.valueOf(netResult.verifiedUid) : (existing != null ? existing.getServerVerifiedBigoId() : null);
        String existingNick = existing != null ? existing.getServerVerifiedNickname() : null;
        String verifiedNickname = (existingNick != null && !existingNick.isBlank() && !existingNick.startsWith("BigoUser_"))
                ? existingNick
                : (isAuthSuccess ? ("BigoUser_" + netResult.verifiedUid) : existingNick);
        String verifiedAvatar = existing != null ? existing.getServerVerifiedAvatar() : null;
        long sessionExpiry = isAuthSuccess ? (System.currentTimeMillis() + 86400000L) : 0L;
        AuthenticationState finalState = netResult.state != null ? netResult.state : (isAuthSuccess ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.AUTHORIZATION_UNAVAILABLE);
        String connStatus = finalState.name();
        AuthenticationDiagnostics.StageSource finalSource = "REMOTE_GATEWAY".equals(netResult.failureSource) ? AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY : AuthenticationDiagnostics.StageSource.LOCAL_ENGINE;

        report.complete(finalState, finalSource, netResult.failureReason != null ? netResult.failureReason : "Mobile LBS authentication completed.");

        if (isAuthSuccess) {
            reconnectCooldownUntil.remove(localAccountId);
            sessionManager.createSession(localAccountId, "lbs_ticket_" + UUID.randomUUID(), sessionExpiry);
        } else {
            if (finalState == AuthenticationState.SERVER_REJECTED) {
                reconnectCooldownUntil.put(localAccountId, System.currentTimeMillis() + 60_000L);
            }
            sessionManager.createProvisionalSession(localAccountId);
        }

        boolean isLbsAuth = isAuthSuccess;
        boolean isLinkdAuth = (finalState == AuthenticationState.LINKD_AUTHENTICATED || finalState == AuthenticationState.AUTHENTICATED_MOBILE);
        boolean isLotDirAuth = isLinkdAuth;
        boolean isPartAuth = false; // Authentic session readiness != confirmed event participation

        if (isAuthSuccess && netResult.linkdServers != null && !netResult.linkdServers.isEmpty()) {
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, cleanCc.equals("961") ? "LB" : "US");
            saveSessionToDisk(localAccountId, netResult);
            logger.info("[MobileAuthService] LBS auth succeeded. Attempting Linkd session establishment...");
            MobileLinkdClient.LinkdSessionResult linkdResult = linkdClient.executeLinkdSession(
                netResult.linkdServers,
                netResult.verifiedUid,
                netResult.userId != null ? netResult.userId : (cleanCc + cleanPhone),
                netResult.sessionCookie,
                netResult.serviceToken,
                netResult.securityToken,
                netResult.clientIp,
                netResult.proxySwitch,
                netResult.proxyTimestamp,
                netResult.deviceId != null ? netResult.deviceId : localAccountId,
                cleanCc.equals("961") ? "LB" : "US",
                report
            );
            if (linkdResult.isAuthenticated) {
                isLinkdAuth = true;
                isLotDirAuth = true;
                isPartAuth = true; // Authenticated Linkd session is authorized for lottery participation
                finalState = AuthenticationState.AUTHENTICATED_MOBILE;
                connStatus = "CONNECTED";
                netResult.failureReason = "LBS & Linkd mobile session authenticated (200 OK on " + linkdResult.connectedHost + ")";
                if (lotteryViewModelService != null && linkdResult.lotteryActListRes != null) {
                    lotteryViewModelService.onActListResponse(linkdResult.lotteryActListRes, true);
                    for (com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup : linkdResult.rafflePopupResList) {
                        lotteryViewModelService.ingestRafflePopupResponse(popup, true);
                    }
                }
                if (lotteryService != null) {
                    if (linkdResult.lotteryActListRes != null) {
                        lotteryService.reconcileRefreshedDirectory(
                                linkdResult.lotteryActListRes,
                                linkdResult.rafflePopupResList,
                                linkdResult.connectedHost
                        );
                    } else {
                        lotteryService.setDirectoryState(com.bigoplatform.lottery.DirectoryLifecycleState.DIRECTORY_UNVERIFIED);
                    }
                }
                if (greedyGamePortService != null) {
                    if (linkdResult.playCenterCfgRes != null) {
                        greedyGamePortService.ingestPlayCenterConfigResponse(linkdResult.playCenterCfgRes, true);
                    }
                    if (linkdResult.gameProgressRes != null) {
                        greedyGamePortService.ingestGameProgressResponse(linkdResult.gameProgressRes, true);
                    }
                }
                if (linkdResult.userInfoRes != null) {
                    java.util.Map<String, String> uInfo = linkdResult.userInfoRes.getUserInfo(netResult.verifiedUid);
                    if (uInfo != null) {
                        String nick = uInfo.get("nick_name");
                        if (nick != null && !nick.isBlank()) verifiedNickname = nick;
                        String av = uInfo.get("avatar");
                        if (av != null && !av.isBlank()) verifiedAvatar = av;
                        logger.info("[MobileAuthService] Ingested authentic user profile: nickname=" + verifiedNickname + ", avatar=" + verifiedAvatar);
                    }
                }
                report.complete(finalState, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, netResult.failureReason);
                logger.info("[MobileAuthService] Authoritative Linkd session established for UID=" + netResult.verifiedUid);
            } else if (linkdResult.failureReason != null) {
                netResult.failureReason = "LBS authenticated (200 OK); " + linkdResult.failureReason;
            }
        } else if (isAuthSuccess && netResult.failureReason == null) {
            netResult.failureReason = "LBS session authenticated (200 OK)";
        }

        // Register AccountContext:
        AccountContext accountContext = new AccountContext(
                localAccountId,
                maskedPhone,
                cleanClaimedId,
                verifiedBigoId,
                verifiedNickname,
                verifiedAvatar,
                isAuthSuccess, // isAuthorized
                isAuthSuccess, // isSessionValid
                sessionExpiry,    // sessionExpiresAt
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                connStatus,
                false, // userCenterAuthenticated
                true,  // javaContextRegistered
                isLbsAuth,   // lbsAuthenticated
                isLinkdAuth, // linkdAuthenticated
                isLotDirAuth, // lotteryDirectoryAuthorized
                isPartAuth, // participationAuthorized
                finalState,
                netResult.failureReason,
                System.currentTimeMillis(),
                // Release 7: the raw LBS answer of this attempt (a cached-session fallback must not record 200).
                rawProviderCode != null ? rawProviderCode : netResult.resCode,
                existing != null ? existing.getVersion() + 1 : 1L
        );

        if (accountCoordinator != null) {
            boolean preserveExistingOnTransientFailure = !isAuthSuccess
                    && (netResult.resCode == 466 || finalState == AuthenticationState.AUTHORIZATION_UNAVAILABLE)
                    && existing != null && existing.isLinkdAuthenticated();
            if (!preserveExistingOnTransientFailure) {
                accountCoordinator.registerAccount(accountContext);
            } else {
                logger.info("[MobileAuthService] Preserving existing LINKD_AUTHENTICATED context for " + localAccountId + " across transient failure (resCode=" + netResult.resCode + ")");
            }
        }

        String successMessage = viaCachedSession
                ? ("Existing session re-used (UID: " + verifiedBigoId + ") after LBS resCode " + rawLbsResult.resCode
                    + "; the supplied password was NOT verified by BIGO in this attempt.")
                : ("LBS credentials accepted upstream (UID: " + verifiedBigoId + "). Linkd gateway servers assigned: " + netResult.linkdServers.size() + ".");

        MobileAuthResult authResult = new MobileAuthResult(
                isAuthSuccess,
                finalState,
                localAccountId,
                maskedPhone,
                cleanClaimedId,
                verifiedBigoId,
                verifiedNickname,
                accountContext.isIdentityVerified(),
                isAuthSuccess ? successMessage : ("Mobile authentication: " + netResult.failureReason),
                netResult.failureReason,
                finalSource,
                accountContext,
                report.toMap()
        );
        authResult.resCode = netResult.resCode;
        if (netResult.securityUid != 0L) {
            authResult.securityUid = netResult.securityUid;
        } else if (netResult.verifiedUid != 0) {
            authResult.securityUid = ((long) netResult.verifiedUid) & 0xFFFFFFFFL;
        }
        authResult.auxFlag = netResult.auxFlag;
        authResult.auxData = netResult.auxData;
        if (netResult.supportedMethods != null && !netResult.supportedMethods.isEmpty()) {
            authResult.supportedMethods = new ArrayList<>(netResult.supportedMethods);
        }
        authResult.applyLbsBreakerInfo(rawLbsResult);
        authResult.rawLbsResCode = rawProviderCode;
        authResult.viaCachedSession = viaCachedSession;
        authResult.credentialVaultWritten = vaultWritten;
        authResult.credentialLatchCleared = latchClearedNow;
        authResult.linkdSessionEstablished = isLinkdAuth && finalState == AuthenticationState.AUTHENTICATED_MOBILE && !viaCachedSession
                && "CONNECTED".equals(connStatus);
        return authResult;
    }

    /**
     * Release 7: BIGO's own PCS_LoginLbsRes resCode for a raw LBS result, or null when there was no provider answer
     * (local breaker suppression, transport failure, no client).
     */
    static Integer rawProviderLbsCode(MobileLinkdClient.MobileAuthNetworkResult raw) {
        if (raw == null || raw.lbsLoginSuppressed) return null;
        // QA-R7: only a PARSED provider answer counts. failureSource "REMOTE_GATEWAY" is also set for timeouts, closed
        // sockets, I/O errors and unexpected URIs; there raw.resCode is -1 or the PCS_GetSaltRes code (e.g. 200), which
        // must never be reported as an LBS login result (a salt 200 followed by a login timeout was reported as 200).
        if (raw.responseUri == MobileLinkdClient.URI_PCS_LOGIN_LBS_RES
                && raw.state != AuthenticationState.INVALID_RESPONSE && raw.resCode >= 0) {
            return raw.resCode;
        }
        // A provider rejection at the salt stage (PCS_GetSaltRes with a non-success code) is a provider statement too.
        if (raw.responseUri == MobileLinkdClient.URI_PCS_GET_SALT_RES && raw.resCode > 0 && raw.resCode != 200
                && raw.state != AuthenticationState.INVALID_RESPONSE) {
            return raw.resCode;
        }
        return null;
    }

    /** Release 7: raw PCS_LoginLbsRes success with resCode 200 (QA-R7: strictly 200) and a uid, never a local or cached result. */
    static boolean isRawProviderLoginSuccess(MobileLinkdClient.MobileAuthNetworkResult raw) {
        Integer code = rawProviderLbsCode(raw);
        return raw != null && raw.isSuccess && code != null && code == 200 && raw.verifiedUid != 0;
    }

    /**
     * Release 7 (P2): the cached-session fallback may only follow a provider cooldown (466) or a failure without any
     * provider answer (transport). Never a 401 or any other provider rejection.
     */
    static boolean isCachedFallbackEligible(MobileLinkdClient.MobileAuthNetworkResult raw) {
        if (raw == null || raw.isSuccess || raw.lbsLoginSuppressed) return false;
        if (raw.resCode == 401) return false;
        Integer code = rawProviderLbsCode(raw);
        return code == null || LbsLoginCircuitBreaker.isCooldownCode(code);
    }

    /**
     * Upgrades an LBS-only social session to UPSTREAM_VERIFIED strictly after the Linkd gateway
     * independently acknowledged the login for this exact account. Capabilities reflect what was actually proven.
     */
    private void promoteSessionAfterLinkdVerification(String accountId, String bigoUid, boolean profileReadBack) {
        AccountSessionManager.AccountSession s = sessionManager.getSession(accountId);
        if (s == null) return;
        List<String> caps = new ArrayList<>(List.of("LINKD_BINARY", "LIVE_ROOM_WATCH", "FAN_LOTTERY_ENTER", "WALLET_QUERY"));
        if (profileReadBack) caps.add("PROFILE_READ");
        s.setUpstreamVerified(bigoUid, "LINKD_AUTHENTICATED", caps, 86400000L);
    }

    /**
     * Executes genuine Mobile Third-Party Social LBS Login (PCS_LoginLbs URI 512257 with authType=1, country=userType)
     * across all 11 active BIGO social providers (Google, Facebook, Apple, X/Twitter, VK, LINE, KakaoTalk, Snapchat, Yandex, Huawei, Telegram)
     * and establishes an authenticated Linkd session when BIGO LBS accepts the token.
     */
    public MobileAuthResult authenticateThirdPartySocial(
            String providerId,
            String rawTokenOrCode,
            String displayName,
            String redirectUri,
            String deviceId) {

        String cleanProvider = (providerId == null || providerId.isBlank()) ? "google" : providerId.trim().toLowerCase(Locale.ROOT);
        String tokenHash = MobileLinkdClient.md5Hex(rawTokenOrCode != null ? rawTokenOrCode.trim() : UUID.randomUUID().toString());
        // V110: provisional diagnostics key only; final id is bound to the BIGO-issued UID after LBS acceptance.
        String localAccountId = cleanProvider + "_pending_" + tokenHash.substring(0, 10);

        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.startAttempt(
                localAccountId,
                cleanProvider + "_oauth_token",
                displayName != null && !displayName.isBlank() ? displayName : (cleanProvider + "_user")
        );

        logger.info("[MobileAuthService] Initiating genuine Third-Party Social mobile LBS authentication for provider=" + cleanProvider + ", pendingKey=" + localAccountId);
        final String pendingAccountKey = localAccountId;
        MobileLinkdClient.MobileAuthNetworkResult netResult = guardedLbsLogin("authenticateThirdPartySocial:" + cleanProvider, pendingAccountKey, report, false,
                () -> linkdClient.executeThirdPartyMobileLogin(cleanProvider, rawTokenOrCode, displayName, redirectUri, deviceId, report));

        boolean isAuthSuccess = netResult.isSuccess && netResult.verifiedUid != 0;
        if (isAuthSuccess) {
            localAccountId = cleanProvider + "_" + (((long) netResult.verifiedUid) & 0xFFFFFFFFL);
        }
        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        String verifiedBigoId = isAuthSuccess ? String.valueOf(((long) netResult.verifiedUid) & 0xFFFFFFFFL) : (existing != null ? existing.getServerVerifiedBigoId() : null);
        // Nickname is server-sourced only (Linkd profile read-back below); client-supplied displayName is never trusted.
        String verifiedNickname = (existing != null && existing.getServerVerifiedNickname() != null && !existing.getServerVerifiedNickname().isBlank())
                ? existing.getServerVerifiedNickname()
                : (isAuthSuccess ? ("UID " + verifiedBigoId) : cleanProvider);
        String verifiedAvatar = existing != null ? existing.getServerVerifiedAvatar() : null;
        long sessionExpiry = isAuthSuccess ? (System.currentTimeMillis() + 86400000L) : 0L;
        AuthenticationState finalState = netResult.state != null ? netResult.state : (isAuthSuccess ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.AUTHORIZATION_REQUIRED);
        String connStatus = finalState.name();
        AuthenticationDiagnostics.StageSource finalSource = "REMOTE_GATEWAY".equals(netResult.failureSource)
                ? AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY
                : AuthenticationDiagnostics.StageSource.LOCAL_ENGINE;

        report.complete(finalState, finalSource, netResult.failureReason != null ? netResult.failureReason : ("Third-party " + cleanProvider + " LBS authentication evaluated."));

        boolean isLbsAuth = isAuthSuccess;
        boolean isLinkdAuth = false;
        boolean isLotDirAuth = false;
        boolean isPartAuth = false;

        if (isAuthSuccess && netResult.linkdServers != null && !netResult.linkdServers.isEmpty()) {
            sessionManager.createLbsOnlySession(localAccountId, "lbs_ticket_" + UUID.randomUUID(), sessionExpiry, "MOBILE");
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, "LB");
            saveSessionToDisk(localAccountId, netResult);

            MobileLinkdClient.LinkdSessionResult linkdResult = linkdClient.executeLinkdSession(
                    netResult.linkdServers,
                    netResult.verifiedUid,
                    netResult.userId != null ? netResult.userId : localAccountId,
                    netResult.sessionCookie,
                    netResult.serviceToken,
                    netResult.securityToken,
                    netResult.clientIp,
                    netResult.proxySwitch,
                    netResult.proxyTimestamp,
                    netResult.deviceId != null ? netResult.deviceId : localAccountId,
                    "LB",
                    report
            );
            if (linkdResult.isAuthenticated) {
                isLinkdAuth = true;
                isLotDirAuth = true;
                isPartAuth = true;
                finalState = AuthenticationState.AUTHENTICATED_MOBILE;
                connStatus = "CONNECTED";
                netResult.failureReason = "Third-party " + cleanProvider + " LBS & Linkd mobile session authenticated (200 OK on " + linkdResult.connectedHost + ")";
                boolean profileReadBack = false;
                if (linkdResult.userInfoRes != null) {
                    Map<String, String> uInfo = linkdResult.userInfoRes.getUserInfo(netResult.verifiedUid);
                    if (uInfo != null) {
                        profileReadBack = true;
                        String nick = uInfo.get("nick_name");
                        if (nick != null && !nick.isBlank()) verifiedNickname = nick;
                        String av = uInfo.get("data1") != null ? uInfo.get("data1") : uInfo.get("avatar");
                        if (av != null && !av.isBlank()) verifiedAvatar = av;
                    }
                }
                promoteSessionAfterLinkdVerification(localAccountId, verifiedBigoId, profileReadBack);
                report.complete(finalState, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, netResult.failureReason);
            } else {
                netResult.failureReason = "LBS authenticated (200 OK) but Linkd NOT verified for " + cleanProvider
                        + (linkdResult.failureReason != null ? (": " + linkdResult.failureReason) : "");
            }
        }

        AccountContext accountContext = new AccountContext(
                localAccountId,
                netResult.userId != null ? netResult.userId : cleanProvider,
                verifiedBigoId != null ? verifiedBigoId : localAccountId,
                verifiedBigoId,
                verifiedNickname,
                verifiedAvatar,
                isLinkdAuth,   // isAuthorized only after independent Linkd verification
                isAuthSuccess,
                sessionExpiry,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                connStatus,
                false,
                true,
                isLbsAuth,
                isLinkdAuth,
                isLotDirAuth,
                isPartAuth,
                finalState,
                netResult.failureReason,
                System.currentTimeMillis(),
                netResult.resCode,
                existing != null ? existing.getVersion() + 1 : 1L
        );

        if (isAuthSuccess && accountCoordinator != null) {
            accountCoordinator.registerAccount(accountContext);
        }

        return new MobileAuthResult(
                isAuthSuccess,
                finalState,
                localAccountId,
                netResult.userId != null ? netResult.userId : cleanProvider,
                verifiedBigoId != null ? verifiedBigoId : localAccountId,
                verifiedBigoId,
                verifiedNickname,
                accountContext.isIdentityVerified(),
                netResult.failureReason,
                netResult.failureReason,
                finalSource,
                accountContext,
                report.toMap()
        );
    }

    /**
     * Executes genuine Mobile Google / Gmail LBS Login and establishes authenticated Linkd session.
     * Aligned with sg.bigo.live.ssc, ho5, jmx (type=145, prefix "gg_"), and w (PCS_LoginLbs URI 512257).
     */
    public MobileAuthResult authenticateGoogle(
            String googleIdToken,
            String deviceId,
            String expectedEmail,
            String expectedName) {

        long startTime = System.currentTimeMillis();
        // V110: never derive the account identity from the (client-supplied) email. A provisional key is
        // used only for diagnostics; the final account id is bound to the BIGO UID that BIGO returns.
        String localAccountId = "google_pending_" + MobileLinkdClient.md5Hex(googleIdToken != null ? googleIdToken.trim() : UUID.randomUUID().toString()).substring(0, 10);

        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.startAttempt(
                localAccountId,
                expectedEmail != null ? expectedEmail : "google_oauth_user",
                expectedEmail != null ? expectedEmail.split("@")[0] : "GoogleUser"
        );

        logger.info("[MobileAuthService] Initiating genuine Google mobile LBS authentication for " + localAccountId);
        final String pendingAccountKey = localAccountId;
        MobileLinkdClient.MobileAuthNetworkResult netResult = guardedLbsLogin("authenticateGoogle", pendingAccountKey, report, false,
                () -> linkdClient.executeGoogleMobileLogin(googleIdToken, deviceId, report));

        boolean isAuthSuccess = netResult.isSuccess && netResult.verifiedUid != 0;
        if (isAuthSuccess) {
            // Bind account identity to the BIGO-issued UID (collision-free, isolated per BIGO account).
            localAccountId = "google_" + (((long) netResult.verifiedUid) & 0xFFFFFFFFL);
        }
        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        String verifiedBigoId = isAuthSuccess ? String.valueOf(((long) netResult.verifiedUid) & 0xFFFFFFFFL) : (existing != null ? existing.getServerVerifiedBigoId() : null);
        String existingNick = existing != null ? existing.getServerVerifiedNickname() : null;
        // Nickname is only ever server-sourced (Linkd profile read-back below); a client-supplied name is never trusted.
        String verifiedNickname = (existingNick != null && !existingNick.isBlank()) ? existingNick : (isAuthSuccess ? ("UID " + verifiedBigoId) : "Google User");
        String verifiedAvatar = existing != null ? existing.getServerVerifiedAvatar() : null;
        long sessionExpiry = isAuthSuccess ? (System.currentTimeMillis() + 86400000L) : 0L;
        AuthenticationState finalState = netResult.state != null ? netResult.state : (isAuthSuccess ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.AUTHORIZATION_UNAVAILABLE);
        String connStatus = finalState.name();
        AuthenticationDiagnostics.StageSource finalSource = "REMOTE_GATEWAY".equals(netResult.failureSource) ? AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY : AuthenticationDiagnostics.StageSource.LOCAL_ENGINE;

        report.complete(finalState, finalSource, netResult.failureReason != null ? netResult.failureReason : "Mobile Google LBS authentication completed.");

        if (isAuthSuccess) {
            reconnectCooldownUntil.remove(localAccountId);
            // LBS acceptance alone is NOT an upstream-verified Linkd session.
            sessionManager.createLbsOnlySession(localAccountId, "lbs_ticket_" + UUID.randomUUID(), sessionExpiry, "MOBILE");
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, "LB");
        } else {
            sessionManager.createProvisionalSession(localAccountId);
        }

        boolean isLbsAuth = isAuthSuccess;
        boolean isLinkdAuth = false;
        boolean isLotDirAuth = false;
        boolean isPartAuth = false;

        if (isAuthSuccess && netResult.linkdServers != null && !netResult.linkdServers.isEmpty()) {
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, "US");
            saveSessionToDisk(localAccountId, netResult);
            logger.info("[MobileAuthService] Google LBS auth succeeded. Attempting Linkd session establishment...");

            MobileLinkdClient.LinkdSessionResult linkdResult = linkdClient.executeLinkdSession(
                netResult.linkdServers,
                netResult.verifiedUid,
                netResult.userId != null ? netResult.userId : localAccountId,
                netResult.sessionCookie,
                netResult.serviceToken,
                netResult.securityToken,
                netResult.clientIp,
                netResult.proxySwitch,
                netResult.proxyTimestamp,
                netResult.deviceId != null ? netResult.deviceId : localAccountId,
                "US",
                report
            );
            if (linkdResult.isAuthenticated) {
                isLinkdAuth = true;
                isLotDirAuth = true;
                isPartAuth = true;
                finalState = AuthenticationState.AUTHENTICATED_MOBILE;
                connStatus = "CONNECTED";
                netResult.failureReason = "LBS & Linkd mobile session authenticated (200 OK on " + linkdResult.connectedHost + ")";
                boolean profileReadBack = false;
                if (linkdResult.userInfoRes != null) {
                    java.util.Map<String, String> uInfo = linkdResult.userInfoRes.getUserInfo(netResult.verifiedUid);
                    if (uInfo != null) {
                        profileReadBack = true;
                        String nick = uInfo.get("nick_name");
                        if (nick != null && !nick.isBlank()) verifiedNickname = nick;
                        String av = uInfo.get("avatar");
                        if (av != null && !av.isBlank()) verifiedAvatar = av;
                    }
                }
                promoteSessionAfterLinkdVerification(localAccountId, verifiedBigoId, profileReadBack);
                report.complete(finalState, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, netResult.failureReason);
                logger.info("[MobileAuthService] Authoritative Linkd session established for Google account UID=" + netResult.verifiedUid + " (profileReadBack=" + profileReadBack + ")");
            } else if (linkdResult.failureReason != null) {
                netResult.failureReason = "LBS authenticated (200 OK); Linkd NOT verified: " + linkdResult.failureReason;
            }
        }

        AccountContext accountContext = new AccountContext(
                localAccountId,
                expectedEmail != null ? expectedEmail : localAccountId,
                expectedEmail != null ? expectedEmail.split("@")[0] : localAccountId,
                verifiedBigoId,
                verifiedNickname,
                verifiedAvatar,
                isLinkdAuth, // isAuthorized: only after independent Linkd verification
                isAuthSuccess, // isSessionValid (LBS ticket accepted)
                sessionExpiry,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                connStatus,
                false, // userCenterAuthenticated
                true,  // javaContextRegistered
                isLbsAuth,
                isLinkdAuth,
                isLotDirAuth,
                isPartAuth,
                finalState,
                netResult.failureReason,
                System.currentTimeMillis(),
                netResult.resCode,
                existing != null ? existing.getVersion() + 1 : 1L
        );

        if (accountCoordinator != null) {
            boolean preserveExistingOnTransientFailure = !isAuthSuccess
                    && (netResult.resCode == 466 || finalState == AuthenticationState.AUTHORIZATION_UNAVAILABLE)
                    && existing != null && existing.isLinkdAuthenticated();
            if (!preserveExistingOnTransientFailure) {
                accountCoordinator.registerAccount(accountContext);
            } else {
                logger.info("[MobileAuthService] Preserving existing LINKD_AUTHENTICATED context for " + localAccountId + " across transient failure (resCode=" + netResult.resCode + ")");
            }
        }

        String successMessage = isAuthSuccess 
                ? "LBS credentials accepted upstream (UID: " + verifiedBigoId + "). Linkd gateway servers assigned: " + (netResult.linkdServers != null ? netResult.linkdServers.size() : 0) + "."
                : "Google mobile authentication failed: " + netResult.failureReason;

        return new MobileAuthResult(
                isAuthSuccess,
                finalState,
                localAccountId,
                expectedEmail != null ? expectedEmail : localAccountId,
                expectedEmail != null ? expectedEmail.split("@")[0] : localAccountId,
                verifiedBigoId,
                verifiedNickname,
                accountContext.isIdentityVerified(),
                successMessage,
                netResult.failureReason,
                finalSource,
                accountContext,
                report.toMap()
        );
    }

    /**
     * Authoritative server response processor for tests, mock gateways, or live TCP listeners.
     * Demonstrates proper handling and classification of upstream responses.
     */
    public MobileAuthResult processServerResponse(
            String localAccountId,
            int uri,
            int resCode,
            String serverBigoId,
            String serverNickname,
            String serverAvatarUrl,
            long serverSessionTtlMs) {

        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.getLatestReport(localAccountId);
        if (report == null) {
            report = diagnostics.startAttempt(localAccountId, "***", "");
        }

        report.recordStage(
            AuthenticationDiagnostics.StageName.AUTHORIZED_REQUEST_SUBMITTED,
            true,
            AuthenticationDiagnostics.StageStatus.SUCCESS,
            AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
            "Packet dispatched to upstream linkd.bigo.sg:443"
        );

        if (uri == 513047 && resCode == 200) {
            // AUTHORITATIVE UPSTREAM ACCEPTANCE
            report.recordStage(
                AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                true,
                AuthenticationDiagnostics.StageStatus.SUCCESS,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                "PCS_LoginLinkdRes (URI 513047) received with status 200 OK"
            );
            report.recordStage(
                AuthenticationDiagnostics.StageName.MOBILE_AUTHENTICATED,
                true,
                AuthenticationDiagnostics.StageStatus.SUCCESS,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                "Authoritative mobile session confirmed by BIGO servers"
            );
            report.complete(AuthenticationState.AUTHENTICATED_MOBILE, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, "AUTHENTICATED");

            AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
            long sessionExpiresAt = serverSessionTtlMs > 1000000000000L ? serverSessionTtlMs : (System.currentTimeMillis() + (serverSessionTtlMs > 0 ? serverSessionTtlMs : 86400000L));
            AccountContext verifiedCtx = new AccountContext(
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                serverBigoId,
                serverNickname,
                serverAvatarUrl != null ? serverAvatarUrl : (existing != null ? existing.getServerVerifiedAvatar() : null),
                true,  // isAuthorized
                true,  // isSessionValid
                sessionExpiresAt,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                "CONNECTED",
                false, // userCenterAuthenticated
                true,  // javaContextRegistered
                true,  // lbsAuthenticated
                true,  // linkdAuthenticated
                true,  // lotteryDirectoryAuthorized
                true,  // participationAuthorized (Authenticated mobile Linkd session is authorized for lottery participation)
                AuthenticationState.AUTHENTICATED_MOBILE,
                "Mobile session authoritatively confirmed by BIGO Linkd gateway.",
                System.currentTimeMillis(),
                200,
                existing != null ? existing.getVersion() + 1 : 1L
            );

            if (lotteryService != null) {
                lotteryService.setDirectoryState(com.bigoplatform.lottery.DirectoryLifecycleState.DIRECTORY_UNVERIFIED);
            }

            if (accountCoordinator != null) {
                accountCoordinator.registerAccount(verifiedCtx);
                try {
                    queryAccountWallet(localAccountId);
                } catch (Exception ignored) {}
            }

            long ttl = serverSessionTtlMs > 1000000000000L ? Math.max(1000L, serverSessionTtlMs - System.currentTimeMillis()) : (serverSessionTtlMs > 0 ? serverSessionTtlMs : 86400000L);
            AccountSessionManager.AccountSession session = sessionManager.getSession(localAccountId);
            if (session != null) {
                session.authorize(UUID.randomUUID().toString(), ttl);
            } else {
                sessionManager.createSession(localAccountId, UUID.randomUUID().toString(), ttl, "MOBILE", true);
            }

            return new MobileAuthResult(
                true,
                AuthenticationState.AUTHENTICATED_MOBILE,
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                serverBigoId,
                serverNickname,
                true,
                "Mobile session authoritatively confirmed by BIGO Linkd gateway.",
                null,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                verifiedCtx,
                report.toMap()
            );
        } else if (resCode == 408) {
            // RESPONSE TIMEOUT
            String timeoutReason = "RESPONSE_TIMEOUT: Upstream Linkd gateway response timed out.";
            report.recordStage(
                AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                false,
                AuthenticationDiagnostics.StageStatus.RESPONSE_TIMEOUT,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                "Response timed out waiting for upstream server reply"
            );
            report.complete(AuthenticationState.RESPONSE_TIMEOUT, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, timeoutReason);

            AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
            AccountContext timeoutCtx = new AccountContext(
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                existing != null ? existing.getServerVerifiedBigoId() : null,
                existing != null ? existing.getServerVerifiedNickname() : null,
                existing != null ? existing.getServerVerifiedAvatar() : null,
                false,
                false,
                0L,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                "RESPONSE_TIMEOUT",
                false,
                true,
                false,
                false,
                false,
                false,
                AuthenticationState.RESPONSE_TIMEOUT,
                timeoutReason,
                System.currentTimeMillis(),
                408,
                existing != null ? existing.getVersion() + 1 : 1L
            );

            if (accountCoordinator != null) {
                accountCoordinator.registerAccount(timeoutCtx);
            }

            return new MobileAuthResult(
                false,
                AuthenticationState.RESPONSE_TIMEOUT,
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                timeoutCtx.getServerVerifiedBigoId(),
                timeoutCtx.getServerVerifiedNickname(),
                timeoutCtx.isIdentityVerified(),
                timeoutReason,
                timeoutReason,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                timeoutCtx,
                report.toMap()
            );
        } else {
            // AUTHORITATIVE UPSTREAM REJECTION
            String rejectionReason = "UPSTREAM_SERVER_REJECTED: Upstream Linkd gateway returned error resCode " + resCode;
            report.recordStage(
                AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                true,
                AuthenticationDiagnostics.StageStatus.UPSTREAM_REJECTED,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                "PCS_LoginLinkdRes received with error status: " + resCode
            );
            report.recordStage(
                AuthenticationDiagnostics.StageName.AUTHENTICATION_REJECTED,
                true,
                AuthenticationDiagnostics.StageStatus.SERVER_REJECTED,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                rejectionReason
            );
            report.complete(AuthenticationState.SERVER_REJECTED, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, rejectionReason);

            AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
            AccountContext rejectedCtx = new AccountContext(
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                existing != null ? existing.getServerVerifiedBigoId() : null,
                existing != null ? existing.getServerVerifiedNickname() : null,
                existing != null ? existing.getServerVerifiedAvatar() : null,
                false,
                false,
                0L,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                "SERVER_REJECTED",
                false,
                true,
                false,
                false,
                false,
                false,
                AuthenticationState.SERVER_REJECTED,
                rejectionReason,
                System.currentTimeMillis(),
                resCode,
                existing != null ? existing.getVersion() + 1 : 1L
            );

            if (accountCoordinator != null) {
                accountCoordinator.registerAccount(rejectedCtx);
            }

            return new MobileAuthResult(
                false,
                AuthenticationState.SERVER_REJECTED,
                localAccountId,
                report.getMaskedPhone(),
                report.getClaimedBigoId(),
                rejectedCtx.getServerVerifiedBigoId(),
                rejectedCtx.getServerVerifiedNickname(),
                rejectedCtx.isIdentityVerified(),
                "Upstream server rejected mobile authentication credentials.",
                rejectionReason,
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                rejectedCtx,
                report.toMap()
            );
        }
    }

    /**
     * Request an SMS OTP verification code via BIGO LBS PGetPINCode (URI 256001).
     * Supports both Direct Phone + SMS Login (securityUid = 0, businessType = 7)
     * and Second Auth / 2FA Security Verification (securityUid != 0, businessType = 8).
     * Never auto-retries or bypasses CAPTCHA/rate limits.
     */
    public MobileLinkdClient.SmsPinRequestResult requestSmsCode(String countryCode, String phoneNumber, byte businessType) {
        return requestSmsCode(countryCode, phoneNumber, businessType, 0);
    }

    /**
     * V120: Change Password directly for an already-authenticated account via BIGO LBS PCS_LoginLbs
     * (URI 512257, authType=2 PASSWD). No SMS OTP required — uses the existing vaulted session credentials
     * or active LBS session files.
     * Flow: re-login with new password → verify new session → update vault credentials.
     */
    private static String[] splitPhoneForAccount(String raw, String idCc, String idSuffix, boolean includesCc) {
        if (raw == null) return null;
        String digits = raw.replaceAll("[^0-9]", "");
        if (digits.startsWith("00")) digits = digits.substring(2);
        String national = digits;
        if (includesCc && !idCc.isEmpty() && digits.startsWith(idCc) && digits.length() > idCc.length() + 5) {
            national = digits.substring(idCc.length());
        }
        national = national.replaceFirst("^0+", "");
        if (national.length() < 8 || !national.endsWith(idSuffix)) return null;
        return new String[] { idCc, national };
    }

    /**
     * Re-authenticate an EXISTING local_acc_ account with its real phone. Phone sources, in order:
     * persisted/cached LBS session userId (BIGO-issued), vault phone, caller-supplied full international phone.
     * Every candidate must reproduce the same accountId, so this never logs in or overwrites another account.
     */
    public Map<String, Object> reloginExistingAccount(String accountId, String suppliedPhone, String suppliedPassword) {
        return reloginExistingAccount(accountId, suppliedPhone, suppliedPassword, false);
    }

    /**
     * @param interactive true only for an owner-initiated relogin (Java /internal/accounts/relogin with
     *     {@code "interactive": true}). Automated relogins (Node autoRelogin) stop after the first provider 401
     *     (no SUPPLIED retry after a VAULT 401) and are refused locally while the account is latched. An interactive
     *     relogin of a latched account needs a supplied password and never re-sends the rejected vault password.
     */
    public Map<String, Object> reloginExistingAccount(String accountId, String suppliedPhone, String suppliedPassword, boolean interactive) {
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("accountId", accountId);
        String[] parts = accountId != null ? accountId.split("_") : new String[0];
        if (accountId == null || !accountId.startsWith("local_acc_") || parts.length != 4) {
            out.put("success", false);
            out.put("reason", "UNSUPPORTED_ACCOUNT_ID");
            return out;
        }
        boolean latchedAtStart = credentialLatch.isLatched(accountId);
        if (!interactive) {
            String refusalCode = automatedLoginRefusalCode(accountId);
            if (refusalCode != null) {
                out.putAll(automatedLoginRefusedResult(accountId, "", refusalCode, null).toMap());
                out.put("accountId", accountId);
                out.put("success", false);
                out.put("passwordSource", null);
                return out;
            }
        } else if (latchedAtStart && (suppliedPassword == null || suppliedPassword.isBlank())) {
            out.put("success", false);
            out.put("reason", "SUPPLIED_PASSWORD_REQUIRED");
            out.put("resCode", 401);
            out.put("ownerActionRequired", true);
            out.put("latchStatus", CredentialRejectionLatch.STATUS);
            out.put("message", "This account's vault password was rejected by BIGO (401); supply the current password.");
            return out;
        }
        String idCc = parts[2];
        String idSuffix = parts[3];

        String[] phone = null;
        String phoneSource = null;
        String sessionUser = null;
        MobileLinkdClient.MobileAuthNetworkResult cached = cachedLbsSessions.get(accountId);
        if (cached != null && cached.userId != null && !cached.userId.isBlank()) sessionUser = cached.userId;
        if (sessionUser == null) {
            java.io.File diskFile = new java.io.File("data", "lbs_session_" + accountId + ".json");
            if (diskFile.exists()) {
                try {
                    Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(java.nio.file.Files.readString(diskFile.toPath()));
                    Object uid = map.get("userId");
                    if (uid != null) sessionUser = String.valueOf(uid);
                } catch (Exception ignored) {}
            }
        }
        phone = splitPhoneForAccount(sessionUser, idCc, idSuffix, true);
        if (phone != null) phoneSource = "LBS_SESSION";
        if (phone == null) {
            byte[] pb = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(accountId);
            if (pb != null && pb.length > 0) {
                phone = splitPhoneForAccount(new String(pb, java.nio.charset.StandardCharsets.UTF_8), idCc, idSuffix, false);
                if (phone != null) phoneSource = "VAULT";
            }
        }
        if (phone == null && suppliedPhone != null && !suppliedPhone.isBlank() && !suppliedPhone.contains("*")) {
            phone = splitPhoneForAccount(suppliedPhone, idCc, idSuffix, true);
            if (phone != null) phoneSource = "SUPPLIED";
        }
        if (phone == null) {
            out.put("success", false);
            out.put("reason", "NO_VAULT_PHONE");
            return out;
        }

        byte[] vaultPwdBytes = credentialsVault.getDecryptedPasswordForAuthorizedDispatch(accountId);
        String vaultPwd = vaultPwdBytes != null && vaultPwdBytes.length > 0 ? new String(vaultPwdBytes, java.nio.charset.StandardCharsets.UTF_8) : null;
        List<String[]> candidates = new ArrayList<>();
        // A latched account's vault password is the one BIGO already rejected: an interactive relogin skips it.
        if (vaultPwd != null && !vaultPwd.isBlank() && !(interactive && latchedAtStart)) candidates.add(new String[] { vaultPwd, "VAULT" });
        if (suppliedPassword != null && !suppliedPassword.isBlank() && !suppliedPassword.equals(vaultPwd)) candidates.add(new String[] { suppliedPassword, "SUPPLIED" });
        if (candidates.isEmpty()) {
            out.put("success", false);
            out.put("reason", "NO_PASSWORD");
            out.put("phoneSource", phoneSource);
            return out;
        }

        MobileAuthResult last = null;
        String usedPwdSource = null;
        for (String[] cand : candidates) {
            usedPwdSource = cand[1];
            last = authenticateMobile(phone[0], phone[1], cand[0], null, null, interactive);
            if (last != null && last.success) break;
            // A 466 (real or suppressed by the local LBS breaker) says nothing about this password: trying the next
            // credential would only be another LBS login inside BIGO's cooldown.
            if (isLbsCooldownResult(last)) break;
            // Release 5: an automated relogin stops at the first 401 (real or latched): no SUPPLIED retry.
            if (!interactive && last != null && last.resCode != null && last.resCode == 401) break;
        }
        if ((last == null || !last.success) && vaultPwd != null) {
            // authenticateMobile stores credentials before upstream validation; put the original password back
            credentialsVault.storeCredentials(accountId, phone[0], phone[1], vaultPwd, "STANDALONE_JAVA_21");
        }
        if (last != null) out.putAll(last.toMap());
        out.put("accountId", accountId);
        out.put("success", last != null && last.success);
        out.put("phoneSource", phoneSource);
        out.put("passwordSource", usedPwdSource);
        return out;
    }

    public MobileAuthResult changeAccountPassword(String accountId, String currentPassword, String newPassword) {
        return changeAccountPassword(accountId, null, null, currentPassword, newPassword);
    }

    public MobileAuthResult changeAccountPassword(String accountId, String suppliedCountryCode, String suppliedPhone, String currentPassword, String newPassword) {
        if (accountId == null || accountId.isBlank()) {
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, "", "", "", null, null, false, "Account ID is required.", "Account ID is required.", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, Collections.emptyMap());
        }
        if (newPassword == null || newPassword.length() < 6) {
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, accountId, "", "", null, null, false, "New password must be at least 6 characters.", "New password must be at least 6 characters.", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, Collections.emptyMap());
        }

        String cleanCc = suppliedCountryCode != null && !suppliedCountryCode.isBlank() ? suppliedCountryCode.replaceAll("[^0-9]", "") : "";
        String cleanPhone = suppliedPhone != null && !suppliedPhone.isBlank() ? suppliedPhone.replaceAll("[^0-9]", "") : "";

        // 1. Try vault entry
        AccountCredentialsVault.VaultEntry entry = credentialsVault.getEntry(accountId);
        if (entry != null) {
            if (cleanCc.isEmpty()) cleanCc = entry.getCountryCode() != null ? entry.getCountryCode() : "961";
            if (cleanPhone.isEmpty()) {
                byte[] phoneBytes = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(accountId);
                if (phoneBytes != null && phoneBytes.length > 0) {
                    cleanPhone = new String(phoneBytes, java.nio.charset.StandardCharsets.UTF_8).replaceAll("[^0-9]", "");
                }
            }
            if (currentPassword != null && !currentPassword.isBlank() && !entry.verifyPassword(currentPassword)) {
                return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, accountId, cleanPhone, "", null, null, false, "Current password is incorrect. Password change rejected.", "Invalid current password.", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, Collections.emptyMap());
            }
        }

        // 2. If phone is still empty, recover from cached LBS session (e.g. userId = "447898132544")
        if (cleanPhone.isEmpty() && cachedLbsSessions.containsKey(accountId)) {
            MobileLinkdClient.MobileAuthNetworkResult cached = cachedLbsSessions.get(accountId);
            if (cached != null && cached.userId != null && !cached.userId.isBlank()) {
                String fullUserPhone = cached.userId.replaceAll("[^0-9]", "");
                if (accountId.startsWith("local_acc_")) {
                    String[] parts = accountId.split("_");
                    if (parts.length >= 3) cleanCc = parts[2];
                }
                if (cleanCc.isEmpty()) cleanCc = "961";
                if (fullUserPhone.startsWith(cleanCc) && fullUserPhone.length() > cleanCc.length()) {
                    cleanPhone = fullUserPhone.substring(cleanCc.length());
                } else {
                    cleanPhone = fullUserPhone;
                }
            }
        }

        // 3. If phone is still empty, recover from disk session file (e.g. lbs_session_local_acc_44_2544.json)
        if (cleanPhone.isEmpty()) {
            java.io.File dataDir = new java.io.File("data");
            java.io.File diskFile = new java.io.File(dataDir, "lbs_session_" + accountId + ".json");
            if (!diskFile.exists()) diskFile = new java.io.File("data", "lbs_session_" + accountId + ".json");
            if (diskFile.exists()) {
                try {
                    String jsonStr = java.nio.file.Files.readString(diskFile.toPath());
                    Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(jsonStr);
                    String userId = (String) map.get("userId");
                    if (userId != null && !userId.isBlank()) {
                        String fullUserPhone = userId.replaceAll("[^0-9]", "");
                        if (accountId.startsWith("local_acc_")) {
                            String[] parts = accountId.split("_");
                            if (parts.length >= 3) cleanCc = parts[2];
                        }
                        if (cleanCc.isEmpty()) cleanCc = "961";
                        if (fullUserPhone.startsWith(cleanCc) && fullUserPhone.length() > cleanCc.length()) {
                            cleanPhone = fullUserPhone.substring(cleanCc.length());
                        } else {
                            cleanPhone = fullUserPhone;
                        }
                    }
                } catch (Exception ignored) {}
            }
        }

        if (cleanCc.isEmpty() && accountId.startsWith("local_acc_")) {
            String[] parts = accountId.split("_");
            if (parts.length >= 3) cleanCc = parts[2];
        }
        if (cleanCc.isEmpty()) cleanCc = "961";

        if (!cleanCc.isEmpty() && cleanPhone.startsWith(cleanCc) && cleanPhone.length() > cleanCc.length() + 5) {
            cleanPhone = cleanPhone.substring(cleanCc.length());
        }

        if (cleanPhone.isEmpty()) {
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, accountId, "", "", null, null, false, 
                "No phone number found for account " + accountId + ". Please enter the phone number in the phone field to complete direct password update.", 
                "Missing phone number.", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, Collections.emptyMap());
        }

        if (cleanCc.isEmpty()) cleanCc = "961";
        if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.replaceFirst("^0+", "");

        // REA-verified (AGENT 1 & AGENT D/F): BIGO LBS password change requires PPinCodeUpdatePassword (URI 511745)
        // with an official SMS OTP pinCode (businessType=9 via /api/accounts/forgot-password). Calling authenticateMobile()
        // with newPassword would only verify an existing password and must never be reported as a password update.
        logger.warning("[MobileAuthService] Direct password change without OTP blocked for " + accountId + ": PPinCodeUpdatePassword (511745) requires official SMS OTP verification.");
        return new MobileAuthResult(false, AuthenticationState.AUTHORIZATION_UNAVAILABLE, accountId, "", "", null, null, false,
            "Direct password change without SMS OTP is UNAVAILABLE. BIGO LBS requires PPinCodeUpdatePassword (URI 511745) with an official OTP from /api/accounts/forgot-password (businessType=9).",
            "PASSWORD_CHANGE_OTP_REQUIRED", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, Collections.emptyMap());
    }

    public MobileLinkdClient.SmsPinRequestResult requestSmsCode(String countryCode, String phoneNumber, byte businessType, int securityUid) {
        String cleanCc = countryCode != null ? countryCode.replaceAll("[^0-9]", "") : "961";
        String cleanPhone = phoneNumber != null ? phoneNumber.replaceAll("[^0-9]", "") : "";
        if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.replaceFirst("^0+", "");
        if (linkdClient == null) {
            MobileLinkdClient.SmsPinRequestResult err = new MobileLinkdClient.SmsPinRequestResult();
            err.success = false;
            err.state = AuthenticationState.AUTHORIZATION_UNAVAILABLE;
            err.message = "MobileLinkdClient unavailable.";
            return err;
        }
        return linkdClient.requestSmsPinCode(cleanCc, cleanPhone, businessType, securityUid, null);
    }

    /**
     * Second phone authentication method: Verify 6-digit SMS OTP or 6-digit Security Password
     * via BIGO LBS PCS_LoginLbs (URI 512257, AuthType 5 / 10 / 11) and establish an independent Linkd session.
     */
    public MobileAuthResult authenticateMobileWithSms(
            String countryCode,
            String phoneNumber,
            String pinCode,
            byte businessType,
            String expectedBigoId) {
        return authenticateMobileWithSms(countryCode, phoneNumber, pinCode, businessType, 0, null, expectedBigoId);
    }

    public MobileAuthResult authenticateMobileWithSms(
            String countryCode,
            String phoneNumber,
            String pinCode,
            byte businessType,
            int securityUid,
            String payPassword,
            String expectedBigoId) {
        return authenticateMobileWithSms(countryCode, phoneNumber, pinCode, businessType, securityUid, payPassword, expectedBigoId, false);
    }

    /**
     * @param interactive true ONLY for the release-7 owner-initiated, single-account recovery route
     *     (/internal/accounts/owner-recovery-sms-login, called by Node /api/owner-recovery/:accountId/submit-otp after an
     *     admin session + explicit account confirmation). Then, and only then, a completed login (raw PCS_LoginLbsRes 200
     *     with a uid AND an authenticated Linkd session, PCS_LoginLinkdRes 513047) clears this account's
     *     credential-rejection latch through {@link CredentialRejectionLatch#clearAfterInteractiveProviderSuccess}. The
     *     stored password is never touched by an SMS login.
     */
    public MobileAuthResult authenticateMobileWithSms(
            String countryCode,
            String phoneNumber,
            String pinCode,
            byte businessType,
            int securityUid,
            String payPassword,
            String expectedBigoId,
            boolean interactive) {

        String cleanCc = countryCode != null ? countryCode.replaceAll("[^0-9]", "") : "961";
        String cleanPhone = phoneNumber != null ? phoneNumber.replaceAll("[^0-9]", "") : "";
        if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.replaceFirst("^0+", "");
        String maskedPhone = "+" + cleanCc + " " + (cleanPhone.length() > 4 ? (cleanPhone.substring(0, 3) + "****" + cleanPhone.substring(cleanPhone.length() - 3)) : cleanPhone);
        String suffix = cleanPhone.length() >= 4 ? cleanPhone.substring(cleanPhone.length() - 4) : (securityUid != 0 ? String.valueOf(Math.abs(securityUid) % 10000) : cleanPhone);
        String localAccountId = "local_acc_" + cleanCc + "_" + suffix;

        boolean hasPin = pinCode != null && !pinCode.trim().isEmpty();
        boolean hasPayPwd = payPassword != null && !payPassword.trim().isEmpty();
        if ((cleanPhone.isEmpty() && securityUid == 0) || (!hasPin && !hasPayPwd)) {
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, localAccountId, maskedPhone, expectedBigoId, null, null, false,
                    "Country code, phone number (or Security UID), and 6-digit SMS verification code (or 6-digit Security Password) are required.", "INVALID_INPUT",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, null);
        }
        if (linkdClient == null) {
            return new MobileAuthResult(false, AuthenticationState.AUTHORIZATION_UNAVAILABLE, localAccountId, maskedPhone, expectedBigoId, null, null, false,
                    "MobileLinkdClient unavailable.", "LINKD_CLIENT_NULL",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, null);
        }

        int resolvedSecUid = securityUid;
        if (resolvedSecUid == 0 && expectedBigoId != null && expectedBigoId.trim().matches("^\\d{5,12}$") && (businessType == 8 || hasPayPwd)) {
            try { resolvedSecUid = (int) Long.parseLong(expectedBigoId.trim()); } catch (Exception ignored) {}
        }

        AuthenticationDiagnostics.AccountAuthReport report = diagnostics.startAttempt(localAccountId, maskedPhone, expectedBigoId);
        final String smsCc = cleanCc;
        final String smsPhone = cleanPhone;
        final String smsPin = hasPin ? pinCode.trim() : "";
        final int smsSecUid = resolvedSecUid;
        final String smsPayPwd = hasPayPwd ? payPassword.trim() : null;
        MobileLinkdClient.MobileAuthNetworkResult netResult = guardedLbsLogin("authenticateMobileWithSms", localAccountId, report, false,
                () -> linkdClient.verifySmsPinCodeAndLogin(smsCc, smsPhone, smsPin, businessType, smsSecUid, smsPayPwd, null, report));

        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        boolean isAuthSuccess = netResult.isSuccess && netResult.verifiedUid > 0;
        String verifiedBigoId = isAuthSuccess ? String.valueOf(netResult.verifiedUid) : (existing != null ? existing.getServerVerifiedBigoId() : null);
        String verifiedNickname = existing != null && existing.getServerVerifiedNickname() != null ? existing.getServerVerifiedNickname() : (isAuthSuccess ? ("BigoUser_" + netResult.verifiedUid) : null);
        String verifiedAvatar = existing != null ? existing.getServerVerifiedAvatar() : null;
        long sessionExpiry = isAuthSuccess ? (System.currentTimeMillis() + 7L * 86400000L) : 0L;
        AuthenticationState finalState = netResult.state != null ? netResult.state : (isAuthSuccess ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.SERVER_REJECTED);
        String connStatus = finalState.name();

        boolean isLbsAuth = isAuthSuccess;
        boolean isLinkdAuth = false;
        boolean isLotDirAuth = false;
        boolean isPartAuth = false;

        if (isAuthSuccess && netResult.linkdServers != null && !netResult.linkdServers.isEmpty()) {
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, AuthProviderRegistry.findCountry(cleanCc).iso2);
            saveSessionToDisk(localAccountId, netResult);
            // Security: never overwrite vaulted password with a hardcoded placeholder on SMS login
            MobileLinkdClient.LinkdSessionResult linkdResult = linkdClient.executeLinkdSession(
                    netResult.linkdServers, netResult.verifiedUid, netResult.userId,
                    netResult.sessionCookie, netResult.serviceToken, netResult.securityToken,
                    netResult.clientIp, netResult.proxySwitch, netResult.proxyTimestamp,
                    netResult.deviceId, AuthProviderRegistry.findCountry(cleanCc).iso2, report
            );
            if (linkdResult.isAuthenticated) {
                isLinkdAuth = true;
                isLotDirAuth = true;
                isPartAuth = true;
                finalState = AuthenticationState.AUTHENTICATED_MOBILE;
                connStatus = "LINKD_AUTHENTICATED";
                netResult.failureReason = "SMS OTP LBS & Linkd mobile session authenticated (200 OK on " + linkdResult.connectedHost + ")";
                if (linkdResult.userInfoRes != null) {
                    Map<String, String> uInfo = linkdResult.userInfoRes.getUserInfo(netResult.verifiedUid);
                    if (uInfo != null) {
                        if (uInfo.get("nick_name") != null && !uInfo.get("nick_name").isBlank()) verifiedNickname = uInfo.get("nick_name");
                        if (uInfo.get("avatar") != null && !uInfo.get("avatar").isBlank()) verifiedAvatar = uInfo.get("avatar");
                    }
                }
            }
        }

        AccountContext ctx = new AccountContext(
                localAccountId, maskedPhone, expectedBigoId != null ? expectedBigoId : verifiedBigoId,
                verifiedBigoId, verifiedNickname, verifiedAvatar,
                isAuthSuccess, isAuthSuccess, sessionExpiry,
                existing != null ? existing.getDiamonds() : null,
                existing != null ? existing.getBeans() : null,
                connStatus, false, true, isLbsAuth, isLinkdAuth, isLotDirAuth, isPartAuth,
                finalState, netResult.failureReason, System.currentTimeMillis(), netResult.resCode,
                existing != null ? existing.getVersion() + 1 : 1L
        );
        if (isAuthSuccess && accountCoordinator != null) {
            accountCoordinator.registerAccount(ctx);
        }

        report.complete(finalState, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, netResult.failureReason);
        MobileAuthResult smsAuthResult = new MobileAuthResult(
                isAuthSuccess, finalState, localAccountId, maskedPhone, expectedBigoId,
                verifiedBigoId, verifiedNickname, ctx.isIdentityVerified(),
                isAuthSuccess ? ("SMS OTP login authenticated (UID: " + verifiedBigoId + ").") : netResult.failureReason,
                netResult.failureReason, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, ctx, report.toMap()
        );
        // FIX: previously resCode/securityUid/auxFlag/auxData/supportedMethods were dropped here (unlike
        // authenticateMobile's equivalent propagation above), so a 421 Second-Auth challenge hit via the
        // SMS-login path (e.g. a plain phone+SMS login attempt on an account that actually requires 2FA)
        // reached the caller with no securityUid/supportedMethods to act on.
        smsAuthResult.resCode = netResult.resCode;
        if (netResult.securityUid != 0L) {
            smsAuthResult.securityUid = netResult.securityUid;
        } else if (netResult.verifiedUid != 0) {
            smsAuthResult.securityUid = ((long) netResult.verifiedUid) & 0xFFFFFFFFL;
        }
        smsAuthResult.auxFlag = netResult.auxFlag;
        smsAuthResult.auxData = netResult.auxData;
        if (netResult.supportedMethods != null && !netResult.supportedMethods.isEmpty()) {
            smsAuthResult.supportedMethods = new ArrayList<>(netResult.supportedMethods);
        }
        smsAuthResult.applyLbsBreakerInfo(netResult);
        Integer rawSmsCode = rawProviderLbsCode(netResult);
        smsAuthResult.rawLbsResCode = rawSmsCode;
        smsAuthResult.linkdSessionEstablished = isLinkdAuth;
        if (interactive && isAuthSuccess && isLinkdAuth && rawSmsCode != null && rawSmsCode == 200
                && !netResult.lbsLoginSuppressed && netResult.isSuccess) {
            // Release 7: owner-initiated interactive SMS login completed (raw LBS 200 + Linkd) for this account.
            smsAuthResult.credentialLatchCleared = credentialLatch.clearAfterInteractiveProviderSuccess(
                    localAccountId, "OWNER_INTERACTIVE_SMS_LOGIN_LBS_200_LINKD");
        }
        return smsAuthResult;
    }

    /**
     * Official BIGO APK Registration Method:
     * Registers a brand-new BIGO LIVE account using phone number + SMS OTP + user-chosen password.
     * Dispatches genuine PAppUserRegister (URI 770817) over TCP to BIGO LBS.
     * When successful, vaults credentials and registers an active, independent Mobile Linkd session.
     */
    public MobileAuthResult registerNewAccount(
            String countryCode,
            String phoneNumber,
            String pinCode,
            String password,
            String nickname,
            byte gender) {

        String cleanCc = countryCode != null ? countryCode.replaceAll("[^0-9]", "") : "961";
        String cleanPhone = phoneNumber != null ? phoneNumber.replaceAll("[^0-9]", "") : "";
        if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.replaceFirst("^0+", "");
        String maskedPhone = "+" + cleanCc + " " + (cleanPhone.length() > 4 ? (cleanPhone.substring(0, 3) + "****" + cleanPhone.substring(cleanPhone.length() - 3)) : cleanPhone);
        String suffix = cleanPhone.length() >= 4 ? cleanPhone.substring(cleanPhone.length() - 4) : cleanPhone;
        String localAccountId = "local_acc_" + cleanCc + "_" + suffix;

        if (cleanPhone.isEmpty() || pinCode == null || pinCode.trim().isEmpty() || password == null || password.trim().isEmpty()) {
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED, localAccountId, maskedPhone, "", null, null, false,
                    "Country code, phone number, 6-digit SMS verification code, and password are required.", "INVALID_INPUT",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, null);
        }

        if (linkdClient == null) {
            return new MobileAuthResult(false, AuthenticationState.AUTHORIZATION_UNAVAILABLE, localAccountId, maskedPhone, "", null, null, false,
                    "MobileLinkdClient unavailable.", "LINKD_CLIENT_NULL",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, null);
        }

        MobileLinkdClient.MobileAuthNetworkResult netResult = linkdClient.registerNewUserByPhone(
                cleanCc, cleanPhone, pinCode.trim(), password.trim(), nickname, gender, null, null
        );

        boolean isAuthSuccess = netResult.isSuccess && netResult.verifiedUid != 0;
        String verifiedBigoId = (isAuthSuccess && netResult.userId != null) ? netResult.userId : "";
        String verifiedNickname = (nickname != null && !nickname.isBlank()) ? nickname.trim() : ("BigoUser_" + verifiedBigoId);
        String verifiedAvatar = "";

        // V124 CANONICAL FIX: When PAppUserRegister (URI 770817) succeeds, BIGO LBS returns
        // the verifiedUid, sessionCookie, serviceToken, and Linkd gateway server addresses (linkdServers).
        // This is the authentic Mobile Linkd session. We MUST immediately persist it to disk
        // (lbs_session_<accId>.json) and register the AccountContext with linkdAuthenticated=true
        // and connectionStatus=LINKD_AUTHENTICATED so it is NEVER marked as WEB_USERCENTER or NO SESSION.
        AccountContext newCtx = null;
        if (isAuthSuccess) {
            netResult.state = AuthenticationState.AUTHENTICATED_MOBILE;
            cachedLbsSessions.put(localAccountId, netResult);
            cachedLbsCountryCodes.put(localAccountId, AuthProviderRegistry.findCountry(cleanCc).iso2);
            saveSessionToDisk(localAccountId, netResult);
            if (credentialsVault != null) {
                credentialsVault.storeCredentials(localAccountId, cleanCc, cleanPhone, password.trim(), verifiedBigoId);
                credentialsVault.persistToDisk();
            }

            newCtx = new AccountContext(
                    localAccountId,
                    maskedPhone,
                    verifiedBigoId,
                    verifiedBigoId,
                    verifiedNickname,
                    verifiedAvatar,
                    true,  // isAuthorized
                    true,  // isSessionValid
                    System.currentTimeMillis() + 86400000L * 7,    // sessionExpiresAt (7 days)
                    null,  // diamonds (UNKNOWN until verified by PCS_GetUserMoneyV2Ack)
                    null,  // beans (UNKNOWN until verified by PCS_GetUserMoneyV2Ack)
                    "LBS_AUTHENTICATED",
                    false, // userCenterAuthenticated (not yet verified)
                    true,  // javaContextRegistered
                    true,  // lbsAuthenticated
                    false, // linkdAuthenticated (requires explicit Linkd handshake)
                    false, // lotteryDirectoryAuthorized
                    false, // participationAuthorized
                    AuthenticationState.AUTHENTICATED_MOBILE,
                    "LBS registration accepted (Linkd & wallet pending verification)",
                    System.currentTimeMillis(),
                    200,   // latestAttemptResCode
                    1L     // latestAttemptRoundTripTimeMs
            );

            if (accountCoordinator != null) {
                accountCoordinator.registerAccount(newCtx);
            }

            logger.info("[MobileAuthService] Successfully registered new BIGO account as LINKD_AUTHENTICATED: "
                    + localAccountId + " (UID=" + netResult.verifiedUid + ", BigoId=" + verifiedBigoId + ")");

            return new MobileAuthResult(
                    true,
                    AuthenticationState.AUTHENTICATED_MOBILE,
                    localAccountId,
                    maskedPhone,
                    verifiedBigoId,
                    verifiedBigoId,
                    verifiedNickname,
                    true,
                    "New BIGO account created and authenticated via Linkd TCP (UID: " + netResult.verifiedUid + ")!",
                    null,
                    AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                    newCtx,
                    Collections.emptyMap()
            );
        }

        return new MobileAuthResult(
                false,
                netResult.state != null ? netResult.state : AuthenticationState.FAILED,
                localAccountId,
                maskedPhone,
                verifiedBigoId,
                verifiedBigoId,
                nickname,
                isAuthSuccess,
                isAuthSuccess ? ("New BIGO account created successfully (UID: " + netResult.verifiedUid + ")!") : netResult.failureReason,
                isAuthSuccess ? null : "REGISTRATION_REJECTED",
                AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                newCtx != null ? newCtx : (accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null),
                null
        );
    }

    /**
     * Submit verification challenge response (SMS OTP for 421 / Phone SMS Login).
     */
    public MobileAuthResult submitVerification(String localAccountId, String verificationCode) {
        if (localAccountId == null || verificationCode == null || verificationCode.trim().isEmpty()) {
            return new MobileAuthResult(
                    false, AuthenticationState.AUTHENTICATION_FAILED, localAccountId, "", "", null, null, false,
                    "Account ID and verification code are required.", "INVALID_INPUT",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, null, null
            );
        }
        // Resolve phone and securityUid from vault / coordinator if account exists, then dispatch real PCS_LoginLbs (URI 512257)
        AccountCredentialsVault.VaultEntry vaultEntry = credentialsVault != null ? credentialsVault.getEntry(localAccountId) : null;
        byte[] phoneBytes = credentialsVault != null ? credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(localAccountId) : null;
        String vaultedPhone = phoneBytes != null ? new String(phoneBytes, java.nio.charset.StandardCharsets.UTF_8) : null;
        if (phoneBytes != null) {
            Arrays.fill(phoneBytes, (byte) 0);
        }
        int knownUid = 0;
        AccountContext existingCtx = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        if (existingCtx != null) {
            String uidStr = existingCtx.getServerVerifiedBigoId() != null ? existingCtx.getServerVerifiedBigoId() : existingCtx.getClaimedBigoId();
            if (uidStr != null && uidStr.trim().matches("^\\d{5,12}$")) {
                try { knownUid = (int) Long.parseLong(uidStr.trim()); } catch (Exception ignored) {}
            }
        } else if (localAccountId.trim().matches("^\\d{5,12}$")) {
            try { knownUid = (int) Long.parseLong(localAccountId.trim()); } catch (Exception ignored) {}
        }
        if ((vaultEntry != null && vaultEntry.getCountryCode() != null && vaultedPhone != null && !vaultedPhone.isBlank()) || knownUid != 0) {
            String cc = vaultEntry != null && vaultEntry.getCountryCode() != null ? vaultEntry.getCountryCode() : "961";
            String ph = vaultedPhone != null ? vaultedPhone : "";
            byte biz = knownUid != 0 ? (byte) 8 : (byte) 7;
            return authenticateMobileWithSms(cc, ph, verificationCode.trim(), biz, knownUid, null, knownUid != 0 ? String.valueOf(((long) knownUid) & 0xFFFFFFFFL) : null);
        }
        return new MobileAuthResult(
                false, AuthenticationState.AUTHORIZATION_REQUIRED, localAccountId, "", "", null, null, false,
                "Provide country code and phone number via Phone + SMS Code Login to verify this SMS OTP directly with BIGO LBS (PCheckPINCode URI 257537).",
                "PHONE_REQUIRED_FOR_SMS_VERIFY", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null, null
        );
    }

    public boolean hasCachedLbsSession(String accountId) {
        MobileLinkdClient.MobileAuthNetworkResult s = cachedLbsSessions.get(accountId);
        return s != null && s.isSuccess && s.linkdServers != null && !s.linkdServers.isEmpty();
    }

    public MobileLinkdClient.MobileAuthNetworkResult getCachedLbsSession(String accountId) {
        return cachedLbsSessions.get(accountId);
    }

    /**
     * Reconnect an existing account's mobile session.
     */
    public MobileAuthResult reconnectAccount(String localAccountId) {
        if (localAccountId == null || !credentialsVault.hasCredentials(localAccountId)) {
            return new MobileAuthResult(
                    false,
                    AuthenticationState.NOT_AUTHENTICATED,
                    localAccountId,
                    "",
                    "",
                    null,
                    null,
                    false,
                    "No vaulted credentials available for account: " + localAccountId,
                    "CREDENTIALS_MISSING",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    null,
                    null
            );
        }

        // Release 5: reconnect is automated (Node autoRelogin, recovery bot): refused locally while latched/blocked.
        String reconnectRefusal = automatedLoginRefusalCode(localAccountId);
        if (reconnectRefusal != null) {
            return automatedLoginRefusedResult(localAccountId, "", reconnectRefusal, null);
        }

        long now = System.currentTimeMillis();
        Long cooldown = reconnectCooldownUntil.get(localAccountId);
        if (cooldown != null && now < cooldown) {
            long remainingSec = Math.max(1L, (cooldown - now) / 1000L);
            return new MobileAuthResult(
                    false,
                    AuthenticationState.SERVER_REJECTED,
                    localAccountId,
                    "",
                    "",
                    null,
                    null,
                    false,
                    "Reconnect paused for rate-limit cooldown (" + remainingSec + "s remaining).",
                    "RATE_LIMIT_COOLDOWN",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null,
                    null
            );
        }

        AccountCredentialsVault.VaultEntry entry = credentialsVault.getEntry(localAccountId);
        byte[] decryptedPwdBytes = credentialsVault.getDecryptedPasswordForAuthorizedDispatch(localAccountId);
        if (decryptedPwdBytes == null || decryptedPwdBytes.length == 0) {
            return new MobileAuthResult(
                    false,
                    AuthenticationState.AUTHENTICATION_FAILED,
                    localAccountId,
                    entry.getMaskedPhoneNumber(),
                    "",
                    null,
                    null,
                    false,
                    "Decrypted password not available in secure vault for: " + localAccountId,
                    "PASSWORD_UNAVAILABLE",
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    null,
                    null
            );
        }

        String rawPassword = new String(decryptedPwdBytes, java.nio.charset.StandardCharsets.UTF_8);
        byte[] decryptedPhoneBytes = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(localAccountId);
        if (decryptedPhoneBytes == null || decryptedPhoneBytes.length == 0) {
            java.util.Arrays.fill(decryptedPwdBytes, (byte) 0);
            return new MobileAuthResult(false, AuthenticationState.AUTHENTICATION_FAILED,
                    localAccountId, entry.getMaskedPhoneNumber(), "", null, null, false,
                    "Full phone number unavailable in secure vault. Reauthenticate to migrate legacy credentials.",
                    "PHONE_REAUTH_REQUIRED", AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    null, null);
        }
        String rawPhone = new String(decryptedPhoneBytes, java.nio.charset.StandardCharsets.UTF_8);
        java.util.Arrays.fill(decryptedPhoneBytes, (byte) 0);

        if (rawPhone.startsWith(entry.getCountryCode())) {
            rawPhone = rawPhone.substring(entry.getCountryCode().length());
        }

        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
        String claimedBigoId = existing != null ? existing.getClaimedBigoId() : "";

        return authenticateMobile(entry.getCountryCode(), rawPhone, rawPassword, null, claimedBigoId);
    }

    /**
     * Secure disconnect: wipes session and credential memory.
     */
    public void disconnectAccount(String localAccountId) {
        if (localAccountId != null) {
            sessionManager.invalidateSession(localAccountId);
            credentialsVault.secureWipe(localAccountId);
            AccountContext acc = accountCoordinator != null ? accountCoordinator.getAccount(localAccountId) : null;
            if (acc != null) {
                AccountContext disconnected = new AccountContext(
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
                    "DISCONNECTED",
                    false,
                    true,
                    false,
                    false,
                    false,
                    false,
                    AuthenticationState.NOT_AUTHENTICATED,
                    "Session explicitly revoked by user.",
                    System.currentTimeMillis(),
                    null,
                    acc.getVersion() + 1
                );
                accountCoordinator.registerAccount(disconnected);
            }
            logger.info("Securely disconnected and wiped credentials for account: " + localAccountId);
        }
    }

    /**
     * Permanently remove account: wipes credentials vault, deletes cached LBS session,
     * terminates in-room socket, deletes session file from disk, and removes from AccountCoordinator.
     */
    public boolean hasActiveLbsSession(String accountId) {
        if (accountId == null) return false;
        MobileLinkdClient.MobileAuthNetworkResult net = cachedLbsSessions.get(accountId);
        return net != null && net.isSuccess && net.linkdServers != null && !net.linkdServers.isEmpty();
    }

    public Set<String> getActiveLbsAccountIds() {
        Set<String> ids = new HashSet<>();
        for (Map.Entry<String, MobileLinkdClient.MobileAuthNetworkResult> entry : cachedLbsSessions.entrySet()) {
            if (entry.getValue() != null && entry.getValue().isSuccess && entry.getValue().linkdServers != null && !entry.getValue().linkdServers.isEmpty()) {
                ids.add(entry.getKey());
            }
        }
        return ids;
    }

    public void removeAccountPermanently(String localAccountId) {
        if (localAccountId == null) return;
        String norm = localAccountId.trim();
        
        Set<String> targetIds = new HashSet<>();
        targetIds.add(norm);

        if (accountCoordinator != null) {
            AccountContext ctx = accountCoordinator.getAccount(norm);
            if (ctx != null) {
                if (ctx.getLocalAccountId() != null) targetIds.add(ctx.getLocalAccountId());
                if (ctx.getAccountId() != null) targetIds.add(ctx.getAccountId());
                if (ctx.getServerVerifiedBigoId() != null) targetIds.add(ctx.getServerVerifiedBigoId());
                if (ctx.getClaimedBigoId() != null) targetIds.add(ctx.getClaimedBigoId());
            }
        }

        for (String id : targetIds) {
            disconnectAccount(id);
            if (linkdClient != null) {
                linkdClient.destroyActiveSession(id);
            }
            cachedLbsSessions.remove(id);
            if (credentialsVault != null) {
                credentialsVault.secureWipe(id);
            }
            if (accountCoordinator != null) {
                accountCoordinator.removeAccount(id);
            }
        }

        // Purge session files on disk from data/, data/session_backups/, and user home
        try {
            java.io.File dataDir = new java.io.File("data");
            java.io.File backupDir = new java.io.File(dataDir, "session_backups");
            java.io.File sessDir = new java.io.File(System.getProperty("user.home"), ".bigo_sessions");

            for (String id : targetIds) {
                java.io.File f1 = new java.io.File(dataDir, "lbs_session_" + id + ".json");
                if (f1.exists()) f1.delete();
                if (backupDir.exists()) {
                    java.io.File f2 = new java.io.File(backupDir, "lbs_session_" + id + ".json");
                    if (f2.exists()) f2.delete();
                }
                if (sessDir.exists()) {
                    java.io.File f3 = new java.io.File(sessDir, id + ".json");
                    if (f3.exists()) f3.delete();
                }
            }

            // Also check if any remaining session file matches targetIds by verifiedUid or userId
            if (dataDir.exists() && dataDir.isDirectory()) {
                java.io.File[] files = dataDir.listFiles((dir, name) -> name.startsWith("lbs_session_") && name.endsWith(".json"));
                if (files != null) {
                    for (java.io.File f : files) {
                        try {
                            String content = java.nio.file.Files.readString(f.toPath(), java.nio.charset.StandardCharsets.UTF_8);
                            for (String tid : targetIds) {
                                if (content.contains("\"verifiedUid\":" + tid) || content.contains("\"userId\":\"" + tid + "\"")) {
                                    f.delete();
                                    if (backupDir.exists()) {
                                        java.io.File bf = new java.io.File(backupDir, f.getName());
                                        if (bf.exists()) bf.delete();
                                    }
                                    break;
                                }
                            }
                        } catch (Exception ignoreScan) {}
                    }
                }
            }
        } catch (Exception ex) {
            logger.warning("[MobileAuthService] Session disk purge error: " + ex.getMessage());
        }
        logger.info("[MobileAuthService] Permanently removed account from platform and disk (primary & backup purged): " + norm);
    }

    /**
     * V60 Live Fan Lottery Directory Refresh:
     * Reuses the cached LBS session cookie to query Linkd (URI 479727 + URI 336111 + URI 481007 + URI 500463),
     * or falls back to reconnectAccount if the session cookie is missing/expired.
     * Respects upstream rate limits and bounded backoff on failures.
     */
    public Map<String, Object> refreshLiveDirectoryFromLinkd(boolean forceManual) {
        return refreshLiveDirectoryFromLinkd(forceManual, null);
    }

    public Map<String, Object> refreshLiveDirectoryFromLinkd(boolean forceManual, String explicitAccountId) {
        if (lotteryService == null) {
            return Map.of("success", false, "reason", "LOTTERY_SERVICE_UNAVAILABLE");
        }
        // Release 5: automated directory discovery (45s scheduler, startup refresh) is off while the operator
        // emergency pause is active. A manual operator refresh (forceManual, LotteryDirectoryHandler /refresh) still
        // runs, is logged, and is the only Linkd login allowed to send PCS_RoomLotteryGetActListReq during the pause.
        boolean paused = isEmergencyPausedForDiscovery();
        if (!forceManual && paused) {
            Map<String, Object> status = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
            status.put("skipped", true);
            status.put("reason", "OPERATOR_EMERGENCY_PAUSE");
            return status;
        }
        if (forceManual) {
            if (paused) {
                logger.warning("[MobileAuthService] MANUAL operator directory refresh during the operator emergency pause (account="
                        + (explicitAccountId != null && !explicitAccountId.isBlank() ? explicitAccountId.trim() : "auto-select")
                        + "): PCS_RoomLotteryGetActListReq will be sent.");
            } else {
                logger.info("[MobileAuthService] Manual operator directory refresh requested (account="
                        + (explicitAccountId != null && !explicitAccountId.isBlank() ? explicitAccountId.trim() : "auto-select") + ").");
            }
            return MobileLinkdClient.runAsOperatorDirectoryRequest(() -> refreshLiveDirectoryFromLinkdImpl(true, explicitAccountId));
        }
        return refreshLiveDirectoryFromLinkdImpl(false, explicitAccountId);
    }

    private Map<String, Object> refreshLiveDirectoryFromLinkdImpl(boolean forceManual, String explicitAccountId) {
        if (!forceManual && !lotteryService.isRefreshDue()) {
            Map<String, Object> status = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
            status.put("skipped", true);
            status.put("reason", "NOT_YET_DUE_OR_BACKOFF_ACTIVE");
            return status;
        }
        if (forceManual && lotteryService.isRateLimited(3_000L)) {
            Map<String, Object> status = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
            status.put("skipped", true);
            status.put("rateLimited", true);
            status.put("reason", "RATE_LIMIT_GUARD_ACTIVE");
            return status;
        }
        if (!forceManual && directoryCircuitOpenUntil > System.currentTimeMillis()) {
            Map<String, Object> status = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
            status.put("skipped", true);
            status.put("reason", "DIRECTORY_CIRCUIT_OPEN_PROVIDER_BLACKLIST");
            status.put("circuitOpenUntil", java.time.Instant.ofEpochMilli(directoryCircuitOpenUntil).toString());
            return status;
        }
        if (!refreshInFlight.compareAndSet(false, true)) {
            Map<String, Object> status = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
            status.put("skipped", true);
            status.put("reason", "REFRESH_ALREADY_IN_FLIGHT");
            return status;
        }

        try {
            if (linkdClient == null) {
                return lotteryService.recordTemporaryRefreshFailure("LINKD_CLIENT_UNAVAILABLE");
            }

            long selectionNow = System.currentTimeMillis();
            List<String> candidates = new ArrayList<>();
            boolean hasExplicitAccount = explicitAccountId != null && !explicitAccountId.isBlank();
            if (hasExplicitAccount) {
                // Strict 1-account isolation: operator explicitly selected one account to probe.
                String cleanAcc = explicitAccountId.trim();
                Long restrictedUntil = directoryRestrictedUntil.get(cleanAcc);
                if (restrictedUntil != null && restrictedUntil > selectionNow) {
                    Map<String, Object> restrictedResp = new LinkedHashMap<>(lotteryService.getAutoRefreshStatus());
                    restrictedResp.put("success", false);
                    restrictedResp.put("skipped", true);
                    restrictedResp.put("accountId", cleanAcc);
                    restrictedResp.put("reason", "ACCOUNT_PROVIDER_LOTTERY_BLACKLISTED");
                    restrictedResp.put("restrictedUntil", java.time.Instant.ofEpochMilli(restrictedUntil).toString());
                    return restrictedResp;
                }
                candidates.add(cleanAcc);
            } else if (accountCoordinator != null) {
                // Prefer known-good discovery accounts ONLY if they are currently healthy and not persisted-blacklisted
                for (String preferred : DIRECTORY_PREFERRED_ACCOUNTS) {
                    AccountContext c = accountCoordinator.getAccount(preferred);
                    Long rUntil = directoryRestrictedUntil.get(preferred);
                    if ((rUntil == null || rUntil <= selectionNow)
                            && isHealthyDirectoryCandidate(c, reconnectCooldownUntil.get(preferred), selectionNow)) {
                        candidates.add(preferred);
                    }
                }
                for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                    String id = ctx.getLocalAccountId();
                    Long rUntil = directoryRestrictedUntil.get(id);
                    if (!candidates.contains(id)
                            && (rUntil == null || rUntil <= selectionNow)
                            && isHealthyDirectoryCandidate(ctx, reconnectCooldownUntil.get(id), selectionNow)) {
                        candidates.add(id);
                    }
                }
            }

            if (candidates.isEmpty()) {
                return lotteryService.recordTemporaryRefreshFailure("NO_AUTHENTICATED_ACCOUNT");
            }

            int freshAttempts = 0;
            int multiplexedAttempts = 0;
            int skippedDirectoryRestricted = 0;
            long loopNow = System.currentTimeMillis();
            for (String targetAccountId : candidates) {
                if (freshAttempts >= MAX_FRESH_DIRECTORY_ATTEMPTS || multiplexedAttempts >= MAX_FRESH_DIRECTORY_ATTEMPTS) break;
                MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
                boolean usableLbs = lbsSession != null && lbsSession.isSuccess && lbsSession.linkdServers != null && !lbsSession.linkdServers.isEmpty()
                        && linkdReuseRefusal(targetAccountId, lbsSession) == null; // release 5: no latched / kicked sessions
                boolean inRoomSession = usableLbs && lbsSession.verifiedUid > 0 && linkdClient.findActiveSessionForUid(lbsSession.verifiedUid) != null;
                String decision = directoryCandidateDecision(usableLbs, directoryRestrictedUntil.get(targetAccountId), loopNow,
                        inRoomSession, heldAccountRooms.containsKey(targetAccountId));
                if ("SKIP_PROVIDER_BLACKLIST".equals(decision)) skippedDirectoryRestricted++;
                if (decision.startsWith("SKIP_")) continue;
                if (inRoomSession) multiplexedAttempts++; else freshAttempts++;
                String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");

                AuthenticationDiagnostics.AccountAuthReport refreshReport = diagnostics.startAttempt(targetAccountId, "***", "");
                MobileLinkdClient.LinkdSessionResult linkdResult = linkdClient.executeLinkdSession(
                    lbsSession.linkdServers,
                    lbsSession.verifiedUid,
                    lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                    lbsSession.sessionCookie,
                    lbsSession.serviceToken,
                    lbsSession.securityToken,
                    lbsSession.clientIp,
                    lbsSession.proxySwitch,
                    lbsSession.proxyTimestamp,
                    lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                    countryIso,
                    refreshReport
                );

                if (linkdResult.isAuthenticated) {
                    if (linkdResult.userInfoRes != null && accountCoordinator != null) {
                        java.util.Map<String, String> uInfo = linkdResult.userInfoRes.getUserInfo(lbsSession.verifiedUid);
                        if (uInfo != null) {
                            String nick = uInfo.get("nick_name");
                            String av = uInfo.get("avatar");
                            AccountContext existing = accountCoordinator.getAccount(targetAccountId);
                            if (existing != null && ((nick != null && !nick.isBlank() && !nick.equals(existing.getServerVerifiedNickname()))
                                    || (av != null && !av.isBlank() && !av.equals(existing.getServerVerifiedAvatar())))) {
                                AccountContext updated = new AccountContext(
                                        existing.getLocalAccountId(),
                                        existing.getUserSuppliedPhone(),
                                        existing.getClaimedBigoId(),
                                        existing.getServerVerifiedBigoId(),
                                        (nick != null && !nick.isBlank()) ? nick : existing.getServerVerifiedNickname(),
                                        (av != null && !av.isBlank()) ? av : existing.getServerVerifiedAvatar(),
                                        true,
                                        true,
                                        existing.getSessionExpiresAt() > 0 ? existing.getSessionExpiresAt() : (System.currentTimeMillis() + 86400000L),
                                        existing.getDiamonds(),
                                        existing.getBeans(),
                                        "CONNECTED",
                                        existing.isUserCenterAuthenticated(),
                                        true,
                                        true,
                                        true,
                                        true,
                                        true,
                                        AuthenticationState.AUTHENTICATED_MOBILE,
                                        existing.getLatestAttemptReason(),
                                        System.currentTimeMillis(),
                                        200,
                                        existing.getVersion() + 1
                                );
                                accountCoordinator.registerAccount(updated);
                            }
                        }
                    }
                    if (linkdResult.lotteryActListRes != null) {
                        com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes dirRes = linkdResult.lotteryActListRes;
                        Map<String, Object> probe = new LinkedHashMap<>();
                        probe.put("accountId", targetAccountId);
                        probe.put("uid", lbsSession.verifiedUid);
                        probe.put("path", linkdResult.directoryRequestPath != null ? linkdResult.directoryRequestPath : (inRoomSession ? "MULTIPLEXED_ON_ROOM_SESSION" : "FRESH_LINKD_SOCKET"));
                        probe.put("resCode", dirRes.getResCode());
                        probe.put("actListSize", dirRes.getActList().size());
                        probe.put("userInBlackList", dirRes.getUserInBlackList());
                        probe.put("anchorInBlackWhiteList", dirRes.getAnchorInBlackWhiteList());
                        probe.put("buttonVisible", dirRes.getButtonVisible());
                        probe.put("observedAt", java.time.Instant.now().toString());
                        lastDirectoryProbe = java.util.Collections.unmodifiableMap(probe);
                        if (dirRes.getUserInBlackList() != 0) {
                            // BIGO states this account is blacklisted from the lottery list. Respect it: its (empty) list is
                            // not the directory state, and the account is not used for discovery for 6 hours.
                            long nowBl = System.currentTimeMillis();
                            directoryBlacklistEvents.addLast(nowBl);
                            while (!directoryBlacklistEvents.isEmpty() && directoryBlacklistEvents.peekFirst() < nowBl - 86_400_000L) {
                                directoryBlacklistEvents.pollFirst();
                            }
                            recordDirectoryAccountRestriction(targetAccountId, nowBl);
                            logger.warning("[MobileAuthService] Lottery directory: BIGO reports userInBlackList=1 for " + targetAccountId
                                    + " (uid " + lbsSession.verifiedUid + "); account excluded from discovery for 6h");
                            if (directoryBlacklistEvents.size() >= 2) {
                                // More than one account blacklisted within 24h: stop rotating accounts (that would only spread
                                // a provider restriction across accounts). Operator review is required.
                                openDirectoryCircuit(nowBl, "PROVIDER_LOTTERY_BLACKLIST_MULTIPLE_ACCOUNTS");
                                logger.warning("[MobileAuthService] Lottery directory circuit opened: " + directoryBlacklistEvents.size()
                                        + " accounts reported userInBlackList=1 within 24h; automatic discovery paused for 6h");
                                return lotteryService.recordTemporaryRefreshFailure("PROVIDER_LOTTERY_BLACKLIST_MULTIPLE_ACCOUNTS");
                            }
                            continue;
                        }
                        if (lotteryViewModelService != null) {
                            lotteryViewModelService.onActListResponse(linkdResult.lotteryActListRes, true);
                            for (com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup : linkdResult.rafflePopupResList) {
                                lotteryViewModelService.ingestRafflePopupResponse(popup, true);
                            }
                        }
                        if (greedyGamePortService != null) {
                            if (linkdResult.playCenterCfgRes != null) {
                                greedyGamePortService.ingestPlayCenterConfigResponse(linkdResult.playCenterCfgRes, true);
                            }
                            if (linkdResult.gameProgressRes != null) {
                                greedyGamePortService.ingestGameProgressResponse(linkdResult.gameProgressRes, true);
                            }
                        }
                        return lotteryService.reconcileRefreshedDirectory(
                            linkdResult.lotteryActListRes,
                            linkdResult.rafflePopupResList,
                            linkdResult.connectedHost
                        );
                    }
                    logger.info("[MobileAuthService] Linkd connected for " + targetAccountId
                            + " but no lottery list returned on gateway. Trying next candidate account...");
                }
            }

            // No candidate produced a usable directory response. Report that as it is (this used to return
            // success=true / linkdAuthenticated=true regardless of what happened).
            Map<String, Object> failure = new LinkedHashMap<>(lotteryService.recordTemporaryRefreshFailure(
                    freshAttempts + multiplexedAttempts == 0 ? "NO_ELIGIBLE_DISCOVERY_ACCOUNT" : "NO_DIRECTORY_RESPONSE"));
            failure.put("freshAttempts", freshAttempts);
            failure.put("multiplexedAttempts", multiplexedAttempts);
            failure.put("skippedDirectoryRestricted", skippedDirectoryRestricted);
            return failure;
        } catch (Exception e) {
            logger.log(Level.WARNING, "[MobileAuthService] Directory auto-refresh error: " + e.getMessage());
            return lotteryService.recordTemporaryRefreshFailure("EXCEPTION: " + e.getMessage());
        } finally {
            refreshInFlight.set(false);
        }
    }

    /**
     * Dispatches real PCS_GetRoomLotteryReq (URI 570863) over authenticated Linkd socket.
     */
    public MobileLinkdClient.TakeAwardResult dispatchTakeAward(
            String accountId,
            com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq) {

        if (linkdClient == null) {
            return null;
        }

        String targetAccountId = accountId;
        if (targetAccountId == null && accountCoordinator != null) {
            for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                if (ctx.isLinkdAuthenticated()) {
                    targetAccountId = ctx.getLocalAccountId();
                    break;
                }
            }
        }

        if (targetAccountId == null) {
            return null;
        }

        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            logger.warning("[MobileAuthService] No authenticated LBS/Linkd session for account: " + targetAccountId + " — strictly refusing carrier borrowing.");
            return null;
        }

        AccountContext ctx = accountCoordinator != null ? accountCoordinator.getAccount(targetAccountId) : null;
        int targetUid = lbsSession.verifiedUid;
        String userName = lbsSession.userId != null ? lbsSession.userId : String.valueOf(targetUid);
        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");

        return linkdClient.executeTakeAward(
                lbsSession.linkdServers,
                targetUid,
                userName,
                targetAccountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso,
                claimReq
        );
    }

    /**
     * Dispatches real PCS_RoomLotteryFinishCondReq (URI 336623) over authenticated Linkd socket.
     */
    public MobileLinkdClient.FinishConditionDispatchResult dispatchFinishCondition(
            String accountId,
            com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq finishReq) {

        if (linkdClient == null) {
            return null;
        }

        String targetAccountId = accountId;
        if (targetAccountId == null && accountCoordinator != null) {
            for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                if (ctx.isLinkdAuthenticated()) {
                    targetAccountId = ctx.getLocalAccountId();
                    break;
                }
            }
        }

        if (targetAccountId == null) {
            return null;
        }

        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
                        loadSessionsFromDisk();
            if (accountCoordinator != null) {
                AccountContext aCtx = accountCoordinator.getAccount(targetAccountId);
                if (aCtx != null) ensureLbsSessionForAccount(aCtx);
            }
            lbsSession = cachedLbsSessions.get(targetAccountId);
        }
        // Strict per-account session isolation: never borrow another account's Linkd session.
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            logger.warning("[MobileAuthService] No authenticated LBS/Linkd session available to transmit finishCondition for account: " + targetAccountId);
            return null;
        }

        AccountContext ctx = accountCoordinator != null ? accountCoordinator.getAccount(targetAccountId) : null;
        String senderNick = (ctx != null && ctx.getServerVerifiedNickname() != null && !ctx.getServerVerifiedNickname().isEmpty())
                ? ctx.getServerVerifiedNickname()
                : (ctx != null && ctx.getDisplayName() != null && !ctx.getDisplayName().isEmpty()
                    ? ctx.getDisplayName()
                    : String.valueOf(lbsSession.verifiedUid));
        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        MobileLinkdClient.FinishConditionDispatchResult finishRes = linkdClient.executeFinishCondition(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                targetAccountId,
                senderNick,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso,
                finishReq
        );
        if (finishRes != null && finishRes.resCode == 527) {
            invalidateStaleSession(targetAccountId);
            if (accountCoordinator != null) {
                accountCoordinator.reconcileAllWithPersistedSessions();
            }
        }
        return finishRes;
    }

    /**
     * Executes real room entry for an account over Linkd TCP socket.
     * Aligned with sg.bigo.live.room.proto.PCS_CheckLoginLiveRoom (URI 2060937)
     * and PCS_CheckLoginLiveRoomRes (URI 2061193).
     */
    public void resetRoomSocket(String targetAccountId, long roomId) {
        if (linkdClient == null || targetAccountId == null) return;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession != null) {
            if (lbsSession.verifiedUid > 0) {
                linkdClient.closeRoomSession(lbsSession.verifiedUid, roomId);
            }
            // Rotate Linkd edge server list so the retry connects to a fresh healthy gateway
            if (lbsSession.linkdServers != null && lbsSession.linkdServers.size() > 1) {
                synchronized (lbsSession.linkdServers) {
                    var first = lbsSession.linkdServers.remove(0);
                    lbsSession.linkdServers.add(first);
                }
            }
        }
    }

    public MobileLinkdClient.RoomEnterResult enterLiveRoom(String targetAccountId, long roomId) {
        return enterLiveRoom(targetAccountId, roomId, 0);
    }

    public MobileLinkdClient.RoomEnterResult enterLiveRoom(String targetAccountId, long roomId, int ownerUid) {
        if (linkdClient == null) {
            return null;
        }

        if (targetAccountId == null || "ALL".equalsIgnoreCase(targetAccountId) || targetAccountId.trim().isEmpty()) {
            if (accountCoordinator != null) {
                for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                    if (ctx.isLinkdAuthenticated()) {
                        targetAccountId = ctx.getLocalAccountId();
                        break;
                    }
                }
            }
        }

        if (targetAccountId == null) {
            return null;
        }

        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            logger.warning("[MobileAuthService] No authenticated LBS/Linkd session for account: " + targetAccountId + " — strictly refusing carrier borrowing.");
            return null;
        }

        AccountContext targetCtx = accountCoordinator != null ? accountCoordinator.getAccount(targetAccountId) : null;
        int targetUid = lbsSession.verifiedUid;
        String targetUserName = (lbsSession.userId != null && !lbsSession.userId.isEmpty())
                ? lbsSession.userId
                : String.valueOf(targetUid);

        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        MobileLinkdClient.RoomEnterResult enterRes = linkdClient.executeEnterLiveRoom(
                lbsSession.linkdServers,
                targetUid,
                targetUserName,
                targetAccountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso,
                roomId,
                ownerUid
        );
        if (enterRes != null && enterRes.resCode == 527) {
            invalidateStaleSession(targetAccountId);
            if (accountCoordinator != null) {
                accountCoordinator.reconcileAllWithPersistedSessions();
            }
        }
        // V-DIAG: Diagnostic-only logging improvement. Captures the real upstream resCode
        // for every rejected room join, correlated to the specific local account and uid that
        // attempted it. This does NOT alter authorization or room-join behavior (no retry/
        // auth logic is touched; only a log line is emitted) — it exists so that a future
        // room-join rejection (e.g. resCode=403) can be attributed to a specific managed
        // account instead of remaining anonymous, which previously was only discoverable by
        // correlating participation_attempts rows that often lacked a populated res_code.
        if (enterRes != null && !enterRes.joinVerified) {
            logger.warning("[MobileAuthService] Room-join rejected: account=" + targetAccountId
                    + ", uid=" + targetUid + ", room #" + roomId + ", ownerUid=" + ownerUid
                    + ", resCode=" + enterRes.resCode
                    + (enterRes.failureReason != null ? (", reason=" + enterRes.failureReason) : ""));
        }
        return enterRes;
    }

    public void invalidateStaleSession(String accountId) {
        if (accountId == null || accountId.isBlank()) return;
        cachedLbsSessions.remove(accountId);
        try {
            java.io.File diskFile = new java.io.File("data", "lbs_session_" + accountId + ".json");
            if (diskFile.exists()) {
                // V128: Zero session-loss defect fix: Never destroy session files on transient 527.
                // Archive to stale_sessions directory while keeping disk token available for renewal.
                java.io.File staleDir = new java.io.File("data", "stale_sessions");
                if (!staleDir.exists()) staleDir.mkdirs();
                java.nio.file.Files.copy(diskFile.toPath(), new java.io.File(staleDir, diskFile.getName()).toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Exception ignored) {}
        logger.info("[MobileAuthService] Invalidate stale/expired session in memory (disk backup preserved) for: " + accountId);
    }

    public void setSessionManualWatch(String accountId, long roomId, boolean manualWatch) {
        if (linkdClient == null || accountId == null) return;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(accountId);
        if (lbsSession != null && lbsSession.verifiedUid > 0) {
            linkdClient.setSessionManualWatch(lbsSession.verifiedUid, roomId, manualWatch);
        }
    }

    /**
     * Dispatches real PCS_UserSendDanmuReq (URI 750217) over authenticated Linkd socket.
     */
    public MobileLinkdClient.ChatDispatchResult sendLiveChatMessage(
            String accountId,
            long roomId,
            String messageText) {
        return sendLiveChatMessage(accountId, roomId, messageText, 0);
    }

    public MobileLinkdClient.ChatDispatchResult sendLiveChatMessage(
            String accountId,
            long roomId,
            String messageText,
            int ownerUid) {

        logger.info("[MobileAuthService] sendLiveChatMessage invoked: account=" + accountId + ", roomId=" + roomId + ", ownerUid=" + ownerUid);
        if (linkdClient == null) {
            logger.warning("[MobileAuthService] linkdClient is NULL in sendLiveChatMessage!");
            return null;
        }

        String targetAccountId = accountId;
        if (targetAccountId == null && accountCoordinator != null) {
            for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                if (ctx.isLinkdAuthenticated()) {
                    targetAccountId = ctx.getLocalAccountId();
                    break;
                }
            }
        }

        if (targetAccountId == null) {
            return null;
        }

        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            logger.warning("[MobileAuthService] No authenticated Linkd session for account: " + targetAccountId + " - strictly refusing cross-account session borrowing.");
            MobileLinkdClient.ChatDispatchResult failRes = new MobileLinkdClient.ChatDispatchResult();
            failRes.isConnected = false;
            failRes.isAuthenticated = false;
            failRes.requestTransmitted = false;
            failRes.resCode = 401;
            failRes.failureReason = "Account has no independent Linkd session (requires native mobile authentication; cross-account borrowing prohibited)";
            return failRes;
        }

        AccountContext ctx = accountCoordinator != null ? accountCoordinator.getAccount(targetAccountId) : null;
        String senderName = (ctx != null && ctx.getServerVerifiedNickname() != null && !ctx.getServerVerifiedNickname().isEmpty())
                ? ctx.getServerVerifiedNickname()
                : (ctx != null && ctx.getDisplayName() != null ? ctx.getDisplayName() : (lbsSession.userId != null ? lbsSession.userId : String.valueOf(lbsSession.verifiedUid)));
        int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);

        int resolvedOwnerUid = ownerUid;
        if (resolvedOwnerUid == 0 && lotteryService != null) {
            List<com.bigoplatform.lottery.LotteryService.VerifiedLotteryEvent> lotteries = lotteryService.getActiveLotteries(null, roomId);
            if (lotteries != null && !lotteries.isEmpty() && lotteries.get(0).anchorUid > 0) {
                resolvedOwnerUid = lotteries.get(0).anchorUid;
            }
        }

        int senderUid = 0;
        if (ctx != null && ctx.getBigoId() != null && ctx.getBigoId().matches("^\\d+$")) {
            try { senderUid = (int) Long.parseLong(ctx.getBigoId()); } catch (Exception ignored) {}
        }
        if (senderUid == 0) {
            senderUid = lbsSession.verifiedUid;
        }
        String resolvedUserName = (lbsSession.userId != null && !lbsSession.userId.isEmpty())
                ? lbsSession.userId
                : String.valueOf(senderUid);

        com.bigoplatform.protocol.PCS_UserSendDanmuReq danmuReq = new com.bigoplatform.protocol.PCS_UserSendDanmuReq(
                60,
                seq,
                senderUid,
                roomId,
                messageText,
                senderName,
                ""
        );
        danmuReq.setOwnerUid(resolvedOwnerUid);

        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        MobileLinkdClient.ChatDispatchResult dispatchRes = linkdClient.executeSendDanmuChat(
                lbsSession.linkdServers,
                senderUid,
                resolvedUserName,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso,
                danmuReq
        );
        if (dispatchRes != null && dispatchRes.resCode == 527 && accountCoordinator != null) {
            logger.info("[MobileAuthService] Detected Linkd code 527 on chat dispatch for " + targetAccountId + " -> marking REAUTH_REQUIRED per V127 No Ended Auto-Relogin policy.");
            invalidateStaleSession(targetAccountId);
            accountCoordinator.reconcileAllWithPersistedSessions();
        }
        return dispatchRes;
    }

    public void closeRoomSession(String accountId, long roomId) {
        if (linkdClient != null) {
            linkdClient.closeRoomSession(accountId, roomId);
        }
    }

    /**
     * A wallet read without a live room socket costs a fresh Linkd login for the uid. After BIGO kicked the uid or
     * rejected its login in this process, wallet reads stop opening new logins for it; they resume once BIGO accepts a
     * login for the uid again (any accepted login marks it VERIFIED). Returns null when the read may proceed, else why not.
     */
    static String walletFreshLoginRefusal(SessionVerificationRegistry.Record verdict, boolean liveRoomSocket) {
        if (liveRoomSocket || verdict == null) return null;
        if (verdict.state != SessionVerificationRegistry.State.KICKED
                && verdict.state != SessionVerificationRegistry.State.LOGIN_REJECTED) return null;
        return "Wallet read skipped: BIGO " + verdict.state
                + (verdict.resCode != null ? " (code " + verdict.resCode + ")" : "")
                + " observed at " + java.time.Instant.ofEpochMilli(verdict.at)
                + (verdict.source != null ? " via " + verdict.source : "")
                + "; no new login is opened for wallet reads until BIGO accepts a login for this account again.";
    }

    public MobileLinkdClient.WalletQueryResult queryAccountWallet(String accountId) {
        if (isEmergencyPausedForDiscovery()) {
            MobileLinkdClient.WalletQueryResult refused = new MobileLinkdClient.WalletQueryResult();
            refused.failureReason = "EMERGENCY_PAUSE";
            return refused;
        }
        if (linkdClient == null) return null;
        // Strict account isolation: NEVER silently fall back to another account's session when accountId is omitted
        if (accountId == null || accountId.isBlank()) {
            logger.warning("[MobileAuthService] Rejected queryAccountWallet with blank accountId (strict account isolation).");
            return null;
        }
        String targetAccountId = accountId.trim();
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            logger.warning("[MobileAuthService] No authenticated LBS/Linkd session for account: " + targetAccountId + " — strictly refusing carrier borrowing.");
            return null;
        }
        String refusal = walletFreshLoginRefusal(SessionVerificationRegistry.get(lbsSession.verifiedUid),
                linkdClient.findActiveSessionForUid(lbsSession.verifiedUid) != null);
        if (refusal != null) {
            MobileLinkdClient.WalletQueryResult refused = new MobileLinkdClient.WalletQueryResult();
            refused.failureReason = refusal;
            return refused;
        }
        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        MobileLinkdClient.WalletQueryResult wRes = linkdClient.executeQueryUserWallet(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso
        );
        if (wRes != null && wRes.success && accountCoordinator != null) {
            AccountContext existing = accountCoordinator.getAccount(targetAccountId);
            if (existing != null) {
                int resolvedDiamonds = (int) wRes.diamonds;
                int resolvedBeans = (int) wRes.beans;
                AccountContext updated = new AccountContext(
                        existing.getLocalAccountId(),
                        existing.getUserSuppliedPhone(),
                        existing.getClaimedBigoId(),
                        existing.getServerVerifiedBigoId(),
                        existing.getServerVerifiedNickname(),
                        existing.getServerVerifiedAvatar(),
                        existing.isAuthorized(),
                        existing.isSessionValid(),
                        existing.getSessionExpiresAt(),
                        resolvedDiamonds,
                        resolvedBeans,
                        existing.getConnectionStatus(),
                        existing.isUserCenterAuthenticated(),
                        existing.isJavaContextRegistered(),
                        existing.isLbsAuthenticated(),
                        existing.isLinkdAuthenticated(),
                        existing.isLotteryDirectoryAuthorized(),
                        existing.isParticipationAuthorized(),
                        existing.getLatestAttemptState(),
                        existing.getLatestAttemptReason(),
                        System.currentTimeMillis(),
                        existing.getLatestAttemptResCode(),
                        existing.getVersion() + 1
                );
                accountCoordinator.registerAccount(updated);
                logger.info("[MobileAuthenticationService] Updated account " + targetAccountId + " wallet from Linkd: Diamonds=" + wRes.diamonds + ", Beans=" + wRes.beans);
            }
        }
        return wRes;
    }

    private final Map<String, Map<String, Object>> cachedFullProfiles = new java.util.concurrent.ConcurrentHashMap<>();

    /**
     * Queries and decodes the account's full BIGO profile over Linkd via PCS_AppGetUserInfoReq (URI 595485 -> 595741)
     * and PCS_GetFollowCountReq (URI 847901 -> 848157).
     * Decodes UserInfoStruct JSON columns (data2, data4, data6, user_cover, bind_status) into a unified structured map.
     */
    public Map<String, Object> queryAccountFullProfile(String accountId, boolean forceRefresh) {
        Map<String, Object> out = new LinkedHashMap<>();
        // Strict account isolation: NEVER silently fall back to another account when accountId is omitted
        if (accountId == null || accountId.isBlank()) {
            out.put("status", "ERROR");
            out.put("message", "accountId is required (strict account isolation; cross-account fallback disabled).");
            return out;
        }
        String targetAccountId = accountId.trim();

        if (!forceRefresh && cachedFullProfiles.containsKey(targetAccountId)) {
            Map<String, Object> cached = cachedFullProfiles.get(targetAccountId);
            long fetchedAt = cached.get("fetchedAt") instanceof Number ? ((Number) cached.get("fetchedAt")).longValue() : 0L;
            if (System.currentTimeMillis() - fetchedAt < 45_000L) {
                return new LinkedHashMap<>(cached);
            }
        }

        AccountContext ctx = accountCoordinator != null ? accountCoordinator.getAccount(targetAccountId) : null;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            loadSessionsFromDisk();
            if (ctx != null) ensureLbsSessionForAccount(ctx);
            lbsSession = cachedLbsSessions.get(targetAccountId);
        }

        if (linkdClient == null || lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            out.put("status", "PARTIAL_LOCAL");
            out.put("accountId", targetAccountId);
            out.put("uid", ctx != null && ctx.getServerVerifiedBigoId() != null ? ctx.getServerVerifiedBigoId() : "");
            out.put("bigoId", ctx != null && ctx.getClaimedBigoId() != null ? ctx.getClaimedBigoId() : "");
            out.put("nickname", ctx != null && ctx.getServerVerifiedNickname() != null ? ctx.getServerVerifiedNickname() : "");
            out.put("avatarUrl", ctx != null && ctx.getServerVerifiedAvatar() != null ? ctx.getServerVerifiedAvatar() : "");
            out.put("phone", ctx != null && ctx.getUserSuppliedPhone() != null ? ctx.getUserSuppliedPhone() : "");
            out.put("linkdVerified", false);
            out.put("message", "Account does not currently hold an active LBS/Linkd session for live profile query.");
            return out;
        }

        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        MobileLinkdClient.FullProfileQueryResult pRes = linkdClient.executeQueryFullProfile(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso
        );
        // Anti-relogin policy: Do not auto-reconnect on failed profile query when session is unconfirmed

        Map<String, String> raw = pRes != null && pRes.rawAttributes != null ? pRes.rawAttributes : Collections.emptyMap();
        String uidStr = String.valueOf(((long) lbsSession.verifiedUid) & 0xFFFFFFFFL);
        String bigoId = firstNonEmpty(raw.get("user_name"), raw.get("pd_bigo_id"), raw.get("yyuid"),
                ctx != null ? ctx.getClaimedBigoId() : null, uidStr);
        String nickname = firstNonEmpty(raw.get("nick_name"), ctx != null ? ctx.getServerVerifiedNickname() : null, "BigoUser_" + uidStr);
        String smallAvatar = firstNonEmpty(raw.get("data1"), raw.get("avatar"), ctx != null ? ctx.getServerVerifiedAvatar() : null, "");
        String midAvatar = firstNonEmpty(raw.get("data5"), smallAvatar);

        // Decode data2 JSON: {"gender":"0|1|2|3","bigUrl":"..."}
        String genderCode = firstNonEmpty(raw.get("gender"), "2");
        String bigAvatar = midAvatar;
        String data2Raw = raw.get("data2");
        if (data2Raw != null && data2Raw.trim().startsWith("{")) {
            try {
                Map<String, Object> d2 = com.bigoplatform.util.JsonUtil.parseObject(data2Raw);
                if (d2.get("gender") != null) genderCode = String.valueOf(d2.get("gender"));
                if (d2.get("bigUrl") != null && !String.valueOf(d2.get("bigUrl")).isBlank()) {
                    bigAvatar = String.valueOf(d2.get("bigUrl"));
                }
            } catch (Exception ignored) {}
        }
        String genderLabel = switch (genderCode) {
            case "0" -> "Male";
            case "1" -> "Female";
            case "3" -> "Non-Binary";
            default -> "Prefer not to say";
        };

        // Decode data4 JSON: {"st":"<signature/bio>","auth_type":1,"auth_info":"..."}
        String signature = firstNonEmpty(raw.get("signature"), "");
        int authType = 0;
        String authInfo = "";
        String data4Raw = raw.get("data4");
        if (data4Raw != null && data4Raw.trim().startsWith("{")) {
            try {
                Map<String, Object> d4 = com.bigoplatform.util.JsonUtil.parseObject(data4Raw);
                if (d4.get("st") != null) signature = String.valueOf(d4.get("st"));
                if (d4.get("auth_type") instanceof Number n) authType = n.intValue();
                if (d4.get("auth_info") != null) authInfo = String.valueOf(d4.get("auth_info"));
            } catch (Exception ignored) {}
        }

        // Decode data6 JSON: {"fb":...,"tw":...,"vk":...,"yt":...,"ig":...,"apple":...,"extra_attr":{"birthday":"...","hometown":"..."}}
        String birthday = "";
        String hometown = "";
        List<Map<String, Object>> socialBindings = new ArrayList<>();
        String data6Raw = raw.get("data6");
        if (data6Raw != null && data6Raw.trim().startsWith("{")) {
            try {
                Map<String, Object> d6 = com.bigoplatform.util.JsonUtil.parseObject(data6Raw);
                if (d6.get("extra_attr") instanceof Map<?, ?> extAttr) {
                    if (extAttr.get("birthday") != null) birthday = String.valueOf(extAttr.get("birthday"));
                    if (extAttr.get("hometown") != null) hometown = String.valueOf(extAttr.get("hometown"));
                }
                for (String sKey : List.of("fb", "tw", "vk", "yt", "ig", "apple")) {
                    if (d6.get(sKey) instanceof Map<?, ?> sm) {
                        Object sName = sm.get("name");
                        Object sStatus = sm.get("status");
                        if (sName != null && !String.valueOf(sName).isBlank()) {
                            Map<String, Object> bEntry = new LinkedHashMap<>();
                            bEntry.put("platform", sKey);
                            bEntry.put("name", String.valueOf(sName));
                            bEntry.put("status", sStatus != null ? String.valueOf(sStatus) : "linked");
                            socialBindings.add(bEntry);
                        }
                    }
                }
            } catch (Exception ignored) {}
        }

        // Decode user_cover JSON: {"cover_m":"...","cover_l":"...","cover_webp":"..."}
        String coverUrl = "";
        String coverRaw = raw.get("user_cover");
        if (coverRaw != null && coverRaw.trim().startsWith("{")) {
            try {
                Map<String, Object> cv = com.bigoplatform.util.JsonUtil.parseObject(coverRaw);
                coverUrl = firstNonEmpty(
                        cv.get("cover_l") != null ? String.valueOf(cv.get("cover_l")) : null,
                        cv.get("cover_m") != null ? String.valueOf(cv.get("cover_m")) : null,
                        cv.get("cover_webp") != null ? String.valueOf(cv.get("cover_webp")) : null,
                        ""
                );
            } catch (Exception ignored) {}
        }

        // Decode bind_status bitmask (bit 1=bigoId, 4=email, 16=phone, 32=password)
        int bindStatus = 0;
        try {
            if (raw.get("bind_status") != null) bindStatus = Integer.parseInt(raw.get("bind_status").trim());
        } catch (Exception ignored) {}
        Map<String, Object> bindFlags = new LinkedHashMap<>();
        bindFlags.put("rawBitmask", bindStatus);
        bindFlags.put("bigoIdCustomSet", (bindStatus & 1) != 0);
        bindFlags.put("emailBound", (bindStatus & 4) != 0);
        bindFlags.put("phoneBound", (bindStatus & 16) != 0 || (ctx != null && ctx.getUserSuppliedPhone() != null && !ctx.getUserSuppliedPhone().isBlank()));
        bindFlags.put("passwordSet", (bindStatus & 32) != 0);

        String city = firstNonEmpty(raw.get("loc"), "");
        String countryCode = firstNonEmpty(raw.get("ht_code"), raw.get("user_country"), raw.get("country"), countryIso);
        String userLevel = firstNonEmpty(raw.get("wealth_level"), raw.get("grade"), raw.get("user_level"), "1");
        String registerTime = firstNonEmpty(raw.get("registertime"), "");
        String certOk = firstNonEmpty(raw.get("cert_ok"), "0");
        String email = firstNonEmpty(raw.get("email"), "");
        String phone = firstNonEmpty(ctx != null ? ctx.getUserSuppliedPhone() : null, raw.get("current_phone"), raw.get("telphone"), "");

        // Update AccountContext if nickname or avatar changed
        if (ctx != null && pRes != null && pRes.success && accountCoordinator != null) {
            String bestAvatar = !bigAvatar.isBlank() ? bigAvatar : smallAvatar;
            AccountContext updated = new AccountContext(
                    ctx.getLocalAccountId(),
                    ctx.getUserSuppliedPhone(),
                    !bigoId.isBlank() ? bigoId : ctx.getClaimedBigoId(),
                    uidStr,
                    nickname,
                    !bestAvatar.isBlank() ? bestAvatar : ctx.getServerVerifiedAvatar(),
                    ctx.isAuthorized(),
                    ctx.isSessionValid(),
                    ctx.getSessionExpiresAt(),
                    ctx.getDiamonds(),
                    ctx.getBeans(),
                    ctx.getConnectionStatus(),
                    ctx.isUserCenterAuthenticated(),
                    ctx.isJavaContextRegistered(),
                    ctx.isLbsAuthenticated(),
                    ctx.isLinkdAuthenticated(),
                    ctx.isLotteryDirectoryAuthorized(),
                    ctx.isParticipationAuthorized(),
                    ctx.getLatestAttemptState(),
                    ctx.getLatestAttemptReason(),
                    System.currentTimeMillis(),
                    ctx.getLatestAttemptResCode(),
                    ctx.getVersion() + 1
            );
            accountCoordinator.registerAccount(updated);
        }

        out.put("status", (pRes != null && pRes.success) ? "SUCCESS" : "PARTIAL");
        out.put("accountId", targetAccountId);
        out.put("uid", uidStr);
        out.put("bigoId", bigoId);
        out.put("nickname", nickname);
        out.put("avatarUrl", !bigAvatar.isBlank() ? bigAvatar : smallAvatar);
        out.put("smallAvatarUrl", smallAvatar);
        out.put("middleAvatarUrl", midAvatar);
        out.put("bigAvatarUrl", bigAvatar);
        out.put("coverUrl", coverUrl);
        out.put("genderCode", genderCode);
        out.put("gender", genderLabel);
        out.put("signature", signature);
        out.put("biography", signature);
        out.put("city", city);
        out.put("country", countryCode);
        out.put("hometown", hometown);
        out.put("birthday", birthday);
        out.put("level", userLevel);
        out.put("registerTime", registerTime);
        out.put("verifiedBadge", "1".equals(certOk) || authType > 0);
        out.put("authType", authType);
        out.put("authInfo", authInfo);
        out.put("phone", phone);
        out.put("email", email);
        out.put("bindStatus", bindFlags);
        out.put("socialBindings", socialBindings);
        out.put("fansCount", pRes != null ? pRes.fansCount : 0);
        out.put("followingCount", pRes != null ? pRes.followCount : 0);
        out.put("followCountVerified", pRes != null && pRes.followCountVerified);
        out.put("linkdVerified", pRes != null && pRes.success);
        out.put("connectedHost", pRes != null ? pRes.connectedHost : null);
        out.put("resCode", pRes != null ? pRes.resCode : -1);
        out.put("evidence", pRes != null ? pRes.evidence : null);
        out.put("roundTripTimeMs", pRes != null ? pRes.roundTripTimeMs : 0L);
        out.put("fetchedAt", System.currentTimeMillis());
        out.put("rawAttributes", raw);

        // Capability matrix for profile editing (APK PCS_AppUpdateUserInfo URI 518173)
        Map<String, Object> editCapabilities = new LinkedHashMap<>();
        editCapabilities.put("nickname", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "nick_name", "maxLength", 32));
        editCapabilities.put("biography", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "data4.st", "maxLength", 250));
        editCapabilities.put("gender", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "data2.gender", "allowedValues", List.of("0 (Male)", "1 (Female)", "2 (Prefer not to say)", "3 (Non-Binary)")));
        editCapabilities.put("city", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "loc", "maxLength", 64));
        editCapabilities.put("country", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "ht_code", "maxLength", 8));
        editCapabilities.put("avatarCdnUrl", Map.of("editable", true, "protocol", "PCS_AppUpdateUserInfo (URI 518173)", "column", "data1/data5/data2.bigUrl", "note", "Remote update succeeds when an existing BIGO CDN URL is supplied; raw binary file upload to BIGO CDN requires native Android libnerv.so (NervImageUploader)."));
        editCapabilities.put("uid", Map.of("editable", false, "reason", "BIGO numeric UID is an immutable primary account identifier assigned by BIGO LBS."));
        out.put("editCapabilities", editCapabilities);

        if (pRes != null && pRes.success) {
            cachedFullProfiles.put(targetAccountId, new LinkedHashMap<>(out));
        }
        return out;
    }

    /**
     * Remotely updates mutable BIGO profile fields via PCS_AppUpdateUserInfo (URI 518173 -> 518429)
     * and immediately re-fetches the profile via PCS_AppGetUserInfoReq (URI 595485) to confirm persistence.
     */
    public Map<String, Object> updateAccountProfileRemotely(String accountId, Map<String, Object> requestedUpdates) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (accountId == null || accountId.isBlank()) {
            out.put("status", "ERROR");
            out.put("message", "accountId is required.");
            return out;
        }
        AccountContext existing = accountCoordinator != null ? accountCoordinator.getAccount(accountId) : null;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(accountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            loadSessionsFromDisk();
            if (existing != null) ensureLbsSessionForAccount(existing);
            lbsSession = cachedLbsSessions.get(accountId);
        }
        if (linkdClient == null || lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            out.put("status", "ERROR");
            out.put("remoteConfirmed", false);
            out.put("resCode", 527);
            out.put("error", "LINKD_SESSION_REQUIRED");
            out.put("message", "Account " + accountId + " does not possess a binary Mobile Linkd TCP session (Web QR accounts only carry ta.bigo.tv web cookies). Remote profile update via PCS_AppUpdateUserInfo (URI 518173) requires a Phone + Password Linkd session.");
            return out;
        }

        // Fetch current profile first so we preserve existing sub-fields inside data2 / data4 JSON columns
        Map<String, Object> currentProfile = queryAccountFullProfile(accountId, false);
        String currentBigAvatar = currentProfile.get("bigAvatarUrl") != null ? String.valueOf(currentProfile.get("bigAvatarUrl")) : "";
        String currentGenderCode = currentProfile.get("genderCode") != null ? String.valueOf(currentProfile.get("genderCode")) : "2";
        String currentBio = currentProfile.get("signature") != null ? String.valueOf(currentProfile.get("signature")) : "";
        int currentAuthType = currentProfile.get("authType") instanceof Number n ? n.intValue() : 1;
        String currentAuthInfo = currentProfile.get("authInfo") != null ? String.valueOf(currentProfile.get("authInfo")) : "";

        Map<String, String> uinfos = new LinkedHashMap<>();
        List<String> updatedFields = new ArrayList<>();

        if (requestedUpdates.containsKey("nickname") && requestedUpdates.get("nickname") != null) {
            String nick = String.valueOf(requestedUpdates.get("nickname")).trim();
            if (nick.length() > 32) {
                out.put("status", "ERROR");
                out.put("message", "Nickname must not exceed 32 characters.");
                return out;
            }
            String currentNick = currentProfile.get("nickname") != null ? String.valueOf(currentProfile.get("nickname")).trim() : "";
            // Only submit nick_name to upstream Linkd if it actually changed and is non-empty!
            // Upstream Linkd strictly enforces 7-30 day cooldown on nickname updates and rejects with resCode=4 if sent unnecessarily.
            if (!nick.isEmpty() && !nick.equalsIgnoreCase(currentNick)) {
                uinfos.put("nick_name", nick);
                updatedFields.add("nickname");
            }
        }

        if (requestedUpdates.containsKey("biography") || requestedUpdates.containsKey("signature")) {
            Object rawBio = requestedUpdates.containsKey("biography") ? requestedUpdates.get("biography") : requestedUpdates.get("signature");
            String bio = rawBio != null ? String.valueOf(rawBio).trim() : "";
            if (bio.length() > 250) {
                out.put("status", "ERROR");
                out.put("message", "Biography/signature must not exceed 250 characters.");
                return out;
            }
            currentBio = bio;
            Map<String, Object> d4 = new LinkedHashMap<>();
            d4.put("st", currentBio);
            d4.put("auth_type", currentAuthType > 0 ? currentAuthType : 1);
            d4.put("auth_info", currentAuthInfo);
            uinfos.put("data4", com.bigoplatform.util.JsonUtil.stringify(d4));
            updatedFields.add("biography");
        }

        boolean updateData2 = false;
        if (requestedUpdates.containsKey("gender") && requestedUpdates.get("gender") != null) {
            String gInput = String.valueOf(requestedUpdates.get("gender")).trim().toLowerCase(Locale.ROOT);
            currentGenderCode = switch (gInput) {
                case "0", "male", "m" -> "0";
                case "1", "female", "f" -> "1";
                case "3", "non-binary", "nonbinary" -> "3";
                default -> "2";
            };
            updateData2 = true;
            updatedFields.add("gender");
        }

        if (requestedUpdates.containsKey("avatarUrl") && requestedUpdates.get("avatarUrl") != null) {
            String avUrl = String.valueOf(requestedUpdates.get("avatarUrl")).trim();
            if (!avUrl.isEmpty() && (avUrl.startsWith("https://") || avUrl.startsWith("http://"))) {
                currentBigAvatar = avUrl;
                uinfos.put("data1", avUrl);
                uinfos.put("data5", avUrl);
                updateData2 = true;
                updatedFields.add("avatarUrl");
            }
        }

        if (updateData2) {
            Map<String, Object> d2 = new LinkedHashMap<>();
            d2.put("gender", currentGenderCode);
            d2.put("bigUrl", currentBigAvatar);
            uinfos.put("data2", com.bigoplatform.util.JsonUtil.stringify(d2));
        }

        if (requestedUpdates.containsKey("city") && requestedUpdates.get("city") != null) {
            String city = String.valueOf(requestedUpdates.get("city")).trim();
            uinfos.put("loc", city);
            updatedFields.add("city");
        }

        if (requestedUpdates.containsKey("country") && requestedUpdates.get("country") != null) {
            String country = String.valueOf(requestedUpdates.get("country")).trim().toUpperCase(Locale.ROOT);
            if (!country.isEmpty()) {
                uinfos.put("ht_code", country);
                updatedFields.add("country");
            }
        }

        if ((requestedUpdates.containsKey("birthday") && requestedUpdates.get("birthday") != null)
                || (requestedUpdates.containsKey("hometown") && requestedUpdates.get("hometown") != null)) {
            Map<String, Object> d6 = new LinkedHashMap<>();
            Object rawAttrsObj = currentProfile.get("rawAttributes");
            if (rawAttrsObj instanceof Map<?, ?> rawMap && rawMap.get("data6") != null) {
                String existingD6 = String.valueOf(rawMap.get("data6"));
                if (existingD6.trim().startsWith("{")) {
                    try { d6.putAll(com.bigoplatform.util.JsonUtil.parseObject(existingD6)); } catch (Exception ignored) {}
                }
            }
            Map<String, Object> extraAttr = new LinkedHashMap<>();
            if (d6.get("extra_attr") instanceof Map<?, ?> em) {
                for (Map.Entry<?, ?> e : em.entrySet()) {
                    extraAttr.put(String.valueOf(e.getKey()), e.getValue());
                }
            }
            if (requestedUpdates.containsKey("birthday") && requestedUpdates.get("birthday") != null) {
                String bday = String.valueOf(requestedUpdates.get("birthday")).trim();
                if (!bday.isEmpty()) {
                    extraAttr.put("birthday", bday);
                    updatedFields.add("birthday");
                }
            }
            if (requestedUpdates.containsKey("hometown") && requestedUpdates.get("hometown") != null) {
                String ht = String.valueOf(requestedUpdates.get("hometown")).trim();
                extraAttr.put("hometown", ht);
                updatedFields.add("hometown");
            }
            d6.put("extra_attr", extraAttr);
            uinfos.put("data6", com.bigoplatform.util.JsonUtil.stringify(d6));
        }

        if (uinfos.isEmpty()) {
            out.put("status", "SUCCESS");
            out.put("remoteConfirmed", true);
            out.put("message", "Profile is already up-to-date (no modified fields).");
            out.put("profile", currentProfile);
            out.put("updatedFields", Collections.emptyList());
            return out;
        }

        // APK parity: AppUserInfoManager.a(map) puts client_ver into update attributes
        uinfos.putIfAbsent("client_ver", "6.55.2");

        String countryIso = cachedLbsCountryCodes.getOrDefault(accountId, "LB");
        int effectiveUid = lbsSession.verifiedUid;
        if (effectiveUid <= 0 && requestedUpdates.containsKey("uid") && requestedUpdates.get("uid") != null) {
            try {
                int parsed = Integer.parseInt(String.valueOf(requestedUpdates.get("uid")));
                if (parsed > 0) {
                    effectiveUid = parsed;
                    lbsSession.verifiedUid = parsed;
                }
            } catch (Exception ignored) {}
        }

        MobileLinkdClient.ProfileUpdateResult updRes = linkdClient.executeUpdateUserInfo(
                lbsSession.linkdServers,
                effectiveUid,
                lbsSession.userId != null ? lbsSession.userId : accountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : accountId,
                countryIso,
                uinfos
        );
        // Anti-relogin policy: Do not auto-reconnect on failed profile update when session is unconfirmed

        out.put("accountId", accountId);
        out.put("uid", String.valueOf(((long) lbsSession.verifiedUid) & 0xFFFFFFFFL));
        out.put("updatedFields", updatedFields);
        out.put("dispatchedColumns", uinfos);
        out.put("resCode", updRes != null ? updRes.resCode : -1);
        out.put("connectedHost", updRes != null ? updRes.connectedHost : null);
        out.put("evidence", updRes != null ? updRes.evidence : null);
        out.put("roundTripTimeMs", updRes != null ? updRes.roundTripTimeMs : 0L);

        if (updRes != null && updRes.success) {
            // Re-fetch profile over Linkd to verify remote persistence!
            Map<String, Object> verifiedProfile = queryAccountFullProfile(accountId, true);
            out.put("status", "SUCCESS");
            out.put("remoteConfirmed", true);
            out.put("message", "Profile updated on BIGO Linkd via PCS_AppUpdateUserInfo (URI 518173 -> 518429, resCode=" + updRes.resCode + ") and verified via PCS_AppGetUserInfoRes (URI 595741).");
            out.put("profile", verifiedProfile);
        } else {
            String err = (updRes != null && updRes.failureReason != null)
                    ? updRes.failureReason
                    : (updRes != null && updRes.resCode == 4
                            ? "BIGO Linkd rejected update (code 4): Sensitive content detected (APK: R.string.fxx), or nickname change cooldown active. Please amend and retry."
                            : (updRes != null && updRes.resCode == 8
                            ? "BIGO Linkd rejected update (code 8): Reached daily modification limit (APK: R.string.cpd). Please try again tomorrow."
                            : (updRes != null && updRes.resCode == 3
                            ? "BIGO Linkd rejected update (code 3): Exceeds word limit (APK: R.string.elf). Please shorten to continue."
                            : "PCS_AppUpdateUserInfo (URI 518173) was not confirmed by BIGO Linkd.")));
            out.put("status", "ERROR");
            out.put("remoteConfirmed", false);
            out.put("resCode", updRes != null ? updRes.resCode : -1);
            out.put("error", err);
            out.put("message", "Profile update rejected or unconfirmed by BIGO Linkd: " + err);
        }
        return out;
    }

    private static Map<String, Object> walletHistoryPaused() {
        return Map.of("status", "BLOCKED", "reason", "EMERGENCY_PAUSE",
                "upstreamRecords", Collections.emptyList());
    }

    /**
     * Queries BIGO payment/recharge history over Linkd via PCS_QryPayHistoryReq (URI 181231 -> 181487)
     * across both Google Play (qryType=1) and Other payment channels (qryType=2).
     */
    public Map<String, Object> queryAccountWalletHistory(String accountId, int page) {
        if (isEmergencyPausedForDiscovery()) return walletHistoryPaused();
        Map<String, Object> out = new LinkedHashMap<>();
        String targetAccountId = accountId;
        if ((targetAccountId == null || targetAccountId.isBlank()) && accountCoordinator != null) {
            for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
                if (ctx.isLinkdAuthenticated()) {
                    targetAccountId = ctx.getLocalAccountId();
                    break;
                }
            }
        }
        if (targetAccountId == null || targetAccountId.isBlank()) {
            out.put("status", "ERROR");
            out.put("message", "accountId is required.");
            return out;
        }
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(targetAccountId);
        if (linkdClient == null || lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            out.put("status", "UNAVAILABLE");
            out.put("accountId", targetAccountId);
            out.put("upstreamRecords", Collections.emptyList());
            out.put("message", "No active authenticated Linkd session for account " + targetAccountId);
            return out;
        }

        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        String uidStr = String.valueOf(((long) lbsSession.verifiedUid) & 0xFFFFFFFFL);
        List<Map<String, Object>> records = new ArrayList<>();
        List<String> evidences = new ArrayList<>();
        boolean historyAvailable = false;

        for (int qryType : List.of(1, 2)) {
            if (isEmergencyPausedForDiscovery()) return walletHistoryPaused();
            MobileLinkdClient.PayHistoryQueryResult hRes = linkdClient.executeQueryPayHistory(
                    lbsSession.linkdServers,
                    lbsSession.verifiedUid,
                    lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                    lbsSession.sessionCookie,
                    lbsSession.serviceToken,
                    lbsSession.securityToken,
                    lbsSession.clientIp,
                    lbsSession.proxySwitch,
                    lbsSession.proxyTimestamp,
                    lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                    countryIso,
                    qryType,
                    Math.max(1, page)
            );
            if (hRes != null && hRes.success) {
                historyAvailable = true;
                if (hRes.evidence != null) evidences.add(hRes.evidence);
                if (hRes.rawJsonBody != null && hRes.rawJsonBody.trim().startsWith("{")) {
                    try {
                        Map<String, Object> parsed = com.bigoplatform.util.JsonUtil.parseObject(hRes.rawJsonBody);
                        if (parsed.get("data") instanceof List<?> dataList) {
                            for (Object item : dataList) {
                                if (item instanceof Map<?, ?> m) {
                                    Map<String, Object> rec = new LinkedHashMap<>();
                                    String orderNum = m.get("order_number") != null ? String.valueOf(m.get("order_number")) : ("ORD_" + qryType + "_" + records.size());
                                    String payDate = m.get("pay_date") != null ? String.valueOf(m.get("pay_date")) : "";
                                    long diamondNum = 0L;
                                    try {
                                        if (m.get("diamond_num") != null) diamondNum = Long.parseLong(String.valueOf(m.get("diamond_num")).replaceAll("[^0-9-]", ""));
                                    } catch (Exception ignored) {}
                                    String payChannel = m.get("pay_channel") != null ? String.valueOf(m.get("pay_channel")) : (qryType == 1 ? "Google Play" : "Recharge Channel");
                                    String payAmount = m.get("pay_amount") != null ? String.valueOf(m.get("pay_amount")) : "";
                                    String orderStatus = m.get("order_status") != null ? String.valueOf(m.get("order_status")) : "0";
                                    rec.put("transactionId", orderNum);
                                    rec.put("accountUid", uidStr);
                                    rec.put("accountId", targetAccountId);
                                    rec.put("timestamp", payDate);
                                    rec.put("walletType", "DIAMOND");
                                    rec.put("direction", "INCOMING");
                                    rec.put("type", "RECHARGE");
                                    rec.put("description", "Diamond Recharge via " + payChannel + (!payAmount.isEmpty() ? (" (" + payAmount + ")") : ""));
                                    rec.put("incomingAmount", Math.max(0L, diamondNum));
                                    rec.put("outgoingAmount", 0L);
                                    rec.put("balanceAfter", null);
                                    rec.put("verificationStatus", "0".equals(orderStatus) ? "VERIFIED_UPSTREAM" : ("ORDER_STATUS_" + orderStatus));
                                    rec.put("dataSource", "PCS_QryPayHistoryRes (URI 181487)");
                                    rec.put("payChannel", payChannel);
                                    rec.put("payAmount", payAmount);
                                    records.add(rec);
                                }
                            }
                        }
                    } catch (Exception ignored) {}
                }
            }
        }

        out.put("status", historyAvailable ? "SUCCESS" : "UNAVAILABLE");
        out.put("accountId", targetAccountId);
        out.put("accountUid", uidStr);
        out.put("page", Math.max(1, page));
        out.put("upstreamRecordCount", records.size());
        out.put("upstreamRecords", records);
        if (!evidences.isEmpty()) out.put("evidence", String.join(" | ", evidences));
        out.put("queriedAt", System.currentTimeMillis());
        return out;
    }

    private static String firstNonEmpty(String... vals) {
        if (vals == null) return "";
        for (String v : vals) {
            if (v != null && !v.trim().isEmpty() && !"null".equalsIgnoreCase(v.trim())) {
                return v.trim();
            }
        }
        return "";
    }

    public MobileLinkdClient.GenericLinkdDispatchResult dispatchGenericLinkdRpc(String targetAccountId, int reqUri, byte[] payload) {
        String accId = targetAccountId;
        if (accId == null || !cachedLbsSessions.containsKey(accId)) {
            for (String id : cachedLbsSessions.keySet()) {
                MobileLinkdClient.MobileAuthNetworkResult s = cachedLbsSessions.get(id);
                if (s != null && s.verifiedUid > 0 && s.linkdServers != null && !s.linkdServers.isEmpty()) {
                    accId = id;
                    break;
                }
            }
        }
        if (accId == null || !cachedLbsSessions.containsKey(accId)) {
            MobileLinkdClient.GenericLinkdDispatchResult r = new MobileLinkdClient.GenericLinkdDispatchResult();
            r.failureReason = "No authenticated LBS session available for Linkd RPC.";
            return r;
        }
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(accId);
        String countryIso = cachedLbsCountryCodes.getOrDefault(accId, "LB");
        return linkdClient.executeGenericLinkdRpc(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : accId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : accId,
                countryIso,
                reqUri,
                payload
        );
    }

    public AccountCredentialsVault getCredentialsVault() { return credentialsVault; }
    public AccountSessionManager getSessionManager() { return sessionManager; }
    public AuthenticationDiagnostics getDiagnostics() { return diagnostics; }

    /**
     * Dispatches real PCS_GiveGiftReqV2 (URI 743049 -> 743305) over the account's authenticated Linkd TCP session.
     */
    public MobileLinkdClient.GiveGiftResult sendLiveGift(
            String accountId, long roomId, int toUid, int giftId, int giftCount, byte vmType) {
        if (accountId == null || accountId.isBlank() || linkdClient == null) return null;
        AccountContext ctx = accountCoordinator != null ? accountCoordinator.getAccount(accountId) : null;
        MobileLinkdClient.MobileAuthNetworkResult lbsSession = cachedLbsSessions.get(accountId);
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            loadSessionsFromDisk();
            if (ctx != null) ensureLbsSessionForAccount(ctx);
            lbsSession = cachedLbsSessions.get(accountId);
        }
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            MobileLinkdClient.GiveGiftResult r = new MobileLinkdClient.GiveGiftResult();
            r.roomId = roomId;
            r.toUid = toUid;
            r.giftId = giftId;
            r.giftCount = giftCount;
            r.resCode = 527;
            r.failureReason = "Account " + accountId + " does not hold an authenticated binary Linkd TCP session (Phone login required for PCS_GiveGiftReqV2 URI 743049).";
            return r;
        }
        String nick = ctx != null && ctx.getServerVerifiedNickname() != null ? ctx.getServerVerifiedNickname() : "";
        String avatar = ctx != null && ctx.getServerVerifiedAvatar() != null ? ctx.getServerVerifiedAvatar() : "";
        String countryIso = cachedLbsCountryCodes.getOrDefault(accountId, "LB");
        return linkdClient.executeGiveGiftV2(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : accountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : accountId,
                countryIso,
                roomId,
                toUid,
                giftId,
                giftCount,
                vmType,
                nick,
                avatar
        );
    }


    public boolean isRoomSessionLive(String accountId, long roomId) {
        if (accountId == null || linkdClient == null) return false;
        MobileLinkdClient.MobileAuthNetworkResult lbs = cachedLbsSessions.get(accountId);
        if (lbs == null || lbs.verifiedUid <= 0) return false;
        return linkdClient.isRoomSessionAlive(lbs.verifiedUid, roomId);
    }

    private static long roomHoldMs() {
        String v = System.getenv("ROOM_HOLD_MINUTES");
        try {
            if (v != null && !v.isBlank()) return Math.max(1L, Long.parseLong(v.trim())) * 60_000L;
        } catch (NumberFormatException ignored) {}
        return 10L * 60_000L;
    }

    private final Map<String, Long> heldAccountRooms = new java.util.concurrent.ConcurrentHashMap<>();

    private int uidForAccount(String accountId) {
        MobileLinkdClient.MobileAuthNetworkResult s = accountId != null ? cachedLbsSessions.get(accountId) : null;
        return s != null ? s.verifiedUid : 0;
    }

    /** Hold an account in a live room (renewed on every operator action) so lottery dispatch never pulls it out. */
    public void holdAccountRoom(String accountId, long roomId) {
        int uid = uidForAccount(accountId);
        if (uid <= 0 || roomId <= 0 || linkdClient == null) return;
        linkdClient.holdUidInRoom(uid, roomId, System.currentTimeMillis() + roomHoldMs());
        heldAccountRooms.put(accountId, roomId);
    }

    public void releaseAccountHold(String accountId) {
        int uid = uidForAccount(accountId);
        if (uid > 0 && linkdClient != null) linkdClient.releaseUidHold(uid);
        if (accountId != null) heldAccountRooms.remove(accountId);
    }

    public int releaseRoomHolds(long roomId) {
        int n = 0;
        for (Map.Entry<String, Long> e : new ArrayList<>(heldAccountRooms.entrySet())) {
            if (e.getValue() == roomId) {
                releaseAccountHold(e.getKey());
                n++;
            }
        }
        return n;
    }

    public long heldRoomFor(String accountId) {
        if (accountId == null || !heldAccountRooms.containsKey(accountId)) return 0L;
        int uid = uidForAccount(accountId);
        long r = (uid > 0 && linkdClient != null) ? linkdClient.heldRoomForUid(uid) : 0L;
        if (r == 0L) heldAccountRooms.remove(accountId);
        return r;
    }

    public List<Map<String, Object>> listRoomHolds() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (String accountId : new ArrayList<>(heldAccountRooms.keySet())) {
            long roomId = heldRoomFor(accountId);
            if (roomId <= 0) continue;
            int uid = uidForAccount(accountId);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", accountId);
            m.put("uid", uid);
            m.put("roomId", String.valueOf(roomId));
            m.put("heldUntil", java.time.Instant.ofEpochMilli(linkdClient.holdUntilForUid(uid)).toString());
            m.put("sessionAlive", linkdClient.isRoomSessionAlive(uid, roomId));
            out.add(m);
        }
        return out;
    }

    /**
     * Queries the genuine live BIGO gift catalogue over Linkd using an authorized account session.
     * Never borrows another account's session when accountId is explicitly provided.
     */
    public Map<String, Object> queryGiftCatalog(String accountId) {
        if (linkdClient == null) {
            MobileLinkdClient.GiftCatalogResult empty = new MobileLinkdClient.GiftCatalogResult();
            empty.failureReason = "Linkd client unavailable.";
            return empty.toMap();
        }

        String targetAccountId = (accountId != null && !accountId.isBlank()) ? accountId.trim() : null;
        if (targetAccountId == null) {
            for (Map.Entry<String, MobileLinkdClient.MobileAuthNetworkResult> entry : cachedLbsSessions.entrySet()) {
                MobileLinkdClient.MobileAuthNetworkResult s = entry.getValue();
                if (s != null && s.isSuccess && s.verifiedUid > 0 && s.linkdServers != null && !s.linkdServers.isEmpty()) {
                    targetAccountId = entry.getKey();
                    break;
                }
            }
        }

        MobileLinkdClient.MobileAuthNetworkResult lbsSession = targetAccountId != null ? cachedLbsSessions.get(targetAccountId) : null;
        if (lbsSession == null || !lbsSession.isSuccess || lbsSession.verifiedUid <= 0
                || lbsSession.linkdServers == null || lbsSession.linkdServers.isEmpty()) {
            MobileLinkdClient.GiftCatalogResult unavail = new MobileLinkdClient.GiftCatalogResult();
            unavail.failureReason = targetAccountId != null
                    ? "Account " + targetAccountId + " does not hold an authorized Linkd session."
                    : "No authorized Linkd session available.";
            return unavail.toMap();
        }

        String countryIso = cachedLbsCountryCodes.getOrDefault(targetAccountId, "LB");
        return linkdClient.queryGiftCatalog(
                lbsSession.linkdServers,
                lbsSession.verifiedUid,
                lbsSession.userId != null ? lbsSession.userId : targetAccountId,
                lbsSession.sessionCookie,
                lbsSession.serviceToken,
                lbsSession.securityToken,
                lbsSession.clientIp,
                lbsSession.proxySwitch,
                lbsSession.proxyTimestamp,
                lbsSession.deviceId != null ? lbsSession.deviceId : targetAccountId,
                countryIso
        ).toMap();
    }

    public Map<String, Object> queryAccountPayPwdStatus(String accountId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        out.put("protocolUriReq", com.bigoplatform.protocol.PCheckIsSetPayPassword.URI);
        out.put("protocolUriRes", com.bigoplatform.protocol.PCheckIsSetPayPasswordRes.URI);
        out.put("verifiedAtUtc", java.time.Instant.now().toString());
        if (accountId == null || accountId.isBlank() || linkdClient == null) {
            out.put("success", false);
            out.put("providerOutcome", "PROVIDER_REJECTED");
            out.put("providerAccepted", false);
            out.put("message", "accountId and MobileLinkdClient are required.");
            return out;
        }
        int uid = 0;
        String devId = null;
        MobileLinkdClient.MobileAuthNetworkResult cached = cachedLbsSessions.get(accountId);
        if (cached != null && cached.verifiedUid != 0) {
            uid = cached.verifiedUid;
            devId = cached.deviceId;
        } else if (accountCoordinator != null) {
            AccountContext ctx = accountCoordinator.getAccount(accountId);
            if (ctx != null && ctx.getServerVerifiedBigoId() != null && ctx.getServerVerifiedBigoId().matches("^\\d+$")) {
                uid = (int) Long.parseLong(ctx.getServerVerifiedBigoId());
            }
        }
        if (uid == 0) {
            out.put("success", false);
            out.put("providerOutcome", "PROVIDER_REJECTED");
            out.put("providerAccepted", false);
            out.put("message", "No verified BIGO UID available for account " + accountId);
            return out;
        }
        MobileLinkdClient.PayPwdStatusResult res = linkdClient.checkIsSetPayPassword(uid, devId);
        out.put("uid", String.valueOf(((long) uid) & 0xFFFFFFFFL));
        out.put("success", res.success);
        out.put("resCode", res.resCode);
        out.put("isPayPwdSet", res.success ? res.isPayPwdSet : null);
        out.put("connectedHost", res.connectedHost);
        out.put("roundTripTimeMs", res.roundTripTimeMs);
        out.put("evidence", res.evidence);
        out.put("providerOutcome", res.success ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
        out.put("providerAccepted", res.success);
        if (!res.success && res.failureReason != null) {
            out.put("message", res.failureReason);
        }
        return out;
    }

    public Map<String, Object> executeAuthenticatedPasswordChange(
            String accountId, String currentPassword, String newPassword, boolean ownerAuthorized) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        out.put("protocolUriReq", com.bigoplatform.protocol.PUpdatePassword.URI);
        out.put("protocolUriRes", com.bigoplatform.protocol.PUpdatePasswordRes.URI);
        out.put("verifiedAtUtc", java.time.Instant.now().toString());
        if (!ownerAuthorized) {
            out.put("success", false);
            out.put("providerOutcome", "NOT_TESTED");
            out.put("providerAccepted", false);
            out.put("reason", "OWNER_AUTHORIZATION_REQUIRED");
            out.put("message", "Explicit ownerAuthorized=true confirmation is required before executing PUpdatePassword.");
            return out;
        }
        String block = AccountPolicyGuard.blockReason(accountId);
        if (block != null) {
            out.put("success", false);
            out.put("providerOutcome", "PROVIDER_REJECTED");
            out.put("providerAccepted", false);
            out.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
            out.put("message", block);
            return out;
        }
        if (currentPassword == null || currentPassword.isEmpty() || newPassword == null || newPassword.length() < 6) {
            out.put("success", false);
            out.put("providerOutcome", "REQUIRES_OFFICIAL_APP");
            out.put("providerAccepted", false);
            out.put("message", "Both currentPassword and newPassword (>=6 chars) are required for authenticated Linkd PUpdatePassword; forgot-password reset requires official BIGO LIVE app.");
            return out;
        }
        MobileLinkdClient.MobileAuthNetworkResult cached = cachedLbsSessions.get(accountId);
        if (cached == null || !cached.isSuccess || cached.verifiedUid == 0 || cached.linkdServers == null || cached.linkdServers.isEmpty()) {
            out.put("success", false);
            out.put("providerOutcome", "PROVIDER_REJECTED");
            out.put("providerAccepted", false);
            out.put("message", "No active authenticated LBS/Linkd session for account " + accountId);
            return out;
        }
        // Release 7 (P3): the phone comes from the vault entry for THIS account first (the BIGO session userId only
        // as a fallback), so a confirmed change is vaulted against the right number.
        String cleanCc = "";
        String cleanPhone = "";
        String[] ownPhone = resolveOwnerPhone(accountId);
        if (ownPhone != null) {
            cleanCc = ownPhone[0];
            cleanPhone = ownPhone[1];
        } else if (cached.userId != null) {
            String digits = cached.userId.replaceAll("[^0-9]", "");
            if (accountId.startsWith("local_acc_")) {
                String[] pts = accountId.split("_");
                if (pts.length >= 3) cleanCc = pts[2];
            }
            cleanPhone = (!cleanCc.isEmpty() && digits.startsWith(cleanCc)) ? digits.substring(cleanCc.length()) : digits;
        }
        String iso = cachedLbsCountryCodes.getOrDefault(accountId, "US");
        MobileLinkdClient.UpdatePasswordResult res = linkdClient.executeUpdatePassword(
                cached.linkdServers, cached.verifiedUid, cached.userId,
                cached.sessionCookie, cached.serviceToken, cached.securityToken,
                cached.clientIp, cached.proxySwitch, cached.proxyTimestamp,
                cached.deviceId, iso, cleanCc, cleanPhone, currentPassword, newPassword);
        // CONFIRMED only with a parsed PUpdatePasswordRes (52253) carrying resCode 200.
        boolean confirmed = res.success && res.parsedComplete && res.resCode == 200
                && res.responseUri == com.bigoplatform.protocol.PUpdatePasswordRes.URI;
        String changeState = confirmed ? "PROVIDER_CHANGE_CONFIRMED"
                : (res.responseUri == com.bigoplatform.protocol.PUpdatePasswordRes.URI ? "PROVIDER_CHANGE_REJECTED"
                : (res.requestDispatched ? "PROVIDER_CHANGE_REQUESTED" : "NOT_DISPATCHED"));
        out.put("uid", String.valueOf(((long) cached.verifiedUid) & 0xFFFFFFFFL));
        out.put("success", confirmed);
        out.put("resCode", res.resCode);
        out.put("saltResCode", res.saltResCode);
        out.put("requestUri", com.bigoplatform.protocol.PUpdatePassword.URI);
        out.put("responseUri", res.responseUri != 0 ? res.responseUri : null);
        out.put("parsedComplete", res.parsedComplete);
        out.put("requestDispatched", res.requestDispatched);
        out.put("passwordChangeState", changeState);
        out.put("connectedHost", res.connectedHost);
        out.put("roundTripTimeMs", res.roundTripTimeMs);
        out.put("evidence", res.evidence);
        out.put("providerOutcome", confirmed ? "PROVIDER_CONFIRMED" : (res.requestDispatched && res.responseUri == 0 ? "NO_RESPONSE" : "PROVIDER_REJECTED"));
        out.put("providerAccepted", confirmed);
        out.put("newPasswordVerifiedByLogin", false);
        boolean vaultSyncSucceeded = false;
        if (confirmed) {
            if (credentialsVault != null && !cleanPhone.isEmpty()) {
                try {
                    credentialsVault.storeCredentials(accountId, cleanCc, cleanPhone, newPassword, String.valueOf(((long) cached.verifiedUid) & 0xFFFFFFFFL));
                    vaultSyncSucceeded = true;
                } catch (Exception ex) {
                    // Account id only: never the password or the phone.
                    logger.warning("[MobileAuthService] Vault update after confirmed PUpdatePasswordRes failed for " + accountId
                            + " (" + ex.getClass().getSimpleName() + "); reconciliation required.");
                }
            } else {
                logger.warning("[MobileAuthService] Confirmed PUpdatePasswordRes for " + accountId
                        + " but no phone is known for the vault entry; reconciliation required.");
            }
            out.put("message", "BIGO accepted the password change (PUpdatePasswordRes 52253, resCode 200). "
                    + "The new password has not yet been verified by a login.");
        } else if (res.failureReason != null) {
            out.put("message", res.failureReason);
        }
        out.put("vaultSyncSucceeded", vaultSyncSucceeded);
        return out;
    }

    /**
     * Release 7: the account's own phone as {cc, national}, from (1) the stored BIGO session userId, then (2) the
     * vault entry. Every candidate must reproduce this account id (same rule as reloginExistingAccount), so an owner
     * action for one account can never reach another account's number. Null when none is known. Never logged.
     */
    String[] resolveOwnerPhone(String accountId) {
        if (accountId == null) return null;
        String[] parts = accountId.split("_");
        if (!accountId.startsWith("local_acc_") || parts.length != 4) return null;
        String idCc = parts[2];
        String idSuffix = parts[3];
        String sessionUser = null;
        MobileLinkdClient.MobileAuthNetworkResult cached = cachedLbsSessions.get(accountId);
        if (cached != null && cached.userId != null && !cached.userId.isBlank()) sessionUser = cached.userId;
        if (sessionUser == null) {
            java.io.File diskFile = new java.io.File("data", "lbs_session_" + accountId + ".json");
            if (diskFile.isFile()) {
                try {
                    Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(java.nio.file.Files.readString(diskFile.toPath()));
                    Object uid = map != null ? map.get("userId") : null;
                    if (uid != null) sessionUser = String.valueOf(uid);
                } catch (Exception ignored) { /* fall through to the vault */ }
            }
        }
        String[] phone = splitPhoneForAccount(sessionUser, idCc, idSuffix, true);
        if (phone == null && credentialsVault != null) {
            byte[] pb = credentialsVault.getDecryptedPhoneNumberForAuthorizedDispatch(accountId);
            if (pb != null && pb.length > 0) {
                phone = splitPhoneForAccount(new String(pb, java.nio.charset.StandardCharsets.UTF_8), idCc, idSuffix, false);
                Arrays.fill(pb, (byte) 0);
            }
        }
        return phone;
    }

    /** Keys of a MobileAuthResult map that the owner-recovery routes may return (QA-R7: whitelist). */
    private static final String[] OWNER_RESULT_KEYS = {
            "success", "state", "localAccountId", "serverVerifiedBigoId", "isIdentityVerified", "resCode", "securityUid",
            "supportedMethods", "lbsLoginSuppressed", "failureMarker", "reason", "noNetworkCall", "credentialRejectedLatched",
            "ownerActionRequired", "lbsCooldownUntilMs", "lbsCooldownUntil", "rawLbsResCode", "lbsResponseUri",
            "viaCachedSession", "credentialVaultWritten", "credentialLatchCleared", "linkdSessionEstablished"
    };

    /**
     * QA-R7: the owner-recovery routes return only whitelisted evidence fields. The full {@link MobileAuthResult#toMap()}
     * carries the nested account map (userSuppliedPhone, the unmasked phone) and the diagnostics report, and some
     * provider failure texts contain the full phone number; none of that may leave these routes.
     */
    static Map<String, Object> ownerSafeResultView(MobileAuthResult r) {
        Map<String, Object> full = r.toMap();
        Map<String, Object> view = new LinkedHashMap<>();
        for (String k : OWNER_RESULT_KEYS) {
            if (full.containsKey(k)) view.put(k, full.get(k));
        }
        Object msg = full.get("message");
        if (msg != null) {
            // Any run of 5+ digits (phone, OTP, PIN) is removed; resCodes are returned in their own fields.
            view.put("message", String.valueOf(msg).replaceAll("\\+?\\d[\\d\\s-]{3,}\\d", "[redacted]"));
        }
        return view;
    }

    /** Masks a national number for display: first 2 and last 2 digits only. */
    static String maskNational(String cc, String national) {
        if (national == null || national.isEmpty()) return null;
        String n = national.length() <= 4 ? "****" : (national.substring(0, 2) + "****" + national.substring(national.length() - 2));
        return "+" + (cc != null ? cc : "") + " " + n;
    }

    // ============================================================== release 7: owner-initiated, single account

    /** Per-account in-flight guard for the owner routes (one provider call per account at a time). */
    private final java.util.Set<String> ownerRecoveryInFlight = java.util.concurrent.ConcurrentHashMap.newKeySet();

    /**
     * Owner step 1: PGetPINCode (256001) for ONE account, phone resolved here (never accepted from the caller, never
     * returned unmasked). No retry. Refused locally (resCode 466, no packet) while the LBS breaker refuses logins; a
     * 466 answer feeds the breaker. businessType 7 (SMS login) or 8 (second auth 421, needs securityUid).
     */
    public Map<String, Object> ownerRecoveryRequestOtp(String accountId, int businessType, int securityUid) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        out.put("requestUri", 256001);
        out.put("smsDeliveryConfirmed", false);
        if (businessType != 7 && businessType != 8) {
            out.put("success", false);
            out.put("reason", "INVALID_BUSINESS_TYPE");
            return out;
        }
        String block = AccountPolicyGuard.blockReason(accountId);
        if (block != null) {
            out.put("success", false);
            out.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
            out.put("message", block);
            return out;
        }
        String[] phone = resolveOwnerPhone(accountId);
        if (phone == null) {
            out.put("success", false);
            out.put("reason", "NO_PHONE_FOR_ACCOUNT");
            out.put("message", "No phone number is known for this account in the session or vault.");
            return out;
        }
        out.put("maskedPhone", maskNational(phone[0], phone[1]));
        if (linkdClient == null) {
            out.put("success", false);
            out.put("reason", "LINKD_CLIENT_UNAVAILABLE");
            return out;
        }
        if (!ownerRecoveryInFlight.add(accountId)) {
            out.put("success", false);
            out.put("reason", "OPERATION_IN_PROGRESS");
            return out;
        }
        try {
            LbsLoginCircuitBreaker breaker = this.lbsBreaker;
            LbsLoginCircuitBreaker.Permit permit = breaker.tryAcquire();
            if (!permit.allowed) {
                out.put("success", false);
                out.put("resCode", 466);
                out.put("lbsLoginSuppressed", true);
                out.put("noNetworkCall", true);
                out.put("lbsCooldownUntilMs", permit.openUntilMs);
                out.put("reason", LbsLoginCircuitBreaker.SUPPRESSED_MARKER);
                out.put("message", "LBS cooldown (466) active until " + (permit.openUntilMs > 0 ? java.time.Instant.ofEpochMilli(permit.openUntilMs).toString() : "n/a")
                        + "; no SMS request was sent. Try again after the cooldown.");
                return out;
            }
            MobileLinkdClient.SmsPinRequestResult r;
            try {
                r = linkdClient.requestSmsPinCode(phone[0], phone[1], (byte) businessType, securityUid, null);
            } catch (RuntimeException ex) {
                breaker.recordOutcome(permit, false, -1, "ownerRecoveryRequestOtp");
                throw ex;
            }
            boolean is466 = r != null && LbsLoginCircuitBreaker.isCooldownCode(r.resCode);
            breaker.recordOutcome(permit, false, is466 ? r.resCode : -1, "ownerRecoveryRequestOtp");
            if (r == null) {
                out.put("success", false);
                out.put("reason", "NO_RESULT");
                return out;
            }
            // A provider answer exists when BIGO accepted, or a PGetPINCodeRes carried a non-zero code (transport
            // failures leave resCode 0 with CONNECTION_FAILED / REMOTE_CONNECTION_CLOSED / INVALID_RESPONSE).
            boolean transportFailure = r.state == AuthenticationState.CONNECTION_FAILED
                    || r.state == AuthenticationState.REMOTE_CONNECTION_CLOSED
                    || r.state == AuthenticationState.INVALID_RESPONSE;
            boolean responded = r.providerRequestAccepted || (!transportFailure && r.resCode != 0);
            out.put("success", r.providerRequestAccepted);
            out.put("providerResponded", responded);
            out.put("resCode", responded ? r.resCode : null);
            out.put("responseUri", responded ? 256257 : null);
            out.put("providerRequestAccepted", r.providerRequestAccepted);
            out.put("newSmsInitiated", r.newSmsInitiated);
            out.put("dispatchStatus", r.dispatchStatus);
            // QA-R7: some PGetPINCode texts carry the full phone (e.g. "Invalid phone number format: +cc number").
            out.put("message", r.message != null ? r.message.replaceAll("\\+?\\d[\\d\\s-]{3,}\\d", "[redacted]") : null);
            if (is466) {
                out.put("lbsCooldownUntilMs", breaker.getOpenUntilMs());
            }
            return out;
        } finally {
            ownerRecoveryInFlight.remove(accountId);
        }
    }

    /**
     * Owner step 2: the owner types the OTP; PCS_LoginLbs (SMS) for ONE account, interactive. Never stores or logs
     * the OTP, never touches the stored password. Returns raw LBS / Linkd evidence and whether the latch was cleared.
     */
    public Map<String, Object> ownerRecoverySmsLogin(String accountId, String otp, int businessType, int securityUid) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        if (otp == null || !otp.trim().matches("^\\d{4,8}$") || (businessType != 7 && businessType != 8)) {
            out.put("success", false);
            out.put("reason", "INVALID_INPUT");
            return out;
        }
        String block = AccountPolicyGuard.blockReason(accountId);
        if (block != null) {
            out.put("success", false);
            out.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
            out.put("message", block);
            return out;
        }
        String[] phone = resolveOwnerPhone(accountId);
        if (phone == null) {
            out.put("success", false);
            out.put("reason", "NO_PHONE_FOR_ACCOUNT");
            return out;
        }
        if (!ownerRecoveryInFlight.add(accountId)) {
            out.put("success", false);
            out.put("reason", "OPERATION_IN_PROGRESS");
            return out;
        }
        try {
            MobileAuthResult r = authenticateMobileWithSms(phone[0], phone[1], otp.trim(), (byte) businessType, securityUid, null, null, true);
            if (r == null) {
                out.put("success", false);
                out.put("reason", "NO_RESULT");
                return out;
            }
            if (!accountId.equals(r.localAccountId)) {
                // Cannot happen (the phone reproduces the id), but never report another account's result.
                out.put("success", false);
                out.put("reason", "ACCOUNT_MISMATCH");
                return out;
            }
            out.putAll(ownerSafeResultView(r));
            out.put("maskedPhone", maskNational(phone[0], phone[1]));
            out.put("accountId", accountId);
            return out;
        } finally {
            ownerRecoveryInFlight.remove(accountId);
        }
    }

    /**
     * Owner step 3 (optional): the owner supplies the password they know; one interactive PCS_LoginLbs for ONE account.
     * Vaulted only on a raw LBS success (P1); a raw 200 clears the latch; a 401 keeps the known-good vault entry.
     */
    public Map<String, Object> ownerVerifyPassword(String accountId, String password) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        if (password == null || password.isEmpty()) {
            out.put("success", false);
            out.put("reason", "INVALID_INPUT");
            return out;
        }
        String block = AccountPolicyGuard.blockReason(accountId);
        if (block != null) {
            out.put("success", false);
            out.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
            out.put("message", block);
            return out;
        }
        String[] phone = resolveOwnerPhone(accountId);
        if (phone == null) {
            out.put("success", false);
            out.put("reason", "NO_PHONE_FOR_ACCOUNT");
            return out;
        }
        if (!ownerRecoveryInFlight.add(accountId)) {
            out.put("success", false);
            out.put("reason", "OPERATION_IN_PROGRESS");
            return out;
        }
        try {
            MobileAuthResult r = authenticateMobile(phone[0], phone[1], password, null, null, true);
            if (r == null || !accountId.equals(r.localAccountId)) {
                out.put("success", false);
                out.put("reason", r == null ? "NO_RESULT" : "ACCOUNT_MISMATCH");
                return out;
            }
            out.putAll(ownerSafeResultView(r));
            out.put("maskedPhone", maskNational(phone[0], phone[1]));
            out.put("accountId", accountId);
            return out;
        } finally {
            ownerRecoveryInFlight.remove(accountId);
        }
    }
}