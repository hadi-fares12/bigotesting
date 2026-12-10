import fs from 'fs';
import path from 'path';
import { writeFileAtomicSecure, ensureSecureDir } from './secureFile';

/**
 * Release 8B (defect 15): the ntfy server is restricted to an owner allow-list.
 * NTFY_ALLOWED_SERVERS = comma-separated origins (scheme://host[:port]), e.g. "https://ntfy.sh,https://ntfy.example.org".
 * Unset -> only the built-in default https://ntfy.sh. API input can choose among allowed servers, never add one.
 * send() re-checks the stored URL, so a value written to ntfy_config.json earlier (or by hand) is not used unless allowed.
 */
export const DEFAULT_NTFY_SERVER = 'https://ntfy.sh';

export class NtfyConfigError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export function allowedNtfyOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = String(env.NTFY_ALLOWED_SERVERS || '').trim();
  const list = (raw ? raw.split(',') : [DEFAULT_NTFY_SERVER])
    .map((u) => normaliseNtfyOrigin(u.trim()))
    .filter((u): u is string => Boolean(u));
  return Array.from(new Set(list));
}

/** scheme://host[:port] for an http(s) URL with no credentials, path, query or fragment; null otherwise. */
export function normaliseNtfyOrigin(input: string): string | null {
  if (!input) return null;
  let u: URL;
  try { u = new URL(input); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if ((u.pathname && u.pathname !== '/') || u.search || u.hash) return null;
  return u.origin.toLowerCase();
}

export function isAllowedNtfyServer(url: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const o = normaliseNtfyOrigin(String(url || '').trim());
  return Boolean(o && allowedNtfyOrigins(env).includes(o));
}

const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface NtfyConfig {
  enabled: boolean;
  serverUrl: string;
  topic: string;
  token: string;
  notifyOnWin: boolean;
  notifyOnBalanceChange: boolean;
  notifyOnTransaction: boolean;
  lastSentAt?: string | null;
  lastError?: string | null;
}

const DEFAULT_CONFIG: NtfyConfig = {
  enabled: true,
  serverUrl: 'https://ntfy.sh',
  topic: 'bigogreedy-alerts-vip',
  token: '',
  notifyOnWin: true,
  notifyOnBalanceChange: true,
  notifyOnTransaction: true,
  lastSentAt: null,
  lastError: null,
};

export class NtfyService {
  private static instance: NtfyService;
  private config: NtfyConfig = { ...DEFAULT_CONFIG };
  private readonly configPath: string;

  private constructor() {
    const dir = path.join(process.cwd(), 'secure_storage');
    ensureSecureDir(dir);
    this.configPath = path.join(dir, 'ntfy_config.json');
    this.loadConfig();
  }

  public static getInstance(): NtfyService {
    if (!this.instance) this.instance = new NtfyService();
    return this.instance;
  }

  private loadConfig() {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
        this.config = { ...DEFAULT_CONFIG, ...raw };
      } else {
        this.saveConfig();
      }
    } catch {
      this.config = { ...DEFAULT_CONFIG };
    }
  }

  private saveConfig() {
    try {
      writeFileAtomicSecure(this.configPath, JSON.stringify(this.config, null, 2)); // holds the ntfy token: 0600
    } catch (e: any) {
      console.warn('[ntfy] Failed to save config:', e.message);
    }
  }

  public getConfig(): NtfyConfig {
    return { ...this.config };
  }

  public updateConfig(patch: Partial<NtfyConfig>): NtfyConfig {
    if (patch && patch.serverUrl !== undefined) {
      const origin = typeof patch.serverUrl === 'string' ? normaliseNtfyOrigin(patch.serverUrl.trim()) : null;
      if (!origin || !allowedNtfyOrigins().includes(origin)) {
        throw new NtfyConfigError('NTFY_SERVER_NOT_ALLOWED',
          'serverUrl is not on the owner allow-list (NTFY_ALLOWED_SERVERS). Allowed: ' + allowedNtfyOrigins().join(', '));
      }
      patch = { ...patch, serverUrl: origin };
    }
    if (patch && typeof patch.topic === 'string' && patch.topic.trim() && !TOPIC_RE.test(patch.topic.trim())) {
      throw new NtfyConfigError('NTFY_TOPIC_INVALID', 'topic must be 1-64 characters of A-Z, a-z, 0-9, _ or -');
    }
    this.config = {
      ...this.config,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.serverUrl === 'string' && patch.serverUrl.trim() ? { serverUrl: patch.serverUrl.trim().replace(/\/+$/, '') } : {}),
      ...(typeof patch.topic === 'string' && patch.topic.trim() ? { topic: patch.topic.trim() } : {}),
      ...(typeof patch.token === 'string' ? { token: patch.token.trim() } : {}),
      ...(typeof patch.notifyOnWin === 'boolean' ? { notifyOnWin: patch.notifyOnWin } : {}),
      ...(typeof patch.notifyOnBalanceChange === 'boolean' ? { notifyOnBalanceChange: patch.notifyOnBalanceChange } : {}),
      ...(typeof patch.notifyOnTransaction === 'boolean' ? { notifyOnTransaction: patch.notifyOnTransaction } : {}),
    };
    this.saveConfig();
    return this.getConfig();
  }

  public async send(title: string, message: string, options?: { priority?: string; tags?: string }): Promise<{ ok: boolean; status?: number; error?: string }> {
    if (!this.config.enabled || !this.config.topic) {
      return { ok: false, error: 'ntfy is disabled or topic is empty' };
    }
    const baseUrl = (this.config.serverUrl || DEFAULT_NTFY_SERVER).replace(/\/+$/, '');
    if (!isAllowedNtfyServer(baseUrl)) {
      const error = 'ntfy server is not on the owner allow-list (NTFY_ALLOWED_SERVERS); nothing sent';
      this.config.lastError = error;
      return { ok: false, error };
    }
    if (!TOPIC_RE.test(String(this.config.topic))) {
      return { ok: false, error: 'ntfy topic is invalid; nothing sent' };
    }
    const url = `${baseUrl}/${encodeURIComponent(this.config.topic)}`;
    try {
      const rawTitle = String(title || 'BIGO LIVE PRO Alert');
      const safeTitle = /^[\x20-\x7E]*$/.test(rawTitle) ? rawTitle : `=?UTF-8?B?${Buffer.from(rawTitle, 'utf8').toString('base64')}?=`;
      const headers: Record<string, string> = {
        'Title': safeTitle,
        'Priority': options?.priority || 'default',
        'Tags': options?.tags || 'bell,sparkles',
      };
      if (this.config.token) {
        headers['Authorization'] = `Bearer ${this.config.token}`;
      }
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: message,
      });
      if (res.ok) {
        this.config.lastSentAt = new Date().toISOString();
        this.config.lastError = null;
        this.saveConfig();
        return { ok: true, status: res.status };
      }
      const errText = await res.text().catch(() => `HTTP ${res.status}`);
      this.config.lastError = errText;
      this.saveConfig();
      return { ok: false, status: res.status, error: errText };
    } catch (err: any) {
      this.config.lastError = err.message;
      this.saveConfig();
      return { ok: false, error: err.message };
    }
  }
}
