// The restore test's made-up files: the same ones for the same run name, so a lost machine loses nothing. No real person,
// firm or number is in them.
import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";

const MARK = "SPECIMEN, NOT A REAL DOCUMENT";
const KINDS = ["identity paper without a number", "company paper", "address proof", "signed agreement"];
const LEAST = 10_500;
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** Bytes that depend on the seed alone. Letters from a to p, so they never look like a number */
function filler(seed, size) {
  const out = Buffer.alloc(size);
  let block = Buffer.from(sha256(seed), "hex");
  for (let at = 0; at < size; at += 64) {
    block = createHash("sha256").update(block).digest();
    for (let i = 0; i < 64 && at + i < size; i++) out[at + i] = 97 + ((i % 2 ? block[i >> 1] : block[i >> 1] >> 4) & 15);
  }
  return out;
}

function pdf(text, seed, size) {
  const page = `BT /F1 18 Tf 60 760 Td (${MARK}) Tj 0 -30 Td (${text}) Tj ET`;
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${page.length}>>stream\n${page}\nendstream`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let body = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const here = body.length; body += `${i + 1} 0 obj\n${o}\nendobj\n`; return here; });
  const padding = Buffer.concat([Buffer.from("%"), filler(seed, size - body.length - 300), Buffer.from("\n")]);
  const xref = body.length + padding.length;
  return Buffer.concat([Buffer.from(body), padding, Buffer.from(`xref\n0 6\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`)]);
}

function png(text, seed, size) {
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(b.length + 8); out.writeUInt32BE(data.length); b.copy(out, 4); out.writeUInt32BE(crc32(b), b.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(8, 0); head.writeUInt32BE(8, 4); head[8] = 8;   // 8 by 8, grey
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("tEXt", Buffer.from(`Title\0${MARK}: ${text}`)), chunk("IDAT", deflateSync(Buffer.alloc(72, 0))),
    chunk("tEXt", Buffer.concat([Buffer.from("Comment\0"), filler(seed, size - 300)])), chunk("IEND", Buffer.alloc(0))]);
}

// The smallest ordinary picture: one grey dot
const DOT = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z", "base64");
function jpg(text, seed, size) {
  const notes = [Buffer.from(`${MARK}: ${text}`)];
  for (let left = size - 400, i = 0; left > 0; left -= 60_000, i++) notes.push(filler(`${seed}/${i}`, Math.min(left, 60_000)));
  return Buffer.concat([DOT.subarray(0, 2), ...notes.flatMap((n) => { const h = Buffer.from([0xff, 0xfe, 0, 0]); h.writeUInt16BE(n.length + 2, 2); return [h, n]; }), DOT.subarray(2)]);
}

const MAKERS = [["application/pdf", pdf], ["image/jpeg", jpg], ["image/png", png]];

/** `count` files from 10 KB to 10 MB, each with what a document's record holds about it */
export function makeFiles(run, { count = 40, most = 10 * 1024 * 1024 - 2000 } = {}) {
  return Array.from({ length: count }, (_, i) => {
    const h = sha256(`${run}/${i}`);
    const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    const kind = KINDS[i % KINDS.length], [type, make] = MAKERS[i % MAKERS.length];
    const body = make(kind, h, Math.round(LEAST * (most / LEAST) ** (i / (count - 1))));
    return { id, kind, type, name: `verified/${run}/${id}`, body, sha256: sha256(body), size: body.length };
  });
}
