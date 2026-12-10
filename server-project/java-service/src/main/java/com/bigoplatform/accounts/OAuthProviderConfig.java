package com.bigoplatform.accounts;

import java.util.*;

/**
 * V115 Centralized OAuth 2.0 & OpenID Connect Provider Configuration.
 * 
 * Defines official endpoints, scopes, PKCE requirements, and client credentials
 * for all 12 target applications and social identity providers.
 * Reads environment variables with authoritative fallbacks.
 */
public final class OAuthProviderConfig {

    public static final class ProviderSpec {
        public final String providerId;
        public final String displayName;
        public final String authEndpoint;
        public final String tokenEndpoint;
        public final String userInfoEndpoint;
        public final String scopes;
        public final boolean requiresPkce;
        public final String defaultClientId;
        public final String envClientIdKey;
        public final String envClientSecretKey;
        public final Map<String, String> extraAuthParams;
        /** Real, published OIDC issuer for this provider's id_token (null => provider does not issue a verifiable OIDC id_token here). */
        public final String oidcIssuer;
        /** Real, published JWKS endpoint used to verify this provider's id_token signature (null => see oidcIssuer). */
        public final String oidcJwksUri;

        public ProviderSpec(
                String providerId,
                String displayName,
                String authEndpoint,
                String tokenEndpoint,
                String userInfoEndpoint,
                String scopes,
                boolean requiresPkce,
                String defaultClientId,
                String envClientIdKey,
                String envClientSecretKey,
                Map<String, String> extraAuthParams) {
            this(providerId, displayName, authEndpoint, tokenEndpoint, userInfoEndpoint, scopes, requiresPkce,
                    defaultClientId, envClientIdKey, envClientSecretKey, extraAuthParams, null, null);
        }

        public ProviderSpec(
                String providerId,
                String displayName,
                String authEndpoint,
                String tokenEndpoint,
                String userInfoEndpoint,
                String scopes,
                boolean requiresPkce,
                String defaultClientId,
                String envClientIdKey,
                String envClientSecretKey,
                Map<String, String> extraAuthParams,
                String oidcIssuer,
                String oidcJwksUri) {
            this.providerId = providerId;
            this.displayName = displayName;
            this.authEndpoint = authEndpoint;
            this.tokenEndpoint = tokenEndpoint;
            this.userInfoEndpoint = userInfoEndpoint;
            this.scopes = scopes;
            this.requiresPkce = requiresPkce;
            this.defaultClientId = defaultClientId;
            this.envClientIdKey = envClientIdKey;
            this.envClientSecretKey = envClientSecretKey;
            this.extraAuthParams = extraAuthParams != null ? extraAuthParams : Collections.emptyMap();
            this.oidcIssuer = oidcIssuer;
            this.oidcJwksUri = oidcJwksUri;
        }

        /** True when this provider has a real, published OIDC issuer+JWKS configured, i.e. its id_token can be cryptographically verified. */
        public boolean isOidcVerifiable() {
            return oidcIssuer != null && !oidcIssuer.isBlank() && oidcJwksUri != null && !oidcJwksUri.isBlank();
        }

        public String getEffectiveClientId() {
            String env = System.getenv(envClientIdKey);
            if (env != null && !env.isBlank()) return env.trim();
            return defaultClientId != null ? defaultClientId : "";
        }

        public String getEffectiveClientSecret() {
            String env = System.getenv(envClientSecretKey);
            if (env != null && !env.isBlank()) return env.trim();
            return "";
        }

        public boolean isClientConfigured() {
            String cid = getEffectiveClientId();
            return cid != null && !cid.isBlank();
        }
    }

    private static final Map<String, ProviderSpec> specs = new LinkedHashMap<>();

