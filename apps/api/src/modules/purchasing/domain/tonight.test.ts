import { describe, expect, it } from 'vitest'
import { expectedUse, type History, orderWindow, planOrder, type Wanted } from './tonight.ts'

// 1 January 2027 is a Friday.
const today = '2027-01-01'
const history: History = {
  firstUsed: '2026-11-01',
  usedOn: new Map([
    ['2026-12-26', 4_000],
    ['2026-12-19', 6_000],
    ['2026-12-12', 5_000],
    ['2026-12-05', 5_000],
    ['2026-12-31', 99_000],
  ]),
  covers: new Map(['2026-12-26', '2026-12-19', '2026-12-12', '2026-12-05'].map((d) => [d, 50])),
  booked: new Map([
    ['2026-12-26', 10],
    ['2026-12-19', 10],
    ['2026-12-12', 10],
    ['2026-12-05', 10],
    ['2027-01-02', 35],
  ]),
}

describe('what to order tonight', () => {
  it('covers the days until the delivery after next', () => {
    expect(orderWindow(today, 1, [])).toEqual({
      arrivesOn: '2027-01-02',
      until: '2027-01-02',
      days: ['2027-01-02'],
    })
    // Delivers Mondays and Thursdays, two days' notice: Monday, and it must last to Wednesday.
    expect(orderWindow(today, 2, [1, 4])).toEqual({
      arrivesOn: '2027-01-04',
      until: '2027-01-06',
      days: ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06'],
    })
  })

  it('takes the same weekday before, and adds for more guests booked than usual', () => {
    // Saturdays used 5 000 on average for 50 guests; 25 more than usual are booked.
    expect(expectedUse('2027-01-02', today, history)).toEqual({
      usualQty: 5_000,
      extraQty: 2_500,
      extraGuests: 25,
      weeks: 4,
    })
    expect(expectedUse('2027-01-02', today, { ...history, firstUsed: null })).toMatchObject({
      usualQty: 0,
      weeks: 0,
    })
  })

  const item = (id: string, over: Partial<Wanted> = {}): Wanted => ({
    ingredientId: id,
    haveQty: 2_000,
    onOrderQty: 0,
    keepQty: 1_000,
    shelfLifeDays: null,
    packQty: 5_000,
    priceFils: 1_000,
    days: [{ usualQty: 5_000, extraQty: 2_500, extraGuests: 25, weeks: 4 }],
    ...over,
  })

  it('orders only what is short, in whole packs', () => {
    const plan = planOrder([item('a'), item('enough', { haveQty: 20_000 })], 0)
    // 7 500 to use and 1 000 to keep, 2 000 in stock: 6 500 short, two packs.
    expect(plan.lines.map((l) => [l.of.ingredientId, l.packs])).toEqual([['a', 2_000]])
    expect(plan).toMatchObject({ totalFils: 2_000, shortOfMinimumFils: 0 })
  })

  it('tops up to the minimum order with what keeps, and says how far it falls short otherwise', () => {
    const plan = planOrder([item('fresh', { shelfLifeDays: 2 }), item('dry')], 5_000)
    expect(plan.lines.map((l) => [l.of.ingredientId, l.packs, l.toppedUpPacks])).toEqual([
      ['fresh', 2_000, 0],
      ['dry', 3_000, 1_000],
    ])
    expect(plan.shortOfMinimumFils).toBe(0)
    expect(planOrder([item('fresh', { shelfLifeDays: 2 })], 5_000).shortOfMinimumFils).toBe(3_000)
  })
})

describe('events and seasons', () => {
  const day = { usualQty: 1_000, extraQty: 0, extraGuests: 0, weeks: 4 }
  const wanted = (extra: object) => ({
    ingredientId: 'rice',
    haveQty: 2_000,
    onOrderQty: 0,
    keepQty: 0,
    shelfLifeDays: null,
    packQty: 1_000,
    priceFils: 100,
    days: [
      { ...day, ...extra },
      { ...day, ...extra },
    ],
  })

  it('orders what booked events take on top, and less where a season takes less', () => {
    expect(planOrder([wanted({})], 0).lines).toHaveLength(0)
    expect(planOrder([wanted({ eventQty: 500 })], 0).lines[0]).toMatchObject({
      eventQty: 1_000,
      packs: 1_000,
    })
    expect(planOrder([wanted({ eventQty: 500, seasonQty: -500 })], 0).lines).toHaveLength(0)
  })
})
