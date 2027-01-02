import { devicesApi, orderingApi, paymentsApi, phoneOrderApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openBill } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** The deposit taken for an order is taken off first, and the order never closes with it unanswered. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  await useTestGateway(company)
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
})

const HELD = 1_000

const ordered = async (held = HELD) => {
  const opened = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'phone', customerName: 'Hessa' },
  })
  const order = await company.owner.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: true },
  })
  const depositId = newId()
  await company.owner.call(orderingApi.takeOrderDeposit, {
    params: { id: order.id },
    body: { paymentId: depositId, method: 'card', amountFils: held },
  })
  const checkId = order.checks[0]?.id ?? ''
  return { orderId: order.id, checkId, depositId, totalFils: order.totals.totalFils }
}
const check = (checkId: string) => company.owner.call(paymentsApi.check, { params: { id: checkId } })
const pay = (checkId: string, method: 'cash' | 'card', amountFils: number) =>
  company.owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: {
      paymentId: newId(),
      method,
      amountFils,
      ...(method === 'cash' ? { tenderedFils: amountFils } : {}),
    },
  })
const taken = async (checkId: string) =>
  (await check(checkId)).payments.map((p) => [p.method, p.amountFils]).sort()
const answer = (orderId: string, useOnBill: boolean, choice: 'keep' | 'give_back') =>
  company.owner.call(paymentsApi.answerDeposit, {
    params: { id: orderId },
    body: { useOnBill, choice, reason: 'Asked the guest' },
  })
const cancel = (orderId: string, deposit?: 'keep' | 'give_back') =>
  company.owner.call(orderingApi.cancelOrder, {
    params: { id: orderId },
    body: { reason: 'Changed their mind', made: false, ...(deposit ? { deposit } : {}) },
  })

describe("an order's own deposit", () => {
  it('comes off before cash, and the full price is refused', async () => {
    const { checkId, totalFils } = await ordered()
    expect(await check(checkId)).toMatchObject({ heldFils: HELD, cashDueFils: totalFils - HELD })
    await expect(pay(checkId, 'cash', totalFils)).rejects.toMatchObject({ code: 'overpayment' })
    // The refusal takes nothing, the deposit included.
    expect(await taken(checkId)).toEqual([])

    await pay(checkId, 'cash', totalFils - HELD)
    expect(await taken(checkId)).toEqual(
      [
        ['cash', totalFils - HELD],
        ['deposit', HELD],
      ].sort(),
    )
    expect((await check(checkId)).status).toBe('paid')
  })

  it('comes off before the card machine is asked for money', async () => {
    const { checkId, totalFils } = await ordered()
    const paymentId = newId()
    await company.owner.call(paymentsApi.startCard, {
      params: { id: checkId },
      body: { paymentId, amountFils: totalFils - HELD },
    })
    expect(await check(checkId)).toMatchObject({ openFils: totalFils - HELD, heldFils: 0 })
    expect(await taken(checkId)).toEqual([['deposit', HELD]])
  })

  it('is not asked of a guest who pays the bill on their own phone', async () => {
    const { checkId, totalFils } = await ordered()
    const { url } = await company.owner.call(orderingApi.payQr, { params: { id: checkId } })
    const token = url?.split('/bill/')[1] ?? ''
    await expect(t.anonymous().call(phoneOrderApi.bill, { params: { token } })).resolves.toMatchObject({
      openFils: totalFils - HELD,
      state: 'open',
    })
    const phone = await openBill(t, token)
    const { payUrl } = await phone.call(phoneOrderApi.payBill, { body: { tipFils: 0, language: 'en' } })
    await payOnline(t, payUrl)
    await t.drainEvents()
    expect(await taken(checkId)).toEqual(
      [
        ['deposit', HELD],
        ['online', totalFils - HELD],
      ].sort(),
    )
  })

  it('is left alone once set aside, and one to give back is on the till', async () => {
    const { orderId, checkId, depositId, totalFils } = await ordered()
    await answer(orderId, false, 'give_back')
    const view = await check(checkId)
    expect(view.heldFils).toBe(0)
    expect(view.deposits.find((d) => d.id === depositId)).toMatchObject({ own: true, setAside: 'give_back' })
    await pay(checkId, 'cash', totalFils)
    expect(await taken(checkId)).toEqual([['cash', totalFils]])
    const list = await company.owner.call(paymentsApi.deposits)
    expect(list.find((d) => d.id === depositId)).toMatchObject({
      leftFils: HELD,
      toReturn: true,
      returnAsked: true,
    })
  })

  it('that is larger than the bill closes nothing until the rest is answered for', async () => {
    const { orderId, checkId, depositId, totalFils } = await ordered(9_000)
    const use = () =>
      company.owner.call(paymentsApi.pay, {
        params: { id: checkId },
        body: { paymentId: newId(), method: 'deposit', depositId, amountFils: totalFils },
      })
    await expect(use()).rejects.toMatchObject({ code: 'deposit_unanswered' })
    expect(await taken(checkId)).toEqual([])
    await answer(orderId, true, 'keep')
    await use()
    expect((await check(checkId)).status).toBe('paid')
    const list = await company.owner.call(paymentsApi.deposits)
    expect(list.find((d) => d.id === depositId)).toMatchObject({
      leftFils: 9_000 - totalFils,
      toReturn: false,
    })
  })

  it('has to be answered for when the order is called off', async () => {
    const { orderId, depositId } = await ordered()
    const view = await company.owner.call(orderingApi.order, { params: { id: orderId } })
    expect(view.depositUnansweredFils).toBe(HELD)
    await expect(cancel(orderId)).rejects.toMatchObject({ code: 'deposit_unanswered' })
    await cancel(orderId, 'keep')
    const list = await company.owner.call(paymentsApi.deposits)
    expect(list.find((d) => d.id === depositId)).toMatchObject({ leftFils: HELD, toReturn: false })
  })

  it('has to be answered for before everything moves to another order', async () => {
    const from = await ordered()
    const to = await ordered()
    const all = await company.owner.call(orderingApi.order, { params: { id: from.orderId } })
    const move = () =>
      company.owner.call(orderingApi.moveLines, {
        params: { id: from.orderId },
        body: { lineIds: all.lines.map((l) => l.id), toOrderId: to.orderId },
      })
    await expect(move()).rejects.toMatchObject({ code: 'deposit_unanswered' })
    await answer(from.orderId, false, 'keep')
    await expect(move()).resolves.toBeDefined()
  })
})
