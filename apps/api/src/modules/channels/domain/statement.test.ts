import { describe, expect, it } from 'vitest'
import { appPrice, documentState, mayAutoAccept, orderCode } from './rules.ts'
import { compare, type OurOrder, type RawRow, readDay, readRow } from './statement.ts'

const terms = { commissionBp: 2_500, commissionOn: 'full_price' as const, feePerOrderFils: 0 }
const order = (code: string, changes: Partial<OurOrder> = {}): OurOrder => ({
  id: `id-${code}`,
  ref: code,
  code,
  day: '2027-01-01',
  totalFils: 10_000,
  discountFils: 0,
  settledFils: 0,
  cancelled: false,
  ...changes,
})
const row = (ref: string, net: string, changes: Partial<RawRow> = {}) =>
  readRow({
    ref,
    net,
    gross: '',
    commission: '25.00',
    commissionVat: '1.25',
    promotion: '',
    refund: '',
    otherFees: '',
    ...changes,
  })
const period = { from: '2027-01-01', to: '2027-01-01' }

describe('reading a statement', () => {
  it('takes deductions with or without a minus and amounts with commas', () => {
    expect(row(' #ab 12 ', '1,234.50', { commission: '-25.00', commissionVat: '1.25' })).toMatchObject({
      ref: 'AB12',
      netFils: 123_450,
      commissionFils: 2_500,
      grossFils: null,
    })
  })
  it('reads dates day first', () => {
    expect(readDay('2027-01-31 13:00')).toBe('2027-01-31')
    expect(readDay('5/1/2027')).toBe('2027-01-05')
    expect(readDay('yesterday')).toBeNull()
  })
})

describe('comparing a payout with our orders', () => {
  const owed = (result: ReturnType<typeof compare>) => result.findings.reduce((s, f) => s + f.claimFils, 0)

  it('finds nothing when the app kept what was agreed, give or take a fils', () => {
    expect(compare([row('A', '73.75')], [order('A')], terms, period).findings).toEqual([])
    expect(
      compare([row('A', '73.74', { commission: '25.01' })], [order('A')], terms, period).findings,
    ).toEqual([])
  })

  it('splits what is owed into the reasons, which add up to it', () => {
    const result = compare(
      [row('A', '50.00', { commission: '30.00', commissionVat: '1.50', otherFees: '3.00' })],
      [order('A')],
      terms,
      period,
    )
    // Value 100, net 50, agreed commission 25 and its VAT 1.25: 23.75 stays owed.
    expect(owed(result)).toBe(2_375)
    expect(result.findings.map((f) => [f.kind, f.claimFils])).toEqual([
      ['commission_differs', 500],
      ['vat_differs', 25],
      ['other_fee', 300],
      ['net_differs', 1_550],
    ])
  })

  it('counts commission on the price before the restaurant’s own discount when the contract says so', () => {
    const discounted = order('A', { totalFils: 8_000, discountFils: 2_000 })
    const rows = [row('A', '53.75', { promotion: '20.00' })]
    expect(compare(rows, [discounted], terms, period).findings).toEqual([])
    const after = compare(rows, [discounted], { ...terms, commissionOn: 'after_discount' }, period)
    expect(after.findings.map((f) => f.kind)).toContain('commission_differs')
  })

  it('charges only the promotion the restaurant did not agree to', () => {
    const result = compare([row('A', '63.75', { promotion: '10.00' })], [order('A')], terms, period)
    expect(result.findings).toEqual([expect.objectContaining({ kind: 'promotion', claimFils: 1_000 })])
  })

  it('notices missing orders, unknown ones, cancelled ones and second payments', () => {
    const result = compare(
      [row('C', '73.75'), row('X', '-12.00', { commission: '', commissionVat: '' }), row('D', '73.75')],
      [order('B'), order('C', { cancelled: true, totalFils: 0 }), order('D', { settledFils: 10_000 })],
      terms,
      period,
    )
    expect(result.findings.map((f) => f.kind).sort()).toEqual([
      'cancelled_charged',
      'missing',
      'not_ours',
      'paid_twice',
    ])
  })

  it('does not call an order missing that an earlier statement paid, or that is from another week', () => {
    const result = compare(
      [row('A', '73.75')],
      [order('A'), order('B', { settledFils: 10_000 }), order('C', { day: '2026-12-01' })],
      terms,
      period,
    )
    expect(result.findings).toEqual([])
  })

  it('takes two rows of one order as one', () => {
    const rows = [
      row('A', '75.00', { commission: '', commissionVat: '' }),
      row('A', '-26.25', { commission: '25.00' }),
    ]
    const result = compare(rows, [order('A')], terms, { from: null, to: null })
    expect(result.lines).toHaveLength(1)
    expect(result.findings.filter((f) => f.kind === 'paid_twice')).toEqual([])
  })
})

describe('the small rules', () => {
  it('rounds app prices up', () => {
    expect(appPrice(4_500, { markupBp: 1_500, roundToFils: 50 })).toBe(5_200)
    expect(appPrice(0, { markupBp: 1_500, roundToFils: 50 })).toBe(0)
  })
  it('compares order numbers as typed', () => {
    expect(orderCode(' # 12-ab ')).toBe('12-AB')
  })
  it('accepts by itself only within the limits', () => {
    const rules = {
      autoAccept: true,
      autoMaxFils: 100,
      autoMaxCooking: 2,
      autoHoldNotes: true,
      autoHoldPrices: true,
      alertAfterMinutes: 2,
      lateAfterMinutes: 10,
      whenCutOff: 'refuse' as const,
      packagingFils: 0,
    }
    const fine = { totalFils: 100, note: null, problems: [] }
    const now = { cooking: 1, storeOpen: true }
    expect(mayAutoAccept(rules, fine, now)).toBe(true)
    expect(mayAutoAccept(rules, { ...fine, totalFils: 101 }, now)).toBe(false)
    expect(mayAutoAccept(rules, { ...fine, note: 'no nuts' }, now)).toBe(false)
    expect(mayAutoAccept(rules, fine, { ...now, cooking: 2 })).toBe(false)
    expect(mayAutoAccept(rules, fine, { ...now, storeOpen: false })).toBe(false)
  })
  it('sorts drivers’ papers into run out and running out', () => {
    expect(
      documentState({ licence: '2026-12-31', visa: '2027-01-31', insurance: '2027-03-01' }, '2027-01-01'),
    ).toEqual({
      expired: ['licence'],
      expiringSoon: ['visa'],
    })
  })
})
