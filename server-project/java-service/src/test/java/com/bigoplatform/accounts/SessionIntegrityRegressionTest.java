package com.bigoplatform.accounts;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.concurrent.BlockingQueue;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Regression tests for the 2026-12-06 session-integrity fixes. Synthetic fixtures only; no network.
 */
class SessionIntegrityRegressionTest {

    private static final String UID = "900000001"; // synthetic uid, not a real account

    @BeforeEach
    void reset() {
        SessionVerificationRegistry.clearForTests();
    }

    /** Builds a context exactly the way MobileAuthenticationService.loadSessionsFromDisk() restores one. */
    private static AccountContext restoredContext(long savedAt) {
        return new AccountContext("local_acc_test_0001", "+0000000000", UID, UID, "fixture", "",
                true, true, System.currentTimeMillis() + 86400000L * 7, null, null,
                "LINKD_AUTHENTICATED", true, true, true, true, true, true,
                AuthenticationState.AUTHENTICATED_MOBILE,
                "Vaulted session restored at startup; not re-verified since restart", savedAt, 200, 1L);
    }

    @Test
    void restoredSessionIsNotReportedAsVerifiedOrConnected() {
        long savedAt = System.currentTimeMillis() - 3_600_000L;
        SessionVerificationRegistry.markRestored(UID, savedAt);
        AccountContext ctx = restoredContext(savedAt);

        assertEquals("SESSION_RESTORED_UNVERIFIED", ctx.getAuthenticationSessionStatus());
        assertEquals("NOT_CONNECTED_SINCE_RESTART", ctx.getLinkdConnectionStatus());
        assertEquals("NOT_VERIFIED_SINCE_RESTART", ctx.getDrawParticipationStatus());

        Map<String, Object> m = ctx.toMap();
        assertNull(m.get("lastObservedHeartbeat"), "no heartbeat may be synthesized for a session nobody has seen");
        assertNull(m.get("lastSuccessfulLinkdComm"));
        assertEquals("RESTORED_UNVERIFIED", m.get("sessionVerificationState"));
        assertEquals("No PCS_LoginLinkd since restart", m.get("linkdEvidence"));
        assertEquals(savedAt, m.get("lastSuccessfulVerification"), "evidence time is the real save time, not 'now'");
    }

    @Test
    void verifiedSessionIsNotReportedAsDrawParticipation() {
        // A wallet ack or login reply proves that BIGO accepted the session; it says nothing about any lottery draw.
        SessionVerificationRegistry.markRestored(UID, System.currentTimeMillis() - 60_000L);
        MobileLinkdClient.recordWalletAckEvidence(Integer.parseInt(UID), walletAck(200, true));
        AccountContext ctx = restoredContext(System.currentTimeMillis() - 60_000L);

        assertEquals("AUTHENTICATED_VERIFIED", ctx.getAuthenticationSessionStatus());
        assertTrue(ctx.isParticipationAuthorized());
        assertEquals("PARTICIPATION_AUTHORIZED", ctx.getDrawParticipationStatus());
        assertNotEquals("PARTICIPATION_CONFIRMED", ctx.toMap().get("drawParticipationStatus"));
    }

    @Test
    void restoredSessionKeepsGatingFlagsSoNoBulkReloginIsTriggered() {
        SessionVerificationRegistry.markRestored(UID, System.currentTimeMillis());
        AccountContext ctx = restoredContext(System.currentTimeMillis());
        // Node AutoRelogin re-logs every account whose linkdAuthenticated is false (5 per 30s). The honest display must
        // not flip the capability flags, otherwise every restart would re-login all accounts against BIGO.
        assertTrue(ctx.isLinkdAuthenticated());
        assertTrue(ctx.isLbsAuthenticated());
        assertEquals(Boolean.TRUE, ctx.toMap().get("linkdAuthenticated"));
        assertEquals(200, ctx.getLatestAttemptResCode());
    }

    @Test
    void realProviderAcceptanceUpgradesToVerifiedWithObservedTimestamp() {
        SessionVerificationRegistry.markRestored(UID, System.currentTimeMillis() - 60_000L);
        SessionVerificationRegistry.markVerified(UID, "PCS_LoginLinkdRes (URI 513047)", 200);
        AccountContext ctx = restoredContext(System.currentTimeMillis() - 60_000L);

        assertEquals("AUTHENTICATED_VERIFIED", ctx.getAuthenticationSessionStatus());
        assertEquals("CONNECTED_VERIFIED", ctx.getLinkdConnectionStatus());
        SessionVerificationRegistry.Record r = SessionVerificationRegistry.get(UID);
        assertEquals(r.lastVerifiedAt, ctx.toMap().get("lastObservedHeartbeat"));
        assertTrue(r.restoredAt > 0, "restore time is kept for the audit trail");
    }

    @Test
    void restoreNeverOverwritesEvidenceGatheredInThisProcess() {
        SessionVerificationRegistry.markVerified(UID, "PCS_UserJoinMediaGroupRes (URI 15747)", 0);
        SessionVerificationRegistry.markRestored(UID, 1L);
        assertEquals(SessionVerificationRegistry.State.VERIFIED, SessionVerificationRegistry.get(UID).state);
    }

