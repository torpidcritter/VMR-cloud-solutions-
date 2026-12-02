import { mkdtempSync } from "node:fs";
import { utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { backupDatabase, backupFiles, decryptor, dirTarget, encryptor, restoreFiles, type BackupSource } from "@/lib/backup";

const KEY = "a-test-backup-passphrase-of-some-length";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const p = (n: number) => `applications/2026/12/${id(n)}/resume.pdf`;

function memorySource(files: Record<string, string>): BackupSource & { files: Record<string, string>; reads: number } {
  const s = {
    files,
    reads: 0,
    async list() {
      return Object.keys(s.files).map((path) => ({ path }));
    },
    async read(k: string) {
      s.reads++;
      return k in s.files ? Buffer.from(s.files[k]) : null;
    },
  };
  return s;
}

describe("off-site backup", () => {
  it("encrypts with the key and refuses a wrong key or a short one", () => {
    const sealed = encryptor(KEY)(Buffer.from("%PDF-1.7 secret resume"));
    expect(sealed.includes(Buffer.from("secret resume"))).toBe(false);
    expect(decryptor(KEY)(sealed).toString()).toBe("%PDF-1.7 secret resume");
    expect(() => decryptor(`${KEY}x`)(sealed)).toThrow();
    expect(() => encryptor("short")).toThrow(/24 or more/);
  });

  it("copies only new files, and restores them byte for byte", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "vmr-backup-"));
    const target = dirTarget(root);
    const source = memorySource({ [p(1)]: "%PDF one", [p(2)]: "%PDF two" });
    expect(await backupFiles({ source, target, passphrase: KEY })).toMatchObject({ stored: 2, copied: 2, bytes: 16 });
    source.files[p(3)] = "%PDF three";
    source.reads = 0;
    expect(await backupFiles({ source, target, passphrase: KEY })).toMatchObject({ stored: 3, inBackup: 2, copied: 1 });
    expect(source.reads).toBe(1);

    const restored: Record<string, string> = {};
    expect(await restoreFiles({ target, passphrase: KEY, write: async (k, b) => void (restored[k] = b.toString()) })).toBe(3);
    expect(restored).toEqual(source.files);
  });

  it("removes a deleted file from the backup only after the retention period", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "vmr-backup-"));
    const target = dirTarget(root);
    const source = memorySource({ [p(1)]: "%PDF one", [p(2)]: "%PDF two" });
    await backupFiles({ source, target, passphrase: KEY });
    delete source.files[p(2)];
    expect(await backupFiles({ source, target, passphrase: KEY })).toMatchObject({ markedDeleted: 1, removed: 0 });
    expect(await backupFiles({ source, target, passphrase: KEY })).toMatchObject({ markedDeleted: 0, removed: 0 });
    // 31 days later.
    const mark = path.join(root, "files-deleted", p(2));
    const old = new Date(Date.now() - 31 * 86_400_000);
    await utimes(mark, old, old);
    expect(await backupFiles({ source, target, passphrase: KEY })).toMatchObject({ removed: 1 });
    expect((await target.list("files/")).map((o) => o.key)).toEqual([`files/${p(1)}.enc`]);
    expect(await target.list("files-deleted/")).toEqual([]);
  });

  it("touches nothing when most of the backup is missing from the store", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "vmr-backup-"));
    const target = dirTarget(root);
    const all = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [p(i + 1), `%PDF ${i}`]));
    await backupFiles({ source: memorySource(all), target, passphrase: KEY });
    const report = await backupFiles({ source: memorySource({}), target, passphrase: KEY });
    expect(report.skipped).toMatch(/not removing anything/);
    expect(await target.list("files-deleted/")).toEqual([]);
    expect(await target.list("files/")).toHaveLength(12);
  });

  it("uploads database dumps and keeps at least the newest three", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "vmr-backup-"));
    const target = dirTarget(root);
    await expect(backupDatabase({ dump: Buffer.from("not a dump"), target, passphrase: KEY })).rejects.toThrow(/pg_dump/);
    const dump = Buffer.from("PGDMP fake dump body");
    for (let d = 1; d <= 5; d++) {
      const { key } = await backupDatabase({ dump, target, passphrase: KEY, now: new Date(Date.UTC(2026, 9, d)) });
      const old = new Date(Date.UTC(2026, 9, d));
      await utimes(path.join(root, key), old, old);
    }
    // Two months later: everything older is past 30 days, but the newest three (tonight's included) stay.
    const r = await backupDatabase({ dump, target, passphrase: KEY, now: new Date(Date.UTC(2026, 11, 1)) });
    expect(r.removed).toBe(3);
    const keys = (await target.list("database/")).map((o) => o.key).sort();
    expect(keys).toEqual(["database/vmr-2026-10-04T0000Z.dump.enc", "database/vmr-2026-10-05T0000Z.dump.enc", "database/vmr-2026-12-01T0000Z.dump.enc"]);
    expect(decryptor(KEY)((await target.get(keys[2]))!).toString()).toBe("PGDMP fake dump body");
  });
});
