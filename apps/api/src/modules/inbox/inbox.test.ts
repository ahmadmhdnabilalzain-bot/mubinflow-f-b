import { createHmac } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { floorApi, guestsApi, identityApi, inboxApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { tell } from '../../../../bridge/src/caller-id.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { deliverOutbox, sendSignInCode } from './index.ts'
import { failNextTestSend, type Sent, testOutbox } from './infrastructure/providers.ts'

let t: TestApp
let c: TestCompany
let account: { id: string; verify: string }

beforeAll(async () => {
  t = await createTestApp()
  c = await t.company()
  await c.owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 6, seats: 4 }] } })
  await c.owner.call(inboxApi.saveAccount, {
    params: { branchId: c.branchId },
    body: { channel: 'whatsapp', provider: 'test', appSecret: 'meta-app-secret', phoneNumberId: '1555' },
  })
  const {
    items: [row],
  } = await c.owner.call(inboxApi.accounts, { params: { branchId: c.branchId } })
  account = { id: row?.webhookUrl?.split('/').at(-1) ?? '', verify: row?.verifyToken ?? '' }
})
afterAll(() => t.close())
beforeEach(() => {
  vi.unstubAllGlobals()
  testOutbox.length = 0
})

/** Lets events run and everything queued leave. */
async function flush() {
  await t.drainEvents()
  await deliverOutbox(t.app.services)
}

const sentTo = (phone: string): Sent[] => testOutbox.filter((m) => m.to === phone)

const book = (over: Record<string, unknown> = {}) =>
  c.owner.call(reservationsApi.book, {
    body: {
      date: '2027-01-02',
      time: '20:00',
      partySize: 2,
      name: 'Layla Haddad',
      phone: '0501110001',
      ...over,
    },
  })

const threads = (show: 'open' | 'missed' | 'mine' | 'snoozed' | 'all' = 'open') =>
  c.owner.call(inboxApi.threads, { query: { show } })

async function threadOf(phone: string) {
  const found = (await c.owner.call(inboxApi.threads, { query: { q: phone.slice(-7) } })).items[0]
  if (!found) throw new Error(`No thread for ${phone}`)
  return c.owner.call(inboxApi.thread, { params: { id: found.id } })
}

// ---------------------------------------------------------------- WhatsApp as Meta sends it

let wamid = 0
const inbound = (from: string, message: Record<string, unknown>, name = 'Omar') => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: '1555' },
            contacts: [{ wa_id: from.slice(1), profile: { name } }],
            messages: [
              {
                from: from.slice(1),
                id: `wamid.${++wamid}`,
                timestamp: String(Math.floor(t.clock.now().getTime() / 1_000)),
                ...message,
              },
            ],
          },
        },
      ],
    },
  ],
})
const text = (body: string) => ({ type: 'text', text: { body } })
const tap = (id: string, title = id) => ({
  type: 'interactive',
  interactive: { button_reply: { id, title } },
})

