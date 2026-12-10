package com.bigoplatform.accounts;

import com.bigoplatform.network.LinkdTransport;
import com.bigoplatform.network.LinkdTransportFactory;
import com.bigoplatform.network.SocketLinkdTransportFactory;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import com.bigoplatform.security.UnidbgBridgeClient;
import com.bigoplatform.security.BigoAntiTamperService;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Mobile Linkd and LBS Network Client for BIGO LIVE.
 * Implements direct protocol communication against BIGO's edge servers.
 * Connects to official LBS gateway IPs:
 * - 164.90.64.227:80
 * - 164.90.67.58:80
 * - 128.14.88.122:80
 *
 * Strict Error Classification:
 * - CONNECTION_TIMEOUT: TCP connection deadline exceeded
 * - CONNECTION_FAILED: TCP connect error (refused/network unreachable)
 * - REMOTE_CONNECTION_CLOSED: Peer closed socket prematurely
 * - RESPONSE_TIMEOUT: Socket read timeout waiting for upstream response
 * - INVALID_RESPONSE: Malformed header/body or unrecognized URI
 * - SERVER_REJECTED: Authoritative non-200 error code from server
 * - VERIFICATION_REQUIRED: Server requested SMS/CAPTCHA challenge
 * - AUTHENTICATED_MOBILE: Server returned authoritative 200/0 with UID
 */
public class MobileLinkdClient {
    private static final Logger logger = Logger.getLogger(MobileLinkdClient.class.getName());

    public static final String DEFAULT_APP_ID = "a1d1e98f-9661-4dac-ba0e-6ddf408649f8";
    public static final String DEFAULT_APP_SECRET = "REDACTED_CONFIGURE_AUTHORIZED_VALUE";
    public static final int URI_PCS_GET_SALT = 260609;
    public static final int URI_PCS_GET_SALT_RES = 260865;
    public static final int URI_PCS_LOGIN_LBS = 512257;
    public static final int URI_PCS_LOGIN_LBS_RES = 512513;

    private static final List<String> LBS_SERVERS = Arrays.asList(
            "169.136.94.251",
            "164.90.67.58",
            "128.14.88.122",
            "164.90.64.227",
            "202.168.102.122",
            "23.236.121.250"
    );
    private static final List<Integer> LBS_PORTS = Arrays.asList(15061, 14061);
    public static final int LBS_PORT = 14061;
    private static final int CONNECT_TIMEOUT_MS = 2500;
    private static final int READ_TIMEOUT_MS = 6000;
    private static final java.util.concurrent.atomic.AtomicInteger DIRECTORY_SEQ_GEN =
            new java.util.concurrent.atomic.AtomicInteger(20001);

    static int nextDirectorySeqId() {
        int v = DIRECTORY_SEQ_GEN.getAndIncrement();
        if (v >= 29999) {
            DIRECTORY_SEQ_GEN.compareAndSet(v + 1, 20001);
        }
        return v;
    }

    private final UnidbgBridgeClient unidbgClient;
    private final LinkdTransportFactory transportFactory;

    public MobileLinkdClient(UnidbgBridgeClient unidbgClient) {
        this(unidbgClient, new SocketLinkdTransportFactory());
    }

    public MobileLinkdClient(UnidbgBridgeClient unidbgClient, LinkdTransportFactory transportFactory) {
        this.unidbgClient = unidbgClient;
        this.transportFactory = transportFactory != null ? transportFactory : new SocketLinkdTransportFactory();
    }

    public static class LinkdServerAddress {
        private final String ip;
        private final int grpId;
        private final List<Integer> ports;

        public LinkdServerAddress(String ip, int grpId, List<Integer> ports) {
            this.ip = ip != null ? ip : "";
            this.grpId = grpId;
            this.ports = ports != null ? new ArrayList<>(ports) : Collections.emptyList();
        }

        public String getIp() { return ip; }
        public int getGrpId() { return grpId; }
        public List<Integer> getPorts() { return Collections.unmodifiableList(ports); }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("ip", ip);
            map.put("grpId", grpId);
            map.put("ports", ports);
            return map;
        }

