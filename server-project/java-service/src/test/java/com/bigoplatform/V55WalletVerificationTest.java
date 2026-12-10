package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V55.2 Regression Test Suite:
 * Strict Verification of 3-State Wallet Balances (VERIFIED_ZERO, VERIFIED_NONZERO, UNAVAILABLE)
 * Gating Wallet Authorization strictly behind authentic upstream wallet responses.
 */
public class V55WalletVerificationTest {

    // 1. Authenticated Zero: Wallet endpoint explicitly returned 0 diamonds/beans
    @Test
    public void test01_AuthenticatedZero() {
        AccountContext acc = new AccountContext(
            "acc_zero_test", "+961 55501234", "519501595", "519501595", "VerifiedUser", null,
            true, true, System.currentTimeMillis() + 86400000L, 0, 0, "CONNECTED",
            true,  // userCenterAuthenticated (Authoritative wallet service)
            true,  // javaContextRegistered
            true,  // lbsAuthenticated
            false, // linkdAuthenticated
            false, // lotteryDirectoryAuthorized
            false, // participationAuthorized
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );

        assertTrue(acc.isSessionValid());
        assertTrue(acc.isWalletAuthorized());
        assertEquals(Integer.valueOf(0), acc.getDiamonds());
        assertEquals(Integer.valueOf(0), acc.getBeans());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_ZERO, acc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_ZERO, acc.getBeanWalletState());

