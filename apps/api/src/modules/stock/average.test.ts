import { stockApi as api, type EventPayload } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { stockWorth } from './index.ts'

/**
 * The moving weighted average when a bill is worked out before the delivery it covers has arrived, as happens when a
 * venue's rows reach the cloud. The same three purchases must give the same average in any order of arrival:
 * 10 kg at AED 10, then 10 kg at AED 20, then 10 kg at AED 30.
 */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const KG = 1_000_000
const supplierId = newId()

async function world() {
  const company = await t.company()
  await company.owner.call(api.saveCosting, {
    body: { method: { kind: 'weighted_average' }, targetCostBp: 3_000, alertRiseBp: 500 },
  })
  const rice = newId()
  await company.owner.call(api.saveIngredient, {
    params: { id: rice },
    body: { name: 'Rice', category: 'dry', baseUnit: 'g' },
  })
  return { company, rice }
}
type World = Awaited<ReturnType<typeof world>>

const purchase = (aedPerKg: number, qty = 10 * KG) => ({
  receiptId: newId(),
  billId: newId(),
  qty,
  fils: aedPerKg * 100 * (qty / KG),
})
type Purchase = ReturnType<typeof purchase>

async function emit<N extends 'purchasing.goods_received' | 'purchasing.bill_posted'>(
  company: TestCompany,
  name: N,
  payload: EventPayload<N>,
) {
  await t.as(company, (ctx) => ctx.emit(name, payload))
  await t.drainEvents()
}

const delivery = (w: World, p: Purchase, arrived = p.qty) =>
  emit(w.company, 'purchasing.goods_received', {
    receiptId: p.receiptId,
    supplierId,
    receivedOn: '2027-01-01',
    valueFils: p.fils,
    lines: [
      {
        ingredientId: w.rice,
        qty: arrived,
        batchId: null,
        batchCode: null,
        expiresOn: null,
        temperatureTenthC: null,
        valueFils: p.fils,
      },
    ],
  })

const bill = (w: World, p: Purchase) =>
  emit(w.company, 'purchasing.bill_posted', {
    billId: p.billId,
    supplierId,
    supplierName: 'Gulf Foods',
    number: p.billId,
    date: '2027-01-01',
    dueDate: '2027-01-31',
    lines: [
      {
        account: 'stock',
        description: 'rice',
        netFils: p.fils,
        vatFils: 0,
        ingredientId: w.rice,
        qty: p.qty,
        receiptId: p.receiptId,
        receivedFils: p.fils,
      },
    ],
    netFils: p.fils,
    vatFils: 0,
    totalFils: p.fils,
    recoverableVatFils: 0,
  })

/** AED per kilo of the running average. */
const average = async ({ company, rice }: World) =>
  t.as(company, async (ctx) => {
    const row = await ctx.tx
      .selectFrom('stock.average')
      .select('unitCostMicro')
      .where('ingredientId', '=', rice)
      .executeTakeFirst()
    // Micro-AED per gram, which is thousandths of an AED per kilo.
    return row ? row.unitCostMicro / 1_000 : null
  })

describe('the average when bills and deliveries arrive in any order', () => {
  const inOrder = async (steps: (readonly ['delivery' | 'bill', 0 | 1 | 2])[]) => {
    const w = await world()
    const purchases = [purchase(10), purchase(20), purchase(30)] as const
    for (const [kind, i] of steps) await (kind === 'bill' ? bill : delivery)(w, purchases[i])
    return average(w)
  }

  it('is AED 20 when every delivery comes before its bill', async () => {
    expect(
      await inOrder([
        ['delivery', 0],
        ['bill', 0],
        ['delivery', 1],
        ['bill', 1],
        ['delivery', 2],
        ['bill', 2],
      ]),
    ).toBe(20)
  })

  it('is the same when a bill comes first and the next one is worked out before its goods arrive', async () => {
    expect(
      await inOrder([
        ['delivery', 0],
        ['bill', 0],
        ['bill', 1],
        ['delivery', 2],
        ['bill', 2],
        ['delivery', 1],
      ]),
    ).toBe(20)
  })

  it('is the same when every bill comes before its delivery', async () => {
    expect(
      await inOrder([
        ['delivery', 0],
        ['bill', 0],
        ['bill', 1],
        ['bill', 2],
        ['delivery', 1],
        ['delivery', 2],
      ]),
    ).toBe(20)
  })

  it('counts what really arrived when a delivery was short', async () => {
    const w = await world()
    const first = purchase(10)
    const short = purchase(20)
    const third = purchase(30)
    await delivery(w, first)
    await bill(w, first)
    // Billed 10 kg, 5 kg came.
    await delivery(w, short, 5 * KG)
    await bill(w, short)
    // 10 kg at 10 and what was billed at 20.
    expect(await average(w)).toBe(15)
    await delivery(w, third)
    await bill(w, third)
    // 15 kg on the shelves at AED 15, then 10 kg at AED 30.
    expect(await average(w)).toBe(21)
  })
})

describe('a credit that only corrects a price', () => {
  const credit = (w: World, p: Purchase, offFils: number) =>
    t.as(w.company, async (ctx) =>
      ctx.emit('purchasing.supplier_credit_posted', {
        creditId: newId(),
        billId: p.billId,
        supplierId,
        date: '2027-01-02',
        netFils: offFils,
        vatFils: 0,
        totalFils: offFils,
        priceCuts: [{ billLine: 0, ingredientId: w.rice, costFils: offFils }],
      }),
    )
  const worth = (w: World) => t.as(w.company, (ctx) => stockWorth(ctx.inBranch(w.company.branchId)))

  it('takes the money off what the goods cost, in the average and on the shelves', async () => {
    const w = await world()
    // Typed as 100 a kilo, really 10.
    const p = purchase(100)
    await delivery(w, p)
    await bill(w, p)
    await credit(w, p, p.fils * 0.9)
    await t.drainEvents()
    expect(await average(w)).toBe(10)
    expect(await worth(w)).toBe(10_000)
  })

  it('does so whichever way dishes are costed', async () => {
    const w = await world()
    await w.company.owner.call(api.saveCosting, {
      body: { method: { kind: 'last_bill' }, targetCostBp: 3_000, alertRiseBp: 500 },
    })
    const p = purchase(100)
    await delivery(w, p)
    await bill(w, p)
    await credit(w, p, p.fils * 0.9)
    await t.drainEvents()
    expect(await worth(w)).toBe(10_000)
  })
})
