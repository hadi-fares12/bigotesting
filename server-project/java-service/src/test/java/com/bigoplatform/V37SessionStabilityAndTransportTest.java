package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.network.SocketLinkdTransport;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;

public class V37SessionStabilityAndTransportTest {

    @Test
    @DisplayName("Verify granular V37 lifecycle states and authorization semantics")
    public void testSessionStateSeparationAndNewLifecycleStates() {
        // 1. Verify new states exist in enum
        assertEquals(52, AuthenticationState.values().length);
        assertNotNull(AuthenticationState.valueOf("LINKD_NOT_ESTABLISHED"));
        assertNotNull(AuthenticationState.valueOf("LINKD_CONNECTING"));
        assertNotNull(AuthenticationState.valueOf("LINKD_CONNECTED"));
        assertNotNull(AuthenticationState.valueOf("LINKD_AUTHENTICATION_FAILED"));
        assertNotNull(AuthenticationState.valueOf("DIRECTORY_AUTHORIZATION_REQUIRED"));
        assertNotNull(AuthenticationState.valueOf("PARTICIPATION_NOT_AUTHORIZED"));
        assertNotNull(AuthenticationState.valueOf("PARTICIPATION_CONFIRMED"));

        // 2. Authorization semantics
        assertFalse(AuthenticationState.LINKD_NOT_ESTABLISHED.isAuthorized());
        assertFalse(AuthenticationState.LINKD_CONNECTING.isAuthorized());
        assertFalse(AuthenticationState.LINKD_CONNECTED.isAuthorized());
        assertFalse(AuthenticationState.LINKD_AUTHENTICATION_FAILED.isAuthorized());
        assertFalse(AuthenticationState.DIRECTORY_AUTHORIZATION_REQUIRED.isAuthorized());
        assertFalse(AuthenticationState.PARTICIPATION_NOT_AUTHORIZED.isAuthorized());

        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isAuthorized());
        assertTrue(AuthenticationState.LINKD_AUTHENTICATED.isAuthorized());
        assertTrue(AuthenticationState.DIRECTORY_AUTHORIZED.isAuthorized());
        assertTrue(AuthenticationState.PARTICIPATION_AUTHORIZED.isAuthorized());
        assertTrue(AuthenticationState.PARTICIPATION_CONFIRMED.isAuthorized());

        // 3. Network error classifications
        assertTrue(AuthenticationState.LINKD_AUTHENTICATION_FAILED.isNetworkError());
        assertTrue(AuthenticationState.LINKD_AUTHENTICATION_FAILED.isTerminalFailure());

        // 4. LBS vs Linkd separation on AccountContext
        AccountContext lbsAcc = new AccountContext(
                "acc_v37_lbs", "+961 555****234", "519501595", "519501595", "BigoUser_519501595", null,
                true, true, System.currentTimeMillis() + 86400000L, 0, 0, "LBS_AUTHENTICATED",
                false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        assertTrue(lbsAcc.isLbsAuthenticated());
        assertFalse(lbsAcc.isLinkdAuthenticated());
        assertFalse(lbsAcc.isLotteryDirectoryAuthorized());
        assertFalse(lbsAcc.isParticipationAuthorized());

        assertEquals("NOT_CONNECTED", lbsAcc.getLinkdGatewayStatus());
        assertEquals(4, lbsAcc.getAssignedGatewayCount());
        assertEquals("DIRECTORY_AUTHORIZATION_REQUIRED", lbsAcc.getDirectoryLifecycleStatus());
        assertEquals("NOT_AUTHORIZED", lbsAcc.getDrawParticipationStatus());

        Map<String, String> evidence = lbsAcc.getAuthEvidenceSources();
        assertTrue(evidence.get("lbsAuthenticated").contains("URI 512513 status 200, UID: 519501595"));
        assertEquals("UPSTREAM_LINKD_NOT_CONNECTED", evidence.get("linkdAuthenticated"));
        assertEquals("UPSTREAM_LINKD_AUTHORIZATION_REQUIRED", evidence.get("lotteryDirectoryAuthorized"));
        assertEquals("NOT_AUTHORIZED", evidence.get("participationAuthorized"));
    }

