package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.WatchedRoom;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.nio.file.Files;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V56 — Real Account Profile & Fan Lottery Verification Test Suite (Java 21).
 * Tests all 15 operational requirements:
 * 1. Profile identity consistency (UID, BIGO ID, authentic nickname, avatar, country, level)
 * 2. Multi-account isolation
 * 3. Public versus authenticated profile data separation
 * 4. Wallet and studio metric separation
 * 5. Verified versus unknown balances (3-state)
 * 6. Lottery event source provenance tracking
 * 7. Event decoding (PCS_RoomLotteryGetActListRes, RoomLotteryActMember)
 * 8. Known-room verification and diagnostic reporting (64-bit room ID, broadcaster UID, etc.)
 * 9. Node.js-to-Java event delivery
 * 10. React display consistency
 * 11. Fixture isolation (zero fabrication for unverified discovered candidate rooms)
 * 12. Session expiration invalidates wallet and blocks participation
 * 13. Restart persistence preserves profile data
 * 14. External authorization error propagation (Linkd rCode 527)
 * 15. Accurate integration-status reporting
 */
public class V56AccountProfileAndLotteryTest {

    // 1. Profile identity consistency
    @Test
    public void test01_ProfileIdentityConsistency() {
        AccountContext acc = new AccountContext(
            "local_acc_961_7279",
            "+961 55501234",
            "519501595",
            "519501595",
            "Infinity😎😎",
            "https://esx.bigo.sg/live/3s4/10iy0j.jpg",
            true, true, System.currentTimeMillis() + 86400000L,
            null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED
        );

        assertEquals("519501595", acc.getBigoId());
        assertEquals("Infinity😎😎", acc.getNickname());
        assertEquals("Infinity😎😎", acc.getDisplayName());
        assertEquals("https://esx.bigo.sg/live/3s4/10iy0j.jpg", acc.getAvatarUrl());
        assertEquals("LB", acc.getCountry());
        assertEquals(1, acc.getAccountLevel());
        assertTrue(acc.isIdentityVerified());
        assertTrue(acc.isLbsAuthenticated());
        assertFalse(acc.isLinkdAuthenticated());

        Map<String, Object> map = acc.toMap();
        assertEquals("519501595", map.get("bigoId"));
        assertEquals("Infinity😎😎", map.get("displayName"));
        assertEquals("LB", map.get("country"));
        assertEquals(1, map.get("accountLevel"));
        assertNotNull(map.get("profileUpdatedAt"));
    }

    // 2. Multi-account isolation
    @Test
    public void test02_MultiAccountIsolation() {
        AccountContext acc1 = new AccountContext(
            "acc_iso_1", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 3600000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        AccountContext acc2 = new AccountContext(
            "acc_iso_2", "+1 5551234567", "600100200", "600100200", "SecondUser", null,
            true, true, System.currentTimeMillis() + 3600000L, 50, 100, "CONNECTED",
            true, true, true, true, true, true, AuthenticationState.LINKD_AUTHENTICATED
        );

        AccountCoordinator coordinator = new AccountCoordinator(5);
        coordinator.registerAccount(acc1);
        coordinator.registerAccount(acc2);

        AccountContext retrieved1 = coordinator.getAccount("acc_iso_1");
        AccountContext retrieved2 = coordinator.getAccount("acc_iso_2");

        assertNotNull(retrieved1);
        assertNotNull(retrieved2);
        assertEquals("519501595", retrieved1.getBigoId());
        assertEquals("600100200", retrieved2.getBigoId());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, retrieved1.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_NONZERO, retrieved2.getDiamondWalletState());
        assertFalse(retrieved1.isLinkdAuthenticated());
        assertTrue(retrieved2.isLinkdAuthenticated());
    }

