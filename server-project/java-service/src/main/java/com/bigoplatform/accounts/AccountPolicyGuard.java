package com.bigoplatform.accounts;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Shared Java-side Permanent Blacklist & Quarantine Enforcement Layer.
 * Reads backend/secure_storage/relogin_quarantine.json and backend/data/permanent_blacklist.json
 * with lightweight mtime caching so even direct Java internal endpoints strictly block
 * provider-banned and permanently blacklisted accounts.
 */
public final class AccountPolicyGuard {

    private static final String DEFAULT_QUARANTINE_PATH = "/var/www/bigogreedy/backend/secure_storage/relogin_quarantine.json";
    private static final String DEFAULT_BLACKLIST_PATH = "/var/www/bigogreedy/backend/data/permanent_blacklist.json";

    private static volatile long lastQuarantineMtime = -1L;
    private static volatile long lastBlacklistMtime = -1L;
    private static volatile Set<String> bannedIds = Collections.emptySet();
    private static volatile Set<String> blacklistedIds = Collections.emptySet();
    /** Node quarantine entries with quarantinedState KICKED (release 5: blocks automated auth, never a ban). */
    private static volatile Set<String> kickedIds = Collections.emptySet();

    private static final Pattern QUARANTINE_BANNED_ENTRY =
            Pattern.compile("\"([^\"]+)\"\\s*:\\s*\\{[^\\}]*\"quarantinedState\"\\s*:\\s*\"BANNED\"");
    private static final Pattern QUARANTINE_KICKED_ENTRY =
            Pattern.compile("\"([^\"]+)\"\\s*:\\s*\\{[^\\}]*\"quarantinedState\"\\s*:\\s*\"KICKED\"");
    private static final Pattern BLACKLIST_ENTRY_KEY =
            Pattern.compile("\"accountId\"\\s*:\\s*\"([^\"]+)\"");

    private AccountPolicyGuard() {}

    private static void refreshIfNeeded() {
        try {
            File qFile = new File(System.getProperty("bigo.quarantine.file", DEFAULT_QUARANTINE_PATH));
            if (qFile.exists()) {
                long m = qFile.lastModified();
                if (m != lastQuarantineMtime) {
                    String content = Files.readString(qFile.toPath(), StandardCharsets.UTF_8);
                    Set<String> next = new HashSet<>();
                    Matcher matcher = QUARANTINE_BANNED_ENTRY.matcher(content);
                    while (matcher.find()) {
                        next.add(matcher.group(1).trim());
                    }
                    Set<String> kicked = new HashSet<>();
                    Matcher km = QUARANTINE_KICKED_ENTRY.matcher(content);
                    while (km.find()) {
                        kicked.add(km.group(1).trim());
                    }
                    bannedIds = Collections.unmodifiableSet(next);
                    kickedIds = Collections.unmodifiableSet(kicked);
                    lastQuarantineMtime = m;
                }
            }
        } catch (Exception ignored) {
            // Keep last known set on transient read error
        }

        try {
            File bFile = new File(System.getProperty("bigo.blacklist.file", DEFAULT_BLACKLIST_PATH));
            if (bFile.exists()) {
                long m = bFile.lastModified();
                if (m != lastBlacklistMtime) {
                    String content = Files.readString(bFile.toPath(), StandardCharsets.UTF_8);
                    Set<String> next = new HashSet<>();
                    Matcher matcher = BLACKLIST_ENTRY_KEY.matcher(content);
                    while (matcher.find()) {
                        next.add(matcher.group(1).trim());
                    }
                    blacklistedIds = Collections.unmodifiableSet(next);
                    lastBlacklistMtime = m;
                }
            }
        } catch (Exception ignored) {
            // Keep last known set
        }
    }

    public static boolean isBlacklistedOrBanned(String accountId) {
        if (accountId == null || accountId.isBlank()) return false;
        refreshIfNeeded();
        String norm = accountId.trim();
        return bannedIds.contains(norm) || blacklistedIds.contains(norm);
    }

