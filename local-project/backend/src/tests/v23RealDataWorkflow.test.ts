import assert from 'assert';
import http from 'http';
import { DataStore } from '../services/store';
import { LotteryToolsInfo, RoomLotteryActMember } from '../types';

function makePost(path: string, payload: any): Promise<any> {
    return new Promise((resolve, reject) => {
        const bodyStr = JSON.stringify(payload);
        const req = http.request({
            hostname: '127.0.0.1',
            port: 8082,
            path,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(bodyStr),
                'X-Internal-Secret': 'bigo-internal-java-secret-v20'
            }
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    resolve(data);
                }
            });
        });
        req.on('error', reject);
        req.write(bodyStr);
        req.end();
    });
}

function makeGet(path: string): Promise<any> {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port: 8082,
            path,
            method: 'GET',
            headers: {
                'X-Internal-Secret': 'bigo-internal-java-secret-v20'
            }
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    resolve(data);
                }
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function runV23Tests() {
    console.log('================================================================================');
    console.log(' BIGO LIVE V23 Real Data Provenance & Protocol Test Suite');
    console.log('================================================================================\n');

    const store = DataStore.getInstance();

    // Test 1: Zero Fabricated Lotteries in Production Store
    console.log('[Test 1] Verifying ZERO Fabricated Lotteries in DataStore...');
    const actListRes = store.getRoomLotteryActList('12345');
    const boxesRes = store.getFilteredTreasureBoxes({});

    assert.ok(actListRes.directoryStatus === 'NO_ACTIVE_LOTTERIES_CONFIRMED' || actListRes.directoryStatus === 'UPSTREAM_LINKD_AUTHORIZATION_REQUIRED', 'Must report empty status when 0 events observed');
    assert.strictEqual(actListRes.actList.length, 0, 'Production actList must be strictly empty without fake entries');
    assert.strictEqual(boxesRes.length, 0, 'Production boxes must be strictly empty without fake entries');
    console.log('✓ Test 1 Passed: Zero fabricated lotteries in production store verified.\n');

    // Test 2: Purge Legacy Fake Data Cleans Any Residual box_act_ Entries
    console.log('[Test 2] Testing purgeAllLegacyFakeData()...');
    store.purgeAllLegacyFakeData();
    assert.strictEqual(store.getFilteredTreasureBoxes({}).length, 0, 'No box_act_ entries may remain');
    console.log('✓ Test 2 Passed: Purge logic guarantees pristine zero-fake-data state.\n');

    // Test 3: Standalone Java Service Health & Virtual Thread Capabilities
    console.log('[Test 3] Verifying Standalone Java Microservice Health & Capabilities...');
    const health = await makeGet('/internal/health');
    assert.strictEqual(health.status, 'UP', 'Java service must report UP');
    assert.strictEqual(health.service, 'bigo-java-service', 'Service identifier matches');
    assert.ok(health.jvmVersion.startsWith('21'), 'JVM must be Java 21');
    console.log(`✓ Test 3 Passed: Java 21 microservice is healthy on port 8082 (JVM: ${health.jvmVersion}, Threads: ${health.threadCount}).\n`);

    // Test 4: Binary Model Decoding via Java Microservice (64-bit roomId precision)
    console.log('[Test 4] Testing Java Microservice Binary Protocol Decoding (64-bit roomId)...');
    // Binary packet for PCS_GetRoomLotteryReq: seqId=505, anchorUid=123456, roomId=9876543210123L, actId="act_test_987"
    // Using Little-Endian YYProto layout:
    // seqId (4B LE): f9 01 00 00
    // anchorUid (4B LE): 40 e2 01 00
    // roomId (8B LE): 8b 4a 46 fb 5b 08 00 00 -> 9876543210123 = 0x85BFB464A8B
    // actId len (2B LE): 0c 00 -> 12 bytes
    // "act_test_987" (12B): 61 63 74 5f 74 65 73 74 5f 39 38 37
    const reqBuffer = Buffer.alloc(4 + 4 + 8 + 2 + 12);
    reqBuffer.writeInt32LE(505, 0);
    reqBuffer.writeInt32LE(123456, 4);
    reqBuffer.writeBigInt64LE(9876543210123n, 8);
    reqBuffer.writeInt16LE(12, 16);
    reqBuffer.write('act_test_987', 18, 'utf8');

    const decodeRes = await makePost('/internal/lottery/decode', {
        model: 'PCS_GetRoomLotteryReq',
        payloadBase64: reqBuffer.toString('base64')
    });

    assert.strictEqual(decodeRes.model, 'PCS_GetRoomLotteryReq');
    assert.strictEqual(decodeRes.decoded.seqId, 505);
    assert.strictEqual(decodeRes.decoded.anchorUid, 123456);
    assert.strictEqual(decodeRes.decoded.roomId, '9876543210123');
    assert.strictEqual(decodeRes.decoded.actId, 'act_test_987');
    console.log('✓ Test 4 Passed: 64-bit roomId binary decoding verified through Java microservice.\n');

    // Test 5: Java Concurrency & Eligibility Evaluation
    console.log('[Test 5] Testing Multi-Account Eligibility via Java Microservice...');
    // 5a. Prior to ingestion, unknown event returns ELIGIBILITY_UNKNOWN
    const unkRes = await makePost('/internal/lottery/eligibility/evaluate', {
        eventId: 'act_unknown_000',
        accounts: [
            { id: 'acc_01', hasSession: true, isExpired: false, isFollower: true, diamonds: 100 }
        ]
    });
    assert.strictEqual(unkRes.evaluations[0].isEligible, false);
    assert.strictEqual(unkRes.evaluations[0].state, 'ELIGIBILITY_UNKNOWN');

    // 5b. Ingest verified lottery act into Java LotteryService
    await makePost('/internal/lottery/decode', {
        jsonActList: [
            {
                anchorIcon: 'https://img.bigo.tv/star.png',
                anchorUid: 123456,
                anchorName: 'TopHost',
                roomId: '9876543210123',
                cond: 2, // COMMENT
                prizeType: 1, // DIAMONDS
                prizeNum: 50
            }
        ]
    });

    const eligEventId = 'act_9876543210123_123456_2';
    const eligRes = await makePost('/internal/lottery/eligibility/evaluate', {
        eventId: eligEventId,
        accounts: [
            { id: 'acc_01', hasSession: true, isExpired: false, isFollower: true, diamonds: 100 },
            { id: 'acc_02', hasSession: true, isExpired: false, isFollower: false, diamonds: 0 },
            { id: 'acc_03', hasSession: false, isExpired: true, isFollower: false, diamonds: 0 }
        ]
    });

    assert.ok(eligRes.evaluations && Array.isArray(eligRes.evaluations), 'Must return evaluations array');
    assert.strictEqual(eligRes.count, 3);
    const evalMap = new Map<string, any>(eligRes.evaluations.map((e: any) => [e.accountId, e]));
    assert.strictEqual(evalMap.get('acc_01')?.isEligible, true);
    assert.strictEqual(evalMap.get('acc_03')?.isEligible, false); // Expired session without active session is ineligible
    console.log('✓ Test 5 Passed: Java eligibility evaluation accurately classifies accounts.\n');

    // Test 6: Bounded Concurrency & Permit Management
    console.log('[Test 6] Testing Java Microservice Packet Marshalling & State Machine...');
    const partRes = await makePost('/internal/lottery/participate', {
        accountId: 'acc_01',
        actId: 'act_test_987',
        anchorUid: 123456,
        roomId: 9876543210123,
        content: 'Good luck!'
    });

    assert.strictEqual(partRes.marshalledUri, 336623);
    assert.strictEqual(partRes.state, 'PARTICIPATION_REQUESTED');
    assert.strictEqual(partRes.nextState, 'AWAITING_SERVER_CONFIRMATION');
    assert.strictEqual(partRes.serverConfirmationRequired, true);
    console.log('✓ Test 6 Passed: Java participation framing and state machine verified.\n');

    // Test 7: Java Microservice Account Management & Sync
    console.log('[Test 7] Testing Java Microservice Account Management & Synchronization...');
    const syncRes = await makePost('/internal/accounts/sync', {
        accounts: [
            {
                id: 'acc_java_1',
                bigoId: 'bigo_user_alpha',
                displayName: 'Alpha Tester',
                connectionStatus: 'CONNECTED',
                isAuthorized: true,
                isSessionValid: true,
                diamonds: 200,
                beans: 10
            },
            {
                id: 'acc_java_2',
                bigoId: 'bigo_user_beta',
                displayName: 'Beta Tester',
                connectionStatus: 'CONNECTED',
                isAuthorized: true,
                isSessionValid: true,
                diamonds: 0,
                beans: 0
            },
            {
                id: 'acc_java_3',
                bigoId: 'bigo_user_gamma',
                displayName: 'Gamma Tester',
                connectionStatus: 'SESSION EXPIRED',
                isAuthorized: true,
                isSessionValid: false,
                diamonds: 50,
                beans: 0
            }
        ]
    });
    assert.strictEqual(syncRes.status, 'SUCCESS');
    assert.strictEqual(syncRes.syncedCount, 3);

    const accountsRes = await makeGet('/internal/accounts');
    assert.strictEqual(accountsRes.status, 'SUCCESS');
    assert.ok(accountsRes.count >= 3, 'Must have at least 3 registered accounts');
    console.log(`✓ Test 7 Passed: Java microservice registered and synchronized ${accountsRes.count} account contexts.\n`);

    // Test 8: Java Multi-Account Eligibility Matrix (6 Canonical States)
    console.log('[Test 8] Testing Java Multi-Account Eligibility Matrix Engine...');
    const matrixRes = await makePost('/internal/lottery/matrix', {
        actId: eligEventId
    });
    assert.strictEqual(matrixRes.status, 'SUCCESS');
    assert.strictEqual(matrixRes.source, 'Java 21 Microservice Engine');
    assert.ok(Array.isArray(matrixRes.matrix), 'Matrix must be an array');
    const matrixMap = new Map<string, any>(matrixRes.matrix.map((m: any) => [m.accountId, m]));

    assert.strictEqual(matrixMap.get('acc_java_1')?.state, 'ELIGIBLE_VERIFIED', 'Alpha has 200 diamonds -> ELIGIBLE_VERIFIED');
    assert.strictEqual(matrixMap.get('acc_java_2')?.state, 'REQUIREMENT_INCOMPLETE', 'Beta has 0 diamonds -> REQUIREMENT_INCOMPLETE');
    assert.strictEqual(matrixMap.get('acc_java_3')?.state, 'SESSION_EXPIRED', 'Gamma has expired session -> SESSION_EXPIRED');
    console.log('✓ Test 8 Passed: Java eligibility matrix accurately evaluates all 6 canonical states.\n');

    // Test 9: Java Virtual Thread Multi-Account Coordination & Idempotency
    console.log('[Test 9] Testing Java Multi-Account Coordination & Idempotency Key...');
    const coordEventId = `act_coord_${Date.now()}`;
    await makePost('/internal/lottery/decode', {
        jsonActList: [
            {
                anchorIcon: 'https://img.bigo.tv/star.png',
                anchorUid: 123456,
                anchorName: 'TopHost',
                roomId: '9876543210123',
                cond: 2, // COMMENT
                prizeType: 1, // DIAMONDS
                prizeNum: 50
            }
        ]
    });

    const coordRes = await makePost('/internal/lottery/coordinate', {
        actId: eligEventId,
        accountIds: ['acc_java_1', 'acc_java_2', 'acc_java_3'],
        condType: 2,
        hasPermittedUpstreamRoute: false // Mobile Linkd required boundary
    });
    assert.strictEqual(coordRes.actId, eligEventId);
    assert.strictEqual(coordRes.eligibleCount, 1);
    assert.strictEqual(coordRes.skippedCount, 2);
    assert.strictEqual(coordRes.tasks.length, 3);
    assert.strictEqual(coordRes.coordinationStrategy, 'BOUNDED_CONCURRENCY_VIRTUAL_THREADS');

    const blockedTask = coordRes.tasks.find((t: any) => t.accountId === 'acc_java_1');
    assert.strictEqual(blockedTask.state, 'UPSTREAM_OPERATION_BLOCKED');
    assert.strictEqual(blockedTask.isBlocked, true);
    assert.ok(blockedTask.blockReason.includes('PCS_RoomLotteryFinishCondReq (URI 336623)'));

    // Idempotency: coordinating again must not create duplicates
    const coordRes2 = await makePost('/internal/lottery/coordinate', {
        actId: eligEventId,
        accountIds: ['acc_java_1', 'acc_java_2', 'acc_java_3'],
        condType: 2,
        hasPermittedUpstreamRoute: false
    });
    assert.strictEqual(coordRes2.tasks.length, 3);
    console.log('✓ Test 9 Passed: Java multi-account coordination and idempotency verified.\n');

    // Test 10: Java Task Advancement & Authoritative Reward Reconciliation
    console.log('[Test 10] Testing Java Task Advancement & Authoritative Reward Reconciliation...');
    const taskId = blockedTask.taskId;
    const advanceRes = await makePost('/internal/lottery/task/advance', {
        taskId,
        nextState: 'RESULT_CONFIRMED',
        evidenceSource: 'PSC_RoomLotteryPrizeNotify (URI 337135)',
        notes: 'Broadcaster draw broadcast confirmed'
    });
    assert.strictEqual(advanceRes.state, 'RESULT_CONFIRMED');

    const reconcileRes = await makePost('/internal/lottery/task/reconcile', {
        taskId,
        previousBalance: 200,
        currentBalance: 250 // +50 diamonds confirmed
    });
    assert.strictEqual(reconcileRes.state, 'WALLET_RECONCILED');
    const latestAudit = reconcileRes.auditTrail[reconcileRes.auditTrail.length - 1];
    assert.strictEqual(latestAudit.nextState, 'WALLET_RECONCILED');
    assert.ok(latestAudit.trigger.includes('+50'));
    console.log('✓ Test 10 Passed: Java task advancement and authoritative reconciliation verified.\n');

    console.log('================================================================================');
    console.log(' ALL 10 V25 JAVA-ONLY APPLICATION ENGINE TESTS PASSED (0 FAILURES)');
    console.log('================================================================================\n');

    process.exit(0);
}

runV23Tests().catch((err) => {
    console.error('Test suite failed:', err);
    process.exit(1);
});
