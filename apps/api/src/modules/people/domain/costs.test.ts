import { StaffCostPrices } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { costsAhead, monthsAhead } from './costs.ts'

const prices = StaffCostPrices.parse({ visa: 600_000, health_card: 15_000, ticket: 150_000 })
const months = monthsAhead('2027-03-10')

describe('what a person will cost', () => {
  it('lists twelve months from this one', () => {
    expect(months).toHaveLength(12)
    expect([months[0], months.at(-1)]).toEqual(['2027-03', '2028-02'])
  })

  it('puts each paper in the month it runs out, the newest of each kind, and an overdue one now', () => {
    const items = costsAhead(
      {
        startDate: '2025-06-15',
        endDate: null,
        documents: [
          { kind: 'visa', expiresOn: '2025-06-14' },
          { kind: 'visa', expiresOn: '2027-06-14' },
          { kind: 'health_card', expiresOn: '2027-02-01' },
          { kind: 'emirates_id', expiresOn: '2029-01-01' },
          { kind: 'passport', expiresOn: '2027-04-01' },
          { kind: 'labour_card', expiresOn: '2027-05-01' },
        ],
        endOfService: null,
      },
      prices,
      '2027-03-10',
      months,
    )
    expect(items.map((i) => [i.month, i.kind, i.amountFils, i.overdue])).toEqual([
      ['2027-03', 'health_card', 15_000, true],
      // No price was entered for a labour card: it is listed all the same.
      ['2027-05', 'labour_card', null, false],
      ['2027-06', 'visa', 600_000, false],
      ['2027-06', 'ticket', 150_000, false],
    ])
  })

  it('gives no ticket before a full year, and counts end of service month by month until the last day', () => {
    const items = costsAhead(
      {
        startDate: '2027-01-01',
        endDate: '2027-05-15',
        documents: [{ kind: 'visa', expiresOn: '2027-08-01' }],
        endOfService: (on) => Number(on.replaceAll('-', '')) - 20_270_000,
      },
      prices,
      '2027-03-10',
      months,
    )
    expect(items.map((i) => [i.month, i.kind, i.amountFils])).toEqual([
      ['2027-03', 'end_of_service', 331 - 228],
      ['2027-04', 'end_of_service', 430 - 331],
      ['2027-05', 'end_of_service', 515 - 430],
    ])
  })
})