        Map<String, Object> map = acc.toMap();
        assertEquals(0, map.get("diamonds"));
        assertEquals(0, map.get("beans"));
        assertEquals(true, map.get("walletAuthorized"));
        assertEquals("VERIFIED_ZERO", map.get("diamondWalletState"));
        assertEquals("VERIFIED_ZERO", map.get("beanWalletState"));
    }

    // 2. Authenticated Non-Zero: Wallet endpoint returned positive balance
    @Test
    public void test02_AuthenticatedNonZero() {
        AccountContext acc = new AccountContext(
            "acc_nonzero_test", "+961 55501234", "519501595", "519501595", "VerifiedUser", null,
            true, true, System.currentTimeMillis() + 86400000L, 250, 1500, "CONNECTED",
            true,  // userCenterAuthenticated (Authoritative wallet service)
            true,  // javaContextRegistered
            true,  // lbsAuthenticated
            true,  // linkdAuthenticated
            true,  // lotteryDirectoryAuthorized
            false, // participationAuthorized
            AuthenticationState.LINKD_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );

        assertTrue(acc.isSessionValid());
        assertTrue(acc.isWalletAuthorized());
        assertEquals(Integer.valueOf(250), acc.getDiamonds());
        assertEquals(Integer.valueOf(1500), acc.getBeans());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_NONZERO, acc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_NONZERO, acc.getBeanWalletState());

        Map<String, Object> map = acc.toMap();
        assertEquals(250, map.get("diamonds"));
        assertEquals(1500, map.get("beans"));
        assertEquals("VERIFIED_NONZERO", map.get("diamondWalletState"));
        assertEquals("VERIFIED_NONZERO", map.get("beanWalletState"));
    }

    // 3. Missing Balance: Account authenticated with LBS only (no wallet endpoint response)
    @Test
    public void test03_MissingBalanceMustBeUnavailableNotZero() {
        AccountContext acc = new AccountContext(
            "local_acc_961_7279", "+961 55501234", "519501595", "519501595", "BigoUser_519501595", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, // userCenterAuthenticated (No authoritative wallet response)
            true,  // javaContextRegistered
            true,  // lbsAuthenticated
            false, // linkdAuthenticated (rCode 527)
            false, // lotteryDirectoryAuthorized
            false, // participationAuthorized
            AuthenticationState.LBS_AUTHENTICATED, "LBS accepted, Linkd 527", System.currentTimeMillis(), 200, 1L
        );

        assertTrue(acc.isLbsAuthenticated());
        assertFalse(acc.isLinkdAuthenticated());
        assertFalse(acc.isUserCenterAuthenticated());
        assertFalse(acc.isWalletAuthorized(), "Account without wallet service response must not be wallet authorized");

        assertNull(acc.getDiamonds(), "Diamonds must be null when unavailable, NEVER defaulted to zero");
        assertNull(acc.getBeans(), "Beans must be null when unavailable, NEVER defaulted to zero");
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getBeanWalletState());

        Map<String, Object> map = acc.toMap();
        assertNull(map.get("diamonds"));
        assertNull(map.get("beans"));
        assertEquals(false, map.get("walletAuthorized"));
        assertEquals("UNAVAILABLE", map.get("diamondWalletState"));
        assertEquals("UNAVAILABLE", map.get("beanWalletState"));
    }

    // 4. Expired Balance: Session expiration immediately invalidates wallet balance
    @Test
    public void test04_ExpiredSessionInvalidatesWallet() {
        AccountContext acc = new AccountContext(
            "acc_expired_test", "+961 55501234", "519501595", "519501595", "User", null,
            false, false, System.currentTimeMillis() - 10000L, 500, 200, "SESSION_EXPIRED",
            false, true, false, false, false, false,
            AuthenticationState.SESSION_EXPIRED, "Session expired", System.currentTimeMillis(), null, 1L
        );

        assertFalse(acc.isSessionValid());
        assertFalse(acc.isWalletAuthorized());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, acc.getBeanWalletState());
    }

    // 5. Unauthorized Wallet Access: LBS cannot bypass wallet authorization
    @Test
    public void test05_LbsOnlyCannotBypassWalletAuthorization() {
        AccountCoordinator coordinator = new AccountCoordinator(1);

        AccountContext lbsAccount = new AccountContext(
            "local_acc_961_7279", "+961 55501234", "519501595", "519501595", "BigoUser_519501595", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, // userCenterAuthenticated: false!
            true,
            true,  // lbsAuthenticated
            false, // linkdAuthenticated: false!
            false, false,
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );

        coordinator.registerAccount(lbsAccount);
        AccountContext retrieved = coordinator.getAccount("local_acc_961_7279");
        assertNotNull(retrieved);

        assertNull(retrieved.getDiamonds(), "Unauthenticated wallet service cannot set spendable diamonds");
        assertNull(retrieved.getBeans(), "Unauthenticated wallet service cannot set spendable beans");
        assertFalse(retrieved.isWalletAuthorized(), "LBS only must not be wallet authorized");
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, retrieved.getDiamondWalletState());
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, retrieved.getBeanWalletState());
    }

    // 6. Reconciliation Never Silently Migrates Unknown Wallet Values to Zero
    @Test
    public void test06_ReconciliationNeverSilentlyDefaultsToZero() {
        AccountCoordinator coordinator = new AccountCoordinator(1);

        AccountContext existing = new AccountContext(
            "acc_recon_test", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(existing);

        AccountContext incoming = new AccountContext(
            "acc_recon_test", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 2L
        );
        coordinator.registerAccount(incoming);

        AccountContext reconciled = coordinator.getAccount("acc_recon_test");
        assertNotNull(reconciled);
        assertNull(reconciled.getDiamonds(), "Reconciliation must preserve null, never migrating to zero");
        assertNull(reconciled.getBeans(), "Reconciliation must preserve null, never migrating to zero");
        assertEquals(AccountContext.WalletVerificationState.UNAVAILABLE, reconciled.getDiamondWalletState());
    }

    // 7. Distinction Between LBS_AUTHENTICATED, LINKD_AUTHENTICATED, and WALLET_AUTHORIZED
    @Test
    public void test07_DistinctLifecycleStates() {
        // LBS only
        AccountContext lbs = new AccountContext(
            "acc_lbs", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );
        assertTrue(lbs.isLbsAuthenticated());
        assertFalse(lbs.isLinkdAuthenticated());
        assertFalse(lbs.isWalletAuthorized());

        // LINKD only (without wallet response yet)
        AccountContext linkd = new AccountContext(
            "acc_linkd", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LINKD_AUTHENTICATED",
            false, true, true, true, true, false,
            AuthenticationState.LINKD_AUTHENTICATED, "Linkd OK", System.currentTimeMillis(), 200, 1L
        );
        assertTrue(linkd.isLbsAuthenticated());
        assertTrue(linkd.isLinkdAuthenticated());
        assertFalse(linkd.isWalletAuthorized()); // No wallet response yet

        // WALLET AUTHORIZED
        AccountContext wallet = new AccountContext(
            "acc_wallet", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, 0, 0, "CONNECTED",
            true, true, true, true, true, false,
            AuthenticationState.LINKD_AUTHENTICATED, "All OK", System.currentTimeMillis(), 200, 1L
        );
        assertTrue(wallet.isLbsAuthenticated());
        assertTrue(wallet.isLinkdAuthenticated());
        assertTrue(wallet.isWalletAuthorized());
        assertEquals(AccountContext.WalletVerificationState.VERIFIED_ZERO, wallet.getDiamondWalletState());
    }

    // 8. Condition 1 (Send Gift) blocks UNAVAILABLE wallet balances
    @Test
    public void test08_SendGiftBlocksUnavailableBalances() {
        LotteryService lotteryService = new LotteryService();
        RoomLotteryActMember giftLottery = new RoomLotteryActMember(
            "", 5001, "GiftHost", 7001L, 1, 1, 500 // condType 1: Send Gift, prizeNum: 500
        );
        LotteryService.VerifiedLotteryEvent event = new LotteryService.VerifiedLotteryEvent(giftLottery, "TEST", 60000L);

        AccountContext unverifiedWallet = new AccountContext(
            "acc_unverified_wallet", "+961 55501234", "519501595", "519501595", "User", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "CONNECTED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "Auth OK", System.currentTimeMillis(), 200, 1L
        );

        var eligibility = lotteryService.evaluateAccountEligibility(unverifiedWallet, event);
        assertEquals("REQUIREMENT_INCOMPLETE", eligibility.state);
        assertTrue(eligibility.reason.contains("UNAVAILABLE"), "Reason must clearly cite UNAVAILABLE diamonds");
        assertNull(eligibility.accountDiamonds, "accountDiamonds in result must be null");
    }

    // 9. Association with Correct Authenticated UID
    @Test
    public void test09_CorrectAuthenticatedUidAssociation() {
        AccountContext acc = new AccountContext(
            "local_acc_961_7279", "+961 555****234", "519501595", "519501595", "BigoUser_519501595", null,
            true, true, System.currentTimeMillis() + 86400000L, null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "LBS verified UID", System.currentTimeMillis(), 200, 1L
        );

        assertEquals("519501595", acc.getServerVerifiedBigoId());
        assertEquals("519501595", acc.getBigoId());
        assertTrue(acc.isIdentityVerified());
        Map<String, String> sources = acc.getAuthEvidenceSources();
        assertTrue(sources.get("lbsAuthenticated").contains("519501595"));
    }
}