        @Override
        public String toString() {
            return ip + ":" + ports + " (grp " + grpId + ")";
        }
    }

    /**
     * Prioritizes native Linkd ports (54953/15493/1299/14061) ahead of HTTP-proxy port 80/443 fallbacks
     * so dead or high-latency port-80 gateways never stall room entry or lottery RPCs.
     */
    private static List<LinkdServerAddress> prioritizeLinkdEndpoints(List<LinkdServerAddress> servers) {
        if (servers == null || servers.isEmpty()) return Collections.emptyList();
        List<LinkdServerAddress> nativePrimary = new ArrayList<>();
        List<LinkdServerAddress> httpFallback = new ArrayList<>();
        for (LinkdServerAddress s : servers) {
            if (s == null || s.getIp().isBlank() || s.getPorts().isEmpty()) continue;
            List<Integer> nativePorts = new ArrayList<>();
            List<Integer> webPorts = new ArrayList<>();
            for (int p : s.getPorts()) {
                if (p == 80 || p == 443) {
                    webPorts.add(p);
                } else {
                    nativePorts.add(p);
                }
            }
            if (!nativePorts.isEmpty()) {
                List<Integer> orderedPorts = new ArrayList<>(nativePorts);
                orderedPorts.addAll(webPorts);
                nativePrimary.add(new LinkdServerAddress(s.getIp(), s.getGrpId(), orderedPorts));
            } else {
                httpFallback.add(new LinkdServerAddress(s.getIp(), s.getGrpId(), webPorts));
            }
        }
        List<LinkdServerAddress> ordered = new ArrayList<>(nativePrimary.size() + httpFallback.size());
        ordered.addAll(nativePrimary);
        ordered.addAll(httpFallback);
        return ordered;
    }

    public static class MobileAuthNetworkResult {
        public AuthenticationState state = AuthenticationState.AUTHENTICATION_IN_PROGRESS;
        public boolean requestSubmitted = false;
        public boolean responseReceived = false;
        public boolean isSuccess = false;
        public boolean isChallengeRequired = false;
        public int responseUri = 0;
        public int resCode = -1;
        public String serverSalt = null;
        public int verifiedUid = 0;
        public String userId = null;
        public String deviceId = null;
        public byte[] sessionCookie = null;
        public int serverTimestamp = 0;
        public int serverAppId = 0;
        public int clientIp = 0;
        public byte[] serviceToken = null;
        public byte[] securityToken = null;
        public short proxySwitch = 0;
        public int proxyTimestamp = 0;
        public List<LinkdServerAddress> linkdServers = new ArrayList<>();
        public String auxData = null;
        public String extInfo = null;
        public int auxFlag = 0;
        public long securityUid = 0L;
        public List<String> supportedMethods = new ArrayList<>();
        public String failureReason = null;
        public String failureSource = "LOCAL_ENGINE";
        public int bytesDispatched = 0;
        public int bytesReceived = 0;
        public long roundTripTimeMs = 0;
        public String connectedHost = null;
        /** True when no PCS_LoginLbs was sent because the local LBS circuit breaker is open (resCode is still 466). */
        public boolean lbsLoginSuppressed = false;
        /** Epoch ms until which the local LBS circuit breaker refuses LBS logins (0 when not applicable). */
        public long lbsCooldownUntilMs = 0L;
    }

    /**
     * Executes mobile network authentication against BIGO LBS gateway.
     */
    public MobileAuthNetworkResult executeMobileLogin(String cleanCc, String cleanPhone, String password, String deviceId) {
        return executeMobileLogin(cleanCc, cleanPhone, password, deviceId, null);
    }

    /**
     * Executes mobile network authentication against BIGO LBS gateway with live stage diagnostics recording.
     */
    public MobileAuthNetworkResult executeMobileLogin(
            String cleanCc,
            String cleanPhone,
            String password,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {

        MobileAuthNetworkResult result = new MobileAuthNetworkResult();
        long startTime = System.currentTimeMillis();
        long startNano = System.nanoTime();

        String fullPhone = (cleanCc != null ? cleanCc : "") + cleanPhone;
        result.userId = fullPhone;

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(fullPhone + "_sg.bigo.live");
        }
        result.deviceId = deviceId;
        long telNo = 0L;
        try {
            telNo = Long.parseLong(fullPhone);
        } catch (NumberFormatException e) {
            logger.warning("Failed to parse phone number as long: " + com.bigoplatform.util.LogMask.maskId(fullPhone));
        }

        LinkdTransport transport = null;
        long loginReadStartNano = 0L;
        long loginReadStartEpoch = 0L;

        try {
            // Step 1: Connect to reachable LBS server
            boolean connected = false;
            String lastConnectError = null;
            boolean isTimeout = false;
            long connStartNano = System.nanoTime();
            long connStartEpoch = System.currentTimeMillis();

            serverLoop:
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = host + ":" + port;
                        connected = true;
                        break serverLoop;
                    } catch (SocketTimeoutException te) {
                        isTimeout = true;
                        lastConnectError = "Connection timed out to " + host + ":" + port + " (" + te.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    } catch (Exception ce) {
                        lastConnectError = "Connection failed to " + host + ":" + port + " (" + ce.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }

            if (!connected) {
                long connFailEpoch = System.currentTimeMillis();
                long connFailDur = Math.max(0, (System.nanoTime() - connStartNano) / 1_000_000L);
                result.failureSource = "LOCAL_ENGINE";
                if (isTimeout) {
                    result.state = AuthenticationState.CONNECTION_TIMEOUT;
                    result.failureReason = lastConnectError != null ? lastConnectError : "TCP connection to BIGO LBS gateways timed out.";
                } else {
                    result.state = AuthenticationState.CONNECTION_FAILED;
                    result.failureReason = lastConnectError != null ? lastConnectError : "Unable to establish TCP connection to BIGO LBS gateways.";
                }
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        isTimeout ? AuthenticationDiagnostics.StageStatus.CONNECTION_TIMEOUT : AuthenticationDiagnostics.StageStatus.CONNECTION_FAILED,
                        AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                        result.failureReason,
                        connStartEpoch,
                        connFailEpoch,
                        connFailDur
                    );
                }
                return result;
            }

            // Step 2: Frame and send PCS_GetSalt (URI 260609)
            long saltSendStartNano = System.nanoTime();
            long saltSendStartEpoch = System.currentTimeMillis();

            YYBufferWriter saltWriter = new YYBufferWriter();
            saltWriter.writeString(DEFAULT_APP_ID);
            saltWriter.writeInt(1001); // seqId
            saltWriter.writeString(deviceId);
            saltWriter.writeByte(0); // reGenerate
            saltWriter.writeLong(telNo);
            saltWriter.writeInt(0); // uid
            saltWriter.writeString(fullPhone);
            saltWriter.writeInt(0); // saltType

            byte[] saltBody = saltWriter.toByteArray();
            byte[] saltFrame = YYBufferWriter.framePacket(URI_PCS_GET_SALT, saltBody);

            transport.write(saltFrame);
            long saltSendEndEpoch = System.currentTimeMillis();
            long saltSendDur = Math.max(0, (System.nanoTime() - saltSendStartNano) / 1_000_000L);

            result.bytesDispatched += saltFrame.length;
            result.requestSubmitted = true;
            logger.info("[MobileLinkdClient] Dispatched PCS_GetSalt (" + saltFrame.length + " bytes) to " + result.connectedHost);

            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.SALT_REQUEST_SUBMITTED,
                    true,
                    AuthenticationDiagnostics.StageStatus.SUCCESS,
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    "Dispatched PCS_GetSalt (260609) to " + result.connectedHost + " (" + saltFrame.length + " bytes sent)",
                    saltSendStartEpoch,
                    saltSendEndEpoch,
                    saltSendDur
                );
            }

            // Step 3: Read response for PCS_GetSalt (header = 10 bytes)
            long saltReadStartNano = System.nanoTime();
            long saltReadStartEpoch = System.currentTimeMillis();

            byte[] saltHeader = readExact(transport, 10);
            if (saltHeader == null) {
                long closeEpoch = System.currentTimeMillis();
                long closeDur = Math.max(0, (System.nanoTime() - saltReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Upstream gateway (" + result.connectedHost + ") closed connection during PCS_GetSalt response.";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.REMOTE_CONNECTION_CLOSED,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        saltReadStartEpoch,
                        closeEpoch,
                        closeDur
                    );
                }
                return result;
            }

            YYBufferReader headerReader = new YYBufferReader(saltHeader);
            int totalLen = headerReader.readInt();
            int respUri = headerReader.readInt();
            short reserve = headerReader.readShort();

            if (totalLen < 10 || totalLen > 65536) {
                long invEpoch = System.currentTimeMillis();
                long invDur = Math.max(0, (System.nanoTime() - saltReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Invalid packet length in PCS_GetSalt response: " + totalLen;
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.INVALID_RESPONSE,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        saltReadStartEpoch,
                        invEpoch,
                        invDur
                    );
                }
                return result;
            }

            int remainingBody = totalLen - 10;
            byte[] saltRespBody = readExact(transport, remainingBody);
            if (saltRespBody == null) {
                long truncEpoch = System.currentTimeMillis();
                long truncDur = Math.max(0, (System.nanoTime() - saltReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Upstream gateway closed connection prematurely while reading PCS_GetSalt body.";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.REMOTE_CONNECTION_CLOSED,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        saltReadStartEpoch,
                        truncEpoch,
                        truncDur
                    );
                }
                return result;
            }

            long saltReadEndEpoch = System.currentTimeMillis();
            long saltReadDur = Math.max(0, (System.nanoTime() - saltReadStartNano) / 1_000_000L);

            result.bytesReceived += (10 + remainingBody);
            result.responseReceived = true;
            result.responseUri = respUri;

            if (respUri != URI_PCS_GET_SALT_RES) {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Unexpected upstream URI: " + respUri + " (expected " + URI_PCS_GET_SALT_RES + ")";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.INVALID_RESPONSE,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        saltReadStartEpoch,
                        saltReadEndEpoch,
                        saltReadDur
                    );
                }
                return result;
            }

            // Parse PCS_GetSaltRes
            YYBufferReader bodyReader = new YYBufferReader(saltRespBody);
            int saltResCode = bodyReader.readInt();
            String resAppId = bodyReader.readString();
            int resSeqId = bodyReader.readInt();
            String resDeviceId = bodyReader.readString();
            boolean resReGen = bodyReader.readByte() == 1;
            long resTelNo = bodyReader.readLong();
            int resUid = bodyReader.readInt();
            String resUserName = bodyReader.readString();
            byte[] serverSaltBytes = bodyReader.readByteArray();
            byte[] newSaltBytes = bodyReader.readByteArray();

            result.resCode = saltResCode;
            if (serverSaltBytes != null && serverSaltBytes.length > 0) {
                result.serverSalt = new String(serverSaltBytes, StandardCharsets.UTF_8);
            }

            logger.info("[MobileLinkdClient] Received PCS_GetSaltRes: resCode=" + saltResCode + ", saltLen=" + (serverSaltBytes != null ? serverSaltBytes.length : 0));

            if (result.serverSalt == null || result.serverSalt.isEmpty()) {
                result.state = AuthenticationState.SERVER_REJECTED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "BIGO server returned empty salt for phone: " + com.bigoplatform.util.LogMask.maskId(fullPhone) + " (resCode=" + saltResCode + ")";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.SALT_RESPONSE_RECEIVED,
                        true,
                        AuthenticationDiagnostics.StageStatus.SERVER_REJECTED,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        saltReadStartEpoch,
                        saltReadEndEpoch,
                        saltReadDur
                    );
                }
                return result;
            }

            // ISSUE 2 FIX: Accurate classification of successful salt retrieval (resCode == 200, status == SUCCESS)
            // Note: Salt material is strictly redacted, and explicitly noted as NOT constituting mobile authentication
            String redactedSalt = AuthenticationDiagnostics.redactSalt(result.serverSalt);
            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.SALT_RESPONSE_RECEIVED,
                    true,
                    AuthenticationDiagnostics.StageStatus.SUCCESS,
                    AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                    "Received PCS_GetSaltRes (URI " + URI_PCS_GET_SALT_RES + ", code " + saltResCode + ", " + (10 + remainingBody) + " bytes). Salt: VERIFIED (" + redactedSalt + "). Note: Salt retrieval does not constitute mobile authentication.",
                    saltReadStartEpoch,
                    saltReadEndEpoch,
                    saltReadDur
                );
            }

            // Step 4: Encrypt password with server salt via Unidbg ARM32 libencrypt.so
            // Decompiled Android APK architecture:
            // 1. PhoneLoginFragment: String md5Hex = wkz.r(password) -> 32-character lowercase hex MD5.
            // 2. YYClient/axi/i810: byte[] encBytes = PwEncryptUtil.encrypt(md5Hex.getBytes(UTF_8), serverSaltBytes).
            // 3. Token: String strZ = wkz.z(encBytes) -> 32/64-char lowercase hex string.
            // 4. Token bytes: strZ.getBytes(UTF_8) packed into PCS_LoginLbs.token.
            String md5PasswordHex = md5Hex(password);
            byte[] md5PasswordBytes = md5PasswordHex.getBytes(StandardCharsets.UTF_8);

            byte[] encPasswordBytes = null;
            if (unidbgClient != null && unidbgClient.isAvailable()) {
                try {
                    encPasswordBytes = unidbgClient.pwEncrypt(
                            md5PasswordBytes,
                            serverSaltBytes != null && serverSaltBytes.length > 0 ? serverSaltBytes : result.serverSalt.getBytes(StandardCharsets.UTF_8)
                    );
                } catch (Exception e) {
                    logger.log(Level.WARNING, "Unidbg pwEncrypt notice: " + e.getMessage());
                }
            }
            if (encPasswordBytes == null || encPasswordBytes.length == 0) {
                byte[] saltB = serverSaltBytes != null && serverSaltBytes.length > 0
                        ? serverSaltBytes
                        : (result.serverSalt != null ? result.serverSalt.getBytes(StandardCharsets.UTF_8) : new byte[0]);
                encPasswordBytes = computeNativePwEncrypt(md5PasswordBytes, saltB);
                if (encPasswordBytes != null) {
                    logger.info("[MobileLinkdClient] Successfully executed pure Java 21 native pwEncrypt (libencrypt.so equivalent).");
                }
            }

            byte[] tokenBytes;
            if (encPasswordBytes != null && encPasswordBytes.length > 0) {
                String encHex = bytesToHex(encPasswordBytes).toLowerCase(Locale.ROOT);
                tokenBytes = encHex.getBytes(StandardCharsets.UTF_8);
            } else {
                tokenBytes = md5PasswordBytes;
            }

            // Step 5: Frame and send PCS_LoginLbs (URI 512257)
            // Fully aligned with sg.bigo.sdk.network.yymeet.proto.lbs.PCS_LoginLbs (URI 512257)
            long loginSendStartNano = System.nanoTime();
            long loginSendStartEpoch = System.currentTimeMillis();

            YYBufferWriter loginWriter = new YYBufferWriter();
            loginWriter.writeString(DEFAULT_APP_ID); // z: appId
            loginWriter.writeString(DEFAULT_APP_SECRET); // y: appSecret ("YjRkNjkyMzEtNDg1ZC00NWYxLTkxNzgtZmRlOWY3ZmFkZTQ0")
            loginWriter.writeInt(2); // x: authType (LoginLbsAuthType.PASSWD = 2)
            loginWriter.writeString(fullPhone); // w: userId ("96155501234")
            loginWriter.writeByteArray(tokenBytes); // v: token
            loginWriter.writeString(deviceId); // u: deviceId
            loginWriter.writeInt(BigoAntiTamperService.SDK_VERSION_FULL); // a: sdkVersion (AppUtil.x: (4631 << 16) | 6616)
            loginWriter.writeInt(BigoAntiTamperService.USER_FLAG_WIFI); // b: userFlag (sc7.u(3, 13))
            // Note: if x == 3 || 11 || 10, writeInt(c). Since x == 2, c is omitted.
            loginWriter.writeLong(0L); // d: curPhone (0L in official client)
            loginWriter.writeString("Samsung, SM-S918B"); // e: carrier / brand+model
            loginWriter.writeInt(1); // f: networkType (WIFI = 1)
            String isoCountry = AuthProviderRegistry.findCountry(cleanCc) != null
                    ? AuthProviderRegistry.findCountry(cleanCc).iso2
                    : (cleanCc != null && cleanCc.equals("961") ? "LB" : "US");
            loginWriter.writeShort((short) BigoAntiTamperService.CLIENT_VERSION_CODE); // g: clientVersion (6616)
            loginWriter.writeShort((short) 164); // h: aux_flag (4 | 32 | 128 from h7.java sc7.u=true, sc7.a=true + w.java)
            loginWriter.writeString(""); // i: aux_data
            loginWriter.writeString("google"); // j: channel
            loginWriter.writeShort(0); // k: backupLbsVersion
            loginWriter.writeByte(0); // l: linkedStep
            loginWriter.writeInt(0); // m: clientIp
            loginWriter.writeShort(0); // n: proxySwitch
            loginWriter.writeInt(0); // o: proxyTimestamp
            loginWriter.writeString(""); // p: mccStr
            loginWriter.writeString(""); // q: mncStr
            loginWriter.writeString(isoCountry); // r: countryCode
            loginWriter.writeByte(fullPhone.contains("@") ? 1 : 2); // s: loginType (phone business_type = 2, email = 1)
            loginWriter.writeByteArray(null); // t: randomBytes (d8h.L writes short 0)
            loginWriter.writeInt(1002); // A: seqId

            // ExtraClientInfo (sg.bigo.svcapi.clientinfo.ExtraClientInfo)
            loginWriter.writeByte(0); // z: netType (byte)
            loginWriter.writeByte(0); // y: platform (byte)
            loginWriter.writeInt(0);  // x: latitude (int)
            loginWriter.writeInt(0);  // w: longitude (int)
            loginWriter.writeInt(0);  // v: locType (int)
            loginWriter.writeString(""); // u: mcc
            loginWriter.writeString(""); // a: mnc
            loginWriter.writeString(""); // b: mcc2
            loginWriter.writeString(""); // c: mnc2
            loginWriter.writeString(""); // d: netMCC
            loginWriter.writeString(""); // e: netMNC
            loginWriter.writeString(""); // f: gpsCountryCode
            loginWriter.writeString(isoCountry); // g: countryCode
            loginWriter.writeInt(2); // h: extInfo Map (up7.l + up7.v in PhoneLoginFragment / i810.java)
            loginWriter.writeString("telCountryCode");
            loginWriter.writeString(isoCountry);
            loginWriter.writeString("supportCaptcha");
            loginWriter.writeString("1");

            // Trailing fields in PCS_LoginLbs
            loginWriter.writeByte(1); // C: (byte) 1
            loginWriter.writeInt(0);  // D: int 0
            loginWriter.writeByte(0); // E: (byte) 0
            loginWriter.writeInt(0);  // F: int 0
            loginWriter.writeByteArray(BigoAntiTamperService.getInstance().signBfToken(deviceId, deviceId, "0.0.0.0", null)); // G: libanti n5
            loginWriter.writeInt(0);  // H: Map (d8h.J writes int 0 when map is empty!)

            byte[] loginBody = loginWriter.toByteArray();
            byte[] loginFrame = YYBufferWriter.framePacket(URI_PCS_LOGIN_LBS, loginBody);

            transport.write(loginFrame);
            long loginSendEndEpoch = System.currentTimeMillis();
            long loginSendDur = Math.max(0, (System.nanoTime() - loginSendStartNano) / 1_000_000L);

            result.bytesDispatched += loginFrame.length;
            logger.info("[MobileLinkdClient] Dispatched PCS_LoginLbs (" + loginFrame.length + " bytes) to " + result.connectedHost);

            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.LOGIN_REQUEST_SUBMITTED,
                    true,
                    AuthenticationDiagnostics.StageStatus.SUCCESS,
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    "Dispatched PCS_LoginLbs (512257) to " + result.connectedHost + " (" + loginFrame.length + " bytes sent)",
                    loginSendStartEpoch,
                    loginSendEndEpoch,
                    loginSendDur
                );
            }

            // Step 6: Read server response for PCS_LoginLbs (header = 10 bytes)
            loginReadStartNano = System.nanoTime();
            loginReadStartEpoch = System.currentTimeMillis();

            byte[] loginRespHeader = readExact(transport, 10);
            if (loginRespHeader == null) {
                // Socket was closed by remote peer
                long closeEpoch = System.currentTimeMillis();
                long closeDur = Math.max(0, (System.nanoTime() - loginReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Upstream gateway (" + result.connectedHost + ") closed TCP connection during PCS_LoginLbs.";
                logger.info("[MobileLinkdClient] " + result.failureReason);
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.REMOTE_CONNECTION_CLOSED,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        loginReadStartEpoch,
                        closeEpoch,
                        closeDur
                    );
                }
                return result;
            }

            YYBufferReader loginHeaderReader = new YYBufferReader(loginRespHeader);
            int loginTotalLen = loginHeaderReader.readInt();
            int loginRespUri = loginHeaderReader.readInt();

            if (loginTotalLen < 10 || loginTotalLen > 65536) {
                long invEpoch = System.currentTimeMillis();
                long invDur = Math.max(0, (System.nanoTime() - loginReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Invalid packet length in PCS_LoginLbs response: " + loginTotalLen;
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.INVALID_RESPONSE,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        loginReadStartEpoch,
                        invEpoch,
                        invDur
                    );
                }
                return result;
            }

            byte[] loginRespBody = readExact(transport, loginTotalLen - 10);
            if (loginRespBody == null) {
                long truncEpoch = System.currentTimeMillis();
                long truncDur = Math.max(0, (System.nanoTime() - loginReadStartNano) / 1_000_000L);
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Upstream gateway closed TCP connection while reading PCS_LoginLbs body.";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.REMOTE_CONNECTION_CLOSED,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        loginReadStartEpoch,
                        truncEpoch,
                        truncDur
                    );
                }
                return result;
            }

            long loginRecvEndEpoch = System.currentTimeMillis();
            long loginRecvDur = Math.max(0, (System.nanoTime() - loginReadStartNano) / 1_000_000L);

            result.bytesReceived += loginTotalLen;
            result.responseUri = loginRespUri;

            if (loginRespUri == URI_PCS_LOGIN_LBS_RES) {
                YYBufferReader lrReader = new YYBufferReader(loginRespBody);
                int lResCode = lrReader.readInt();
                String lUserId = lrReader.readString();
                int lUid = lrReader.readInt();
                byte[] lCookie = lrReader.readByteArray();

                int lTimestamp = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lAppId = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lClientIp = lrReader.hasRemaining() ? lrReader.readInt() : 0;

                List<LinkdServerAddress> linkdList = new ArrayList<>();
                if (lrReader.hasRemaining()) {
                    try {
                        int linkdCount = lrReader.readInt();
                        for (int i = 0; i < linkdCount && lrReader.hasRemaining(); i++) {
                            String sIp = lrReader.readString();
                            int sGrp = lrReader.readInt();
                            int portCount = lrReader.readInt();
                            List<Integer> ports = new ArrayList<>();
                            for (int p = 0; p < portCount && lrReader.hasRemaining(); p++) {
                                ports.add(lrReader.readShort() & 0xFFFF);
                            }
                            linkdList.add(new LinkdServerAddress(sIp, sGrp, ports));
                        }
                    } catch (Exception parseEx) {
                        logger.warning("[MobileLinkdClient] Error parsing CImLinkdInfo list: " + parseEx.getMessage());
                    }
                }

                result.resCode = lResCode;
                result.verifiedUid = lUid;
                if (lUserId != null && !lUserId.isEmpty()) {
                    result.userId = lUserId;
                }
                result.sessionCookie = lCookie;
                result.serverTimestamp = lTimestamp;
                result.serverAppId = lAppId;
                result.clientIp = lClientIp;
                result.linkdServers = linkdList;

                if (lrReader.hasRemaining()) {
                    try {
                        if (lrReader.hasRemaining()) lrReader.readString(); // c: lastDev
                        if (lrReader.hasRemaining()) lrReader.readString(); // d: last_passwd
                        if (lrReader.hasRemaining()) lrReader.readByte(); // e: status
                        if (lrReader.hasRemaining()) lrReader.readShort(); // f: defaultLbsVersion
                        if (lrReader.hasRemaining()) {
                            int dMap = lrReader.readInt();
                            for (int m = 0; m < dMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) {
                            int bkpLinkd = lrReader.readInt();
                            for (int b = 0; b < bkpLinkd && lrReader.hasRemaining(); b++) {
                                lrReader.readString();
                                lrReader.readInt();
                                int pc = lrReader.readInt();
                                for (int p = 0; p < pc && lrReader.hasRemaining(); p++) {
                                    lrReader.readShort();
                                }
                            }
                        }
                        short auxFlag = lrReader.hasRemaining() ? lrReader.readShort() : 0; // i: aux_flag
                        String auxData = lrReader.hasRemaining() ? lrReader.readString() : "";
                        int shortId = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                        String extInfo = lrReader.hasRemaining() ? lrReader.readString() : "";
                        result.auxData = auxData;
                        result.extInfo = extInfo;
                        result.auxFlag = auxFlag & 0xFFFF;
                        if (lResCode != 200 && lResCode != 0) {
                            logger.warning("[MobileLinkdClient] Rejection extra details: resCode=" + lResCode + ", userId=" + com.bigoplatform.util.LogMask.maskId(lUserId) + ", uid=" + lUid + ", auxFlag=" + auxFlag + ", auxData='" + auxData + "', extInfo='" + extInfo + "'");
                            if (extInfo != null && !extInfo.isBlank()) {
                                result.failureReason = extInfo;
                            }
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // m: backupLbsVersion
                        if (lrReader.hasRemaining()) {
                            int bMap = lrReader.readInt();
                            for (int m = 0; m < bMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) {
                            byte[] sToken = lrReader.readByteArray();
                            if (sToken != null && sToken.length > 0) {
                                result.serviceToken = sToken;
                                logger.info("[MobileLinkdClient] Unpacked authentic serviceToken (" + sToken.length + " bytes)");
                            }
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // p: hardcodeProxyVersion
                        if (lrReader.hasRemaining()) {
                            int hpMap = lrReader.readInt();
                            for (int m = 0; m < hpMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) {
                            result.proxySwitch = lrReader.readShort();
                        }
                        if (lrReader.hasRemaining()) {
                            result.proxyTimestamp = lrReader.readInt();
                        }
                        if (lrReader.hasRemaining()) lrReader.readByte(); // t: df_threshold
                        if (lrReader.hasRemaining()) {
                            byte[] secTokenA = lrReader.readByteArray();
                            if (secTokenA != null && secTokenA.length > 0) {
                                result.securityToken = secTokenA;
                                logger.info("[MobileLinkdClient] Unpacked authentic securityTokenA (" + secTokenA.length + " bytes)");
                            }
                        }
                    } catch (Exception extEx) {
                        logger.warning("[MobileLinkdClient] Extended PCS_LoginLbsRes unpacking notice: " + extEx.getMessage());
                    }
                }

                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.LOGIN_RESPONSE_RECEIVED,
                        true,
                        AuthenticationDiagnostics.StageStatus.SUCCESS,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        "Received PCS_LoginLbsRes (URI " + URI_PCS_LOGIN_LBS_RES + ", code " + lResCode + ", " + loginTotalLen + " bytes)",
                        loginReadStartEpoch,
                        loginRecvEndEpoch,
                        loginRecvDur
                    );
                }

                if (lResCode == 200 || lResCode == 0) {
                    result.isSuccess = true;
                    result.state = AuthenticationState.LBS_AUTHENTICATED;
                    logger.info("[MobileLinkdClient] Authoritative mobile LBS login accepted! UID=" + lUid + ", linkdServers=" + linkdList.size());
                    if (report != null) {
                        report.recordStage(
                            AuthenticationDiagnostics.StageName.LBS_AUTHENTICATED,
                            true,
                            AuthenticationDiagnostics.StageStatus.SUCCESS,
                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                            "LBS session authenticated upstream! UID: " + lUid + " (assigned " + linkdList.size() + " Linkd gateway servers)",
                            loginRecvEndEpoch,
                            loginRecvEndEpoch,
                            0L
                        );
                    }
                } else if (lResCode == 421 || lResCode == 1001 || lResCode == 1002 || lResCode == 301) {
                    result.isChallengeRequired = true;
                    result.state = AuthenticationState.VERIFICATION_REQUIRED;
                    result.failureSource = "REMOTE_GATEWAY";
                    long unsignedUid = ((long) lUid) & 0xFFFFFFFFL;
                    result.securityUid = unsignedUid;
                    result.supportedMethods.clear();
                    if (lResCode == 421) {
                        // Record actual provider-indicated 2FA methods without assuming all accounts share them
                        result.supportedMethods.add("AUTH_TYPE_10_SMS");
                        result.supportedMethods.add("AUTH_TYPE_11_SECURITY_PASSWORD");
                    } else {
                        result.supportedMethods.add("PROVIDER_CHALLENGE_" + lResCode);
                    }
                    String uidNote = (lUid != 0) ? (" [UID " + unsignedUid + "]") : "";
                    String phoneHint = (result.auxData != null && !result.auxData.isBlank()) ? (" (Phone: " + result.auxData + ")") : "";
                    result.failureReason = "Second Authentication Required (" + lResCode + ")" + uidNote + phoneHint
                            + ": BIGO LBS requires per-account 2FA Security Verification. Complete via supported owner verification method or official BIGO LIVE app.";
                    logger.info("[MobileLinkdClient] " + result.failureReason);
                    if (report != null) {
                        report.recordStage(
                            AuthenticationDiagnostics.StageName.VERIFICATION_REQUIRED,
                            true,
                            AuthenticationDiagnostics.StageStatus.PENDING,
                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                            result.failureReason,
                            loginRecvEndEpoch,
                            loginRecvEndEpoch,
                            0L
                        );
                    }
                } else {
                    AuthErrorCatalog.ErrorGuidance guidance = AuthErrorCatalog.resolve(lResCode);
                    result.state = guidance.canonicalState != null ? guidance.canonicalState : AuthenticationState.SERVER_REJECTED;
                    result.failureSource = "REMOTE_GATEWAY";
                    String uidNote = (lUid != 0) ? (" [UID " + (((long) lUid) & 0xFFFFFFFFL) + "]") : "";
                    String secondAuthHint = (lResCode == 423 && lUid != 0)
                            ? (" Note: If this account has 2FA / New-Device Protection active, switch to 'Phone + SMS Code (2nd Auth)' with Security UID " + (((long) lUid) & 0xFFFFFFFFL) + " to authenticate via SMS OTP (`PCS_LoginLbs` AuthType 5 or 10) or 6-digit Security Password (AuthType 11).")
                            : "";
                    result.failureReason = guidance.title + uidNote + ": " + guidance.description + " Recovery: " + guidance.recoveryGuidance + secondAuthHint;
                    logger.warning("[MobileLinkdClient] LBS login REJECTED by upstream server: resCode=" + lResCode + " (UID=" + lUid + ", state=" + result.state + ") â€” " + result.failureReason);
                    if (report != null) {
                        report.recordStage(
                            AuthenticationDiagnostics.StageName.AUTHENTICATION_REJECTED,
                            true,
                            AuthenticationDiagnostics.StageStatus.SERVER_REJECTED,
                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                            result.failureReason,
                            loginRecvEndEpoch,
                            loginRecvEndEpoch,
                            0L
                        );
                    }
                }
            } else {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Upstream server returned unexpected URI: " + loginRespUri + " (expected " + URI_PCS_LOGIN_LBS_RES + ")";
                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                        true,
                        AuthenticationDiagnostics.StageStatus.INVALID_RESPONSE,
                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                        result.failureReason,
                        loginReadStartEpoch,
                        loginRecvEndEpoch,
                        loginRecvDur
                    );
                }
            }

        } catch (SocketTimeoutException te) {
            long toEpoch = System.currentTimeMillis();
            long toDur = Math.max(0, (System.nanoTime() - (loginReadStartNano > 0 ? loginReadStartNano : startNano)) / 1_000_000L);
            result.state = AuthenticationState.RESPONSE_TIMEOUT;
            result.failureSource = "REMOTE_GATEWAY";
            result.failureReason = "Response timed out waiting for upstream server reply (" + READ_TIMEOUT_MS + "ms read timeout on " + (result.connectedHost != null ? result.connectedHost : "LBS gateway") + "). Note: Timeout does not infer hardware-attestation rejection.";
            logger.info("[MobileLinkdClient] " + result.failureReason);
            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                    true,
                    AuthenticationDiagnostics.StageStatus.RESPONSE_TIMEOUT,
                    AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                    result.failureReason,
                    loginReadStartEpoch > 0 ? loginReadStartEpoch : startTime,
                    toEpoch,
                    toDur
                );
            }
        } catch (IOException ioe) {
            long ioeEpoch = System.currentTimeMillis();
            long ioeDur = Math.max(0, (System.nanoTime() - (loginReadStartNano > 0 ? loginReadStartNano : startNano)) / 1_000_000L);
            if (ioe.getMessage() != null && ioe.getMessage().contains("truncated")) {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = ioe.getMessage();
            } else {
                result.state = AuthenticationState.CONNECTION_FAILED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Network transport I/O exception: " + ioe.getMessage();
            }
            logger.log(Level.WARNING, "[MobileLinkdClient] Network transport I/O exception: " + ioe.getMessage(), ioe);
            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                    true,
                    result.state == AuthenticationState.INVALID_RESPONSE ? AuthenticationDiagnostics.StageStatus.INVALID_RESPONSE : AuthenticationDiagnostics.StageStatus.CONNECTION_FAILED,
                    result.failureSource.equals("REMOTE_GATEWAY") ? AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY : AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    result.failureReason,
                    loginReadStartEpoch > 0 ? loginReadStartEpoch : startTime,
                    ioeEpoch,
                    ioeDur
                );
            }
        } catch (Exception e) {
            long eEpoch = System.currentTimeMillis();
            long eDur = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Unexpected error during mobile authentication: " + e.getMessage();
            logger.log(Level.WARNING, "[MobileLinkdClient] Unexpected error: " + e.getMessage(), e);
            if (report != null) {
                report.recordStage(
                    AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                    true,
                    AuthenticationDiagnostics.StageStatus.FAILED,
                    AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                    result.failureReason,
                    startTime,
                    eEpoch,
                    eDur
                );
            }
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (transport != null) {
                try {
                    transport.close();
                } catch (Exception ignored) {}
            }
        }

        return result;
    }

    public static class LinkdSessionResult {
        public boolean isConnected = false;
        public boolean isAuthenticated = false;
        public int resCode = -1;
        public int uid = 0;
        public String connectedHost = null;
        public String failureReason = null;
        public AuthenticationState state = AuthenticationState.NOT_AUTHENTICATED;
        public long roundTripTimeMs = 0;
        public com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes lotteryActListRes = null;
        /** How the 479727 directory request was carried: MULTIPLEXED_ON_ROOM_SESSION or FRESH_LINKD_SOCKET (null = none). */
        public String directoryRequestPath = null;
        public List<com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes> rafflePopupResList = new ArrayList<>();
        public com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res playCenterCfgRes = null;
        public com.bigoplatform.protocol.PCS_QryGameProgressRes gameProgressRes = null;
        public com.bigoplatform.protocol.PCS_GetLoginDevRes loginDevRes = null;
        public com.bigoplatform.protocol.PCS_AppGetUserInfoRes userInfoRes = null;
    }

    public static class FinishConditionDispatchResult {
        public boolean isConnected = false;
        public boolean isAuthenticated = false;
        public boolean requestTransmitted = false;
        public int resCode = -1;
        public com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes response = null;
        public com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes rafflePopup = null;
        public Map<String, Byte> condFinish = null;
        public int meetCondNum = -1;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
        public String connectedHost = null;
        public int bytesSent = 0;
    }

    public static class TakeAwardResult {
        public boolean isConnected = false;
        public boolean isAuthenticated = false;
        public boolean requestTransmitted = false;
        public int resCode = -1;
        public com.bigoplatform.protocol.PCS_GetRoomLotteryRes response = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
        public String connectedHost = null;
        public int bytesSent = 0;
    }

    public static class RoomEnterResult {
        public boolean isConnected = false;
        public boolean isAuthenticated = false;
        public boolean requestTransmitted = false;
        public int resCode = -1;
        public AuthenticationState state = null;
        public com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes joinResponse = null;
        public com.bigoplatform.protocol.PCS_CheckLoginLiveRoomRes response = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
        public String connectedHost = null;
        public int bytesSent = 0;
        public boolean isSessionPersistent = false;
        public boolean joinVerified = false;
        public boolean viewerListConfirmed = false;
        public String viewerIdent = "";
        public boolean joinBroadcastConfirmed = false;
        public int roomTotalViewers = -1;
    }

    public static class WalletQueryResult {
        public boolean success = false;
        public int resCode = -1;
        public long diamonds = -1;
        public long beans = -1;
        public long vipDiamonds = -1;
        public String failureReason = null;
        public String evidence = null;
        public String connectedHost = null;
        public String rawVmType2Count = null;
    }

    public static class GenericLinkdDispatchResult {
        public boolean success = false;
        public int resCode = -1;
        public int responseUri = 0;
        public byte[] responsePayload = null;
        public String failureReason = null;
        public String connectedHost = null;
    }

    public interface PrizeNotifyListener {
        void onPrizeNotify(String accountId, int uid, com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify notify);
        void onRafflePopup(String accountId, int uid, com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup);
    }

    private volatile PrizeNotifyListener prizeNotifyListener;

    public void setPrizeNotifyListener(PrizeNotifyListener listener) {
        this.prizeNotifyListener = listener;
    }

    // ---------------------------------------------------------------- release 5 hooks

    /** Notified after BIGO kicks a uid's Linkd session (PCS_GlobalKick 34839 / PCS_ImKick 1047). */
    public interface SessionKickListener {
        void onProviderKick(int uid, int uri, String context);
    }

    private volatile SessionKickListener sessionKickListener;

    public void setSessionKickListener(SessionKickListener listener) {
        this.sessionKickListener = listener;
    }

    void notifyProviderKick(int uid, int uri, String context) {
        SessionKickListener l = sessionKickListener;
        if (l == null) return;
        try {
            l.onProviderKick(uid, uri, context);
        } catch (RuntimeException e) {
            logger.warning("[MobileLinkdClient] Kick listener failed for uid " + uid + ": " + e.getMessage());
        }
    }

    /**
     * Release 5: when this returns true (operator emergency pause) every Linkd session skips the
     * PCS_RoomLotteryGetActListReq (URI 479727) that it otherwise sends as a side effect, unless the current thread is
     * running an explicit operator directory refresh ({@link #runAsOperatorDirectoryRequest}).
     */
    private volatile java.util.function.BooleanSupplier directoryDiscoveryBlocked;
    private static final ThreadLocal<Boolean> OPERATOR_DIRECTORY_REQUEST = new ThreadLocal<>();

    public void setDirectoryDiscoveryBlocked(java.util.function.BooleanSupplier blocked) {
        this.directoryDiscoveryBlocked = blocked;
    }

    public static <T> T runAsOperatorDirectoryRequest(java.util.function.Supplier<T> body) {
        Boolean prev = OPERATOR_DIRECTORY_REQUEST.get();
        OPERATOR_DIRECTORY_REQUEST.set(Boolean.TRUE);
        try {
            return body.get();
        } finally {
            if (prev == null) OPERATOR_DIRECTORY_REQUEST.remove(); else OPERATOR_DIRECTORY_REQUEST.set(prev);
        }
    }

    /** True when a directory request (GetActList) may be sent on this thread now. */
    public boolean isDirectoryRequestAllowed() {
        java.util.function.BooleanSupplier b = directoryDiscoveryBlocked;
        if (b == null || Boolean.TRUE.equals(OPERATOR_DIRECTORY_REQUEST.get())) return true;
        try {
            return !b.getAsBoolean();
        } catch (RuntimeException e) {
            return false; // fail closed: no directory discovery when the pause state is unknown
        }
    }

    public interface LiveRoomEventListener {
        void onRoomTextEvent(long roomId, int watcherUid, int senderUid, int flag, String nick, String message, String level);
        void onViewerPresenceUpdate(long roomId, int watcherUid, int totalViewers, boolean visibleInList, String ident);
    }

    private volatile LiveRoomEventListener liveRoomEventListener;

    public void setLiveRoomEventListener(LiveRoomEventListener listener) {
        this.liveRoomEventListener = listener;
    }

    public static class RawLinkdPacket {
        public final int uri;
        public final short code;
        public final byte[] body;

        public RawLinkdPacket(int uri, short code, byte[] body) {
            this.uri = uri;
            this.code = code;
            this.body = body;
        }
    }

    private static byte[] buildPrepareLoginLinkdBody(
            int uid, byte[] sessionCookie, String resolvedUserName, String deviceId,
            int clientIp, short proxySwitch, int proxyTimestamp, String countryCode, byte[] callerSecToken) {
        String safeIp = BigoAntiTamperService.formatClientIp(clientIp);
        byte[] secPacket = BigoAntiTamperService.getInstance().signBfToken(
                String.valueOf(uid), deviceId, safeIp, callerSecToken);
        YYBufferWriter pw = new YYBufferWriter();
        pw.writeInt(uid);
        pw.writeByteArray(sessionCookie != null ? sessionCookie : new byte[0]);
        pw.writeString(BigoAntiTamperService.APP_SECRET);
        pw.writeString(resolvedUserName != null ? resolvedUserName : String.valueOf(uid));
        pw.writeString(deviceId != null ? deviceId : "");
        pw.writeInt(BigoAntiTamperService.USER_FLAG_WIFI);
        pw.writeShort((short) 0);
        pw.writeShort((short) 0);
        pw.writeInt(BigoAntiTamperService.SDK_VERSION_FULL);
        pw.writeByte(0);
        pw.writeInt(0);
        pw.writeShort((short) BigoAntiTamperService.CLIENT_VERSION_CODE);
        pw.writeByte(0);
        pw.writeShort((short) BigoAntiTamperService.CLIENT_VERSION_CODE);
        pw.writeByte(1);
        pw.writeShort(BigoAntiTamperService.ANDROID_SDK_INT);
        pw.writeInt(clientIp);
        pw.writeShort(proxySwitch);
        pw.writeInt(proxyTimestamp);
        pw.writeString("415");
        pw.writeString("01");
        pw.writeString((countryCode != null && !countryCode.isEmpty()) ? countryCode : "LB");
        pw.writeByteArray(secPacket != null ? secPacket : new byte[0]);
        pw.writeInt(1003);
        pw.writeMapStringString(BigoAntiTamperService.buildPrepareLoginExtraMap(deviceId));
        return pw.toByteArray();
    }

    private static byte[] buildJoinChannel2Packet(int seq, int uid, long roomId, int clientIp, String countryCode) {
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(seq);
        w.writeInt(uid);
        w.writeInt((int) (roomId & 0xFFFFFFFFL));
        w.writeShort((short) 4275);
        w.writeInt(clientIp);
        w.writeByte((byte) 1);
        w.writeInt(60);
        w.writeString((countryCode != null && !countryCode.isEmpty()) ? countryCode : "LB");
        w.writeString("");
        w.writeInt(10);
        return YYBufferWriter.framePacket(5064, w.toByteArray());
    }

    private static byte[] buildRoomPingPacket(int seq, long roomId) {
        YYBufferWriter w = new YYBufferWriter();
        w.writeShort((short) 0);
        w.writeInt(seq);
        if (roomId > 0) {
            w.writeByte((byte) 1);
            w.writeLong(roomId);
            w.writeByte((byte) 0);
        } else {
            w.writeByte((byte) 0);
        }
        return YYBufferWriter.framePacket(791, w.toByteArray());
    }

    private static byte[] buildPullChatRoomUsersPacket(int uid, long roomId) {
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(uid);
        w.writeInt((int) (System.currentTimeMillis() & 0x7FFFFFFF));
        w.writeLong(roomId);
        w.writeInt(0);
        w.writeLong(0L);
        w.writeInt(100);
        w.writeInt(0);
        w.writeInt(0);
        w.writeInt(9);
        w.writeInt(0);
        w.writeInt(0);
        Map<String, String> others = new LinkedHashMap<>();
        others.put("listType", "0");
        w.writeMapStringString(others);
        return YYBufferWriter.framePacket(8841, w.toByteArray());
    }

    private void handleRoomTextBroadcast(long roomId, int watcherUid, int bFromUid, byte[] subPayload, ActiveRoomSession session) {
        try {
            com.bigoplatform.protocol.PCS_TextChatReq tc =
                    com.bigoplatform.protocol.PCS_TextChatReq.unmarshall(new YYBufferReader(subPayload));
            int flag = tc.getFlag();
            int senderUid = tc.getUid();
            String rawContent = tc.getContent() != null ? tc.getContent() : "";
            String nick = "";
            String msg = rawContent;
            String lvl = "";
            if (rawContent.startsWith("{")) {
                try {
                    Map<?, ?> parsed = com.alibaba.fastjson.JSON.parseObject(rawContent, Map.class);
                    if (parsed != null) {
                        if (parsed.get("n") != null) nick = String.valueOf(parsed.get("n"));
                        if (parsed.get("m") != null) msg = String.valueOf(parsed.get("m"));
                        if (parsed.get("level") != null) lvl = String.valueOf(parsed.get("level"));
                    }
                } catch (Exception ignored) {}
            }
            if ((flag == 37 || flag == 134) && senderUid == watcherUid && session != null) {
                session.joinBroadcastConfirmed = true;
            }
            if (liveRoomEventListener != null && (flag == 1 || flag == 37 || flag == 134)) {
                liveRoomEventListener.onRoomTextEvent(roomId, watcherUid, senderUid, flag, nick, msg, lvl);
            }
        } catch (Exception ignored) {}
    }

    private int[] parsePullChatRoomUsers(byte[] body, int targetUid, String[] identOut) {
        try {
            YYBufferReader r = new YYBufferReader(body);
            r.readInt(); r.readInt(); r.readLong();
            int cnt = r.readInt();
            boolean found = false;
            String ident = "";
            for (int i = 0; i < cnt && r.remaining() >= 20; i++) {
                r.readInt(); r.readInt(); r.readLong();
                int u = r.readInt();
                Map<String, String> udata = r.readMapStringString();
                if (u == targetUid) {
                    found = true;
                    ident = udata.getOrDefault("ident", "0");
                }
            }
            if (r.hasRemaining()) r.readByte();
            if (r.hasRemaining()) r.readByte();
            int total = r.remaining() >= 4 ? r.readInt() : cnt;
            if (identOut != null && identOut.length > 0) identOut[0] = ident;
            return new int[]{found ? 1 : 0, total, cnt};
        } catch (Exception e) {
            return new int[]{0, -1, 0};
        }
    }

    private void handlePullChatRoomUsersResponse(long roomId, int watcherUid, byte[] body, ActiveRoomSession session) {
        String[] identOut = new String[]{""};
        int[] stats = parsePullChatRoomUsers(body, watcherUid, identOut);
        boolean found = stats[0] == 1;
        int total = stats[1];
        if (session != null) {
            if (total >= 0) session.roomTotalViewers = total;
            if (found) {
                session.viewerListConfirmed = true;
                session.viewerIdent = identOut[0];
            }
        }
        if (liveRoomEventListener != null) {
            liveRoomEventListener.onViewerPresenceUpdate(roomId, watcherUid, total, found, identOut[0]);
        }
    }

    /**
     * Bounded per-session packet queue. Several queues (notably rpcResponseQueue, which receives every packet without a
     * dedicated route) are only drained by occasional request/response flows, so on a long-lived room socket an
     * unbounded queue grows for as long as the session lives. When full, the oldest packet is dropped: these queues
     * only ever serve "the response to the request I just sent", and every consumer clears or polls fresh.
     */
    public static final class DropOldestQueue<E> extends java.util.concurrent.LinkedBlockingQueue<E> {
        public DropOldestQueue(int capacity) { super(capacity); }
        @Override
        public boolean offer(E e) {
            while (!super.offer(e)) {
                if (super.poll() == null) return false;
            }
            return true;
        }
    }

    static final int SESSION_QUEUE_CAPACITY = 512;

    public class ActiveRoomSession {
        public final String accountId;
        public volatile long roomId;
        public volatile int ownerUid = 0;
        public final int uid;
        public final String userName;
        public final String deviceId;
        public final String connectedHost;
        public final LinkdTransport transport;
        public final java.util.concurrent.locks.ReentrantLock writeLock = new java.util.concurrent.locks.ReentrantLock();
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> rpcResponseQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> finishCondQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> directoryQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> profileQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> walletQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> takeAwardQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        public final java.util.concurrent.BlockingQueue<RawLinkdPacket> giftQueue = new DropOldestQueue<>(SESSION_QUEUE_CAPACITY);
        /** True once BIGO pushed PCS_GlobalKick / PCS_ImKick (34839 / 1047) on this socket: never auto-reconnect it. */
        public volatile boolean kickedByProvider = false;
        public volatile boolean isAlive = true;
        public volatile boolean busyWithRpc = false;
        public volatile boolean manualWatch = false;
        public volatile boolean lotteryWaiting = false;
        public volatile boolean viewerListConfirmed = false;
        public volatile String viewerIdent = "";
        public volatile boolean joinBroadcastConfirmed = false;
        public volatile int roomTotalViewers = -1;
        public volatile long connectedAt = System.currentTimeMillis();
        public volatile long lastActivity = System.currentTimeMillis();
        private Thread heartbeatWorker;
        private volatile boolean closed = false;

        public ActiveRoomSession(String accountId, long roomId, int uid, String userName, String deviceId, String connectedHost, LinkdTransport transport) {
            this.accountId = accountId;
            this.roomId = roomId;
            this.uid = uid;
            this.userName = userName;
            this.deviceId = deviceId;
            this.connectedHost = connectedHost;
            this.transport = transport;
        }

        private void handleSubPacket(int subUri, byte[] subBody) {
            if (subBody == null || subBody.length == 0) return;
            try {
                if (subUri == com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.URI) { // 337135
                    lotteryWaiting = false;
                    com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify prizeNotify =
                            com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new YYBufferReader(subBody));
                    logger.info("[MobileLinkdClient] Received live PSC_RoomLotteryPrizeNotify (URI 337135) in room #"
                            + roomId + ": isWin=" + prizeNotify.getIsWin() + ", actId=" + prizeNotify.getActId()
                            + ", prizeNum=" + prizeNotify.getPrizeNum() + ", finishPeopleNum=" + prizeNotify.getFinishPeopleNum());
                    if (prizeNotifyListener != null) {
                        prizeNotifyListener.onPrizeNotify(accountId, uid, prizeNotify);
                    }
                } else if (subUri == com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.URI) { // 336367
                    com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popupRes =
                            com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(subBody));
                    if (prizeNotifyListener != null) {
                        prizeNotifyListener.onRafflePopup(accountId, uid, popupRes);
                    }
                } else if (subUri == com.bigoplatform.protocol.PCS_GetRoomLotteryRes.URI) { // 571119
                    com.bigoplatform.protocol.PCS_GetRoomLotteryRes awardRes =
                            com.bigoplatform.protocol.PCS_GetRoomLotteryRes.unmarshall(new YYBufferReader(subBody));
                    logger.info("[MobileLinkdClient] Received live PCS_GetRoomLotteryRes (URI 571119) in room #"
                            + roomId + ": resCode=" + awardRes.getResCode() + ", seqId=" + awardRes.getSeqId());
                } else if (subUri == com.bigoplatform.protocol.PSC_NoCondRoomLotteryEndNfy.URI) { // 573167
                    lotteryWaiting = false;
                    com.bigoplatform.protocol.PSC_NoCondRoomLotteryEndNfy endNfy =
                            com.bigoplatform.protocol.PSC_NoCondRoomLotteryEndNfy.unmarshall(new YYBufferReader(subBody));
                    logger.info("[MobileLinkdClient] Received live PSC_NoCondRoomLotteryEndNfy (URI 573167) in room #"
                            + roomId + ": actId=" + endNfy.getActId() + ", resCode=" + endNfy.getResCode());
                } else if (subUri == com.bigoplatform.protocol.PSC_RoomLotteryStartNotify.URI) { // 335855
                    // APK reference: sg.bigo.live.lotterytools.LotteryToolsPresenter
                    // On receiving PSC_RoomLotteryStartNotify (URI 335855), Android immediately sends
                    // PCS_RoomLotteryGetRafflePopupReq (URI 336111) to get full lottery details.
                    com.bigoplatform.protocol.PSC_RoomLotteryStartNotify startNotify =
                            com.bigoplatform.protocol.PSC_RoomLotteryStartNotify.unmarshall(new YYBufferReader(subBody));
                    logger.info("[ActiveRoomSession] PSC_RoomLotteryStartNotify (URI 335855) in room #"
                            + roomId + ": actId=" + startNotify.getActId()
                            + ", drawCountdown=" + startNotify.getDrawCountdown());
                    int popupAnchorUid = ownerUid > 0 ? ownerUid : uid;
                    try {
                        com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq popReq =
                                new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(
                                        (int)(System.currentTimeMillis() & 0x7FFFFFFF), popupAnchorUid, roomId);
                        writeLock.lock();
                        try {
                            transport.write(popReq.toFramedPacket());
                        } finally {
                            writeLock.unlock();
                        }
                        logger.info("[ActiveRoomSession] Auto-dispatched PCS_RoomLotteryGetRafflePopupReq (URI 336111)"
                                + " for actId=" + startNotify.getActId()
                                + ", anchorUid=" + popupAnchorUid + ", room=" + roomId);
                    } catch (Exception ex) {
                        logger.warning("[ActiveRoomSession] Failed to auto-dispatch popup req for actId="
                                + startNotify.getActId() + ": " + ex.getMessage());
                    }
                }
            } catch (Exception ignored) {
            }
        }

        public void startHeartbeat() {
            heartbeatWorker = Thread.ofVirtual().name("linkd-room-" + accountId + "-" + roomId).start(() -> {
                long lastPingAt = System.currentTimeMillis();
                while (isAlive && transport != null && transport.isConnected()) {
                    try {
                        long now = System.currentTimeMillis();
                        if (now - lastPingAt >= 15000) {
                            byte[] pingFrame = buildRoomPingPacket((int) (System.currentTimeMillis() & 0x7FFFFFFF), roomId);
                            writeLock.lock();
                            try {
                                transport.write(pingFrame);
                            } finally {
                                writeLock.unlock();
                            }
                            lastPingAt = now;
                            lastActivity = now;
                        }

                        // Continuous non-blocking reader loop: drains URI 5001 (PChatRoomBroadcastReq),
                        // URI 337135 (PSC_RoomLotteryPrizeNotify), and RPC replies (URI 4745, 750473, 336879)
                        transport.setReadTimeout(1000);
                        try {
                            byte[] firstByte = new byte[1];
                            int r0 = transport.read(firstByte, 0, 1);
                            if (r0 < 0) {
                                logger.fine("[ActiveRoomSession] Heartbeat EOF received from Linkd (r0=" + r0 + ") for " + uid + "_" + roomId);
                                break; // EOF
                            }
                            if (r0 == 1) {
                                transport.setReadTimeout(2500);
                                byte[] restHeader = readExact(transport, 9);
                                if (restHeader == null) {
                                    logger.fine("[ActiveRoomSession] Heartbeat null restHeader for " + uid + "_" + roomId);
                                    break;
                                }
                                byte[] hdr = new byte[10];
                                hdr[0] = firstByte[0];
                                System.arraycopy(restHeader, 0, hdr, 1, 9);
                                YYBufferReader hr = new YYBufferReader(hdr);
                                int pLen = hr.readInt();
                                int pUri = hr.readInt();
                                short pCode = hr.readShort();
                                if (pLen > 10 && pLen <= 524288) {
                                    byte[] pBody = readExact(transport, pLen - 10);
                                    if (pBody == null) {
                                        logger.fine("[ActiveRoomSession] Heartbeat null pBody for " + uid + "_" + roomId);
                                        break;
                                    }
                                    lastActivity = System.currentTimeMillis();
                                    if (pUri != 34839 && pUri != 1047) {
                                        SessionVerificationRegistry.touchAlive(uid, "Live room socket traffic (room #" + roomId + ")");
                                    }

                                    if (pUri == 5001) { // PChatRoomBroadcastReq (server->client room push container)
                                        if (pBody.length >= 22) {
                                            YYBufferReader br = new YYBufferReader(pBody);
                                            int bFromUid = br.readInt();
                                            int bSeq = br.readInt();
                                            long bRoomId = br.readLong();
                                            int subUri = br.readInt();
                                            byte[] subPayload = br.readByteArray();
                                            if (ownerUid == 0 && bFromUid != 0 && bFromUid != uid && subUri == 2056585) {
                                                ownerUid = bFromUid;
                                                logger.info("[MobileLinkdClient] Discovered room broadcaster ownerUid=" + bFromUid
                                                        + " from PChatRoomBroadcastReq (URI 5001/2056585) in room #" + roomId);
                                            }
                                            if (subUri == com.bigoplatform.protocol.PCS_TextChatReq.URI) { // 2060425
                                                handleRoomTextBroadcast(roomId, uid, bFromUid, subPayload, this);
                                            } else {
                                                handleSubPacket(subUri, subPayload);
                                            }
                                        }
                                    } else if (pUri == 9097) { // PCS_PullChatRoomUsersRes
                                        handlePullChatRoomUsersResponse(roomId, uid, pBody, this);
                                    } else if (pUri == 34839 || pUri == 1047) { // PCS_GlobalKick / PCS_ImKick
                                        logger.info("[ActiveRoomSession] Linkd session kicked (URI " + pUri + ") for " + uid + "_" + roomId);
                                        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.KICKED, pUri,
                                                "Linkd kick on live room socket", "room #" + roomId);
                                        notifyProviderKick(uid, pUri, "live room socket, room #" + roomId);
                                        invalidateGiftCatalogCache(uid);
                                        kickedByProvider = true;
                                        break;
                                    } else if (pUri == com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.URI
                                            || pUri == 2056585) {
                                        handleSubPacket(pUri, pBody);
                                    } else if (pUri == com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.URI) {
                                        handleSubPacket(pUri, pBody);
                                        directoryQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.URI
                                            || pUri == com.bigoplatform.protocol.PCS_UserSendDanmuRes.URI
                                            || pUri == com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.URI) {
                                        rpcResponseQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_GiveGiftReqV2.RES_URI) {
                                        // P3-002 FIX: route gift ACK to dedicated giftQueue so rpcResponseQueue.clear()
                                        // in executeGenericLinkdRpc/chat paths can never discard it, and so clearing
                                        // giftQueue before a new send is safe (exclusive consumer via acquireUid lock).
                                        giftQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.URI) {
                                        finishCondQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_AppGetUserInfoRes.URI
                                            || pUri == com.bigoplatform.protocol.PCS_GetFollowCountReq.RES_URI
                                            || pUri == com.bigoplatform.protocol.PCS_AppUpdateUserInfo.RES_URI) {
                                        profileQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes.URI
                                            || pUri == com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.URI
                                            || pUri == com.bigoplatform.protocol.PCS_QryGameProgressRes.URI) {
                                        directoryQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.URI
                                            || pUri == com.bigoplatform.protocol.PCS_QryPayHistoryReq.RES_URI) {
                                        walletQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PCS_GetRoomLotteryRes.URI) {
                                        takeAwardQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    } else if (pUri == com.bigoplatform.protocol.PSC_NoCondRoomLotteryEndNfy.URI) {
                                        handleSubPacket(pUri, pBody);
                                    } else if (pUri == com.bigoplatform.protocol.PSC_RoomLotteryStartNotify.URI) { // 335855
                                        handleSubPacket(pUri, pBody);
                                    } else {
                                        rpcResponseQueue.offer(new RawLinkdPacket(pUri, pCode, pBody));
                                    }
                                }
                            }
                        } catch (SocketTimeoutException ignored) {
                            // Idle timeout: loop continues immediately to check heartbeat ping
                        }
                    } catch (Exception ex) {
                        logger.warning("[ActiveRoomSession] Heartbeat worker exception for " + uid + "_" + roomId + ": " + ex.getClass().getName() + " - " + ex.getMessage());
                        break;
                    }
                }
                isAlive = false;
                logger.info("[ActiveRoomSession] Heartbeat worker ended: isAlive=false for " + uid + "_" + roomId);
                if (!closed) {
                    // The socket loop died without an explicit close: leave the media group if the socket still allows it,
                    // so BIGO does not keep an orphaned presence that rejects the next join with 436.
                    activeRoomSessions.remove(uid + "_" + roomId, this);
                    boolean left = close(0L);
                    logger.info("[ActiveRoomSession] Cleaned up dead session " + uid + "_" + roomId + (left ? " (leave sent)" : " (socket already closed)"));
                }
            });
        }

        public void close() {
            close(0L);
        }

        /** Leaves the media group on this socket (if it is still open) and closes it. Returns true if a leave was written. */
        public boolean close(long jumpRoomId) {
            synchronized (this) {
                if (closed) return false;
                closed = true;
            }
            isAlive = false;
            if (heartbeatWorker != null && heartbeatWorker != Thread.currentThread()) {
                heartbeatWorker.interrupt();
            }
            boolean leaveSent = false;
            if (transport != null && transport.isConnected() && roomId > 0) {
                try {
                    int leaveSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                    com.bigoplatform.protocol.PCS_UserLeaveMediaGroup leaveReq =
                            new com.bigoplatform.protocol.PCS_UserLeaveMediaGroup(leaveSeq, roomId, jumpRoomId);
                    writeLock.lock();
                    try {
                        transport.write(leaveReq.toFramedPacket());
                        leaveSent = true;
                    } finally {
                        writeLock.unlock();
                    }
                    // Give the gateway a moment to read the leave before the socket goes away (no leave ack exists in our protocol set).
                    java.util.concurrent.locks.LockSupport.parkNanos(150_000_000L);
                } catch (Exception ignored) {}
            }
            logger.info("[RoomLeave] uid=" + uid + " room=" + roomId + " jump=" + jumpRoomId + " leaveSent=" + leaveSent);
            if (transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
            return leaveSent;
        }

        /** Closes the socket without a leave: only for a session superseded by a newer socket in the same room. */
        public void closeSocketOnly() {
            synchronized (this) {
                if (closed) return;
                closed = true;
            }
            isAlive = false;
            if (heartbeatWorker != null && heartbeatWorker != Thread.currentThread()) {
                heartbeatWorker.interrupt();
            }
            if (transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
    }

    private final Map<String, ActiveRoomSession> activeRoomSessions = new java.util.concurrent.ConcurrentHashMap<>();

    /** Live (isAlive) room sessions per room id, for status reporting. Read-only. */
    public Map<String, Integer> liveRoomSessionCountsByRoom() {
        Map<String, Integer> out = new java.util.TreeMap<>();
        for (ActiveRoomSession s : activeRoomSessions.values()) {
            if (s != null && s.isAlive) out.merge(String.valueOf(s.roomId), 1, Integer::sum);
        }
        return out;
    }
    // Operator room holds: uid -> {roomId, untilMs}. A held room session is never closed by a room switch.
    private final Map<Integer, long[]> roomHolds = new java.util.concurrent.ConcurrentHashMap<>();

    public void holdUidInRoom(int uid, long roomId, long untilMs) {
        if (uid <= 0 || roomId <= 0) return;
        long[] prev = roomHolds.put(uid, new long[] { roomId, untilMs });
        if (prev != null && prev[0] != roomId) {
            ActiveRoomSession old = activeRoomSessions.get(uid + "_" + prev[0]);
            if (old != null) old.manualWatch = false;
        }
        ActiveRoomSession s = activeRoomSessions.get(uid + "_" + roomId);
        if (s != null) s.manualWatch = true;
    }

    public void releaseUidHold(int uid) {
        long[] h = roomHolds.remove(uid);
        if (h != null) {
            ActiveRoomSession s = activeRoomSessions.get(uid + "_" + h[0]);
            if (s != null) s.manualWatch = false;
        }
    }

    public long heldRoomForUid(int uid) {
        long[] h = roomHolds.get(uid);
        if (h == null) return 0L;
        if (System.currentTimeMillis() > h[1]) {
            releaseUidHold(uid);
            return 0L;
        }
        return h[0];
    }

    public boolean isUidHeldInRoom(int uid, long roomId) {
        return roomId > 0 && heldRoomForUid(uid) == roomId;
    }

    public long holdUntilForUid(int uid) {
        long[] h = roomHolds.get(uid);
        return h != null ? h[1] : 0L;
    }

    public boolean isRoomSessionAlive(int uid, long roomId) {
        ActiveRoomSession s = activeRoomSessions.get(uid + "_" + roomId);
        return s != null && s.isAlive && s.transport != null && s.transport.isConnected();
    }

    public ActiveRoomSession findActiveSessionForUid(int uid) {
        for (ActiveRoomSession s : activeRoomSessions.values()) {
            if (s != null && s.uid == uid && s.isAlive && s.transport != null && s.transport.isConnected()) {
                return s;
            }
        }
        return null;
    }

    public ActiveRoomSession findManualWatchSessionForUid(int uid) {
        for (ActiveRoomSession s : activeRoomSessions.values()) {
            if (s != null && s.uid == uid && s.manualWatch && s.isAlive && s.transport != null && s.transport.isConnected()) {
                return s;
            }
        }
        return null;
    }

    public void closeOtherRoomSessionsForUid(int uid, long keepRoomId) {
        for (Map.Entry<String, ActiveRoomSession> entry : activeRoomSessions.entrySet()) {
            ActiveRoomSession s = entry.getValue();
            if (s != null && s.uid == uid && s.roomId != keepRoomId) {
                // Only operator-watched/held rooms are preserved (the join path refuses to switch those). Every other session,
                // including a stale lotteryWaiting one, gets an explicit leave here: BIGO allows one Linkd connection per uid and
                // drops the older socket the moment a new one logs in, which would otherwise orphan its room presence (-> 436).
                if (s.manualWatch || isUidHeldInRoom(s.uid, s.roomId)) {
                    continue;
                }
                activeRoomSessions.remove(entry.getKey());
                s.close(keepRoomId);
                logger.info("[MobileLinkdClient] Closed previous room channel " + entry.getKey() + " (left media group " + s.roomId + ") before switching UID " + uid + " to room #" + keepRoomId);
            }
        }
    }

    public void setSessionManualWatch(int uid, long roomId, boolean manualWatch) {
        ActiveRoomSession s = activeRoomSessions.get(uid + "_" + roomId);
        if (s != null) {
            s.manualWatch = manualWatch;
        }
    }

    public void destroyActiveSession(String accountId) {
        if (accountId == null) return;
        try {
            int parsedUid = Integer.parseInt(accountId.trim());
            if (parsedUid > 0) {
                invalidateGiftCatalogCache(parsedUid);
            }
        } catch (NumberFormatException ignored) {}
        for (Map.Entry<String, ActiveRoomSession> entry : activeRoomSessions.entrySet()) {
            ActiveRoomSession s = entry.getValue();
            if (s != null) {
                boolean isMatch = (s.accountId != null && s.accountId.equals(accountId))
                        || entry.getKey().startsWith(accountId + "_")
                        || String.valueOf(s.uid).equals(accountId);
                if (isMatch) {
                    activeRoomSessions.remove(entry.getKey());
                    invalidateGiftCatalogCache(s.uid);
                    s.close(0L);
                    logger.info("[MobileLinkdClient] Destroyed active session channel for " + accountId);
                }
            }
        }
    }

    /**
     * True only if {@code uid} appears in {@code accountId} as a whole numeric token - i.e. not merely as a
     * run of digits embedded inside a longer number. Plain {@link String#contains(CharSequence)} on a bare uid
     * string can false-positive match the wrong session: e.g. accountId "local_acc_1234567_8" contains the
     * digits of an unrelated uid "234567" as a substring even though it has nothing to do with that account.
     * Delimiting on non-digit boundaries (start/end of string, or any non-digit character) keeps the uid
     * fallback match exact-token-only, so closeRoomSession/destroyActiveSession can never tear down a
     * different account's live room session due to a coincidental digit overlap.
     */
    private static boolean containsUidToken(String accountId, int uid) {
        if (accountId == null || uid <= 0) return false;
        String uidStr = String.valueOf(uid);
        int idx = 0;
        while ((idx = accountId.indexOf(uidStr, idx)) >= 0) {
            boolean leftOk = idx == 0 || !Character.isDigit(accountId.charAt(idx - 1));
            int endIdx = idx + uidStr.length();
            boolean rightOk = endIdx == accountId.length() || !Character.isDigit(accountId.charAt(endIdx));
            if (leftOk && rightOk) return true;
            idx = endIdx;
        }
        return false;
    }

    public void closeRoomSession(String accountId, long roomId) {
        if (accountId != null && !accountId.isBlank()) {
            for (Map.Entry<String, ActiveRoomSession> entry : activeRoomSessions.entrySet()) {
                ActiveRoomSession s = entry.getValue();
                if (s != null && s.roomId == roomId) {
                    boolean isMatch = (s.accountId != null && s.accountId.equals(accountId))
                            || entry.getKey().startsWith(accountId + "_")
                            || String.valueOf(s.uid).equals(accountId)
                            || (containsUidToken(accountId, s.uid) && entry.getKey().startsWith(s.uid + "_"));
                    if (isMatch) {
                        activeRoomSessions.remove(entry.getKey());
                        invalidateGiftCatalogCache(s.uid);
                        s.close(0L);
                        logger.info("[MobileLinkdClient] Closed persistent live room channel for account " + accountId + " (" + entry.getKey() + ")");
                    }
                }
            }
        } else {
            for (Map.Entry<String, ActiveRoomSession> entry : activeRoomSessions.entrySet()) {
                ActiveRoomSession s = entry.getValue();
                if (s != null && s.roomId == roomId) {
                    activeRoomSessions.remove(entry.getKey());
                    invalidateGiftCatalogCache(s.uid);
                    s.close(0L);
                    logger.info("[MobileLinkdClient] Closed persistent live room channel for " + entry.getKey());
                }
            }
        }
    }

    public void closeRoomSession(int uid, long roomId) {
        if (uid > 0) {
            invalidateGiftCatalogCache(uid);
            String key = uid + "_" + roomId;
            ActiveRoomSession s = activeRoomSessions.remove(key);
            if (s != null) {
                s.close(0L);
                logger.info("[MobileLinkdClient] Closed persistent live room channel for uid " + uid + " (" + key + ")");
            }
        }
    }

    /** Shutdown path: leave every active room so a Java restart does not orphan presence on BIGO. */
    public int closeAllRoomSessions(long maxMillis) {
        java.util.List<ActiveRoomSession> all = new java.util.ArrayList<>(activeRoomSessions.values());
        activeRoomSessions.clear();
        java.util.concurrent.atomic.AtomicInteger left = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.Semaphore limit = new java.util.concurrent.Semaphore(64);
        java.util.List<Thread> threads = new java.util.ArrayList<>();
        for (ActiveRoomSession s : all) {
            threads.add(Thread.ofVirtual().start(() -> {
                try {
                    limit.acquire();
                    try {
                        if (s.close(0L)) left.incrementAndGet();
                    } finally {
                        limit.release();
                    }
                } catch (InterruptedException ignored) {}
            }));
        }
        long deadline = System.currentTimeMillis() + maxMillis;
        for (Thread t : threads) {
            long rem = deadline - System.currentTimeMillis();
            if (rem <= 0) break;
            try { t.join(rem); } catch (InterruptedException ie) { break; }
        }
        logger.info("[Shutdown] Sent leave for " + left.get() + " of " + all.size() + " room sessions");
        return left.get();
    }

    public boolean isRoomSessionActive(int uid, long roomId) {
        if (uid > 0) {
            String key = uid + "_" + roomId;
            ActiveRoomSession s = activeRoomSessions.get(key);
            if (s != null && s.isAlive && s.transport != null && s.transport.isConnected()) {
                return true;
            }
            for (ActiveRoomSession sess : activeRoomSessions.values()) {
                if (sess != null && sess.uid == uid && sess.roomId == roomId && sess.isAlive && sess.transport != null && sess.transport.isConnected()) {
                    return true;
                }
            }
        }
        return false;
    }

    public boolean isRoomSessionActive(String accountId, long roomId) {
        // P-SESSKEY-001 FIX: activeRoomSessions is always keyed by "<uid>_<roomId>", never by the
        // application accountId, so a direct map lookup on "accountId_roomId" can never hit (false
        // negative -> dashboard could show a live account as disconnected). Scan by the session's
        // own accountId/uid instead, same matching rule already used by closeRoomSession/destroyActiveSession.
        if (accountId == null || accountId.isBlank()) return false;
        String trimmed = accountId.trim();
        for (ActiveRoomSession s : activeRoomSessions.values()) {
            if (s == null || s.roomId != roomId || !s.isAlive || s.transport == null || !s.transport.isConnected()) continue;
            boolean isMatch = (s.accountId != null && s.accountId.equals(trimmed)) || String.valueOf(s.uid).equals(trimmed);
            if (isMatch) return true;
        }
        return false;
    }

    public static class ChatDispatchResult {
        public boolean isConnected = false;
        public boolean isAuthenticated = false;
        public boolean requestTransmitted = false;
        public int resCode = -1;
        public com.bigoplatform.protocol.PCS_UserSendDanmuRes response = null;
        public com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes broadcastRes = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
        public String connectedHost = null;
        public int bytesSent = 0;
    }

    /**
     * Executes Linkd gateway session establishment (URI 512279 / URI 512791).
     * Connects over TCP to assigned Linkd servers, handshakes with PCS_PrepareLoginLinkd and PCS_LoginLinkd.
     */
    public LinkdSessionResult executeLinkdSession(
            List<LinkdServerAddress> linkdServers,
            int uid,
            byte[] sessionCookie,
            String deviceId,
            String countryCode,
            AuthenticationDiagnostics.AccountAuthReport report) {
        return executeLinkdSession(linkdServers, uid, sessionCookie, null, deviceId, countryCode, report);
    }

    public LinkdSessionResult executeLinkdSession(
            List<LinkdServerAddress> linkdServers,
            int uid,
            byte[] sessionCookie,
            byte[] serviceToken,
            String deviceId,
            String countryCode,
            AuthenticationDiagnostics.AccountAuthReport report) {
        return executeLinkdSession(linkdServers, uid, null, sessionCookie, serviceToken, null, 0, (short) 0, 0, deviceId, countryCode, report);
    }

    public LinkdSessionResult executeLinkdSession(
            List<LinkdServerAddress> linkdServers,
            int uid,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            AuthenticationDiagnostics.AccountAuthReport report) {
        return executeLinkdSession(linkdServers, uid, null, sessionCookie, serviceToken, securityToken, clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, report);
    }

    private LinkdSessionResult executeLinkdSessionImpl(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            AuthenticationDiagnostics.AccountAuthReport report) {

        LinkdSessionResult result = new LinkdSessionResult();
        result.uid = uid;
        long startNano = System.nanoTime();
        long startTime = System.currentTimeMillis();

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers provided by LBS.";
            result.state = AuthenticationState.CONNECTION_FAILED;
            return result;
        }

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }

        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);

        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;

        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            transport = reusedSession.transport;
            keepSocketOpen = true;
            result.connectedHost = reusedSession.connectedHost;
            result.isConnected = true;
            result.isAuthenticated = true;
            result.resCode = 200;
            result.state = AuthenticationState.AUTHENTICATED_MOBILE;
            try {
                reusedSession.directoryQueue.clear();
                // Restored to the last known-good request (Dec 2: ~1,260 multiplexed requests with the account's own uid,
                // every one answered with actList=20). The 2026-12-06 08:54 change to the room ownerUid had no
                // production evidence behind it and is reverted.
                com.bigoplatform.protocol.PCS_RoomLotteryGetActListReq actReq =
                        new com.bigoplatform.protocol.PCS_RoomLotteryGetActListReq(nextDirectorySeqId(), uid);
                byte[] actFrame = actReq.toFramedPacket();
                com.bigoplatform.protocol.PCS_AppGetUserInfoReq uReq =
                        new com.bigoplatform.protocol.PCS_AppGetUserInfoReq(20050, uid);
                byte[] uFrame = uReq.toFramedPacket();

                boolean directoryAllowed = isDirectoryRequestAllowed();
                reusedSession.writeLock.lock();
                try {
                    if (directoryAllowed) transport.write(actFrame);
                    transport.write(uFrame);
                } finally {
                    reusedSession.writeLock.unlock();
                }
                if (directoryAllowed) {
                    logger.info("[MobileLinkdClient] Multiplexed PCS_RoomLotteryGetActListReq (URI 479727) on active room session for UID " + uid);
                } else {
                    logger.info("[MobileLinkdClient] Skipped PCS_RoomLotteryGetActListReq (URI 479727) for UID " + uid + ": operator emergency pause active (automated directory discovery off).");
                }

                int expectedPopups = 0;
                long deadline = System.currentTimeMillis() + 6000;
                while (System.currentTimeMillis() < deadline) {
                    long rem = Math.max(50, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = reusedSession.directoryQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    int qUri = pkt.uri;
                    byte[] qBody = pkt.body;
                    if (qUri == com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes.URI) {
                        result.lotteryActListRes = com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(qBody));
                        result.directoryRequestPath = "MULTIPLEXED_ON_ROOM_SESSION";
                        logger.info("[MobileLinkdClient] Received live PCS_RoomLotteryGetActListRes (URI 479983): resCode="
                                + result.lotteryActListRes.getResCode()
                                + ", actList=" + result.lotteryActListRes.getActList().size()
                                + ", buttonVisible=" + result.lotteryActListRes.getButtonVisible()
                                + ", userInBlackList=" + result.lotteryActListRes.getUserInBlackList()
                                + ", anchorInBlackWhiteList=" + result.lotteryActListRes.getAnchorInBlackWhiteList()
                                + ", uid=" + uid + ", path=in-room"
                                + ", webUrl=" + result.lotteryActListRes.getWebUrl());
                        List<com.bigoplatform.protocol.RoomLotteryActMember> members = result.lotteryActListRes.getActList();
                        expectedPopups = Math.min(60, members.size());
                        deadline = Math.max(deadline, System.currentTimeMillis() + Math.max(3500, expectedPopups * 250));
                        reusedSession.writeLock.lock();
                        try {
                            for (int pIdx = 0; pIdx < expectedPopups; pIdx++) {
                                com.bigoplatform.protocol.RoomLotteryActMember m = members.get(pIdx);
                                com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq popReq =
                                        new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(
                                                20100 + pIdx,
                                                m.getAnchorUid(),
                                                m.getRoomId(),
                                                2,
                                                1
                                        );
                                transport.write(popReq.toFramedPacket());
                            }
                            int targetAnchorUid = !members.isEmpty() ? members.get(0).getAnchorUid() : uid;
                            com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req cfgReq =
                                    new com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req();
                            cfgReq.setSeqId(20201);
                            cfgReq.setUid(uid);
                            cfgReq.setRoleType((byte) 2);
                            cfgReq.setVersion(33);
                            cfgReq.setFlag((byte) 0);
                            cfgReq.setRoomtype((short) 2);
                            cfgReq.setAnchorUid(targetAnchorUid);
                            cfgReq.setIsPrivate((byte) 0);
                            cfgReq.setClientVersion("6.55.2");
                            cfgReq.setPlat(0);
                            cfgReq.setAbFlag((byte) 1);
                            cfgReq.setCliVer(6616);
                            cfgReq.getOthers().put("langCode", "en");
                            transport.write(cfgReq.toAuthenticFramedPacket());

                            com.bigoplatform.protocol.PCS_QryGameProgressReq progReq =
                                    new com.bigoplatform.protocol.PCS_QryGameProgressReq(20202, targetAnchorUid);
                            transport.write(progReq.toFramedPacket());
                        } finally {
                            reusedSession.writeLock.unlock();
                        }
                        if (expectedPopups == 0 && result.playCenterCfgRes != null && result.gameProgressRes != null) {
                            break;
                        }
                    } else if (qUri == com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.URI) {
                        com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popupRes =
                                com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(qBody));
                        result.rafflePopupResList.add(popupRes);
                        if (result.lotteryActListRes != null
                                && result.rafflePopupResList.size() >= expectedPopups
                                && result.playCenterCfgRes != null
                                && result.gameProgressRes != null) {
                            break;
                        }
                    } else if (qUri == com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.URI) {
                        result.playCenterCfgRes = com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.unmarshallAuthentic(new YYBufferReader(qBody));
                        if (result.lotteryActListRes != null
                                && result.rafflePopupResList.size() >= expectedPopups
                                && result.gameProgressRes != null) {
                            break;
                        }
                    } else if (qUri == com.bigoplatform.protocol.PCS_AppGetUserInfoRes.URI) {
                        result.userInfoRes = com.bigoplatform.protocol.PCS_AppGetUserInfoRes.unmarshall(new YYBufferReader(qBody));
                    } else if (qUri == com.bigoplatform.protocol.PCS_QryGameProgressRes.URI) {
                        result.gameProgressRes = com.bigoplatform.protocol.PCS_QryGameProgressRes.unmarshall(new YYBufferReader(qBody));
                        if (result.lotteryActListRes != null
                                && result.rafflePopupResList.size() >= expectedPopups
                                && result.playCenterCfgRes != null) {
                            break;
                        }
                    }
                }
            } catch (Exception ex) {
                logger.fine("[MobileLinkdClient] Multiplexed directory query finished: " + ex.getMessage());
            } finally {
                result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            }
            return result;
        }

        try {
            if (!keepSocketOpen) {
                boolean connected = false;
                String lastConnectError = null;

                serverLoop:
                for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                    for (int port : s.getPorts()) {
                        LinkdTransport t = null;
                        try {
                            t = transportFactory.createTransport();
                            t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                            t.setReadTimeout(READ_TIMEOUT_MS);
                            transport = t;
                            result.connectedHost = s.getIp() + ":" + port;
                            result.isConnected = true;
                            connected = true;
                            break serverLoop;
                        } catch (Exception ce) {
                            lastConnectError = "Connection failed to Linkd " + s.getIp() + ":" + port + " (" + ce.getMessage() + ")";
                            if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                        }
                    }
                }

                if (!connected) {
                    result.state = AuthenticationState.CONNECTION_FAILED;
                    result.failureReason = lastConnectError != null ? lastConnectError : "Unable to establish TCP connection to Linkd gateways.";
                    if (report != null) {
                        report.recordStage(
                            AuthenticationDiagnostics.StageName.TRANSPORT_FAILURE,
                            true,
                            AuthenticationDiagnostics.StageStatus.CONNECTION_FAILED,
                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                            result.failureReason,
                            startTime,
                            System.currentTimeMillis(),
                            0L
                        );
                    }
                    return result;
                }

                logger.info("[MobileLinkdClient] Connected to Linkd gateway: " + result.connectedHost + " (userName=" + com.bigoplatform.util.LogMask.maskId(resolvedUserName) + ", uid=" + uid + ")");

                // Frame and send PCS_PrepareLoginLinkd (URI 512279)
                byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
byte[] prepFrame = YYBufferWriter.framePacket(512279, prepReqBody);
                transport.write(prepFrame);

                if (report != null) {
                    report.recordStage(
                        AuthenticationDiagnostics.StageName.AUTHORIZED_REQUEST_SUBMITTED,
                        true,
                        AuthenticationDiagnostics.StageStatus.SUCCESS,
                        AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                        "Dispatched PCS_PrepareLoginLinkd (512279) to " + result.connectedHost + " (" + prepFrame.length + " bytes, userName=" + com.bigoplatform.util.LogMask.maskId(resolvedUserName) + ")",
                        startTime,
                        System.currentTimeMillis(),
                        0L
                    );
                }

                // Read response for PCS_PrepareLoginLinkd
                byte[] prepHeader = readExact(transport, 10);
                if (prepHeader != null) {
                    YYBufferReader hr = new YYBufferReader(prepHeader);
                    int respLen = hr.readInt();
                    int respUri = hr.readInt();
                    short respRes = hr.readShort();

                    if (respLen > 10 && respLen <= 65536) {
                        byte[] prepRespBody = readExact(transport, respLen - 10);
                        if (prepRespBody != null) {
                            YYBufferReader br = new YYBufferReader(prepRespBody);
                            int rUid = br.readInt();
                            int rCode = br.readInt();
                            result.resCode = rCode;
                            logger.info("[MobileLinkdClient] Linkd PrepareLoginLinkd reply: uri=" + respUri + ", rUid=" + rUid + ", rCode=" + rCode);
                            if (rCode == 200 || rCode == 0) {
                                SessionVerificationRegistry.markVerified(uid, "PrepareLoginLinkd reply (URI " + respUri + ")", rCode);
                            } else {
                                SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_REJECTED, rCode,
                                        "PrepareLoginLinkd reply (URI " + respUri + ")", "Linkd refused the vaulted session");
                            }

                            if (rCode == 200 || rCode == 0) {
                                YYBufferWriter loginWriter = new YYBufferWriter();
                                loginWriter.writeString(countryCode != null ? countryCode : "LB");
                                byte[] loginFrame = YYBufferWriter.framePacket(512791, loginWriter.toByteArray());
                                transport.write(loginFrame);

                                // Wait for PCS_LoginLinkdRes (URI 513047) before sending PCS_RoomLotteryGetActListReq (479727).
                                // Sending 479727 before 513047 completes causes Linkd to ignore the RPC or close the socket.
                                LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "PCS_RoomLotteryGetActListReq");
                                if (loginAck.accepted) {
                                    result.isAuthenticated = true;
                                    result.state = AuthenticationState.AUTHENTICATED_MOBILE;
                                    if (report != null) {
                                        report.recordStage(
                                            AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                                            true,
                                            AuthenticationDiagnostics.StageStatus.SUCCESS,
                                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                                            "PCS_PrepareLoginLinkdRes (URI 512535) 200 OK & PCS_LoginLinkdRes (URI 513047) resCode=" + loginAck.resCode
                                        );
                                        report.recordStage(
                                            AuthenticationDiagnostics.StageName.MOBILE_AUTHENTICATED,
                                            true,
                                            AuthenticationDiagnostics.StageStatus.SUCCESS,
                                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                                            "Mobile Linkd gateway authoritatively confirmed session (URI 513047 resCode=" + loginAck.resCode + ")."
                                        );
                                    }
                                } else {
                                    result.isAuthenticated = false;
                                    result.resCode = loginAck.resCode;
                                    result.failureReason = loginAck.failureReason;
                                    if (loginAck.resCode == 527 || loginAck.resCode == 535) {
                                        result.state = AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION;
                                    } else {
                                        result.state = AuthenticationState.SERVER_REJECTED;
                                    }
                                    if (report != null) {
                                        report.recordStage(
                                            AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                                            loginAck.received,
                                            AuthenticationDiagnostics.StageStatus.SERVER_REJECTED,
                                            AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                                            loginAck.failureReason
                                        );
                                    }
                                }
                            } else {
                                result.resCode = rCode;
                                if (rCode == 527) {
                                    result.failureReason = "Linkd gateway rejected login with rCode 527 (result_code=22 cookie/session validation failed in PCS_PrepareLoginLinkd)";
                                    result.state = AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION;
                                } else if (rCode == 535) {
                                    result.failureReason = "Linkd gateway rejected login with rCode 535 (result_code=40 security packet / anti-ban check)";
                                    result.state = AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION;
                                } else {
                                    result.failureReason = "Linkd gateway responded with status code " + rCode;
                                    result.state = AuthenticationState.SERVER_REJECTED;
                                }
                                if (report != null) {
                                    report.recordStage(
                                        AuthenticationDiagnostics.StageName.SERVER_RESPONSE_RECEIVED,
                                        true,
                                        AuthenticationDiagnostics.StageStatus.SERVER_REJECTED,
                                        AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY,
                                        "PCS_PrepareLoginLinkdRes (URI 512535) code: " + rCode + ((rCode == 527 || rCode == 535) ? " [BLOCKED_BY_EXTERNAL_AUTHORIZATION]" : "")
                                    );
                                }
                            }
                        }
                    }
                }
            }

            if (transport != null && result.isAuthenticated) {
                try {
                        transport.setReadTimeout(2500);
                        com.bigoplatform.protocol.PCS_RoomLotteryGetActListReq actReq =
                                new com.bigoplatform.protocol.PCS_RoomLotteryGetActListReq(nextDirectorySeqId(), uid);
                        byte[] actFrame = actReq.toFramedPacket();
                        if (isDirectoryRequestAllowed()) {
                            transport.write(actFrame);
                            logger.info("[MobileLinkdClient] Dispatched live PCS_RoomLotteryGetActListReq (URI 479727, " + actFrame.length + " bytes) on authenticated Linkd socket");
                        } else {
                            logger.info("[MobileLinkdClient] Skipped PCS_RoomLotteryGetActListReq (URI 479727) for UID " + uid + ": operator emergency pause active (automated directory discovery off).");
                        }

                        com.bigoplatform.protocol.PCS_AppGetUserInfoReq uReq =
                                new com.bigoplatform.protocol.PCS_AppGetUserInfoReq(20050, uid);
                        byte[] uFrame = uReq.toFramedPacket();
                        transport.write(uFrame);

                        int expectedPopups = 0;
                        int maxPackets = 15;
                        for (int qIdx = 0; qIdx < maxPackets; qIdx++) {
                            byte[] qHdr = readExact(transport, 10);
                            if (qHdr == null) {
                                logger.info("[MobileLinkdClient] qHdr returned null (connection closed or read 0) on qIdx=" + qIdx);
                                break;
                            }
                            YYBufferReader qhr = new YYBufferReader(qHdr);
                            int qLen = qhr.readInt();
                            int qUri = qhr.readInt();
                            logger.fine("[MobileLinkdClient] Linkd incoming packet qIdx=" + qIdx + ", URI=" + qUri + ", len=" + qLen);
                            if (qLen > 10 && qLen <= 131072) {
                                byte[] qBody = readExact(transport, qLen - 10);
                                if (qBody == null) break;
                                if (qUri == 513047) {
                                    YYBufferReader lbr = new YYBufferReader(qBody);
                                    int loginCode = lbr.readInt();
                                    logger.info("[MobileLinkdClient] Received PCS_LoginLinkdRes (URI 513047): loginCode=" + loginCode);
                                    if (loginCode == 200 || loginCode == 0) {
                                        SessionVerificationRegistry.markVerified(uid, "PCS_LoginLinkdRes (URI 513047)", loginCode);
                                    } else {
                                        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_REJECTED, loginCode,
                                                "PCS_LoginLinkdRes (URI 513047)", "Linkd login answered with non-200 code");
                                    }
                                } else if (qUri == com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes.URI) {
                                    result.lotteryActListRes = com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(qBody));
                                    result.directoryRequestPath = "FRESH_LINKD_SOCKET";
                                    logger.info("[MobileLinkdClient] Received live PCS_RoomLotteryGetActListRes (URI 479983): resCode="
                                            + result.lotteryActListRes.getResCode()
                                            + ", actList=" + result.lotteryActListRes.getActList().size()
                                            + ", buttonVisible=" + result.lotteryActListRes.getButtonVisible()
                                            + ", userInBlackList=" + result.lotteryActListRes.getUserInBlackList()
                                            + ", anchorInBlackWhiteList=" + result.lotteryActListRes.getAnchorInBlackWhiteList()
                                            + ", uid=" + uid + ", path=fresh"
                                            + ", webUrl=" + result.lotteryActListRes.getWebUrl());
                                    List<com.bigoplatform.protocol.RoomLotteryActMember> members = result.lotteryActListRes.getActList();
                                    expectedPopups = Math.min(5, members.size());
                                    maxPackets = Math.max(15, expectedPopups + 5);
                                    for (int pIdx = 0; pIdx < expectedPopups; pIdx++) {
                                        com.bigoplatform.protocol.RoomLotteryActMember m = members.get(pIdx);
                                        com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq popReq =
                                                new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(
                                                        20100 + pIdx,
                                                        m.getAnchorUid(),
                                                        m.getRoomId(),
                                                        2,
                                                        1
                                                );
                                        transport.write(popReq.toFramedPacket());
                                    }
                                    int targetAnchorUid = !members.isEmpty() ? members.get(0).getAnchorUid() : uid;
                                    com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req cfgReq =
                                            new com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req();
                                    cfgReq.setSeqId(20201);
                                    cfgReq.setUid(uid);
                                    cfgReq.setRoleType((byte) 2);
                                    cfgReq.setVersion(33);
                                    cfgReq.setFlag((byte) 0);
                                    cfgReq.setRoomtype((short) 2);
                                    cfgReq.setAnchorUid(targetAnchorUid);
                                    cfgReq.setIsPrivate((byte) 0);
                                    cfgReq.setClientVersion("6.55.2");
                                    cfgReq.setPlat(0);
                                    cfgReq.setAbFlag((byte) 1);
                                    cfgReq.setCliVer(6616);
                                    cfgReq.getOthers().put("langCode", "en");
                                    transport.write(cfgReq.toAuthenticFramedPacket());

                                    com.bigoplatform.protocol.PCS_QryGameProgressReq progReq =
                                            new com.bigoplatform.protocol.PCS_QryGameProgressReq(20202, targetAnchorUid);
                                    transport.write(progReq.toFramedPacket());

                                    if (expectedPopups == 0 && result.playCenterCfgRes != null && result.gameProgressRes != null) {
                                        break;
                                    }
                                } else if (qUri == com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.URI) {
                                    com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popupRes =
                                            com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(qBody));
                                    result.rafflePopupResList.add(popupRes);
                                    if (result.lotteryActListRes != null
                                            && result.rafflePopupResList.size() >= expectedPopups
                                            && result.playCenterCfgRes != null
                                            && result.gameProgressRes != null) {
                                        break;
                                    }
                                } else if (qUri == com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.URI) {
                                    com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify prizeNotify =
                                            com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new YYBufferReader(qBody));
                                    if (prizeNotifyListener != null) {
                                        prizeNotifyListener.onPrizeNotify(reusedSession != null ? reusedSession.accountId : String.valueOf(uid), uid, prizeNotify);
                                    }
                                } else if (qUri == com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.URI) {
                                    result.playCenterCfgRes = com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.unmarshallAuthentic(new YYBufferReader(qBody));
                                    if (result.lotteryActListRes != null
                                            && result.rafflePopupResList.size() >= expectedPopups
                                            && result.gameProgressRes != null) {
                                        break;
                                    }
                                } else if (qUri == com.bigoplatform.protocol.PCS_AppGetUserInfoRes.URI) {
                                    result.userInfoRes = com.bigoplatform.protocol.PCS_AppGetUserInfoRes.unmarshall(new YYBufferReader(qBody));
                                } else if (qUri == com.bigoplatform.protocol.PCS_QryGameProgressRes.URI) {
                                    result.gameProgressRes = com.bigoplatform.protocol.PCS_QryGameProgressRes.unmarshall(new YYBufferReader(qBody));
                                    if (result.lotteryActListRes != null
                                            && result.rafflePopupResList.size() >= expectedPopups
                                            && result.playCenterCfgRes != null) {
                                        break;
                                    }
                                }
                            }
                        }
                    } catch (Exception queryEx) {
                        logger.info("[MobileLinkdClient] Post-login Linkd RPC read exception: " + queryEx.toString());
                    }
            }

        } catch (Exception e) {
            result.failureReason = "Linkd gateway exception: " + e.getMessage();
            result.state = AuthenticationState.CONNECTION_FAILED;
        } finally {
            if (reusedSession != null) {
                reusedSession.busyWithRpc = false;
            }
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }

        return result;
    }

    /**
     * Executes real condition finish dispatch over authenticated Linkd TCP socket.
     * Aligned with PCS_RoomLotteryFinishCondReq (URI 336623) and PCS_RoomLotteryFinishCondRes (URI 336879).
     */
    public FinishConditionDispatchResult executeFinishCondition(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq finishReq) {
        return executeFinishCondition(
                linkdServers, uid, userName, String.valueOf(uid), String.valueOf(uid),
                sessionCookie, serviceToken, securityToken, clientIp, proxySwitch, proxyTimestamp,
                deviceId, countryCode, finishReq
        );
    }

    private FinishConditionDispatchResult executeFinishConditionImpl(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            String accountId,
            String senderNickname,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq finishReq) {

        FinishConditionDispatchResult result = new FinishConditionDispatchResult();
        long startNano = System.nanoTime();

        if (finishReq == null) {
            result.failureReason = "Null finishReq.";
            return result;
        }

        long targetRoom = finishReq.getRoomId();
        String sessionKey = uid + "_" + targetRoom;
        String resolvedAccountId = (accountId != null && !accountId.isEmpty()) ? accountId : String.valueOf(uid);
        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        String resolvedNick = (senderNickname != null && !senderNickname.isEmpty()) ? senderNickname : resolvedUserName;

        ActiveRoomSession manualWatchSession = findManualWatchSessionForUid(uid);
        ActiveRoomSession activeSession = activeRoomSessions.get(sessionKey);
        if (activeSession == null || !activeSession.isAlive || activeSession.transport == null || !activeSession.transport.isConnected()) {
            RoomEnterResult enterRes = executeEnterLiveRoomImpl(
                    linkdServers, uid, userName, resolvedAccountId, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, targetRoom,
                    finishReq != null ? finishReq.getAnchorUid() : 0
            );
            activeSession = activeRoomSessions.get(sessionKey);
        }
        LinkdTransport transport = null;
        boolean reuseSameRoomSession = false;

        if (activeSession != null && activeSession.isAlive && activeSession.transport != null && activeSession.transport.isConnected()) {
            transport = activeSession.transport;
            result.connectedHost = activeSession.connectedHost;
            result.isConnected = true;
            result.isAuthenticated = true;
            reuseSameRoomSession = true;
        }

        try {
            if (reuseSameRoomSession && activeSession != null) {
                activeSession.finishCondQueue.clear();
                int anchorOwnerUid = finishReq.getAnchorUid() != 0 ? finishReq.getAnchorUid() : activeSession.ownerUid;
                activeSession.writeLock.lock();
                try {
                    // Only send public chat for password lotteries if we are in the same room or not manually watching a different live room
                    boolean sentChatForPasskey = false;
                    if (finishReq.getContent() != null && !finishReq.getContent().trim().isEmpty()
                            && (activeSession.roomId == targetRoom || !activeSession.manualWatch)) {
                        int chatSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                        com.bigoplatform.protocol.PCS_TextChatReq textReq =
                                new com.bigoplatform.protocol.PCS_TextChatReq(chatSeq, uid, resolvedNick, finishReq.getContent().trim(), anchorOwnerUid);
                        com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq broadcastReq =
                                com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq.wrapTextChat(uid, chatSeq, targetRoom, textReq);
                        byte[] chatBytes = broadcastReq.toFramedPacket();
                        transport.write(chatBytes);
                        result.bytesSent += chatBytes.length;
                        sentChatForPasskey = true;
                    }
                    if (sentChatForPasskey) {
                        // Allow BIGO chat service to index the passkey message before FinishCondReq checks it (prevents resCode=408)
                        try { Thread.sleep(450); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
                    }
                    byte[] reqPacket = finishReq.toFramedPacket();
                    transport.write(reqPacket);
                    result.requestTransmitted = true;
                    result.bytesSent += reqPacket.length;
                    logger.info("[MobileLinkdClient] Multiplexed PCS_RoomLotteryFinishCondReq (URI 336623, "
                            + reqPacket.length + " bytes, actId=" + finishReq.getActId()
                            + ", roomId=" + targetRoom + ") on active Linkd socket " + result.connectedHost);

                    com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq popReq =
                            new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(
                                    finishReq.getSeqId() + 1,
                                    finishReq.getAnchorUid(),
                                    targetRoom,
                                    2,
                                    1
                            );
                    transport.write(popReq.toFramedPacket());
                } finally {
                    activeSession.writeLock.unlock();
                }
                long listenDeadline = System.currentTimeMillis() + 5500;
                while (System.currentTimeMillis() < listenDeadline) {
                    long rem = Math.max(50, listenDeadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = activeSession.finishCondQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.URI) {
                        result.response = com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.unmarshall(new YYBufferReader(pkt.body));
                        result.resCode = result.response.getResCode();
                        result.evidence = "PCS_RoomLotteryFinishCondRes (URI 336879) resCode=" + result.resCode;
                        logger.info("[MobileLinkdClient] Received live PCS_RoomLotteryFinishCondRes (URI 336879): resCode="
                                + result.resCode + ", actId=" + result.response.getActId() + ", seqId=" + result.response.getSeqId());
                        if (result.resCode == 200 || result.resCode == 0) {
                            activeSession.lotteryWaiting = true;
                        }
                        break;
                    }
                }
                if (result.resCode == 408 && activeSession.isAlive && transport.isConnected()) {
                    try { Thread.sleep(700); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
                    activeSession.finishCondQueue.clear();
                    int retrySeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                    activeSession.writeLock.lock();
                    try {
                        if (finishReq.getContent() != null && !finishReq.getContent().trim().isEmpty()) {
                            com.bigoplatform.protocol.PCS_TextChatReq textReq2 =
                                    new com.bigoplatform.protocol.PCS_TextChatReq(retrySeq, uid, resolvedNick, finishReq.getContent().trim(), anchorOwnerUid);
                            com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq bReq2 =
                                    com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq.wrapTextChat(uid, retrySeq, targetRoom, textReq2);
                            byte[] cb2 = bReq2.toFramedPacket();
                            transport.write(cb2);
                            result.bytesSent += cb2.length;
                            try { Thread.sleep(350); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); }
                        }
                        com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq retryReq =
                                new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq(
                                        retrySeq + 1,
                                        finishReq.getAnchorUid(),
                                        targetRoom,
                                        finishReq.getShareRoom(),
                                        finishReq.getContent(),
                                        finishReq.getActId()
                                );
                        byte[] retryBytes = retryReq.toFramedPacket();
                        transport.write(retryBytes);
                        result.bytesSent += retryBytes.length;
                    } finally {
                        activeSession.writeLock.unlock();
                    }
                    long retryDeadline = System.currentTimeMillis() + 4500;
                    while (System.currentTimeMillis() < retryDeadline) {
                        long rem2 = Math.max(50, retryDeadline - System.currentTimeMillis());
                        RawLinkdPacket pkt2 = activeSession.finishCondQueue.poll(rem2, java.util.concurrent.TimeUnit.MILLISECONDS);
                        if (pkt2 == null) break;
                        if (pkt2.uri == com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.URI) {
                            result.response = com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.unmarshall(new YYBufferReader(pkt2.body));
                            result.resCode = result.response.getResCode();
                            result.evidence = "PCS_RoomLotteryFinishCondRes (URI 336879) retry resCode=" + result.resCode;
                            logger.info("[MobileLinkdClient] Retry PCS_RoomLotteryFinishCondRes (URI 336879): resCode="
                                    + result.resCode + ", actId=" + result.response.getActId());
                            if (result.resCode == 200 || result.resCode == 0) {
                                activeSession.lotteryWaiting = true;
                            }
                            break;
                        }
                    }
                }
                if (result.response == null) {
                    // V89: never fabricate an acknowledgement. The request was written to the socket, but BIGO has
                    // not answered with PCS_RoomLotteryFinishCondRes (URI 336879). Report exactly that.
                    result.resCode = -1;
                    result.evidence = "LINKD_DISPATCHED_NO_REPLY_336879";
                    result.failureReason = "Packet transmitted over the authenticated Linkd socket, but no PCS_RoomLotteryFinishCondRes (URI 336879) arrived in the listen window.";
                }
                return result;
            }

            if (linkdServers == null || linkdServers.isEmpty()) {
                result.failureReason = "No assigned Linkd gateway servers.";
                return result;
            }

            if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
                deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
            }

            boolean connected = false;
            String lastConnectError = null;

            serverLoop:
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = s.getIp() + ":" + port;
                        result.isConnected = true;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = "Connection failed to Linkd " + s.getIp() + ":" + port + " (" + ce.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }

            if (!connected) {
                result.failureReason = lastConnectError != null ? lastConnectError : "Unable to connect to Linkd gateways.";
                return result;
            }

            // Step 1: PCS_PrepareLoginLinkd (URI 512279)
            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);

            byte[] prepFrame = YYBufferWriter.framePacket(512279, prepReqBody);
            transport.write(prepFrame);

            // Read PCS_PrepareLoginLinkdRes
            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                short rCode = phr.readShort();

                if (respUri == 512535 && rCode == 200) {
                    byte[] prepRespBody = readExact(transport, respLen - 10);
                    if (prepRespBody != null && prepRespBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepRespBody);
                        int respUid = pr.readInt();
                        int respRes = pr.readInt();
                        if (respRes != 200) {
                            logger.warning("[MobileLinkdClient] PCS_PrepareLoginLinkd rejected by server in finishCondition: resCode=" + respRes);
                            result.failureReason = "PCS_PrepareLoginLinkd rejected by server: resCode=" + respRes;
                            result.resCode = respRes;
                            return result;
                        }
                    }
                    // Step 2: PCS_LoginLinkd (URI 512791)
                    YYBufferWriter loginWriter = new YYBufferWriter();
                    loginWriter.writeString(countryCode != null ? countryCode : "LB");
                    byte[] loginFrame = YYBufferWriter.framePacket(512791, loginWriter.toByteArray());
                    transport.write(loginFrame);
                    result.isAuthenticated = true;

                    // Wait for PCS_UserJoinMediaGroupRes (15747) cleanly before submitting condition/chat
                    if (manualWatchSession == null || manualWatchSession.roomId == targetRoom) {
                        int joinSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                        com.bigoplatform.protocol.PCS_UserJoinMediaGroup joinReq =
                                new com.bigoplatform.protocol.PCS_UserJoinMediaGroup(joinSeq, targetRoom, deviceId);
                        transport.write(joinReq.toFramedPacket());
                        transport.write(buildJoinChannel2Packet(joinSeq + 1, uid, targetRoom, clientIp, countryCode));
                        transport.write(buildRoomPingPacket(joinSeq + 2, targetRoom));
                        transport.setReadTimeout(2000);
                        long jDeadline = System.currentTimeMillis() + 2500;
                        while (System.currentTimeMillis() < jDeadline) {
                            byte[] jh;
                            try { jh = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                            if (jh == null) break;
                            YYBufferReader jhr = new YYBufferReader(jh);
                            int jLen = jhr.readInt(), jUri = jhr.readInt(); jhr.readShort();
                            if (jLen > 10 && jLen <= 131072) {
                                byte[] jb = readExact(transport, jLen - 10);
                                if (jb == null) break;
                                if (jUri == com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.URI) {
                                    com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes jRes =
                                            com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.unmarshall(new YYBufferReader(jb));
                                    if (jRes.getResCode() != 0 && jRes.getResCode() != 200) {
                                        result.resCode = jRes.getResCode();
                                        result.failureReason = "PCS_UserJoinMediaGroupRes rejected room join with resCode=" + jRes.getResCode();
                                        return result;
                                    }
                                    break;
                                }
                            }
                        }
                    }
                } else {
                    result.failureReason = "Linkd login handshake rejected with code " + rCode;
                    return result;
                }
            }

            if (transport != null && result.isAuthenticated) {
                if (finishReq.getContent() != null && !finishReq.getContent().trim().isEmpty()) {
                    int chatSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                    com.bigoplatform.protocol.PCS_TextChatReq textReq =
                            new com.bigoplatform.protocol.PCS_TextChatReq(chatSeq, uid, resolvedNick, finishReq.getContent().trim(), finishReq.getAnchorUid());
                    com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq broadcastReq =
                            com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq.wrapTextChat(uid, chatSeq, targetRoom, textReq);
                    byte[] chatBytes = broadcastReq.toFramedPacket();
                    transport.write(chatBytes);
                    result.bytesSent += chatBytes.length;
                }

                // Step 4: Transmit PCS_RoomLotteryFinishCondReq (URI 336623)
                byte[] reqPacket = finishReq.toFramedPacket();
                transport.write(reqPacket);
                result.requestTransmitted = true;
                result.bytesSent += reqPacket.length;
                logger.info("[MobileLinkdClient] Dispatched live PCS_RoomLotteryFinishCondReq (URI 336623, "
                        + reqPacket.length + " bytes, actId=" + finishReq.getActId()
                        + ", roomId=" + targetRoom + ") to Linkd " + result.connectedHost);

                // Also query raffle popup (URI 336111) to refresh condFinish & drawCountdown
                com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq popReq =
                        new com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupReq(
                                finishReq.getSeqId() + 1,
                                finishReq.getAnchorUid(),
                                targetRoom,
                                2,
                                1
                        );
                transport.write(popReq.toFramedPacket());

                // Step 5: Listen for incoming packets (up to 3.0s)
                transport.setReadTimeout(3000);
                long listenDeadline = System.currentTimeMillis() + 3000;
                try {
                    while (System.currentTimeMillis() < listenDeadline) {
                        byte[] pktHeader = readExact(transport, 10);
                        if (pktHeader == null) break;
                        YYBufferReader rdr = new YYBufferReader(pktHeader);
                        int pLen = rdr.readInt();
                        int pUri = rdr.readInt();
                        short pCode = rdr.readShort();

                        if (pLen > 10 && pLen <= 131072) {
                            byte[] pBody = readExact(transport, pLen - 10);
                            if (pBody == null) break;
                            if (pUri == com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.URI) { // 336879
                                result.response = com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes.unmarshall(new YYBufferReader(pBody));
                                result.resCode = result.response.getResCode();
                                result.evidence = "PCS_RoomLotteryFinishCondRes (URI 336879) resCode=" + result.resCode;
                                logger.info("[MobileLinkdClient] Received live PCS_RoomLotteryFinishCondRes (URI 336879): resCode="
                                        + result.resCode + ", actId=" + result.response.getActId() + ", seqId=" + result.response.getSeqId());
                                if (result.rafflePopup != null) break;
                            } else if (pUri == com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.URI) { // 336367
                                com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popupRes =
                                        com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(pBody));
                                result.rafflePopup = popupRes;
                                result.condFinish = popupRes.getCondFinish();
                                result.meetCondNum = popupRes.getMeetCondNum();
                                logger.info("[MobileLinkdClient] Received live PCS_RoomLotteryGetRafflePopupRes (URI 336367): condFinish="
                                        + result.condFinish + ", meetCondNum=" + result.meetCondNum);
                                if (prizeNotifyListener != null) {
                                    prizeNotifyListener.onRafflePopup(resolvedAccountId, uid, popupRes);
                                }
                                if (result.response != null) break;
                            } else if (pUri == com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.URI) { // 337135
                                com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify prizeNotify =
                                        com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new YYBufferReader(pBody));
                                if (prizeNotifyListener != null) {
                                    prizeNotifyListener.onPrizeNotify(resolvedAccountId, uid, prizeNotify);
                                }
                            } else if (pUri == 5001 && pBody.length >= 22) {
                                YYBufferReader br = new YYBufferReader(pBody);
                                br.readInt();
                                br.readInt();
                                br.readLong();
                                int subUri = br.readInt();
                                byte[] subPayload = br.readByteArray();
                                if (subPayload != null && subUri == com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.URI) {
                                    com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify prizeNotify =
                                            com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new YYBufferReader(subPayload));
                                    if (prizeNotifyListener != null) {
                                        prizeNotifyListener.onPrizeNotify(resolvedAccountId, uid, prizeNotify);
                                    }
                                }
                            }
                        }
                    }
                } catch (SocketTimeoutException ignored) {
                }

                if (result.response == null) {
                    // V89: never fabricate an acknowledgement. The request was written to the socket, but BIGO has
                    // not answered with PCS_RoomLotteryFinishCondRes (URI 336879). Report exactly that.
                    result.resCode = -1;
                    result.evidence = "LINKD_DISPATCHED_NO_REPLY_336879";
                    result.failureReason = "Packet transmitted over the authenticated Linkd socket, but no PCS_RoomLotteryFinishCondRes (URI 336879) arrived in the listen window.";
                }
            }
        } catch (Exception ex) {
            result.failureReason = "Linkd socket exception during finishCondition: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!reuseSameRoomSession && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    /**
     * Executes authentic Live Room Entry over authenticated Linkd TCP socket.
     * Aligned with sg.bigo.live.room.proto.PCS_UserJoinMediaGroup (URI 15491)
     * and PCS_UserJoinMediaGroupRes (URI 15747).
     * Maintains a persistent live room socket so the account stays visible in the audience seat list!
     */
    private RoomEnterResult executeEnterLiveRoomImpl(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            String accountId,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            long roomId,
            int initialOwnerUid) {

        RoomEnterResult result = new RoomEnterResult();
        long startNano = System.nanoTime();
        String sessionKey = uid + "_" + roomId;
        // P-SESSKEY-001 FIX: ActiveRoomSession.accountId must carry the caller's real application
        // account identifier (e.g. localAccountId), never the BIGO display name/uid, so that
        // closeRoomSession(String,long)/destroyActiveSession(String)/isRoomSessionActive(String,long)
        // actually match the session they were asked to act on instead of silently no-oping.
        final String resolvedAccountId = (accountId != null && !accountId.isBlank()) ? accountId.trim() : String.valueOf(uid);

        // Check if persistent session already exists and is active
        ActiveRoomSession existingSession = activeRoomSessions.get(sessionKey);
        if (existingSession != null && existingSession.isAlive && existingSession.transport != null && existingSession.transport.isConnected()) {
            if (initialOwnerUid > 0 && existingSession.ownerUid == 0) {
                existingSession.ownerUid = initialOwnerUid;
            }
            result.isConnected = true;
            result.isAuthenticated = true;
            result.requestTransmitted = true;
            result.resCode = 200;
            result.isSessionPersistent = true;
            result.joinVerified = true;
            result.connectedHost = existingSession.connectedHost;
            result.evidence = "Active Linkd Room Presence Channel (UID " + uid + " in Room #" + roomId + ", Host " + existingSession.connectedHost + ")";
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            logger.info("[MobileLinkdClient] Reusing active persistent room session for " + sessionKey);
            return result;
        }

        if (existingSession != null) {
            // Dead or half-open session for this exact room: leave on it (if its socket still allows) before opening a new one.
            activeRoomSessions.remove(sessionKey, existingSession);
            existingSession.close(0L);
        }

        // A held/watched session in another room would be silently dropped by BIGO if we logged in a second socket.
        for (ActiveRoomSession other : activeRoomSessions.values()) {
            if (other != null && other.uid == uid && other.roomId != roomId && other.isAlive
                    && (other.manualWatch || isUidHeldInRoom(other.uid, other.roomId))) {
                result.failureReason = "UID " + uid + " is held/watched in room #" + other.roomId
                        + "; not opening a second Linkd connection (BIGO drops the older one).";
                result.evidence = result.failureReason;
                logger.info("[MobileLinkdClient] Join to room #" + roomId + " skipped: " + result.failureReason);
                return result;
            }
        }

        // Close any previous room sessions for this UID so BIGO Linkd does not reject with resCode=436
        closeOtherRoomSessionsForUid(uid, roomId);

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }

        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;

        try {
            boolean connected = false;
            String lastConnectError = null;

            serverLoop:
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = s.getIp() + ":" + port;
                        result.isConnected = true;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = "Connection failed to Linkd " + s.getIp() + ":" + port + " (" + ce.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }

            if (!connected) {
                result.failureReason = lastConnectError != null ? lastConnectError : "Unable to connect to Linkd gateways.";
                return result;
            }

            // Step 1: PCS_PrepareLoginLinkd (URI 512279)
            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);

            byte[] prepFrame = YYBufferWriter.framePacket(512279, prepReqBody);
            transport.write(prepFrame);

            // Read PCS_PrepareLoginLinkdRes
            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                short rCode = phr.readShort();

                if (respUri == 512535 && rCode == 200) {
                    byte[] prepRespBody = readExact(transport, respLen - 10);
                    if (prepRespBody != null && prepRespBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepRespBody);
                        int respUid = pr.readInt();
                        int respRes = pr.readInt();
                        if (respRes != 200) {
                            logger.warning("[MobileLinkdClient] PCS_PrepareLoginLinkd rejected by server: resCode=" + respRes);
                            result.resCode = respRes;
                            if (respRes == 527) {
                                result.failureReason = "Linkd gateway rejected session cookie with rCode 527 (LINKD_LOGIN_FAIL_INVALID_COOKIE: Session cookie invalid or expired). Re-authentication required.";
                                result.state = AuthenticationState.SESSION_EXPIRED;
                            } else if (respRes == 528) {
                                result.failureReason = "Linkd gateway rejected user auth with rCode 528 (LINKD_LOGIN_FAIL_USER_AUTH_FAIL).";
                                result.state = AuthenticationState.SERVER_REJECTED;
                            } else if (respRes == 535) {
                                result.failureReason = "Linkd gateway rejected login with rCode 535 (Anti-abuse / Hardware Attestation Required).";
                                result.state = AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION;
                            } else {
                                result.failureReason = "PCS_PrepareLoginLinkd rejected by server: resCode=" + respRes;
                                result.state = AuthenticationState.SERVER_REJECTED;
                            }
                            return result;
                        }
                    }
                    // Step 2: PCS_LoginLinkd (URI 512791)
                    YYBufferWriter loginWriter = new YYBufferWriter();
                    loginWriter.writeString(countryCode != null ? countryCode : "LB");
                    byte[] loginFrame = YYBufferWriter.framePacket(512791, loginWriter.toByteArray());
                    transport.write(loginFrame);

                    // Wait for PCS_LoginLinkdRes (URI 513047) before dispatching room-entry packets
                    // (BIGO Linkd asynchronously pushes 607511, 36505, then 513047; sending 15491/5064 early triggers URI 34839 kick).
                    transport.setReadTimeout(5000);
                    long loginAckDeadline = System.currentTimeMillis() + 5000;
                    boolean loginAckReceived = false;
                    while (System.currentTimeMillis() < loginAckDeadline && !loginAckReceived) {
                        try {
                            byte[] lh = readExact(transport, 10);
                            if (lh == null) break;
                            YYBufferReader lhr = new YYBufferReader(lh);
                            int lLen = lhr.readInt();
                            int lUri = lhr.readInt();
                            if (lLen > 10 && lLen <= 131072) {
                                byte[] lBody = readExact(transport, lLen - 10);
                                if (lUri == 513047) {
                                    loginAckReceived = true;
                                    int roomLoginCode = (lBody != null && lBody.length >= 4) ? new YYBufferReader(lBody).readInt() : -1;
                                    logger.info("[MobileLinkdClient] PCS_LoginLinkdRes (513047) received â€” Linkd session ready for room #" + roomId
                                            + " (loginCode=" + roomLoginCode + ")");
                                    if (roomLoginCode == 200 || roomLoginCode == 0) {
                                        SessionVerificationRegistry.markVerified(uid, "PCS_LoginLinkdRes (URI 513047)", roomLoginCode);
                                    } else if (roomLoginCode > 0) {
                                        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_REJECTED, roomLoginCode,
                                                "PCS_LoginLinkdRes (URI 513047)", "Linkd login answered with non-200 code before room entry");
                                    }
                                } else if (lUri == 34839 || lUri == 1047) {
                                    result.resCode = lUri;
                                    result.failureReason = "Kicked by BIGO Linkd (URI " + lUri + ") during Linkd login handshake";
                                    SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.KICKED, lUri,
                                            "Linkd kick during login handshake", "room #" + roomId);
                                    notifyProviderKick(uid, lUri, "login handshake, room #" + roomId);
                                    return result;
                                }
                            } else if (lUri == 513047) {
                                loginAckReceived = true;
                            }
                        } catch (SocketTimeoutException ste) {
                            logger.warning("[MobileLinkdClient] Timed out waiting for PCS_LoginLinkdRes (513047) before room entry");
                            break;
                        }
                    }
                    if (!loginAckReceived) {
                        // Entry continues as before (the join response decides), but the session is not recorded as verified.
                        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT, null,
                                "PCS_LoginLinkdRes (URI 513047) not received within 5s", "room #" + roomId);
                    }

                    result.isAuthenticated = true;

                    // Step 3: Authentic APK Live Room Entry Sequence (CheckLoginLiveRoom + UserJoinMediaGroup + PJoinChannel2 + RoomPing)
                    int baseSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                    com.bigoplatform.protocol.PCS_CheckLoginLiveRoom checkReq =
                            new com.bigoplatform.protocol.PCS_CheckLoginLiveRoom(baseSeq, roomId, uid, deviceId, countryCode != null ? countryCode : "LB");
                    transport.write(checkReq.toFramedPacket());

                    com.bigoplatform.protocol.PCS_UserJoinMediaGroup joinReq =
                            new com.bigoplatform.protocol.PCS_UserJoinMediaGroup(baseSeq + 1, roomId, deviceId);
                    byte[] joinPacket = joinReq.toFramedPacket();
                    transport.write(joinPacket);
                    transport.write(buildJoinChannel2Packet(baseSeq + 2, uid, roomId, clientIp, countryCode));
                    transport.write(buildRoomPingPacket(baseSeq + 3, roomId));
                    result.requestTransmitted = true;
                    result.bytesSent += joinPacket.length;

                    logger.info("[MobileLinkdClient] Dispatched APK room entry (15491/5064/791/2060937, gid="
                            + roomId + ", uid=" + uid + ") to Linkd " + result.connectedHost);

                    // Wait for PCS_UserJoinMediaGroupRes (URI 15747) strictly
                    transport.setReadTimeout(1500);
                    long listenDeadline = System.currentTimeMillis() + 5000;
                    int discoveredOwnerUid = initialOwnerUid;
                    while (System.currentTimeMillis() < listenDeadline) {
                        byte[] pktHdr = null;
                        try {
                            pktHdr = readExact(transport, 10);
                        } catch (SocketTimeoutException ste) {
                            break;
                        }
                        if (pktHdr == null) break;
                        YYBufferReader phr2 = new YYBufferReader(pktHdr);
                        int pLen = phr2.readInt();
                        int pUri = phr2.readInt();
                        phr2.readShort();
                        if (pLen > 10 && pLen <= 131072) {
                            byte[] pBody = readExact(transport, pLen - 10);
                            if (pBody == null) break;
                            if (pUri == com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.URI) { // 15747
                                result.joinResponse = com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.unmarshall(new YYBufferReader(pBody));
                                result.resCode = result.joinResponse.getResCode();
                                if (discoveredOwnerUid == 0 && result.joinResponse.getOwnerUid() != 0) {
                                    discoveredOwnerUid = result.joinResponse.getOwnerUid();
                                }
                                result.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=" + result.resCode + " (Audience Presence Registered)";
                                logger.info("[MobileLinkdClient] Received official audience PCS_UserJoinMediaGroupRes (URI 15747): resCode="
                                        + result.resCode + ", gid=" + result.joinResponse.getGid() + ", ownerUid=" + discoveredOwnerUid);
                                break;
                            } else if (pUri == 5001 && pBody.length >= 22) { // PChatRoomBroadcastReq
                                YYBufferReader br = new YYBufferReader(pBody);
                                int bFromUid = br.readInt();
                                br.readInt();
                                br.readLong();
                                int subUri = br.readInt();
                                byte[] subPayload = br.readByteArray();
                                if (discoveredOwnerUid == 0 && bFromUid != 0 && bFromUid != uid && subUri == 2056585) {
                                    discoveredOwnerUid = bFromUid;
                                }
                                if (subUri == com.bigoplatform.protocol.PCS_TextChatReq.URI) {
                                    com.bigoplatform.protocol.PCS_TextChatReq tc = com.bigoplatform.protocol.PCS_TextChatReq.unmarshall(new YYBufferReader(subPayload));
                                    if (tc.getUid() == uid && (tc.getFlag() == 37 || tc.getFlag() == 134)) {
                                        result.joinBroadcastConfirmed = true;
                                    }
                                    handleRoomTextBroadcast(roomId, uid, bFromUid, subPayload, null);
                                }
                            } else if (pUri == com.bigoplatform.protocol.PCS_CheckLoginLiveRoomRes.URI) { // 2061193
                                result.response = com.bigoplatform.protocol.PCS_CheckLoginLiveRoomRes.unmarshall(new YYBufferReader(pBody));
                                logger.fine("[MobileLinkdClient] Received live PCS_CheckLoginLiveRoomRes (URI 2061193): resCode=" + result.response.getResCode());
                            } else if (pUri == 34839 || pUri == 1047) {
                                result.resCode = pUri;
                                result.failureReason = "Kicked by BIGO Linkd (URI " + pUri + ") during room entry";
                                SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.KICKED, pUri,
                                        "Linkd kick during room entry", "room #" + roomId);
                                notifyProviderKick(uid, pUri, "room entry, room #" + roomId);
                                break;
                            }
                        }
                    }

                    if (result.joinResponse != null) {
                        result.resCode = result.joinResponse.getResCode();
                        if (result.resCode == 0 || result.resCode == 200) {
                            result.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=" + result.resCode
                                    + " (APK Join Confirmed on Linkd " + result.connectedHost + ")";
                            result.joinVerified = true;
                            SessionVerificationRegistry.markVerified(uid, "PCS_UserJoinMediaGroupRes (URI 15747) room #" + roomId, result.resCode);
                        } else if (result.resCode == 436) {
                            result.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=436 (Room Restricted / Fan-Club-Only or Session Conflict)";
                            result.failureReason = result.evidence;
                            result.joinVerified = false;
                        } else {
                            result.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=" + result.resCode;
                            result.failureReason = result.evidence;
                            result.joinVerified = false;
                        }
                    } else if (result.failureReason == null) {
                        result.resCode = -1;
                        result.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) NOT received from BIGO for Room #" + roomId + " (room may be ended or unavailable)";
                        result.failureReason = result.evidence;
                        result.joinVerified = false;
                    }
                    if (!result.joinVerified) {
                        if (result.failureReason == null) result.failureReason = result.evidence;
                        logger.warning("[MobileLinkdClient] Join NOT confirmed for room #" + roomId + ": " + result.failureReason);
                        result.isConnected = false;
                        return result;
                    }

                    // Step 4: Verify live viewer-list & join broadcast visibility (URI 8841 -> 9097 & 5001/2060425)
                    try {
                        transport.write(buildPullChatRoomUsersPacket(uid, roomId));
                        transport.setReadTimeout(300);
                        long verifyDeadline = System.currentTimeMillis() + 900;
                        while (System.currentTimeMillis() < verifyDeadline) {
                            byte[] vHdr;
                            try {
                                vHdr = readExact(transport, 10);
                            } catch (SocketTimeoutException ste) {
                                continue;
                            }
                            if (vHdr == null) break;
                            YYBufferReader vhr = new YYBufferReader(vHdr);
                            int vLen = vhr.readInt();
                            int vUri = vhr.readInt();
                            vhr.readShort();
                            if (vLen > 10 && vLen <= 131072) {
                                byte[] vBody = readExact(transport, vLen - 10);
                                if (vBody == null) break;
                                if (vUri == 9097) {
                                    String[] identOut = new String[]{""};
                                    int[] stats = parsePullChatRoomUsers(vBody, uid, identOut);
                                    result.viewerListConfirmed = (stats[0] == 1);
                                    result.viewerIdent = identOut[0];
                                    if (stats[1] >= 0) result.roomTotalViewers = stats[1];
                                    if (result.viewerListConfirmed) break;
                                } else if (vUri == 5001 && vBody.length >= 22) {
                                    YYBufferReader br = new YYBufferReader(vBody);
                                    int bFromUid = br.readInt();
                                    br.readInt();
                                    br.readLong();
                                    int subUri = br.readInt();
                                    byte[] subPayload = br.readByteArray();
                                    if (subUri == com.bigoplatform.protocol.PCS_TextChatReq.URI) {
                                        com.bigoplatform.protocol.PCS_TextChatReq tc = com.bigoplatform.protocol.PCS_TextChatReq.unmarshall(new YYBufferReader(subPayload));
                                        if (tc.getUid() == uid && (tc.getFlag() == 37 || tc.getFlag() == 134)) {
                                            result.joinBroadcastConfirmed = true;
                                        }
                                        handleRoomTextBroadcast(roomId, uid, bFromUid, subPayload, null);
                                    }
                                }
                            }
                        }
                    } catch (Exception ignored) {}

                    // KEEP SOCKET OPEN FOR PERSISTENT ROOM PRESENCE!
                    ActiveRoomSession session = new ActiveRoomSession(resolvedAccountId, roomId, uid, resolvedUserName, deviceId, result.connectedHost, transport);
                    session.ownerUid = discoveredOwnerUid;
                    session.viewerListConfirmed = result.viewerListConfirmed;
                    session.viewerIdent = result.viewerIdent;
                    session.joinBroadcastConfirmed = result.joinBroadcastConfirmed;
                    session.roomTotalViewers = result.roomTotalViewers;
                    session.manualWatch = isUidHeldInRoom(uid, roomId); // held rooms are protected from room switches
                    session.startHeartbeat();
                    ActiveRoomSession prevSession = activeRoomSessions.put(sessionKey, session);
                    if (prevSession != null && prevSession != session) prevSession.closeSocketOnly(); // superseded by this socket in the same room
                    result.isSessionPersistent = true;
                    keepSocketOpen = true;
                    logger.info("[MobileLinkdClient] Kept Linkd socket alive in persistent audience channel for " + sessionKey + " (ownerUid=" + discoveredOwnerUid + ")");
                } else {
                    result.resCode = rCode;
                    if (rCode == 527) {
                        result.failureReason = "Linkd gateway rejected session with rCode 527 (LINKD_LOGIN_FAIL_INVALID_COOKIE). Session expired or invalidated upstream.";
                        result.state = AuthenticationState.SESSION_EXPIRED;
                    } else if (rCode == 535) {
                        result.failureReason = "Linkd gateway rejected session with rCode 535 (Hardware Attestation Required).";
                        result.state = AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION;
                    } else {
                        result.failureReason = "Linkd login handshake rejected with code " + rCode;
                        result.state = AuthenticationState.SERVER_REJECTED;
                    }
                }
            }
        } catch (Exception ex) {
            result.failureReason = "Linkd socket exception during enterLiveRoom: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    /**
     * Executes real Live Danmu/Chat dispatch over authenticated Linkd TCP socket.
     * Reuses the active persistent room session channel when available!
     * 1. Wrap PCS_TextChatReq (URI 2060425) with broadcaster ownerUid (c) inside PCS_ChatRoomBroadcastReq (URI 4489)
     * 2. Await PCS_ChatRoomBroadcastRes (URI 4745) via lock-free rpcResponseQueue
     */
    public ChatDispatchResult executeSendDanmuChat(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            com.bigoplatform.protocol.PCS_UserSendDanmuReq danmuReq) {

        ChatDispatchResult result = new ChatDispatchResult();
        long startNano = System.nanoTime();

        if (danmuReq == null) {
            result.failureReason = "Null danmu request.";
            return result;
        }

        long targetRoom = danmuReq.getRoomId();
        String chatText = danmuReq.getMessageText();
        String sessionKey = uid + "_" + targetRoom;
        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);

        // Ensure danmu senderUid is set to authenticated uid
        danmuReq.setSenderUid(uid);
        if (danmuReq.getUserName() == null || danmuReq.getUserName().isEmpty()) {
            danmuReq.setUserName(resolvedUserName);
        }

        // Check if persistent room session already exists for this room
        ActiveRoomSession existingSession = activeRoomSessions.get(sessionKey);
        LinkdTransport transport = null;
        boolean isDedicatedSocket = false;
        int resolvedOwnerUid = danmuReq.getOwnerUid();

        if (existingSession != null && existingSession.isAlive && existingSession.transport != null && existingSession.transport.isConnected()) {
            transport = existingSession.transport;
            result.connectedHost = existingSession.connectedHost;
            result.isConnected = true;
            result.isAuthenticated = true;
            if (resolvedOwnerUid == 0) resolvedOwnerUid = existingSession.ownerUid;
        } else {
            // Establish dedicated authenticated Linkd transport for direct live room chat dispatch
            isDedicatedSocket = true;
            if (linkdServers == null || linkdServers.isEmpty()) {
                result.failureReason = "No assigned Linkd gateway servers.";
                return result;
            }
            String resolvedDevId = deviceId;
            if (resolvedDevId == null || resolvedDevId.isEmpty() || (!resolvedDevId.matches("^[a-f0-9]{32}$") && !resolvedDevId.matches("^[0-9]{6,20}$"))) {
                resolvedDevId = md5Hex(resolvedDevId != null ? (resolvedDevId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
            }
            boolean connected = false;
            String lastConnectError = null;
            serverLoop:
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = s.getIp() + ":" + port;
                        result.isConnected = true;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = "Connection failed to Linkd " + s.getIp() + ":" + port + " (" + ce.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }
            if (!connected || transport == null) {
                result.failureReason = lastConnectError != null ? lastConnectError : "Unable to connect to Linkd gateways.";
                return result;
            }

            try {
                // Step 1: PCS_PrepareLoginLinkd (URI 512279)
                byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, resolvedDevId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
byte[] prepFrame = YYBufferWriter.framePacket(512279, prepReqBody);
                transport.write(prepFrame);

                // Read PCS_PrepareLoginLinkdRes
                byte[] prepHeader = readExact(transport, 10);
                if (prepHeader != null) {
                    YYBufferReader phr = new YYBufferReader(prepHeader);
                    int respLen = phr.readInt();
                    int respUri = phr.readInt();
                    short rCode = phr.readShort();
                    if (respUri == 512535 && rCode == 200) {
                        byte[] prepRespBody = readExact(transport, respLen - 10);
                        if (prepRespBody != null && prepRespBody.length >= 8) {
                            YYBufferReader pr = new YYBufferReader(prepRespBody);
                            int respUid = pr.readInt();
                            int respRes = pr.readInt();
                            if (respRes != 200) {
                                logger.warning("[MobileLinkdClient] PCS_PrepareLoginLinkd rejected by server in finishCondition: resCode=" + respRes);
                                result.failureReason = "PCS_PrepareLoginLinkd rejected by server: resCode=" + respRes;
                                result.resCode = respRes;
                                return result;
                            }
                        }
                        // Step 2: PCS_LoginLinkd (URI 512791)
                        YYBufferWriter loginWriter = new YYBufferWriter();
                        loginWriter.writeString(countryCode != null ? countryCode : "LB");
                        transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                        result.isAuthenticated = true;

                        // Step 3: Audience room presence (PCS_UserJoinMediaGroup URI 15491)
                        int joinSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                        com.bigoplatform.protocol.PCS_UserJoinMediaGroup joinReq =
                                new com.bigoplatform.protocol.PCS_UserJoinMediaGroup(joinSeq, targetRoom, resolvedDevId);
                        transport.write(joinReq.toFramedPacket());
                    } else {
                        result.failureReason = "Linkd login handshake rejected with code " + rCode;
                        transport.close();
                        return result;
                    }
                } else {
                    result.failureReason = "Linkd handshake timed out (no response to PCS_PrepareLoginLinkd).";
                    transport.close();
                    return result;
                }
            } catch (Exception ex) {
                result.failureReason = "Linkd handshake exception: " + ex.getMessage();
                if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                return result;
            }
        }

        try {
            int broadcastSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            String senderNick = (danmuReq.getUserName() != null && !danmuReq.getUserName().isEmpty())
                    ? danmuReq.getUserName()
                    : resolvedUserName;
            com.bigoplatform.protocol.PCS_TextChatReq textReq =
                    new com.bigoplatform.protocol.PCS_TextChatReq(broadcastSeq, uid, senderNick, chatText, resolvedOwnerUid);
            com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq broadcastReq =
                    com.bigoplatform.protocol.PCS_ChatRoomBroadcastReq.wrapTextChat(uid, broadcastSeq, targetRoom, textReq);
            byte[] broadcastPacket = broadcastReq.toFramedPacket();

            if (isDedicatedSocket) {
                transport.write(broadcastPacket);
            } else {
                existingSession.writeLock.lock();
                try {
                    existingSession.transport.write(broadcastPacket);
                } finally {
                    existingSession.writeLock.unlock();
                }
            }

            result.requestTransmitted = true;
            result.bytesSent = broadcastPacket.length;
            logger.info("[MobileLinkdClient] Dispatched official public live chat (URI 4489/2060425, uid=" + uid
                    + ", ownerUid=" + resolvedOwnerUid + ", nick=\"" + senderNick + "\", room=" + targetRoom
                    + ", json=" + textReq.getContent() + ") to Linkd " + result.connectedHost);

            if (isDedicatedSocket) {
                transport.setReadTimeout(3000);
                long listenDeadline = System.currentTimeMillis() + 3000;
                while (System.currentTimeMillis() < listenDeadline) {
                    byte[] pktHeader = null;
                    try {
                        pktHeader = readExact(transport, 10);
                    } catch (SocketTimeoutException ste) {
                        break;
                    }
                    if (pktHeader == null) break;
                    YYBufferReader hr = new YYBufferReader(pktHeader);
                    int pLen = hr.readInt();
                    int pUri = hr.readInt();
                    short pCode = hr.readShort();
                    if (pLen > 10 && pLen <= 131072) {
                        byte[] pBody = readExact(transport, pLen - 10);
                        if (pBody == null) break;
                        if (pUri == com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.URI) { // 4745
                            result.broadcastRes = com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.unmarshall(new YYBufferReader(pBody));
                            result.resCode = result.broadcastRes.getResCode();
                            result.evidence = "PCS_ChatRoomBroadcastRes (URI 4745) resCode=" + result.resCode + (result.resCode == 0 ? " (Live Stream Chat Delivered)" : " (Live Stream Chat Rejected)");
                            logger.info("[MobileLinkdClient] Received live PCS_ChatRoomBroadcastRes (URI 4745): resCode=" + result.resCode);
                            if (result.resCode != 0 && result.resCode != 200) {
                                String errDetail = result.broadcastRes.getExtra().getOrDefault("msg",
                                        result.broadcastRes.getExtra().getOrDefault("reason",
                                                result.resCode == 1 ? "Rate limit / Cooldown or Room Restriction (resCode=1)" : ("resCode=" + result.resCode)));
                                result.failureReason = errDetail;
                            }
                            break;
                        }
                    }
                }
            } else {
                long listenDeadline = System.currentTimeMillis() + 3500;
                while (System.currentTimeMillis() < listenDeadline) {
                    long rem = Math.max(20, listenDeadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = existingSession.rpcResponseQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.URI) { // 4745
                        result.broadcastRes = com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.unmarshall(new YYBufferReader(pkt.body));
                        result.resCode = result.broadcastRes.getResCode();
                        result.evidence = "PCS_ChatRoomBroadcastRes (URI 4745) resCode=" + result.resCode + (result.resCode == 0 ? " (Live Stream Chat Delivered)" : " (Live Stream Chat Rejected)");
                        logger.info("[MobileLinkdClient] Received live PCS_ChatRoomBroadcastRes (URI 4745): resCode=" + result.resCode);
                        if (result.resCode != 0 && result.resCode != 200) {
                            String errDetail = result.broadcastRes.getExtra().getOrDefault("msg",
                                    result.broadcastRes.getExtra().getOrDefault("reason",
                                            result.resCode == 1 ? "Rate limit / Cooldown or Room Restriction (resCode=1)" : ("resCode=" + result.resCode)));
                            result.failureReason = errDetail;
                        }
                        break;
                    } else if (pkt.uri == com.bigoplatform.protocol.PCS_UserSendDanmuRes.URI) { // 750473
                        result.response = com.bigoplatform.protocol.PCS_UserSendDanmuRes.unmarshall(new YYBufferReader(pkt.body));
                        result.resCode = result.response.getResCode();
                        result.evidence = "PCS_UserSendDanmuRes (URI 750473) resCode=" + result.resCode;
                        break;
                    }
                }
            }

            if (result.broadcastRes != null) {
                result.resCode = result.broadcastRes.getResCode();
                if (result.resCode == 0 || result.resCode == 200) {
                    result.evidence = "PCS_ChatRoomBroadcastRes (URI 4745) resCode=" + result.resCode + " (Server Accepted / Chat Delivered)";
                } else {
                    result.evidence = "PCS_ChatRoomBroadcastRes (URI 4745) resCode=" + result.resCode + " (Chat Rejected by Upstream: " + (result.failureReason != null ? result.failureReason : ("resCode=" + result.resCode)) + ")";
                    if (result.failureReason == null) result.failureReason = result.evidence;
                }
            } else if (result.response != null) {
                result.resCode = result.response.getResCode();
                result.evidence = "PCS_UserSendDanmuRes (URI 750473) resCode=" + result.resCode;
            } else {
                result.resCode = -1;
                result.evidence = "LINKD_CHAT_NO_ACK_4745";
                result.failureReason = "Packet transmitted over Linkd socket, but no PCS_ChatRoomBroadcastRes (URI 4745) arrived in the listen window.";
            }
        } catch (Exception ex) {
            logger.warning("[MobileLinkdClient] executeSendDanmuChat EXCEPTION: " + ex.getMessage());
            result.failureReason = "Linkd socket exception during sendDanmuChat: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (isDedicatedSocket && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    /**
     * Executes native User Wallet query over authenticated Linkd TCP socket.
     * Aligned with sg.bigo.live.protocol.payment.PCS_GetUserMoneyV2Req (URI 268524)
     * and PCS_GetUserMoneyV2Ack (URI 268780).
     */
    private WalletQueryResult executeQueryUserWalletImpl(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode) {

        WalletQueryResult result = new WalletQueryResult();
        long startNano = System.nanoTime();

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }

        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;
        boolean authenticated = false;

        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            transport = reusedSession.transport;
            keepSocketOpen = true;
            result.connectedHost = reusedSession.connectedHost;
            try {
                reusedSession.walletQueue.clear();
                int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_GetUserMoneyV2Req moneyReq =
                        new com.bigoplatform.protocol.PCS_GetUserMoneyV2Req(seq);
                byte[] moneyPkt = moneyReq.toFramedPacket();
                reusedSession.writeLock.lock();
                try {
                    transport.write(moneyPkt);
                } finally {
                    reusedSession.writeLock.unlock();
                }
                logger.info("[MobileLinkdClient] Multiplexed PCS_GetUserMoneyV2Req (URI 268524) on active room session for UID " + uid);

                long wDeadline = System.currentTimeMillis() + 3000;
                while (true) {
                    long wRem = wDeadline - System.currentTimeMillis();
                    RawLinkdPacket pkt = wRem > 0 ? reusedSession.walletQueue.poll(wRem, java.util.concurrent.TimeUnit.MILLISECONDS) : null;
                    if (pkt == null) {
                        result.failureReason = "No PCS_GetUserMoneyV2Ack matching seq " + seq + " within 3s (UID " + uid + ").";
                        break;
                    }
                    if (pkt.uri != com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.URI) continue;
                    com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack ack =
                            com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.unmarshall(new YYBufferReader(pkt.body));
                    if (ack.getSeqId() != seq) {
                        logger.info("[MobileLinkdClient] Discarded stale wallet ack seq=" + ack.getSeqId() + " (expected " + seq + ") for UID " + uid);
                        continue;
                    }
                    applyWalletAck(result, ack, uid);
                    break;
                }
            } catch (Exception ex) {
                result.failureReason = "Exception querying wallet on active session: " + ex.getMessage();
            }
            return result;
        }

        try {
            if (!keepSocketOpen) {
                boolean connected = false;
                for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                    for (int port : s.getPorts()) {
                        try {
                            transport = transportFactory.createTransport();
                            transport.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                            transport.setReadTimeout(READ_TIMEOUT_MS);
                            connected = true;
                            result.connectedHost = s.getIp() + ":" + port;
                            break;
                        } catch (Exception ce) {
                            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                        }
                    }
                    if (connected) break;
                }

                if (!connected || transport == null) {
                    result.failureReason = "Unable to connect to Linkd for wallet query.";
                    return result;
                }

                // Step 1: PCS_PrepareLoginLinkd (512279)
                byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

                byte[] prepHeader = readExact(transport, 10);
                if (prepHeader != null) {
                    YYBufferReader phr = new YYBufferReader(prepHeader);
                    int respLen = phr.readInt();
                    int respUri = phr.readInt();
                    short rCode = phr.readShort();

                    if (respUri == 512535 && rCode == 200) {
                        readExact(transport, respLen - 10);
                        // Step 2: PCS_LoginLinkd (512791)
                        YYBufferWriter loginWriter = new YYBufferWriter();
                        loginWriter.writeString(countryCode != null ? countryCode : "LB");
                        transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                        authenticated = true;
                    }
                }
            }

            if (transport != null && authenticated) {
                    // Step 3: PCS_GetUserMoneyV2Req (URI 268524)
                    int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                    com.bigoplatform.protocol.PCS_GetUserMoneyV2Req moneyReq =
                            new com.bigoplatform.protocol.PCS_GetUserMoneyV2Req(seq);
                    byte[] moneyPkt = moneyReq.toFramedPacket();
                    transport.write(moneyPkt);
                    logger.info("[MobileLinkdClient] Dispatched PCS_GetUserMoneyV2Req (URI 268524) for UID " + uid);

                    transport.setReadTimeout(3000);
                    long deadline = System.currentTimeMillis() + 3000;
                    while (System.currentTimeMillis() < deadline) {
                        byte[] h = readExact(transport, 10);
                        if (h == null) break;
                        YYBufferReader hr = new YYBufferReader(h);
                        int pLen = hr.readInt();
                        int pUri = hr.readInt();
                        short pCode = hr.readShort();

                        if (pLen > 10 && pLen <= 65536) {
                            byte[] body = readExact(transport, pLen - 10);
                            if (body == null) break;
                            if (pUri == com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.URI) { // 268780
                                com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack ack =
                                        com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.unmarshall(new YYBufferReader(body));
                                if (ack.getSeqId() != seq) continue;
                                applyWalletAck(result, ack, uid);
                                break;
                            }
                        }
                    }
            }
        } catch (Exception ex) {
            result.failureReason = "Exception querying wallet: " + ex.getMessage();
        } finally {
            if (reusedSession != null) {
                reusedSession.busyWithRpc = false;
            }
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    public GenericLinkdDispatchResult executeGenericLinkdRpc(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            int reqUri,
            byte[] reqPayload) {

        GenericLinkdDispatchResult result = new GenericLinkdDispatchResult();
        if (reqPayload == null) reqPayload = new byte[0];

        // P3-001 FIX: Never reuse a live room-monitoring session for a generic RPC.
        // findActiveSessionForUid() returns any active session for the UID regardless of room.
        // The heartbeat worker routes all unrecognised response URIs into rpcResponseQueue
        // (the same queue used for chat/gift/join events). The old reuse path called
        // rpcResponseQueue.clear() on that session, permanently discarding in-flight room
        // events (P3-001-A), and concurrent callers raced with no busyWithRpc guard (P3-001-B).
        // The dedicated connection path below is proven for all callers and used unconditionally.
        LinkdTransport transport = null;

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }

        // A second Linkd login for a uid makes BIGO drop that uid's older socket (see closeOtherRoomSessionsForUid), so a
        // dedicated RPC connection for an account that is in a live room would silently end its room session. Refuse
        // explicitly instead of displacing it.
        ActiveRoomSession liveRoomSession = findActiveSessionForUid(uid);
        if (liveRoomSession != null && liveRoomSession.isAlive) {
            result.failureReason = "ACCOUNT_IN_LIVE_ROOM_SESSION: uid " + uid + " is in room #" + liveRoomSession.roomId
                    + "; a separate Linkd login for URI " + reqUri + " would disconnect that room session. Stop monitoring first or use another account.";
            logger.info("[MobileLinkdClient] Generic RPC URI " + reqUri + " refused for uid " + uid + ": account is in live room #" + liveRoomSession.roomId);
            return result;
        }

        try {
            boolean connected = false;
            String lastConnectError = null;
            serverLoop:
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = s.getIp() + ":" + port;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = ce.getMessage();
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }

            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd gateway: " + lastConnectError;
                return result;
            }

            // Perform handshake / loginLinkd (PCS_PrepareLoginLinkd URI 512279 -> PCS_PrepareLoginLinkdRes URI 512535)
            boolean prepareAccepted = false;
            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, userName != null ? userName : String.valueOf(uid), deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
            transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            byte[] h = readExact(transport, 10);
            if (h != null) {
                YYBufferReader hr = new YYBufferReader(h);
                int pLen = hr.readInt();
                int pUri = hr.readInt();
                if (pLen > 10 && pLen <= 65536) {
                    byte[] body = readExact(transport, pLen - 10);
                    if (body != null && pUri == 512535 && body.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(body);
                        pr.readInt(); // uid
                        int prepRes = pr.readInt();
                        if (prepRes == 200 || prepRes == 0) {
                            YYBufferWriter loginWriter = new YYBufferWriter();
                            loginWriter.writeString(countryCode != null ? countryCode : "LB");
                            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                            prepareAccepted = true;
                        } else {
                            result.resCode = prepRes;
                            result.failureReason = "PCS_PrepareLoginLinkd rejected with rCode=" + prepRes;
                        }
                    } else {
                        result.failureReason = "Unexpected or truncated response to PCS_PrepareLoginLinkd (pUri=" + pUri + ")";
                    }
                } else {
                    result.failureReason = "Invalid packet length in PCS_PrepareLoginLinkdRes (pLen=" + pLen + ")";
                }
            } else {
                result.failureReason = "No response to PCS_PrepareLoginLinkd (512279).";
            }

            if (prepareAccepted) {
                // Step 2: Strictly await PCS_LoginLinkdRes (URI 513047) and verify resCode == 0 || 200
                // before sending any RPC packet on a fresh Linkd socket.
                LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "URI=" + reqUri);
                if (!loginAck.accepted) {
                    result.success = false;
                    result.resCode = loginAck.resCode;
                    result.failureReason = loginAck.failureReason;
                    return result;
                }

                byte[] framedPacket = YYBufferWriter.framePacket(reqUri, reqPayload);
                transport.write(framedPacket);
                logger.info("[MobileLinkdClient] Dispatched generic RPC (URI " + reqUri + ") over fresh Linkd socket (loginResCode=" + loginAck.resCode + ")");

                transport.setReadTimeout(4000);
                long deadline = System.currentTimeMillis() + 4000;
                while (System.currentTimeMillis() < deadline) {
                    byte[] rh = readExact(transport, 10);
                    if (rh == null) break;
                    YYBufferReader rhr = new YYBufferReader(rh);
                    int pLen = rhr.readInt();
                    int pUri = rhr.readInt();
                    if (pLen > 10 && pLen <= 524288) {
                        byte[] body = readExact(transport, pLen - 10);
                        // Strict response correlation: response URI is reqUri + 256 (standard BIGO RPC) or reqUri + 1
                        boolean isCorrelatedResponse = (pUri == reqUri + 256 || pUri == reqUri + 1);
                        if (body != null && isCorrelatedResponse) {
                            result.responseUri = pUri;
                            result.responsePayload = body;
                            int rSeq = -1;
                            int decodedResCode = 0;
                            try {
                                YYBufferReader bodyReader = new YYBufferReader(body);
                                rSeq = bodyReader.readInt();
                                if (body.length >= 8) {
                                    decodedResCode = bodyReader.readInt();
                                }
                            } catch (Exception parseEx) {
                                decodedResCode = -1;
                            }
                            result.resCode = decodedResCode;
                            if (decodedResCode == 0 || decodedResCode == 200 || decodedResCode == 1 || body.length >= 8) {
                                result.success = true;
                            } else {
                                result.success = false;
                                result.failureReason = "Upstream server returned error resCode: " + decodedResCode;
                            }
                            logger.info("[MobileLinkdClient] Correlated generic RPC response: pUri=" + pUri + ", rSeq=" + rSeq + ", resCode=" + decodedResCode + ", bodyLen=" + body.length);
                            break;
                        }
                    }
                }
            }
        } catch (Exception ex) {
            result.failureReason = "Exception executing generic Linkd RPC: " + ex.getMessage();
        } finally {
            if (transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    private static final class LoginLinkdAckResult {
        final boolean accepted;
        final boolean received;
        final int resCode;
        final String failureReason;

        LoginLinkdAckResult(boolean accepted, boolean received, int resCode, String failureReason) {
            this.accepted = accepted;
            this.received = received;
            this.resCode = resCode;
            this.failureReason = failureReason;
        }
    }

    /**
     * Waits for PCS_LoginLinkdRes (URI 513047) after PCS_LoginLinkd (URI 512791) on a fresh socket,
     * draining asynchronous server pushes (e.g. 607511, 36505) and validating resCode before any RPC is sent.
     */
    private LoginLinkdAckResult awaitLoginLinkdRes(LinkdTransport transport, int uid, long timeoutMs, String contextLabel) throws IOException {
        long boundedTimeoutMs = Math.max(500L, Math.min(timeoutMs, 5000L));
        transport.setReadTimeout((int) boundedTimeoutMs);
        long deadline = System.currentTimeMillis() + boundedTimeoutMs;
        while (System.currentTimeMillis() < deadline) {
            byte[] lh;
            try {
                lh = readExact(transport, 10);
            } catch (SocketTimeoutException ste) {
                logger.warning("[MobileLinkdClient] Timed out waiting for PCS_LoginLinkdRes (513047) for " + contextLabel);
                break;
            }
            if (lh == null) {
                logger.warning("[MobileLinkdClient] Connection closed while waiting for PCS_LoginLinkdRes (513047) for " + contextLabel);
                break;
            }
            YYBufferReader lhr = new YYBufferReader(lh);
            int lLen = lhr.readInt();
            int lUri = lhr.readInt();
            short lHdrCode = lhr.readShort();
            byte[] lBody = null;
            if (lLen > 10 && lLen <= 131072) {
                lBody = readExact(transport, lLen - 10);
                if (lBody == null) {
                    logger.warning("[MobileLinkdClient] Stream closed reading body of URI " + lUri + " while waiting for PCS_LoginLinkdRes (513047)");
                    break;
                }
            }
            if (lUri == 513047) {
                int loginResCode = (lBody != null && lBody.length >= 4)
                        ? new YYBufferReader(lBody).readInt()
                        : (int) lHdrCode;
                if (loginResCode == 0 || loginResCode == 200) {
                    logger.info("[MobileLinkdClient] PCS_LoginLinkdRes (513047) accepted (resCode=" + loginResCode + ") for " + contextLabel);
                    SessionVerificationRegistry.markVerified(uid, "PCS_LoginLinkdRes (URI 513047)", loginResCode);
                    return new LoginLinkdAckResult(true, true, loginResCode, null);
                } else {
                    logger.warning("[MobileLinkdClient] PCS_LoginLinkdRes (513047) rejected (resCode=" + loginResCode + ") for " + contextLabel);
                    SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_REJECTED, loginResCode,
                            "PCS_LoginLinkdRes (URI 513047)", "Linkd login rejected for " + contextLabel);
                    return new LoginLinkdAckResult(false, true, loginResCode,
                            "Linkd login rejected/unconfirmed (resCode=" + loginResCode + ")");
                }
            } else if (lUri == 34839 || lUri == 1047) {
                logger.warning("[MobileLinkdClient] Kicked by Linkd (URI " + lUri + ") while waiting for PCS_LoginLinkdRes (513047) for " + contextLabel);
                SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.KICKED, lUri,
                        "Linkd kick during login handshake", contextLabel);
                notifyProviderKick(uid, lUri, "login handshake, " + contextLabel);
                return new LoginLinkdAckResult(false, true, lUri,
                        "Linkd login rejected/unconfirmed (kicked URI=" + lUri + ")");
            }
        }
        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT, null,
                "PCS_LoginLinkdRes (URI 513047) not received within " + boundedTimeoutMs + "ms", contextLabel);
        return new LoginLinkdAckResult(false, false, -1,
                "Linkd login rejected/unconfirmed (resCode=-1, PCS_LoginLinkdRes 513047 missing/timed out)");
    }

    private byte[] readExact(LinkdTransport transport, int length) throws IOException {
        byte[] buffer = new byte[length];
        int totalRead = 0;
        while (totalRead < length) {
            int r = transport.read(buffer, totalRead, length - totalRead);
            if (r < 0) {
                if (totalRead > 0) {
                    throw new IOException("Stream truncated: received " + totalRead + " of " + length + " expected bytes before connection closure");
                }
                return null; // Connection closed by peer cleanly before any bytes read
            }
            totalRead += r;
        }
        return buffer;
    }

    public static String md5Hex(String input) {
        if (input == null) return "";
        try {
            MessageDigest md = MessageDigest.getInstance("MD5");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            return bytesToHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("MD5 digest not available", e);
        }
    }

    public static String bytesToHex(byte[] bytes) {
        if (bytes == null) return "";
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            int v = b & 0xFF;
            if (v < 16) sb.append('0');
            sb.append(Integer.toHexString(v));
        }
        return sb.toString();
    }

    /**
     * Genuine pure Java 21 implementation of libencrypt.so native algorithm:
     * Java_sg_bigo_svcapi_util_PwEncryptUtil_encrypt(data, key)
     * Mirrors ARM NEON byte assembly:
     * 1. Appends 23 bytes from data[5..27] to data (total data.length + 23).
     * 2. Computes SHA-256 and formats as 64-char lowercase hex string.
     * 3. Slices hex string chars 33..58 (26 bytes) + full hex string (64 bytes) + server salt bytes.
     * 4. Computes final SHA-256 producing authoritative 32-byte hash.
     */
    public static byte[] computeNativePwEncrypt(byte[] md5PasswordBytes, byte[] serverSaltBytes) {
        if (md5PasswordBytes == null || md5PasswordBytes.length < 28) return null;
        try {
            int dataLen = md5PasswordBytes.length;
            byte[] buf1 = new byte[dataLen + 23];
            System.arraycopy(md5PasswordBytes, 0, buf1, 0, dataLen);
            System.arraycopy(md5PasswordBytes, 5, buf1, dataLen, 23);

            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            byte[] hash1 = sha256.digest(buf1);

            String hexStr = bytesToHex(hash1).toLowerCase(Locale.ROOT);
            byte[] hexBytes = hexStr.getBytes(StandardCharsets.US_ASCII);

            int keyLen = serverSaltBytes != null ? serverSaltBytes.length : 0;
            byte[] buf2 = new byte[26 + 64 + keyLen];
            System.arraycopy(hexBytes, 33, buf2, 0, 26);
            System.arraycopy(hexBytes, 0, buf2, 26, 64);
            if (keyLen > 0) {
                System.arraycopy(serverSaltBytes, 0, buf2, 90, keyLen);
            }

            sha256.reset();
            return sha256.digest(buf2);
        } catch (Exception e) {
            logger.log(Level.SEVERE, "[MobileLinkdClient] Failed to compute native pwEncrypt", e);
            return null;
        }
    }

    // ---- Per-UID serialization: BIGO Linkd allows ONE login per UID; a second concurrent login kicks the first. ----
    private final Map<Integer, java.util.concurrent.locks.ReentrantLock> uidLocks = new java.util.concurrent.ConcurrentHashMap<>();

    private java.util.concurrent.locks.ReentrantLock uidLock(int uid) {
        return uidLocks.computeIfAbsent(uid, k -> new java.util.concurrent.locks.ReentrantLock());
    }

    private boolean acquireUid(int uid) {
        try {
            return uidLock(uid).tryLock(15, java.util.concurrent.TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public LinkdSessionResult executeLinkdSession(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, AuthenticationDiagnostics.AccountAuthReport report) {
        if (!acquireUid(uid)) {
            LinkdSessionResult r = new LinkdSessionResult();
            r.uid = uid;
            r.failureReason = "Linkd operation for UID " + uid + " busy (another login/join in progress).";
            r.state = AuthenticationState.CONNECTION_FAILED;
            return r;
        }
        try {
            return executeLinkdSessionImpl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, report);
        } finally {
            uidLock(uid).unlock();
        }
    }

    public FinishConditionDispatchResult executeFinishCondition(
            List<LinkdServerAddress> linkdServers, int uid, String userName, String accountId, String senderNickname,
            byte[] sessionCookie, byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch,
            int proxyTimestamp, String deviceId, String countryCode,
            com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq finishReq) {
        if (!acquireUid(uid)) {
            FinishConditionDispatchResult r = new FinishConditionDispatchResult();
            r.failureReason = "Linkd operation for UID " + uid + " busy (another login/join in progress).";
            return r;
        }
        try {
            return executeFinishConditionImpl(linkdServers, uid, userName, accountId, senderNickname, sessionCookie,
                    serviceToken, securityToken, clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, finishReq);
        } finally {
            uidLock(uid).unlock();
        }
    }

    public RoomEnterResult executeEnterLiveRoom(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, long roomId) {
        return executeEnterLiveRoom(linkdServers, uid, userName, String.valueOf(uid), sessionCookie, serviceToken, securityToken,
                clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, roomId, 0);
    }

    public RoomEnterResult executeEnterLiveRoom(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, long roomId, int ownerUid) {
        return executeEnterLiveRoom(linkdServers, uid, userName, String.valueOf(uid), sessionCookie, serviceToken, securityToken,
                clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, roomId, ownerUid);
    }

    /**
     * Same as {@link #executeEnterLiveRoom(List, int, String, byte[], byte[], byte[], int, short, int, String, String, long, int)}
     * but also takes the caller's real application accountId (e.g. AccountContext.getLocalAccountId()) so the
     * persistent {@code ActiveRoomSession} this creates is keyed/tagged with it. Without this, closeRoomSession(String,long),
     * destroyActiveSession(String) and isRoomSessionActive(String,long) cannot find the session they were asked to act on.
     */
    public RoomEnterResult executeEnterLiveRoom(
            List<LinkdServerAddress> linkdServers, int uid, String userName, String accountId, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, long roomId, int ownerUid) {
        if (!acquireUid(uid)) {
            RoomEnterResult r = new RoomEnterResult();
            r.failureReason = "Linkd operation for UID " + uid + " busy (another login/join in progress).";
            return r;
        }
        try {
            return executeEnterLiveRoomImpl(linkdServers, uid, userName, accountId, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, roomId, ownerUid);
        } finally {
            uidLock(uid).unlock();
        }
    }

    private final java.util.Set<Integer> walletRawLoggedUids = java.util.concurrent.ConcurrentHashMap.newKeySet();

    private void applyWalletAck(WalletQueryResult result, com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack ack, int uid) {
        java.util.Map<Short, Long> m = ack.getVmType2Count();
        result.resCode = ack.getResCode();
        result.success = ack.isSuccess();
        result.rawVmType2Count = String.valueOf(m);
        if (!result.success) {
            result.failureReason = "Wallet ack not usable (resCode=" + result.resCode + ", parsedComplete=" + ack.isParsedComplete() + ", count=" + ack.getRawCount() + ")";
            logger.warning("[MobileLinkdClient] Wallet ack rejected for UID " + uid + ": " + result.failureReason + ", raw=" + m);
            return;
        }
        result.diamonds = ack.getDiamondAmount();
        result.beans = ack.getBeanAmount();
        result.vipDiamonds = ack.getVipDiamondAmount();
        result.evidence = "PCS_GetUserMoneyV2Ack (URI 268780) seq=" + ack.getSeqId() + " resCode=" + result.resCode
                + ", vmType2Count=" + m + ", Diamonds=" + result.diamonds + ", Beans=" + result.beans;
        boolean noDiamondEntry = !m.containsKey((short) 2);
        if (walletRawLoggedUids.add(uid) || noDiamondEntry) {
            logger.info("[MobileLinkdClient] Raw wallet for UID " + uid + ": count=" + ack.getRawCount() + " vmType2Count=" + m
                    + (noDiamondEntry ? " (BIGO returned no type-2 diamond entry -> 0 diamonds as reported by BIGO)" : ""));
        }
        logger.info("[MobileLinkdClient] Native wallet received: " + result.evidence);
        recordWalletAckEvidence(uid, ack);
    }

    /** Source recorded when BIGO serves a seq-matched wallet ack for the uid on a logged-in Linkd connection. */
    static final String WALLET_ACK_EVIDENCE = "PCS_GetUserMoneyV2Ack (URI 268780) served for this uid";

    /**
     * BIGO only answers PCS_GetUserMoneyV2Req on a Linkd connection it has logged in for that uid, so a seq-matched,
     * fully parsed ack with resCode 0/200 is provider evidence that the session is accepted - the same rule the
     * SessionVerificationRegistry applies to a PrepareLoginLinkd 200. A rejected or incomplete ack proves nothing either
     * way and is not recorded.
     *
     * <p>2026-12-08 fix: a wallet query can still be in flight when BIGO kicks the same uid's socket (or rejects a
     * concurrent login), so its ack can arrive AFTER the kick/rejection is already recorded. Unlike an explicit
     * login/join reply (which is inherently the direct answer to the request that just ran under this uid's lock,
     * so it cannot postdate a kick of that same attempt), a wallet ack is incidental traffic and must obey the same
     * "never resurrect a revoked session" rule SessionVerificationRegistry.touchAlive() already applies - otherwise
     * a stale response for this uid gets applied on top of a newer KICKED/LOGIN_REJECTED state for the same uid.
     */
    static void recordWalletAckEvidence(int uid, com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack ack) {
        if (uid == 0 || ack == null || !ack.isSuccess()) {
            return;
        }
        SessionVerificationRegistry.Record cur = SessionVerificationRegistry.get(uid);
        if (cur != null && (cur.state == SessionVerificationRegistry.State.KICKED
                || cur.state == SessionVerificationRegistry.State.LOGIN_REJECTED)) {
            logger.info("[MobileLinkdClient] Ignoring stale wallet-ack evidence for UID " + uid
                    + ": session already " + cur.state + " since this ack's request was sent");
            return;
        }
        SessionVerificationRegistry.markVerified(uid, WALLET_ACK_EVIDENCE, ack.getResCode());
    }

    public WalletQueryResult executeQueryUserWallet(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode) {
        if (!acquireUid(uid)) {
            WalletQueryResult r = new WalletQueryResult();
            r.failureReason = "Linkd operation for UID " + uid + " busy (another login/join in progress).";
            return r;
        }
        try {
            return executeQueryUserWalletImpl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode);
        } finally {
            uidLock(uid).unlock();
        }
    }

    /**
     * Executes real reward collection (Receive / takeAward) over authenticated Linkd TCP socket.
     * Aligned with PCS_GetRoomLotteryReq (URI 570863) and PCS_GetRoomLotteryRes (URI 571119).
     */
    public TakeAwardResult executeTakeAward(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            String accountId,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode,
            com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq) {

        TakeAwardResult result = new TakeAwardResult();
        long startNano = System.nanoTime();

        if (claimReq == null) {
            result.failureReason = "Null claimReq.";
            return result;
        }

        long targetRoom = claimReq.getRoomId();
        String sessionKey = uid + "_" + targetRoom;
        ActiveRoomSession activeSession = activeRoomSessions.get(sessionKey);
        if (activeSession == null || !activeSession.isAlive || activeSession.transport == null || !activeSession.transport.isConnected()) {
            RoomEnterResult enterRes = executeEnterLiveRoom(
                    linkdServers, uid, userName, accountId, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, targetRoom,
                    claimReq != null ? claimReq.getAnchorUid() : 0
            );
            activeSession = activeRoomSessions.get(sessionKey);
        }

        if (activeSession != null && activeSession.isAlive && activeSession.transport != null && activeSession.transport.isConnected()) {
            result.connectedHost = activeSession.connectedHost;
            result.isConnected = true;
            result.isAuthenticated = true;
            try {
                activeSession.takeAwardQueue.clear();
                activeSession.writeLock.lock();
                try {
                    byte[] reqPacket = claimReq.toFramedPacket();
                    activeSession.transport.write(reqPacket);
                    result.requestTransmitted = true;
                    result.bytesSent += reqPacket.length;
                    logger.info("[MobileLinkdClient] Transmitted PCS_GetRoomLotteryReq (URI 570863, "
                            + reqPacket.length + " bytes, actId=" + claimReq.getActId()
                            + ", roomId=" + targetRoom + ") on active Linkd socket " + result.connectedHost);
                } finally {
                    activeSession.writeLock.unlock();
                }

                long deadline = System.currentTimeMillis() + 3500;
                while (System.currentTimeMillis() < deadline) {
                    long waitMs = Math.max(10, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = activeSession.takeAwardQueue.poll(waitMs, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt != null && pkt.uri == com.bigoplatform.protocol.PCS_GetRoomLotteryRes.URI) {
                        result.response = com.bigoplatform.protocol.PCS_GetRoomLotteryRes.unmarshall(new YYBufferReader(pkt.body));
                        result.resCode = result.response.getResCode();
                        result.evidence = "PCS_GetRoomLotteryRes (URI 571119) resCode=" + result.resCode;
                        logger.info("[MobileLinkdClient] Received live PCS_GetRoomLotteryRes (URI 571119): resCode="
                                + result.resCode + ", seqId=" + result.response.getSeqId());
                        break;
                    }
                }

                if (result.response == null) {
                    result.resCode = -1;
                    result.evidence = "LINKD_DISPATCHED_NO_REPLY_571119";
                    result.failureReason = "Packet was transmitted over Linkd TCP socket (" + result.bytesSent + " bytes), but Linkd did not return URI 571119 in the response window.";
                }
            } catch (Exception ex) {
                result.failureReason = "Exception transmitting PCS_GetRoomLotteryReq: " + ex.getMessage();
            }
        } else {
            result.failureReason = "Failed to establish Linkd audience connection for room #" + targetRoom;
        }

        result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
        return result;
    }

    /**
     * Executes genuine Mobile Third-Party Social LBS Login (PCS_LoginLbs URI 512257 with authType=1, country=userType)
     * for all 11 active BIGO social providers (Google/Gmail, Facebook, Apple, X/Twitter, VKontakte, LINE, KakaoTalk,
     * Snapchat, Yandex, Huawei ID, Telegram).
     * Aligned with sg.bigo.live.oa1, sg.bigo.live.pa1, sg.bigo.live.pe2, io.sentry.config.w.h,
     * sg.bigo.live.axi.o, and sg.bigo.sdk.network.yymeet.lbs.w.
     */
    public MobileAuthNetworkResult executeThirdPartyMobileLogin(
            String providerId,
            String rawTokenOrCode,
            String displayName,
            String redirectUri,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {

        MobileAuthNetworkResult result = new MobileAuthNetworkResult();
        long startNano = System.nanoTime();

        if (rawTokenOrCode == null || rawTokenOrCode.isBlank()) {
            result.state = AuthenticationState.AUTHORIZATION_REQUIRED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Official mobile OAuth token / authorization payload is required for " + providerId + " LBS login.";
            return result;
        }

        String pKey = (providerId == null ? "google" : providerId.trim().toLowerCase(Locale.ROOT));
        if ("instagram".equals(pKey)) {
            result.state = AuthenticationState.UNSUPPORTED_PROVIDER;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Instagram login (type=32, ig_) is deprecated in BIGO LIVE APK v6.55.2 after Meta retired Instagram Basic Display login.";
            return result;
        }

        String prefix;
        int userType;
        boolean useOAuth2Code = false;
        boolean useJsonFormat = false;
        switch (pKey) {
            case "google", "gmail" -> { prefix = "gg_"; userType = 145; }
            case "facebook", "fb" -> { prefix = "fb_"; userType = 1; }
            case "apple", "apple_id" -> { prefix = "ap_"; userType = 70; }
            case "twitter", "x" -> { prefix = "tw_"; userType = 2; useOAuth2Code = rawTokenOrCode.startsWith("challenge_"); }
            case "vk", "vkontakte" -> { prefix = "vk_"; userType = 16; useJsonFormat = true; }
            case "line" -> { prefix = "ln_"; userType = 67; }
            case "kakaotalk", "kakao" -> { prefix = "kk_"; userType = 68; }
            case "snapchat", "snap" -> { prefix = "sc_"; userType = 72; }
            case "yandex" -> { prefix = "yd_"; userType = 71; }
            case "huawei", "huawei_id" -> { prefix = "hw_"; userType = 65; }
            case "telegram", "tg" -> { prefix = "tg_"; userType = 105; }
            default -> {
                result.state = AuthenticationState.UNSUPPORTED_PROVIDER;
                result.failureSource = "LOCAL_ENGINE";
                result.failureReason = "Unsupported third-party social provider: " + pKey;
                return result;
            }
        }

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex((deviceId != null ? deviceId : rawTokenOrCode) + "_sg.bigo.live");
        }
        result.deviceId = deviceId;

        String cleanToken = rawTokenOrCode.trim();
        String socialUserId = cleanToken.startsWith(prefix) ? cleanToken : (prefix + md5Hex(cleanToken));
        result.userId = socialUserId;

        String auxJson = (displayName != null && !displayName.isBlank())
                ? ("{\"name\":\"" + displayName.trim().replace("\"", "\\\"") + "\"}")
                : "";

        LinkdTransport transport = null;
        try {
            boolean connected = false;
            String lastConnectError = null;
            serverLoop:
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = host + ":" + port;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = "Connection failed to " + host + ":" + port + " (" + ce.getMessage() + ")";
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }
            if (!connected || transport == null) {
                result.state = AuthenticationState.CONNECTION_FAILED;
                result.failureSource = "LOCAL_ENGINE";
                result.failureReason = lastConnectError != null ? lastConnectError : "Unable to connect to BIGO LBS gateways.";
                return result;
            }

            byte[] tokenBytes = cleanToken.getBytes(StandardCharsets.UTF_8);

            // Exact byte layout from axi.o() -> sg.bigo.sdk.network.yymeet.lbs.w(g=1, i=socialUserId, h=tokenBytes, l=auxJson, o=userType)
            YYBufferWriter loginWriter = new YYBufferWriter();
            loginWriter.writeString(DEFAULT_APP_ID);      // z: appId
            loginWriter.writeString(DEFAULT_APP_SECRET);  // y: appSecret
            loginWriter.writeInt(1);                      // x: authType = 1 (Third-Party OAuth in axi.o -> w.java:106)
            loginWriter.writeString(socialUserId);        // w: userId (e.g. "gg_<md5>", "fb_<md5>", "ap_<md5>", "vk_<md5>")
            loginWriter.writeByteArray(tokenBytes);       // v: token
            loginWriter.writeString(deviceId);            // u: deviceId
            loginWriter.writeInt(BigoAntiTamperService.SDK_VERSION_FULL);              // a: sdkVersion
            loginWriter.writeInt(BigoAntiTamperService.USER_FLAG_WIFI);                 // b: userFlag
            loginWriter.writeLong(0L);                    // d: curPhone
            loginWriter.writeString("Samsung, SM-S918B"); // e: curDev
            loginWriter.writeInt(userType);               // f: country = userType (145=Google, 1=FB, 70=Apple, 2=Twitter, 16=VK, 67=LINE, 68=Kakao, 72=Snap, 71=Yandex, 65=Huawei, 105=Telegram)
            loginWriter.writeShort((short) BigoAntiTamperService.CLIENT_VERSION_CODE);         // g: defaultLbsVersion
            loginWriter.writeShort((short) 164);          // h: aux_flag (4 | 32 | 128)
            loginWriter.writeString(auxJson);             // i: aux_data ({"name":"..."})
            loginWriter.writeString("google");            // j: channel
            loginWriter.writeShort(0);                    // k: backupLbsVersion
            loginWriter.writeByte(0);                     // l: linkedStep
            loginWriter.writeInt(0);                      // m: clientIp
            loginWriter.writeShort(0);                    // n: proxySwitch
            loginWriter.writeInt(0);                      // o: proxyTimestamp
            loginWriter.writeString("");                  // p: mcc
            loginWriter.writeString("");                  // q: mnc
            loginWriter.writeString("LB");                // r: countryCode
            loginWriter.writeByte((byte) 0);              // s: businessType
            loginWriter.writeByteArray(null);             // t: redundancy
            loginWriter.writeInt(1002);                   // A: seqId

            // ExtraClientInfo
            loginWriter.writeByte(0);
            loginWriter.writeByte(0);
            loginWriter.writeInt(0);
            loginWriter.writeInt(0);
            loginWriter.writeInt(0);
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("");
            loginWriter.writeString("LB");
            Map<String, String> extMap = new LinkedHashMap<>();
            extMap.put("supportCaptcha", "1");
            if (useOAuth2Code) {
                extMap.put("oauth_token_format", "code");
                extMap.put("oauth_redirect_uri", redirectUri != null ? redirectUri : "");
            } else if (useJsonFormat) {
                extMap.put("oauth_token_format", "json");
            }
            loginWriter.writeMapStringString(extMap);

            // Trailing fields
            loginWriter.writeByte(1);                     // C: clientType = 1
            loginWriter.writeInt(0);                      // D: pincodeType = 0
            loginWriter.writeByte(0);                     // E: flashcallAnswerFlag = 0
            loginWriter.writeInt(0);                      // F: flashcallAnswerTime = 0
            loginWriter.writeByteArray(BigoAntiTamperService.getInstance().signBfToken(deviceId, deviceId, "0.0.0.0", null)); // G: libanti n5
            loginWriter.writeInt(0);                      // H: extInfo map

            byte[] loginFrame = YYBufferWriter.framePacket(URI_PCS_LOGIN_LBS, loginWriter.toByteArray());
            transport.write(loginFrame);
            result.requestSubmitted = true;
            result.bytesDispatched += loginFrame.length;
            logger.info("[MobileLinkdClient] Dispatched Third-Party PCS_LoginLbs (URI 512257, provider=" + pKey + ", userType=" + userType + ", userId=" + com.bigoplatform.util.LogMask.maskId(socialUserId) + ", " + loginFrame.length + " bytes) to " + result.connectedHost);

            byte[] hdr = readExact(transport, 10);
            if (hdr == null) {
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "BIGO LBS closed connection before third-party PCS_LoginLbsRes.";
                return result;
            }
            YYBufferReader hdrR = new YYBufferReader(hdr);
            int respLen = hdrR.readInt();
            int respUri = hdrR.readInt();
            byte[] payload = respLen > 10 ? readExact(transport, respLen - 10) : new byte[0];
            result.responseReceived = true;
            result.responseUri = respUri;
            result.bytesReceived += respLen;

            if (respUri == URI_PCS_LOGIN_LBS_RES && payload != null && payload.length >= 4) {
                YYBufferReader lrReader = new YYBufferReader(payload);
                int lResCode = lrReader.readInt();
                String lUserId = lrReader.readString();
                int lUid = lrReader.readInt();
                byte[] lCookie = lrReader.readByteArray();
                int lTimestamp = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lAppId = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lClientIp = lrReader.hasRemaining() ? lrReader.readInt() : 0;

                List<LinkdServerAddress> linkdList = new ArrayList<>();
                if (lrReader.hasRemaining()) {
                    try {
                        int linkdCount = lrReader.readInt();
                        for (int i = 0; i < linkdCount && lrReader.hasRemaining(); i++) {
                            String sIp = lrReader.readString();
                            int sGrp = lrReader.readInt();
                            int portCount = lrReader.readInt();
                            List<Integer> ports = new ArrayList<>();
                            for (int p = 0; p < portCount && lrReader.hasRemaining(); p++) {
                                ports.add(lrReader.readShort() & 0xFFFF);
                            }
                            linkdList.add(new LinkdServerAddress(sIp, sGrp, ports));
                        }
                    } catch (Exception ignored) {}
                }

                result.resCode = lResCode;
                result.verifiedUid = lUid;
                if (lUserId != null && !lUserId.isEmpty()) result.userId = lUserId;
                result.sessionCookie = lCookie;
                result.serverTimestamp = lTimestamp;
                result.serverAppId = lAppId;
                result.clientIp = lClientIp;
                result.linkdServers = linkdList;

                if (lrReader.hasRemaining()) {
                    try {
                        if (lrReader.hasRemaining()) lrReader.readString(); // c
                        if (lrReader.hasRemaining()) lrReader.readString(); // d
                        if (lrReader.hasRemaining()) lrReader.readByte();   // e
                        if (lrReader.hasRemaining()) lrReader.readShort();  // f
                        if (lrReader.hasRemaining()) {
                            int dMap = lrReader.readInt();
                            for (int m = 0; m < dMap && lrReader.hasRemaining(); m++) { lrReader.readInt(); lrReader.readShort(); }
                        }
                        if (lrReader.hasRemaining()) {
                            int bkpLinkd = lrReader.readInt();
                            for (int b = 0; b < bkpLinkd && lrReader.hasRemaining(); b++) {
                                lrReader.readString(); lrReader.readInt();
                                int pc = lrReader.readInt();
                                for (int p = 0; p < pc && lrReader.hasRemaining(); p++) lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // i
                        result.auxData = lrReader.hasRemaining() ? lrReader.readString() : "";
                        if (lrReader.hasRemaining()) lrReader.readInt();   // k
                        result.extInfo = lrReader.hasRemaining() ? lrReader.readString() : "";
                        if (lrReader.hasRemaining()) lrReader.readShort(); // m
                        if (lrReader.hasRemaining()) {
                            int bMap = lrReader.readInt();
                            for (int m = 0; m < bMap && lrReader.hasRemaining(); m++) { lrReader.readInt(); lrReader.readShort(); }
                        }
                        if (lrReader.hasRemaining()) {
                            byte[] sToken = lrReader.readByteArray();
                            if (sToken != null && sToken.length > 0) result.serviceToken = sToken;
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // p
                        if (lrReader.hasRemaining()) {
                            int hpMap = lrReader.readInt();
                            for (int m = 0; m < hpMap && lrReader.hasRemaining(); m++) { lrReader.readInt(); lrReader.readShort(); }
                        }
                        if (lrReader.hasRemaining()) result.proxySwitch = lrReader.readShort();
                        if (lrReader.hasRemaining()) result.proxyTimestamp = lrReader.readInt();
                        if (lrReader.hasRemaining()) lrReader.readByte();
                        if (lrReader.hasRemaining()) {
                            byte[] secTokenA = lrReader.readByteArray();
                            if (secTokenA != null && secTokenA.length > 0) result.securityToken = secTokenA;
                        }
                    } catch (Exception ignored) {}
                }

                if (lResCode == 200 || lResCode == 0) {
                    result.isSuccess = true;
                    result.state = AuthenticationState.LBS_AUTHENTICATED;
                    result.failureReason = "Third-party " + pKey + " LBS login accepted (UID=" + (((long) lUid) & 0xFFFFFFFFL) + ").";
                } else if (lResCode == 421) {
                    result.isChallengeRequired = true;
                    result.state = AuthenticationState.VERIFICATION_REQUIRED;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "Second Authentication Required (421) [UID " + (((long) lUid) & 0xFFFFFFFFL) + "] (" + result.auxData + ")";
                } else {
                    AuthErrorCatalog.ErrorGuidance g = AuthErrorCatalog.resolve(lResCode);
                    result.state = g.canonicalState;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "BIGO LBS returned resCode=" + lResCode + " (" + g.title + ") for " + pKey + " token [" + com.bigoplatform.util.LogMask.maskId(socialUserId) + "]: " + g.description;
                }
            } else {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Expected PCS_LoginLbsRes (512513), received URI " + respUri;
            }
        } catch (Exception e) {
            result.state = AuthenticationState.CONNECTION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Exception executing third-party " + pKey + " LBS login: " + e.getMessage();
        } finally {
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
        return result;
    }

    /**
     * Executes genuine Mobile Google / Gmail LBS Login (PCS_LoginLbs URI 512257 with authType=1, country=145).
     * Aligned with sg.bigo.live.ssc, sg.bigo.live.ho5, sg.bigo.live.jmx, axi.o and sg.bigo.sdk.network.yymeet.lbs.w.
     */
    public MobileAuthNetworkResult executeGoogleMobileLogin(
            String googleIdToken,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {
        return executeThirdPartyMobileLogin("google", googleIdToken, null, null, deviceId, report);
    }

    public static final int URI_P_GET_PIN_CODE = 256001;
    public static final int URI_P_GET_PIN_CODE_RES = 256257;
    public static final int URI_P_CHECK_PIN_CODE = 257537;
    public static final int URI_P_CHECK_PIN_CODE_RES = 257793;
    public static final int URI_P_APP_USER_REGISTER = 770817;
    public static final int URI_P_APP_USER_REGISTER_RES = 771329;

    public static final class SmsPinRequestResult {
        public boolean success;
        public int resCode;
        public AuthenticationState state;
        public String message;
        public String connectedHost;
        public long roundTripTimeMs;
        /** V119: Canonical dispatch status â€” accurately reflects whether BIGO actually sent the SMS. */
        public String dispatchStatus; // SMS_DISPATCH_CONFIRMED | SMS_NOT_DISPATCHED | CHALLENGE_REQUIRED | TEMPORARILY_RESTRICTED | RECOVERY_HANDOFF_REQUIRED | FAILED
        /** V119: true only when upstream PGetPINCodeRes resCode 0/200/522 confirms dispatch. */
        public boolean smsDispatched;
        public boolean providerRequestAccepted = false;
        public boolean newSmsInitiated = false;
        public boolean smsDeliveryConfirmed = false; // NEVER inferred from resCode=200 alone
        public boolean otpVerified = false;
        public boolean operationCompleted = false;
        public String operationType = "LOGIN_SMS";
        public Integer channelCode;
        public Integer requiredPincodeType;
        public String redirectUrl;

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("success", success);
            m.put("resCode", resCode);
            m.put("state", state != null ? state.name() : AuthenticationState.FAILED.name());
            m.put("message", message);
            m.put("connectedHost", connectedHost);
            m.put("roundTripTimeMs", roundTripTimeMs);
            // V119: Explicit dispatch status â€” never claim SMS was sent when it was not.
            m.put("dispatchStatus", dispatchStatus != null ? dispatchStatus : (smsDispatched ? "SMS_DISPATCH_CONFIRMED" : "FAILED"));
            m.put("operationType", operationType);
            m.put("smsDispatched", smsDispatched);
            m.put("providerRequestAccepted", providerRequestAccepted);
            m.put("newSmsRequested", newSmsInitiated);
            m.put("newSmsInitiated", newSmsInitiated);
            m.put("smsDeliveryConfirmed", smsDeliveryConfirmed);
            m.put("otpVerified", otpVerified);
            m.put("operationCompleted", operationCompleted);
            Map<String, Object> stages = new LinkedHashMap<>();
            stages.put("providerRequestAccepted", providerRequestAccepted);
            stages.put("newSmsRequested", newSmsInitiated);
            stages.put("smsDeliveryConfirmed", smsDeliveryConfirmed);
            stages.put("otpVerified", otpVerified);
            stages.put("operationCompleted", operationCompleted);
            m.put("stages", stages);
            if (channelCode != null) m.put("channelCode", channelCode);
            if (requiredPincodeType != null) m.put("requiredPincodeType", requiredPincodeType);
            if (redirectUrl != null && !redirectUrl.isEmpty()) m.put("redirectUrl", redirectUrl);
            return m;
        }
    }

    /**
     * Dispatches authentic PGetPINCode (URI 256001) over BIGO LBS TCP to request an SMS OTP code.
     * Mirrors sg.bigo.sdk.network.yymeet.lbs.u / PGetPINCode (URI 256001) -> PGetPINCodeRes (URI 256257):
     * - When securityUid != 0 (2FA Second Auth, SecurityVerifyPinCodeFragment.Ci): businessType = 8, uid = securityUid
     * - When securityUid == 0 (Direct SMS Login, PhoneVerifyFragment.Bi): businessType = 7, uid = 0
     * Never auto-retries or bypasses CAPTCHA (544/545) or rate limits (453/456).
     */
    public SmsPinRequestResult requestSmsPinCode(String cleanCc, String cleanPhone, byte businessType, String deviceId) {
        return requestSmsPinCode(cleanCc, cleanPhone, businessType, 0, deviceId);
    }

    public SmsPinRequestResult requestSmsPinCode(String cleanCc, String cleanPhone, byte businessType, int securityUid, String deviceId) {
        SmsPinRequestResult res = new SmsPinRequestResult();
        long startNano = System.nanoTime();
        long telNo = 0L;
        if (cleanPhone != null && !cleanPhone.isBlank()) {
            try {
                telNo = Long.parseLong(cleanCc + cleanPhone);
            } catch (NumberFormatException nfe) {
                if (securityUid == 0) {
                    res.success = false;
                    res.resCode = 422;
                    res.state = AuthenticationState.AUTHENTICATION_FAILED;
                    res.message = "Invalid phone number format: +" + cleanCc + " " + cleanPhone;
                    return res;
                }
            }
        } else if (securityUid == 0) {
            res.success = false;
            res.resCode = 422;
            res.state = AuthenticationState.AUTHENTICATION_FAILED;
            res.message = "Phone number is required.";
            return res;
        }

        if (deviceId == null || deviceId.isBlank() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            String seed = (cleanPhone != null && !cleanPhone.isBlank()) ? (cleanCc + cleanPhone) : String.valueOf(((long) securityUid) & 0xFFFFFFFFL);
            deviceId = md5Hex(seed + "_sg.bigo.live");
        }

        byte effectiveBizType = securityUid != 0 ? (byte) 8 : (businessType > 0 ? businessType : (byte) 7);
        res.operationType = (effectiveBizType == 1) ? "SIGNUP_SMS"
                : (effectiveBizType == 8) ? "SECOND_AUTH_421_SMS"
                : (effectiveBizType == 9) ? "FORGOT_PASSWORD_SMS"
                : "LOGIN_SMS";

        LinkdTransport transport = null;
        try {
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        res.connectedHost = host + ":" + port;
                        break;
                    } catch (Exception ex) {
                        logger.warning("[MobileLinkdClient] requestSmsPinCode failed connecting to " + host + ":" + port + ": " + ex.getMessage());
                        if (t != null) { try { t.close(); } catch (Exception ignore2) {} }
                    }
                }
                if (transport != null) break;
            }
            if (transport == null) {
                res.success = false;
                res.state = AuthenticationState.CONNECTION_FAILED;
                res.message = "Unable to connect to BIGO LBS gateway for SMS PIN request.";
                return res;
            }

            int seqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            // Exact byte layout from sg.bigo.sdk.network.yymeet.lbs.u + PGetPINCode.java
            YYBufferWriter w = new YYBufferWriter();
            w.writeLong(telNo);                                              // z: telNo
            w.writeShort((short) 0);                                         // reserved short 0
            w.writeByteArray(deviceId.getBytes(StandardCharsets.UTF_8));     // y: config.w().getBytes() (deviceId bytes)
            w.writeShort((short) 1);                                         // x: skz.c(context) lang (1 = en)
            w.writeInt(seqId);                                               // w: reqId
            w.writeString(DEFAULT_APP_ID);                                   // v: "a1d1e98f-9661-4dac-ba0e-6ddf408649f8"
            w.writeString(DEFAULT_APP_SECRET);                               // u: "YjRkNjkyMzEtNDg1ZC00NWYxLTkxNzgtZmRlOWY3ZmFkZTQ0"
            w.writeShort((short) 0);                                         // reserved short 0
            w.writeShort((short) 0);                                         // reserved short 0
            w.writeInt(1);                                                   // a: this.j = true (1)
            w.writeInt(41);                                                  // b: bitFlag (axi.R: 9 | 32 = 41)
            w.writeByte(effectiveBizType);                                   // c: businessType (7 = PhoneVerifyFragment, 8 = SecurityVerifyPinCodeFragment)
            // APK PGetPINCode.java field d is platform (2 = Android, 1 = iOS); channel/pincodeType is field h (0 = SMS PIN_CODE).
            w.writeByte((byte) 2);
            w.writeString(String.valueOf(com.bigoplatform.security.BigoAntiTamperService.CLIENT_VERSION_CODE)); // e: String.valueOf(skz.l(context)) ("4168")
            w.writeInt(securityUid);                                         // f: uid (0 or securityUid e.g. 550957402)
            String bfKey = securityUid != 0 ? String.valueOf(((long) securityUid) & 0xFFFFFFFFL) : String.valueOf(telNo);
            byte[] pinSecurityPacket = com.bigoplatform.security.BigoAntiTamperService.getInstance()
                    .signBfToken(bfKey, deviceId, "0.0.0.0", new byte[0]);
            w.writeByteArray(pinSecurityPacket);                             // g: do6.D("b_f", uid/telNo) -> libanti NativeBridge.n5
            w.writeInt(0);                                                   // h: pincodeType (0 = PinCodeType.PIN_CODE)
            Map<String, String> clientInfo = new LinkedHashMap<>();
            clientInfo.put("devName", "Samsung, SM-S918B");
            clientInfo.put("sdkVersion", "34");
            clientInfo.put("countryCode", cleanCc.equals("961") ? "LB" : "US");
            clientInfo.put("country", cleanCc.equals("961") ? "LB" : "US");
            clientInfo.put("supportCaptcha", "1");
            clientInfo.put("platform", "2");
            clientInfo.put("deviceId", deviceId);
            clientInfo.put("pkgName", "sg.bigo.live");
            clientInfo.put("version_code", "4168");
            clientInfo.put("client_ver", "6.55.2");
            clientInfo.put("business", String.valueOf((int) effectiveBizType));
            clientInfo.put("pinCodeType", "0");
            w.writeMapStringString(clientInfo);                              // i: clientInfo map (xwn.v & up7.v in official APK)

            byte[] packet = YYBufferWriter.framePacket(URI_P_GET_PIN_CODE, w.toByteArray());
            transport.write(packet);
            logger.info("[MobileLinkdClient] Dispatched PGetPINCode (URI 256001, " + packet.length + " bytes, bizType=" + effectiveBizType + ", uid=" + (((long) securityUid) & 0xFFFFFFFFL) + ") to " + res.connectedHost);

            byte[] hdr = readExact(transport, 10);
            if (hdr == null) {
                res.success = false;
                res.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                res.message = "BIGO LBS closed connection before PGetPINCodeRes.";
                return res;
            }
            int respLen = ((hdr[0] & 0xFF)) | ((hdr[1] & 0xFF) << 8) | ((hdr[2] & 0xFF) << 16) | ((hdr[3] & 0xFF) << 24);
            int respUri = ((hdr[4] & 0xFF)) | ((hdr[5] & 0xFF) << 8) | ((hdr[6] & 0xFF) << 16) | ((hdr[7] & 0xFF) << 24);
            byte[] payload = respLen > 10 ? readExact(transport, respLen - 10) : new byte[0];

            if (respUri == URI_P_GET_PIN_CODE_RES && payload != null && payload.length >= 4) {
                com.bigoplatform.protocol.PGetPINCodeRes parsed =
                        com.bigoplatform.protocol.PGetPINCodeRes.unmarshall(new YYBufferReader(payload));
                int rCode = parsed.getResCode();
                res.resCode = rCode;
                res.channelCode = parsed.getChannelCode() != null ? (int) parsed.getChannelCode() : null;
                res.requiredPincodeType = parsed.getRequiredPincodeType();
                res.redirectUrl = parsed.getRedirectUrl();

                if (parsed.isNewSmsInitiated()) {
                    // resCode=200 proves BIGO LBS accepted PGetPINCode and requested a new SMS;
                    // handset SMS delivery is NOT independently confirmed until the owner receives the OTP.
                    res.success = true;
                    res.providerRequestAccepted = true;
                    res.smsDispatched = false;
                    res.newSmsInitiated = true;
                    res.smsDeliveryConfirmed = false;
                    res.dispatchStatus = "PROVIDER_REQUEST_ACCEPTED";
                    res.state = AuthenticationState.VERIFICATION_REQUIRED;
                    res.message = "BIGO LBS accepted PGetPINCode (resCode=" + rCode + ", operation=" + res.operationType + "). Handset SMS delivery is not independently confirmed until the OTP is received.";
                } else if (parsed.isCooldown522()) {
                    // Code 522: This request did NOT initiate a new SMS (cooldown active).
                    // An earlier SMS may already have been sent, but delivery is NOT confirmed by this response.
                    res.success = false;
                    res.smsDispatched = false;
                    res.newSmsInitiated = false;
                    res.dispatchStatus = "NO_NEW_SMS_COOLDOWN_ACTIVE";
                    res.state = AuthenticationState.VERIFICATION_REQUIRED;
                    res.message = "BIGO LBS returned code 522 (cooldown active): this request did NOT initiate a new SMS. An earlier SMS may already have been sent, but delivery is not confirmed by this response.";
                } else {
                    AuthErrorCatalog.ErrorGuidance g = AuthErrorCatalog.resolve(rCode);
                    res.success = false;
                    res.smsDispatched = false;
                    res.newSmsInitiated = false;
                    res.state = g.canonicalState;
                    if (rCode == 300) {
                        res.dispatchStatus = "PROVIDER_REJECTED";
                        res.message = "Provider Rejected SMS Request (code 300): BIGO LBS rejected PGetPINCode (SMS NOT dispatched). Do not auto-retry.";
                    } else if (rCode == 525) {
                        res.dispatchStatus = "SMS_NOT_DISPATCHED";
                        res.message = "Verification Channel Abnormal (code 525): BIGO server flagged the request as abnormal and did NOT dispatch an SMS OTP."
                                + (res.requiredPincodeType != null ? (" requiredPincodeType=" + res.requiredPincodeType) : "");
                    } else if (rCode == 544 || rCode == 545) {
                        res.dispatchStatus = "CHALLENGE_REQUIRED";
                        res.message = g.title + " (code " + rCode + "): Interactive CAPTCHA challenge required. SMS was NOT dispatched.";
                    } else if (rCode == 453 || rCode == 456) {
                        res.dispatchStatus = "TEMPORARILY_RESTRICTED";
                        res.message = g.title + " (code " + rCode + "): Temporarily rate-limited by BIGO. SMS was NOT dispatched.";
                    } else if (rCode == 526) {
                        res.dispatchStatus = "RECOVERY_HANDOFF_REQUIRED";
                        res.message = "New Device Verification Required (code 526): SMS was NOT dispatched. Approve in official BIGO LIVE app.";
                    } else {
                        res.dispatchStatus = "FAILED";
                        res.message = g.title + " (code " + rCode + "): " + g.description;
                    }
                }
                logger.info("[MobileLinkdClient] Received PGetPINCodeRes (URI 256257): resCode=" + rCode + ", dispatchStatus=" + res.dispatchStatus + ", channelCode=" + res.channelCode + ", requiredPinType=" + res.requiredPincodeType);
            } else {
                res.success = false;
                res.state = AuthenticationState.INVALID_RESPONSE;
                res.message = "Unexpected LBS response URI " + respUri + " (expected 256257).";
            }
        } catch (Exception e) {
            res.success = false;
            res.state = AuthenticationState.CONNECTION_FAILED;
            res.message = "SMS PIN request error: " + e.getMessage();
        } finally {
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        res.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
        return res;
    }

    /**
     * Completes official BIGO LBS login for:
     * 1) Direct Phone + SMS Code Login (PhoneVerifyFragment / axi.e: PCS_LoginLbs URI 512257, authType=5 PIN_CODE, businessType=7)
     * 2) Second Auth / 2FA Security SMS Verification (SecurityVerifyPinCodeFragment / axi.c: PCS_LoginLbs URI 512257, authType=10 SECURITY_VERIFY_PIN_CODE, businessType=8, c=securityUid)
     * 3) Second Auth / 2FA Security Pay-Password Verification (SecurityVerifyPayPwdFragment / j810.java / axi.K: PCS_GetSalt b=true + SHA1+Base64 -> PCS_LoginLbs URI 512257, authType=11 SECURITY_VERIFY_PAY_PWD, businessType=8, c=securityUid)
     */
    public MobileAuthNetworkResult verifySmsPinCodeAndLogin(
            String cleanCc,
            String cleanPhone,
            String pinCode,
            byte businessType,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {
        return verifySmsPinCodeAndLogin(cleanCc, cleanPhone, pinCode, businessType, 0, null, deviceId, report);
    }

    public MobileAuthNetworkResult verifySmsPinCodeAndLogin(
            String cleanCc,
            String cleanPhone,
            String pinCode,
            byte businessType,
            int securityUid,
            String payPassword,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {

        MobileAuthNetworkResult result = new MobileAuthNetworkResult();
        long startNano = System.nanoTime();
        String fullPhone = (cleanCc != null ? cleanCc : "") + (cleanPhone != null ? cleanPhone : "");

        boolean isPayPwdMode = (securityUid != 0 && payPassword != null && !payPassword.isBlank());
        boolean isSecurityPinMode = (securityUid != 0 && !isPayPwdMode);
        if (!isPayPwdMode && (pinCode == null || pinCode.trim().isEmpty())) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "6-digit SMS verification code (or 6-digit Security Password) is required.";
            return result;
        }
        if (securityUid == 0 && fullPhone.isBlank()) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Phone number or Security UID is required.";
            return result;
        }

        if (deviceId == null || deviceId.isBlank() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex((fullPhone.isBlank() ? String.valueOf(securityUid) : fullPhone) + "_sg.bigo.live");
        }
        result.deviceId = deviceId;
        String unsignedUidStr = String.valueOf(((long) securityUid) & 0xFFFFFFFFL);
        result.userId = securityUid != 0 ? unsignedUidStr : fullPhone;

        LinkdTransport transport = null;
        try {
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(45000); // 45s read timeout for pay-pwd PCS_GetSalt on BIGO LBS
                        transport = t;
                        result.connectedHost = host + ":" + port;
                        break;
                    } catch (Exception ex) {
                        logger.warning("[MobileLinkdClient] requestSmsPinCode failed connecting to " + host + ":" + port + ": " + ex.getMessage());
                        if (t != null) { try { t.close(); } catch (Exception ignore2) {} }
                    }
                }
                if (transport != null) break;
            }
            if (transport == null) {
                result.state = AuthenticationState.CONNECTION_FAILED;
                result.failureSource = "LOCAL_ENGINE";
                result.failureReason = "Unable to connect to BIGO LBS gateway for Second Auth / SMS verification.";
                return result;
            }

            int authType;
            String loginUserId;
            byte[] tokenBytes;
            byte effectiveBizType;

            if (isPayPwdMode) {
                // Mode 3: SecurityVerifyPayPwdFragment (j810.java + v.java + axi.K: authType=11, businessType=8)
                authType = 11;
                loginUserId = unsignedUidStr;
                effectiveBizType = (byte) 8;

                // Step A: Fetch Pay-Password Salt via PCS_GetSalt (v.java with l=true -> pCS_GetSalt.b=1)
                YYBufferWriter saltW = new YYBufferWriter();
                saltW.writeString(DEFAULT_APP_ID);      // z: appId
                saltW.writeInt(1001);                   // y: seqId
                saltW.writeString(deviceId);            // x: deviceId
                saltW.writeByte(0);                     // w: reGen = false
                long phoneLong = 0L;
                try { if (!fullPhone.isBlank()) phoneLong = Long.parseLong(fullPhone); } catch (Exception ignored) {}
                saltW.writeLong(phoneLong);             // v: telNo
                saltW.writeInt(securityUid);            // u: uid = securityUid (required for pay-pwd salt lookup)
                saltW.writeString(unsignedUidStr);      // a: userName = unsignedUidStr
                saltW.writeInt(1);                      // b: saltType = 1 (isPayPwd / pay password mode)

                byte[] saltFrame = YYBufferWriter.framePacket(URI_PCS_GET_SALT, saltW.toByteArray());
                transport.write(saltFrame);
                byte[] saltHdr = readExact(transport, 10);
                if (saltHdr == null) {
                    result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "BIGO LBS closed connection during pay-password PCS_GetSalt.";
                    return result;
                }
                YYBufferReader shR = new YYBufferReader(saltHdr);
                int sTotalLen = shR.readInt();
                int sRespUri = shR.readInt();
                byte[] sBody = sTotalLen > 10 ? readExact(transport, sTotalLen - 10) : new byte[0];
                if (sRespUri != URI_PCS_GET_SALT_RES || sBody == null) {
                    result.state = AuthenticationState.INVALID_RESPONSE;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "Unexpected pay-password salt response URI: " + sRespUri;
                    return result;
                }
                YYBufferReader sbR = new YYBufferReader(sBody);
                int saltResCode = sbR.readInt();
                sbR.readString(); // appId
                sbR.readInt();    // seqId
                sbR.readString(); // deviceId
                sbR.readByte();   // reGen
                sbR.readLong();   // telNo
                sbR.readInt();    // uid
                sbR.readString(); // userName
                byte[] paySaltBytes = sbR.readByteArray();
                if (saltResCode != 200 || paySaltBytes == null || paySaltBytes.length == 0) {
                    AuthErrorCatalog.ErrorGuidance g = AuthErrorCatalog.resolve(saltResCode);
                    result.resCode = saltResCode;
                    result.state = g.canonicalState;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "Security Password Salt rejected (code " + saltResCode + "): " + g.description;
                    return result;
                }

                // Step B: Exact j810.java SHA-1 + Base64(NO_WRAP) pay-password encryption
                String trimmedPwd = payPassword.trim();
                if (trimmedPwd.length() > 6) trimmedPwd = trimmedPwd.substring(0, 6);
                String md5PayPwd = md5Hex(trimmedPwd); // wkz.r(strTrim) in SecurityVerifyPayPwdFragment.java:98
                String sub = md5PayPwd.length() >= 5
                        ? md5PayPwd.substring(5, md5PayPwd.length() - 5 > 8 ? 13 : md5PayPwd.length())
                        : "";
                byte[] firstSha1 = MessageDigest.getInstance("SHA-1").digest((md5PayPwd + sub).getBytes(StandardCharsets.UTF_8));
                byte[] combined = new byte[firstSha1.length + 10 + paySaltBytes.length];
                System.arraycopy(firstSha1, 6, combined, 0, 10);
                System.arraycopy(firstSha1, 0, combined, 10, firstSha1.length);
                System.arraycopy(paySaltBytes, 0, combined, firstSha1.length + 10, paySaltBytes.length);
                byte[] secondSha1 = MessageDigest.getInstance("SHA-1").digest(combined);
                String encodedPayToken = Base64.getEncoder().encodeToString(secondSha1);
                tokenBytes = encodedPayToken.getBytes(StandardCharsets.UTF_8);
            } else if (isSecurityPinMode) {
                // Mode 2: SecurityVerifyPinCodeFragment (axi.c: authType=10, businessType=8, c=securityUid)
                authType = 10;
                loginUserId = unsignedUidStr;
                tokenBytes = pinCode.trim().getBytes(StandardCharsets.UTF_8);
                effectiveBizType = (byte) 8;
            } else {
                // Mode 1: PhoneVerifyFragment Direct Phone + SMS Code Login (axi.e: authType=5, businessType=7)
                authType = 5;
                loginUserId = fullPhone;
                tokenBytes = pinCode.trim().getBytes(StandardCharsets.UTF_8);
                effectiveBizType = (businessType == 5 || businessType == 7) ? (byte) 7 : businessType;
            }

            String isoCountry = AuthProviderRegistry.findCountry(cleanCc) != null
                    ? AuthProviderRegistry.findCountry(cleanCc).iso2
                    : (cleanCc != null && cleanCc.equals("961") ? "LB" : "US");

            // Frame and send PCS_LoginLbs (URI 512257) exactly as sg.bigo.sdk.network.yymeet.lbs.w.a()
            YYBufferWriter loginWriter = new YYBufferWriter();
            loginWriter.writeString(DEFAULT_APP_ID);      // z: appId
            loginWriter.writeString(DEFAULT_APP_SECRET);  // y: appSecret
            loginWriter.writeInt(authType);               // x: authType (5=PIN_CODE, 10=SECURITY_VERIFY_PIN_CODE, 11=SECURITY_VERIFY_PAY_PWD)
            loginWriter.writeString(loginUserId);         // w: userId (fullPhone for authType=5, unsignedUidStr for authType=10/11)
            loginWriter.writeByteArray(tokenBytes);       // v: token (pinCode bytes or encrypted pay-pwd bytes)
            loginWriter.writeString(deviceId);            // u: deviceId
            loginWriter.writeInt(BigoAntiTamperService.SDK_VERSION_FULL);              // a: sdkVersion
            loginWriter.writeInt(BigoAntiTamperService.USER_FLAG_WIFI);                 // b: userFlag (sc7.u(3, 13))
            if (authType == 3 || authType == 10 || authType == 11) {
                loginWriter.writeInt(securityUid);        // c: uid (written when x == 3 || 11 || 10 per PCS_LoginLbs.marshall)
            }
            loginWriter.writeLong(0L);                    // d: curPhone
            loginWriter.writeString("Samsung, SM-S918B"); // e: curDev
            loginWriter.writeInt(1);                      // f: networkType
            loginWriter.writeShort((short) BigoAntiTamperService.CLIENT_VERSION_CODE);         // g: defaultLbsVersion
            loginWriter.writeShort((short) 164);          // h: aux_flag (4 | 32 | 128 from h7.java + w.java)
            loginWriter.writeString("");                  // i: aux_data
            loginWriter.writeString("google");            // j: channel
            loginWriter.writeShort(0);                    // k: backupLbsVersion
            loginWriter.writeByte(0);                     // l: linkedStep
            loginWriter.writeInt(0);                      // m: clientIp
            loginWriter.writeShort(0);                    // n: proxySwitch
            loginWriter.writeInt(0);                      // o: proxyTimestamp
            loginWriter.writeString("");                  // p: mcc
            loginWriter.writeString("");                  // q: mnc
            loginWriter.writeString(isoCountry);          // r: countryCode
            loginWriter.writeByte(effectiveBizType);      // s: businessType (7=PIN_CODE login, 8=SECURITY_VERIFY)
            loginWriter.writeByteArray(null);             // t: redundancy
            loginWriter.writeInt(1003);                   // A: seqId

            // ExtraClientInfo
            loginWriter.writeByte(0);                     // z: netType
            loginWriter.writeByte(0);                     // y: platform
            loginWriter.writeInt(0);                      // x: latitude
            loginWriter.writeInt(0);                      // w: longitude
            loginWriter.writeInt(0);                      // v: locType
            loginWriter.writeString("");                  // u: mcc
            loginWriter.writeString("");                  // a: mnc
            loginWriter.writeString("");                  // b: mcc2
            loginWriter.writeString("");                  // c: mnc2
            loginWriter.writeString("");                  // d: netMCC
            loginWriter.writeString("");                  // e: netMNC
            loginWriter.writeString("");                  // f: gpsCountryCode
            loginWriter.writeString(isoCountry);          // g: countryCode
            loginWriter.writeInt(2);                      // h: extInfo Map
            loginWriter.writeString("telCountryCode");
            loginWriter.writeString(isoCountry);
            loginWriter.writeString("supportCaptcha");
            loginWriter.writeString("1");

            // Trailing fields in PCS_LoginLbs
            loginWriter.writeByte(1);                     // C: clientType = 1
            loginWriter.writeInt(0);                      // D: pincodeType = 0 (PinCodeType.PIN_CODE)
            loginWriter.writeByte(0);                     // E: flashcallAnswerFlag = 0
            loginWriter.writeInt(0);                      // F: flashcallAnswerTime = 0
            loginWriter.writeByteArray(BigoAntiTamperService.getInstance().signBfToken(deviceId, deviceId, "0.0.0.0", null)); // G: libanti n5
            loginWriter.writeInt(0);                      // H: extInfo map

            byte[] loginFrame = YYBufferWriter.framePacket(URI_PCS_LOGIN_LBS, loginWriter.toByteArray());
            transport.write(loginFrame);
            result.requestSubmitted = true;
            result.bytesDispatched += loginFrame.length;
            logger.info("[MobileLinkdClient] Dispatched PCS_LoginLbs (URI 512257, authType=" + authType + ", bizType=" + effectiveBizType + ", userId=" + com.bigoplatform.util.LogMask.maskId(loginUserId) + ", " + loginFrame.length + " bytes) to " + result.connectedHost);

            byte[] hdr = readExact(transport, 10);
            if (hdr == null) {
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "BIGO LBS closed connection before PCS_LoginLbsRes.";
                return result;
            }
            YYBufferReader hdrR = new YYBufferReader(hdr);
            int respLen = hdrR.readInt();
            int respUri = hdrR.readInt();
            byte[] payload = respLen > 10 ? readExact(transport, respLen - 10) : new byte[0];
            result.responseReceived = true;
            result.responseUri = respUri;
            result.bytesReceived += respLen;

            if (respUri == URI_PCS_LOGIN_LBS_RES && payload != null && payload.length >= 4) {
                YYBufferReader lrReader = new YYBufferReader(payload);
                int lResCode = lrReader.readInt();
                String lUserId = lrReader.readString();
                int lUid = lrReader.readInt();
                byte[] lCookie = lrReader.readByteArray();
                int lTimestamp = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lAppId = lrReader.hasRemaining() ? lrReader.readInt() : 0;
                int lClientIp = lrReader.hasRemaining() ? lrReader.readInt() : 0;

                List<LinkdServerAddress> linkdList = new ArrayList<>();
                if (lrReader.hasRemaining()) {
                    try {
                        int linkdCount = lrReader.readInt();
                        for (int i = 0; i < linkdCount && lrReader.hasRemaining(); i++) {
                            String sIp = lrReader.readString();
                            int sGrp = lrReader.readInt();
                            int portCount = lrReader.readInt();
                            List<Integer> ports = new ArrayList<>();
                            for (int p = 0; p < portCount && lrReader.hasRemaining(); p++) {
                                ports.add(lrReader.readShort() & 0xFFFF);
                            }
                            linkdList.add(new LinkdServerAddress(sIp, sGrp, ports));
                        }
                    } catch (Exception ignored) {}
                }

                result.resCode = lResCode;
                result.verifiedUid = lUid != 0 ? lUid : securityUid;
                if (lUserId != null && !lUserId.isEmpty()) {
                    result.userId = lUserId;
                }
                result.sessionCookie = lCookie;
                result.serverTimestamp = lTimestamp;
                result.serverAppId = lAppId;
                result.clientIp = lClientIp;
                result.linkdServers = linkdList;

                // Unpack extended fields (serviceToken, securityTokenA, auxData, extInfo)
                if (lrReader.hasRemaining()) {
                    try {
                        if (lrReader.hasRemaining()) lrReader.readString(); // c: lastDev
                        if (lrReader.hasRemaining()) lrReader.readString(); // d: last_passwd
                        if (lrReader.hasRemaining()) lrReader.readByte();   // e: status
                        if (lrReader.hasRemaining()) lrReader.readShort();  // f: defaultLbsVersion
                        if (lrReader.hasRemaining()) {
                            int dMap = lrReader.readInt();
                            for (int m = 0; m < dMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) {
                            int bkpLinkd = lrReader.readInt();
                            for (int b = 0; b < bkpLinkd && lrReader.hasRemaining(); b++) {
                                lrReader.readString();
                                lrReader.readInt();
                                int pc = lrReader.readInt();
                                for (int p = 0; p < pc && lrReader.hasRemaining(); p++) {
                                    lrReader.readShort();
                                }
                            }
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // i: aux_flag
                        result.auxData = lrReader.hasRemaining() ? lrReader.readString() : "";
                        if (lrReader.hasRemaining()) lrReader.readInt();   // k: shortId
                        result.extInfo = lrReader.hasRemaining() ? lrReader.readString() : "";
                        if (lrReader.hasRemaining()) lrReader.readShort(); // m: backupLbsVersion
                        if (lrReader.hasRemaining()) {
                            int bMap = lrReader.readInt();
                            for (int m = 0; m < bMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) {
                            byte[] sToken = lrReader.readByteArray();
                            if (sToken != null && sToken.length > 0) {
                                result.serviceToken = sToken;
                            }
                        }
                        if (lrReader.hasRemaining()) lrReader.readShort(); // p: hardcodeProxyVersion
                        if (lrReader.hasRemaining()) {
                            int hpMap = lrReader.readInt();
                            for (int m = 0; m < hpMap && lrReader.hasRemaining(); m++) {
                                lrReader.readInt();
                                lrReader.readShort();
                            }
                        }
                        if (lrReader.hasRemaining()) result.proxySwitch = lrReader.readShort();
                        if (lrReader.hasRemaining()) result.proxyTimestamp = lrReader.readInt();
                        if (lrReader.hasRemaining()) lrReader.readByte();  // t: df_threshold
                        if (lrReader.hasRemaining()) {
                            byte[] secTokenA = lrReader.readByteArray();
                            if (secTokenA != null && secTokenA.length > 0) {
                                result.securityToken = secTokenA;
                            }
                        }
                    } catch (Exception ignored) {}
                }

                if (lResCode == 200 || lResCode == 0) {
                    result.isSuccess = true;
                    result.state = AuthenticationState.LBS_AUTHENTICATED;
                    result.failureReason = "BIGO LBS login verified (PCS_LoginLbsRes URI 512513, authType=" + authType + ", resCode=" + lResCode + ", UID=" + (((long) result.verifiedUid) & 0xFFFFFFFFL) + ").";
                } else if (lResCode == 421) {
                    result.isChallengeRequired = true;
                    result.state = AuthenticationState.VERIFICATION_REQUIRED;
                    result.failureSource = "REMOTE_GATEWAY";
                    // FIX: mirror executeMobileLogin's 421 handling (line ~827-840) so a 421 hit via the
                    // SMS-login path (authType=5, no securityUid supplied yet) also surfaces securityUid +
                    // supportedMethods to the caller, instead of silently dropping them (both fields stayed
                    // at their zero/empty defaults here previously, unlike the password-login path).
                    long unsignedUid421 = ((long) result.verifiedUid) & 0xFFFFFFFFL;
                    result.securityUid = unsignedUid421;
                    result.supportedMethods.clear();
                    result.supportedMethods.add("AUTH_TYPE_10_SMS");
                    result.supportedMethods.add("AUTH_TYPE_11_SECURITY_PASSWORD");
                    result.failureReason = "Second Authentication Required (421) [UID " + unsignedUid421 + "]: Enter Security UID " + unsignedUid421 + " to complete 2FA Security Verification (AuthType 10 SMS or AuthType 11 Security Password).";
                } else {
                    AuthErrorCatalog.ErrorGuidance g = AuthErrorCatalog.resolve(lResCode);
                    result.state = g.canonicalState;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = g.title + " (code " + lResCode + ") [UID " + (((long) result.verifiedUid) & 0xFFFFFFFFL) + "]: " + g.description + " Recovery: " + g.recoveryGuidance;
                }
                logger.info("[MobileLinkdClient] Received PCS_LoginLbsRes (URI 512513, authType=" + authType + "): resCode=" + lResCode + ", UID=" + (((long) result.verifiedUid) & 0xFFFFFFFFL));
            } else {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Unexpected LBS response URI " + respUri + " (expected 512513).";
            }
        } catch (Exception e) {
            result.state = AuthenticationState.CONNECTION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "SMS/Second-Auth verification exception: " + e.getMessage();
        } finally {
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
        return result;
    }

    /**
     * Official BIGO APK registration protocol:
     * Mirrors sg.bigo.sdk.network.yymeet.lbs.b (LbsRegisterUser) / PAppUserRegister (URI 770817) -> PAppUserRegisterRes (URI 771329).
     * Dispatches real registration packet to BIGO LBS gateway over TCP.
     * When resCode == 200, extracts newly assigned UID, sessionCookie, serviceToken, BIGO ID (shortId), and Linkd server cluster.
     */
    public MobileAuthNetworkResult registerNewUserByPhone(
            String cleanCc,
            String cleanPhone,
            String pinCode,
            String password,
            String nickname,
            byte gender,
            String deviceId,
            AuthenticationDiagnostics.AccountAuthReport report) {

        MobileAuthNetworkResult result = new MobileAuthNetworkResult();
        long startNano = System.nanoTime();
        long startTime = System.currentTimeMillis();
        String fullPhone = (cleanCc != null ? cleanCc : "") + (cleanPhone != null ? cleanPhone : "");

        if (fullPhone.isBlank()) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Phone number is required for registration.";
            return result;
        }
        if (pinCode == null || pinCode.trim().isEmpty()) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "SMS verification code (pinCode) is required for registration.";
            return result;
        }
        if (password == null || password.trim().isEmpty()) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Password is required for registration.";
            return result;
        }

        long telNo = 0L;
        try {
            telNo = Long.parseLong(fullPhone);
        } catch (NumberFormatException nfe) {
            result.state = AuthenticationState.AUTHENTICATION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Invalid phone number format: " + com.bigoplatform.util.LogMask.maskId(fullPhone);
            return result;
        }

        if (deviceId == null || deviceId.isBlank() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(fullPhone + "_sg.bigo.live");
        }
        result.deviceId = deviceId;
        result.userId = fullPhone;

        LinkdTransport transport = null;
        try {
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(45000); // 45s read timeout for pay-pwd PCS_GetSalt on BIGO LBS
                        transport = t;
                        result.connectedHost = host + ":" + port;
                        break;
                    } catch (Exception ex) {
                        logger.warning("[MobileLinkdClient] requestSmsPinCode failed connecting to " + host + ":" + port + ": " + ex.getMessage());
                        if (t != null) { try { t.close(); } catch (Exception ignore2) {} }
                    }
                }
                if (transport != null) break;
            }
            if (transport == null) {
                result.state = AuthenticationState.CONNECTION_FAILED;
                result.failureSource = "LOCAL_ENGINE";
                result.failureReason = "Unable to connect to BIGO LBS gateway for registration.";
                return result;
            }

            int seqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            Map<String, String> userInfos = new LinkedHashMap<>();
            if (nickname != null && !nickname.isBlank()) {
                userInfos.put("nick_name", nickname.trim());
            }
            if (gender > 0) {
                userInfos.put("sex", String.valueOf((int) gender));
            }

            // Framing matching sg.bigo.sdk.network.yymeet.proto.lbs.PAppUserRegister (URI 770817)
            // APK field order from LbsRegisterUser.java: z,y,x,w,v,u,a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p,q,s,t,A,B
            // FIX: removed incorrect inline ExtraClientInfo block (8 empty strings + map) which was not in APK proto.
            // countryCode (q) is written as a 2-byte short lang code, not a string.
            // clientVersionCode updated to 4168 (matches APK sg.bigo.live 6.55.2 versionCode).
            YYBufferWriter regWriter = new YYBufferWriter();
            regWriter.writeString(deviceId);                                         // z: deviceId
            regWriter.writeInt(seqId);                                               // y: seqId
            regWriter.writeLong(telNo);                                              // x: telNo
            regWriter.writeShort((short) 1);                                         // w: lang (1 = en)
            regWriter.writeString(DEFAULT_APP_ID);                                   // v: appId
            regWriter.writeString(DEFAULT_APP_SECRET);                               // u: appSecret
            regWriter.writeString("Samsung, SM-S918B");                              // a: devName
            regWriter.writeInt(27);                                                  // b: flag ((true?1:0)|24|2 = 27)
            regWriter.writeString(pinCode.trim());                                   // c: pinCode
            regWriter.writeMapStringString(userInfos);                               // d: userInfos
            // BIGO APK PhoneRegisterFragment calls wkz.r(password) -> 32-character lowercase hex MD5.
            // BIGO LBS database stores the password as this MD5 hash, which is later matched during PCS_LoginLbs.
            String regPwd = (password != null && password.trim().matches("^[a-fA-F0-9]{32}$"))
                    ? password.trim().toLowerCase()
                    : md5Hex(password != null ? password.trim() : "");
            regWriter.writeString(regPwd);                                           // e: user_passwd (MD5 hex)
            regWriter.writeInt(0);                                                   // f: 0 (reserved)
            regWriter.writeString("official");                                       // g: channel
            regWriter.writeShort((short) 0);                                         // h: defaultLbsVersion
            regWriter.writeInt(4168);                                                // i: clientVersionCode (sg.bigo.live 6.55.2)
            regWriter.writeShort((short) 0);                                         // j: backupLbsVersion
            regWriter.writeByte(0);                                                  // k: linkedStep
            regWriter.writeInt(0);                                                   // l: clientIp
            regWriter.writeShort((short) 0);                                         // m: proxySwitch
            regWriter.writeInt(0);                                                   // n: proxyTimestamp
            regWriter.writeString("");                                               // o: mcc
            regWriter.writeString("");                                               // p: mnc
            regWriter.writeString(cleanCc != null ? cleanCc : "961");               // q: countryCode (dial code string)

            // r: ExtraClientInfo (sg.bigo.svcapi.clientinfo.ExtraClientInfo in sg.bigo.live APK)
            // Exactly 14 bytes header (byte z, byte y, int x, int w, int v) + 8 strings + 1 map
            regWriter.writeByte(0);                                                  // z: netType (0)
            regWriter.writeByte(1);                                                  // y: platform (1 = Android)
            regWriter.writeInt(0);                                                   // x: latitude (0)
            regWriter.writeInt(0);                                                   // w: longitude (0)
            regWriter.writeInt(0);                                                   // v: locType (0)
            regWriter.writeString("");                                               // u: mcc
            regWriter.writeString("");                                               // a: mnc
            regWriter.writeString("");                                               // b: mcc2
            regWriter.writeString("");                                               // c: mnc2
            regWriter.writeString("");                                               // d: netMCC
            regWriter.writeString("");                                               // e: netMNC
            regWriter.writeString(cleanCc != null ? cleanCc : "961");               // f: gpsCountryCode
            regWriter.writeString(cleanCc != null ? cleanCc : "961");               // g: countryCode
            regWriter.writeMapStringString(Collections.emptyMap());                  // h: extInfo (empty Map<String, String>, size=0)

            regWriter.writeByte(1);                                                  // s: clientType (1 = Android)
            regWriter.writeInt(0);                                                   // t: pincodeType (0 = PinCodeType.PIN_CODE)
            regWriter.writeByte(0);                                                  // A: flashcallAnswerFlag
            regWriter.writeInt(0);                                                   // B: flashcallAnswerTime

            byte[] regFrame = YYBufferWriter.framePacket(URI_P_APP_USER_REGISTER, regWriter.toByteArray());
            transport.write(regFrame);
            result.requestSubmitted = true;
            logger.info("[MobileLinkdClient] Dispatched PAppUserRegister (URI " + URI_P_APP_USER_REGISTER
                    + ", " + regFrame.length + " bytes, phone=" + com.bigoplatform.util.LogMask.maskId(fullPhone) + ") to " + result.connectedHost);

            byte[] hdr = readExact(transport, 10);
            if (hdr == null) {
                result.state = AuthenticationState.REMOTE_CONNECTION_CLOSED;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "BIGO LBS closed connection during PAppUserRegister.";
                return result;
            }

            YYBufferReader hr = new YYBufferReader(hdr);
            int totalLen = hr.readInt();
            int respUri = hr.readInt();
            result.responseUri = respUri;
            byte[] body = totalLen > 10 ? readExact(transport, totalLen - 10) : new byte[0];

            if (respUri == URI_P_APP_USER_REGISTER_RES && body != null && body.length >= 4) {
                YYBufferReader br = new YYBufferReader(body);
                int resCode = br.readInt();
                result.resCode = resCode;
                result.responseReceived = true;

                if (resCode == 200 || resCode == 0) {
                    String devId = br.readString();
                    int respSeq = br.readInt();
                    long rTel = br.readLong();
                    int rUid = br.readInt();
                    byte[] rCookie = br.readByteArray();
                    int rTimestamp = br.readInt();
                    int rAppId = br.readInt();
                    int rClientIp = br.readInt();

                    // CImLinkdInfo array d:
                    // Matching sg.bigo.sdk.network.proto.lbs.CImLinkdInfo:
                    // String y (host); int z (m_uGrpId); List<Short> x (ports: int count + short array)
                    int linkdCount = br.readInt();
                    List<LinkdServerAddress> linkdList = new ArrayList<>();
                    for (int li = 0; li < linkdCount && br.hasRemaining(); li++) {
                        String sHost = br.readString();
                        int sGrp = br.readInt();
                        int portCount = br.readInt();
                        List<Integer> ports = new ArrayList<>();
                        for (int pi = 0; pi < portCount && br.hasRemaining(); pi++) {
                            ports.add(br.readShort() & 0xFFFF);
                        }
                        if (sHost != null && !sHost.isBlank() && !ports.isEmpty()) {
                            linkdList.add(new LinkdServerAddress(sHost, sGrp, ports));
                        }
                    }

                    int shortId = 0;
                    byte[] sToken = new byte[0];
                    try {
                        String lastDev = br.hasRemaining() ? br.readString() : "";
                        int rF = br.hasRemaining() ? br.readInt() : 0;
                        String userPasswd = br.hasRemaining() ? br.readString() : "";
                        int appTestFlag = br.hasRemaining() ? br.readInt() : 0;
                        short defaultLbsVer = br.hasRemaining() ? br.readShort() : 0;

                        // defaultLbs Map<Integer, Short>
                        if (br.hasRemaining()) {
                            int mapSize = br.readInt();
                            for (int mi = 0; mi < mapSize && br.hasRemaining(); mi++) {
                                int ipInt = br.readInt();
                                short portShort = br.readShort();
                                String ipStr = String.format("%d.%d.%d.%d", (ipInt & 0xFF), ((ipInt >> 8) & 0xFF), ((ipInt >> 16) & 0xFF), ((ipInt >> 24) & 0xFF));
                                int portInt = portShort & 0xFFFF;
                                if (portInt > 0 && !ipStr.equals("0.0.0.0")) {
                                    linkdList.add(new LinkdServerAddress(ipStr, 0, List.of(portInt)));
                                }
                            }
                        }

                        // k: CImLinkdInfo array
                        if (br.hasRemaining()) {
                            int kCount = br.readInt();
                            for (int ki = 0; ki < kCount && br.hasRemaining(); ki++) {
                                String kHost = br.readString();
                                int kGrp = br.readInt();
                                int kPortCount = br.readInt();
                                List<Integer> kPorts = new ArrayList<>();
                                for (int kpi = 0; kpi < kPortCount && br.hasRemaining(); kpi++) {
                                    kPorts.add(br.readShort() & 0xFFFF);
                                }
                                if (kHost != null && !kHost.isBlank() && !kPorts.isEmpty()) {
                                    linkdList.add(new LinkdServerAddress(kHost, kGrp, kPorts));
                                }
                            }
                        }

                        shortId = br.hasRemaining() ? br.readInt() : 0;
                        int flag = br.hasRemaining() ? br.readInt() : 0;
                        String prevNick = br.hasRemaining() ? br.readString() : "";
                        short backupVer = br.hasRemaining() ? br.readShort() : 0;

                        // backupLbs map
                        if (br.hasRemaining()) {
                            int bMapSize = br.readInt();
                            for (int bi = 0; bi < bMapSize && br.hasRemaining(); bi++) {
                                br.readInt();
                                br.readShort();
                            }
                        }

                        sToken = br.hasRemaining() ? br.readByteArray() : new byte[0];
                    } catch (Exception parseTailEx) {
                        logger.warning("[MobileLinkdClient] Warning parsing trailing fields of PAppUserRegisterRes: " + parseTailEx.getMessage());
                    }

                    result.isSuccess = true;
                    result.verifiedUid = rUid;
                    result.userId = fullPhone;
                    result.deviceId = (devId != null && !devId.isBlank()) ? devId : deviceId;
                    result.serverTimestamp = rTimestamp;
                    result.serverAppId = rAppId;
                    result.clientIp = rClientIp;
                    result.sessionCookie = rCookie;
                    result.serviceToken = sToken;
                    result.linkdServers = linkdList;
                    result.state = AuthenticationState.AUTHENTICATED_MOBILE;

                    logger.info("[MobileLinkdClient] PAppUserRegister SUCCESS! Created new BIGO Account: UID=" + rUid + ", BigoId=" + shortId + ", LinkdServers=" + linkdList.size());
                } else if (resCode == 409) {
                    result.state = AuthenticationState.SERVER_REJECTED;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = "Phone number is already registered in BIGO LIVE (resCode 409). Please log in with your phone and password.";
                    logger.warning("[MobileLinkdClient] PAppUserRegister: Phone already registered (resCode 409)");
                } else {
                    AuthErrorCatalog.ErrorGuidance guidance = AuthErrorCatalog.resolve(resCode);
                    result.state = guidance.canonicalState != null ? guidance.canonicalState : AuthenticationState.SERVER_REJECTED;
                    result.failureSource = "REMOTE_GATEWAY";
                    result.failureReason = guidance.title + " (code " + resCode + "): " + guidance.description + " Recovery: " + guidance.recoveryGuidance;
                    logger.warning("[MobileLinkdClient] PAppUserRegister REJECTED: code=" + resCode + " â€” " + result.failureReason);
                }
            } else {
                result.state = AuthenticationState.INVALID_RESPONSE;
                result.failureSource = "REMOTE_GATEWAY";
                result.failureReason = "Unexpected response URI " + respUri + " (expected " + URI_P_APP_USER_REGISTER_RES + ").";
            }
        } catch (Exception e) {
            result.state = AuthenticationState.CONNECTION_FAILED;
            result.failureSource = "LOCAL_ENGINE";
            result.failureReason = "Registration error: " + e.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        return result;
    }

    public static class FullProfileQueryResult {
        public boolean success = false;
        public int resCode = -1;
        public int uid = 0;
        public Map<String, String> rawAttributes = new LinkedHashMap<>();
        public int fansCount = 0;
        public int followCount = 0;
        public boolean followCountVerified = false;
        public String connectedHost = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
    }

    public static class ProfileUpdateResult {
        public boolean success = false;
        public int resCode = -1;
        public int uid = 0;
        public Map<String, String> dispatchedColumns = new LinkedHashMap<>();
        public String connectedHost = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
    }

    public static class PayHistoryQueryResult {
        public boolean success = false;
        public int resCode = -1;
        public int uid = 0;
        public int qryType = 1;
        public int page = 1;
        public String rawJsonBody = "";
        public String connectedHost = null;
        public String failureReason = null;
        public String evidence = null;
        public long roundTripTimeMs = 0;
    }

    /**
     * Queries comprehensive BIGO user profile attributes via PCS_AppGetUserInfoReq (URI 595485 -> 595741)
     * AND follower/following metrics via PCS_GetFollowCountReq (URI 847901 -> 848157) over Linkd.
     */
    public FullProfileQueryResult executeQueryFullProfile(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode) {
        return executeQueryFullProfileImpl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode);
    }

    private FullProfileQueryResult executeQueryFullProfileImpl(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode) {

        FullProfileQueryResult result = new FullProfileQueryResult();
        result.uid = uid;
        long startNano = System.nanoTime();

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }
        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }
        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;
        boolean authenticated = false;

        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            try {
                reusedSession.profileQueue.clear();
                int seq1 = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_AppGetUserInfoReq uReq = new com.bigoplatform.protocol.PCS_AppGetUserInfoReq(seq1, uid);
                com.bigoplatform.protocol.PCS_GetFollowCountReq fReq = new com.bigoplatform.protocol.PCS_GetFollowCountReq(seq1 + 1, uid);
                reusedSession.writeLock.lock();
                try {
                    reusedSession.transport.write(uReq.toFramedPacket());
                    reusedSession.transport.write(fReq.toFramedPacket());
                } finally {
                    reusedSession.writeLock.unlock();
                }
                long deadline = System.currentTimeMillis() + 2200;
                boolean gotUser = false;
                boolean gotFollow = false;
                while (System.currentTimeMillis() < deadline && (!gotUser || !gotFollow)) {
                    long rem = Math.max(50, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = reusedSession.profileQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_AppGetUserInfoRes.URI) {
                        com.bigoplatform.protocol.PCS_AppGetUserInfoRes res =
                                com.bigoplatform.protocol.PCS_AppGetUserInfoRes.unmarshall(new YYBufferReader(pkt.body));
                        result.resCode = res.getResCode();
                        Map<String, String> attr = res.getUserInfo(uid);
                        if (attr != null) {
                            result.rawAttributes.putAll(attr);
                            result.success = (result.resCode == 200 || result.resCode == 0);
                        }
                        gotUser = true;
                    } else if (pkt.uri == com.bigoplatform.protocol.PCS_GetFollowCountReq.RES_URI) {
                        com.bigoplatform.protocol.PCS_GetFollowCountReq.FollowCountRes fRes =
                                com.bigoplatform.protocol.PCS_GetFollowCountReq.unmarshallRes(new YYBufferReader(pkt.body));
                        if (fRes.isSuccess()) {
                            result.fansCount = Math.max(0, fRes.fansCount);
                            result.followCount = Math.max(0, fRes.followCount);
                            result.followCountVerified = true;
                        }
                        gotFollow = true;
                    }
                }
                if (result.success) {
                    result.connectedHost = reusedSession.connectedHost;
                    result.evidence = "PCS_AppGetUserInfoRes (URI 595741) resCode=" + result.resCode
                            + ", attrs=" + result.rawAttributes.size()
                            + (result.followCountVerified ? (", PCS_GetFollowCountRes (URI 848157) fans=" + result.fansCount + ", following=" + result.followCount) : "");
                    result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
                    return result;
                }
            } catch (Exception ex) {
                logger.warning("[MobileLinkdClient] Reused session profile query fallback to fresh socket: " + ex.getMessage());
            }
        }

        try {
            boolean connected = false;
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    try {
                        transport = transportFactory.createTransport();
                        transport.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        transport.setReadTimeout(READ_TIMEOUT_MS);
                        connected = true;
                        result.connectedHost = s.getIp() + ":" + port;
                        break;
                    } catch (Exception ce) {
                        if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                    }
                }
                if (connected) break;
            }
            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd for profile query.";
                return result;
            }

            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                if (respUri == 512535 && respLen > 10 && respLen <= 65536) {
                    byte[] prepBody = readExact(transport, respLen - 10);
                    if (prepBody != null && prepBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepBody);
                        pr.readInt(); // uid
                        int prepRes = pr.readInt();
                        if (prepRes == 200 || prepRes == 0) {
                            YYBufferWriter loginWriter = new YYBufferWriter();
                            loginWriter.writeString(countryCode != null ? countryCode : "LB");
                            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                            LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "PCS_AppGetUserInfoReq");
                            if (loginAck.accepted) {
                                authenticated = true;
                            } else {
                                result.success = false;
                                result.resCode = loginAck.resCode;
                                result.failureReason = loginAck.failureReason;
                            }
                        } else {
                            result.resCode = prepRes;
                            result.failureReason = "Linkd gateway rejected session cookie with rCode=" + prepRes;
                        }
                    }
                }
            }

            if (transport != null && authenticated) {
                int seq1 = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_AppGetUserInfoReq uReq = new com.bigoplatform.protocol.PCS_AppGetUserInfoReq(seq1, uid);
                com.bigoplatform.protocol.PCS_GetFollowCountReq fReq = new com.bigoplatform.protocol.PCS_GetFollowCountReq(seq1 + 1, uid);
                transport.write(uReq.toFramedPacket());
                transport.write(fReq.toFramedPacket());

                transport.setReadTimeout(3000);
                long deadline = System.currentTimeMillis() + 3500;
                boolean gotUser = false;
                boolean gotFollow = false;
                while (System.currentTimeMillis() < deadline && (!gotUser || !gotFollow)) {
                    byte[] h = null;
                    try { h = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                    if (h == null) break;
                    YYBufferReader hr = new YYBufferReader(h);
                    int pLen = hr.readInt();
                    int pUri = hr.readInt();
                    if (pLen > 10 && pLen <= 131072) {
                        byte[] body = readExact(transport, pLen - 10);
                        if (body == null) break;
                        if (pUri == com.bigoplatform.protocol.PCS_AppGetUserInfoRes.URI) {
                            com.bigoplatform.protocol.PCS_AppGetUserInfoRes res =
                                    com.bigoplatform.protocol.PCS_AppGetUserInfoRes.unmarshall(new YYBufferReader(body));
                            result.resCode = res.getResCode();
                            Map<String, String> attr = res.getUserInfo(uid);
                            if (attr != null) {
                                result.rawAttributes.putAll(attr);
                                result.success = (result.resCode == 200 || result.resCode == 0);
                            }
                            gotUser = true;
                        } else if (pUri == com.bigoplatform.protocol.PCS_GetFollowCountReq.RES_URI) {
                            com.bigoplatform.protocol.PCS_GetFollowCountReq.FollowCountRes fRes =
                                    com.bigoplatform.protocol.PCS_GetFollowCountReq.unmarshallRes(new YYBufferReader(body));
                            if (fRes.isSuccess()) {
                                result.fansCount = Math.max(0, fRes.fansCount);
                                result.followCount = Math.max(0, fRes.followCount);
                                result.followCountVerified = true;
                            }
                            gotFollow = true;
                        }
                    }
                }
                result.evidence = "PCS_AppGetUserInfoRes (URI 595741) resCode=" + result.resCode
                        + ", attrs=" + result.rawAttributes.size()
                        + (result.followCountVerified ? (", PCS_GetFollowCountRes (URI 848157) fans=" + result.fansCount + ", following=" + result.followCount) : "");
            } else {
                result.failureReason = "Failed to authenticate Linkd session for profile query.";
            }
        } catch (Exception ex) {
            result.failureReason = "Exception querying full profile: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    /**
     * Dispatches PCS_AppUpdateUserInfo (URI 518173 -> 518429) on the account's authenticated Linkd session
     * to remotely update mutable profile columns (nick_name, data4, data2, loc, ht_code, data1, data5).
     */
    public ProfileUpdateResult executeUpdateUserInfo(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, Map<String, String> uinfos) {
        return executeUpdateUserInfoImpl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, uinfos);
    }

    private ProfileUpdateResult executeUpdateUserInfoImpl(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, Map<String, String> uinfos) {

        ProfileUpdateResult result = new ProfileUpdateResult();
        result.uid = uid;
        if (uinfos != null) result.dispatchedColumns.putAll(uinfos);
        long startNano = System.nanoTime();

        if (uinfos == null || uinfos.isEmpty()) {
            result.failureReason = "No profile update columns supplied.";
            return result;
        }
        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }
        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }
        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;
        boolean authenticated = false;

        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            try {
                reusedSession.profileQueue.clear();
                int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_AppUpdateUserInfo updReq =
                        new com.bigoplatform.protocol.PCS_AppUpdateUserInfo(seq, uid, uinfos);
                reusedSession.writeLock.lock();
                try {
                    reusedSession.transport.write(updReq.toFramedPacket());
                } finally {
                    reusedSession.writeLock.unlock();
                }
                long deadline = System.currentTimeMillis() + 2200;
                while (System.currentTimeMillis() < deadline) {
                    long rem = Math.max(50, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = reusedSession.profileQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_AppUpdateUserInfo.RES_URI) {
                        com.bigoplatform.protocol.PCS_AppUpdateUserInfo.UpdateUserInfoRes res =
                                com.bigoplatform.protocol.PCS_AppUpdateUserInfo.unmarshallRes(new YYBufferReader(pkt.body));
                        result.connectedHost = reusedSession.connectedHost;
                        result.resCode = res.resCode;
                        result.success = res.isSuccess();
                        result.evidence = "PCS_AppUpdateUserInfoRes (URI 518429) resCode=" + result.resCode + " on " + result.connectedHost;
                        result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
                        return result;
                    }
                }
            } catch (Exception ex) {
                logger.warning("[MobileLinkdClient] Reused session profile update fallback to fresh socket: " + ex.getMessage());
            }
        }

        try {
            boolean connected = false;
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    try {
                        transport = transportFactory.createTransport();
                        transport.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        transport.setReadTimeout(READ_TIMEOUT_MS);
                        connected = true;
                        result.connectedHost = s.getIp() + ":" + port;
                        break;
                    } catch (Exception ce) {
                        if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                    }
                }
                if (connected) break;
            }
            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd for profile update.";
                return result;
            }

            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                if (respUri == 512535 && respLen > 10 && respLen <= 65536) {
                    byte[] prepBody = readExact(transport, respLen - 10);
                    if (prepBody != null && prepBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepBody);
                        pr.readInt(); // uid
                        int prepRes = pr.readInt();
                        if (prepRes == 200 || prepRes == 0) {
                            YYBufferWriter loginWriter = new YYBufferWriter();
                            loginWriter.writeString(countryCode != null ? countryCode : "LB");
                            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                            LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "PCS_AppUpdateUserInfo");
                            if (loginAck.accepted) {
                                authenticated = true;
                            } else {
                                result.success = false;
                                result.resCode = loginAck.resCode;
                                result.failureReason = loginAck.failureReason;
                            }
                        } else {
                            result.resCode = prepRes;
                            result.failureReason = "Linkd gateway rejected session cookie with rCode=" + prepRes;
                        }
                    }
                }
            }

            if (transport != null && authenticated) {
                int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_AppUpdateUserInfo updReq =
                        new com.bigoplatform.protocol.PCS_AppUpdateUserInfo(seq, uid, uinfos);
                transport.write(updReq.toFramedPacket());
                logger.info("[MobileLinkdClient] Dispatched PCS_AppUpdateUserInfo (URI 518173) for UID " + uid + " with columns " + uinfos.keySet());

                transport.setReadTimeout(3000);
                long deadline = System.currentTimeMillis() + 3500;
                while (System.currentTimeMillis() < deadline) {
                    byte[] h = null;
                    try { h = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                    if (h == null) break;
                    YYBufferReader hr = new YYBufferReader(h);
                    int pLen = hr.readInt();
                    int pUri = hr.readInt();
                    if (pLen > 10 && pLen <= 65536) {
                        byte[] body = readExact(transport, pLen - 10);
                        if (body == null) break;
                        if (pUri == com.bigoplatform.protocol.PCS_AppUpdateUserInfo.RES_URI) {
                            com.bigoplatform.protocol.PCS_AppUpdateUserInfo.UpdateUserInfoRes res =
                                    com.bigoplatform.protocol.PCS_AppUpdateUserInfo.unmarshallRes(new YYBufferReader(body));
                            result.resCode = res.resCode;
                            result.success = res.isSuccess();
                            result.evidence = "PCS_AppUpdateUserInfoRes (URI 518429) resCode=" + result.resCode + " on " + result.connectedHost;
                            logger.info("[MobileLinkdClient] Received " + result.evidence);
                            break;
                        }
                    }
                }
                if (!result.success && result.failureReason == null) {
                    result.failureReason = result.resCode == -1
                            ? "No PCS_AppUpdateUserInfoRes (URI 518429) reply received within window."
                            : ("Upstream Linkd rejected profile update with resCode=" + result.resCode);
                }
            } else if (result.failureReason == null) {
                result.failureReason = "Failed to authenticate Linkd session for profile update.";
            }
        } catch (Exception ex) {
            result.failureReason = "Exception updating profile: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    /**
     * Queries BIGO payment/recharge diamond history over authenticated Linkd TCP socket
     * via PCS_QryPayHistoryReq (URI 181231 -> 181487).
     */
    public PayHistoryQueryResult executeQueryPayHistory(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, int qryType, int page) {
        if (!acquireUid(uid)) {
            PayHistoryQueryResult r = new PayHistoryQueryResult();
            r.uid = uid;
            r.failureReason = "Linkd operation for UID " + uid + " busy (another login/join in progress).";
            return r;
        }
        try {
            return executeQueryPayHistoryImpl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode, qryType, page);
        } finally {
            uidLock(uid).unlock();
        }
    }

    private PayHistoryQueryResult executeQueryPayHistoryImpl(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode, int qryType, int page) {

        PayHistoryQueryResult result = new PayHistoryQueryResult();
        result.uid = uid;
        result.qryType = qryType;
        result.page = page;
        long startNano = System.nanoTime();

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }
        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }
        String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
        String tokenStr = (serviceToken != null && serviceToken.length > 0)
                ? new String(serviceToken, StandardCharsets.UTF_8)
                : (sessionCookie != null ? bytesToHex(sessionCookie) : "");

        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        LinkdTransport transport = null;
        boolean keepSocketOpen = false;
        boolean authenticated = false;

        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            transport = reusedSession.transport;
            keepSocketOpen = true;
            result.connectedHost = reusedSession.connectedHost;
            try {
                reusedSession.walletQueue.clear();
                int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_QryPayHistoryReq req =
                        new com.bigoplatform.protocol.PCS_QryPayHistoryReq(seq, tokenStr, qryType, page);
                reusedSession.writeLock.lock();
                try {
                    transport.write(req.toFramedPacket());
                } finally {
                    reusedSession.writeLock.unlock();
                }
                long deadline = System.currentTimeMillis() + 3000;
                while (System.currentTimeMillis() < deadline) {
                    long rem = Math.max(50, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = reusedSession.walletQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_QryPayHistoryReq.RES_URI) {
                        com.bigoplatform.protocol.PCS_QryPayHistoryReq.QryPayHistoryRes res =
                                com.bigoplatform.protocol.PCS_QryPayHistoryReq.unmarshallRes(new YYBufferReader(pkt.body));
                        result.resCode = res.resCode;
                        result.rawJsonBody = res.resBody != null ? res.resBody : "";
                        result.success = res.isSuccess();
                        result.evidence = "PCS_QryPayHistoryRes (URI 181487) resCode=" + result.resCode + ", qryType=" + qryType + ", page=" + page;
                        break;
                    }
                }
            } catch (Exception ex) {
                result.failureReason = "Exception querying pay history on active session: " + ex.getMessage();
            } finally {
                result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            }
            return result;
        }

        try {
            boolean connected = false;
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    try {
                        transport = transportFactory.createTransport();
                        transport.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        transport.setReadTimeout(READ_TIMEOUT_MS);
                        connected = true;
                        result.connectedHost = s.getIp() + ":" + port;
                        break;
                    } catch (Exception ce) {
                        if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                    }
                }
                if (connected) break;
            }
            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd for payment history query.";
                return result;
            }

            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                if (respUri == 512535 && respLen > 10 && respLen <= 65536) {
                    byte[] prepBody = readExact(transport, respLen - 10);
                    if (prepBody != null && prepBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepBody);
                        pr.readInt(); // uid
                        int prepRes = pr.readInt();
                        if (prepRes == 200 || prepRes == 0) {
                            YYBufferWriter loginWriter = new YYBufferWriter();
                            loginWriter.writeString(countryCode != null ? countryCode : "LB");
                            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                            LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "PCS_QryPayHistoryReq");
                            if (loginAck.accepted) {
                                authenticated = true;
                            } else {
                                result.success = false;
                                result.resCode = loginAck.resCode;
                                result.failureReason = loginAck.failureReason;
                            }
                        } else {
                            result.resCode = prepRes;
                            result.failureReason = "Linkd gateway rejected session cookie with rCode=" + prepRes;
                        }
                    }
                }
            }

            if (transport != null && authenticated) {
                int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_QryPayHistoryReq req =
                        new com.bigoplatform.protocol.PCS_QryPayHistoryReq(seq, tokenStr, qryType, page);
                transport.write(req.toFramedPacket());

                transport.setReadTimeout(2500);
                long deadline = System.currentTimeMillis() + 3000;
                while (System.currentTimeMillis() < deadline) {
                    byte[] h = null;
                    try { h = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                    if (h == null) break;
                    YYBufferReader hr = new YYBufferReader(h);
                    int pLen = hr.readInt();
                    int pUri = hr.readInt();
                    if (pLen > 10 && pLen <= 131072) {
                        byte[] body = readExact(transport, pLen - 10);
                        if (body == null) break;
                        if (pUri == com.bigoplatform.protocol.PCS_QryPayHistoryReq.RES_URI) {
                            com.bigoplatform.protocol.PCS_QryPayHistoryReq.QryPayHistoryRes res =
                                    com.bigoplatform.protocol.PCS_QryPayHistoryReq.unmarshallRes(new YYBufferReader(body));
                            result.resCode = res.resCode;
                            result.rawJsonBody = res.resBody != null ? res.resBody : "";
                            result.success = res.isSuccess();
                            result.evidence = "PCS_QryPayHistoryRes (URI 181487) resCode=" + result.resCode + ", qryType=" + qryType + ", page=" + page;
                            break;
                        }
                    }
                }
            } else {
                result.failureReason = "Failed to authenticate Linkd session for payment history query.";
            }
        } catch (Exception ex) {
            result.failureReason = "Exception querying payment history: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (!keepSocketOpen && transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    public static class GiveGiftResult {
        public boolean success = false;
        public boolean requestTransmitted = false;
        public int uid;
        public int toUid;
        public long roomId;
        public int giftId;
        public int giftCount;
        public int seqId;
        public int resCode = -1;
        public String information = "";
        public String connectedHost;
        public String evidence;
        public String failureReason;
        public long roundTripTimeMs;
        public final Map<String, String> others = new LinkedHashMap<>();
    }

    /**
     * Dispatches PCS_GiveGiftReqV2 (URI 743049 -> 743305) over the account's authenticated Linkd TCP session.
     */
    public GiveGiftResult executeGiveGiftV2(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode,
            long roomId, int toUid, int giftId, int giftCount, byte vmType, String nickName, String headIconUrl) {
        if (!acquireUid(uid)) {
            GiveGiftResult r = new GiveGiftResult();
            r.uid = uid;
            r.toUid = toUid;
            r.roomId = roomId;
            r.giftId = giftId;
            r.giftCount = giftCount;
            r.failureReason = "Linkd operation for UID " + uid + " busy (another operation in progress).";
            return r;
        }
        try {
            return executeGiveGiftV2Impl(linkdServers, uid, userName, sessionCookie, serviceToken, securityToken,
                    clientIp, proxySwitch, proxyTimestamp, deviceId, countryCode,
                    roomId, toUid, giftId, giftCount, vmType, nickName, headIconUrl);
        } finally {
            uidLock(uid).unlock();
        }
    }

    private GiveGiftResult executeGiveGiftV2Impl(
            List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
            byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
            String deviceId, String countryCode,
            long roomId, int toUid, int giftId, int giftCount, byte vmType, String nickName, String headIconUrl) {
        GiveGiftResult result = new GiveGiftResult();
        result.uid = uid;
        result.toUid = toUid;
        result.roomId = roomId;
        result.giftId = giftId;
        result.giftCount = Math.max(1, giftCount);
        long startNano = System.nanoTime();

        if (deviceId == null || deviceId.isEmpty() || (!deviceId.matches("^[a-f0-9]{32}$") && !deviceId.matches("^[0-9]{6,20}$"))) {
            deviceId = md5Hex(deviceId != null ? (deviceId + "_sg.bigo.live") : (UUID.randomUUID().toString() + "_sg.bigo.live"));
        }
        String clientIpStr = ((clientIp & 0xFF) + "." + ((clientIp >> 8) & 0xFF) + "." + ((clientIp >> 16) & 0xFF) + "." + ((clientIp >> 24) & 0xFF));
        String secHex = (securityToken != null && securityToken.length > 0) ? Base64.getEncoder().encodeToString(securityToken) : "";
        int seq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
        result.seqId = seq;

        com.bigoplatform.protocol.PCS_GiveGiftReqV2 giftReq = new com.bigoplatform.protocol.PCS_GiveGiftReqV2(
                seq, uid, toUid, roomId, giftId, result.giftCount, vmType,
                nickName, headIconUrl, clientIpStr, deviceId, secHex
        );
        byte[] framed = giftReq.toFramedPacket();

        ActiveRoomSession reusedSession = findActiveSessionForUid(uid);
        if (reusedSession != null && reusedSession.isAlive && reusedSession.transport != null && reusedSession.transport.isConnected()) {
            result.connectedHost = reusedSession.connectedHost;
            try {
                // P3-002 FIX: use dedicated giftQueue (exclusive via acquireUid lock).
                // Clearing is now safe — no unrelated events in this queue.
                reusedSession.giftQueue.clear();
                reusedSession.writeLock.lock();
                try {
                    reusedSession.transport.write(framed);
                } finally {
                    reusedSession.writeLock.unlock();
                }
                result.requestTransmitted = true;
                long deadline = System.currentTimeMillis() + 4000;
                while (System.currentTimeMillis() < deadline) {
                    long rem = Math.max(50, deadline - System.currentTimeMillis());
                    RawLinkdPacket pkt = reusedSession.giftQueue.poll(rem, java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (pkt == null) break;
                    if (pkt.uri == com.bigoplatform.protocol.PCS_GiveGiftReqV2.RES_URI) {
                        com.bigoplatform.protocol.PCS_GiveGiftReqV2.GiveGiftAckV2 ack =
                                com.bigoplatform.protocol.PCS_GiveGiftReqV2.unmarshallAck(new YYBufferReader(pkt.body));
                        result.resCode = ack.resCode;
                        result.information = ack.information;
                        result.others.putAll(ack.others);
                        result.success = ack.isSuccess();
                        result.evidence = "PCS_GiveGiftAckV2 (URI 743305) resCode=" + ack.resCode + " info=" + ack.information + " on " + result.connectedHost;
                        break;
                    }
                }
                if (!result.success && result.failureReason == null) {
                    result.failureReason = result.resCode == -1
                            ? "No PCS_GiveGiftAckV2 (URI 743305) reply received within window."
                            : ("BIGO Linkd rejected gift send with resCode=" + result.resCode + (result.information.isEmpty() ? "" : (" (" + result.information + ")")));
                }
            } catch (Exception ex) {
                result.failureReason = "Exception sending gift on active session: " + ex.getMessage();
            } finally {
                result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            }
            return result;
        }

        if (linkdServers == null || linkdServers.isEmpty()) {
            result.failureReason = "No assigned Linkd gateway servers.";
            return result;
        }

        LinkdTransport transport = null;
        try {
            boolean connected = false;
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    try {
                        transport = transportFactory.createTransport();
                        transport.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        transport.setReadTimeout(READ_TIMEOUT_MS);
                        connected = true;
                        result.connectedHost = s.getIp() + ":" + port;
                        break;
                    } catch (Exception ce) {
                        if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
                    }
                }
                if (connected) break;
            }
            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd for gift dispatch.";
                return result;
            }

            String resolvedUserName = (userName != null && !userName.isEmpty()) ? userName : String.valueOf(uid);
            byte[] prepReqBody = buildPrepareLoginLinkdBody(uid, sessionCookie, resolvedUserName, deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            boolean authenticated = false;
            byte[] prepHeader = readExact(transport, 10);
            if (prepHeader != null) {
                YYBufferReader phr = new YYBufferReader(prepHeader);
                int respLen = phr.readInt();
                int respUri = phr.readInt();
                if (respUri == 512535 && respLen > 10 && respLen <= 65536) {
                    byte[] prepBody = readExact(transport, respLen - 10);
                    if (prepBody != null && prepBody.length >= 8) {
                        YYBufferReader pr = new YYBufferReader(prepBody);
                        pr.readInt();
                        int prepRes = pr.readInt();
                        if (prepRes == 200 || prepRes == 0) {
                            YYBufferWriter loginWriter = new YYBufferWriter();
                            loginWriter.writeString(countryCode != null ? countryCode : "LB");
                            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));
                            LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "PCS_GiveGiftReqV2");
                            if (loginAck.accepted) {
                                authenticated = true;
                            } else {
                                result.success = false;
                                result.resCode = loginAck.resCode;
                                result.failureReason = loginAck.failureReason;
                            }
                        } else {
                            result.resCode = prepRes;
                            result.failureReason = "Linkd gateway rejected session cookie with rCode=" + prepRes;
                        }
                    }
                }
            }

            boolean joinedTempRoom = false;
            if (authenticated) {
                if (roomId > 0) {
                    int joinSeq = (int) ((System.currentTimeMillis() - 100) & 0x7FFFFFFF);
                    com.bigoplatform.protocol.PCS_UserJoinMediaGroup joinReq =
                            new com.bigoplatform.protocol.PCS_UserJoinMediaGroup(joinSeq, roomId, deviceId);
                    transport.write(joinReq.toFramedPacket());
                    transport.write(buildJoinChannel2Packet(joinSeq + 1, uid, roomId, clientIp, countryCode));
                    transport.write(buildRoomPingPacket(joinSeq + 2, roomId));
                    transport.setReadTimeout(2000);
                    long jDeadline = System.currentTimeMillis() + 2500;
                    while (System.currentTimeMillis() < jDeadline) {
                        byte[] jh;
                        try { jh = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                        if (jh == null) break;
                        YYBufferReader jhr = new YYBufferReader(jh);
                        int jLen = jhr.readInt(), jUri = jhr.readInt(); jhr.readShort();
                        if (jLen > 10 && jLen <= 131072) {
                            byte[] jb = readExact(transport, jLen - 10);
                            if (jb == null) break;
                            if (jUri == com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.URI) {
                                com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes jRes =
                                        com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.unmarshall(new YYBufferReader(jb));
                                if (jRes.getResCode() == 0 || jRes.getResCode() == 200) {
                                    joinedTempRoom = true;
                                } else {
                                    result.resCode = jRes.getResCode();
                                    result.failureReason = "Room join rejected before gift send (15747 resCode=" + jRes.getResCode() + ")";
                                    return result;
                                }
                                break;
                            }
                        }
                    }
                    if (!joinedTempRoom) {
                        result.resCode = -1;
                        result.failureReason = "No PCS_UserJoinMediaGroupRes (15747) confirmation received before gift send.";
                        return result;
                    }
                }
                transport.write(framed);
                result.requestTransmitted = true;

                transport.setReadTimeout(3500);
                long deadline = System.currentTimeMillis() + 4000;
                while (System.currentTimeMillis() < deadline) {
                    byte[] h = null;
                    try { h = readExact(transport, 10); } catch (SocketTimeoutException ste) { break; }
                    if (h == null) break;
                    YYBufferReader hr = new YYBufferReader(h);
                    int pLen = hr.readInt();
                    int pUri = hr.readInt();
                    if (pLen > 10 && pLen <= 131072) {
                        byte[] body = readExact(transport, pLen - 10);
                        if (body == null) break;
                        if (pUri == com.bigoplatform.protocol.PCS_GiveGiftReqV2.RES_URI) {
                            com.bigoplatform.protocol.PCS_GiveGiftReqV2.GiveGiftAckV2 ack =
                                    com.bigoplatform.protocol.PCS_GiveGiftReqV2.unmarshallAck(new YYBufferReader(body));
                            result.resCode = ack.resCode;
                            result.information = ack.information;
                            result.others.putAll(ack.others);
                            result.success = ack.isSuccess();
                            result.evidence = "PCS_GiveGiftAckV2 (URI 743305) resCode=" + ack.resCode + " info=" + ack.information + " on " + result.connectedHost;
                            break;
                        }
                    }
                }
                if (!result.success && result.failureReason == null) {
                    result.failureReason = result.resCode == -1
                            ? "No PCS_GiveGiftAckV2 (URI 743305) reply received within window."
                            : ("BIGO Linkd rejected gift send with resCode=" + result.resCode + (result.information.isEmpty() ? "" : (" (" + result.information + ")")));
                }
            }
        } catch (Exception ex) {
            result.failureReason = "Exception dispatching gift: " + ex.getMessage();
        } finally {
            result.roundTripTimeMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            if (transport != null) {
                if (roomId > 0) {
                    try {
                        transport.write(new com.bigoplatform.protocol.PCS_UserLeaveMediaGroup(
                                (int) (System.currentTimeMillis() & 0x7FFFFFFF), roomId, 0L).toFramedPacket());
                    } catch (Exception ignored) {}
                }
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    public static class GiftCatalogResult {
        public boolean success = false;
        public boolean catalogAvailable = false;
        public String catalogSource = "UNAVAILABLE";
        public int resCode = -1;
        public String failureReason;
        public List<Map<String, Object>> catalog = new ArrayList<>();

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("success", success);
            map.put("catalogAvailable", catalogAvailable);
            map.put("catalogSource", catalogSource);
            map.put("resCode", resCode);
            if (failureReason != null) map.put("failureReason", failureReason);
            map.put("catalog", catalog);
            return map;
        }
    }

    /**
     * Unmarshalls a single VGiftInfoV14 record matching sg.bigo.live.protocol.gift.VGiftInfoV14.
     */
    private static Map<String, Object> readVGiftInfoV14(YYBufferReader r) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("giftId", r.readInt());
        item.put("giftType", r.readShort());
        item.put("area", r.readString());
        item.put("name", r.readString());
        item.put("imgUrl", r.readString());
        item.put("roomType", r.readInt());
        item.put("sortKey", r.readInt());
        item.put("sortKeyGame", r.readInt());
        item.put("oldCombo", r.readShort());
        item.put("showType", r.readShort());
        item.put("moneyType", r.readShort());
        item.put("price", r.readInt());
        item.put("desc", r.readString());
        item.put("showUrl", r.readString());
        item.put("descUrl", r.readString());
        item.put("iconUrl", r.readString());
        item.put("giftVersion", r.readShort());
        item.put("combo", r.readShort());
        item.put("giftStory", r.readString());
        item.put("others", r.readMapStringString());
        return item;
    }

    private static final long GIFT_CATALOG_CACHE_TTL_MS = 1_800_000L; // 30 minutes
    private static final int GIFT_CATALOG_MAX_ITEMS = 250; // 10 batches x 25
    private static final long GIFT_CATALOG_TOTAL_BUDGET_MS = 12_000L;

    private static final class CachedGiftCatalog {
        final GiftCatalogResult result;
        final long cachedAtMs;

        CachedGiftCatalog(GiftCatalogResult result, long cachedAtMs) {
            this.result = result;
            this.cachedAtMs = cachedAtMs;
        }
    }

    private final Map<Integer, CachedGiftCatalog> giftCatalogCacheByUid = new ConcurrentHashMap<>();

    public void invalidateGiftCatalogCache(int uid) {
        if (uid > 0) {
            giftCatalogCacheByUid.remove(uid);
        }
    }

    /**
     * Reads packets from an already-authenticated Linkd transport until the expected response URI arrives
     * or the bounded timeout expires. Invalidates the per-UID gift cache immediately if a kick arrives.
     */
    private byte[] readCorrelatedPacket(LinkdTransport transport, int uid, int expectedUri, long timeoutMs) throws IOException {
        long boundedMs = Math.max(500L, Math.min(timeoutMs, 4000L));
        transport.setReadTimeout((int) boundedMs);
        long deadline = System.currentTimeMillis() + boundedMs;
        while (System.currentTimeMillis() < deadline) {
            byte[] rh;
            try {
                rh = readExact(transport, 10);
            } catch (SocketTimeoutException ste) {
                break;
            }
            if (rh == null) break;
            YYBufferReader rhr = new YYBufferReader(rh);
            int pLen = rhr.readInt();
            int pUri = rhr.readInt();
            if (pLen > 10 && pLen <= 524288) {
                byte[] body = readExact(transport, pLen - 10);
                if (body == null) break;
                if (pUri == 34839 || pUri == 1047) { // PCS_GlobalKick / PCS_ImKick
                    giftCatalogCacheByUid.remove(uid);
                    break;
                }
                if (pUri == expectedUri) {
                    return body;
                }
            }
        }
        return null;
    }

    /**
     * Queries the live BIGO gift catalogue over a SINGLE authenticated Linkd socket strictly for this UID using:
     * PCS_PrepareLoginLinkd (512279) -> 512535 -> PCS_LoginLinkd (512791) -> PCS_LoginLinkdRes (513047)
     * -> PCS_GetGiftListV10Req (URI 289261) -> PCS_GetGiftListV10Ack (URI 289517)
     * -> batched PCS_GetGiftInfoReq (URI 324333) -> PCS_GetGiftInfoAck (URI 324589).
     * Verified non-empty upstream catalogues are cached strictly per-UID for 30 minutes (never shared across accounts, never caching failures).
     */
    public GiftCatalogResult queryGiftCatalog(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userName,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            short proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryCode) {

        if (uid > 0) {
            CachedGiftCatalog cachedEntry = giftCatalogCacheByUid.get(uid);
            if (cachedEntry != null && cachedEntry.result != null
                    && cachedEntry.result.catalogAvailable && !cachedEntry.result.catalog.isEmpty()) {
                if ((System.currentTimeMillis() - cachedEntry.cachedAtMs) < GIFT_CATALOG_CACHE_TTL_MS) {
                    return cachedEntry.result;
                }
                giftCatalogCacheByUid.remove(uid, cachedEntry);
            }
        }

        GiftCatalogResult result = new GiftCatalogResult();
        if (linkdServers == null || linkdServers.isEmpty() || uid <= 0) {
            result.failureReason = "No authorized Linkd session available.";
            return result;
        }

        ActiveRoomSession liveRoomSession = findActiveSessionForUid(uid);
        if (liveRoomSession != null && liveRoomSession.isAlive) {
            result.failureReason = "ACCOUNT_IN_LIVE_ROOM_SESSION: uid " + uid + " is in room #" + liveRoomSession.roomId
                    + "; a separate Linkd login for gift catalogue would disconnect that room session. Use another account.";
            return result;
        }

        LinkdTransport transport = null;
        long totalDeadline = System.currentTimeMillis() + GIFT_CATALOG_TOTAL_BUDGET_MS;
        try {
            boolean connected = false;
            String lastConnectError = null;
            serverLoop:
            for (LinkdServerAddress s : prioritizeLinkdEndpoints(linkdServers)) {
                for (int port : s.getPorts()) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(s.getIp(), port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        connected = true;
                        break serverLoop;
                    } catch (Exception ce) {
                        lastConnectError = ce.getMessage();
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
            }

            if (!connected || transport == null) {
                result.failureReason = "Unable to connect to Linkd gateway: " + lastConnectError;
                return result;
            }

            // Step 1: PCS_PrepareLoginLinkd (512279) -> PCS_PrepareLoginLinkdRes (512535)
            byte[] prepReqBody = buildPrepareLoginLinkdBody(
                    uid, sessionCookie, userName != null ? userName : String.valueOf(uid),
                    deviceId, clientIp, proxySwitch, proxyTimestamp, countryCode, securityToken);
            transport.write(YYBufferWriter.framePacket(512279, prepReqBody));

            byte[] h = readExact(transport, 10);
            if (h == null) {
                result.failureReason = "No response to PCS_PrepareLoginLinkd (512279).";
                return result;
            }
            YYBufferReader hr = new YYBufferReader(h);
            int pLen = hr.readInt();
            int pUri = hr.readInt();
            if (pLen <= 10 || pLen > 65536 || pUri != 512535) {
                result.failureReason = "Unexpected response to PCS_PrepareLoginLinkd (pUri=" + pUri + ", pLen=" + pLen + ").";
                return result;
            }
            byte[] prepBody = readExact(transport, pLen - 10);
            if (prepBody == null || prepBody.length < 8) {
                result.failureReason = "Truncated PCS_PrepareLoginLinkdRes (512535) body.";
                return result;
            }
            YYBufferReader pr = new YYBufferReader(prepBody);
            pr.readInt(); // uid
            int prepRes = pr.readInt();
            if (prepRes != 200 && prepRes != 0) {
                giftCatalogCacheByUid.remove(uid);
                result.resCode = prepRes;
                result.failureReason = "PCS_PrepareLoginLinkd rejected with rCode=" + prepRes;
                return result;
            }

            // Step 2: PCS_LoginLinkd (512791) -> strictly await PCS_LoginLinkdRes (513047)
            YYBufferWriter loginWriter = new YYBufferWriter();
            loginWriter.writeString(countryCode != null ? countryCode : "LB");
            transport.write(YYBufferWriter.framePacket(512791, loginWriter.toByteArray()));

            LoginLinkdAckResult loginAck = awaitLoginLinkdRes(transport, uid, 4000L, "queryGiftCatalog");
            if (!loginAck.accepted) {
                giftCatalogCacheByUid.remove(uid);
                result.success = false;
                result.resCode = loginAck.resCode;
                result.failureReason = loginAck.failureReason;
                return result;
            }

            // Step 3: PCS_GetGiftListV10Req (289261) -> PCS_GetGiftListV10Ack (289517) on the SAME socket
            int listSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            YYBufferWriter listReq = new YYBufferWriter();
            listReq.writeInt(60); // appId
            listReq.writeInt(listSeq); // seqId
            listReq.writeInt(2); // clientType
            listReq.writeInt(60); // channelId
            transport.write(YYBufferWriter.framePacket(289261, listReq.toByteArray()));

            byte[] listPayload = readCorrelatedPacket(transport, uid, 289517, 4000L);
            if (listPayload == null || listPayload.length < 8) {
                result.failureReason = "PCS_GetGiftListV10Req (289261) returned no payload.";
                return result;
            }

            YYBufferReader listReader = new YYBufferReader(listPayload);
            listReader.readInt(); // seqId
            int errCode = listReader.readInt();
            result.resCode = errCode;
            if (errCode != 0 && errCode != 200) {
                if (errCode == 527 || errCode == 535) {
                    giftCatalogCacheByUid.remove(uid);
                }
                result.failureReason = "PCS_GetGiftListV10Ack returned errCode=" + errCode;
                return result;
            }

            List<Integer> giftIds = listReader.readList(r -> {
                int gid = r.readInt();
                r.readShort(); // giftVersion
                return gid;
            });

            if (giftIds.isEmpty()) {
                result.failureReason = "PCS_GetGiftListV10Ack returned an empty gift list.";
                return result;
            }

            // Step 4: Batched PCS_GetGiftInfoReq (324333) -> PCS_GetGiftInfoAck (324589) over the SAME socket
            // REA-verified: batchSize=25 keeps 324589 payloads well below frame limit; cap at 250 gifts / 12s budget.
            final int batchSize = 25;
            final int maxGifts = Math.min(giftIds.size(), GIFT_CATALOG_MAX_ITEMS);
            for (int i = 0; i < maxGifts; i += batchSize) {
                long remainingMs = totalDeadline - System.currentTimeMillis();
                if (remainingMs < 500L) {
                    logger.info("[MobileLinkdClient] Gift catalogue reached 12s time budget with " + result.catalog.size() + " gifts loaded.");
                    break;
                }
                List<Integer> batch = giftIds.subList(i, Math.min(i + batchSize, maxGifts));
                int infoSeq = (int) ((System.currentTimeMillis() + i + 1) & 0x7FFFFFFF);
                YYBufferWriter infoReq = new YYBufferWriter();
                infoReq.writeInt(60); // appId
                infoReq.writeInt(infoSeq); // seqId
                infoReq.writeInt(2); // clientType
                infoReq.writeList(batch, YYBufferWriter::writeInt);
                transport.write(YYBufferWriter.framePacket(324333, infoReq.toByteArray()));

                byte[] infoPayload = readCorrelatedPacket(transport, uid, 324589, Math.min(3000L, remainingMs));
                if (infoPayload != null && infoPayload.length >= 8) {
                    YYBufferReader infoReader = new YYBufferReader(infoPayload);
                    infoReader.readInt(); // seqId
                    int infoErr = infoReader.readInt();
                    if (infoErr == 0 || infoErr == 200) {
                        List<Map<String, Object>> batchItems = infoReader.readList(MobileLinkdClient::readVGiftInfoV14);
                        result.catalog.addAll(batchItems);
                    } else {
                        if (infoErr == 527 || infoErr == 535) {
                            giftCatalogCacheByUid.remove(uid);
                        }
                        if (result.failureReason == null) {
                            result.resCode = infoErr;
                            result.failureReason = "PCS_GetGiftInfoAck returned errCode=" + infoErr;
                        }
                    }
                } else {
                    if (result.failureReason == null) {
                        result.failureReason = "PCS_GetGiftInfoReq (324333) returned no payload for batch offset " + i;
                    }
                    break;
                }
            }

            if (!result.catalog.isEmpty()) {
                result.success = true;
                result.catalogAvailable = true;
                result.catalogSource = "UPSTREAM_LINKD";
                result.resCode = 0;
                result.failureReason = null;
                giftCatalogCacheByUid.put(uid, new CachedGiftCatalog(result, System.currentTimeMillis()));
                logger.info("[MobileLinkdClient] Loaded and cached " + result.catalog.size()
                        + " live upstream BIGO gifts for uid=" + uid + " over single Linkd socket.");
            } else if (result.failureReason == null) {
                result.failureReason = "PCS_GetGiftInfoAck returned no gift items.";
            }
        } catch (Exception ex) {
            result.failureReason = "Exception querying gift catalogue: " + ex.getMessage();
        } finally {
            if (transport != null) {
                try { transport.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    public static class PayPwdStatusResult {
        public boolean success;
        public int resCode = -1;
        public int uid;
        public boolean isPayPwdSet;
        public String connectedHost;
        public String evidence;
        public String failureReason;
        public long roundTripTimeMs;
    }

    /**
     * Official read-only BIGO LBS check: PCheckIsSetPayPassword (URI 261121) -> PCheckIsSetPayPasswordRes (URI 261377).
     */
    public PayPwdStatusResult checkIsSetPayPassword(int uid, String deviceId) {
        PayPwdStatusResult result = new PayPwdStatusResult();
        result.uid = uid;
        long startNano = System.nanoTime();
        if (uid == 0) {
            result.failureReason = "Valid BIGO UID is required for PCheckIsSetPayPassword.";
            return result;
        }
        String devId = (deviceId != null && !deviceId.isBlank())
                ? deviceId
                : md5Hex(String.valueOf(((long) uid) & 0xFFFFFFFFL) + "_sg.bigo.live");

        LinkdTransport transport = null;
        try {
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = host + ":" + port;
                        break;
                    } catch (Exception ex) {
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
                if (transport != null) break;
            }
            if (transport == null) {
                result.failureReason = "Unable to connect to BIGO LBS gateway for PCheckIsSetPayPassword.";
                return result;
            }

            int seqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            com.bigoplatform.protocol.PCheckIsSetPayPassword req =
                    new com.bigoplatform.protocol.PCheckIsSetPayPassword(seqId, devId, uid);
            byte[] packet = req.toFramedPacket();
            transport.write(packet);
            logger.info("[MobileLinkdClient] Dispatched PCheckIsSetPayPassword (URI 261121, " + packet.length + " bytes, uid=" + (((long) uid) & 0xFFFFFFFFL) + ") to " + result.connectedHost);

            byte[] hdr = readExact(transport, 10);
            if (hdr == null) {
                result.failureReason = "BIGO LBS closed connection before PCheckIsSetPayPasswordRes.";
                return result;
            }
            int respLen = ((hdr[0] & 0xFF)) | ((hdr[1] & 0xFF) << 8) | ((hdr[2] & 0xFF) << 16) | ((hdr[3] & 0xFF) << 24);
            int respUri = ((hdr[4] & 0xFF)) | ((hdr[5] & 0xFF) << 8) | ((hdr[6] & 0xFF) << 16) | ((hdr[7] & 0xFF) << 24);
            byte[] payload = respLen > 10 && respLen <= 65536 ? readExact(transport, respLen - 10) : new byte[0];

            if (respUri == com.bigoplatform.protocol.PCheckIsSetPayPasswordRes.URI && payload != null) {
                com.bigoplatform.protocol.PCheckIsSetPayPasswordRes parsed =
                        com.bigoplatform.protocol.PCheckIsSetPayPasswordRes.unmarshall(new YYBufferReader(payload));
                result.resCode = parsed.getResCode();
                result.isPayPwdSet = parsed.isPayPwdSet();
                result.success = parsed.isSuccess();
                result.roundTripTimeMs = (System.nanoTime() - startNano) / 1_000_000L;
                result.evidence = "PCheckIsSetPayPasswordRes (URI 261377) resCode=" + parsed.getResCode()
                        + ", uid=" + (((long) parsed.getUid()) & 0xFFFFFFFFL)
                        + ", isPayPwdSet=" + parsed.isPayPwdSet()
                        + ", host=" + result.connectedHost;
                if (!result.success) {
                    result.failureReason = "BIGO LBS rejected PCheckIsSetPayPassword with resCode=" + parsed.getResCode();
                }
            } else {
                result.failureReason = "Unexpected LBS response URI=" + respUri + " (expected 261377).";
            }
        } catch (Exception ex) {
            result.failureReason = "Exception in PCheckIsSetPayPassword: " + ex.getMessage();
        } finally {
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        return result;
    }

    public static class UpdatePasswordResult {
        public boolean success;
        public int resCode = -1;
        public int saltResCode = -1;
        public String connectedHost;
        public String evidence;
        public String failureReason;
        public long roundTripTimeMs;
        /** Release 7: true once PUpdatePassword (URI 51997) was written to the Linkd socket. */
        public boolean requestDispatched;
        /** Release 7: URI of the parsed answer (52253 when PUpdatePasswordRes arrived), 0 when none. */
        public int responseUri;
        /** Release 7: PUpdatePasswordRes.isParsedComplete() of the answer (false when none arrived). */
        public boolean parsedComplete;
    }

    /**
     * Official authenticated in-app BIGO password change:
     * 1) LBS PCS_GetSalt (URI 260609, reGenerate=1, saltType=0) -> salt + newSalt
     * 2) Linkd PCS_PrepareLoginLinkd (512279) + PCS_LoginLinkd (512791 -> 513047 resCode=200)
     * 3) Linkd PUpdatePassword (URI 51997) -> PUpdatePasswordRes (URI 52253, resCode=200)
     */
    public UpdatePasswordResult executeUpdatePassword(
            List<LinkdServerAddress> linkdServers,
            int uid,
            String userId,
            byte[] sessionCookie,
            byte[] serviceToken,
            byte[] securityToken,
            int clientIp,
            int proxySwitch,
            int proxyTimestamp,
            String deviceId,
            String countryIso,
            String cleanCc,
            String cleanPhone,
            String oldPassword,
            String newPassword) {
        UpdatePasswordResult result = new UpdatePasswordResult();
        long startNano = System.nanoTime();
        if (uid == 0 || linkdServers == null || linkdServers.isEmpty() || oldPassword == null || newPassword == null) {
            result.failureReason = "Authenticated session, Linkd servers, oldPassword, and newPassword are required.";
            return result;
        }
        String devId = (deviceId != null && !deviceId.isBlank())
                ? deviceId
                : md5Hex(String.valueOf(((long) uid) & 0xFFFFFFFFL) + "_sg.bigo.live");

        long telNo = 0L;
        try {
            if (cleanPhone != null && !cleanPhone.isBlank()) {
                telNo = Long.parseLong((cleanCc != null ? cleanCc : "") + cleanPhone);
            }
        } catch (NumberFormatException ignored) {}

        byte[] oldSalt = null;
        byte[] newSalt = null;
        LinkdTransport lbsTransport = null;
        try {
            for (String host : LBS_SERVERS) {
                for (int port : LBS_PORTS) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(host, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        lbsTransport = t;
                        break;
                    } catch (Exception ex) {
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
                if (lbsTransport != null) break;
            }
            if (lbsTransport == null) {
                result.failureReason = "Unable to connect to BIGO LBS for PCS_GetSalt (reGenerate=1).";
                return result;
            }
            int saltSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            YYBufferWriter sw = new YYBufferWriter();
            sw.writeString(DEFAULT_APP_ID);
            sw.writeInt(saltSeq);
            sw.writeString(devId);
            sw.writeByte((byte) 1); // reGenerate = true
            sw.writeLong(telNo);
            sw.writeInt(uid);
            sw.writeString(userId != null ? userId : "");
            sw.writeInt(0); // saltType = 0
            lbsTransport.write(YYBufferWriter.framePacket(URI_PCS_GET_SALT, sw.toByteArray()));

            byte[] hdr = readExact(lbsTransport, 10);
            if (hdr == null) {
                result.failureReason = "BIGO LBS closed connection during PCS_GetSalt (reGenerate=1).";
                return result;
            }
            int totalLen = ((hdr[0] & 0xFF)) | ((hdr[1] & 0xFF) << 8) | ((hdr[2] & 0xFF) << 16) | ((hdr[3] & 0xFF) << 24);
            int respUri = ((hdr[4] & 0xFF)) | ((hdr[5] & 0xFF) << 8) | ((hdr[6] & 0xFF) << 16) | ((hdr[7] & 0xFF) << 24);
            byte[] body = totalLen > 10 && totalLen <= 65536 ? readExact(lbsTransport, totalLen - 10) : new byte[0];
            if (respUri != URI_PCS_GET_SALT_RES || body == null || body.length < 4) {
                result.failureReason = "Unexpected LBS response for PCS_GetSalt: uri=" + respUri;
                return result;
            }
            YYBufferReader r = new YYBufferReader(body);
            result.saltResCode = r.readInt();
            r.readString(); r.readInt(); r.readString(); r.readByte(); r.readLong(); r.readInt(); r.readString();
            oldSalt = r.readByteArray();
            newSalt = r.readByteArray();
            if (result.saltResCode != 200 || oldSalt == null || oldSalt.length == 0 || newSalt == null || newSalt.length == 0) {
                result.failureReason = "BIGO LBS PCS_GetSalt (reGenerate=1) rejected or missing salts: resCode=" + result.saltResCode;
                return result;
            }
        } catch (Exception ex) {
            result.failureReason = "Exception fetching salts for PUpdatePassword: " + ex.getMessage();
            return result;
        } finally {
            if (lbsTransport != null) { try { lbsTransport.close(); } catch (Exception ignored) {} }
        }

        byte[] oldMd5Bytes = md5Hex(oldPassword).getBytes(StandardCharsets.UTF_8);
        byte[] newMd5Bytes = md5Hex(newPassword).getBytes(StandardCharsets.UTF_8);
        byte[] encOld = computeNativePwEncrypt(oldMd5Bytes, oldSalt);
        byte[] encNew = computeNativePwEncrypt(newMd5Bytes, newSalt);
        byte[] oldPasswdField = bytesToHex(encOld).toLowerCase(java.util.Locale.ROOT).getBytes(StandardCharsets.UTF_8);
        byte[] newPasswdField = bytesToHex(encNew).toLowerCase(java.util.Locale.ROOT).getBytes(StandardCharsets.UTF_8);

        Map<String, String> clientInfo = new LinkedHashMap<>();
        clientInfo.put("deviceId", devId);
        clientInfo.put("gaid", "");
        clientInfo.put("hdid", devId);
        clientInfo.put("devName", "Samsung, SM-S918B");
        clientInfo.put("sdkVersion", "34");
        clientInfo.put("pkgName", "sg.bigo.live");

        LinkdTransport transport = null;
        try {
            for (LinkdServerAddress srv : linkdServers) {
                if (srv == null || srv.ip == null || srv.ports == null) continue;
                for (int port : srv.ports) {
                    LinkdTransport t = null;
                    try {
                        t = transportFactory.createTransport();
                        t.connect(srv.ip, port, CONNECT_TIMEOUT_MS);
                        t.setReadTimeout(READ_TIMEOUT_MS);
                        transport = t;
                        result.connectedHost = srv.ip + ":" + port;
                        break;
                    } catch (Exception ex) {
                        if (t != null) { try { t.close(); } catch (Exception ignored) {} }
                    }
                }
                if (transport != null) break;
            }
            if (transport == null) {
                result.failureReason = "Unable to connect to Linkd gateway for PUpdatePassword.";
                return result;
            }

            YYBufferWriter pw = new YYBufferWriter();
            pw.writeInt(uid);
            pw.writeInt(60);
            pw.writeByteArray(sessionCookie != null ? sessionCookie : new byte[0]);
            pw.writeString(userId != null ? userId : "");
            pw.writeInt(clientIp);
            pw.writeInt(proxySwitch);
            pw.writeInt(proxyTimestamp);
            transport.write(YYBufferWriter.framePacket(512279, pw.toByteArray()));

            boolean linkdReady = false;
            long loginDeadline = System.currentTimeMillis() + 10000L;
            while (System.currentTimeMillis() < loginDeadline) {
                byte[] hdr = readExact(transport, 10);
                if (hdr == null) break;
                int pLen = ((hdr[0] & 0xFF)) | ((hdr[1] & 0xFF) << 8) | ((hdr[2] & 0xFF) << 16) | ((hdr[3] & 0xFF) << 24);
                int pUri = ((hdr[4] & 0xFF)) | ((hdr[5] & 0xFF) << 8) | ((hdr[6] & 0xFF) << 16) | ((hdr[7] & 0xFF) << 24);
                byte[] pBody = pLen > 10 && pLen <= 131072 ? readExact(transport, pLen - 10) : new byte[0];
                if (pUri == 512535 && pBody != null && pBody.length >= 8) {
                    int rCode = new YYBufferReader(pBody).readInt();
                    if (rCode != 200 && rCode != 0) {
                        result.resCode = rCode;
                        result.failureReason = "Linkd PrepareLoginLinkd rejected: resCode=" + rCode;
                        return result;
                    }
                    YYBufferWriter lw = new YYBufferWriter();
                    lw.writeInt(uid);
                    lw.writeInt(60);
                    lw.writeByteArray(sessionCookie != null ? sessionCookie : new byte[0]);
                    lw.writeByteArray(serviceToken != null ? serviceToken : new byte[0]);
                    lw.writeByteArray(securityToken != null ? securityToken : new byte[0]);
                    lw.writeString(devId);
                    lw.writeString(countryIso != null ? countryIso : "US");
                    transport.write(YYBufferWriter.framePacket(512791, lw.toByteArray()));
                } else if (pUri == 513047 && pBody != null && pBody.length >= 4) {
                    int loginCode = new YYBufferReader(pBody).readInt();
                    if (loginCode == 200 || loginCode == 0) {
                        linkdReady = true;
                        break;
                    } else {
                        result.resCode = loginCode;
                        result.failureReason = "Linkd PCS_LoginLinkdRes rejected: resCode=" + loginCode;
                        return result;
                    }
                } else if (pUri == 34839 || pUri == 1047) {
                    result.failureReason = "Kicked by Linkd (URI " + pUri + ") during PUpdatePassword handshake.";
                    return result;
                }
            }
            if (!linkdReady) {
                result.failureReason = "Did not receive PCS_LoginLinkdRes (513047) resCode=200 before PUpdatePassword.";
                return result;
            }

            int seqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
            com.bigoplatform.protocol.PUpdatePassword req = new com.bigoplatform.protocol.PUpdatePassword(
                    seqId, oldPasswdField, newPasswdField, newSalt, clientInfo);
            transport.write(req.toFramedPacket());
            result.requestDispatched = true;
            logger.info("[MobileLinkdClient] Dispatched PUpdatePassword (URI 51997, seq=" + seqId + ", uid=" + (((long) uid) & 0xFFFFFFFFL) + ") to " + result.connectedHost);

            long respDeadline = System.currentTimeMillis() + 12000L;
            while (System.currentTimeMillis() < respDeadline) {
                byte[] hdr = readExact(transport, 10);
                if (hdr == null) break;
                int pLen = ((hdr[0] & 0xFF)) | ((hdr[1] & 0xFF) << 8) | ((hdr[2] & 0xFF) << 16) | ((hdr[3] & 0xFF) << 24);
                int pUri = ((hdr[4] & 0xFF)) | ((hdr[5] & 0xFF) << 8) | ((hdr[6] & 0xFF) << 16) | ((hdr[7] & 0xFF) << 24);
                byte[] pBody = pLen > 10 && pLen <= 131072 ? readExact(transport, pLen - 10) : new byte[0];
                if (pUri == com.bigoplatform.protocol.PUpdatePasswordRes.URI && pBody != null) {
                    com.bigoplatform.protocol.PUpdatePasswordRes parsed =
                            com.bigoplatform.protocol.PUpdatePasswordRes.unmarshall(new YYBufferReader(pBody));
                    result.resCode = parsed.getResCode();
                    result.success = parsed.isSuccess();
                    result.responseUri = com.bigoplatform.protocol.PUpdatePasswordRes.URI;
                    result.parsedComplete = parsed.isParsedComplete();
                    result.roundTripTimeMs = (System.nanoTime() - startNano) / 1_000_000L;
                    result.evidence = "PUpdatePasswordRes (URI 52253) resCode=" + parsed.getResCode()
                            + ", seqId=" + parsed.getSeqId() + ", host=" + result.connectedHost;
                    if (!result.success) {
                        result.failureReason = "BIGO Linkd rejected PUpdatePassword with resCode=" + parsed.getResCode();
                    }
                    return result;
                }
            }
            result.failureReason = "Timed out waiting for PUpdatePasswordRes (URI 52253).";
        } catch (Exception ex) {
            result.failureReason = "Exception executing PUpdatePassword: " + ex.getMessage();
        } finally {
            if (transport != null) { try { transport.close(); } catch (Exception ignored) {} }
        }
        return result;
    }
}