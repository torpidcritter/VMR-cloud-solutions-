import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Private storage for CV submissions.
 *
 * Production (Vercel): a *private* Vercel Blob store. Connect one to the
 * project (Storage → Create → Blob → access "Private"). Depending on how the
 * store was connected, Vercel adds BLOB_STORE_ID (the function then signs in
 * with its own Vercel OIDC token) or BLOB_READ_WRITE_TOKEN, possibly under a
 * custom prefix (MYSTORE_STORE_ID, MYSTORE_READ_WRITE_TOKEN). Private blobs
 * have no public URL and can only be read by the site or from the dashboard.
 *
 * Self-hosted servers: CV_STORAGE=local writes to CV_LOCAL_DIR (default
 * ./.data/cv-submissions, outside /public, never served). Not available on
 * Vercel, whose filesystem is read-only and temporary.
 */

export class StorageNotConfiguredError extends Error {}

export type StoredCv = { id: string; driver: "vercel-blob" | "local"; cvPath: string; recordPath: string };

type Driver = "vercel-blob" | "local";

export function storageDriver(): Driver | null {
  if (process.env.CV_STORAGE === "local" && !process.env.VERCEL) return "local";
  if (blobAuth()) return "vercel-blob";
  return null;
}

type BlobAuth = { token?: string; storeId?: string };

/**
 * How to reach the Blob store, or null if none is connected. The default
 * names (BLOB_READ_WRITE_TOKEN, BLOB_STORE_ID) are read by @vercel/blob
 * itself; a store connected under another prefix is passed explicitly. If
 * several stores are connected, the first by variable name is used, so the
 * choice never changes between requests.
 */
export function blobAuth(): BlobAuth | null {
  const env = process.env;
  if (env.BLOB_READ_WRITE_TOKEN?.trim() || env.BLOB_STORE_ID?.trim()) return {};
  const names = Object.keys(env).sort();
  const token = names.find((k) => k.endsWith("_READ_WRITE_TOKEN") && env[k]?.trim().startsWith("vercel_blob_rw_"));
  if (token) return { token: env[token]!.trim() };
  const store = names.find((k) => k.endsWith("_STORE_ID") && env[k]?.trim().startsWith("store_"));
  if (store) return { storeId: env[store]!.trim() };
  return null;
}

function auth(): BlobAuth {
  return blobAuth() ?? {};
}

export function isStorageConfigured() {
  return storageDriver() !== null;
}

