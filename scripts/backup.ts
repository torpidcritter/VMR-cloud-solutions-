/**
 * Off-site backup (see docs/operations.md, "Backups"). Run by
 * .github/workflows/backup.yml every night; can also be run by hand.
 *
 *   npm run backup -- files                  copy new resumes to the backup bucket
 *   npm run backup -- database vmr.dump      upload a pg_dump (custom format)
 *   npm run backup -- restore-files ./out    download and decrypt every resume
 *   npm run backup -- decrypt in.enc out     decrypt one file (e.g. a database dump)
 *   npm run backup -- latest-database        print the key of the newest dump
 *   npm run backup -- get <key> <file>       download one object as it is (still encrypted)
 *
 * Environment:
 *   BACKUP_ENCRYPTION_KEY   24+ characters; keep a copy outside GitHub and Vercel
 *   BACKUP_S3_BUCKET        bucket on any S3-compatible service (Cloudflare R2, Backblaze B2, AWS S3)
 *   BACKUP_S3_ENDPOINT      e.g. https://<account>.r2.cloudflarestorage.com (leave empty for AWS)
 *   BACKUP_S3_REGION        default "auto"
 *   BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY
 *   BACKUP_DIR              instead of S3: a local folder (testing, or an external drive)
 *   BACKUP_RETENTION_DAYS   default 30: how long deleted resumes and old dumps are kept
 *   BLOB_READ_WRITE_TOKEN   the Blob store to back up (or CV_STORAGE=local + CV_LOCAL_DIR)
 *   DATABASE_URL            optional: records the run, shown in the admin panel's Settings
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { backupDatabase, backupFiles, checkKey, decryptor, dirTarget, restoreFiles, type BackupTarget } from "../src/lib/backup";
import { listStoredFiles, readAnyStoredPath, storageDriver } from "../src/lib/cv-storage";

async function s3Target(): Promise<BackupTarget> {
  const { S3Client, ListObjectsV2Command, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  const Bucket = process.env.BACKUP_S3_BUCKET!;
  const endpoint = process.env.BACKUP_S3_ENDPOINT || undefined;
  const client = new S3Client({
    region: process.env.BACKUP_S3_REGION || "auto",
    endpoint,
    forcePathStyle: Boolean(endpoint),
    credentials: { accessKeyId: process.env.BACKUP_S3_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.BACKUP_S3_SECRET_ACCESS_KEY ?? "" },
  });
  return {
    async list(prefix) {
      const out: { key: string; modified: Date }[] = [];
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }));
        for (const o of page.Contents ?? []) if (o.Key) out.push({ key: o.Key, modified: o.LastModified ?? new Date(0) });
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return out;
    },
    async put(key, body) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: "application/octet-stream" }));
    },
    async get(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        return Buffer.from(await res.Body!.transformToByteArray());
      } catch (err) {
        if ((err as { name?: string }).name === "NoSuchKey") return null;
        throw err;
      }
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
}

async function target(): Promise<BackupTarget> {
  if (process.env.BACKUP_S3_BUCKET) return s3Target();
  if (process.env.BACKUP_DIR) return dirTarget(path.resolve(process.env.BACKUP_DIR));
  throw new Error("Set BACKUP_S3_BUCKET (and its keys) or BACKUP_DIR");
}

const retentionDays = Math.max(7, Number(process.env.BACKUP_RETENTION_DAYS) || 30);

/** Notes the run in the database, for the admin panel. Never fails the backup. */
async function record(result: Record<string, unknown>) {
  if (!process.env.DATABASE_URL && process.env.DB_DRIVER !== "pglite") return;
  try {
    const { recordJobResult } = await import("../src/lib/data/jobs");
    const { db } = await import("../src/lib/db/client");
    const conn = await db();
    // Keep what the other half of tonight's run reported (files or database).
    const [prev] = await conn.query<{ result: Record<string, unknown> }>(`SELECT result FROM job_runs WHERE job = 'backup'`);
    await recordJobResult("backup", { ...(prev?.result ?? {}), ...result });
    await conn.close?.();
  } catch (err) {
    console.warn("[backup] could not record the run in the database:", err instanceof Error ? err.message : err);
  }
}

async function main() {
  const [cmd, a, b] = process.argv.slice(2);
  const passphrase = checkKey(process.env.BACKUP_ENCRYPTION_KEY);
  switch (cmd) {
    case "files": {
      if (!storageDriver()) throw new Error("No resume store configured (BLOB_READ_WRITE_TOKEN, or CV_STORAGE=local)");
      const report = await backupFiles({ source: { list: listStoredFiles, read: readAnyStoredPath }, target: await target(), passphrase, retentionDays });
      console.log(`[backup] files: ${JSON.stringify(report)}`);
      await record({ filesAt: new Date().toISOString(), files: report });
      if (report.skipped) {
        console.error(`[backup] WARNING: ${report.skipped}`);
        process.exitCode = 2;
      }
      return;
    }
    case "database": {
      if (!a) throw new Error("Usage: backup database <pg_dump file>");
      const report = await backupDatabase({ dump: await readFile(a), target: await target(), passphrase, retentionDays });
      console.log(`[backup] database: ${JSON.stringify(report)}`);
      await record({ databaseAt: new Date().toISOString(), database: report });
      return;
    }
    case "restore-files": {
      if (!a) throw new Error("Usage: backup restore-files <folder>");
      const root = path.resolve(a);
      const n = await restoreFiles({
        target: await target(),
        passphrase,
        write: async (p, body) => {
          await mkdir(path.dirname(path.join(root, p)), { recursive: true });
          await writeFile(path.join(root, p), body);
        },
      });
      console.log(`[backup] restored ${n} files to ${root}`);
      return;
    }
    case "decrypt": {
      if (!a || !b) throw new Error("Usage: backup decrypt <file.enc> <output>");
      await writeFile(b, decryptor(passphrase)(await readFile(a)));
      console.log(`[backup] decrypted ${a} → ${b}`);
      return;
    }
    case "latest-database": {
      const all = (await (await target()).list("database/")).sort((x, y) => y.modified.getTime() - x.modified.getTime());
      console.log(all[0]?.key ?? "");
      return;
    }
    case "get": {
      if (!a || !b) throw new Error("Usage: backup get <key> <file>");
      const body = await (await target()).get(a);
      if (!body) throw new Error(`${a} is not in the backup`);
      await writeFile(b, body);
      return;
    }
    default:
      throw new Error("Commands: files | database <dump> | restore-files <folder> | decrypt <in> <out> | latest-database | get <key> <file>");
  }
}

main().catch((err) => {
  console.error("[backup] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
