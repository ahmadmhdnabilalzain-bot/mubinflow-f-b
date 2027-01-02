import { purchasingApi as api, identityApi, inboxApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { failNextTestEmail, testMail } from '../../platform/mail/sender.ts'
import { deliverOutbox } from '../inbox/index.ts'
import { testOutbox } from '../inbox/infrastructure/providers.ts'
import { deliverOrderEmails } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

let company: TestCompany
let supplier: string
let orderId: string

beforeEach(async () => {
  testMail.length = 0
  testOutbox.length = 0
  company = await t.company()
  supplier = newId()
  await company.owner.call(api.saveSupplier, {
    params: { id: supplier },
    body: { name: 'Gulf Foods', email: 'orders@gulf.example.com', phone: '050 123 4567' },
  })
  const rice = newId()
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: rice },
    body: { name: 'Rice', category: 'dry', baseUnit: 'g' },
  })
  const order = await company.owner.call(api.createOrder, {
    body: {
      supplierId: supplier,
      lines: [
        { ingredientId: rice, packName: 'Bag 5 kg', packQty: 5_000_000, packs: 2_000, priceFils: 2_500 },
      ],
    },
  })
  orderId = order.id
})

const useEmail = () =>
  company.owner.call(api.saveSending, {
    body: { provider: 'test', fromAddress: 'shop@palm.example.com', fromName: 'Palm Kitchen' },
  })
const send = (channel: 'email' | 'whatsapp') =>
  company.owner.call(api.sendOrder, { params: { id: orderId }, body: { channel } })
const order = async () => await company.owner.call(api.order, { params: { id: orderId } })
const tokenIn = (text: string) => /supplier-order\/([\w.-]+)/.exec(text)?.[1] ?? expect.fail('no link')

