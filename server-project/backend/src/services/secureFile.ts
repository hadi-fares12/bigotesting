/**
 * Release 8B (defect 7, P1 L4-L7): restrictive file modes for every secret or state file this backend writes.
 *
 * - Directories are created 0700 (and tightened to 0700 if they already exist and we own them).
 * - Files are written to a temp file opened with mode 0600 in the same directory, fsync'd, renamed over the
 *   destination (atomic on POSIX) and chmod'ed 0600 after the rename (covers a destination that existed with a
 *   wider mode, and a process umask that would otherwise widen nothing but is checked anyway).
 *
 * On Windows chmod only toggles the read-only bit, so the modes are best-effort there; the calls still pass
 * mode 0o600 / 0o700, which is what the tests assert on that platform.
 */
import fs from 'fs';
import path from 'path';

export const SECURE_FILE_MODE = 0o600;
export const SECURE_DIR_MODE = 0o700;

export function ensureSecureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: SECURE_DIR_MODE });
  }
  try { fs.chmodSync(dir, SECURE_DIR_MODE); } catch { /* not owner / unsupported: best effort */ }
}

/** Atomic write: temp file (0600) + fsync + rename + chmod 0600. Throws on failure (callers already catch). */
export function writeFileAtomicSecure(filePath: string, data: string | Buffer): void {
  const dir = path.dirname(filePath);
  ensureSecureDir(dir);
  const tmp = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, 'w', SECURE_FILE_MODE);
    fs.writeFileSync(fd, data, typeof data === 'string' ? { encoding: 'utf8', mode: SECURE_FILE_MODE } : { mode: SECURE_FILE_MODE });
    try { fs.fsyncSync(fd); } catch { /* fsync unsupported on some filesystems */ }
    fs.closeSync(fd);
    fd = null;
    try { fs.chmodSync(tmp, SECURE_FILE_MODE); } catch { /* best effort */ }
    fs.renameSync(tmp, filePath);
    try { fs.chmodSync(filePath, SECURE_FILE_MODE); } catch { /* best effort */ }
  } catch (err) {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

/** Append with a 0600 create mode; tightens an existing file to 0600 as well. */
export function appendFileSecure(filePath: string, data: string): void {
  ensureSecureDir(path.dirname(filePath));
  fs.appendFileSync(filePath, data, { encoding: 'utf8', mode: SECURE_FILE_MODE });
  try { fs.chmodSync(filePath, SECURE_FILE_MODE); } catch { /* best effort */ }
}
