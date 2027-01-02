import { describe, expect, it } from 'vitest'
import { habitsOf, type SaleFact, type SoldLine, visitsOf } from './habits.ts'

let n = 0
const line = (name: string, type: string, amountFils: number, extra: Partial<SoldLine> = {}): SoldLine => ({
  lineId: `line-${++n}`,
  menuItemId: name,
  name,
  nameAr: null,
  type,
  qty: 1_000,
  soldBy: 'portion',
  options: [],
  amountFils,
  ...extra,
})
const sale = (issuedAt: string, lines: SoldLine[], extra: Partial<SaleFact> = {}): SaleFact => ({
  invoiceId: `invoice-${++n}`,
  orderId: null,
  branchId: 'marina',
  businessDay: issuedAt.slice(0, 10),
  issuedAt,
  channel: 'waiter',
  covers: 2,
  totalFils: lines.reduce((s, l) => s + l.amountFils, 0),
  lines,
  ...extra,
})

describe('habits', () => {
  it('counts several checks of one table on one evening as one visit', () => {
    const visits = visitsOf(
      [
        sale('2027-03-05T15:00:00Z', [line('Soup', 'food', 2_000)], { orderId: 'order-1', covers: 4 }),
        sale('2027-03-05T17:00:00Z', [line('Tea', 'drink', 1_000)], { orderId: 'order-1' }),
        sale('2027-03-05T18:30:00Z', [line('Cake', 'food', 1_500)]),
        sale('2027-03-06T06:00:00Z', [line('Eggs', 'food', 3_000)]),
      ],
      [],
    )
    expect(visits.map((v) => [v.totalFils, v.party])).toEqual([
      [4_500, 4],
      [3_000, 2],
    ])
  })

  it('keeps breakfast and dinner of one day apart', () => {
    const visits = visitsOf(
      [
        sale('2027-03-05T05:00:00Z', [line('Eggs', 'food', 3_000)]),
        sale('2027-03-05T16:00:00Z', [line('Soup', 'food', 2_000)]),
      ],
      [],
    )
    expect(visits).toHaveLength(2)
    expect(habitsOf([], []).visits).toBe(0)
  })

  it('finds the favourites with their options, and the usual day and hour', () => {
    const oat = [{ name: 'Oat', nameAr: 'شوفان' }]
    const sales = [
      sale('2027-03-05T08:10:00Z', [line('Latte', 'drink', 2_400, { options: oat })]),
      sale('2027-03-12T08:20:00Z', [
        line('Latte', 'drink', 2_400, { options: oat }),
        line('Croissant', 'food', 1_800),
      ]),
      sale('2027-03-19T08:05:00Z', [line('Latte', 'drink', 2_000)]),
      sale('2027-03-22T16:00:00Z', [line('Pizza', 'food', 4_500)], { channel: 'takeaway', branchId: 'jbr' }),
    ]
    const habits = habitsOf(sales, [])
    expect(habits).toMatchObject({
      visits: 4,
      firstVisit: '2027-03-05',
      lastVisit: '2027-03-22',
      totalFils: 13_100,
      averageFils: 3_275,
      monthlyFils: 13_100,
      usualWeekday: 5,
      usualHour: 12,
      usualParty: 2,
      usualBranchId: 'marina',
      lunchVisits: 3,
    })
    expect(habits.favourites.drinks[0]).toMatchObject({ name: 'Latte', times: 3, options: oat })
    expect(habits.favourites.food.map((f) => f.name)).toEqual(['Croissant', 'Pizza'])
    expect(habits.channels).toEqual([
      { channel: 'waiter', times: 3 },
      { channel: 'takeaway', times: 1 },
    ])
  })

  it('spreads the spend over the months of their custom', () => {
    const sales = ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01'].map((day) =>
      sale(`${day}T12:00:00Z`, [line('Lunch', 'food', 9_000)]),
    )
    // 90 days of custom is 2.96 months.
    expect(habitsOf(sales, []).monthlyFils).toBe(12_160)
  })

  it('gives the same result whatever order the invoices arrive in, and takes refunds off', () => {
    const first = line('Steak', 'food', 20_000, { qty: 2_000 })
    const a = sale('2027-03-05T15:00:00Z', [first])
    const b = sale('2027-03-09T15:00:00Z', [line('Soup', 'food', 2_000)])
    const half = { invoiceId: a.invoiceId, totalFils: 10_000, lines: [{ lineId: first.lineId, qty: 1_000 }] }
    const all = {
      invoiceId: b.invoiceId,
      totalFils: 2_000,
      lines: [{ lineId: b.lines[0]?.lineId ?? '', qty: 1_000 }],
    }
    const habits = habitsOf([a, b], [half, all])
    expect(habits).toEqual(habitsOf([b, a], [all, half]))
    expect(habits).toMatchObject({ visits: 1, totalFils: 10_000, lastVisit: '2027-03-05' })
    expect(habits.favourites.food).toMatchObject([{ name: 'Steak', times: 1 }])
  })
})
