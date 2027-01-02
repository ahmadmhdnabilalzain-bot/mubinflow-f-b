import {
  BookingRules,
  nightlifeApi,
  orderingApi,
  paymentsApi,
  phoneOrderApi,
  reservationsApi,
} from '@mubinflow/contracts'
import { vi } from 'vitest'
import tabby from '../../src/modules/payments/standins/tabby.ts'
import tamara from '../../src/modules/payments/standins/tamara.ts'
import { openBill } from '../guest-fixture.ts'
import type { Client, TestApp, TestCompany } from '../harness.ts'
import { idChecked } from '../id-checked.ts'
import { payOnline } from '../payments-fixture.ts'
import type { Random } from './random.ts'

/**
 * The ways a guest pays from their own phone besides the table: a payment link, pay later (Tabby, Tamara), and food
 * ordered and paid ahead of a booking with a minimum spend. Pay later companies are played by their stand-ins.
 */

/** Stands in for the pay-later companies on the network. Call what it returns to take the stand-ins away. */
export function payLaterWorld() {
  const worlds = { tabby: tabby.open(), tamara: tamara.open() }
  const real = globalThis.fetch
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input)
    if (url.startsWith('https://api.tabby.ai')) return worlds.tabby.send(input as string, init)
    if (/^https:\/\/api[a-z-]*\.tamara\.co\//.test(url)) return worlds.tamara.send(input as string, init)
    return real(input, init)
  })
  return { worlds, restore: () => spy.mockRestore() }
}
export type PayLaterWorld = ReturnType<typeof payLaterWorld>

export async function connectPayLater(owner: Client) {
  for (const [provider, standin] of [
    ['tabby', tabby],
    ['tamara', tamara],
  ] as const) {
    await owner.call(paymentsApi.saveGateway, { body: { provider, fields: standin.values } })
  }
}

export async function allowAhead(owner: Client, rng: Random) {
  await owner.call(reservationsApi.saveRules, {
    body: BookingRules.parse({
      online: true,
      orderAhead: true,
      spend: [{ id: rng.id(), minSpendFils: rng.pick([5_000, 20_000, 50_000]) }],
    }),
  })
}

interface Order {
  id: string
  number: number | string
  checks: { id: string; status: string; totals: { totalFils: number } }[]
}

/** What the day lends to these moves. */
export interface Lent {
  t: TestApp
  company: TestCompany
  till: Client
  rng: Random
  day(): string
  order(): Promise<Order>
  settleCheck(checkId: string): Promise<void>
  openChecks(orderId: string): Promise<{ id: string; openFils: number }[]>
  invoicesOf(orderId: string): Promise<void>
  record(method: string, amountFils: number, tipFils?: number): void
  noting<T>(call: () => Promise<T>): Promise<T>
  lines(count: number): { menuItemId: string; qty: number }[]
  settle(): Promise<void>
  note(text: string): void
  menu: { items: Record<string, string> }
  world: PayLaterWorld
}

