import { describe, expect, it } from 'vitest'
import { decodeQr } from '../../../../../../e2e/support/decode-qr.ts'
import { qrDrawing } from './qr.ts'

describe('table codes on paper', () => {
  it('can be read back, for short and long addresses', () => {
    for (const url of [
      'https://m.ae/t/Ab3_-x9Qw2Er5Ty8',
      'https://app.mubinflow.example.com/t/Zz0_-abcdefGHIJ1',
      `https://a-rather-long-venue-server-name.restaurant.local:4000/t/${'q'.repeat(16)}`,
    ]) {
      const { size, path } = qrDrawing(url)
      expect(decodeQr(path, size)).toBe(url)
    }
  })
})