    @Test
    @DisplayName("Verify SocketLinkdTransport lifecycle, connect failure cleanup, and metrics")
    public void testSocketLinkdTransportLifecycleAndResourceCleanup() {
        SocketLinkdTransport transport = new SocketLinkdTransport();

        // 1. Initial state
        assertFalse(transport.isConnected());
        assertEquals("", transport.getRemoteAddress());
        assertEquals(0L, transport.getBytesSent());
        assertEquals(0L, transport.getBytesReceived());

        // 2. Read / Write on unconnected transport throws structured IOException
        assertThrows(IOException.class, () -> transport.write(new byte[]{1, 2, 3}));
        assertThrows(IOException.class, () -> transport.read(new byte[10], 0, 10));

        // 3. Connect to invalid local port (connect failure handled cleanly without leak)
        assertThrows(IOException.class, () -> transport.connect("127.0.0.1", 59999, 500));
        assertFalse(transport.isConnected());

        // 4. Cancellation & close are safe and idempotent
        transport.cancel();
        transport.close();
        assertFalse(transport.isConnected());
    }

    @Test
    @DisplayName("Verify deterministic mock local TCP server communication with SocketLinkdTransport")
    public void testDeterministicMockServerTransport() throws Exception {
        // Start local test server
        try (ServerSocket server = new ServerSocket(0)) {
            int port = server.getLocalPort();

            CountDownLatch serverReady = new CountDownLatch(1);
            ExecutorService exec = Executors.newSingleThreadExecutor();

            Future<Void> serverTask = exec.submit(() -> {
                serverReady.countDown();
                try (Socket clientSocket = server.accept()) {
                    InputStream in = clientSocket.getInputStream();
                    OutputStream out = clientSocket.getOutputStream();

                    byte[] buf = new byte[4];
                    int r = in.read(buf);
                    assertEquals(4, r);
                    assertEquals(0x42, buf[0]);
                    assertEquals(0x49, buf[1]);
                    assertEquals(0x47, buf[2]);
                    assertEquals(0x4F, buf[3]);

                    // Echo response back
                    out.write(new byte[]{0x4F, 0x4B, 0x21, 0x0A});
                    out.flush();
                }
                return null;
            });

            serverReady.await(2, TimeUnit.SECONDS);

            // Connect using SocketLinkdTransport
            SocketLinkdTransport transport = new SocketLinkdTransport();
            transport.connect("127.0.0.1", port, 2000);
            transport.setReadTimeout(2000);

            assertTrue(transport.isConnected());
            assertEquals("127.0.0.1:" + port, transport.getRemoteAddress());
            assertTrue(transport.getConnectedAtEpoch() > 0);

            // Transmit bytes
            byte[] payload = new byte[]{0x42, 0x49, 0x47, 0x4F};
            transport.write(payload);
            assertEquals(4, transport.getBytesSent());

            // Read response
            byte[] resp = new byte[4];
            int read = transport.read(resp, 0, 4);
            assertEquals(4, read);
            assertEquals(0x4F, resp[0]);
            assertEquals(0x4B, resp[1]);
            assertEquals(0x21, resp[2]);
            assertEquals(0x0A, resp[3]);
            assertEquals(4, transport.getBytesReceived());

            serverTask.get(2, TimeUnit.SECONDS);

            // Graceful close
            transport.close();
            assertFalse(transport.isConnected());
            exec.shutdown();
        }
    }

    @Test
    @DisplayName("Verify DirectoryLifecycleState transitions: empty confirmed vs available vs auth required")
    public void testDirectoryLifecycleStateTransitions() {
        LotteryService service = new LotteryService();

        // 1. Initial state is DIRECTORY_AUTHORIZATION_REQUIRED
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());
        assertFalse(service.hasUpstreamResponseReceived());
        assertNull(service.getUpstreamResCode());

        // 2. Ingest null -> DIRECTORY_REQUEST_FAILED
        service.ingestDirectoryResponse(null, "Test");
        assertEquals(DirectoryLifecycleState.DIRECTORY_REQUEST_FAILED, service.getDirectoryState());