/** Stores the CV and a JSON record side by side under a random, PII-free path. */
export async function storeCv({
  file,
  ext,
  contentType,
  record,
}: {
  file: Buffer;
  ext: string;
  contentType: string;
  record: Record<string, unknown>;
}): Promise<StoredCv> {
  const driver = storageDriver();
  if (!driver) throw new StorageNotConfiguredError("CV storage is not configured");

  const now = new Date();
  const id = randomUUID();
  const folder = `cv-submissions/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  const cvPath = `${folder}/cv.${ext}`;
  const recordPath = `${folder}/application.json`;
  const json = JSON.stringify({ id, receivedAt: now.toISOString(), cvFile: cvPath, ...record }, null, 2);

  if (driver === "local") {
    const root = path.resolve(process.env.CV_LOCAL_DIR || path.join(process.cwd(), ".data"));
    const dir = path.join(root, folder);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, cvPath), file, { mode: 0o600, flag: "wx" });
    await writeFile(path.join(root, recordPath), json, { mode: 0o600, flag: "wx" });
    return { id, driver, cvPath, recordPath };
  }

  const { put } = await import("@vercel/blob");
  const common = { ...auth(), access: "private" as const, addRandomSuffix: false, allowOverwrite: false };
  await put(cvPath, file, { ...common, contentType });
  await put(recordPath, json, { ...common, contentType: "application/json" });
  return { id, driver, cvPath, recordPath };
}

/** Stores a resume sent with a job application (file only, PII-free path). */
export async function storeResume({ file, ext, contentType }: { file: Buffer; ext: string; contentType: string }): Promise<{ driver: Driver; path: string }> {
  const driver = storageDriver();
  if (!driver) throw new StorageNotConfiguredError("Resume storage is not configured");
  const now = new Date();
  const filePath = `applications/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}/resume.${ext}`;
  if (driver === "local") {
    const root = localRoot();
    await mkdir(path.dirname(path.join(root, filePath)), { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, filePath), file, { mode: 0o600, flag: "wx" });
    return { driver, path: filePath };
  }
  const { put } = await import("@vercel/blob");
  await put(filePath, file, { ...auth(), access: "private", addRandomSuffix: false, allowOverwrite: false, contentType });
  return { driver, path: filePath };
}

/** Stores a resume an admin uploaded to a candidate's profile (file only, PII-free path). */
export async function storeCandidateFile({ file, ext, contentType }: { file: Buffer; ext: string; contentType: string }): Promise<{ driver: Driver; path: string }> {
  const driver = storageDriver();
  if (!driver) throw new StorageNotConfiguredError("Resume storage is not configured");
  const now = new Date();
  const filePath = `candidates/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}/resume.${ext}`;
  if (driver === "local") {
    const root = localRoot();
    await mkdir(path.dirname(path.join(root, filePath)), { recursive: true, mode: 0o700 });
    await writeFile(path.join(root, filePath), file, { mode: 0o600, flag: "wx" });
    return { driver, path: filePath };
  }
  const { put } = await import("@vercel/blob");
  await put(filePath, file, { ...auth(), access: "private", addRandomSuffix: false, allowOverwrite: false, contentType });
  return { driver, path: filePath };
}

function localRoot() {
  return path.resolve(process.env.CV_LOCAL_DIR || path.join(process.cwd(), ".data"));
}

/** Only paths this module writes may be read back or deleted. */
const STORED_PATH = /^(cv-submissions|applications|candidates)\/\d{4}\/\d{2}\/[0-9a-f-]{36}\/(cv|resume)\.(pdf|docx?)$/;

/** Reads a stored resume for the admin download route. Null if missing. */
export async function readStoredFile(filePath: string): Promise<{ body: ReadableStream<Uint8Array> | Buffer; contentType: string; size?: number } | null> {
  if (!STORED_PATH.test(filePath)) return null;
  const driver = storageDriver();
  if (!driver) throw new StorageNotConfiguredError("CV storage is not configured");
  if (driver === "local") {
    const { readFile } = await import("node:fs/promises");
    try {
      const body = await readFile(path.join(localRoot(), filePath));
      return { body, contentType: "application/octet-stream", size: body.length };
    } catch {
      return null;
    }
  }
  const { get } = await import("@vercel/blob");
  const res = await get(filePath, { ...auth(), access: "private", useCache: false });
  if (!res || res.statusCode !== 200) return null;
  return { body: res.stream, contentType: res.blob.contentType, size: res.blob.size };
}

export async function deleteStoredFile(filePath: string) {
  if (!STORED_PATH.test(filePath)) return;
  const driver = storageDriver();
  if (!driver) return;
  if (driver === "local") {
    const { rm } = await import("node:fs/promises");
    await rm(path.join(localRoot(), filePath), { force: true });
    return;
  }
  const { del } = await import("@vercel/blob");
  await del(filePath, auth());
}

const SUBMISSION_CV = /^(cv-submissions\/\d{4}\/\d{2}\/[0-9a-f-]{36})\/cv\.(pdf|docx?)$/;

/**
 * Upload CV keeps the form answers (name, email, phone, consent) in an
 * application.json beside the CV. Deleting the application removes it too,
 * so an erasure request leaves nothing behind. Other paths are ignored.
 */
export async function deleteSubmissionRecord(cvPath: string) {
  const m = SUBMISSION_CV.exec(cvPath);
  if (!m) return;
  const driver = storageDriver();
  if (!driver) return;
  const recordPath = `${m[1]}/application.json`;
  if (driver === "local") {
    const { rm, rmdir } = await import("node:fs/promises");
    await rm(path.join(localRoot(), recordPath), { force: true });
    // The folder held only these two files; leave no empty folder behind.
    await rmdir(path.join(localRoot(), m[1])).catch(() => {});
    return;
  }
  const { del } = await import("@vercel/blob");
  await del(recordPath, auth());
}

/**
 * Every stored file path under the folders this module writes, with when it
 * was written. Used by the daily clean-up of files nothing points to.
 */
export async function listStoredFiles(): Promise<{ path: string; uploadedAt: Date }[]> {
  const driver = storageDriver();
  if (!driver) return [];
  const out: { path: string; uploadedAt: Date }[] = [];
  if (driver === "local") {
    const { readdir, stat } = await import("node:fs/promises");
    const root = localRoot();
    for (const top of ["cv-submissions", "applications", "candidates"]) {
      let entries: string[] = [];
      try {
        entries = (await readdir(path.join(root, top), { recursive: true })) as string[];
      } catch {
        continue;
      }
      for (const rel of entries) {
        const p = `${top}/${rel.split(path.sep).join("/")}`;
        if (!STORED_PATH.test(p) && !/\/application\.json$/.test(p)) continue;
        const s = await stat(path.join(root, p));
        if (s.isFile()) out.push({ path: p, uploadedAt: s.mtime });
      }
    }
    return out;
  }
  const { list } = await import("@vercel/blob");
  for (const prefix of ["cv-submissions/", "applications/", "candidates/"]) {
    let cursor: string | undefined;
    do {
      const page = await list({ ...auth(), prefix, cursor, limit: 1000 });
      for (const b of page.blobs) out.push({ path: b.pathname, uploadedAt: new Date(b.uploadedAt) });
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return out;
}

/** Deletes any stored path this module wrote (a CV, resume or its JSON record). */
export async function deleteAnyStoredPath(filePath: string) {
  if (STORED_PATH.test(filePath)) return deleteStoredFile(filePath);
  if (/^cv-submissions\/\d{4}\/\d{2}\/[0-9a-f-]{36}\/application\.json$/.test(filePath)) {
    const driver = storageDriver();
    if (driver === "local") {
      const { rm } = await import("node:fs/promises");
      await rm(path.join(localRoot(), filePath), { force: true });
    } else if (driver) {
      const { del } = await import("@vercel/blob");
      await del(filePath, auth());
    }
  }
}

const ANY_STORED = /^(cv-submissions|applications|candidates)\/\d{4}\/\d{2}\/[0-9a-f-]{36}\/(cv\.(pdf|docx?)|resume\.(pdf|docx?)|application\.json)$/;

/** Reads any stored path this module wrote, whole, for the off-site backup. Null if missing. */
export async function readAnyStoredPath(filePath: string): Promise<Buffer | null> {
  if (!ANY_STORED.test(filePath)) return null;
  const driver = storageDriver();
  if (!driver) throw new StorageNotConfiguredError("CV storage is not configured");
  if (driver === "local") {
    const { readFile } = await import("node:fs/promises");
    return readFile(path.join(localRoot(), filePath)).catch(() => null);
  }
  const { get } = await import("@vercel/blob");
  const res = await get(filePath, { ...auth(), access: "private", useCache: false });
  if (!res || res.statusCode !== 200) return null;
  return Buffer.from(await new Response(res.stream).arrayBuffer());
}
