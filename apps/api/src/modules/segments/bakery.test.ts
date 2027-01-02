import { bakeryApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['bakery'] })
  menu = await seedMenu(t, co)
  await giveTrn(co)
})
afterAll(() => t.close())

const pay = async (checkId: string, extra: { depositId?: string } = {}) => {
  const view = await co.owner.call(paymentsApi.check, { params: { id: checkId } })
  if (extra.depositId) {
    const left = view.deposits.find((d) => d.id === extra.depositId)?.leftFils ?? 0
    await co.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: id(), method: 'deposit', depositId: extra.depositId, amountFils: left },
    })
  }
  const due = (await co.owner.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
  return co.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method: 'cash', amountFils: due },
  })
}

describe('an order for a later day', () => {
  it('takes a deposit, lists what to make and collects it down to the books', async () => {
    await co.owner.call(paymentsApi.openShift, { body: { drawer: 'Till', floatFils: 0 } })
    const cakeId = id()
    const paymentId = id()
    const input = {
      dueDay: '2027-01-03',
      name: 'Mariam',
      phone: '0501234567',
      lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }],
      designNote: 'Happy birthday in gold',
      deposit: { paymentId, method: 'cash' as const, amountFils: 3_000 },
    }
    const taken = await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body: input })
    expect(taken).toMatchObject({ number: 1, depositFils: 3_000, estimateFils: 9_000, status: 'ordered' })
    // Sent again after a lost answer: one order, one deposit.
    await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body: input })
    await expect(
      co.owner.call(bakeryApi.takeOrder, {
        params: { id: cakeId },
        body: { ...input, deposit: { ...input.deposit, paymentId: id() } },
      }),
    ).rejects.toMatchObject({ code: 'deposit_taken' })
    const list = await co.owner.call(bakeryApi.production, { query: { day: '2027-01-03' } })
    expect(list).toMatchObject([{ qty: 2_000, notes: [{ orderNumber: 1, note: 'Happy birthday in gold' }] }])
    await co.owner.call(bakeryApi.setStatus, { params: { id: cakeId }, body: { status: 'ready' } })
    t.clock.set('2027-01-03T09:00:00Z')
    const { checkId } = await co.owner.call(bakeryApi.collect, { params: { id: cakeId } })
    expect((await co.owner.call(bakeryApi.collect, { params: { id: cakeId } })).checkId).toBe(checkId)
    await pay(checkId, { depositId: paymentId })
    await t.drainEvents()
    const [done] = await co.owner.call(bakeryApi.orders, { query: { which: 'past' } })
    expect(done?.status).toBe('collected')
    const b = await books(co, '2027-01-03')
    expect(b['Deposits held for guests'] ?? 0).toBe(0)
    expect(Object.values(b).reduce((s, x) => s + x, 0)).toBe(0)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('refuses a day that is over and a change after it is made', async () => {
    const line = [{ menuItemId: menu.items.latte, qty: 1_000 }]
    await expect(
      co.owner.call(bakeryApi.takeOrder, {
        params: { id: id() },
        body: { dueDay: '2026-12-30', name: 'A', lines: line },
      }),
    ).rejects.toMatchObject({ code: 'day_past' })
    const cakeId = id()
    const body = { dueDay: '2027-01-05', name: 'B', lines: line }
    await co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body })
    await co.owner.call(bakeryApi.setStatus, { params: { id: cakeId }, body: { status: 'cancelled' } })
    await expect(co.owner.call(bakeryApi.takeOrder, { params: { id: cakeId }, body })).rejects.toMatchObject({
      code: 'order_made',
    })
    await expect(co.owner.call(bakeryApi.collect, { params: { id: cakeId } })).rejects.toMatchObject({
      code: 'order_made',
    })
  })
})

describe('the counter', () => {
  it('sells by weight, typed or from the scale', async () => {
    expect((await co.owner.call(bakeryApi.scale)).grams).toBeNull()
    await co.owner.call(bakeryApi.saveScale, { body: { kind: 'test' } })
    const grams = (await co.owner.call(bakeryApi.scale)).grams as number
    const { checkId } = await co.owner.call(bakeryApi.weighAndSell, {
      body: { lines: [{ menuItemId: menu.items.steak, qty: grams * 1_000 }] },
    })
    // A quarter of a kilo at AED 320.
    expect((await co.owner.call(paymentsApi.check, { params: { id: checkId } })).totalFils).toBe(8_000)
  })

  it('lowers the price from the set hour, and goes back when switched off', async () => {
    const price = async () => {
      const { checkId } = await co.owner.call(bakeryApi.weighAndSell, {
        body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
      })
      return (await co.owner.call(paymentsApi.check, { params: { id: checkId } })).totalFils
    }
    const markdown = { on: true, from: '20:00', percent: 25, itemIds: [menu.items.latte] }
    await co.owner.call(bakeryApi.saveMarkdown, { body: markdown })
    t.clock.set('2027-01-01T15:00:00Z') // 19:00
    expect(await price()).toBe(2_000)
    t.clock.set('2027-01-01T16:30:00Z') // 20:30
    expect(await price()).toBe(1_500)
    await co.owner.call(bakeryApi.saveMarkdown, { body: { ...markdown, on: false } })
    expect(await price()).toBe(2_000)
    t.clock.set('2027-01-01T08:00:00Z')
  })

  it('is for bakeries only', async () => {
    const other = await t.company()
    await expect(other.owner.call(bakeryApi.orders, { query: {} })).rejects.toMatchObject({
      code: 'pack_off',
    })
  })
})
