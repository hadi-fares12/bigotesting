/**
 * SEC-OIDC-001 fully-offline regression suite for services/oidcIdTokenVerifier.ts.
 *
 * Generates its OWN test RSA keypair and signs its OWN test JWTs with `jsonwebtoken`.
 * Never contacts any real OAuth/OIDC provider, never fetches a real JWKS endpoint — the
 * signing-key resolver passed to verifyIdToken() is a local function returning the test
 * public key directly, never jwks-rsa / createGoogleSigningKeyResolver().
 */
import assert from 'assert';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { verifyIdToken, SigningKeyResolver } from '../services/oidcIdTokenVerifier';

const ISSUER = 'https://accounts.google.com';
const AUDIENCE = 'test-client-id.apps.googleusercontent.com';

async function runAllOidcVerifierScenarios() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const { publicKey: attackerPublicKey, privateKey: attackerPrivateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const resolveRealKey: SigningKeyResolver = async () => publicKey;

  function signValid(
    payloadOverrides: Record<string, any> = {},
    signOverrides: Partial<jwt.SignOptions> = {},
    signingKey = privateKey,
    kid = 'test-kid-1'
  ) {
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      sub: '117834928374928374',
      email: 'real.user@example.com',
      name: 'Real User',
      iat: now - 5,
      ...payloadOverrides,
    };
    return jwt.sign(payload, signingKey, {
      algorithm: 'RS256',
      issuer: ISSUER,
      audience: AUDIENCE,
      expiresIn: '1h',
      keyid: kid,
      ...signOverrides,
    });
  }

  // 1. Positive case: a genuinely self-signed, well-formed token verifies successfully.
  {
    const token = signValid();
    const result = await verifyIdToken(token, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, true, 'Expected valid token to verify. Reason: ' + result.failureReason);
    assert.ok(result.claims);
    assert.strictEqual(result.claims!.email, 'real.user@example.com');
    assert.strictEqual(result.claims!.sub, '117834928374928374');
  }

  // 2. Adversarial: tampered payload (forged claims, original signature segment reused).
  {
    const token = signValid();
    const parts = token.split('.');
    assert.strictEqual(parts.length, 3);
    const forgedPayload = Buffer.from(
      JSON.stringify({
        sub: 'ATTACKER_UID_000000',
        email: 'victim@example.com',
        name: 'Impersonated Victim',
        iss: ISSUER,
        aud: AUDIENCE,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString('base64url');
    const tampered = `${parts[0]}.${forgedPayload}.${parts[2]}`;
    const result = await verifyIdToken(tampered, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'A tampered id_token (rewritten payload, reused signature) MUST be rejected.');
    assert.strictEqual(result.claims, null);
  }

  // 3. Adversarial: fully forged token signed by an attacker-controlled keypair, not in the real JWKS.
  {
    const forged = signValid({ sub: 'ATTACKER_UID_111111', email: 'victim2@example.com' }, {}, attackerPrivateKey);
    const result = await verifyIdToken(forged, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'A token signed by a key NOT present in the provider JWKS MUST be rejected.');
    void attackerPublicKey; // kept for clarity that this key is deliberately never registered with resolveRealKey
  }

  // 4. Adversarial: expired token.
  {
    const now = Math.floor(Date.now() / 1000);
    const token = jwt.sign(
      { sub: '117834928374928374', email: 'real.user@example.com', iat: now - 7200 },
      privateKey,
      { algorithm: 'RS256', issuer: ISSUER, audience: AUDIENCE, expiresIn: -3600, keyid: 'test-kid-1' }
    );
    const result = await verifyIdToken(token, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'An expired token MUST be rejected.');
    assert.ok(result.failureReason && result.failureReason.includes('TokenExpiredError'));
  }

  // 5. Adversarial: wrong audience.
  {
    const token = signValid({}, { audience: 'some-other-unrelated-client-id' });
    const result = await verifyIdToken(token, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'A token issued to a different audience MUST be rejected.');
  }

  // 6. Adversarial: wrong issuer.
  {
    const token = jwt.sign(
      { sub: '117834928374928374', email: 'real.user@example.com' },
      privateKey,
      { algorithm: 'RS256', issuer: 'https://evil-attacker-controlled-issuer.example', audience: AUDIENCE, expiresIn: '1h', keyid: 'test-kid-1' }
    );
    const result = await verifyIdToken(token, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'A token from an unexpected issuer MUST be rejected.');
  }

  // 7. Adversarial: "alg: none" / unsecured-JWT downgrade attack.
  {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ iss: ISSUER, aud: AUDIENCE, sub: 'forged', exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString('base64url');
    const noneAlgToken = `${header}.${payload}.`;
    const result = await verifyIdToken(noneAlgToken, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'An unsigned "alg: none" token MUST be rejected.');
    assert.ok(result.failureReason && result.failureReason.includes('DISALLOWED_ALGORITHM'));
  }

  // 8. Adversarial: HMAC key-confusion attack (attacker signs with the provider's PUBLIC key as an HMAC secret).
  {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'test-kid-1' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ iss: ISSUER, aud: AUDIENCE, sub: 'forged-hmac', exp: Math.floor(Date.now() / 1000) + 3600 })
    ).toString('base64url');
    const signingInput = `${header}.${payload}`;
    const sig = crypto.createHmac('sha256', publicKey).update(signingInput).digest('base64url');
    const hmacToken = `${signingInput}.${sig}`;
    const result = await verifyIdToken(hmacToken, ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false, 'An HS256 key-confusion token MUST be rejected (only RS256/ES256 allowed).');
    assert.ok(result.failureReason && result.failureReason.includes('DISALLOWED_ALGORITHM'));
  }

  // 9. Malformed token.
  {
    const result = await verifyIdToken('not.a.jwt', ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false);
  }

  // 10. Empty token.
  {
    const result = await verifyIdToken('', ISSUER, AUDIENCE, resolveRealKey);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.failureReason, 'EMPTY_TOKEN');
  }

  console.log('ALL_10_OIDC_ID_TOKEN_VERIFIER_SCENARIOS_PASSED (10/10 verified)');
}

runAllOidcVerifierScenarios().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
