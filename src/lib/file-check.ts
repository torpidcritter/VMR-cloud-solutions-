/**
 * Content checks for uploaded CVs. The browser-supplied name and type are
 * not trusted: the file's own bytes must show it is a real PDF or Word
 * document of the type its extension claims, without active content
 * (scripts, macros, embedded executables, auto-run form submissions,
 * remote templates, DDE fields). Compressed parts are opened too: PDF object
 * streams and the XML inside a DOCX, within a size budget so a "zip bomb"
 * can't use up memory (a file that needs more is refused).
 *
 * This is a structural check, not an antivirus scan. Files are stored
 * privately and never served from the website.
 */
import { inflateRawSync, inflateSync } from "node:zlib";
import type { CvExtension } from "./cv";

export type FileCheck = { ok: true; kind: CvExtension } | { ok: false; reason: string };

const BAD_FILE = "This file couldn't be accepted. Please upload a standard PDF or Word document.";
const ACTIVE = "This file contains active content (such as macros or scripts). Please save it as a plain PDF or Word document and try again.";

const startsWith = (buf: Uint8Array, bytes: number[]) => bytes.every((b, i) => buf[i] === b);

const PDF_SIG = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_SIG = [0x50, 0x4b, 0x03, 0x04]; // PK..
const OLE_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function latin1(buf: Uint8Array) {
  return Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString("latin1");
}

function utf16(s: string) {
  return Buffer.from(s, "utf16le");
}

/** PDF names that run something or send data when the file is opened or a form is used. */
const PDF_ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData|GoToE)(?![A-Za-z])/;
/** At most this much decompressed data is checked; a file that needs more is refused. */
const INFLATE_BUDGET = 24 * 1024 * 1024;

const decodeNames = (t: string) => t.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/**
 * Yields the decompressed content of every Flate stream. Modern PDFs keep
 * most objects in compressed object streams, where a /JavaScript action
 * would be invisible to a scan of the raw bytes. Returns null when the
 * streams would decompress to more than the budget.
 */
function inflatedStreams(raw: string, buf: Uint8Array): string[] | null {
  const out: string[] = [];
  let budget = INFLATE_BUDGET;
  const re = /\/FlateDecode[^]*?stream(\r\n|\n|\r)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    // The dictionary before "stream" must not run into another object.
    if (/endobj/.test(m[0])) {
      re.lastIndex = m.index + m[0].indexOf("endobj") + 6;
      continue;
    }
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    try {
      const data = inflateSync(buf.subarray(start, end), { maxOutputLength: budget, finishFlush: 2 /* Z_SYNC_FLUSH: tolerate a trailing newline */ });
      budget -= data.length;
      out.push(data.toString("latin1"));
    } catch (err) {
      if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") return null;
      // Not every stream is valid Flate data (images with predictors, damaged streams): skip it.
    }
    if (budget <= 0) return null;
    re.lastIndex = end;
  }
  return out;
}

function checkPdf(buf: Uint8Array): FileCheck {
  const raw = latin1(buf);
  // Decode #xx escapes so names like /J#61vaScript can't hide.
  const text = decodeNames(raw);
  if (!/%%EOF/.test(text.slice(-2048))) return { ok: false, reason: BAD_FILE };
  if (PDF_ACTIVE.test(text)) return { ok: false, reason: ACTIVE };
  const streams = inflatedStreams(raw, buf);
  if (!streams) return { ok: false, reason: BAD_FILE };
  if (streams.some((t) => PDF_ACTIVE.test(decodeNames(t)))) return { ok: false, reason: ACTIVE };
  return { ok: true, kind: "pdf" };
}

type ZipEntry = { name: string; method: number; size: number; compressed: number; local: number };