    // 3. Public versus authenticated profile data separation
    @Test
    public void test03_PublicVersusAuthenticatedProfileData() {
        AccountContext acc = new AccountContext(
            "acc_profile_sep", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        // Account has authentic profile identity
        assertTrue(acc.isIdentityVerified());
        assertEquals("Infinity😎😎", acc.getNickname());

        // But spendable wallet is NOT authorized without authoritative wallet response
        assertFalse(acc.isWalletAuthorized());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getBeanWalletState());
    }

    // 4. Wallet and studio metric separation
    @Test
    public void test04_WalletAndStudioMetricSeparation() {
        AccountCoordinator coordinator = new AccountCoordinator(5);
        AccountContext acc = new AccountContext(
            "acc_studio_sep", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );
        coordinator.registerAccount(acc);

        AccountContext retrieved = coordinator.getAccount("acc_studio_sep");
        assertNotNull(retrieved);
        assertFalse(retrieved.isWalletAuthorized(), "Spendable wallet must remain unauthorized without authentic wallet session");
        assertNull(retrieved.getDiamonds(), "Recharge Diamonds must remain null");
        assertNull(retrieved.getBeans(), "Viewer Beans must remain null");
    }

    // 5. Verified versus unknown balances (3-state)
    @Test
    public void test05_VerifiedVersusUnknownBalances() {
        // State A: Verified Zero
        AccountContext accZero = new AccountContext(
            "acc_zero", "+1 100", "100", "100", "U1", null,
            true, true, System.currentTimeMillis() + 3600000L, 0, 0, "CONNECTED",
            true, true, true, true, false, false, AuthenticationState.LINKD_AUTHENTICATED
        );
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_ZERO, accZero.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_ZERO, accZero.getBeanWalletState());