    static {
        // 1. Google (BIGO Official Web Client ID + PKCE Account Chooser)
        specs.put("google", new ProviderSpec(
                "google", "Google / Gmail",
                "https://accounts.google.com/o/oauth2/v2/auth",
                "https://oauth2.googleapis.com/token",
                "https://openidconnect.googleapis.com/v1/userinfo",
                "openid email profile",
                true,
                "322067568803-p11qbhovgr87s4n51en6n876b7q57l6k.apps.googleusercontent.com",
                "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
                Map.of("prompt", "select_account", "access_type", "offline"),
                "https://accounts.google.com",
                "https://www.googleapis.com/oauth2/v3/certs"
        ));

        // 2. Facebook
        specs.put("facebook", new ProviderSpec(
                "facebook", "Facebook",
                "https://www.facebook.com/v19.0/dialog/oauth",
                "https://graph.facebook.com/v19.0/oauth/access_token",
                "https://graph.facebook.com/me?fields=id,name,email,picture",
                "public_profile,email",
                false,
                "953097631439235",
                "FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET",
                Collections.emptyMap()
        ));

        // 3. Apple ID
        specs.put("apple", new ProviderSpec(
                "apple", "Apple ID",
                "https://appleid.apple.com/auth/authorize",
                "https://appleid.apple.com/auth/token",
                "",
                "name email",
                false,
                "tv.bigo.live.web",
                "APPLE_SERVICES_ID", "APPLE_PRIVATE_KEY",
                Map.of("response_mode", "form_post"),
                "https://appleid.apple.com",
                "https://appleid.apple.com/auth/keys"
        ));

        // 4. X / Twitter
        specs.put("twitter", new ProviderSpec(
                "twitter", "X / Twitter",
                "https://twitter.com/i/oauth2/authorize",
                "https://api.twitter.com/2/oauth2/token",
                "https://api.twitter.com/2/users/me",
                "tweet.read users.read offline.access",
                true,
                "R2lhTXhNOHJfaU14T19UOHBWRXU6MTpjaQ",
                "TWITTER_CLIENT_ID", "TWITTER_CLIENT_SECRET",
                Collections.emptyMap()
        ));
        specs.put("x", specs.get("twitter"));

        // 5. Snapchat
        specs.put("snapchat", new ProviderSpec(
                "snapchat", "Snapchat",
                "https://accounts.snapchat.com/login/oauth2/authorize",
                "https://accounts.snapchat.com/login/oauth2/access_token",
                "https://kit.snapchat.com/v1/me",
                "https://auth.snapchat.com/oauth2/api/user.display_name https://auth.snapchat.com/oauth2/api/user.bitmoji.avatar",
                true,
                "169bb88b-18ef-4ee1-b755-aa5aeafb87fc",
                "SNAPCHAT_CLIENT_ID", "SNAPCHAT_CLIENT_SECRET",
                Collections.emptyMap()
        ));

        // 6. VKontakte
        specs.put("vk", new ProviderSpec(
                "vk", "VKontakte",
                "https://oauth.vk.com/authorize",
                "https://oauth.vk.com/access_token",
                "https://api.vk.com/method/users.get?v=5.131",
                "email,offline",
                false,
                "7347724",
                "VK_APP_ID", "VK_SECURE_KEY",
                Collections.emptyMap()
        ));

        // 7. LINE
        specs.put("line", new ProviderSpec(
                "line", "LINE",
                "https://access.line.me/oauth2/v2.1/authorize",
                "https://api.line.me/oauth2/v2.1/token",
                "https://api.line.me/v2/profile",
                "profile openid email",
                true,
                "1544439169",
                "LINE_CHANNEL_ID", "LINE_CHANNEL_SECRET",
                Collections.emptyMap(),
                "https://access.line.me",
                "https://api.line.me/oauth2/v2.1/certs"
        ));

        // 8. KakaoTalk
        specs.put("kakaotalk", new ProviderSpec(
                "kakaotalk", "KakaoTalk",
                "https://kauth.kakao.com/oauth/authorize",
                "https://kauth.kakao.com/oauth/token",
                "https://kapi.kakao.com/v2/user/me",
                "profile_nickname,account_email",
                false,
                "37f26f6eb8b7c76a5dd5264b38cfdb15",
                "KAKAO_CLIENT_ID", "KAKAO_CLIENT_SECRET",
                Collections.emptyMap()
        ));
        specs.put("kakao", specs.get("kakaotalk"));

        // 9. Yandex ID
        specs.put("yandex", new ProviderSpec(
                "yandex", "Yandex ID",
                "https://oauth.yandex.com/authorize",
                "https://oauth.yandex.com/token",
                "https://login.yandex.ru/info?format=json",
                "login:email login:info",
                false,
                "e50e82ec45e44beea155dc6934c2eeae",
                "YANDEX_CLIENT_ID", "YANDEX_CLIENT_SECRET",
                Collections.emptyMap()
        ));
    }

    public static ProviderSpec getSpec(String providerId) {
        if (providerId == null) return null;
        return specs.get(providerId.trim().toLowerCase(Locale.ROOT));
    }

    public static Collection<ProviderSpec> getAllSpecs() {
        return Collections.unmodifiableCollection(specs.values());
    }

    private OAuthProviderConfig() {}
}
