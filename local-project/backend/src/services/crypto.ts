import crypto from 'crypto';

const CANDIDATE_KEYS = [
  process.env.ENCRYPTION_MASTER_KEY,
  'bigo_live_v3_secure_production_master_seed_2026_aes256_gcm',
  'bigodiamond_prod_master_key_9f82d1c6e4a05b3829471f0a8274d61c',
  'likeediamond_master_production_key_2026_aes256_secure_seed'
].filter(Boolean) as string[];

const PRIMARY_KEY = crypto.createHash('sha256').update(CANDIDATE_KEYS[0]).digest();

export class CryptoUtil {
  /**
   * Encrypts plaintext with AES-256-GCM using the primary SHA-256 derived key.
   * Format: iv:authTag:ciphertext (hex)
   */
  static encrypt(text: string): string | null {
    if (!text) return null;
    try {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', PRIMARY_KEY, iv);
      let encrypted = cipher.update(String(text), 'utf8', 'hex');
      encrypted += cipher.final('hex');
      const authTag = cipher.getAuthTag().toString('hex');
      return `${iv.toString('hex')}:${authTag}:${encrypted}`;
    } catch (err: any) {
      console.error('[CryptoUtil] Encryption failed:', err.message);
      return null;
    }
  }

  /**
   * Decrypts ciphertext blob with AES-256-GCM, attempting primary and fallback keys.
   */
  static decrypt(cipherBlob: string): string | null {
    if (!cipherBlob || !cipherBlob.includes(':')) return null;
    try {
      const parts = cipherBlob.split(':');
      if (parts.length !== 3) return null;
      const [ivHex, authTagHex, encrypted] = parts;

      const iv = Buffer.from(ivHex, 'hex');
      const tag = Buffer.from(authTagHex, 'hex');

      for (const secret of CANDIDATE_KEYS) {
        try {
          const key = crypto.createHash('sha256').update(secret).digest();
          const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
          decipher.setAuthTag(tag);
          let decrypted = decipher.update(encrypted, 'hex', 'utf8');
          decrypted += decipher.final('utf8');
          return decrypted;
        } catch {
          // Attempt next key in fallback list
        }
      }
      return null;
    } catch (err: any) {
      console.error('[CryptoUtil] Decryption failed:', err.message);
      return null;
    }
  }

  /**
   * Mask phone number or email for safe display and logging (e.g. +971 50 **** 123 or ali***admin@example.invalid)
   */
  static maskPhone(phone: string, countryCode: string = ''): string {
    if (!phone) return '***';
    if (phone.includes('@')) {
      const parts = phone.split('@');
      const name = parts[0];
      const domain = parts[1] || '';
      if (name.length <= 3) return `${name.charAt(0)}***@${domain}`;
      return `${name.slice(0, 3)}***${name.slice(-2)}@${domain}`;
    }
    const cleanPhone = String(phone).replace(/\D/g, '');
    const cleanCc = String(countryCode).replace(/\D/g, '');
    const full = cleanCc ? `+${cleanCc} ${cleanPhone}` : cleanPhone;
    if (cleanPhone.length <= 5) return '***';
    return `${cleanCc ? '+' + cleanCc + ' ' : ''}${cleanPhone.slice(0, 3)}****${cleanPhone.slice(-3)}`;
  }

  /**
   * Mask session tokens or cookies (e.g. tid: "AwA...1Gp")
   */
  static maskToken(token: string): string {
    if (!token) return '***';
    const str = String(token);
    if (str.length <= 8) return '********';
    return `${str.slice(0, 4)}...${str.slice(-4)}`;
  }
}