async function hook(payload: unknown, secret = 'meta-app-secret') {
  const raw = JSON.stringify(payload)
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/inbox/whatsapp/${account.id}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`,
    },
  })
  return response.statusCode
}
async function writes(from: string, message: Record<string, unknown>, name?: string) {
  expect(await hook(inbound(from, message, name))).toBe(200)
  await flush()
}

describe('messages the system sends by itself', () => {
  it('confirms a booking once, with the link, and again only when time or party change', async () => {
    const made = await book()
    await flush()
    await flush()
    const first = sentTo('+971501110001')
    expect(first).toHaveLength(1)
    expect(first[0]?.text).toContain('Layla Haddad')
    expect(first[0]?.text).toContain('20:00')
    expect(first[0]?.text).toMatch(/\/book\/manage\/[\w-]+\.[\w-]+/)

    // The same event handled a second time queues nothing new.
    await t.as(c, async (ctx) => {
      await ctx.tx.updateTable('platform.eventDelivery').set({ status: 'pending' }).execute()
    })
    await flush()
    expect(sentTo('+971501110001')).toHaveLength(1)

    await c.owner.call(reservationsApi.change, { params: { id: made.id }, body: { time: '21:00' } })
    await flush()
    await c.owner.call(reservationsApi.setStatus, { params: { id: made.id }, body: { action: 'cancel' } })
    await flush()
    const all = sentTo('+971501110001').map((m) => m.text)
    expect(all).toHaveLength(3)
    expect(all[1]).toContain('21:00')
    expect(all[2]).toContain('cancelled')
    // Sent by the system alone, so it does not ask anybody for anything.
    expect((await threads('open')).items.map((i) => i.phone)).not.toContain('+971501110001')
    expect((await threads('all')).items.map((i) => i.phone)).toContain('+971501110001')
  })

  it('writes Arabic to Arabic guests and uses the company wording', async () => {
    await c.owner.call(inboxApi.saveText, {
      params: { kind: 'booking_confirmed' },
      body: {
        bodyEn: 'Dear {name}, {date} {time}.',
        bodyAr: 'أهلاً {name}، {time}.',
        whatsappTemplate: 'booking_confirmed',
      },
    })
    await book({ phone: '0501110002', name: 'نور', language: 'ar', time: '19:00' })
    await flush()
    expect(sentTo('+971501110002')[0]?.text).toBe('أهلاً نور، 19:00.')
    await c.owner.call(inboxApi.resetText, { params: { kind: 'booking_confirmed' } })
    await expect(
      c.owner.call(inboxApi.saveText, {
        params: { kind: 'table_ready' },
        body: { bodyEn: 'Table {number}', bodyAr: 'طاولة' },
      }),
    ).rejects.toMatchObject({ code: 'unknown_place' })
  })

  it('shows a failure and sends again only when asked', async () => {
    failNextTestSend('131026')
    await book({ phone: '0501110003', name: 'Sami', time: '18:00' })
    await flush()
    await flush()
    const detail = await threadOf('+971501110003')
    expect(detail.messages[0]).toMatchObject({ status: 'failed', problem: 'provider:131026' })
    expect(sentTo('+971501110003')).toHaveLength(0)
    await c.owner.call(inboxApi.retry, { params: { id: detail.messages[0]?.id ?? '' } })
    await flush()
    expect(sentTo('+971501110003')).toHaveLength(1)
    await expect(
      c.owner.call(inboxApi.retry, { params: { id: detail.messages[0]?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'cannot_retry' })
  })

  it('does not say a table is ready after it stopped mattering', async () => {
    const waiting = await c.owner.call(reservationsApi.addToWaitlist, {
      body: { partySize: 2, name: 'Rami', phone: '0501110004' },
    })
    await c.owner.call(reservationsApi.setStatus, { params: { id: waiting.id }, body: { action: 'ready' } })
    await t.drainEvents()
    t.clock.advance({ hours: 1 })
    await deliverOutbox(t.app.services)
    expect(sentTo('+971501110004')).toHaveLength(0)
    expect((await threadOf('+971501110004')).messages[0]?.status).toBe('expired')
    t.clock.advance({ hours: -1 })
  })

  it('says an order is ready once, and only when all of it is', async () => {
    const guest = await c.owner.call(guestsApi.create, { body: { name: 'Hessa', phones: ['0501110005'] } })
    const about = {
      orderId: crypto.randomUUID(),
      channel: 'takeaway' as const,
      guestId: guest.id,
      tableIds: [],
      businessDay: '2027-01-01',
    }
    const [soup, bread] = [crypto.randomUUID(), crypto.randomUUID()]
    const line = (lineId: string) => ({ lineId, menuItemId: null, qty: 1_000, options: [] })
    await t.as(c, (ctx) => ctx.emit('ordering.lines_sent', { ...about, lines: [line(soup), line(bread)] }))
    await t.as(c, (ctx) => ctx.emit('ordering.lines_ready', { ...about, lineIds: [soup] }))
    await flush()
    expect(sentTo('+971501110005')).toHaveLength(0)
    await t.as(c, (ctx) => ctx.emit('ordering.lines_ready', { ...about, lineIds: [bread] }))
    await t.as(c, (ctx) => ctx.emit('ordering.lines_ready', { ...about, lineIds: [bread] }))
    await flush()
    expect(sentTo('+971501110005').map((m) => m.text)).toEqual([
      'Hello Hessa, your order from Company 1 is ready.',
    ])
  })

  it('sends a sign-in code by text message and never shows it in the inbox', async () => {
    const shop = await t.company()
    await shop.owner.call(inboxApi.saveAccount, {
      params: { branchId: shop.branchId },
      body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
    })
    await t.as(shop, (ctx) => sendSignInCode(ctx, { phone: '0501110006', code: '482913', language: 'en' }))
    await deliverOutbox(t.app.services)
    expect(sentTo('+971501110006')[0]?.text).toContain('482913')
    const [found] = (await shop.owner.call(inboxApi.threads, { query: { show: 'all' } })).items
    const detail = await shop.owner.call(inboxApi.thread, { params: { id: found?.id ?? '' } })
    expect(JSON.stringify([found, detail])).not.toContain('482913')
    const stored = await t.as(shop, (ctx) => ctx.tx.selectFrom('inbox.message').selectAll().execute())
    expect(JSON.stringify(stored)).not.toContain('482913')
  })
})

describe('WhatsApp', () => {
  it('answers Meta when it asks whether the address is ours', async () => {
    const ask = (token: string) =>
      t.app.http.inject({
        url: `/api/inbox/whatsapp/${account.id}?hub.mode=subscribe&hub.challenge=77&hub.verify_token=${token}`,
      })
    expect((await ask(account.verify)).body).toBe('77')
    expect((await ask('guess')).statusCode).toBe(403)
  })

  it('refuses a wrong signature and takes a repeated delivery once', async () => {
    const payload = inbound('+971502220001', text('Do you have a terrace?'))
    expect(await hook(payload, 'someone else')).toBe(401)
    expect((await threads()).items.map((i) => i.phone)).not.toContain('+971502220001')
    expect(await hook(payload)).toBe(200)
    expect(await hook(payload)).toBe(200)
    const detail = await threadOf('+971502220001')
    expect(detail.messages.map((m) => m.body)).toEqual(['Do you have a terrace?'])
    expect(detail.thread).toMatchObject({ name: 'Omar', unread: 1 })
    expect((await c.owner.call(inboxApi.unread)).count).toBe(1)
    await c.owner.call(inboxApi.markRead, { params: { id: detail.thread.id } })
    expect((await c.owner.call(inboxApi.unread)).count).toBe(0)
  })

  it('lets staff write freely for 24 hours and only approved texts after', async () => {
    const phone = '+971502220002'
    await writes(phone, text('Hello'))
    const { thread, freeUntil } = await threadOf(phone)
    expect(freeUntil).not.toBeNull()
    const say = (body: { text: string } | { template: 'missed_call' }) =>
      c.owner.call(inboxApi.reply, { params: { id: thread.id }, body })
    await say({ text: 'Hi, how can we help?' })
    await flush()
    expect(sentTo(phone).map((m) => m.text)).toEqual(['Hi, how can we help?'])

    t.clock.advance({ hours: 25 })
    expect((await threadOf(phone)).freeUntil).toBeNull()
    await expect(say({ text: 'Still there?' })).rejects.toMatchObject({ code: 'window_closed' })
    await c.owner.call(inboxApi.saveText, {
      params: { kind: 'missed_call' },
      body: { bodyEn: 'This is {venue}.', bodyAr: 'معكم {venue}.', whatsappTemplate: '' },
    })
    await expect(say({ template: 'missed_call' })).rejects.toMatchObject({ code: 'template_needed' })
    await c.owner.call(inboxApi.saveText, {
      params: { kind: 'missed_call' },
      body: { bodyEn: 'This is {venue}.', bodyAr: 'معكم {venue}.', whatsappTemplate: 'missed_call_v1' },
    })
    await say({ template: 'missed_call' })
    await flush()
    expect(sentTo(phone).at(-1)?.template).toEqual({
      name: 'missed_call_v1',
      language: 'en',
      values: ['Company 1'],
    })
    await c.owner.call(inboxApi.resetText, { params: { kind: 'missed_call' } })
    t.clock.advance({ hours: -25 })
  })

  it('moves delivery states forward only', async () => {
    const phone = '+971502220003'
    await writes(phone, text('Hi'))
    const { thread } = await threadOf(phone)
    await c.owner.call(inboxApi.reply, { params: { id: thread.id }, body: { text: 'Hello' } })
    await flush()
    const providerId = sentTo(phone)[0]?.providerId
    const report = (status: string) =>
      hook({
        entry: [
          {
            changes: [
              { value: { metadata: { phone_number_id: '1555' }, statuses: [{ id: providerId, status }] } },
            ],
          },
        ],
      })
    const state = async () => (await threadOf(phone)).messages.at(-1)?.status
    await report('read')
    await report('delivered')
    await report('sent')
    await report('failed')
    expect(await state()).toBe('read')
  })

  it('speaks to Meta as its Cloud API asks and keeps the token sealed', async () => {
    const other = await t.company()
    await other.owner.call(inboxApi.saveAccount, {
      params: { branchId: other.branchId },
      body: { channel: 'whatsapp', provider: 'meta', phoneNumberId: '999', accessToken: 'EAAG-token' },
    })
    const {
      items: [incomplete],
    } = await other.owner.call(inboxApi.accounts, { params: { branchId: other.branchId } })
    expect(incomplete).toMatchObject({ missing: ['appSecret'], hasAccessToken: true })
    expect(JSON.stringify(incomplete)).not.toContain('EAAG-token')
    expect((await other.owner.call(inboxApi.settings)).channels.whatsapp).toBe(false)
    await other.owner.call(inboxApi.saveAccount, {
      params: { branchId: other.branchId },
      body: { channel: 'whatsapp', provider: 'meta', phoneNumberId: '999', appSecret: 's3cret' },
    })
    expect((await other.owner.call(inboxApi.settings)).channels.whatsapp).toBe(true)
    await other.owner.call(inboxApi.saveText, {
      params: { kind: 'order_ready' },
      body: { bodyEn: 'Ready, {name}', bodyAr: 'جاهز {name}', whatsappTemplate: 'order_ready' },
    })
    const requests: { url: string; body: unknown; auth: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      requests.push({
        url,
        body: JSON.parse(String(init.body)),
        auth: (init.headers as Record<string, string>).authorization ?? '',
      })
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.meta' }] }), { status: 200 })
    })
    const { id } = await other.owner.call(inboxApi.start, { body: { phone: '0502220004', name: 'Aisha' } })
    await expect(
      other.owner.call(inboxApi.reply, { params: { id }, body: { text: 'Hi' } }),
    ).rejects.toMatchObject({ code: 'window_closed' })
    await other.owner.call(inboxApi.saveText, {
      params: { kind: 'missed_call' },
      body: { bodyEn: 'This is {venue}.', bodyAr: 'معكم {venue}.', whatsappTemplate: 'missed_call_v1' },
    })
    await other.owner.call(inboxApi.reply, { params: { id }, body: { template: 'missed_call' } })
    await deliverOutbox(t.app.services)
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      url: 'https://graph.facebook.com/v23.0/999/messages',
      auth: 'Bearer EAAG-token',
      body: {
        messaging_product: 'whatsapp',
        to: '971502220004',
        type: 'template',
        template: { name: 'missed_call_v1', language: { code: 'en' } },
      },
    })
  })

  it('offers no practice provider on a live system, and does not count a saved one', async () => {
    const shop = await t.company()
    const params = { branchId: shop.branchId }
    const practice = { channel: 'whatsapp' as const, provider: 'test' as const, phoneNumberId: '4711' }
    await shop.owner.call(inboxApi.saveAccount, { params, body: practice })
    expect((await shop.owner.call(inboxApi.accounts, { params })).testAvailable).toBe(true)
    const { config } = t.app.services
    const was = config.env
    config.env = 'production'
    try {
      const live = await shop.owner.call(inboxApi.accounts, { params })
      expect(live.testAvailable).toBe(false)
      expect(live.items[0]?.missing).toEqual(['provider'])
      expect((await shop.owner.call(inboxApi.settings)).channels).toEqual({ whatsapp: false, sms: false })
      await expect(shop.owner.call(inboxApi.saveAccount, { params, body: practice })).rejects.toMatchObject({
        code: 'test_provider_off',
      })
      const { id } = await shop.owner.call(inboxApi.start, { body: { phone: '0502220099' } })
      await expect(
        shop.owner.call(inboxApi.reply, { params: { id }, body: { text: 'Hi' } }),
      ).rejects.toMatchObject({ code: 'no_channel' })
    } finally {
      config.env = was
    }
  })

  it('refuses an SMS address inside our own network, when typed and when sending', async () => {
    const shop = await t.company()
    const params = { branchId: shop.branchId }
    const sms = (url: string) =>
      shop.owner.call(inboxApi.saveAccount, {
        params,
        body: { channel: 'sms', provider: 'http', url, senderId: 'PALM', accessToken: 'key' },
      })
    for (const url of [
      'https://127.0.0.1/',
      'https://169.254.169.254/latest',
      'https://u:p@sms.example.com/',
    ]) {
      await expect(sms(url)).rejects.toMatchObject({ code: 'address_refused' })
    }
    // Saved while it pointed outside, and pointing inside by the time of sending.
    await sms('https://sms.example.invalid/send')
    await t.as(shop, (ctx) =>
      ctx.tx.updateTable('inbox.account').set({ url: 'https://10.0.0.7/send' }).execute(),
    )
    await t.as(shop, (ctx) => sendSignInCode(ctx, { phone: '0502220098', code: '111222', language: 'en' }))
    await deliverOutbox(t.app.services)
    const [thread] = (await shop.owner.call(inboxApi.threads, { query: { show: 'all' } })).items
    const detail = await shop.owner.call(inboxApi.thread, { params: { id: thread?.id ?? '' } })
    expect(detail.messages[0]).toMatchObject({ status: 'failed', problem: 'address_refused' })
  })

  it('books a table by chat with buttons, and hands over when it does not understand', async () => {
    const phone = '+971502220005'
    await writes(phone, text('I want to book a table'))
    // Off until switched on.
    expect(sentTo(phone)).toHaveLength(0)
    await c.owner.call(inboxApi.saveSettings, { body: { chatBooking: true } })

    await writes(phone, text('Hi, can I book a table?'))
    expect(
      sentTo(phone)
        .at(-1)
        ?.choices?.map((x) => x.id),
    ).toEqual(['day:2027-01-01', 'day:2027-01-02'])
    await writes(phone, tap('day:2027-01-02'))
    expect(sentTo(phone).at(-1)?.choices).toHaveLength(10)
    await writes(phone, tap('party:4'))
    const times = sentTo(phone)
      .at(-1)
      ?.choices?.map((x) => x.title)
    expect(times?.length).toBeGreaterThan(3)
    await writes(phone, text('8pm'))
    expect(sentTo(phone).at(-1)?.text).toContain('20:00')
    await writes(phone, tap('yes'))
    const day = await c.owner.call(reservationsApi.day, { query: { date: '2027-01-02' } })
    const mine = day.reservations.find((r) => r.phone === phone)
    expect(mine).toMatchObject({ source: 'whatsapp', partySize: 4, name: 'Omar', status: 'booked' })
    // The confirmation is the ordinary one, once.
    expect(sentTo(phone).filter((m) => m.text.includes('is booked'))).toHaveLength(1)

    const lost = '+971502220006'
    await writes(lost, text('احجز طاولة'))
    expect(sentTo(lost).at(-1)?.text).toContain('أي يوم')
    await writes(lost, text('بعد ما أرجع من السفر'))
    expect(sentTo(lost).at(-1)?.text).toContain('أحد موظفينا')
    expect((await threadOf(lost)).thread.needsPerson).toBe(true)
    await writes(lost, text('شكراً'))
    expect(sentTo(lost)).toHaveLength(2)
  })

  it('puts an allergy told while booking on the booking, and asks a person to look', async () => {
    const phone = '+971502220009'
    await c.owner.call(inboxApi.saveSettings, { body: { chatBooking: true } })
    await writes(phone, text('Can I book a table? My son has a nut allergy'))
    await writes(phone, tap('day:2027-01-02'))
    await writes(phone, tap('party:2'))
    await writes(phone, text('1pm'))
    await writes(phone, tap('yes'))
    const day = await c.owner.call(reservationsApi.day, { query: { date: '2027-01-02' } })
    expect(day.reservations.find((r) => r.phone === phone)?.notes).toBe(
      'Can I book a table? My son has a nut allergy',
    )
    expect((await threadOf(phone)).thread.needsPerson).toBe(true)
  })

  it('stays quiet while a colleague is writing', async () => {
    const phone = '+971502220007'
    await writes(phone, text('Hello'))
    const { thread } = await threadOf(phone)
    await c.owner.call(inboxApi.reply, { params: { id: thread.id }, body: { text: 'Hello, Huda here.' } })
    await flush()
    await writes(phone, text('Can I book a table?'))
    expect(sentTo(phone)).toHaveLength(1)
  })
})

describe('phone calls', () => {
  let line: { id: string; secret: string }
  beforeAll(async () => {
    line = await c.owner.call(inboxApi.addLine, { body: { name: 'Front desk', system: 'generic' } })
  })

  async function ring(body: unknown, secret = line.secret, age = 0) {
    const raw = JSON.stringify(body)
    const stamp = String(Math.floor(t.clock.now().getTime() / 1_000) - age)
    const response = await t.app.http.inject({
      method: 'POST',
      url: `/api/inbox/phone/${line.id}`,
      payload: raw,
      headers: {
        'content-type': 'application/json',
        'x-mf-timestamp': stamp,
        'x-mf-signature': `sha256=${createHmac('sha256', secret).update(`${stamp}.${raw}`).digest('hex')}`,
      },
    })
    return response.statusCode
  }

  it('shows somebody who hangs up and rings again once', async () => {
    const number = { body: { phone: '0501110077' } }
    await c.owner.call(inboxApi.incomingCall, number)
    t.clock.advance({ seconds: 20 })
    const { id } = await c.owner.call(inboxApi.incomingCall, number)
    const mine = (await c.owner.call(inboxApi.ringing)).filter((x) => x.phone === '+971501110077')
    expect(mine.map((x) => x.id)).toEqual([id])
    t.clock.advance({ minutes: 4 })
  })

  it('shows who is calling, with allergies only to those who may see them', async () => {
    const guest = await c.owner.call(guestsApi.create, {
      body: { name: 'Yusuf Demir', phones: ['0503330001'] },
    })
    await c.owner.call(guestsApi.setAllergies, {
      params: { id: guest.id },
      body: { allergies: [{ allergen: 'sesame', note: null }], consent: true },
    })
    await book({
      phone: '0503330001',
      name: 'Yusuf Demir',
      date: '2027-01-01',
      time: '21:00',
      allergies: ['peanuts'],
    })
    await book({ phone: '0503330001', name: 'Yusuf Demir', date: '2027-01-08', time: '21:00' })
    await flush()

    const call = { callId: 'a1', from: '0503330001', event: 'ringing' }
    expect(await ring(call, 'not the secret')).toBe(401)
    expect(await ring(call, line.secret, 600)).toBe(401)
    expect(await ring(call)).toBe(200)
    expect(await ring(call)).toBe(200)
    const calls = await c.owner.call(inboxApi.ringing)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.caller).toMatchObject({ name: 'Yusuf Demir', seesAllergies: true })
    expect(calls[0]?.caller.guest?.allergies.map((a) => a.allergen)).toEqual(['sesame'])
    expect(calls[0]?.caller.today.map((b) => b.partySize)).toEqual([2])
    expect(calls[0]?.caller.next).toHaveLength(1)
    // Told for tonight's party, which need not be the caller's own allergy.
    expect(calls[0]?.caller.today[0]?.allergies).toEqual(['peanuts'])

    const cashier = await t.person(c, 'cashier')
    const waiter = await t.person(c, 'waiter')
    await expect(waiter.call(inboxApi.ringing)).rejects.toMatchObject({ status: 403 })
    expect((await cashier.call(inboxApi.ringing))[0]?.caller.name).toBe('Yusuf Demir')

    expect(await ring({ ...call, event: 'answered' })).toBe(200)
    expect(await ring({ ...call, event: 'ended' })).toBe(200)
    expect(await ring(call)).toBe(200)
    expect(await c.owner.call(inboxApi.ringing)).toHaveLength(0)
    expect((await threadOf('+971503330001')).messages.filter((m) => m.channel === 'call')).toMatchObject([
      { status: 'ended' },
    ])
  })

  it('turns an unanswered call into a to-do until someone writes back', async () => {
    const phone = '+971503330002'
    expect(await ring({ callId: 'b1', from: phone, event: 'ringing' })).toBe(200)
    expect(await ring({ callId: 'b1', from: phone, event: 'ended' })).toBe(200)
    await ring({ callId: 'b1', from: phone, event: 'ended' })
    const list = await threads('missed')
    expect(list.items.map((i) => i.phone)).toEqual([phone])
    const notices = await c.owner.call(identityApi.listNotifications, { query: {} })
    expect(notices.items.filter((n) => n.kind === 'inbox.missed_call')).toHaveLength(1)
    await c.owner.call(inboxApi.reply, {
      params: { id: list.items[0]?.id ?? '' },
      body: { template: 'missed_call' },
    })
    await flush()
    expect(sentTo(phone).at(-1)?.template?.name).toBe('missed_call')
    expect((await threads('missed')).items).toHaveLength(0)
    t.clock.advance({ minutes: 5 })
    await ring({ callId: 'b2', from: phone, event: 'missed' })
    expect((await threads('missed')).items).toHaveLength(1)
  })

  it('shows who rings a caller ID box, read by the bridge', async () => {
    const box = await c.owner.call(inboxApi.addLine, { body: { name: 'Counter phone', system: 'box' } })
    await t.app.http.listen({ port: 0, host: '127.0.0.1' })
    const { port } = t.app.http.server.address() as AddressInfo
    const to = (key: string) => ({
      port: '/dev/ttyUSB9',
      url: `http://127.0.0.1:${port}/api/inbox/phone/${box.id}`,
      key,
    })
    await expect(tell(to('wrong'), 'NMBR = 0503330009')).rejects.toThrow('401')
    expect(await tell(to(box.secret), 'RING')).toBe(false)
    expect(await tell(to(box.secret), 'NMBR = P')).toBe(true)
    // Said again between rings: one call.
    await tell(to(box.secret), 'NMBR = 0503330009')
    await tell(to(box.secret), 'NMBR=0503330009')
    const ringing = (await c.owner.call(inboxApi.ringing)).filter((x) => x.phone === '+971503330009')
    expect(ringing).toMatchObject([{ status: 'ringing', line: 'Counter phone' }])
    expect((await threadOf('+971503330009')).messages).toHaveLength(1)
  })

  it('takes 3CX and Yeastar reports, and a call typed by hand', async () => {
    const add = (name: string, system: '3cx' | 'yeastar') =>
      c.owner.call(inboxApi.addLine, { body: { name, system } })
    const three = await add('3CX', '3cx')
    const post = (id: string, raw: string, headers: Record<string, string>) =>
      t.app.http.inject({
        method: 'POST',
        url: `/api/inbox/phone/${id}`,
        payload: raw,
        headers: { 'content-type': 'application/json', ...headers },
      })
    const report = JSON.stringify({ number: '0503330003', type: 'Missed', startTime: '2027-01-01 12:00:00' })
    expect((await post(three.id, report, { 'x-mf-key': 'wrong' })).statusCode).toBe(401)
    expect((await post(three.id, report, { 'x-mf-key': three.secret })).statusCode).toBe(200)
    expect((await post(three.id, report, { 'x-mf-key': three.secret })).statusCode).toBe(200)
    expect((await threadOf('+971503330003')).messages).toMatchObject([{ status: 'missed' }])

    const yeastar = await add('Yeastar', 'yeastar')
    const member = (member_status: string) =>
      JSON.stringify({
        type: 30011,
        msg: JSON.stringify({ call_id: 'y1', members: [{ inbound: { from: '0503330004', member_status } }] }),
      })
    const signed = (raw: string) => ({
      'x-signature': createHmac('sha256', yeastar.secret).update(raw).digest('base64'),
    })
    for (const status of ['RING', 'ANSWER', 'BYE']) {
      const raw = member(status)
      expect((await post(yeastar.id, raw, signed(raw))).statusCode).toBe(200)
    }
    expect((await threadOf('+971503330004')).messages).toMatchObject([{ status: 'ended' }])

    const typed = await c.owner.call(inboxApi.incomingCall, { body: { phone: '050 333 0005' } })
    expect((await c.owner.call(inboxApi.ringing)).map((x) => x.id)).toContain(typed.id)
    await expect(c.owner.call(inboxApi.incomingCall, { body: { phone: 'abc' } })).rejects.toMatchObject({
      code: 'phone_invalid',
    })
  })
})