        // 3. Ingest error resCode -> DIRECTORY_REQUEST_FAILED
        PCS_RoomLotteryGetActListRes errRes = new PCS_RoomLotteryGetActListRes();
        errRes.setResCode(500);
        service.ingestDirectoryResponse(errRes, "Test");
        assertEquals(DirectoryLifecycleState.DIRECTORY_REQUEST_FAILED, service.getDirectoryState());

        // 4. Ingest genuine empty response -> DIRECTORY_EMPTY_CONFIRMED
        PCS_RoomLotteryGetActListRes emptyRes = new PCS_RoomLotteryGetActListRes();
        emptyRes.setResCode(200);
        service.ingestDirectoryResponse(emptyRes, "PCS_RoomLotteryGetActListRes");
        assertEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
        assertTrue(service.hasUpstreamResponseReceived());
        assertEquals(Integer.valueOf(200), service.getUpstreamResCode());
        assertEquals(0, service.getActiveLotteries().size());

        // 5. Ingest response with genuine member -> DIRECTORY_AVAILABLE
        RoomLotteryActMember member = new RoomLotteryActMember("https://avatar", 112233, "TopAnchor", 99887766L, 4, 1, 10);
        PCS_RoomLotteryGetActListRes actRes = new PCS_RoomLotteryGetActListRes();
        actRes.setResCode(200);
        actRes.getActList().add(member);
        service.ingestDirectoryResponse(actRes, "PCS_RoomLotteryGetActListRes");
        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());
        assertEquals(1, service.getActiveLotteries().size());

        // 6. Reset upstream directory status
        service.resetUpstreamDirectoryStatus();
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());
        assertFalse(service.hasUpstreamResponseReceived());
        assertEquals(0, service.getActiveLotteries().size());
    }

    @Test
    @DisplayName("Verify LotteryStateMachine V37 participation workflow and prohibited jumps")
    public void testLotteryParticipationStateMachineV37() {
        // 1. Valid linear lifecycle progression
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.NOT_AUTHORIZED, LotteryStateMachine.State.ELIGIBILITY_CHECKING));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.ELIGIBILITY_CHECKING, LotteryStateMachine.State.ELIGIBILITY_VERIFIED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.ELIGIBILITY_VERIFIED, LotteryStateMachine.State.PARTICIPATION_NOT_REQUESTED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.PARTICIPATION_NOT_REQUESTED, LotteryStateMachine.State.PARTICIPATION_REQUESTED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.PARTICIPATION_REQUESTED, LotteryStateMachine.State.AWAITING_SERVER_CONFIRMATION));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.AWAITING_SERVER_CONFIRMATION, LotteryStateMachine.State.PARTICIPATION_CONFIRMED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.PARTICIPATION_CONFIRMED, LotteryStateMachine.State.WAITING_FOR_DRAW));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.WAITING_FOR_DRAW, LotteryStateMachine.State.RESULT_CONFIRMED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.RESULT_CONFIRMED, LotteryStateMachine.State.REWARD_VERIFIED));
        assertTrue(LotteryStateMachine.canTransition(LotteryStateMachine.State.REWARD_VERIFIED, LotteryStateMachine.State.WALLET_RECONCILED));

        // 2. Strict prohibited jumps
        assertFalse(LotteryStateMachine.canTransition(LotteryStateMachine.State.NOT_AUTHORIZED, LotteryStateMachine.State.PARTICIPATION_CONFIRMED),
                "Unauthenticated account cannot jump straight to PARTICIPATION_CONFIRMED");
        assertFalse(LotteryStateMachine.canTransition(LotteryStateMachine.State.PARTICIPATION_REQUESTED, LotteryStateMachine.State.WAITING_FOR_DRAW),
                "Cannot show WAITING_FOR_DRAW before server confirmation");
        assertFalse(LotteryStateMachine.canTransition(LotteryStateMachine.State.AWAITING_SERVER_CONFIRMATION, LotteryStateMachine.State.WALLET_RECONCILED),
                "Cannot reconcile wallet before draw result confirmation");
        assertFalse(LotteryStateMachine.canTransition(LotteryStateMachine.State.WALLET_RECONCILED, LotteryStateMachine.State.PARTICIPATION_REQUESTED),
                "Terminal state cannot restart without new task");
    }

    @Test
    @DisplayName("Verify multi-account concurrent isolation: one account failure does not affect others")
    public void testMultiAccountConcurrentIsolation() throws Exception {
        File tempFile = File.createTempFile("accounts_iso_test_", ".txt");
        tempFile.deleteOnExit();

        AccountCoordinator coordinator = new AccountCoordinator(5, tempFile);

        // Register 5 accounts
        for (int i = 1; i <= 5; i++) {
            AccountContext acc = new AccountContext(
                    "iso_acc_" + i, "+1 800****" + i, "BigoUser_" + i, "BigoUser_" + i, "Nick_" + i, null,
                    true, true, System.currentTimeMillis() + 86400000L, i * 10, i * 5, "CONNECTED",
                    true, true, false, false, false, false, AuthenticationState.AUTHENTICATED_WEB_ONLY
            );
            coordinator.registerAccount(acc);
        }

        assertEquals(5, coordinator.getAllAccounts().size());

        // Invalidate / remove account 1
        coordinator.removeAccount("iso_acc_1");
        assertNull(coordinator.getAccount("iso_acc_1"));

        // Verify accounts 2 through 5 remain perfectly intact
        for (int i = 2; i <= 5; i++) {
            AccountContext acc = coordinator.getAccount("iso_acc_" + i);
            assertNotNull(acc, "Account iso_acc_" + i + " must remain unaffected");
            assertTrue(acc.isAuthorized());
            assertEquals(i * 10, acc.getDiamonds());
            assertEquals(i * 5, acc.getBeans());
        }

        // Test concurrent account lookups
        ExecutorService exec = Executors.newFixedThreadPool(4);
        List<Future<Boolean>> futures = new ArrayList<>();
        for (int t = 0; t < 20; t++) {
            final int idx = (t % 4) + 2;
            futures.add(exec.submit(() -> {
                AccountContext a = coordinator.getAccount("iso_acc_" + idx);
                return a != null && a.getDiamonds() == idx * 10;
            }));
        }

        for (Future<Boolean> f : futures) {
            assertTrue(f.get(2, TimeUnit.SECONDS));
        }

        exec.shutdown();
    }

    @Test
    @DisplayName("Verify AccountContext toMap contract exposes all V37 fields with zero secret leakage")
    public void testAccountContextMapIntegrityAndRedaction() {
        AccountContext acc = new AccountContext(
                "acc_v37_full", "+961 555****234", "519501595", "519501595", "BigoNick", "https://avatar.png",
                true, true, 1799999999000L, 250, 708, "LBS_AUTHENTICATED",
                false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        Map<String, Object> map = acc.toMap();

        assertEquals("acc_v37_full", map.get("accountId"));
        assertEquals("519501595", map.get("bigoId"));
        assertEquals("BigoNick", map.get("displayName"));
        assertEquals(250, map.get("diamonds"));
        assertEquals(708, map.get("beans"));
        assertEquals("LBS_AUTHENTICATED", map.get("authState"));
        assertTrue((Boolean) map.get("lbsAuthenticated"));
        assertFalse((Boolean) map.get("linkdAuthenticated"));

        // V37 Granular Lifecycle Fields
        assertEquals("NOT_CONNECTED", map.get("linkdGatewayStatus"));
        assertEquals(4, map.get("assignedGatewayCount"));
        assertEquals("DIRECTORY_AUTHORIZATION_REQUIRED", map.get("directoryLifecycleStatus"));
        assertEquals("NOT_AUTHORIZED", map.get("drawParticipationStatus"));

        // Sensitive secret non-leakage verification
        assertFalse(map.containsKey("password"), "Password must never be in map");
        assertFalse(map.containsKey("secret"), "Secret must never be in map");
        assertFalse(map.containsKey("masterKey"), "MasterKey must never be in map");
        assertFalse(map.containsKey("token"), "Raw tokens must never be in map");
    }
}
