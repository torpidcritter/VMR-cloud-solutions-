import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Off-site backup of the resume store and the database (run nightly by
 * .github/workflows/backup.yml through scripts/backup.ts).
 *
 * - Files are encrypted before they leave (AES-256-GCM, key derived from
 *   BACKUP_ENCRYPTION_KEY), so the backup bucket only ever holds ciphertext.
 * - Stored files never change (every upload has a new random path), so a file
 *   already in the bucket is not copied again.
 * - A file deleted from the site (an erasure request, a deleted application)
 *   is deleted from the backup too, after the retention period, so a restore
 *   in between can still bring back an accidental delete.
 */

export type TargetObject = { key: string; modified: Date };
export interface BackupTarget {
  list(prefix: string): Promise<TargetObject[]>;
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
export interface BackupSource {
  list(): Promise<{ path: string }[]>;
  read(path: string): Promise<Buffer | null>;
}

const MAGIC = Buffer.from("VMRBK1\0");
const SALT = 16;
const IV = 12;
const TAG = 16;

export function checkKey(passphrase: string | undefined): string {
  if (!passphrase || passphrase.trim().length < 24) throw new Error("BACKUP_ENCRYPTION_KEY must be set to a secret of 24 or more characters");
  return passphrase.trim();
}

/** One key derivation per run (scrypt is deliberately slow); each file records its salt. */
export function encryptor(passphrase: string) {
  const salt = randomBytes(SALT);
  const key = scryptSync(checkKey(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return (plain: Buffer) => {
    const iv = randomBytes(IV);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
  };
}

export function decryptor(passphrase: string) {
  const keys = new Map<string, Buffer>();
  return (data: Buffer) => {
    if (data.length < MAGIC.length + SALT + IV + TAG || !data.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not a VMR backup file");
    let at = MAGIC.length;
    const salt = data.subarray(at, (at += SALT));
    const iv = data.subarray(at, (at += IV));
    const tag = data.subarray(at, (at += TAG));
    const id = salt.toString("hex");
    if (!keys.has(id)) keys.set(id, scryptSync(checkKey(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
    const decipher = createDecipheriv("aes-256-gcm", keys.get(id)!, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data.subarray(at)), decipher.final()]);
  };
}

const FILES = "files/";
const GONE = "files-deleted/";
const DATABASE = "database/";
const fileKey = (p: string) => `${FILES}${p}.enc`;
const pathOf = (key: string) => key.slice(FILES.length).replace(/\.enc$/, "");

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

export type FilesReport = { stored: number; inBackup: number; copied: number; bytes: number; missing: number; markedDeleted: number; removed: number; skipped: string | null };

export async function backupFiles({ source, target, passphrase, retentionDays = 30, now = new Date() }: { source: BackupSource; target: BackupTarget; passphrase: string; retentionDays?: number; now?: Date }): Promise<FilesReport> {
  const encrypt = encryptor(passphrase);
  const stored = new Set((await source.list()).map((f) => f.path));
  const inBackup = new Map((await target.list(FILES)).map((o) => [pathOf(o.key), o]));
  const marks = new Map((await target.list(GONE)).map((o) => [o.key.slice(GONE.length), o]));
  const report: FilesReport = { stored: stored.size, inBackup: inBackup.size, copied: 0, bytes: 0, missing: 0, markedDeleted: 0, removed: 0, skipped: null };

  // Copy what is new. Each file is read, encrypted and written on its own.
  const toCopy = [...stored].filter((p) => !inBackup.has(p));
  await pool(toCopy, 4, async (p) => {
    const body = await source.read(p);
    if (!body) {
      report.missing++; // deleted between list and read
      return;
    }
    await target.put(fileKey(p), encrypt(body));
    report.copied++;
    report.bytes += body.length;
  });

  // Mirror deletions, late. If most of the backup is suddenly missing from the
  // site, the store is probably misconfigured: touch nothing and say so.
  const gone = [...inBackup.keys()].filter((p) => !stored.has(p));
  if (gone.length > 10 && gone.length > inBackup.size / 2) {
    report.skipped = `${gone.length} of ${inBackup.size} backed-up files are not in the store; not removing anything. Check the Blob token.`;
    return report;
  }
  const cutoff = now.getTime() - retentionDays * 86_400_000;
  for (const p of gone) {
    const mark = marks.get(p);
    if (!mark) {
      await target.put(`${GONE}${p}`, Buffer.from(now.toISOString()));
      report.markedDeleted++;
    } else if (mark.modified.getTime() <= cutoff) {
      await target.delete(fileKey(p));
      await target.delete(`${GONE}${p}`);
      report.removed++;
    }
  }
  // A mark for a file that is back (or never left) is stale.
  for (const p of marks.keys()) if (stored.has(p) || !inBackup.has(p)) await target.delete(`${GONE}${p}`);
  return report;
}

export type DatabaseReport = { key: string; bytes: number; removed: number };

/** Uploads an encrypted database dump and removes dumps older than the retention period. */
export async function backupDatabase({ dump, target, passphrase, retentionDays = 30, now = new Date() }: { dump: Buffer; target: BackupTarget; passphrase: string; retentionDays?: number; now?: Date }): Promise<DatabaseReport> {
  if (dump.length < 5 || !dump.subarray(0, 5).equals(Buffer.from("PGDMP"))) throw new Error("Not a pg_dump custom-format file");
  const key = `${DATABASE}vmr-${now.toISOString().slice(0, 16).replace(/:/g, "")}Z.dump.enc`;
  await target.put(key, encryptor(passphrase)(dump));
  const cutoff = now.getTime() - retentionDays * 86_400_000;
  // Newest first; the newest three are always kept, whatever their age.
  const all = (await target.list(DATABASE)).sort((a, b) => b.modified.getTime() - a.modified.getTime());
  let removed = 0;
  for (const o of all.slice(3)) {
    if (o.key === key || o.modified.getTime() > cutoff) continue;
    await target.delete(o.key);
    removed++;
  }
  return { key, bytes: dump.length, removed };
}

/** Restores every backed-up file (decrypted) through `write`. Returns how many. */
export async function restoreFiles({ target, passphrase, write }: { target: BackupTarget; passphrase: string; write: (path: string, body: Buffer) => Promise<void> }) {
  const decrypt = decryptor(passphrase);
  const objects = await target.list(FILES);
  let restored = 0;
  await pool(objects, 4, async (o) => {
    const data = await target.get(o.key);
    if (!data) return;
    await write(pathOf(o.key), decrypt(data));
    restored++;
  });
  return restored;
}

/** A folder on disk as the backup target (tests, or a copy on a local drive). */
export function dirTarget(root: string): BackupTarget {
  // Imported lazily so the module stays usable where fs isn't needed.
  const fs = import("node:fs/promises");
  const path = import("node:path");
  return {
    async list(prefix) {
      const { readdir, stat } = await fs;
      const { join, sep } = await path;
      const out: TargetObject[] = [];
      const entries = (await readdir(join(root, prefix), { recursive: true }).catch(() => [])) as string[];
      for (const rel of entries) {
        const full = join(root, prefix, rel);
        const s = await stat(full);
        if (s.isFile()) out.push({ key: `${prefix}${rel.split(sep).join("/")}`, modified: s.mtime });
      }
      return out;
    },
    async put(key, body) {
      const { mkdir, writeFile } = await fs;
      const { dirname, join } = await path;
      await mkdir(dirname(join(root, key)), { recursive: true });
      await writeFile(join(root, key), body);
    },
    async get(key) {
      const { readFile } = await fs;
      const { join } = await path;
      return readFile(join(root, key)).catch(() => null);
    },
    async delete(key) {
      const { rm } = await fs;
      const { join } = await path;
      await rm(join(root, key), { force: true });
    },
  };
}
