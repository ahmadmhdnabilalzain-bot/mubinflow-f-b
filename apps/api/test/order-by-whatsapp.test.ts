import { createHmac } from 'node:crypto'
import { guestsApi, inboxApi, orderingApi, guestOrderingApi as shopApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deliverOutbox } from '../src/modules/inbox/index.ts'
import { testOutbox } from '../src/modules/inbox/infrastructure/providers.ts'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { useTestGateway } from './payments-fixture.ts'

/** A guest writes on WhatsApp: the shop's link, or the same again to confirm. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let account: string
let wamid = 0
let numbers = 0

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const PHONE_ID = () => `900${numbers}`

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  testOutbox.length = 0
  numbers += 1
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'whatsapp', provider: 'test', appSecret: 'meta-app-secret', phoneNumberId: PHONE_ID() },
  })
  const {
    items: [row],
  } = await company.owner.call(inboxApi.accounts, { params: { branchId: company.branchId } })
  account = row?.webhookUrl?.split('/').at(-1) ?? ''
  await company.owner.call(inboxApi.saveSettings, { body: { chatOrdering: true } })
  await company.owner.call(shopApi.saveShop, { body: { enabled: true } })
})

const GUEST = '+971505000001'

async function writes(message: string | { button: string }) {
  const body =
    typeof message === 'string'
      ? { type: 'text', text: { body: message } }
      : { type: 'interactive', interactive: { button_reply: { id: message.button, title: message.button } } }
  const raw = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: PHONE_ID() },
              contacts: [{ wa_id: GUEST.slice(1), profile: { name: 'Omar' } }],
              messages: [
                {
                  from: GUEST.slice(1),
                  id: `wamid.order.${++wamid}`,
                  timestamp: String(Math.floor(t.clock.now().getTime() / 1_000)),
                  ...body,
                },
              ],
            },
          },
        ],
      },
    ],
  })
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/inbox/whatsapp/${account}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': `sha256=${createHmac('sha256', 'meta-app-secret').update(raw).digest('hex')}`,
    },
  })
  expect(response.statusCode).toBe(200)
  await t.drainEvents()
  await deliverOutbox(t.app.services)
  const said = testOutbox.filter((m) => m.to === GUEST).map((m) => m.text)
  testOutbox.length = 0
  return said
}

/** A guest who had two lattes last week. */
async function regular() {
  const { id } = await company.owner.call(guestsApi.create, {
    body: { name: 'Omar', phones: [GUEST], language: 'en', tags: [], avoids: [] },
  })
  const order = await company.owner.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  await company.owner.call(orderingApi.attachGuest, { params: { id: order.id }, body: { guestId: id } })
  const full = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 2_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
      send: true,
    },
  })
  await t.as(company, (ctx) =>
    applyPayment(ctx, full.checks[0]?.id ?? '', {
      paymentId: crypto.randomUUID(),
      method: 'cash',
      amountFils: full.openFils,
      tipFils: 0,
    }),
  )
  await t.drainEvents()
  t.clock.advance({ days: 1 })
  return id
}

const webOrders = async () =>
  (await company.owner.call(orderingApi.board)).orders.filter((o) => o.channel === 'web')
const needsPerson = async () =>
  (await company.owner.call(inboxApi.threads, { query: { show: 'open' } })).items[0]

describe('ordering by WhatsApp', () => {
  it('answers "order" with a shop link that knows the guest', async () => {
    await regular()
    const [reply] = await writes('order')
    const link = /https?:\/\/\S+/.exec(reply ?? '')?.[0] ?? ''
    const url = new URL(link)
    expect(url.pathname).toBe(`/order/${company.branchId}`)
    const key = url.searchParams.get('k') ?? ''
    const start = await t.app.http.inject({
      method: 'POST',
      url: `/api/guest/shop/${company.branchId}/start?key=${key}`,
    })
    const cookie = start.cookies.find((c) => c.name === 'mf_guest')?.value ?? ''
    const state = await t.app.http.inject({
      method: 'GET',
      url: '/api/guest/state',
      headers: { authorization: `Bearer ${cookie}` },
    })
    expect(state.json().known).toMatchObject({ name: 'Omar' })
  })

  it('reads the last order back for "the same again" and places it on a yes', async () => {
    await regular()
    const [offer] = await writes('same again')
    expect(offer).toContain('2× Latte')
    expect(offer).toContain('AED 40.00')
    // Nothing is ordered by asking.
    expect(await webOrders()).toEqual([])
    const [done] = await writes({ button: 'yes' })
    expect(done).toMatch(/Order \d+ is in/)
    expect(await webOrders()).toHaveLength(1)
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    expect(kitchen.tickets.at(-1)?.lines.map((l) => l.name)).toEqual(['Latte'])
  })

  it('orders nothing on a no, and asks to pay first where the shop does', async () => {
    await regular()
    await writes('نفس الطلب')
    const [stopped] = await writes({ button: 'no' })
    expect(stopped).toBe('لم يُرسل أي طلب.')
    await useTestGateway(company)
    await company.owner.call(shopApi.saveShop, { body: { enabled: true, payFirstPickup: true } })
    await writes('same again')
    const [pay] = await writes({ button: 'yes' })
    expect(pay).toContain('/bill/')
    const kitchen = await company.owner.call(orderingApi.kitchen, { query: {} })
    // Last week's ticket is long gone from the screen, and the new one waits for the money.
    expect(kitchen.tickets).toEqual([])
    expect(await webOrders()).toMatchObject([{ payBy: expect.any(String) }])
  })

  it('leaves allergies to staff: in the message, or on the guest’s profile', async () => {
    const id = await regular()
    const [person] = await writes('same again but I have a nut allergy')
    expect(person).toBe('A colleague will reply to you shortly.')
    await company.owner.call(guestsApi.setAllergies, {
      params: { id },
      body: { consent: true, allergies: [{ allergen: 'milk' }] },
    })
    const [also] = await writes('same again')
    expect(also).toBe('A colleague will reply to you shortly.')
    expect(await webOrders()).toEqual([])
    expect(await needsPerson()).toMatchObject({ needsPerson: true })
  })

  it('stays quiet while switched off', async () => {
    await company.owner.call(inboxApi.saveSettings, { body: { chatOrdering: false } })
    await regular()
    expect(await writes('order')).toEqual([])
    expect(await writes('same again')).toEqual([])
  })
})