describe('sending an order by email', () => {
  it('sends once for two taps, and shows when the supplier opens and confirms it', async () => {
    await expect(send('email')).rejects.toMatchObject({ code: 'send_not_connected' })
    await useEmail()
    expect(await company.owner.call(api.channels)).toEqual({ email: true, whatsapp: false, reader: false })
    await send('email')
    const queued = await send('email')
    expect(queued).toMatchObject({ status: 'sent', sends: [{ status: 'queued', channel: 'email' }] })
    expect(queued.sends).toHaveLength(1)
    await deliverOrderEmails(t.app.services)
    await deliverOrderEmails(t.app.services)
    expect(testMail).toHaveLength(1)
    expect(testMail[0]).toMatchObject({
      to: 'orders@gulf.example.com',
      from: 'shop@palm.example.com',
      subject: expect.stringContaining('Order 1 from Company'),
    })
    expect(testMail[0]?.text).toContain('- 2 x Bag 5 kg: Rice')
    expect((await order()).sends).toMatchObject([{ status: 'sent', openedAt: null, confirmedAt: null }])

    const token = tokenIn(testMail[0]?.text ?? '')
    const guest = t.anonymous()
    const page = await guest.call(api.supplierOrder, { params: { token } })
    expect(page).toMatchObject({ number: 1, supplierName: 'Gulf Foods', confirmedAt: null, cancelled: false })
    expect((await order()).sends[0]?.openedAt).not.toBeNull()
    await guest.call(api.confirmOrder, { params: { token } })
    await guest.call(api.confirmOrder, { params: { token } })
    expect((await order()).sends[0]?.confirmedAt).not.toBeNull()
    const told = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(told.items.filter((n) => n.kind === 'purchasing.order_confirmed')).toHaveLength(1)

    // A wrong secret shows nothing.
    const [sendId] = token.split('.')
    await expect(
      guest.call(api.supplierOrder, { params: { token: `${sendId}.nonsense` } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('says why an email did not leave, and can be sent again', async () => {
    await useEmail()
    failNextTestEmail('550')
    await send('email')
    await deliverOrderEmails(t.app.services)
    expect((await order()).sends).toMatchObject([{ status: 'failed', problem: 'provider:550' }])
    t.clock.advance({ seconds: 5 })
    await send('email')
    await deliverOrderEmails(t.app.services)
    expect((await order()).sends.map((s) => s.status)).toEqual(['sent', 'failed'])
  })

  it('needs an address, an approved order, and the right to order', async () => {
    await useEmail()
    await company.owner.call(api.saveSupplier, { params: { id: supplier }, body: { name: 'Gulf Foods' } })
    await expect(send('email')).rejects.toMatchObject({ code: 'supplier_no_email' })
    const cook = await t.person(company, 'kitchen')
    await expect(
      cook.call(api.sendOrder, { params: { id: orderId }, body: { channel: 'email' } }),
    ).rejects.toMatchObject({ status: 403 })
    await company.owner.call(api.moveOrder, { params: { id: orderId }, body: { action: 'cancel' } })
    await expect(send('email')).rejects.toMatchObject({ code: 'send_state' })
  })

  it('keeps the email account away from those who may not change it', async () => {
    await useEmail()
    const keeper = await t.person(company, 'store_keeper')
    await expect(keeper.call(api.sending)).rejects.toMatchObject({ status: 403 })
    const state = await company.owner.call(api.saveSending, {
      body: { provider: 'http', url: 'https://mail.example.com/send', token: 'secret-token' },
    })
    expect(state).toMatchObject({ hasToken: true })
    expect(JSON.stringify(state)).not.toContain('secret-token')
    await expect(
      company.owner.call(api.saveSending, { body: { provider: 'http', url: 'http://10.0.0.1/send' } }),
    ).rejects.toMatchObject({ code: 'address_refused' })
  })
})

/** Everything the database holds about the sends and the messages, as text. */
const stored = () =>
  t.as(company, async (ctx) =>
    JSON.stringify([
      await ctx.tx.selectFrom('purchasing.orderSend').selectAll().execute(),
      await ctx.tx.selectFrom('inbox.message').selectAll().execute(),
    ]),
  )
const keyIn = (text: string) => tokenIn(text).split('.')[1] ?? expect.fail('no key')

describe('the secret in the link', () => {
  it('is nowhere readable in the database, before or after an email leaves', async () => {
    await useEmail()
    await send('email')
    const before = await stored()
    await deliverOrderEmails(t.app.services)
    const key = keyIn(testMail[0]?.text ?? '')
    expect(before).not.toContain(key)
    expect(await stored()).not.toContain(key)
    await t.anonymous().call(api.supplierOrder, { params: { token: tokenIn(testMail[0]?.text ?? '') } })
  })

  it('is not in the inbox either, and still reaches the supplier by WhatsApp', async () => {
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'whatsapp', provider: 'test' },
    })
    await company.owner.call(api.saveSending, {
      body: { provider: 'test', whatsappTemplate: 'supplier_order' },
    })
    await send('whatsapp')
    await deliverOutbox(t.app.services)
    const link = testOutbox[0]?.template?.values[3] ?? ''
    expect(await stored()).not.toContain(keyIn(link))
    await t.anonymous().call(api.supplierOrder, { params: { token: tokenIn(link) } })
    // A message that holds a secret is not sent again from the inbox: sending the order again makes a new one.
    const [thread] = (await company.owner.call(inboxApi.threads, { query: { show: 'all' } })).items
    const conversation = await company.owner.call(inboxApi.thread, { params: { id: thread?.id ?? '' } })
    expect(conversation.messages[0]?.body).toContain('/supplier-order/…')
  })
})

describe('sending an order by WhatsApp', () => {
  it('goes through the inbox and takes its delivery state from there', async () => {
    await company.owner.call(inboxApi.saveAccount, {
      params: { branchId: company.branchId },
      body: { channel: 'whatsapp', provider: 'test' },
    })
    // Written down, but WhatsApp only lets a business write first with an approved text.
    await send('whatsapp')
    await deliverOutbox(t.app.services)
    expect((await order()).sends).toMatchObject([{ status: 'failed', problem: 'window_closed' }])

    await company.owner.call(api.saveSending, {
      body: { provider: 'test', whatsappTemplate: 'supplier_order' },
    })
    t.clock.advance({ seconds: 5 })
    await send('whatsapp')
    await deliverOutbox(t.app.services)
    expect(testOutbox).toMatchObject([
      {
        to: '+971501234567',
        template: {
          name: 'supplier_order',
          values: ['Gulf Foods', '1', expect.any(String), expect.any(String)],
        },
      },
    ])
    expect((await order()).sends[0]).toMatchObject({ status: 'sent', recipient: '+971501234567' })
    const inbox = await company.owner.call(inboxApi.threads, { query: { show: 'all' } })
    expect(inbox.items).toMatchObject([{ name: 'Gulf Foods' }])
  })
})

describe('choosing the company that carries email', () => {
  const smtp = {
    provider: 'smtp',
    fromAddress: 'orders@palm.example.com',
    fields: { host: 'smtp.example.com', username: 'palm', password: 'secret-token' },
  }

  it('lists the companies, keeps the password sealed and asks for it again for another server', async () => {
    const company = await t.company()
    const save = (body: object) => company.owner.call(api.saveSending, { body: body as never })
    const state = await save(smtp)
    expect(state.companies.map((c) => c.id)).toContain('ses')
    expect(state).toMatchObject({
      provider: 'smtp',
      values: { host: 'smtp.example.com', security: 'starttls' },
      saved: ['password'],
    })
    expect(JSON.stringify(state)).not.toContain('secret-token')
    const row = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.mailAccount').selectAll().executeTakeFirstOrThrow(),
    )
    expect(JSON.stringify(row)).not.toContain('secret-token')
    expect((await company.owner.call(api.channels)).email).toBe(true)

    await expect(save({ ...smtp, fields: { ...smtp.fields, password: '' } })).resolves.toMatchObject({
      saved: ['password'],
    })
    await expect(
      save({ ...smtp, fields: { host: 'smtp.other.example.com', username: 'palm' } }),
    ).rejects.toMatchObject({ code: 'key_again' })
    await expect(save({ ...smtp, provider: 'nobody' })).rejects.toMatchObject({ code: 'unknown_company' })
    // Half an account is not ready to send.
    await save({ provider: 'brevo', fromAddress: smtp.fromAddress, fields: {} })
    expect((await company.owner.call(api.channels)).email).toBe(false)
  })
})
