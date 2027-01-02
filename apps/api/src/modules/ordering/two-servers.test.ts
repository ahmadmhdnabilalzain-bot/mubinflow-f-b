import {
  catalogApi,
  floorApi,
  guestOrderingApi,
  guestsApi,
  identityApi,
  iftarApi,
  orderingApi,
  phoneOrderApi,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openBill, phoneAt } from '../../../test/guest-fixture.ts'
import { Client, type TestApp } from '../../../test/harness.ts'
import { useTestGateway } from '../../../test/payments-fixture.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { saveMailAccount } from '../../platform/mail/account.ts'
import { testMail } from '../../platform/mail/sender.ts'
import { receiptToken } from './application/guest/receipt.ts'
import { applyPayment, placeGuestOrder, sendQueuedReceipts } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner at a screen that talks to the server in the venue. */
let till: Client
let tables: string[]

beforeAll(async () => {
  servers = await createTwoServers({ alcoholLicensed: true })
  const { company } = servers
  await company.owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: 'Hall', count: 4, seats: 4 }] },
  })
  tables = (await company.owner.call(floorApi.listTables)).map((t) => t.id)
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(servers.venue.app, { token: login.token, branchId: company.branchId })
}, 30_000)
afterAll(() => servers.close())

const TABLES = [
  'guest_order',
  'order_table',
  'order_line',
  'discount',
  'guest_check',
  'check_item',
  'check_payment',
  'ticket',
  'ticket_line',
] as const

/** Every ordering row of the company on one server, without the marks sync keeps for itself. */
async function ordering(t: TestApp): Promise<Record<string, unknown[]>> {
  const content: Record<string, unknown[]> = {}
  for (const table of TABLES) {
    const { rows } = await t.as(servers.company, ({ tx }) =>
      sql<{
        row: Record<string, unknown>
      }>`select to_jsonb(t) as row from ${sql.table(`ordering.${table}`)} t order by id`.execute(tx),
    )
    content[table] = rows.map((r) => r.row)
  }
  return content
}

const line = (menuItemId: string, qty = 1) => ({ menuItemId, qty: qty * 1_000 })

describe('an evening at a venue without internet', () => {
  it('takes orders, voids, splits and closes, and the cloud gets it all once', async () => {
    const { menu, company } = servers
    await till.call(catalogApi.setAvailability, {
      body: { itemId: menu.items.mojito, action: 'count', remaining: 3, for: 'today' },
    })
    await servers.settled()
    await servers.unplug()

    const order = await till.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables[0] ?? ''], covers: 2 },
    })
    await till.call(orderingApi.idCheck, {
      params: { id: order.id },
      body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
    })
    const sent = await till.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [line(menu.items.latte, 2), line(menu.items.mojito, 2)], send: true },
    })
    // One mojito was never made: it goes back on the countdown.
    await till.call(orderingApi.cancelLine, {
      params: { id: sent.lines[1]?.id ?? '' },
      body: { reason: 'Guest changed their mind', made: false, qty: 1_000 },
    })
    await expect(
      till.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [line(menu.items.mojito, 3)] },
      }),
    ).rejects.toMatchObject({ code: 'sold_out' })

    const split = await till.call(orderingApi.split, {
      params: { id: order.id },
      body: { by: 'even', ways: 2 },
    })
    for (const check of split.checks.filter((c) => c.lines.length > 0)) {
      await servers.venue.as(company, (ctx) =>
        applyPayment(ctx, check.id, {
          paymentId: crypto.randomUUID(),
          method: 'cash',
          amountFils: check.totals.totalFils,
          tipFils: 0,
        }),
      )
    }
    const closed = await till.call(orderingApi.order, { params: { id: order.id } })
    expect(closed.status).toBe('closed')

    // The cloud cannot be asked to change an order of this branch behind the venue's back.
    await expect(
      servers.cloud.as(company, (ctx) =>
        placeGuestOrder(ctx, { tableId: tables[1] ?? null, lines: [line(menu.items.latte)] }),
      ),
    ).rejects.toMatchObject({ code: 'branch_elsewhere' })

    servers.cable.plugIn()
    await servers.settled()
    const atVenue = await ordering(servers.venue)
    await until('the cloud to have the evening', async () => {
      const inCloud = await ordering(servers.cloud)
      return JSON.stringify(inCloud) === JSON.stringify(atVenue)
    })
    expect(atVenue.guest_order).toHaveLength(1)
    expect(atVenue.check_payment).toHaveLength(2)
    const invoices = await servers.cloud.as(company, (ctx) =>
      ctx.tx.selectFrom('tax.invoice').select('totalFils').where('orderId', '=', order.id).execute(),
    )
    expect(invoices).toHaveLength(2)
    expect(invoices.reduce((s, i) => s + i.totalFils, 0)).toBe(closed.totals.totalFils)
    const waiting = await servers.cloud.as(company, ({ tx }) =>
      sql<{ n: number }>`select count(*)::int as n from platform.sync_waiting`.execute(tx),
    )
    expect(waiting.rows[0]?.n).toBe(0)
  }, 60_000)
})

