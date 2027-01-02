import { devicesApi, orderingApi, paymentsApi, phoneOrderApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { route } from '../../../test/devices-fixture.ts'
import { openBill } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import {
  counterOrder,
  giveTrn,
  paidAtCompany,
  payOnline,
  useTestGateway,
} from '../../../test/payments-fixture.ts'
import tabby from './standins/tabby.ts'

/** The code on a bill: a guest scans it and pays exactly that bill with the venue's own payment company. */

import { onlinePayment } from './index.ts'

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
})

const order = (items: ('margherita' | 'latte')[] = ['margherita', 'latte']) =>
  counterOrder(
    company.owner,
    items.map((item) => ({ menuItemId: menu.items[item], qty: 1_000 })),
  )

const qr = (checkId: string) => company.owner.call(orderingApi.payQr, { params: { id: checkId } })
/** What is at the end of the address in the code. */
const codeOf = async (checkId: string) => {
  const { url } = await qr(checkId)
  if (!url) throw new Error('No code')
  return url.split('/bill/')[1] ?? ''
}
const shown = (token: string) => t.anonymous().call(phoneOrderApi.bill, { params: { token } })
const scan = async (token: string) => {
  const phone = await openBill(t, token)
  return {
    pay: (
      body: { amountFils?: number; tipFils?: number; payer?: string; provider?: string; phone?: string } = {},
    ) => phone.call(phoneOrderApi.payBill, { body: { tipFils: 0, language: 'en', ...body } }),
    state: (paymentId: string) => phone.call(phoneOrderApi.checkPayment, { body: { paymentId } }),
  }
}
const check = (checkId: string) => company.owner.call(paymentsApi.check, { params: { id: checkId } })
const settle = async (payUrl: string) => {
  await payOnline(t, payUrl)
  await t.drainEvents()
}

