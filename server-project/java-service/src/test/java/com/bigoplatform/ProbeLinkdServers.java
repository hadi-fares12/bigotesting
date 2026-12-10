import com.bigoplatform.accounts.MobileLinkdClient;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.security.UnidbgBridgeClient;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * SAFETY: This is NOT a JUnit test (no @Test methods) and is never run by `./gradlew test`. It is a
 * manual CLI probe utility that makes REAL network calls to BIGO's actual production LBS/Linkd
 * infrastructure. It requires an explicit opt-in environment variable before it will do anything,
 * so that running this class directly (IDE "Run main()", or `java -cp ... ProbeLinkdServers`) can
 * never make a real call to BIGO production by accident.
 */
public class ProbeLinkdServers {
    public static void main(String[] args) throws Exception {
        if (!"yes".equals(System.getenv("ALLOW_LIVE_BIGO_NETWORK_CALLS"))) {
            System.err.println("REFUSING TO RUN: ProbeLinkdServers makes REAL network calls to BIGO's");
            System.err.println("production LBS/Linkd infrastructure using real-looking account credentials.");
            System.err.println("Set ALLOW_LIVE_BIGO_NETWORK_CALLS=yes to proceed, only with explicit owner authorization.");
            System.exit(2);
            return;
        }
        System.out.println("Probing BIGO LBS for CImLinkdInfo...");
        UnidbgBridgeClient unidbg = new UnidbgBridgeClient("http://127.0.0.1:9092");
        MobileLinkdClient client = new MobileLinkdClient(unidbg);

        String rawDeviceId = "probe_linkd";
        String actualDeviceId = MobileLinkdClient.md5Hex(rawDeviceId + "_sg.bigo.live");

        // Fictional placeholder credentials (cc 999 is unassigned by the ITU; NANPA 555-01xx
        // reserved-for-fiction convention). Previously hardcoded a real-format Lebanese number
        // (cc 961) that BIGO's live server confirmed resolves to a genuine account.
        // 1. Authenticate with LBS
        MobileLinkdClient.MobileAuthNetworkResult res = client.executeMobileLogin("999", "5550100", "5550100", actualDeviceId);
        System.out.println("LBS Auth Result: success=" + res.isSuccess + ", UID=" + res.verifiedUid + ", cookieLen=" + (res.sessionCookie != null ? res.sessionCookie.length : 0));
        System.out.println("State=" + res.state + ", responseUri=" + res.responseUri + ", resCode=" + res.resCode);
        if (!res.linkdServers.isEmpty()) {
            MobileLinkdClient.LinkdServerAddress s = res.linkdServers.get(0);
            int port = s.getPorts().get(0);
            System.out.println("Testing Linkd session handshake against " + s.getIp() + ":" + port + "...");
            try (Socket sock = new Socket()) {
                sock.connect(new java.net.InetSocketAddress(s.getIp(), port), 5000);
                sock.setSoTimeout(5000);
                InputStream in = sock.getInputStream();
                OutputStream out = sock.getOutputStream();

                // Test 1: Send PCS_PrepareLoginLinkd (URI 512279)
                com.bigoplatform.protocol.YYBufferWriter prepWriter = new com.bigoplatform.protocol.YYBufferWriter();
                prepWriter.writeInt(res.verifiedUid); // z: uid
                prepWriter.writeByteArray(res.sessionCookie); // y: cookie
                prepWriter.writeString("YjRkNjkyMzEtNDg1ZC00NWYxLTkxNzgtZmRlOWY3ZmFkZTQ0"); // x: secret
                prepWriter.writeString(String.valueOf(res.verifiedUid)); // w: userName
                prepWriter.writeString(actualDeviceId); // v: deviceId (EXACT SAME AS LBS)
                prepWriter.writeInt(0); // u: userFlag
                prepWriter.writeShort((short) 0); // a: status
                prepWriter.writeShort((short) 0); // 0
                prepWriter.writeInt(65502); // b: sdkVersion
                prepWriter.writeByte(0); // 0
                prepWriter.writeInt(0); // 0
                prepWriter.writeShort((short) 0); // c: lang
                prepWriter.writeByte(0); // 0
                prepWriter.writeShort((short) 0); // d: clientVersionCode
                prepWriter.writeByte(1); // e: clientType
                prepWriter.writeShort((short) 34); // f: clientOsVer
                prepWriter.writeInt(0); // g: helloVersionCode
                prepWriter.writeShort((short) 1); // h: networkType
                prepWriter.writeInt(0); // i: carrier
                prepWriter.writeString(""); // j: rom
                prepWriter.writeString(""); // k: model
                prepWriter.writeString("LB"); // l: countryCode
                prepWriter.writeByteArray(null); // m: token
                prepWriter.writeInt(1003); // n: seqId
                prepWriter.writeInt(0); // o: map (0 length)

                byte[] prepFrame = com.bigoplatform.protocol.YYBufferWriter.framePacket(512279, prepWriter.toByteArray());
                out.write(prepFrame);
                out.flush();
                System.out.println("Dispatched PCS_PrepareLoginLinkd (512279), length=" + prepFrame.length);

                byte[] header = in.readNBytes(10);
                if (header.length == 10) {
                    com.bigoplatform.protocol.YYBufferReader hr = new com.bigoplatform.protocol.YYBufferReader(header);
                    int respLen = hr.readInt();
                    int respUri = hr.readInt();
                    short respRes = hr.readShort();
                    System.out.println("Linkd Reply Header: len=" + respLen + ", uri=" + respUri + ", res=" + respRes);
                    if (respLen > 10) {
                        byte[] body = in.readNBytes(respLen - 10);
                        System.out.println("Linkd Reply Body Raw Hex: " + MobileLinkdClient.bytesToHex(body));
                        com.bigoplatform.protocol.YYBufferReader br = new com.bigoplatform.protocol.YYBufferReader(body);
                        int resUid = br.readInt();
                        int resCode = br.readInt();
                        System.out.println("Linkd Reply Body: resUid=" + resUid + ", resCode=" + resCode + ", remaining=" + br.remaining());
                    }
                } else {
                    System.out.println("Linkd closed or returned " + header.length + " bytes");
                }
            } catch (Exception e) {
                System.out.println("Linkd test exception: " + e.getMessage());
                e.printStackTrace(System.out);
            }
        }
    }
}