describe('an order taken on the phone at a venue', () => {
  it('is paid from the link through the cloud, onto the venue’s bill', async () => {
    const { company, menu } = servers
    await useTestGateway(company)
    await servers.settled()
    const order = await till.call(orderingApi.openOrder, { body: { channel: 'phone', phone: '0501112222' } })
    const latte = { ...line(menu.items.latte), options: [{ optionId: menu.options['Full fat'] ?? '' }] }
    await till.call(orderingApi.addLines, { params: { id: order.id }, body: { lines: [latte], send: true } })
    await servers.settled()
    const token = await servers.cloud.as(company, async (ctx) => {
      const { linkToken } = await import('./application/guest/links.ts')
      return linkToken(ctx, 'bill', order.id)
    })
    // The caller is on mobile data: the link opens on the cloud.
    await until('the cloud to know the bill', async () => {
      const bill = await servers.cloud.anonymous().call(phoneOrderApi.bill, { params: { token } })
      return bill.openFils > 0
    })
    const caller = await openBill(servers.cloud, token)
    const started = await caller.call(phoneOrderApi.payBill, { body: { tipFils: 0, language: 'en' } })
    expect(started.payUrl).toContain('/')
    expect(
      (await caller.call(phoneOrderApi.checkPayment, { body: { paymentId: started.paymentId } })).state,
    ).toBe('waiting')
  }, 60_000)
})

describe('a busy kitchen and a rating at a venue', () => {
  it('slows the shop from the floor screen, and the rating reaches the cloud', async () => {
    const { company, menu } = servers
    await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
    await servers.settled()
    // On the venue's screen, without asking the cloud.
    await till.call(guestOrderingApi.slowShop, { body: { busy: true } })
    await until('the cloud to hear of it', async () => {
      const shop = await company.owner.call(guestOrderingApi.getShop)
      return shop.busy
    })

    const guest = await phoneAt(servers.venue, { ...company, owner: till }, tables[1] ?? '')
    const latte = { ...line(menu.items.latte), options: [{ optionId: menu.options['Full fat'] ?? '' }] }
    await guest.call(guestOrderingApi.send, { body: { lines: [latte] } })
    const order = (await till.call(orderingApi.board)).orders.find((o) =>
      o.tableIds.includes(tables[1] ?? ''),
    )
    const full = await till.call(orderingApi.order, { params: { id: order?.id ?? '' } })
    await servers.venue.as(company, (ctx) =>
      applyPayment(ctx, full.checks[0]?.id ?? '', {
        paymentId: crypto.randomUUID(),
        method: 'cash',
        amountFils: full.openFils,
        tipFils: 0,
      }),
    )
    await guest.call(guestOrderingApi.rate, { body: { rating: 4 } })
    await until('the rating to reach the cloud', async () => {
      const { items } = await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })
      return items.some((f) => f.rating === 4)
    })
  }, 60_000)
})

