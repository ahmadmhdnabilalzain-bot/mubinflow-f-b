import { normalisePhone } from '@mubinflow/core'
import { describe, expect, it } from 'vitest'
import { amountToPay, canReceiveCode, lineStatus, openAt, timeProblem, within } from './guest.ts'

const check = {
  openFils: 10_000,
  totalFils: 10_000,
  lines: [
    { lineId: 'a', amountFils: 2_000 },
    { lineId: 'b', amountFils: 6_000 },
  ],
}

describe('what a guest pays', () => {
  it('never pays more than is open', () => {
    expect(amountToPay({ what: 'amount', amountFils: 50_000 }, check)).toBe(10_000)
    expect(amountToPay({ what: 'items', lineIds: ['a', 'b'] }, { ...check, openFils: 3_000 })).toBe(3_000)
  })
  it('gives my dishes their share of the charges', () => {
    expect(amountToPay({ what: 'items', lineIds: ['a'] }, check)).toBe(2_500)
    expect(amountToPay({ what: 'items', lineIds: ['someone else'] }, check)).toBe(0)
  })
  it('rounds a share up, so that the shares cover the bill', () => {
    const share = amountToPay({ what: 'share', ways: 3 }, check)
    expect(share).toBe(3_334)
    expect(share * 3).toBeGreaterThanOrEqual(check.openFils)
  })
})

describe('the online shop', () => {
  const shop = { openFrom: '17:00', openTo: '02:00', leadMinutes: 30 }
  // Dubai is four hours ahead of UTC.
  const dubai = (time: string, day = '01') => new Date(`2027-01-${day}T${time}:00+04:00`)

  it('is open past midnight', () => {
    expect(openAt(shop, dubai('01:00', '02'))).toBe(true)
    expect(openAt(shop, dubai('03:00', '02'))).toBe(false)
    expect(openAt({ openFrom: null, openTo: null }, dubai('04:00'))).toBe(true)
  })
  it('takes a later time only with enough notice and within the hours', () => {
    const now = dubai('12:00')
    expect(timeProblem(shop, null, now)).toBe('shop_closed')
    expect(timeProblem(shop, dubai('18:00').toISOString(), now)).toBeNull()
    expect(timeProblem(shop, dubai('12:10').toISOString(), now)).toBe('too_soon')
    expect(timeProblem(shop, dubai('15:00').toISOString(), now)).toBe('shop_closed')
    expect(timeProblem(shop, dubai('18:00', '20').toISOString(), now)).toBe('too_far')
  })
})

describe('where a dish is', () => {
  it('is said in the guest’s words', () => {
    expect(lineStatus('pending', null)).toBe('waiting')
    expect(lineStatus('removed', null)).toBe('refused')
    expect(lineStatus('sent', 'held')).toBe('received')
    expect(lineStatus('sent', 'preparing')).toBe('making')
    expect(lineStatus('sent', null)).toBe('received')
  })
})

it('counts only what happened lately', () => {
  const now = new Date('2027-01-01T12:00:00Z')
  expect(within(['2027-01-01T11:55:00Z', '2027-01-01T11:00:00Z'], now, 10)).toHaveLength(1)
})

it('sends codes to mobiles, not to land lines or premium numbers', () => {
  const ok = (typed: string) => {
    const phone = normalisePhone(typed)
    return phone !== null && canReceiveCode(typed, phone)
  }
  for (const typed of [
    '050 123 4567',
    '581234567',
    '+971 58 123 4567',
    '+44 7700 900123',
    '0044 7700 900123',
  ]) {
    expect(ok(typed), typed).toBe(true)
  }
  const refused = [
    '04 333 4444',
    '02 333 4444',
    '600 555555',
    '800 123456',
    '+971 900 123456',
    '+971 7 234 5678',
  ]
  for (const typed of refused) expect(ok(typed), typed).toBe(false)
})