        // State B: Verified Non-Zero
        AccountContext accNonZero = new AccountContext(
            "acc_nonzero", "+1 200", "200", "200", "U2", null,
            true, true, System.currentTimeMillis() + 3600000L, 100, 500, "CONNECTED",
            true, true, true, true, false, false, AuthenticationState.LINKD_AUTHENTICATED
        );
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_NONZERO, accNonZero.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_NONZERO, accNonZero.getBeanWalletState());

        // State C: Unavailable (Missing / Unverified)
        AccountContext accUnavail = new AccountContext(
            "acc_unavail", "+1 300", "300", "300", "U3", null,
            true, true, System.currentTimeMillis() + 3600000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, accUnavail.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, accUnavail.getBeanWalletState());
        assertNull(accUnavail.getDiamonds());
        assertNull(accUnavail.getBeans());
    }

    // 6. Lottery event source provenance tracking
    @Test
    public void test06_LotteryEventSourceProvenance() {
        WatchedRoom room = new WatchedRoom("6342996348426003108", "519501595", "InfinityBroadcaster", "V56 Audit");
        Map<String, Object> map = room.toMap();

        assertNotNull(map.get("sourceProvenance"));
        String provenance = (String) map.get("sourceProvenance");
        assertTrue(provenance.contains("WebSocket stream"));
        assertTrue(provenance.contains("Mobile Linkd Gateway"));
    }

    // 7. Event decoding integrity
    @Test
    public void test07_EventDecodingIntegrity() {
        long largeRoomId = 6342996348426003108L;
        RoomLotteryActMember original = new RoomLotteryActMember(
            "https://img.bigo.tv/icon.jpg",
            519501595,
            "StreamerInfinity",
            largeRoomId,
            1, // Text comment condition
            1, // Diamonds
            1000
        );

        YYBufferWriter writer = new YYBufferWriter();
        original.marshall(writer);
        byte[] bytes = writer.toByteArray();
        assertNotNull(bytes);
        assertTrue(bytes.length > 0);

        YYBufferReader reader = new YYBufferReader(bytes);
        RoomLotteryActMember decoded = RoomLotteryActMember.unmarshall(reader);

        assertNotNull(decoded);
        assertEquals(original.getAnchorIcon(), decoded.getAnchorIcon());
        assertEquals(original.getAnchorUid(), decoded.getAnchorUid());
        assertEquals(original.getAnchorName(), decoded.getAnchorName());
        assertEquals(largeRoomId, decoded.getRoomId());
        assertEquals(original.getCond(), decoded.getCond());
        assertEquals(original.getPrizeType(), decoded.getPrizeType());
        assertEquals(original.getPrizeNum(), decoded.getPrizeNum());
    }

    // 8. Known-room verification and diagnostic reporting (64-bit room ID)
    @Test
    public void test08_KnownRoomVerificationAndDiagnostics() {
        WatchedRoom room = new WatchedRoom("6342996348426003108", "519501595", "InfinityBroadcaster", "V56 Diagnostics");
        assertEquals("6342996348426003108", room.getRoomId());
        assertEquals("519501595", room.getBroadcasterId());

        room.setPacketsReceived(250);
        room.setLotteryNotificationsReceived(2);
        room.setParsingErrors(0);
        room.setVerificationResult("MATCHED_VERIFIED_EVENT");

        Map<String, Object> map = room.toMap();
        assertEquals("6342996348426003108", map.get("roomId"));
        assertEquals("519501595", map.get("anchorUid"));
        assertEquals(250, map.get("packetsReceived"));
        assertEquals(2, map.get("lotteryNotificationsReceived"));
        assertEquals(0, map.get("parsingErrors"));
        assertEquals("MATCHED_VERIFIED_EVENT", map.get("verificationResult"));
    }

    // 9. Node.js-to-Java event delivery
    @Test
    public void test09_NodeJsToJavaEventDelivery() {
        LotteryService service = new LotteryService();
        WatchedRoom room = new WatchedRoom("6342996348426003108", "519501595", "BroadcasterNode", "Node Integration");
        service.addWatchlistRoom(room);

        // Update diagnostics as Node would push via HTTP API
        service.updateWatchedRoomDiagnostics("6342996348426003108", 45, 0, 0, "Connected upstream", "NO_ACTIVE_LOTTERY");

        WatchedRoom updated = service.getWatchedRoom("6342996348426003108");
        assertNotNull(updated);
        assertEquals(45, updated.getPacketsReceived());
        assertEquals("NO_ACTIVE_LOTTERY", updated.getVerificationResult());
    }

    // 10. React display consistency
    @Test
    public void test10_ReactDisplayConsistency() {
        AccountContext acc = new AccountContext(
            "local_acc_961_7279", "+961 55501234", "519501595", "519501595", "Infinity😎😎",
            "https://esx.bigo.sg/live/3s4/10iy0j.jpg",
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        Map<String, Object> reactContract = acc.toMap();
        assertEquals("Infinity😎😎", reactContract.get("displayName"));
        assertEquals("Infinity😎😎", reactContract.get("serverVerifiedNickname"));
        assertEquals("519501595", reactContract.get("bigoId"));
        assertEquals("519501595", reactContract.get("serverVerifiedBigoId"));
        assertEquals("LB", reactContract.get("country"));
        assertEquals(1, reactContract.get("accountLevel"));
        assertNull(reactContract.get("diamonds"));
        assertNull(reactContract.get("beans"));
        assertEquals("UNAVAILABLE", reactContract.get("diamondWalletState"));
        assertEquals("UNAVAILABLE", reactContract.get("beanWalletState"));
    }

    // 11. Fixture isolation (zero fabrication for unverified candidate rooms)
    @Test
    public void test11_ZeroLotteryFabricationFromVideoCandidateRooms() {
        LotteryService service = new LotteryService();
        // Candidate rooms discovered from vedioList/11 are registered as watched streams
        WatchedRoom room1 = new WatchedRoom("1001", "2001", "Candidate1", "Discovered Stream");
        WatchedRoom room2 = new WatchedRoom("1002", "2002", "Candidate2", "Discovered Stream");
        service.addWatchlistRoom(room1);
        service.addWatchlistRoom(room2);

        // Before any genuine lottery packet arrives, active live lotteries MUST be 0
        assertEquals(0, service.getActiveLotteries().size(), "Zero fake lotteries allowed before authentic packet");
    }

    // 12. Session expiration invalidates wallet and blocks participation
    @Test
    public void test12_SessionExpirationInvalidatesWalletAndBlocksParticipation() {
        long expiredTime = System.currentTimeMillis() - 10000L; // Expired 10s ago

        AccountContext expiredAcc = new AccountContext(
            "acc_expired_v56", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, false, expiredTime, 50, 100, "SESSION_EXPIRED",
            false, true, false, false, false, false, AuthenticationState.SESSION_EXPIRED
        );

        assertFalse(expiredAcc.isSessionValid());
        assertFalse(expiredAcc.isWalletAuthorized());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, expiredAcc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, expiredAcc.getBeanWalletState());
    }

    // 13. Restart persistence preserves profile data
    @Test
    public void test13_RestartPersistencePreservesProfileData() throws Exception {
        File tempFile = Files.createTempFile("v56_acc_persist_", ".txt").toFile();
        tempFile.deleteOnExit();

        // Write authentic profile record using pipe-delimited schema
        // fields: localAccountId|phone|claimedBigoId|serverVerifiedBigoId|nickname|avatar|isAuthorized|isSessionValid|expiresAt|diamonds|beans|status|userCenterAuth|javaReg|mobileAuth|lotDirAuth|partAuth|authState|lbsAuth|linkdAuth
        String line = "local_acc_961_7279|+961 55501234|519501595|519501595|Infinity😎😎|https://esx.bigo.sg/live/3s4/10iy0j.jpg|true|true|9999999999999|null|null|LBS_AUTHENTICATED|true|true|true|false|false|LBS_AUTHENTICATED|true|false";
        Files.write(tempFile.toPath(), List.of(line));

        AccountCoordinator coordinator = new AccountCoordinator(5, tempFile);
        AccountContext loaded = coordinator.getAccount("local_acc_961_7279");

        assertNotNull(loaded);
        assertEquals("519501595", loaded.getBigoId());
        assertEquals("Infinity😎😎", loaded.getDisplayName());
        assertEquals("LB", loaded.getCountry());
        assertEquals(1, loaded.getAccountLevel());
        assertNull(loaded.getDiamonds());
        assertNull(loaded.getBeans());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, loaded.getDiamondWalletState());
    }

    // 14. External authorization error propagation (Linkd rCode 527)
    @Test
    public void test14_ExternalAuthorizationErrorPropagation() {
        AccountContext acc = new AccountContext(
            "acc_linkd_fail", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LINKD_AUTHENTICATION_FAILED",
            false, true, true, false, false, false,
            AuthenticationState.LINKD_AUTHENTICATION_FAILED
        );

        assertTrue(acc.isLbsAuthenticated(), "LBS authentication was accepted");
        assertFalse(acc.isLinkdAuthenticated(), "Linkd authentication must be rejected");
        assertEquals("LINKD_AUTHENTICATION_FAILED", acc.getConnectionStatus());
        assertFalse(acc.isParticipationAuthorized(), "Room participation must remain blocked on Linkd failure");
    }

    // 15. Accurate integration-status reporting
    @Test
    public void test15_AccurateIntegrationStatusReporting() {
        AccountContext acc = new AccountContext(
            "acc_status_rep", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        // Verification: Status strictly reports LBS_AUTHENTICATED, never pretending LINKD_AUTHENTICATED
        assertEquals("LBS_AUTHENTICATED", acc.getConnectionStatus());
        assertFalse(acc.isLinkdAuthenticated());
        assertFalse(acc.isWalletAuthorized());
        assertEquals("LBS_AUTHENTICATED", acc.toMap().get("connectionStatus"));
    }
}
