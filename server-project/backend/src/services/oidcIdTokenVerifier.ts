/**
 * SEC-OIDC-001 (Node side): fail-closed OIDC id_token verification.
 *
 * Mirrors the Java-side fix in java-service/.../OidcIdTokenVerifier.java. Any Node code path
 * that wants to trust claims out of a third-party id_token (currently: PhoneAuthWorker's Google
 * credential login, used only for a cosmetic nickname/avatar fallback AFTER BIGO's own server has
 * already authenticated the session) must go through this module instead of doing a raw
 * base64 payload decode.
 *
 * On ANY failure (bad signature, wrong issuer, wrong audience, expired, malformed token, key
 * lookup error, disallowed algorithm such as "none"/HS*) this returns { valid: false }. Callers
 * MUST treat a failed result as "claims are untrusted" and must not fall back to an unverified
 * decode of the payload.
 */

import jwt, { JwtPayload } from 'jsonwebtoken';

export interface VerifyIdTokenResult {
  valid: boolean;
  claims: JwtPayload | null;
  failureReason: string | null;
}

/** Resolves the PEM/DER public key (or secret) to verify a token's signature, given its header. */
export type SigningKeyResolver = (kid: string | undefined, alg: string | undefined) => Promise<string | Buffer>;

const ALLOWED_ALGORITHMS: jwt.Algorithm[] = ['RS256', 'ES256'];

/**
 * Verifies a token's signature, issuer, audience and expiry against a caller-supplied key
 * resolver. The resolver is the test seam: production code passes one backed by the provider's
 * real JWKS endpoint (see {@link createGoogleSigningKeyResolver}); tests pass one backed by a
 * locally generated, self-signed keypair and never touch the network.
 */
export async function verifyIdToken(
  idToken: string,
  expectedIssuer: string,
  expectedAudience: string | null,
  resolveKey: SigningKeyResolver
): Promise<VerifyIdTokenResult> {
  if (!idToken || typeof idToken !== 'string' || idToken.trim() === '') {
    return { valid: false, claims: null, failureReason: 'EMPTY_TOKEN' };
  }

  let decodedHeader: { kid?: string; alg?: string } | null = null;
  try {
    const decoded = jwt.decode(idToken, { complete: true });
    if (!decoded || typeof decoded !== 'object') {
      return { valid: false, claims: null, failureReason: 'MALFORMED_TOKEN' };
    }
    decodedHeader = decoded.header as { kid?: string; alg?: string };
  } catch (e: any) {
    return { valid: false, claims: null, failureReason: 'MALFORMED_TOKEN: ' + e.message };
  }

  if (!decodedHeader || !decodedHeader.alg || !ALLOWED_ALGORITHMS.includes(decodedHeader.alg as jwt.Algorithm)) {
    // Explicitly rejects "none" and HMAC (HS*) algorithms to prevent algorithm-downgrade /
    // key-confusion attacks against a provider that is supposed to sign with RSA/EC keys.
    return { valid: false, claims: null, failureReason: 'DISALLOWED_ALGORITHM: ' + (decodedHeader?.alg ?? 'unknown') };
  }

  let signingKey: string | Buffer;
  try {
    signingKey = await resolveKey(decodedHeader.kid, decodedHeader.alg);
  } catch (e: any) {
    return { valid: false, claims: null, failureReason: 'KEY_RESOLUTION_FAILED: ' + e.message };
  }

  try {
    const verifyOptions: jwt.VerifyOptions = {
      algorithms: ALLOWED_ALGORITHMS,
      issuer: expectedIssuer,
      clockTolerance: 60,
    };
    if (expectedAudience) {
      verifyOptions.audience = expectedAudience;
    }
    const claims: string | JwtPayload = jwt.verify(idToken, signingKey, verifyOptions);
    if (typeof claims === 'string' || !claims.sub) {
      return { valid: false, claims: null, failureReason: 'MISSING_SUBJECT' };
    }
    return { valid: true, claims, failureReason: null };
  } catch (e: any) {
    // Fail closed on ANY verification exception: TokenExpiredError, JsonWebTokenError
    // (bad signature, issuer/audience mismatch), NotBeforeError, etc.
    return { valid: false, claims: null, failureReason: (e.name || 'VerificationError') + ': ' + e.message };
  }
}

/**
 * Real, production signing-key resolver backed by Google's actual JWKS endpoint. Only ever used
 * outside of tests. Lazily requires `jwks-rsa` so test runs that only exercise the mock resolver
 * never need it on the module graph at import time either way (it is a normal dependency, but this
 * keeps the production network-calling code visually isolated from the verification logic above).
 */
export function createGoogleSigningKeyResolver(): SigningKeyResolver {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const jwksClient = require('jwks-rsa');
  const client = jwksClient({
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
    cache: true,
    cacheMaxAge: 10 * 60 * 1000,
    rateLimit: true,
  });
  return (kid: string | undefined) =>
    new Promise<string>((resolve, reject) => {
      if (!kid) {
        reject(new Error('id_token has no kid header'));
        return;
      }
      client.getSigningKey(kid, (err: any, key: any) => {
        if (err || !key) {
          reject(err || new Error('No signing key found for kid=' + kid));
          return;
        }
        resolve(key.getPublicKey());
      });
    });
}

export const GOOGLE_OIDC_ISSUER = 'https://accounts.google.com';
