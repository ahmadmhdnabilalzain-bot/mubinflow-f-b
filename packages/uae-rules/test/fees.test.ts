import { describe, expect, it } from 'vitest'
import { feeFor } from '../src/index.ts'

const branch = { emirate: 'DXB', zone: 'mainland', insideHotel: false, alcoholLicensed: false } as const

describe('municipality and tourism fees', () => {
  it('finds none for an ordinary standalone restaurant', () => {
    expect(feeFor(branch, '2027-01-01')).toBeUndefined()
  })
  it('covers licensed venues in Dubai and Ras Al Khaimah, but only hotels in Sharjah', () => {
    const licensed = { ...branch, alcoholLicensed: true }
    expect(feeFor(licensed, '2027-01-01')).toMatchObject({
      key: 'dubai_municipality_fee',
      rateBp: 700,
      ask: true,
    })
    expect(feeFor({ ...licensed, emirate: 'RAK' }, '2027-01-01')?.rateBp).toBe(700)
    expect(feeFor({ ...branch, emirate: 'SHJ' }, '2027-01-01')).toBeUndefined()
    expect(feeFor({ ...branch, emirate: 'SHJ', insideHotel: true }, '2027-01-01')?.rateBp).toBe(1000)
  })
  it('uses the DIFC fee inside DIFC instead of the Dubai one', () => {
    expect(feeFor({ ...branch, zone: 'difc', insideHotel: true }, '2027-01-01')?.key).toBe(
      'difc_authority_fee',
    )
  })
  it('finds none in Abu Dhabi, where it was removed for hotel restaurants', () => {
    expect(feeFor({ ...branch, emirate: 'AUH', insideHotel: true }, '2027-01-01')).toBeUndefined()
  })
})