    public static String blockReason(String accountId) {
        if (!isBlacklistedOrBanned(accountId)) return null;
        return "ACCOUNT_BLACKLISTED_OR_BANNED: Account " + accountId + " is permanently blocked by shared Java/Backend quarantine & blacklist policy.";
    }

    // ------------------------------------------------------------------ release 5: automated-auth gate

    public static final String CODE_BLACKLISTED_OR_BANNED = "ACCOUNT_BLACKLISTED_OR_BANNED";
    public static final String CODE_QUARANTINED_KICKED = "QUARANTINED_KICKED";
    public static final String CODE_CREDENTIAL_LATCHED = CredentialRejectionLatch.REFUSAL_MARKER;
    public static final String CODE_LATCH_STATE_UNREADABLE = CredentialRejectionLatch.STATE_UNREADABLE_MARKER;

    /** True when the Node quarantine file marks this account KICKED (not a ban). */
    public static boolean isQuarantinedKicked(String accountId) {
        if (accountId == null || accountId.isBlank()) return false;
        refreshIfNeeded();
        return kickedIds.contains(accountId.trim());
    }

    /**
     * Why an AUTOMATED login (AutoRenewal, /reconnect, /relogin, AutoHeal, vault auto-relogin) must not run for this
     * account, or null. Codes: {@link #CODE_BLACKLISTED_OR_BANNED} (unchanged policy), {@link #CODE_QUARANTINED_KICKED}
     * (Node quarantine KICKED) and {@link #CODE_CREDENTIAL_LATCHED} (Java credential-rejection latch, the source of
     * truth for provider 401s; a latch is OWNER_ACTION_REQUIRED, never a ban). Interactive operator flows (SMS,
     * forgot-password, interactive login) keep using {@link #blockReason}, so a latched or kicked owner can recover.
     */
    public static String automatedAuthBlockCode(String accountId) {
        if (accountId == null || accountId.isBlank()) return null;
        if (isBlacklistedOrBanned(accountId)) return CODE_BLACKLISTED_OR_BANNED;
        if (isQuarantinedKicked(accountId)) return CODE_QUARANTINED_KICKED;
        CredentialRejectionLatch latch = CredentialRejectionLatch.shared();
        if (latch.isLatched(accountId)) return CODE_CREDENTIAL_LATCHED;
        // QA fix: latch state file unreadable -> latched accounts may be lost -> every automated login fails closed.
        if (latch.isFailClosedAll()) return CODE_LATCH_STATE_UNREADABLE;
        return null;
    }

    public static String automatedAuthBlockReason(String accountId) {
        String code = automatedAuthBlockCode(accountId);
        if (code == null) return null;
        switch (code) {
            case CODE_BLACKLISTED_OR_BANNED:
                return blockReason(accountId);
            case CODE_QUARANTINED_KICKED:
                return CODE_QUARANTINED_KICKED + ": Account " + accountId + " is quarantined KICKED; automated logins are paused until an operator re-authenticates it.";
            case CODE_LATCH_STATE_UNREADABLE:
                return CODE_LATCH_STATE_UNREADABLE + ": the credential-rejection latch state file was unreadable; every automated "
                        + "password login is refused (fail-closed) until an operator reviews it. Interactive owner logins still work.";
            default:
                return CODE_CREDENTIAL_LATCHED + ": " + CredentialRejectionLatch.STATUS + " (" + CredentialRejectionLatch.REASON
                        + ") for " + accountId + "; automated logins are refused until an owner-initiated interactive login succeeds.";
        }
    }

    /** Test isolation only: forces the next call to re-read both files. */
    static void resetCacheForTests() {
        lastQuarantineMtime = -1L;
        lastBlacklistMtime = -1L;
        bannedIds = Collections.emptySet();
        kickedIds = Collections.emptySet();
        blacklistedIds = Collections.emptySet();
    }
}
