import { deflateRaw } from "node:zlib";
import { promisify } from "node:util";

const deflate = promisify(deflateRaw);
/** Packed already, so packing again only takes time. */
const PACKED = /\.(png|jpe?g|gif|webp|avif|pdf|mp[34]|m4a|mov|webm|ogg|zip|gz|docx|xlsx|pptx)$/i;

/** A zip archive of files, with `/` between folders in their names. */
export async function zipOf(files: readonly { name: string; bytes: Uint8Array }[], now = new Date()): Promise<Uint8Array> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Uint8Array[] = [], list: Uint8Array[] = [];
  let at = 0;
  for (const { name, bytes } of files) {
    const title = Buffer.from(name, "utf8");
    const small = PACKED.test(name) ? bytes : await deflate(bytes);
    const isSmall = small.length < bytes.length;
    const data = isSmall ? small : bytes;
    // What both heads have in common: version, names in UTF-8, how it is packed, when, and the sizes.
    const about = Buffer.alloc(26);
    [20, 0x0800, isSmall ? 8 : 0, time, day].forEach((value, n) => about.writeUInt16LE(value, n * 2));
    [Bun.hash.crc32(bytes), data.length, bytes.length].forEach((value, n) => about.writeUInt32LE(value, 10 + n * 4));
    about.writeUInt16LE(title.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), about, title, data);
    list.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), about, place, title);
    at += 30 + title.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.reduce((sum, { length }) => sum + length, 0), 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}