describe('looking after a conversation', () => {
  it('can be taken, noted, put off and finished, and comes back when the guest writes', async () => {
    const phone = '+971504440001'
    await writes(phone, text('A question'))
    const { thread } = await threadOf(phone)
    const handle = (body: Parameters<typeof c.owner.call<typeof inboxApi.handle>>[1]) =>
      c.owner.call(inboxApi.handle, { params: { id: thread.id }, ...body })
    const me = (await c.owner.call(inboxApi.colleagues)).find((person) => person.name === 'Owner')
    await handle({ body: { action: 'assign', userId: me?.id ?? null } })
    expect((await threadOf(phone)).thread.assigneeName).toBe('Owner')
    await c.owner.call(inboxApi.note, { params: { id: thread.id }, body: { text: 'Call him after six' } })
    await flush()
    expect(sentTo(phone)).toHaveLength(0)
    const open = async () => (await threads('open')).items.some((i) => i.id === thread.id)
    await handle({ body: { action: 'snooze', until: '2027-01-01T20:00:00+04:00' } })
    expect(await open()).toBe(false)
    expect((await threads('snoozed')).items.map((i) => i.id)).toContain(thread.id)
    t.clock.advance({ minutes: 1 })
    await writes(phone, text('Hello?'))
    expect(await open()).toBe(true)
    await handle({ body: { action: 'done' } })
    expect(await open()).toBe(false)
    t.clock.advance({ minutes: 1 })
    await writes(phone, text('One more thing'))
    expect(await open()).toBe(true)
    await expect(
      handle({ body: { action: 'snooze', until: '2026-12-31T20:00:00+04:00' } }),
    ).rejects.toMatchObject({
      code: 'time_past',
    })
  })

  it('is closed to other branches, other companies and people without the permission', async () => {
    const { thread } = await threadOf('+971504440001')
    const second = await c.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    await expect(
      c.owner.call(inboxApi.thread, { params: { id: thread.id }, branchId: second.id }),
    ).rejects.toMatchObject({ status: 404 })
    expect((await c.owner.call(inboxApi.threads, { query: {}, branchId: second.id })).items).toEqual([])
    const stranger = await t.company()
    await expect(stranger.owner.call(inboxApi.thread, { params: { id: thread.id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      stranger.owner.call(inboxApi.accounts, { params: { branchId: c.branchId } }),
    ).rejects.toMatchObject({ status: 404 })
    const waiter = await t.person(c, 'waiter')
    await expect(waiter.call(inboxApi.threads, { query: {} })).rejects.toMatchObject({ status: 403 })
    const host = await t.person(c, 'host')
    await expect(host.call(inboxApi.settings)).rejects.toMatchObject({ status: 403 })
  })

  it('forgets a guest who asks to be forgotten', async () => {
    const guest = await c.owner.call(guestsApi.create, { body: { name: 'Gone', phones: ['0504440002'] } })
    await writes('+971504440002', text('Remember me?'))
    expect((await threadOf('+971504440002')).thread.guestId).toBe(guest.id)
    await c.owner.call(guestsApi.erase, { params: { id: guest.id }, body: {} as never })
    await flush()
    expect((await c.owner.call(inboxApi.threads, { query: { q: '4440002' } })).items).toEqual([])
    const left = await t.as(c, (ctx) =>
      ctx.tx.selectFrom('inbox.message').select('body').where('body', '=', 'Remember me?').execute(),
    )
    expect(left).toEqual([])
  })
})

describe('marketing', () => {
  it('goes out in the allowed hours, with the AD- sender, never to the do-not-call list', async () => {
    const shop = await t.company()
    const params = { branchId: shop.branchId }
    await shop.owner.call(inboxApi.saveAccount, {
      params,
      body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
    })
    for (const [name, phone] of [
      ['Yes', '0505550001'],
      ['Listed', '0505550002'],
      ['Stopper', '0505550003'],
    ] as const) {
      const { id } = await shop.owner.call(guestsApi.create, { body: { name, phones: [phone] } })
      await shop.owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['sms'] } })
    }
    expect(
      await shop.owner.call(inboxApi.addDoNotCall, {
        body: { numbers: ['0505550002', 'x'], source: 'list' },
      }),
    ).toEqual({ added: 1, unreadable: 1 })
    await shop.owner.call(inboxApi.addDoNotCall, { body: { numbers: ['0505550003'], source: 'staff' } })
    await shop.owner.call(inboxApi.removeDoNotCall, { params: { number: '+971505550003' } })
    await shop.owner.call(guestsApi.saveMarketingSettings, {
      body: { from: '09:00', to: '18:00', maxPerWeek: 2, approvalConfirmed: true },
    })
    await shop.owner.call(guestsApi.createCampaign, {
      body: {
        name: 'Soup week',
        audience: { ready: 'all' },
        channel: 'sms',
        messageEn: 'Soup week is on.',
        messageAr: 'أسبوع الشوربة.',
        sendAt: t.clock.now().toISOString(),
      },
    })
    await t.app.worker.runDueSchedules()
    await deliverOutbox(t.app.services)
    expect(sentTo('+971505550001')).toMatchObject([{ channel: 'sms', sender: 'AD-PALM' }])
    expect(sentTo('+971505550001')[0]?.text).toContain('Stop these messages')
    expect(sentTo('+971505550002')).toHaveLength(0)
    expect(sentTo('+971505550003')).toHaveLength(1)
    const [campaign] = (await shop.owner.call(guestsApi.campaigns)).items
    expect(campaign).toMatchObject({ recipients: 3, sent: 2 })
    t.clock.advance({ minutes: 10 })
    await t.app.worker.runDueSchedules()
    await deliverOutbox(t.app.services)
    expect(testOutbox.filter((m) => m.text.includes('Soup'))).toHaveLength(2)
  })

  it('stops for a guest who writes STOP', async () => {
    await writes('+971505550009', text('STOP'))
    expect(sentTo('+971505550009').at(-1)?.text).toContain('no more offers')
    const list = await c.owner.call(inboxApi.doNotCall)
    expect(list.items).toMatchObject([{ number: '+971505550009', source: 'asked' }])
  })
})
