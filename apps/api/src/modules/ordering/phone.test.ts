import {
  guestsApi,
  identityApi,
  orderingApi,
  phoneOrderApi,
  guestOrderingApi as shopApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { openBill } from '../../../test/guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** A caller orders: who they are, where it goes, what it costs, and paying from a link. */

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
  await useTestGateway(company)
  await company.owner.call(shopApi.saveShop, {
    body: {
      leadMinutes: 40,
      zones: [
        { name: 'Marina', nameAr: 'المارينا', feeFils: 1_000, minOrderFils: 0 },
        { name: 'JBR', nameAr: null, feeFils: 1_500, minOrderFils: 0 },
      ],
    },
  })
})

const call = () => company.owner.call(orderingApi.openOrder, { body: { channel: 'phone' } })
const save = (id: string, change: object = {}) =>
  company.owner.call(phoneOrderApi.save, {
    params: { id },
    body: {
      name: 'Noor',
      phone: '050 333 3333',
      kind: 'delivery',
      zone: 'Marina',
      address: 'Tower 3, flat 1204',
      ...change,
    },
  })
const facts = (id: string) => company.owner.call(phoneOrderApi.facts, { params: { id } })
const read = (id: string) => company.owner.call(orderingApi.order, { params: { id } })
const add = (id: string, send = false) =>
  company.owner.call(orderingApi.addLines, {
    params: { id },
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
      send,
    },
  })
const kitchen = async () => (await company.owner.call(orderingApi.kitchen, { query: {} })).tickets
/** The token of the link the caller was sent, read from what the server keeps for the message. */
const billToken = async (id: string) =>
  t.as(company, async (ctx) => {
    const { linkToken } = await import('./application/guest/links.ts')
    return linkToken(ctx, 'bill', id)
  })

describe('an order taken on the phone', () => {
  it('knows the area, adds its fee once and changes it with the area', async () => {
    const order = await call()
    await save(order.id)
    await add(order.id)
    let now = await read(order.id)
    expect(now).toMatchObject({
      channel: 'own_delivery',
      address: 'Marina: Tower 3, flat 1204',
      phone: '+971503333333',
    })
    expect(now.totals.totalFils).toBe(3_000)
    await save(order.id, { zone: 'JBR' })
    now = await read(order.id)
    expect(now.totals.totalFils).toBe(3_500)
    expect(now.lines.filter((l) => l.name.startsWith('Delivery to'))).toHaveLength(1)
    await save(order.id, { kind: 'pickup', zone: null, address: null })
    expect((await read(order.id)).totals.totalFils).toBe(2_000)
    expect(await facts(order.id)).toMatchObject({ leadMinutes: 40, delivery: true, canSendLink: true })
  })

  it('says which other branch brings food where this one does not', async () => {
    const other = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Downtown', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    await company.owner.call(shopApi.saveShop, {
      branchId: other.id,
      body: { delivery: true, zones: [{ name: 'Business Bay', feeFils: 1_000, minOrderFils: 0 }] },
    })
    const order = await call()
    expect((await facts(order.id)).elsewhere).toEqual([
      { branchName: 'Downtown', branchNameAr: null, zones: ['Business Bay'] },
    ])
  })

  it('is a delivery also when the dishes were taken before the address', async () => {
    const order = await call()
    await add(order.id)
    await save(order.id)
    expect(await facts(order.id)).toMatchObject({ kind: 'delivery', zone: 'Marina' })
    expect((await read(order.id)).channel).toBe('own_delivery')
  })

  it('refuses an area that is not one of the shop’s, and a table’s order', async () => {
    const order = await call()
    await expect(save(order.id, { zone: 'Moon' })).rejects.toMatchObject({ code: 'area_needed' })
    await expect(save(order.id, { address: '' })).rejects.toMatchObject({ code: 'address_needed' })
    const counter = await company.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await expect(save(counter.id)).rejects.toMatchObject({ code: 'not_a_phone_order' })
  })

  it('brings the caller back with their address and what they usually have', async () => {
    const first = await call()
    await save(first.id)
    await add(first.id, true)
    const full = await read(first.id)
    await t.as(company, async (ctx) => {
      const { applyPayment } = await import('./index.ts')
      await applyPayment(ctx, full.checks[0]?.id ?? '', {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: full.openFils,
        tipFils: 0,
      })
    })
    const again = await call()
    await save(again.id, { kind: 'pickup', zone: null, address: null })
    expect(await facts(again.id)).toMatchObject({
      addresses: [{ zone: 'Marina', address: 'Tower 3, flat 1204' }],
      usual: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }] },
    })
    const guests = await company.owner.call(guestsApi.list, { query: { q: 'Noor' } })
    expect(guests.items).toHaveLength(1)
  })

  it('is paid from a link, and with the kitchen held nothing is cooked before', async () => {
    const order = await call()
    await save(order.id)
    await add(order.id)
    await company.owner.call(phoneOrderApi.sendPayLink, {
      params: { id: order.id },
      body: { language: 'en', holdKitchen: true },
    })
    await expect(
      company.owner.call(orderingApi.send, { params: { id: order.id }, body: {} }),
    ).rejects.toMatchObject({ code: 'waiting_for_payment' })
    const token = await billToken(order.id)
    const bill = await t.anonymous().call(phoneOrderApi.bill, { params: { token } })
    expect(bill).toMatchObject({ state: 'open', openFils: 3_000, canPay: true })
    expect(bill.payBy).not.toBeNull()
    expect(bill.lines.map((l) => l.name)).toEqual(['Delivery to Marina', 'Latte'])

    const caller = await openBill(t, token)
    const started = await caller.call(phoneOrderApi.payBill, { body: { tipFils: 0, language: 'en' } })
    await payOnline(t, started.payUrl)
    await t.drainEvents()
    expect(await caller.call(phoneOrderApi.checkPayment, { body: { paymentId: started.paymentId } })).toEqual(
      {
        state: 'paid',
      },
    )
    expect((await kitchen()).flatMap((x) => x.lines).map((l) => l.name)).toEqual(['Latte'])
    const paid = await t.anonymous().call(phoneOrderApi.bill, { params: { token } })
    expect(paid).toMatchObject({ state: 'paid', openFils: 0, canPay: false })
    expect(paid.receiptToken).not.toBeNull()
  })

  it('opens nothing for a link that was made up, or a receipt’s token used as a bill', async () => {
    const order = await call()
    const token = await billToken(order.id)
    await expect(
      t.anonymous().call(phoneOrderApi.bill, { params: { token: `${token.slice(0, -2)}xx` } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(t.anonymous().call(shopApi.receipt, { params: { token } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('needs the number and the payment company before a link goes', async () => {
    const order = await call()
    await add(order.id)
    const send = () =>
      company.owner.call(phoneOrderApi.sendPayLink, {
        params: { id: order.id },
        body: { language: 'en', holdKitchen: false },
      })
    await expect(send()).rejects.toMatchObject({ code: 'phone_invalid' })
    await save(order.id)
    await expect(send()).resolves.toEqual({ ok: true })
  })
})
