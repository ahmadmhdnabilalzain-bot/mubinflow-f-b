/** The files inside a zip archive made by our writer (stored sizes are in each local header). */
import { inflateRawSync } from 'node:zlib'

export function unzip(base64: string): Record<string, Buffer> {
  const zip = Buffer.from(base64, 'base64')
  const files: Record<string, Buffer> = {}
  // The list at the end names every file and where it starts.
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const method = zip.readUInt16LE(at + 10)
    const size = zip.readUInt32LE(at + 20)
    const names = zip.readUInt16LE(at + 28)
    const name = zip.subarray(at + 46, at + 46 + names).toString()
    const local = zip.readUInt32LE(at + 42)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const data = zip.subarray(start, start + size)
    files[name] = method === 8 ? inflateRawSync(data) : data
    at += 46 + names + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}
