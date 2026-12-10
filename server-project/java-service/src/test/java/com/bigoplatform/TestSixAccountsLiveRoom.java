package com.bigoplatform;

import com.bigoplatform.accounts.MobileLinkdClient;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import com.bigoplatform.util.JsonUtil;

import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.file.Files;
import java.util.*;

/**
 * SAFETY: This is NOT a JUnit test (no @Test methods) and is never run by `./gradlew test`. It is a
 * manual CLI probe utility that reads real stored session cookies from data/lbs_session_*.json and
 * makes REAL network calls to BIGO's actual production Linkd infrastructure using them. It requires
 * an explicit opt-in environment variable before it will do anything, so that running this class
 * directly (IDE "Run main()", or `java -cp ... TestSixAccountsLiveRoom`) can never make a real call
 * to BIGO production by accident.
 */
public class TestSixAccountsLiveRoom {
    public static void main(String[] args) throws Exception {
        if (!"yes".equals(System.getenv("ALLOW_LIVE_BIGO_NETWORK_CALLS"))) {
            System.err.println("REFUSING TO RUN: TestSixAccountsLiveRoom makes REAL network calls to BIGO's");
            System.err.println("production Linkd infrastructure using real stored account session cookies.");
            System.err.println("Set ALLOW_LIVE_BIGO_NETWORK_CALLS=yes to proceed, only with explicit owner authorization.");
            System.exit(2);
            return;
        }
        File dataDir = new File("data");
        File[] sessionFiles = dataDir.listFiles((dir, name) -> name.startsWith("lbs_session_") && name.endsWith(".json"));
        if (sessionFiles == null) {
            System.out.println("No session files found in " + dataDir.getAbsolutePath());
            return;
        }

        System.out.println("Found " + sessionFiles.length + " session files. Testing Linkd handshake for each...");

        for (File sf : sessionFiles) {
            String content = Files.readString(sf.toPath());
            Map<String, Object> map = JsonUtil.parseObject(content);
            int uid = ((Number) map.get("verifiedUid")).intValue();
            String userId = String.valueOf(map.get("userId"));
            String deviceId = String.valueOf(map.get("deviceId"));
            String b64Cookie = (String) map.get("sessionCookie");
            byte[] cookie = Base64.getDecoder().decode(b64Cookie);

            List<Map<String, Object>> servers = (List<Map<String, Object>>) map.get("linkdServers");
            if (servers == null || servers.isEmpty()) {
                System.out.println("UID " + uid + " has no linkd servers!");
                continue;
            }

            Map<String, Object> firstServer = servers.get(0);
            String ip = (String) firstServer.get("ip");
            List<Number> ports = (List<Number>) firstServer.get("ports");
            int port = ports.get(0).intValue();

            System.out.println("\n--------------------------------------------------");
            System.out.println("Account UID " + uid + " (" + sf.getName() + "):");
            System.out.println("Target Linkd: " + ip + ":" + port + " | Cookie len=" + cookie.length + " | Device=" + deviceId);

            try (Socket sock = new Socket()) {
                sock.connect(new InetSocketAddress(ip, port), 4000);
                sock.setSoTimeout(4000);
                InputStream in = sock.getInputStream();
                OutputStream out = sock.getOutputStream();

                // Prepare PCS_PrepareLoginLinkd (URI 512279)
                YYBufferWriter prepWriter = new YYBufferWriter();
                prepWriter.writeInt(uid);
                prepWriter.writeByteArray(cookie);
                prepWriter.writeString("YjRkNjkyMzEtNDg1ZC00NWYxLTkxNzgtZmRlOWY3ZmFkZTQ0");
                prepWriter.writeString(userId);
                prepWriter.writeString(deviceId);
                prepWriter.writeInt(864769);
                prepWriter.writeShort((short) 0);
                prepWriter.writeShort((short) 0);
                prepWriter.writeInt(303504856);
                prepWriter.writeByte(0);
                prepWriter.writeInt(0);
                prepWriter.writeShort((short) 0);
                prepWriter.writeByte(0);
                prepWriter.writeShort((short) 6616);
                prepWriter.writeByte(1);
                prepWriter.writeShort((short) 34);
                prepWriter.writeInt(0);
                prepWriter.writeShort((short) 0);
                prepWriter.writeInt(0);
                prepWriter.writeString("");
                prepWriter.writeString("");
                prepWriter.writeString("LB");
                prepWriter.writeByteArray(new byte[0]);
                prepWriter.writeInt(1003);
                prepWriter.writeInt(0);

                byte[] packet = YYBufferWriter.framePacket(512279, prepWriter.toByteArray());
                out.write(packet);
                out.flush();

                byte[] header = in.readNBytes(10);
                if (header.length == 10) {
                    YYBufferReader hr = new YYBufferReader(header);
                    int rLen = hr.readInt();
                    int rUri = hr.readInt();
                    short rCode = hr.readShort();
                    System.out.println("  Reply: len=" + rLen + ", uri=" + rUri + ", rCode=" + rCode);
                    if (rLen > 10 && rLen < 10000) {
                        byte[] body = in.readNBytes(rLen - 10);
                        if (body.length >= 8) {
                            YYBufferReader br = new YYBufferReader(body);
                            int resUid = br.readInt();
                            int resCode = br.readInt();
                            System.out.println("  Body: resUid=" + resUid + ", resCode=" + resCode);
                        }
                    }
                } else {
                    System.out.println("  No reply / closed: bytes read=" + header.length);
                }
            } catch (Exception e) {
                System.out.println("  Exception: " + e.getMessage());
            }
        }
    }
}
