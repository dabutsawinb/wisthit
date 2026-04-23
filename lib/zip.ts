import { inflateRawSync } from "node:zlib";

/**
 * Minimal ZIP reader powered by Node's built-in zlib.
 * Supports store (method 0) and deflate (method 8) — sufficient for all
 * OOXML containers (.docx / .xlsx / .pptx). Not ZIP64-aware, which is fine
 * while the workspace upload cap stays below 4GB.
 */

type CDEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

function readU16(buf: Buffer, off: number): number {
  return buf.readUInt16LE(off);
}
function readU32(buf: Buffer, off: number): number {
  return buf.readUInt32LE(off);
}

export function unzip(bytes: Uint8Array): Map<string, Buffer> {
  const buf = Buffer.from(bytes);

  // EOCD is at the end of the file; scan backwards.
  let eocdOff = -1;
  const minOffset = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (readU32(buf, i) === EOCD_SIG) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff === -1) throw new Error("Invalid ZIP: EOCD not found");

  const totalEntries = readU16(buf, eocdOff + 10);
  const cdOffset = readU32(buf, eocdOff + 16);

  const entries: CDEntry[] = [];
  let off = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (readU32(buf, off) !== CD_SIG) break;
    const method = readU16(buf, off + 10);
    const compressedSize = readU32(buf, off + 20);
    const uncompressedSize = readU32(buf, off + 24);
    const nameLen = readU16(buf, off + 28);
    const extraLen = readU16(buf, off + 30);
    const commentLen = readU16(buf, off + 32);
    const localHeaderOffset = readU32(buf, off + 42);
    const name = buf.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    off += 46 + nameLen + extraLen + commentLen;
  }

  const out = new Map<string, Buffer>();
  for (const e of entries) {
    if (readU32(buf, e.localHeaderOffset) !== LOC_SIG) continue;
    const locNameLen = readU16(buf, e.localHeaderOffset + 26);
    const locExtraLen = readU16(buf, e.localHeaderOffset + 28);
    const dataStart = e.localHeaderOffset + 30 + locNameLen + locExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + e.compressedSize);
    try {
      if (e.method === 0) {
        out.set(e.name, Buffer.from(compressed));
      } else if (e.method === 8) {
        out.set(e.name, inflateRawSync(compressed));
      }
    } catch {
      /* skip corrupt entries */
    }
  }
  return out;
}
