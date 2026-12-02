import { deflateRawSync, deflateSync } from "node:zlib";
/** Builders for small, valid test documents. */

export function pdf(body = "1 0 obj << /Type /Catalog >> endobj") {
  return Buffer.from(`%PDF-1.7\n${body}\n${"x".repeat(64)}\ntrailer << /Root 1 0 R >>\n%%EOF\n`, "latin1");
}

/**
 * A minimal ZIP containing the given files: a list of names (each holding "<x/>"),
 * or a map of name to content. `deflate` compresses entries, as Word does.
 */
export function zip(files: string[] | Record<string, string>, { deflate = false } = {}) {
  const entries = Array.isArray(files) ? files.map((n) => [n, "<x/>"] as const) : Object.entries(files);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const n = Buffer.from(name, "utf8");
    const plain = Buffer.from(content, "utf8");
    const data = deflate ? deflateRawSync(plain) : plain;
    const method = deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(plain.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export function docx(extra: string[] = []) {
  return zip(["[Content_Types].xml", "_rels/.rels", "word/document.xml", ...extra]);
}

export function doc(extraStreams: string[] = []) {
  const header = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const names = ["Root Entry", "WordDocument", ...extraStreams].map((s) => Buffer.from(s, "utf16le"));
  return Buffer.concat([header, Buffer.alloc(504), ...names, Buffer.alloc(64)]);
}

/** A PDF whose catalog sits in a Flate-compressed object stream, as modern PDF writers do. */
export function pdfWithObjectStream(objects: string) {
  const packed = deflateSync(Buffer.from(objects, "latin1"));
  return Buffer.concat([
    Buffer.from(`%PDF-1.7\n5 0 obj << /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, "latin1"),
    packed,
    Buffer.from(`\nendstream\nendobj\n${"x".repeat(64)}\ntrailer << /Root 1 0 R >>\n%%EOF\n`, "latin1"),
  ]);
}
