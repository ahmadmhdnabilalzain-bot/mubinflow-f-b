import { describe, expect, it } from 'vitest'
import { applyPromotions, type Promotion, type PromotionLine } from './promotions.ts'

const line = (id: string, menuItemId: string, count: number, each: number): PromotionLine => ({
  id,
  menuItemId,
  qty: count * 1_000,
  grossFils: count * each,
  onFor: () => true,
})
const promotion = (over: Partial<Promotion>): Promotion => ({
  id: 'p',
  kind: 'buy_get',
  buyItemIds: ['pizza'],
  buyQty: 1,
  getItemIds: ['pizza'],
  getQty: 1,
  percentOff: 10_000,
  amountOff: null,
  code: null,
  stackable: false,
  priority: 0,
  timesLeft: null,
  ...over,
})
const off = (lines: PromotionLine[], promotions: Promotion[], codes: string[] = []) =>
  Object.fromEntries(
    [...applyPromotions(lines, promotions, codes).lines].map(([id, x]) => [id, x.amountFils]),
  )

describe('offers that depend on the order', () => {
  it('gives the cheapest of every pair free', () => {
    const lines = [line('a', 'pizza', 2, 5_000), line('b', 'pizza', 2, 4_000)]
    expect(off(lines, [promotion({})])).toEqual({ b: 8_000 })
    expect(off([line('a', 'pizza', 1, 5_000)], [promotion({})])).toEqual({})
    expect(off([line('a', 'pizza', 3, 5_000)], [promotion({})])).toEqual({ a: 5_000 })
  })

  it('includes the drinks of a package per head, up to its number', () => {
    const brunch = promotion({
      kind: 'package',
      buyItemIds: ['brunch'],
      getItemIds: ['juice', 'coffee'],
      getQty: 3,
    })
    const lines = [
      line('h', 'brunch', 2, 19_900),
      line('j', 'juice', 5, 2_000),
      line('c', 'coffee', 2, 1_500),
    ]
    // Two heads carry six drinks: the five juices and one coffee, whichever are cheapest first.
    expect(off(lines, [brunch])).toEqual({ j: 8_000, c: 3_000 })
  })

  it('stops at its cap', () => {
    expect(off([line('a', 'pizza', 6, 5_000)], [promotion({ timesLeft: 2 })])).toEqual({ a: 10_000 })
    expect(off([line('a', 'pizza', 6, 5_000)], [promotion({ timesLeft: 0 })])).toEqual({})
  })

  it('takes a coupon only with its code, and stacks it only where both allow that', () => {
    const coupon = (stackable: boolean) =>
      promotion({
        id: 'c',
        kind: 'coupon',
        buyItemIds: [],
        getItemIds: [],
        percentOff: 1_000,
        code: 'SAVE10',
        stackable,
      })
    const lines = [line('a', 'pizza', 2, 5_000), line('d', 'juice', 1, 2_000)]
    expect(off(lines, [coupon(false)])).toEqual({})
    expect(off(lines, [coupon(false)], ['save10'])).toEqual({ a: 1_000, d: 200 })
    // Buy one get one takes the pizzas, so the coupon only finds the juice.
    expect(off(lines, [promotion({}), coupon(false)], ['SAVE10'])).toEqual({ a: 5_000, d: 200 })
    expect(off(lines, [promotion({ stackable: true }), coupon(true)], ['SAVE10'])).toEqual({
      a: 5_500,
      d: 200,
    })
    expect(off(lines, [promotion({}), coupon(true)], ['SAVE10'])).toEqual({ a: 5_000, d: 200 })
  })

  it('takes an amount off once, never below nothing', () => {
    const amount = promotion({ kind: 'coupon', buyItemIds: [], getItemIds: [], amountOff: 2_500, code: 'X' })
    expect(off([line('d', 'juice', 1, 2_000), line('e', 'juice', 1, 2_000)], [amount], ['X'])).toEqual({
      d: 2_000,
      e: 500,
    })
  })

  it('leaves weighed dishes alone', () => {
    const weighed = { ...line('s', 'pizza', 1, 9_000), qty: 350 }
    expect(off([weighed, line('a', 'pizza', 1, 5_000)], [promotion({})])).toEqual({})
  })
})