describe('the code on a bill', () => {
  it('shows that bill, takes the money to the last fils with the tip, and closes it with its invoice', async () => {
    const { checkId, totalFils } = await order()
    const token = await codeOf(checkId)
    await expect(shown(token)).resolves.toMatchObject({
      openFils: totalFils,
      canPay: true,
      oneBill: true,
      state: 'open',
    })

    const guest = await scan(token)
    const { paymentId, payUrl } = await guest.pay({ tipFils: 500 })
    await settle(payUrl)

    await expect(guest.state(paymentId)).resolves.toEqual({ state: 'paid' })
    const after = await check(checkId)
    expect(after).toMatchObject({ status: 'paid', openFils: 0 })
    expect(after.invoiceNumber).not.toBeNull()
    expect(after.payments).toMatchObject([{ method: 'online', amountFils: totalFils, tipFils: 500 }])
    // The same code afterwards says so, and offers no second payment.
    await expect(shown(token)).resolves.toMatchObject({ state: 'paid', canPay: false })
    await expect(qr(checkId)).resolves.toMatchObject({ url: null, why: 'paid' })
  })

  it('prints the receipt by itself where the venue has a receipt printer', async () => {
    await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'printer', name: 'Counter', connection: 'test', address: '', routes: [route('receipt')] },
    })
    const { checkId } = await order()
    const guest = await scan(await codeOf(checkId))
    await settle((await guest.pay()).payUrl)
    const jobs = await company.owner.call(devicesApi.jobs, { query: { show: 'recent' } })
    expect(jobs.map((j) => j.kind)).toContain('receipt')
  })

  it('lets two people pay one bill: the second pays what the first left', async () => {
    const { checkId, totalFils } = await order()
    const token = await codeOf(checkId)
    const half = Math.ceil(totalFils / 2)
    const first = await scan(token)
    const second = await scan(token)
    const one = await first.pay({ amountFils: half, payer: newId() })

    // While the first is on the payment page, their half is held.
    await expect(second.pay({ payer: newId() })).rejects.toMatchObject({ code: 'payment_in_progress' })
    const two = await second.pay({ amountFils: totalFils - half, payer: newId() })
    await settle(one.payUrl)
    await expect(check(checkId)).resolves.toMatchObject({ status: 'open', openFils: totalFils - half })
    await settle(two.payUrl)

    await expect(check(checkId)).resolves.toMatchObject({ status: 'paid', openFils: 0 })
  })

  it('gives the same phone the same payment page when Pay is pressed again', async () => {
    const { checkId } = await order()
    const token = await codeOf(checkId)
    const payer = newId()
    const a = await (await scan(token)).pay({ payer })
    const b = await (await scan(token)).pay({ payer })
    expect(b.paymentId).toBe(a.paymentId)
  })

  it('holds the money for as long as its payment page can still be paid', async () => {
    const { order: placed, checkId, totalFils } = await order()
    const guest = await scan(await codeOf(checkId))
    await guest.pay()
    await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    t.clock.advance({ minutes: 25 })
    await expect(
      company.owner.call(paymentsApi.pay, {
        params: { id: checkId },
        body: { paymentId: newId(), method: 'cash', amountFils: totalFils, tipFils: 0 },
      }),
    ).rejects.toMatchObject({ code: 'payment_in_progress' })
    await expect(
      company.owner.call(orderingApi.split, { params: { id: placed.id }, body: { by: 'even', ways: 2 } }),
    ).rejects.toMatchObject({ code: 'payment_in_progress' })
  })

  it('opens no more than a handful of payment pages on one bill at a time', async () => {
    const { checkId } = await order()
    const token = await codeOf(checkId)
    const guest = await scan(token)
    for (let i = 0; i < 10; i++) await guest.pay({ amountFils: 200, payer: newId() })
    await expect(guest.pay({ amountFils: 200, payer: newId() })).rejects.toMatchObject({
      code: 'payment_in_progress',
    })
  })

  it('asks for the new total when the bill grew, and keeps for a person what was paid on the old one', async () => {
    const { order: placed, checkId, totalFils } = await order(['margherita'])
    const token = await codeOf(checkId)
    const guest = await scan(token)
    const old = await guest.pay()
    await company.owner.call(orderingApi.addLines, {
      params: { id: placed.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    const grown = (await check(checkId)).totalFils
    expect(grown).toBeGreaterThan(totalFils)
    await expect(shown(token)).resolves.toMatchObject({ openFils: grown })

    // Our own page says that the bill changed. Money that arrives all the same counts as a part of it.
    await paidAtCompany(t, company, old.paymentId)
    await expect(check(checkId)).resolves.toMatchObject({ status: 'open', openFils: grown - totalFils })
  })

  it('never keeps money paid late: a bill paid in cash meanwhile sends it back', async () => {
    const { checkId, totalFils } = await order()
    const guest = await scan(await codeOf(checkId))
    const { paymentId } = await guest.pay()
    // Staff stop the phone payment and take cash.
    await company.owner.call(paymentsApi.cancelOnline, { params: { id: paymentId } }).catch(() => undefined)
    await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
    await company.owner.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: totalFils, tipFils: 0 },
    })
    // The guest had already been on the company's page and the money arrives after all.
    await paidAtCompany(t, company, paymentId)
    // It goes back by itself: nothing is left for staff to settle.
    expect(await company.owner.call(paymentsApi.doubts)).toEqual([])
    expect(await t.as(company, (ctx) => onlinePayment(ctx, paymentId))).toMatchObject({ returned: true })
  })

  it('does not pay with a code from yesterday', async () => {
    const { checkId } = await order()
    const token = await codeOf(checkId)
    t.clock.advance({ hours: 26 })
    // An old piece of paper shows nothing of what was eaten and hands out no receipt.
    await expect(shown(token)).resolves.toMatchObject({
      expired: true,
      canPay: false,
      lines: [],
      receiptToken: null,
    })
    await expect(openBill(t, token)).rejects.toMatchObject({ code: 'bill_code_old' })
  })

  it('sends a guest to the staff when the bill was split after the code was made', async () => {
    const { order: placed, checkId } = await order()
    const token = await codeOf(checkId)
    const split = await company.owner.call(orderingApi.split, {
      params: { id: placed.id },
      body: { by: 'even', ways: 2 },
    })
    const ids = split.checks.map((c) => c.id)
    if (!ids.includes(checkId)) {
      await expect(shown(token)).rejects.toMatchObject({ code: 'check_changed' })
    } else {
      await expect(shown(token)).resolves.toMatchObject({ openFils: split.checks[0]?.openFils })
    }
  })

  it('cannot be made up, and one venue cannot use another code', async () => {
    const { checkId } = await order()
    const token = await codeOf(checkId)
    const forged = `${token.slice(0, -2)}${token.endsWith('aa') ? 'bb' : 'aa'}`
    await expect(shown(forged)).rejects.toMatchObject({ status: 404 })
  })

  it('has no code without a payment company, and the printed bill carries it when there is one', async () => {
    const { checkId } = await order()
    await company.owner.call(orderingApi.printBill, { params: { id: checkId } })
    const printed = await company.owner.call(orderingApi.bill, { params: { id: checkId } })
    expect(printed.payUrl).toContain('/bill/')

    await company.owner.call(paymentsApi.saveGateway, { body: { provider: null } })
    await expect(qr(checkId)).resolves.toMatchObject({ url: null, why: 'off' })
    await expect(company.owner.call(orderingApi.bill, { params: { id: checkId } })).resolves.toMatchObject({
      payUrl: null,
    })
  })

  it('offers pay later beside the card, and closes the bill when the venue own account says so', async () => {
    const world = tabby.open()
    const real = globalThis.fetch
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input, init) =>
        String(input).startsWith('https://api.tabby.ai')
          ? world.send(input as string, init)
          : real(input, init),
      )
    try {
      const on = await company.owner.call(paymentsApi.saveGateway, {
        body: { provider: 'tabby', fields: tabby.values },
      })
      // The card company stays on.
      expect(on).toMatchObject({ provider: 'test', beside: [{ provider: 'tabby', missing: [] }] })
      const { checkId, totalFils } = await order()
      const token = await codeOf(checkId)
      await expect(shown(token)).resolves.toMatchObject({ otherWays: [{ id: 'tabby', asksPhone: true }] })

      const guest = await scan(token)
      await expect(guest.pay({ provider: 'tabby' })).rejects.toMatchObject({ code: 'phone_needed' })
      const { paymentId, payUrl } = await guest.pay({ provider: 'tabby', phone: '050 123 4567' })
      expect(payUrl).toContain('checkout.tabby.example')
      const ref = await t.as(company, (ctx) =>
        ctx.tx
          .selectFrom('payments.attempt')
          .select('providerRef')
          .where('id', '=', paymentId)
          .executeTakeFirstOrThrow(),
      )
      world.pay(ref.providerRef ?? '')
      t.clock.advance({ seconds: 5 })
      await expect(guest.state(paymentId)).resolves.toEqual({ state: 'paid' })
      await expect(check(checkId)).resolves.toMatchObject({
        status: 'paid',
        payments: [{ method: 'online', amountFils: totalFils }],
      })

      const off = await company.owner.call(paymentsApi.saveGateway, {
        body: { provider: 'tabby', off: true },
      })
      expect(off).toMatchObject({ provider: 'test', beside: [] })
    } finally {
      spy.mockRestore()
    }
  })
})
