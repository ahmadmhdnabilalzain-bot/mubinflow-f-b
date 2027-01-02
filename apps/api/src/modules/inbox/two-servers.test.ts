import { createHmac } from 'node:crypto'
import { floorApi, identityApi, inboxApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, everything, linkOf, until } from '../../../test/two-servers.ts'
import { deliverOutbox } from './index.ts'
import { testOutbox } from './infrastructure/providers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let cloud: Client
/** The host's tablet, talking to the server in the venue. */
let host: Client
let account: string
let line: { id: string; secret: string }

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  cloud = company.owner
  await cloud.call(floorApi.quickSetup, { body: { areas: [{ name: 'Hall', count: 8, seats: 4 }] } })
  await cloud.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: '1555', appSecret: 'meta' },
  })
  const {
    items: [row],
  } = await cloud.call(inboxApi.accounts, { params: { branchId: company.branchId } })
  account = row?.webhookUrl?.split('/').at(-1) ?? ''
  line = await cloud.call(inboxApi.addLine, { body: { name: 'Front desk', system: 'generic' } })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  host = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 40_000)
afterAll(() => servers.close())

let n = 0
async function guestWrites(from: string, body: string) {
  const raw = JSON.stringify({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: '1555' },
              messages: [
                {
                  from,
                  id: `wamid.two.${++n}`,
                  timestamp: String(Math.floor(servers.cloud.clock.now().getTime() / 1_000)),
                  type: 'text',
                  text: { body },
                },
              ],
            },
          },
        ],
      },
    ],
  })
  const response = await servers.cloud.app.http.inject({
    method: 'POST',
    url: `/api/inbox/whatsapp/${account}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': `sha256=${createHmac('sha256', 'meta').update(raw).digest('hex')}`,
    },
  })
  expect(response.statusCode).toBe(200)
}

async function rings(on: typeof servers.venue, callId: string, from: string, event: string) {
  const raw = JSON.stringify({ callId, from, event })
  const stamp = String(Math.floor(on.clock.now().getTime() / 1_000))
  const response = await on.app.http.inject({
    method: 'POST',
    url: `/api/inbox/phone/${line.id}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-mf-timestamp': stamp,
      'x-mf-signature': `sha256=${createHmac('sha256', line.secret).update(`${stamp}.${raw}`).digest('hex')}`,
    },
  })
  expect(response.statusCode).toBe(200)
}

const find = async (who: Client, phone: string) =>
  (await who.call(inboxApi.threads, { query: { q: phone.slice(-7) } })).items[0]
const messagesOf = async (who: Client, phone: string) => {
  const thread = await find(who, phone)
  return thread ? (await who.call(inboxApi.thread, { params: { id: thread.id } })).messages : []
}
const sent = (phone: string) => testOutbox.filter((m) => m.to === phone)
const settle = async () => {
  await servers.venue.drainEvents()
  await servers.cloud.drainEvents()
  await servers.settled()
}

describe('calls and messages with a server in the venue', () => {
  it('shows at the venue what arrives in the cloud, and sends from the cloud what the venue writes', async () => {
    const phone = '+971506660001'
    await guestWrites(phone.slice(1), 'Are you open tonight?')
    await until('the message to reach the venue', async () => (await messagesOf(host, phone)).length === 1)
    const thread = await find(host, phone)
    await host.call(inboxApi.reply, { params: { id: thread?.id ?? '' }, body: { text: 'Yes, until 1 am.' } })
    await until('the cloud to send it', async () => sent(phone).length === 1)
    await until('the venue to learn it was sent', async () =>
      (await messagesOf(host, phone)).some((m) => m.direction === 'out' && m.status === 'sent'),
    )
    await servers.settled()
    expect(sent(phone)).toHaveLength(1)
  })

  it('takes calls and bookings without internet and catches up once, sending nothing twice', async () => {
    const phone = '+971506660002'
    await servers.unplug()
    await rings(servers.venue, 'v1', phone, 'ringing')
    expect((await host.call(inboxApi.ringing))[0]?.phone).toBe(phone)
    await rings(servers.venue, 'v1', phone, 'ended')
    expect((await find(host, phone))?.missedCall).toBe(true)
    await host.call(reservationsApi.book, {
      body: { date: '2027-01-02', time: '20:00', partySize: 2, name: 'Mona', phone },
    })
    await servers.venue.drainEvents()
    // Written down, and waiting for the internet.
    expect(await messagesOf(host, phone)).toMatchObject([
      { channel: 'call', status: 'missed' },
      { kind: 'booking_confirmed', status: 'queued' },
    ])
    expect(sent(phone)).toHaveLength(0)
    // Meanwhile the cloud hears from another guest.
    await guestWrites('971506660003', 'Hello')

    servers.cable.plugIn()
    await until('the venue to be back', async () => (await linkOf(servers.venue)).online)
    await until('the confirmation to leave', async () => sent(phone).length === 1)
    await until(
      'the venue to hear of the other guest',
      async () => (await messagesOf(host, '+971506660003')).length > 0,
    )
    await servers.both('the confirmation to be known as sent', async (t) => {
      const messages = await messagesOf(t === servers.cloud ? cloud : host, phone)
      return messages.some((m) => m.kind === 'booking_confirmed' && m.status === 'sent')
    })
    await settle()
    // Looks once more for anything waiting: it must not leave a second time.
    await deliverOutbox(servers.cloud.app.services)
    expect(sent(phone)).toHaveLength(1)
    expect(await messagesOf(cloud, phone)).toMatchObject([
      { channel: 'call' },
      { kind: 'booking_confirmed', status: 'sent' },
    ])

    const [a, b] = await Promise.all([
      everything(servers.cloud, servers.company),
      everything(servers.venue, servers.company),
    ])
    for (const table of ['inbox.thread', 'inbox.message', 'inbox.booking']) {
      expect(a[table], table).toEqual(b[table])
    }
  })

  it('keeps the WhatsApp keys off the venue computer and changes them only in the cloud', async () => {
    const onVenue = await servers.venue.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('inbox.account').selectAll().execute(),
    )
    expect(onVenue).toEqual([])
    await expect(
      host.call(inboxApi.accounts, { params: { branchId: servers.company.branchId } }),
    ).rejects.toMatchObject({ code: 'cloud_only' })
    expect((await host.call(inboxApi.settings)).channels.whatsapp).toBe(true)
  })

  it('records a call the phone system reports to the cloud and shows it at the venue', async () => {
    await rings(servers.cloud, 'c1', '0506660004', 'ringing')
    await until('the call to reach the venue', async () =>
      (await host.call(inboxApi.ringing)).some((c) => c.phone === '+971506660004'),
    )
  })
})
