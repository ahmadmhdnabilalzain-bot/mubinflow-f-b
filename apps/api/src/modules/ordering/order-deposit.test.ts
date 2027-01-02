import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

/** A deposit taken for one order, such as a cake for Saturday (7.1.11). */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
})
afterAll(() => t.close())

const preOrder = async () => {
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'phone', customerName: 'Hessa', dueAt: '2027-03-06T17:00:00+04:00' },
  })
  return company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
  })
}
const take = (orderId: string, paymentId = newId()) =>
  company.owner.call(orderingApi.takeOrderDeposit, {
    params: { id: orderId },
    body: { paymentId, method: 'card', amountFils: 1_000 },
  })

describe('a deposit on an order', () => {
  it('is shown on the order and offered first when its bill is paid', async () => {
    const order = await preOrder()
    const paymentId = newId()
    const held = await take(order.id, paymentId)
    expect(held.depositFils).toBe(1_000)
    // Sent twice after a lost answer, it is taken once.
    expect((await take(order.id, paymentId)).depositFils).toBe(1_000)

    const checkId = order.checks[0]?.id ?? ''
    const pay = await company.owner.call(paymentsApi.check, { params: { id: checkId } })
    expect(pay.deposits[0]).toMatchObject({ id: paymentId, matches: true, leftFils: 1_000 })
    await company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: newId(), method: 'deposit', depositId: paymentId, amountFils: 1_000 },
    })
    const after = await company.owner.call(orderingApi.order, { params: { id: order.id } })
    expect(after.depositFils).toBe(0)
  })

  it('belongs to its own order only', async () => {
    const mine = await preOrder()
    const other = await preOrder()
    const paymentId = newId()
    await take(mine.id, paymentId)
    const pay = await company.owner.call(paymentsApi.check, { params: { id: other.checks[0]?.id ?? '' } })
    expect(pay.deposits.find((d) => d.id === paymentId)?.matches).toBe(false)
    expect((await company.owner.call(orderingApi.order, { params: { id: other.id } })).depositFils).toBe(0)
  })

  it('is not taken from a practice order', async () => {
    const trainee = await t.person(company, 'manager', { name: 'Trainee' })
    await trainee.call(orderingApi.startPractice, { body: {} })
    const order = await trainee.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    await expect(
      trainee.call(orderingApi.takeOrderDeposit, {
        params: { id: order.id },
        body: { paymentId: newId(), method: 'card', amountFils: 500 },
      }),
    ).rejects.toMatchObject({ code: 'practice_no_money' })
  })
})
