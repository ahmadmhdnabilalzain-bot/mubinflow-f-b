import { describe, expect, it } from 'vitest'
import { forecast } from './forecast.ts'

/** A cheque that will bounce is worth naming, not only the week the money runs short. */
describe('cheques the money will not cover', () => {
  const base = {
    today: '2027-01-01',
    openingFils: 10_000,
    limitFils: 0,
    salesByWeekday: [0, 0, 0, 0, 0, 0, 0],
    usual: { suppliersFils: 0, runningFils: 0 },
    whatIf: null,
    salesBp: 0,
  }
  const cheque = (date: string, fils: number, party: string) => ({
    date,
    amountFils: -fils,
    kind: 'rent' as const,
    cheque: party,
  })

  it('names those that fall once the money is gone, and not those before', () => {
    const { uncovered } = forecast({
      ...base,
      items: [cheque('2027-01-20', 6_000, 'Landlord'), cheque('2027-01-05', 8_000, 'Licence office')],
    })
    expect(uncovered).toEqual([{ date: '2027-01-20', party: 'Landlord', amountFils: 6_000 }])
  })

  it('names none while the money lasts', () => {
    expect(forecast({ ...base, items: [cheque('2027-01-05', 10_000, 'Landlord')] }).uncovered).toEqual([])
  })
})