    @Test
    void providerKickIsReportedAndNotResurrectedByImmediateTraffic() {
        SessionVerificationRegistry.markVerified(UID, "PCS_LoginLinkdRes (URI 513047)", 200);
        SessionVerificationRegistry.markFailure(UID, SessionVerificationRegistry.State.KICKED, 34839, "Linkd kick on live room socket", "room #1");
        SessionVerificationRegistry.touchAlive(UID, "late packet");
        assertEquals(SessionVerificationRegistry.State.KICKED, SessionVerificationRegistry.get(UID).state);

        AccountContext ctx = restoredContext(System.currentTimeMillis());
        assertEquals("DISCONNECTED_BY_PROVIDER", ctx.getAuthenticationSessionStatus());
        assertEquals("DISCONNECTED_BY_PROVIDER", ctx.getLinkdConnectionStatus());
    }

    @Test
    void untrackedAccountsKeepPreviousBehaviour() {
        AccountContext ctx = restoredContext(System.currentTimeMillis());
        assertNull(ctx.getSessionVerification());
        assertEquals("AUTHENTICATED_VERIFIED", ctx.getAuthenticationSessionStatus());
        assertEquals("NOT_TRACKED", ctx.toMap().get("sessionVerificationState"));
    }

    @Test
    void distributionCountsEveryState() {
        SessionVerificationRegistry.markRestored("900000001", 1L);
        SessionVerificationRegistry.markRestored("900000002", 1L);
        SessionVerificationRegistry.markVerified("900000002", "x", 200);
        SessionVerificationRegistry.markFailure("900000003", SessionVerificationRegistry.State.LOGIN_REJECTED, 527, "x", null);
        Map<String, Integer> d = SessionVerificationRegistry.distribution();
        assertEquals(1, d.get("RESTORED_UNVERIFIED"));
        assertEquals(1, d.get("VERIFIED"));
        assertEquals(1, d.get("LOGIN_REJECTED"));
        assertEquals(0, d.get("KICKED"));
    }

    // ---------------------------------------------------------------- directory discovery decision

    @Test
    void inRoomHeldAccountIsMultiplexedNotSkipped() {
        // The 2026-12-03 regression skipped exactly this case, which was the proven discovery path (Dec 2: ~1,260
        // in-room requests, all actList=20) - and left discovery to accounts whose lists are always empty.
        assertEquals("MULTIPLEX_IN_ROOM",
                MobileAuthenticationService.directoryCandidateDecision(true, null, 1_000L, true, true));
    }

    @Test
    void heldAccountWithoutSocketIsNotGivenASecondLogin() {
        assertEquals("SKIP_HELD_WITHOUT_SOCKET",
                MobileAuthenticationService.directoryCandidateDecision(true, null, 1_000L, false, true));
    }

    @Test
    void providerBlacklistIsRespectedUntilItExpires() {
        assertEquals("SKIP_PROVIDER_BLACKLIST",
                MobileAuthenticationService.directoryCandidateDecision(true, 5_000L, 1_000L, true, false));
        assertEquals("MULTIPLEX_IN_ROOM",
                MobileAuthenticationService.directoryCandidateDecision(true, 500L, 1_000L, true, false));
    }

    @Test
    void accountWithoutSessionIsSkippedAndFreeAccountUsesFreshSocket() {
        assertEquals("SKIP_NO_SESSION",
                MobileAuthenticationService.directoryCandidateDecision(false, null, 1_000L, false, false));
        assertEquals("FRESH_SOCKET",
                MobileAuthenticationService.directoryCandidateDecision(true, null, 1_000L, false, false));
    }

    @Test
    void discoveryAccountsAreTheLastKnownGoodOnes() {
        assertEquals("local_acc_961_7279", MobileAuthenticationService.DIRECTORY_PREFERRED_ACCOUNTS.get(0));
        assertFalse(MobileAuthenticationService.DIRECTORY_PREFERRED_ACCOUNTS.contains("local_acc_358_9780"),
                "the Finland account never returned a non-empty list in ~1,100 production requests");
        assertTrue(MobileAuthenticationService.MAX_FRESH_DIRECTORY_ATTEMPTS <= 3);
    }

    // ---------------------------------------------------------------- bounded session queues

    @Test
    void sessionQueueDropsOldestInsteadOfGrowingForever() {
        BlockingQueue<Integer> q = new MobileLinkdClient.DropOldestQueue<>(3);
        for (int i = 1; i <= 1000; i++) assertTrue(q.offer(i));
        assertEquals(3, q.size());
        assertEquals(998, q.poll());
        assertEquals(999, q.poll());
        assertEquals(1000, q.poll());
    }

    // ---------------------------------------------------------------- wallet reads: evidence and no auto-retry