describe('a guest’s phone when the branch has its own server', () => {
  it('is not offered to pay while the venue has no line to the cloud', async () => {
    const { company } = servers
    await company.owner.call(guestOrderingApi.saveSettings, {
      body: { tableCheck: 'none', defaultMode: 'pay', areaModes: {}, callWaiter: true },
    })
    const guest = await phoneAt(servers.venue, { ...company, owner: till }, tables[3] ?? '')
    const canPay = async () => (await guest.call(guestOrderingApi.state)).canPayOnline
    await until('the venue to be in touch', async () => (await canPay()) === true)
    await servers.unplug()
    await until('the button to go', async () => (await canPay()) === false)
    servers.cable.plugIn()
    await servers.settled()
    await company.owner.call(guestOrderingApi.saveSettings, {
      body: { tableCheck: 'none', defaultMode: 'order', areaModes: {}, callWaiter: true },
    })
    await servers.settled()
  }, 60_000)

  it('orders through the cloud onto the venue server, and says so kindly when the venue is offline', async () => {
    const { menu, company } = servers
    const guest = await phoneAt(servers.cloud, company, tables[2] ?? '')
    const latte = { ...line(menu.items.latte), options: [{ optionId: menu.options['Full fat'] ?? '' }] }
    await guest.call(guestOrderingApi.send, { body: { lines: [latte] } })
    const board = await till.call(orderingApi.board)
    const order = board.orders.find((o) => o.tableIds.includes(tables[2] ?? ''))
    expect(order?.channel).toBe('table_qr')
    // On the venue's Wi-Fi the venue server answers by itself, from the same table card.
    await servers.settled()
    const inside = await phoneAt(servers.venue, { ...company, owner: till }, tables[3] ?? '')
    await inside.call(guestOrderingApi.send, { body: { lines: [latte] } })
    expect(
      (await till.call(orderingApi.board)).orders.some((o) => o.tableIds.includes(tables[3] ?? '')),
    ).toBe(true)

    await servers.unplug()
    expect((await guest.call(guestOrderingApi.menu)).items.length).toBeGreaterThan(0)
    // Inside, the evening goes on without internet.
    await inside.call(guestOrderingApi.send, { body: { lines: [latte] } })
    await expect(guest.call(guestOrderingApi.send, { body: { lines: [latte] } })).rejects.toMatchObject({
      code: 'venue_offline',
    })
    servers.cable.plugIn()
    await servers.settled()
  }, 60_000)
})

describe('a receipt asked for by email on the venue server', () => {
  it('is sent by the cloud, which holds the account, and the venue learns that it went', async () => {
    const { cloud, venue, company } = servers
    await cloud.as(company, (ctx) =>
      saveMailAccount(ctx, {
        provider: 'test',
        url: '',
        fromAddress: 'receipts@palm.example',
        fromName: 'Palm',
        token: '',
      }),
    )
    const token = await venue.as(company, async (ctx) => {
      const invoice = await ctx.tx.selectFrom('tax.invoice').select('id').limit(1).executeTakeFirstOrThrow()
      return receiptToken(ctx.inBranch(company.branchId), invoice.id)
    })
    const page = () => venue.anonymous().call(guestOrderingApi.receipt, { params: { token } })
    await until('the venue to hear that email is connected', async () => (await page()).canEmail)
    testMail.length = 0
    await venue.anonymous().call(guestOrderingApi.emailReceipt, {
      params: { token },
      body: { email: 'noor@example.com', language: 'en' },
    })
    // The venue has no account: its own run leaves the request waiting.
    await venue.as(company, sendQueuedReceipts)
    expect(testMail).toHaveLength(0)
    await servers.settled()

    // The cloud can read what the venue sealed.
    const statusOn = async (t: TestApp) =>
      (
        await t.as(company, ({ tx }) => tx.selectFrom('ordering.receiptEmail').select('status').execute())
      ).map((r) => r.status)
    await until('the request to reach the cloud', async () => (await statusOn(cloud)).length === 1)
    await cloud.as(company, sendQueuedReceipts)
    expect(testMail.map((m) => m.to)).toEqual(['noor@example.com'])
    expect(testMail[0]?.text).toContain(`/receipt/${token}`)
    await until('the venue to hear that it went', async () => (await statusOn(venue))[0] === 'sent')
  })

  it('takes an official Maghrib time typed at the venue while the line is down', async () => {
    const { company } = servers
    await servers.unplug()
    const official = { '2027-02-09': '18:12' }
    await till.call(iftarApi.saveIftar, { body: { enabled: true, place: null, runMinutes: 7, official } })
    expect((await till.call(iftarApi.iftarSetup)).settings.official).toEqual(official)
    servers.cable.plugIn()
    await until(
      'the cloud to hear the time',
      async () => (await company.owner.call(iftarApi.iftarSetup)).settings.official['2027-02-09'] === '18:12',
    )
  })
})
