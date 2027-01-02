import { crc32, deflateRawSync } from 'node:zlib'

/**
 * A ZIP archive, written entry by entry so that it can be sent while it is made. Names are UTF-8. An archive with more
 * than 65,535 files or 4 GB, as a large group may have, is written as ZIP64. One file in it stays below 4 GB.
 */
export interface Entry {
  name: string
  data: Buffer
}

const UTF8_NAMES = 0x0800
const DEFLATE = 8
const ZIP64_VERSION = 45
const FULL32 = 0xffffffff
const FULL16 = 0xffff

/** From which value a plain ZIP field is too small. Tests lower them, to see ZIP64 without writing 4 GB. */
export const PLAIN_LIMITS = { bytes: FULL32, files: FULL16 }

export async function* zip(entries: AsyncIterable<Entry>, limits = PLAIN_LIMITS): AsyncGenerator<Buffer> {
  const directory: Buffer[] = []
  let offset = 0
  let count = 0
  for await (const { name, data } of entries) {
    const title = Buffer.from(name, 'utf8')
    const packed = deflateRawSync(data)
    const check = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(UTF8_NAMES, 6)
    local.writeUInt16LE(DEFLATE, 8)
    local.writeUInt32LE(check, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(title.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(UTF8_NAMES, 8)
    central.writeUInt16LE(DEFLATE, 10)
    central.writeUInt32LE(check, 16)
    central.writeUInt32LE(packed.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(title.length, 28)
    // Where the file starts no longer fits: it goes in an extra field of eight bytes.
    let far = Buffer.alloc(0)
    if (offset >= limits.bytes) {
      far = Buffer.alloc(12)
      far.writeUInt16LE(0x0001, 0)
      far.writeUInt16LE(8, 2)
      far.writeBigUInt64LE(BigInt(offset), 4)
      central.writeUInt16LE(ZIP64_VERSION, 6)
      central.writeUInt16LE(far.length, 30)
    }
    central.writeUInt32LE(far.length ? FULL32 : offset, 42)
    directory.push(central, title, far)
    offset += local.length + title.length + packed.length
    count += 1
    yield Buffer.concat([local, title, packed])
  }
  const list = Buffer.concat(directory)
  const many = count >= limits.files
  const long = list.length >= limits.bytes
  const far = offset >= limits.bytes
  const parts = [list]
  if (many || long || far) {
    const end64 = Buffer.alloc(56)
    end64.writeUInt32LE(0x06064b50, 0)
    end64.writeBigUInt64LE(44n, 4)
    end64.writeUInt16LE(ZIP64_VERSION, 12)
    end64.writeUInt16LE(ZIP64_VERSION, 14)
    end64.writeBigUInt64LE(BigInt(count), 24)
    end64.writeBigUInt64LE(BigInt(count), 32)
    end64.writeBigUInt64LE(BigInt(list.length), 40)
    end64.writeBigUInt64LE(BigInt(offset), 48)
    const locator = Buffer.alloc(20)
    locator.writeUInt32LE(0x07064b50, 0)
    locator.writeBigUInt64LE(BigInt(offset + list.length), 8)
    locator.writeUInt32LE(1, 16)
    parts.push(end64, locator)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(many ? FULL16 : count, 8)
  end.writeUInt16LE(many ? FULL16 : count, 10)
  end.writeUInt32LE(long ? FULL32 : list.length, 12)
  end.writeUInt32LE(far ? FULL32 : offset, 16)
  yield Buffer.concat([...parts, end])
}