    /** Wire-format PCS_GetUserMoneyV2Ack body: seqId, resCode, count, then count x (short vmType, long amount). */
    private static com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack walletAck(int resCode, boolean complete) {
        com.bigoplatform.protocol.YYBufferWriter w = new com.bigoplatform.protocol.YYBufferWriter();
        w.writeInt(7);
        w.writeInt(resCode);
        w.writeInt(complete ? 1 : 2); // the incomplete variant announces two entries but carries one
        w.writeShort(2);              // vmType 2 = diamonds
        w.writeLong(10L);
        return com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.unmarshall(
                new com.bigoplatform.protocol.YYBufferReader(w.toByteArray()));
    }

    @Test
    void walletAckServedForTheUidCountsAsProviderVerification() {
        SessionVerificationRegistry.markRestored(UID, System.currentTimeMillis() - 60_000L);
        MobileLinkdClient.recordWalletAckEvidence(Integer.parseInt(UID), walletAck(200, true));

        SessionVerificationRegistry.Record r = SessionVerificationRegistry.get(UID);
        assertEquals(SessionVerificationRegistry.State.VERIFIED, r.state);
        assertEquals(MobileLinkdClient.WALLET_ACK_EVIDENCE, r.source);
        assertEquals(200, r.resCode);
        assertEquals("AUTHENTICATED_VERIFIED", restoredContext(System.currentTimeMillis()).getAuthenticationSessionStatus());
    }

    @Test
    void rejectedOrIncompleteWalletAckIsNotEvidence() {
        SessionVerificationRegistry.markRestored(UID, 1L);
        MobileLinkdClient.recordWalletAckEvidence(Integer.parseInt(UID), walletAck(401, true));
        MobileLinkdClient.recordWalletAckEvidence(Integer.parseInt(UID), walletAck(200, false));
        MobileLinkdClient.recordWalletAckEvidence(Integer.parseInt(UID), null);
        assertEquals(SessionVerificationRegistry.State.RESTORED_UNVERIFIED, SessionVerificationRegistry.get(UID).state);
    }

    @Test
    void walletReadsDoNotReloginAfterAProviderVerdict() {
        SessionVerificationRegistry.markFailure(UID, SessionVerificationRegistry.State.KICKED, 34839, "Linkd kick", null);
        SessionVerificationRegistry.Record kicked = SessionVerificationRegistry.get(UID);
        String why = MobileAuthenticationService.walletFreshLoginRefusal(kicked, false);
        assertNotNull(why);
        assertTrue(why.contains("KICKED") && why.contains("34839"), why);
        assertNull(MobileAuthenticationService.walletFreshLoginRefusal(kicked, true), "a live room socket needs no new login");

        SessionVerificationRegistry.markFailure(UID, SessionVerificationRegistry.State.LOGIN_REJECTED, 527, "PrepareLoginLinkd reply", null);
        assertNotNull(MobileAuthenticationService.walletFreshLoginRefusal(SessionVerificationRegistry.get(UID), false));

        SessionVerificationRegistry.markFailure(UID, SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT, null, "x", null);
        assertNull(MobileAuthenticationService.walletFreshLoginRefusal(SessionVerificationRegistry.get(UID), false),
                "a missing acknowledgement is not a provider verdict");
        assertNull(MobileAuthenticationService.walletFreshLoginRefusal(null, false));
    }

    @Test
    void anAcceptedLoginLiftsTheWalletReadStop() {
        SessionVerificationRegistry.markFailure(UID, SessionVerificationRegistry.State.LOGIN_REJECTED, 527, "PrepareLoginLinkd reply", null);
        SessionVerificationRegistry.markVerified(UID, "PCS_LoginLinkdRes (URI 513047)", 200);
        assertNull(MobileAuthenticationService.walletFreshLoginRefusal(SessionVerificationRegistry.get(UID), false));
    }

    @Test
    void directoryCandidateHealthFilterRejectsRejectedBlockedAndCooldownAccounts() {
        long now = System.currentTimeMillis();
        AccountContext healthy = restoredContext(now);
        assertTrue(MobileAuthenticationService.isHealthyDirectoryCandidate(healthy, null, now));
        assertFalse(MobileAuthenticationService.isHealthyDirectoryCandidate(healthy, now + 60_000L, now));
        assertFalse(MobileAuthenticationService.isHealthyDirectoryCandidate(null, null, now));

        AccountContext rejected = new AccountContext(
                "local_acc_rejected", "+1000", "1", "1", "r", "",
                false, false, 0L, 0, 0, "DISCONNECTED",
                false, false, false, false, false, false,
                AuthenticationState.SERVER_REJECTED, "KICKED", now, 527, 1L);
        assertFalse(MobileAuthenticationService.isHealthyDirectoryCandidate(rejected, null, now));
    }

    @Test
    void rafflePopupRequestUsesValidApkRoomTypeAndMonotonicSeqId() {
        com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq req =
                new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(20100, 12345, 67890L);
        assertEquals(1, req.getRoomType(), "APK v6.55.2 n5l.java uses roomType=1 (normal live), never 0");
        int seq1 = MobileLinkdClient.nextDirectorySeqId();
        int seq2 = MobileLinkdClient.nextDirectorySeqId();
        assertTrue(seq2 > seq1 || seq2 == 20001, "Directory seqId must advance monotonically");
    }
}
