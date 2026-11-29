/**
 * A streaming .zip writer (brand kit "Download selected", 29 Nov 2026) — no package, nothing held in memory: each file is
 * piped from its source straight into the response. Entries use deflate with a data descriptor (sizes and CRC follow
 * the data), the layout every unzip tool — macOS Archive Utility included — reads. No ZIP64: the caller keeps a
 * download under 4 GB and 65,535 files.
 */
const zlib = require('zlib');
const { once } = require('events');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function jsCrc32(buf, prev = 0) {
  let c = (prev ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const crc32 = typeof zlib.crc32 === 'function' ? (buf, prev) => zlib.crc32(buf, prev) : jsCrc32;

function dosTime(d) {
  const t = d instanceof Date && !Number.isNaN(d.getTime()) ? d : new Date();
  const year = Math.max(1980, t.getFullYear());
  return {
    time: ((t.getHours() << 11) | (t.getMinutes() << 5) | Math.floor(t.getSeconds() / 2)) & 0xffff,
    date: (((year - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate()) & 0xffff,
  };
}

/** Already-compressed formats are stored inside deflate (level 0) — no CPU spent squeezing a .mp4. */
const PACKED = /\.(png|jpe?g|gif|webp|heic|mp4|mov|m4v|webm|mp3|m4a|aac|zip|rar|7z|gz|exr|tiff?)$/i;

class ZipWriter {
  constructor(out) {
    this.out = out;
    this.offset = 0;
    this.entries = [];
    this.names = new Set();
  }

  async write(buf) {
    this.offset += buf.length;
    if (!this.out.write(buf)) await once(this.out, 'drain');
  }

  /** A unique path inside the zip ("a.png", then "a (2).png"…). */
  uniqueName(name) {
    const clean = String(name || 'file').replace(/\\/g, '/').replace(/^\/+/, '').replace(/(^|\/)\.\.(?=\/|$)/g, '$1_') || 'file';
    let n = clean;
    for (let i = 2; this.names.has(n.toLowerCase()); i++) n = clean.replace(/(\.[^./]+)?$/, (ext) => ` (${i})${ext || ''}`);
    this.names.add(n.toLowerCase());
    return n;
  }

  /** Adds one file from an async iterable of Buffers (a Readable / Readable.fromWeb). */
  async add(name, source, { modified = null } = {}) {
    const fileName = this.uniqueName(name);
    const nameBuf = Buffer.from(fileName, 'utf8');
    const { time, date } = dosTime(modified ? new Date(modified) : new Date());
    const start = this.offset;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);           // version needed
    head.writeUInt16LE(0x0808, 6);       // data descriptor + UTF-8 names
    head.writeUInt16LE(8, 8);            // deflate
    head.writeUInt16LE(time, 10);
    head.writeUInt16LE(date, 12);
    // crc / sizes (14..25) stay 0 — they follow in the data descriptor
    head.writeUInt16LE(nameBuf.length, 26);
    head.writeUInt16LE(0, 28);
    await this.write(Buffer.concat([head, nameBuf]));

    let crc = 0;
    let size = 0;
    let csize = 0;
    const deflate = zlib.createDeflateRaw({ level: PACKED.test(fileName) ? 0 : 6 });
    const drain = (async () => {
      for await (const chunk of deflate) { csize += chunk.length; await this.write(chunk); }
    })();
    for await (const chunk of source) {
      const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      crc = crc32(b, crc);
      size += b.length;
      if (!deflate.write(b)) await once(deflate, 'drain');
    }
    deflate.end();
    await drain;

    const desc = Buffer.alloc(16);
    desc.writeUInt32LE(0x08074b50, 0);
    desc.writeUInt32LE(crc >>> 0, 4);
    desc.writeUInt32LE(csize >>> 0, 8);
    desc.writeUInt32LE(size >>> 0, 12);
    await this.write(desc);
    this.entries.push({ nameBuf, time, date, crc: crc >>> 0, size, csize, start });
    return { name: fileName, size };
  }

  async finish() {
    const cdStart = this.offset;
    for (const e of this.entries) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);            // made by
      h.writeUInt16LE(20, 6);            // needed
      h.writeUInt16LE(0x0808, 8);
      h.writeUInt16LE(8, 10);
      h.writeUInt16LE(e.time, 12);
      h.writeUInt16LE(e.date, 14);
      h.writeUInt32LE(e.crc, 16);
      h.writeUInt32LE(e.csize >>> 0, 20);
      h.writeUInt32LE(e.size >>> 0, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      // extra, comment, disk, internal attrs = 0; external attrs = 0
      h.writeUInt32LE(e.start >>> 0, 42);
      await this.write(Buffer.concat([h, e.nameBuf]));
    }
    const cdSize = this.offset - cdStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(cdSize >>> 0, 12);
    end.writeUInt32LE(cdStart >>> 0, 16);
    await this.write(end);
  }
}

module.exports = { ZipWriter, crc32, jsCrc32 };
