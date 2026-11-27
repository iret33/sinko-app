// The demo box's backup: a real ZIP file (one stored file, no compression), so the phone's share sheet and Files take it like the box's
// own Teleporter archive. Hermes has no TextEncoder in every version, so the bytes of a string are made here too.

/** A string as UTF-8 bytes. */
export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0) as number;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

let table: Uint32Array | null = null;
/** CRC-32 (the ZIP format's checksum). */
export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** A ZIP archive holding one file, `name`, with `text` in it. */
export function storedZip(name: string, text: string): Uint8Array {
  const file = utf8(text), fname = utf8(name), crc = crc32(file);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034B50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);      // version, UTF-8 names
  local.setUint32(14, crc, true); local.setUint32(18, file.length, true); local.setUint32(22, file.length, true);
  local.setUint16(26, fname.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014B50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true); central.setUint16(8, 0x0800, true);
  central.setUint32(16, crc, true); central.setUint32(20, file.length, true); central.setUint32(24, file.length, true);
  central.setUint16(28, fname.length, true);
  const centralAt = 30 + fname.length + file.length, centralSize = 46 + fname.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054B50, true); end.setUint16(8, 1, true); end.setUint16(10, 1, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, centralAt, true);
  const parts = [new Uint8Array(local.buffer), fname, file, new Uint8Array(central.buffer), fname, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