export function onlineDay(lent: Lent) {
  const { t, company, till, rng, note, record } = lent
  const anyone = () => t.anonymous()
  const bookings: { id: string; name: string }[] = []
  let guests = 0

  const taken = (paymentId: string) =>
    t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('payments.payment')
        .select(['amountFils', 'method'])
        .where('id', '=', paymentId)
        .executeTakeFirstOrThrow(),
    )

  const payByLink = async () => {
    const order = await lent.order()
    const [check] = await lent.openChecks(order.id)
    if (!check || check.openFils < 700) return finish(order.id)
    const amountFils = rng.chance(0.4) ? rng.between(500, check.openFils - 200) : check.openFils
    const linkId = rng.id()
    await till.call(paymentsApi.createPayLink, {
      params: { id: linkId },
      body: { purpose: 'check', referenceId: check.id, amountFils, hours: 24, language: 'en' },
    })
    const links = await till.call(paymentsApi.payLinks, { query: { referenceId: check.id } })
    const token =
      links
        .find((l) => l.id === linkId)
        ?.url.split('/')
        .pop() ?? ''
    const { payUrl } = await anyone().call(paymentsApi.publicPayLinkPay, {
      params: { token },
      body: { language: 'en' },
    })
    const back = await payOnline(t, payUrl)
    const page = await anyone().call(paymentsApi.publicPayLink, {
      params: { token },
      query: { payment: new URL(back).searchParams.get('payment') ?? undefined },
    })
    if (page.state !== 'paid') throw new Error(`The payment link is ${page.state}`)
    record('online', amountFils)
    note(`paid ${amountFils} by a link, order ${order.number}`)
    await finish(order.id)
  }

  /** Whatever is still open on an order is paid at the till. */
  const finish = async (orderId: string) => {
    for (const check of await lent.openChecks(orderId)) await lent.settleCheck(check.id)
    await lent.invoicesOf(orderId)
  }

  const payLater = async () => {
    const order = await lent.order()
    const [check] = await lent.openChecks(order.id)
    const { url } = check ? await till.call(orderingApi.payQr, { params: { id: check.id } }) : { url: null }
    // Nothing to pay, or less than a pay-later company takes.
    if (!check || !url || check.openFils < 1_000) return finish(order.id)
    const phone = await openBill(t, url.split('/bill/')[1] ?? '')
    const provider = rng.pick(['tabby', 'tamara'] as const)
    const { paymentId } = await phone.call(phoneOrderApi.payBill, {
      body: { tipFils: 0, language: 'en', provider, phone: '050 123 4567' },
    })
    const attempt = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('payments.attempt')
        .select('providerRef')
        .where('id', '=', paymentId)
        .executeTakeFirstOrThrow(),
    )
    lent.world.worlds[provider].pay(attempt.providerRef ?? '')
    t.clock.advance({ seconds: 5 })
    const { state } = await phone.call(phoneOrderApi.checkPayment, { body: { paymentId } })
    if (state !== 'paid') throw new Error(`The ${provider} payment is ${state}`)
    const paid = await taken(paymentId)
    record(paid.method, paid.amountFils)
    note(`paid ${paid.amountFils} by ${provider}, order ${order.number}`)
    await finish(order.id)
  }

  /** A guest books for later today and pays for food ahead. */
  const bookAhead = async () => {
    const at = new Date(t.clock.now().getTime() + 3 * 3_600_000)
    at.setUTCMinutes(0, 0, 0)
    // Dubai is four hours ahead. Bookings are for the dining hours of the trading day.
    const hour = at.getUTCHours() + 4
    if (hour < 12 || hour > 21) return
    guests += 1
    const time = `${hour}:00`
    const made = await anyone()
      .call(reservationsApi.onlineBook, {
        params: { branchId: company.branchId },
        body: {
          date: lent.day(),
          time,
          partySize: 2,
          confirmedAge: 21,
          name: `Booker ${guests}`,
          phone: `05077700${String(10 + guests)}`,
          language: 'en',
          requestKey: rng.id(),
        },
      })
      .catch((error: { code: string }) => {
        if (error.code !== 'no_table_free') throw error
        return null
      })
    if (!made) return
    const { token } = made
    const { payUrl } = await anyone().call(reservationsApi.myOrderSend, {
      params: { token },
      body: {
        lines: [{ menuItemId: lent.menu.items.margherita ?? '', qty: rng.pick([1_000, 2_000]) }],
        readyAt: at.toISOString(),
        acceptRule: true,
        confirmedAge: 21,
        language: 'en',
      },
    })
    await payOnline(t, payUrl)
    await lent.settle()
    const { order } = await anyone().call(reservationsApi.myOrderAhead, { params: { token } })
    if (order?.state !== 'paid') throw new Error(`The order ahead is ${order?.state}`)
    record('online', order.totalFils)
    bookings.push({ id: token.split('.')[0] ?? '', name: `Booker ${guests}` })
    note(`booking ${guests} at ${time}, ${order.totalFils} paid ahead`)
  }

  const bookedGuestComes = async () => {
    const booking = bookings.shift()
    if (!booking) return
    if (rng.chance(0.4)) {
      // The venue cancels, and what was paid goes back by itself.
      await lent.noting(async () => {
        await till.call(reservationsApi.setStatus, {
          params: { id: booking.id },
          body: { action: 'cancel', waiveFee: true },
        })
        await lent.settle()
      })
      note('a booking with food paid ahead was cancelled by the venue')
      return
    }
    await till.call(reservationsApi.setStatus, { params: { id: booking.id }, body: { action: 'seat' } })
    await lent.settle()
    const { orders } = await till.call(orderingApi.board)
    const order = orders.find((o) => o.customerName?.split(' · ')[0] === booking.name)
    if (!order) throw new Error('The booked guest has no order')
    // Food paid ahead and already served leaves a closed bill: anything more is on the table's next one.
    if ((await till.call(orderingApi.order, { params: { id: order.id } })).status !== 'open') {
      note('a booked guest ate what was paid ahead')
      return
    }
    await idChecked(till, order.id)
    await till.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: lent.lines(rng.between(1, 3)), send: true },
    })
    // Short of the minimum, the till charges what is missing, or a manager lets it go.
    const short = await till.call(nightlifeApi.tillMinimum, { params: { id: order.id } })
    if (short && short.remainingFils > 0) {
      const action = rng.chance(0.8) ? 'charge' : 'waive'
      await till.call(nightlifeApi.tillShortfall, {
        params: { id: order.id },
        body: { action, ...(action === 'waive' ? { reason: 'Kitchen was slow' } : {}) },
      })
      note(`minimum spend ${action}d, ${short.remainingFils} short`)
    }
    await finish(order.id)
    note('a booked guest ate and paid the rest')
  }

  return { payByLink, payLater, bookAhead, bookedGuestComes, waiting: () => bookings.length }
}
