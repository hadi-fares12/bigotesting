package com.bigoplatform.security;

import com.github.unidbg.AndroidEmulator;
import com.github.unidbg.linux.android.AndroidEmulatorBuilder;
import com.github.unidbg.linux.android.AndroidResolver;
import com.github.unidbg.linux.android.dvm.AbstractJni;
import com.github.unidbg.linux.android.dvm.BaseVM;
import com.github.unidbg.linux.android.dvm.DalvikModule;
import com.github.unidbg.linux.android.dvm.DvmClass;
import com.github.unidbg.linux.android.dvm.DvmObject;
import com.github.unidbg.linux.android.dvm.StringObject;
import com.github.unidbg.linux.android.dvm.VM;
import com.github.unidbg.linux.android.dvm.VaList;
import com.github.unidbg.memory.Memory;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Native ARMv7 Unidbg signer for BIGO LIVE v6.55.2 libanti.so (NativeBridge.n0 / n5)
 * and canonical APK handshake constants/encoding (AppUtil.x, sc7.u, xkr.o, edl.u).
 */
public class BigoAntiTamperService extends AbstractJni {
    private static final Logger logger = Logger.getLogger(BigoAntiTamperService.class.getName());

    public static final String APP_ID = "a1d1e98f-9661-4dac-ba0e-6ddf408649f8";
    public static final String APP_SECRET = "REDACTED_CONFIGURE_AUTHORIZED_VALUE";
    public static final int CLIENT_VERSION_CODE = 4168; // 6.55.2
    public static final String CLIENT_VERSION_NAME = "6.55.2";
    public static final int SDK_VERSION_FULL = (4631 << 16) | CLIENT_VERSION_CODE; // 303501208
    public static final int USER_FLAG_WIFI = 856577; // sc7.u(1, 13)
    public static final short ANDROID_SDK_INT = 34;

    private static final byte[] BASE62_TABLE =
            "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".getBytes(StandardCharsets.US_ASCII);

    private static final BigoAntiTamperService INSTANCE = new BigoAntiTamperService();

    private AndroidEmulator emulator;
    private VM vm;
    private DvmClass nativeBridgeClass;
    private volatile boolean initialized = false;
    private volatile boolean unavailable = false;

