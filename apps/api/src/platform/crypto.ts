import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'

const scryptAsync = promisify<string, Buffer, number, { N: number; maxmem: number }, Buffer>(scrypt)

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const newDigits = (length: number) => Array.from({ length }, () => String(randomInt(10))).join('')

export async function hashSecret(secret: string, cost: number): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(secret, salt, 32, { N: cost, maxmem: 256 * cost * 8 })
  return `scrypt$${cost}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

export async function verifySecret(secret: string, stored: string | null): Promise<boolean> {
  const [scheme, cost, salt, key] = (stored ?? '').split('$')
  if (scheme !== 'scrypt' || !cost || !salt || !key) return false
  const expected = Buffer.from(key, 'base64url')
  const n = Number(cost)
  const actual = await scryptAsync(secret, Buffer.from(salt, 'base64url'), expected.length, {
    N: n,
    maxmem: 256 * n * 8,
  })
  return timingSafeEqual(actual, expected)
}

/** Encrypts a stored secret such as a gateway key. The company id is bound in, so a copied value is useless elsewhere. */
export function seal(plain: string, key: Buffer, companyId: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(companyId))
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')
}

export function unseal(sealed: string, key: Buffer, companyId: string): string {
  const raw = Buffer.from(sealed, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
    .setAAD(Buffer.from(companyId))
    .setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function newTotpSecret(): string {
  return Array.from(randomBytes(32), (b) => BASE32[b % 32]).join('')
}

export function totpCode(secret: string, at: Date, step = 0): string {
  let bits = ''
  for (const c of secret) bits += BASE32.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g)?.map((b) => Number.parseInt(b, 2)) ?? [])
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at.getTime() / 30_000) + step))
  const mac = createHmac('sha1', key).update(counter).digest()
  const offset = (mac[19] ?? 0) & 0x0f
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** Accepts the code before and after, for clocks that are slightly off. */
export function verifyTotp(secret: string, code: string, at: Date): boolean {
  return [-1, 0, 1].some((step) => {
    const expected = Buffer.from(totpCode(secret, at, step))
    const given = Buffer.from(code.padEnd(6).slice(0, 6))
    return timingSafeEqual(expected, given)
  })
}
