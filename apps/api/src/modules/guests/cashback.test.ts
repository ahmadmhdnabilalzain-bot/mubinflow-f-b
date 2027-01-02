import {
  CASHBACK_REWARD,
  guestsApi,
  type InvoiceDocument,
  ledgerApi,
  type SaleInput,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { feeProfile, issueInvoice } from '../tax/index.ts'
import { cancelRedemption, loyaltyFor, loyaltyLiability, redeem } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const coffee = crypto.randomUUID()

interface Item {
  id: string
  name: string
  fils: number
  qty?: number
  type?: 'food' | 'drink'
}
const COFFEE: Item = { id: coffee, name: 'Spanish latte', fils: 2_000, type: 'drink' }

function sale(guestId: string | null, items: Item[]): Omit<SaleInput, 'feeProfile'> {
  const total = items.reduce((s, i) => s + i.fils * (i.qty ?? 1), 0)
  return {
    checkId: crypto.randomUUID(),
    orderId: null,
    orderNumber: '1',
    channel: 'counter',
    guestId,
    staffId: null,
    tableName: null,
    covers: 1,
    buyer: null,
    lines: items.map((i) => ({
      lineId: crypto.randomUUID(),
      menuItemId: i.id,
      name: i.name,
      nameAr: null,
      type: i.type ?? 'food',
      qty: (i.qty ?? 1) * 1_000,
      soldBy: 'portion' as const,
      unitPriceFils: i.fils,
      options: [],
      grossFils: i.fils * (i.qty ?? 1),
      discountFils: 0,
      amountFils: i.fils * (i.qty ?? 1),
      vatCategory: 'S' as const,
      chargeable: true,
    })),
    payments: [{ paymentId: crypto.randomUUID(), method: 'cash', amountFils: total, tipFils: 0 }],
  }
}

async function sell(c: TestCompany, guestId: string | null, items: Item[]): Promise<InvoiceDocument> {
  const invoice = await t.as(c, async (ctx) =>
    issueInvoice(ctx, { ...sale(guestId, items), feeProfile: await feeProfile(ctx, { channel: 'counter' }) }),
  )
  await t.drainEvents()
  return invoice
}

describe('cashback', () => {
  it('earns a share of what is paid, is spent as money off, and stays in the books', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const c = await t.company()
    await c.owner.call(guestsApi.saveLoyaltySettings, {
      body: {
        pointsPerAed: 0,
        pointValueFils: 5,
        expiryMonths: 12,
        birthdayPoints: 0,
        tiers: [],
        cashbackBp: 500,
      },
    })
    const guest = await c.owner.call(guestsApi.create, { body: { name: 'Omar', phones: ['0504440001'] } })
    await sell(c, guest.id, [{ ...COFFEE, fils: 10_000 }])
    const state = () => t.as(c, (ctx) => loyaltyFor(ctx, guest.id))
    expect(await state()).toMatchObject({
      cashbackFils: 500,
      rewards: [{ rewardId: CASHBACK_REWARD, gives: 'amount', amountFils: 500, available: true }],
    })

    // On a smaller bill only what the bill needs is taken.
    const checkId = crypto.randomUUID()
    const spent = await t.as(c, (ctx) =>
      redeem(ctx, { guestId: guest.id, rewardId: CASHBACK_REWARD, checkId, upToFils: 300 }),
    )
    expect(spent.amountFils).toBe(300)
    expect((await state()).cashbackFils).toBe(200)
    await t.as(c, (ctx) => cancelRedemption(ctx, { checkId }))
    expect((await state()).cashbackFils).toBe(500)

    await t.drainEvents()
    expect((await t.as(c, (ctx) => loyaltyLiability(ctx))).totalFils).toBe(500)
    const { trialBalance } = await c.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-12-31' },
    })
    const owed = trialBalance.find((a) => a.name === 'Loyalty points not yet used')
    expect((owed?.creditFils ?? 0) - (owed?.debitFils ?? 0)).toBe(500)
  })
})