    private final Map<String, byte[]> tokenCache = new LinkedHashMap<>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, byte[]> eldest) {
            return size() > 512;
        }
    };

    private BigoAntiTamperService() {}

    public static BigoAntiTamperService getInstance() {
        return INSTANCE;
    }

    private File resolveNativeDir() {
        String[] candidates = {
                "native/armeabi-v7a",
                "java-service/native/armeabi-v7a",
                "/var/www/bigogreedy/java-service/native/armeabi-v7a"
        };
        for (String c : candidates) {
            File dir = new File(c);
            if (new File(dir, "libanti.so").exists()) {
                return dir;
            }
        }
        return null;
    }

    private synchronized void ensureInit() {
        if (initialized || unavailable) return;
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) {
            unavailable = true;
            return;
        }
        try {
            File nativeDir = resolveNativeDir();
            if (nativeDir == null) {
                logger.warning("[BigoAntiTamper] libanti.so not found; falling back to caller securityToken.");
                unavailable = true;
                return;
            }
            emulator = AndroidEmulatorBuilder.for32Bit().setProcessName("sg.bigo.live").build();
            Memory memory = emulator.getMemory();
            memory.setLibraryResolver(new AndroidResolver(23));
            vm = emulator.createDalvikVM();
            vm.setJni(this);
            vm.setVerbose(false);

            File cpp = new File(nativeDir, "libc++_shared.so");
            if (cpp.exists()) {
                vm.loadLibrary(cpp, false);
            }
            DalvikModule dm = vm.loadLibrary(new File(nativeDir, "libanti.so"), true);
            dm.callJNI_OnLoad(emulator);
            nativeBridgeClass = vm.resolveClass("com/android/bridge/NativeBridge");
            DvmObject<?> ctx = vm.resolveClass("android/app/Application").newObject(null);
            boolean ok = nativeBridgeClass.callStaticJniMethodBoolean(emulator, "n0(Landroid/content/Context;)Z", ctx);
            initialized = ok;
            logger.info("[BigoAntiTamper] Initialized libanti.so via Unidbg ARMv7: n0=" + ok);
        } catch (Throwable t) {
            logger.log(Level.WARNING, "[BigoAntiTamper] Failed to initialize libanti.so: " + t.getMessage());
            unavailable = true;
        }
    }

    public boolean isInitialized() {
        ensureInit();
        return initialized;
    }

    public boolean isUnavailable() {
        return unavailable;
    }

    public Map<String, Object> getDiagnostics() {
        ensureInit();
        File nativeDir = resolveNativeDir();
        Map<String, Object> diag = new LinkedHashMap<>();
        diag.put("embeddedLibantiLoaded", initialized);
        diag.put("unavailable", unavailable);
        diag.put("nativeDirResolved", nativeDir != null ? nativeDir.getPath() : null);
        diag.put("clientVersionCode", CLIENT_VERSION_CODE);
        diag.put("clientVersionName", CLIENT_VERSION_NAME);
        diag.put("tokenCacheSize", tokenCache.size());
        return diag;
    }

    public synchronized byte[] signBfToken(String bFieldValue, String deviceId, String ipStr, byte[] fallback) {
        ensureInit();
        if (!initialized || nativeBridgeClass == null) {
            return fallback != null ? fallback : new byte[0];
        }
        String safeVal = bFieldValue != null ? bFieldValue : "0";
        String safeDid = deviceId != null ? deviceId : "";
        String safeIp = (ipStr != null && !ipStr.isEmpty()) ? ipStr : "0.0.0.0";
        String cacheKey = safeVal + "|" + safeDid + "|" + safeIp;
        byte[] cached = tokenCache.get(cacheKey);
        if (cached != null) {
            return cached;
        }
        try {
            String json = "{\"b_f\":\"" + escapeJson(safeVal)
                    + "\",\"b_did\":\"" + escapeJson(safeDid)
                    + "\",\"b_ip\":\"" + escapeJson(safeIp) + "\"}";
            DvmObject<?> res = nativeBridgeClass.callStaticJniMethodObject(emulator, "n5(Ljava/lang/String;)[B", json);
            if (res != null && res.getValue() instanceof byte[] bytes && bytes.length > 0) {
                tokenCache.put(cacheKey, bytes);
                return bytes;
            }
        } catch (Throwable t) {
            logger.fine("[BigoAntiTamper] n5 error: " + t.getMessage());
        }
        return fallback != null ? fallback : new byte[0];
    }

    public static String encodeBase62(String input) {
        if (input == null || input.isEmpty()) return "";
        byte[] cur = input.getBytes(StandardCharsets.UTF_8);
        ByteArrayOutputStream out1 = new ByteArrayOutputStream();
        while (cur.length > 0) {
            ByteArrayOutputStream next = new ByteArrayOutputStream(cur.length);
            int rem = 0;
            for (byte b : cur) {
                int v = (rem * 256) + (b & 0xFF);
                rem = v % 62;
                int q = (v - rem) / 62;
                if (next.size() > 0 || q > 0) {
                    next.write(q);
                }
            }
            out1.write(rem);
            cur = next.toByteArray();
        }
        byte[] arr = out1.toByteArray();
        byte[] rev = new byte[arr.length];
        for (int i = 0; i < arr.length; i++) {
            rev[i] = BASE62_TABLE[arr[arr.length - 1 - i] & 0xFF];
        }
        return new String(rev, StandardCharsets.US_ASCII);
    }

    public static Map<String, String> buildPrepareLoginExtraMap(String deviceId) {
        Map<String, String> o = new LinkedHashMap<>();
        String safeDid = deviceId != null ? deviceId : "";
        o.put("project_type", "0");
        o.put("versioncode", String.valueOf(CLIENT_VERSION_CODE));
        o.put("versionname", CLIENT_VERSION_NAME);
        o.put("channel", "google");
        o.put("linkd_platform", "1");
        o.put("os_version", String.valueOf(ANDROID_SDK_INT));
        o.put("model", encodeBase62("SM-S918B"));
        o.put("hdid", md5Hex(safeDid));
        o.put("deviceid", safeDid);
        o.put("dev_mod", "0");
        o.put("vendor", encodeBase62("samsung"));
        return o;
    }

    public static String formatClientIp(int ip) {
        return ((ip >> 24) & 0xFF) + "." + ((ip >> 16) & 0xFF) + "." + ((ip >> 8) & 0xFF) + "." + (ip & 0xFF);
    }

    private static String md5Hex(String s) {
        try {
            byte[] b = MessageDigest.getInstance("MD5").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(b.length * 2);
            for (byte x : b) sb.append(String.format("%02x", x & 0xFF));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    @Override
    public DvmObject<?> callStaticObjectMethodV(BaseVM vm, DvmClass dvmClass, String signature, VaList vaList) {
        switch (signature) {
            case "com/android/bridge/NativeBridge->m0(Ljava/lang/String;)Ljava/lang/String;":
                return null;
            case "com/android/bridge/NativeBridge->m2(I)Ljava/lang/String;": {
                int code = vaList.getIntArg(0);
                if (code == 30) return new StringObject(vm, "en");
                if (code == 5 || code == 14) return new StringObject(vm, "0");
                if (code == 13 || code == 20) return new StringObject(vm, "120");
                if (code == 29) return new StringObject(vm, "4");
                if (code == 31) return new StringObject(vm, "742d1a0b75f78e8d3e1e825f7f3c9b11");
                if (code == 33) return new StringObject(vm, "8f45a2c1e6d8b90123456789abcdef01");
                if (code == 38) return new StringObject(vm, "8000000000:4000000000:128000000000:64000000000");
                if (code == 39) return new StringObject(vm, "8:SM8550");
                if (code == 40) return new StringObject(vm, "2:2:85:5000:30");
                return new StringObject(vm, "");
            }
            case "com/android/bridge/NativeBridge->m3()Ljava/lang/String;":
                return new StringObject(vm, "/data/user/0/sg.bigo.live/files/.event_collector");
            case "com/android/bridge/NativeBridge->m4(Ljava/lang/String;)Ljava/lang/String;":
                return new StringObject(vm, "0");
            case "android/os/Build->BRAND:Ljava/lang/String;":
                return new StringObject(vm, "samsung");
        }
        return super.callStaticObjectMethodV(vm, dvmClass, signature, vaList);
    }

    @Override
    public void callStaticVoidMethodV(BaseVM vm, DvmClass dvmClass, String signature, VaList vaList) {
        if (signature.startsWith("com/android/bridge/NativeBridge->m1(")
                || signature.startsWith("com/android/bridge/NativeBridge->m5(")) {
            return;
        }
        super.callStaticVoidMethodV(vm, dvmClass, signature, vaList);
    }
}