/** Lists the entries of the ZIP central directory (no decompression). */
function zipEntries(buf: Uint8Array): ZipEntry[] | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // End of central directory record is in the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (count === 0 || count > 2000 || offset >= buf.length) return null;
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (offset + 46 > buf.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    if (offset + 46 + nameLen > buf.length) return null;
    entries.push({
      name: Buffer.from(buf.subarray(offset + 46, offset + 46 + nameLen)).toString("utf8"),
      method: view.getUint16(offset + 10, true),
      compressed: view.getUint32(offset + 20, true),
      size: view.getUint32(offset + 24, true),
      local: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** The uncompressed text of one ZIP entry, or null if it can't be read within the budget. */
function zipText(buf: Uint8Array, e: ZipEntry, budget: number): string | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (e.local + 30 > buf.length || view.getUint32(e.local, true) !== 0x04034b50) return null;
  const start = e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
  const data = buf.subarray(start, start + e.compressed);
  if (data.length < e.compressed) return null;
  try {
    if (e.method === 0) return Buffer.from(data).toString("utf8");
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: budget }).toString("utf8");
  } catch {
    return null;
  }
  return null;
}

/** Relationship types that load content from outside the document when it opens. */
const REMOTE_REL =
  /Type="[^"]*\/(attachedTemplate|oleObject|frame|subDocument|externalLinkPath)"[^>]*TargetMode="External"|TargetMode="External"[^>]*Type="[^"]*\/(attachedTemplate|oleObject|frame|subDocument|externalLinkPath)"/i;
/** Field codes that run other programs or pull data in (DDE, DDEAUTO, INCLUDETEXT/INCLUDEPICTURE from the web). */
const ACTIVE_FIELD = /\b(DDEAUTO|DDE)\b|INCLUDE(TEXT|PICTURE)\s+"?(https?:|\\\\)/i;

/** The field instructions in a Word XML part (never the visible text, so a resume can mention "DDE"). */
function fieldCodes(xml: string) {
  const parts: string[] = [];
  for (const m of xml.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g)) parts.push(m[1]);
  for (const m of xml.matchAll(/\bw:instr="([^"]*)"/g)) parts.push(m[1]);
  return parts.join("");
}

function checkDocx(buf: Uint8Array): FileCheck {
  const entries = zipEntries(buf);
  if (!entries) return { ok: false, reason: BAD_FILE };
  const lower = entries.map((e) => e.name.toLowerCase());
  if (!lower.includes("[content_types].xml") || !lower.includes("word/document.xml")) return { ok: false, reason: BAD_FILE };
  if (lower.some((n) => n.includes("..") || n.startsWith("/"))) return { ok: false, reason: BAD_FILE };
  if (lower.some((n) => n.endsWith("vbaproject.bin") || n.includes("activex/") || /\.(exe|dll|bat|cmd|com|scr|js|vbs|ps1|jar|msi|hta|lnk)$/.test(n) || /embeddings\/.*\.bin$/.test(n))) {
    return { ok: false, reason: ACTIVE };
  }
  // Read the relationships and the document body (small XML) for remote templates and DDE fields.
  let budget = INFLATE_BUDGET;
  for (const e of entries) {
    const n = e.name.toLowerCase();
    const rels = n.endsWith(".rels");
    if (!rels && !/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n)) continue;
    if (e.size > budget) return { ok: false, reason: BAD_FILE };
    const xml = zipText(buf, e, budget);
    if (xml === null) return { ok: false, reason: BAD_FILE };
    budget -= xml.length;
    if (rels ? REMOTE_REL.test(xml) : ACTIVE_FIELD.test(fieldCodes(xml))) return { ok: false, reason: ACTIVE };
  }
  return { ok: true, kind: "docx" };
}

function checkDoc(buf: Uint8Array): FileCheck {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (!b.includes(utf16("WordDocument"))) return { ok: false, reason: BAD_FILE };
  if (b.includes(utf16("_VBA_PROJECT")) || b.includes(utf16("Macros"))) return { ok: false, reason: ACTIVE };
  return { ok: true, kind: "doc" };
}

export function inspectCvFile(buf: Uint8Array, ext: CvExtension): FileCheck {
  if (buf.length < 64) return { ok: false, reason: BAD_FILE };
  let detected: CvExtension | null = null;
  if (startsWith(buf, PDF_SIG)) detected = "pdf";
  else if (startsWith(buf, ZIP_SIG)) detected = "docx";
  else if (startsWith(buf, OLE_SIG)) detected = "doc";
  if (!detected || detected !== ext) return { ok: false, reason: "The file's contents don't match its type. Please upload a genuine PDF, DOC or DOCX file." };
  if (detected === "pdf") return checkPdf(buf);
  if (detected === "docx") return checkDocx(buf);
  return checkDoc(buf);
}
