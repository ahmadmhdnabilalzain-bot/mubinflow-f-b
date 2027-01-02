import {
  guestOrderingApi,
  ledgerApi,
  nightlifeApi,
  type Order,
  orderingApi,
  paymentsApi,
  peopleApi,
} from '@mubinflow/contracts'
import { phoneAt } from '../guest-fixture.ts'
import type { Client } from '../harness.ts'
import { idChecked } from '../id-checked.ts'
import { payOnline } from '../payments-fixture.ts'
import { type Bought, COUPON, officeDay, clock as punch } from './office.ts'
import { onlineDay } from './online.ts'
import type { Random } from './random.ts'
import type { Venue } from './venue.ts'

/**
 * Plays a random trading day through the real endpoints, and keeps its own tally of the money that changed hands, as
 * a person beside the till with a notebook would.
 */

export interface Movement {
  day: string
  method: string
  amountFils: number
  tipFils: number
  refund: boolean
}

export interface Tally {
  /** Deliveries billed, less what suppliers gave back on the price. */
  bought: Bought
  /** What the payroll shares out of the tips. */
  payrollTipsFils: number
  /** No payroll was run: every tip is still owed to the staff. */
  noPayroll?: boolean
  /** What the notebook says is left on each gift card and credit code. */
  cards: { code: string; left: number }[]
  /** What this person's drawer should hold, shift by shift. */
  shifts: { id: string; day: string; cashFils: number }[]
  money: Movement[]
  log: string[]
}

const DAYS = ['2027-01-01', '2027-01-02'] as const

interface Card {
  code: string
  paymentId: string
  kind: 'gift_card' | 'store_credit' | 'pass'
  left: number
  used: boolean
}

export async function playDays(
  venue: Venue,
  rng: Random,
  actions = Number(process.env.MF_MONEY_ACTIONS ?? 8),
): Promise<Tally> {
  const { t, company, menu, till, clock } = venue
  /** The back office, for what is only done in the cloud. */
  const office: Client = company.owner
  const tally: Tally = venue.tally
  const cards: Card[] = []
  const deposits: { id: string; left: number }[] = []
  const invoices: string[] = []
  const tabs: string[] = []
  const walkedOut: string[] = []
  let day: string = DAYS[0]
  const { coinFils: coin } = (await till.call(paymentsApi.till)).settings

  const note = (text: string) => tally.log.push(`${t.clock.now().toISOString().slice(5, 16)} ${text}`)
  const shift = () => tally.shifts.at(-1) as Tally['shifts'][number]
  const record = (method: string, amountFils: number, tipFils = 0, refund = false) => {
    tally.money.push({ day, method, amountFils, tipFils, refund })
    if (method === 'cash') shift().cashFils += (refund ? -1 : 1) * (amountFils + tipFils)
  }
  const office_ = officeDay(rng, venue.office, till, office, tally.bought)
  const clockAs = (kind: 'in' | 'out') => punch(t, till, company, venue.office.waiter, kind)
  const tip = () => (rng.chance(0.3) ? rng.pick([100, 200, 500, 1_000]) : 0)

  const openShift = async () => {
    await clockAs('in')
    const floatFils = 50_000
    const opened = await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils } })
    tally.shifts.push({ id: opened.id, day, cashFils: floatFils })
  }

  const closeShift = async () => {
    const { id, cashFils } = shift()
    const counted = await till.call(paymentsApi.countShift, {
      params: { id },
      body: {
        notes: [
          { fils: 100_000, count: Math.floor(cashFils / 100_000) },
          { fils: 1, count: cashFils % 100_000 },
        ],
      },
    })
    if (counted.differenceFils !== 0) {
      throw new Error(`Drawer of ${day} is ${counted.differenceFils} fils off the notebook`)
    }
    await till.call(paymentsApi.closeShift, {
      params: { id },
      body: { toSafeFils: Math.max(0, cashFils - 50_000) },
    })
    clock.advance({ minutes: 20 })
    await clockAs('out')
    // What went to the safe has left this drawer.
    shift().cashFils = Math.min(cashFils, 50_000)
  }

  const lines = (count: number) =>
    Array.from({ length: count }, () => {
      const item = rng.pick(['margherita', 'latte', 'mojito'] as const)
      return {
        menuItemId: menu.items[item],
        qty: rng.pick([1_000, 1_000, 2_000, 3_000]),
        ...(item === 'latte' ? { options: [{ optionId: menu.options['Full fat'] ?? '' }] } : {}),
      }
    })

  const read = (id: string) => till.call(orderingApi.order, { params: { id } })

  /** A bill at the counter or a table, with what can happen to it before the money. */
  const order = async (): Promise<Order> => {
    const table = rng.chance(0.5) ? rng.pick(venue.tables) : null
    const opened = await till.call(orderingApi.openOrder, {
      body: table ? { channel: 'waiter', tableIds: [table], covers: 2 } : { channel: 'counter' },
    })
    await idChecked(till, opened.id)
    let full = await till.call(orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: lines(rng.between(1, 4)), send: true },
    })
    const sent = () => full.lines.filter((l) => !l.cancel)
    if (sent().length > 1 && rng.chance(0.2)) {
      const line = rng.pick(sent())
      note(`void a line of order ${full.number}`)
      await till.call(orderingApi.cancelLine, {
        params: { id: line.id },
        body: { reason: 'Changed their mind', made: rng.chance(0.5) },
      })
      full = await read(opened.id)
    }
    if (rng.chance(0.15)) {
      note(`coupon on order ${full.number}`)
      await till.call(orderingApi.addCode, { params: { id: opened.id }, body: { code: COUPON } })
      full = await read(opened.id)
    }
    if (rng.chance(0.25)) {
      const kind = rng.pick(['percent', 'amount', 'free'] as const)
      const line = kind === 'free' || rng.chance(0.4) ? rng.pick(sent()) : null
      note(`${kind} discount on order ${full.number}`)
      await till
        .call(orderingApi.addDiscount, {
          params: { id: opened.id },
          body: {
            lineId: line?.id ?? null,
            kind,
            value:
              kind === 'percent'
                ? rng.pick([500, 1_000, 5_000])
                : kind === 'amount'
                  ? rng.pick([25, 300, 700])
                  : 0,
            reason: 'Regular guest',
          },
        })
        // A long evening can use up what may be given away in a night: the till says no, and the bill stands.
        .catch((error: { code: string }) => {
          if (error.code !== 'comp_limit') throw error
          note('no more may be given away tonight')
        })
      full = await read(opened.id)
    }
    if (rng.chance(0.2) && full.checks.length === 1 && (full.checks[0]?.openFils ?? 0) > 500) {
      const open = full.checks[0]?.openFils ?? 0
      const by = rng.pick(['even', 'amount'] as const)
      note(`split order ${full.number} by ${by}`)
      const part = rng.between(100, open - 100)
      await till.call(orderingApi.split, {
        params: { id: opened.id },
        body: by === 'even' ? { by, ways: rng.between(2, 3) } : { by, amounts: [part, open - part] },
      })
      full = await read(opened.id)
    }
    return full
  }

  const view = (checkId: string) => till.call(paymentsApi.check, { params: { id: checkId } })

  /** Pays one check off, sometimes in two goes and by two ways. */
  const settle = async (checkId: string) => {
    for (let go = 0; go < 6; go++) {
      const check = await view(checkId)
      const open = check.openFils
      if (open <= 0) {
        if (check.invoiceId === null) await till.call(orderingApi.closeFree, { params: { id: checkId } })
        return
      }
      const params = { id: checkId }
      const paymentId = rng.id()
      const part = go === 0 && open > 600 && rng.chance(0.15) ? rng.between(200, open - 200) : open
      const ways = ['cash', 'cash', 'card', 'card', 'house_account', 'bank_transfer', 'staff_meal']
      const card = cards.find((c) => c.left > 0 && c.kind !== 'pass')
      if (card) ways.push(card.kind, card.kind, card.kind)
      const deposit = deposits.find((d) => d.left > 0)
      if (deposit) ways.push('deposit', 'deposit', 'deposit')
      const pass = cards.find((c) => c.left > 0 && c.kind === 'pass')
      if (pass && go === 0) ways.push('pass', 'pass', 'pass')
      const method = rng.pick(ways)

      if (method === 'pass' && pass) {
        try {
          await till.call(paymentsApi.usePass, { params, body: { paymentId, code: pass.code } })
        } catch (error) {
          // Nothing on this bill is covered by the pass.
          // One use for each covered drink, so the notebook learns here that it is used up.
          if ((error as { code: string }).code === 'balance_too_low') pass.left = 0
          else if (!['pass_item_missing', 'pass_before_split'].includes((error as { code: string }).code))
            throw error
          continue
        }
        const after = await view(checkId)
        const taken = after.payments.find((p) => p.id === paymentId)
        if (!taken) throw new Error('The pass payment is not on the bill')
        record('pass', taken.amountFils)
        pass.used = true
        pass.left -= 1
        note(`pass used for ${taken.amountFils}`)
        continue
      }
      if (method === 'card') {
        const tipFils = tip()
        await till.call(paymentsApi.startCard, { params, body: { paymentId, amountFils: part, tipFils } })
        const approved = rng.chance(0.9)
        await till.call(paymentsApi.cardResult, {
          params: { id: paymentId },
          body: { result: approved ? 'approved' : 'declined' },
        })
        if (approved) record('card', part, tipFils)
        continue
      }
      if (method === 'cash') {
        const amountFils = part === open ? check.cashDueFils : part
        const tipFils = tip()
        await till.call(paymentsApi.pay, { params, body: { paymentId, method, amountFils, tipFils } })
        record('cash', amountFils, tipFils)
        continue
      }
      if ((method === 'gift_card' || method === 'store_credit') && card) {
        const amountFils = Math.min(card.left, part)
        await till.call(paymentsApi.pay, { params, body: { paymentId, method, amountFils, code: card.code } })
        card.left -= amountFils
        card.used = true
        record(method, amountFils)
        continue
      }
      if (method === 'deposit' && deposit) {
        const amountFils = Math.min(deposit.left, part)
        await till.call(paymentsApi.pay, {
          params,
          body: { paymentId, method, amountFils, depositId: deposit.id },
        })
        deposit.left -= amountFils
        record('deposit', amountFils)
        continue
      }
      await till.call(paymentsApi.pay, {
        params,
        body: {
          paymentId,
          method: method as 'house_account',
          amountFils: part,
          detail: 'Creek Offices',
          ...(method === 'house_account' ? { accountId: venue.accountId } : {}),
        },
      })
      record(method, part)
    }
    throw new Error('A check was not paid off in six goes')
  }

  const sale = async () => {
    const full = await order()
    for (const check of full.checks.filter((c) => c.status === 'open')) await settle(check.id)
    const done = await read(full.id)
    // A bill comped to nothing was paid by nobody: the till has nothing of it to give back.
    for (const check of done.checks) {
      if (check.invoiceId && check.totals.totalFils > 0) invoices.push(check.invoiceId)
    }
    note(`sale, order ${full.number}`)
  }

  const guestSale = async () => {
    if (!venue.guests) return sale()
    const guest = await phoneAt(t, company, rng.pick(venue.tables))
    const wanted = lines(rng.between(1, 2)).filter((l) => l.menuItemId !== menu.items.mojito)
    if (wanted.length === 0) return
    await guest.call(guestOrderingApi.send, { body: { lines: wanted } })
    const tipFils = tip()
    let started: { paymentId: string; payUrl: string }
    try {
      started = await guest.call(guestOrderingApi.pay, {
        body: { pay: { what: 'all' }, tipFils, language: 'en' },
      })
    } catch (error) {
      // The table may already carry a bill somebody else is paying.
      note(`guest could not pay: ${(error as { code: string }).code}`)
      return
    }
    await payOnline(t, started.payUrl)
    await venue.settle()
    const paid = await guest.call(guestOrderingApi.payment, { params: { id: started.paymentId } })
    if (paid.state !== 'paid') throw new Error(`The guest's payment is ${paid.state}`)
    const row = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('payments.payment')
        .select(['amountFils', 'tipFils', 'invoiceId'])
        .where('id', '=', started.paymentId)
        .executeTakeFirstOrThrow(),
    )
    record('online', row.amountFils, row.tipFils)
    if (row.invoiceId) invoices.push(row.invoiceId)
    note(`guest paid ${row.amountFils} online`)
  }

  /** Money can go back onto a card it came from: the notebook reads what each one holds now. */
  const reread = async () => {
    for (const c of cards.filter((c) => c.kind !== 'pass')) {
      c.left = (await till.call(paymentsApi.giftCard, { body: { code: c.code } })).balanceFils
    }
  }

  /** Money back for some or all of a bill, at the till. */
  const refund = async () => {
    if (invoices.length === 0) return
    const invoiceId = rng.pick(invoices)
    const seen = await till.call(paymentsApi.refundView, { params: { id: invoiceId } })
    const open = seen.invoice.lines.filter((l) => (seen.left[l.lineId] ?? 0) > 0)
    if (open.length === 0) return
    const chosen = rng.chance(0.4) ? open : [rng.pick(open)]
    const back = { lines: chosen.map((l) => ({ lineId: l.lineId })), tips: rng.chance(0.2) }
    const preview = await till.call(paymentsApi.refundPreview, { params: { id: invoiceId }, body: back })
    const result = await till.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: rng.id(), reason: 'Cold food', cardDone: true, ...back },
    })
    const announced = preview.parts.reduce((s, p) => s + p.amountFils + p.tipFils, 0)
    const inCash = preview.parts.filter((p) => p.method === 'cash')
    const cash = inCash.reduce((s, p) => s + p.amountFils + p.tipFils, 0)
    // Only cash is rounded, to the coin, and the till says what to hand over.
    if (result.totalFils - announced !== result.cashFils - (inCash.length ? cash : 0)) {
      throw new Error('A refund gave back something other than it announced')
    }
    if (result.cashFils % coin !== 0) throw new Error(`There is no coin for ${result.cashFils} fils`)
    for (const p of preview.parts.filter((p) => p.method !== 'cash')) {
      record(p.method, p.amountFils, p.tipFils, true)
    }
    if (inCash.length) {
      const tipFils = inCash.reduce((s, p) => s + p.tipFils, 0)
      record('cash', result.cashFils - tipFils, tipFils, true)
    }
    // Part of a gift card goes back on a new card.
    if (result.code) {
      const card = await till.call(paymentsApi.giftCard, { body: { code: result.code } })
      cards.push({ code: result.code, paymentId: '', kind: card.kind, left: card.balanceFils, used: true })
    }
    await reread()
    note(`refund ${result.totalFils} on ${seen.invoice.number}`)
  }

  /** Writes in the notebook whatever a call gave back. */
  const noting = async <T>(call: () => Promise<T>): Promise<T> => {
    const rows = () =>
      t.as(company, (ctx) =>
        ctx.tx
          .selectFrom('payments.refund')
          .select(['id', 'method', 'amountFils', 'tipFils', 'roundingFils'])
          .execute(),
      )
    const seen = new Set((await rows()).map((r) => r.id))
    const result = await call()
    for (const r of (await rows()).filter((r) => !seen.has(r.id))) {
      // Cash handed back is rounded to a coin; the difference is written beside it.
      record(r.method, r.amountFils + r.roundingFils, r.tipFils, true)
    }
    return result
  }

  /** The same from the back office: a credit note now, the money when somebody is at the till. */
  const officeRefund = async () => {
    // A walked-out bill can be wrong too: its debt comes down with the credit note.
    const walked = walkedOut.length > 0 && rng.chance(0.4)
    if (!walked && invoices.length === 0) return
    await correct(rng.pick(walked ? walkedOut : invoices), walked)
  }

  const correct = async (invoiceId: string, walked: boolean) => {
    const seen = await till.call(paymentsApi.refundView, { params: { id: invoiceId } })
    const open = seen.invoice.lines.filter((l) => (seen.left[l.lineId] ?? 0) > 0)
    if (open.length === 0) return
    // What comes off an account or a deposit is written at once.
    const { owedFils, number } = await noting(() =>
      till.call(paymentsApi.creditInvoice, {
        params: { id: invoiceId },
        body: { refundId: rng.id(), reason: 'Complaint', lines: [{ lineId: rng.pick(open).lineId }] },
      }),
    )
    note(`credit note ${number}${walked ? ' on a walk-out' : ''}, ${owedFils} owed`)
  }

  const handOver = async () => {
    const [owed] = await till.call(paymentsApi.owedRefunds)
    if (!owed) return
    const result = await noting(() =>
      till.call(paymentsApi.giveOwed, { params: { id: owed.id }, body: { cardDone: true } }),
    )
    if (result.code) {
      const card = await till.call(paymentsApi.giftCard, { body: { code: result.code } })
      cards.push({ code: result.code, paymentId: '', kind: card.kind, left: card.balanceFils, used: true })
    }
    await reread()
    note(`handed over ${result.totalFils}`)
  }

  const sellValue = async () => {
    const kind = rng.pick(['gift_card', 'gift_card', 'store_credit', 'pass'] as const)
    const method = rng.pick(['cash', 'card', 'bank_transfer'] as const)
    const paymentId = rng.id()
    const amountFils = kind === 'pass' ? rng.pick([6_000, 9_990]) : rng.pick([5_000, 10_000, 7_777])
    const sold = await till.call(paymentsApi.sellValue, {
      body: {
        paymentId,
        kind,
        amountFils,
        method,
        ...(kind === 'store_credit' ? { guestId: venue.guestId } : {}),
        ...(kind === 'pass' ? { uses: 5, menuItemIds: [menu.items.latte] } : {}),
      },
    })
    cards.push({ code: sold.code, paymentId, kind, left: kind === 'pass' ? 5 : amountFils, used: false })
    record(method, amountFils)
    note(`sold ${kind} ${amountFils} by ${method}`)
  }

  const takeBackCard = async () => {
    const card = cards.find((c) => c.paymentId && !c.used)
    if (!card) return
    await noting(() =>
      till.call(paymentsApi.refundValue, {
        params: { id: card.paymentId },
        body: { refundId: rng.id(), reason: 'Not wanted', cardDone: true },
      }),
    )
    card.left = 0
    card.used = true
    note(`gave back a ${card.kind}`)
  }
  const takeDeposit = async () => {
    const paymentId = rng.id()
    const method = rng.pick(['cash', 'card'] as const)
    const amountFils = rng.pick([2_000, 5_000, 10_000])
    await till.call(paymentsApi.takeDeposit, {
      body: { paymentId, method, amountFils, detail: 'Saturday party' },
    })
    deposits.push({ id: paymentId, left: amountFils })
    record(method, amountFils)
    note(`deposit ${amountFils}`)
  }

  const returnDeposit = async () => {
    const [deposit] = await till.call(paymentsApi.deposits)
    if (!deposit) return
    await noting(() =>
      till.call(paymentsApi.refundDeposit, {
        params: { id: deposit.id },
        body: { refundId: rng.id(), reason: 'Cancelled', cardDone: true },
      }),
    )
    const mine = deposits.find((d) => d.id === deposit.id)
    if (mine) mine.left = 0
    note(`deposit ${deposit.leftFils} returned`)
  }

  /** A tip the guest wrote on the card slip, keyed in afterwards. */
  const slipTip = async () => {
    const open = await till.call(paymentsApi.cardTips)
    if (open.length === 0) return
    const tipFils = rng.pick([300, 1_000])
    try {
      await till.call(paymentsApi.addCardTip, {
        params: { id: rng.pick(open).paymentId },
        body: { adjustId: rng.id(), tipFils },
      })
    } catch (error) {
      // A tip above the bill itself is taken for a mistake in reading the slip.
      if ((error as { code: string }).code !== 'tip_large') throw error
      return
    }
    record('card', 0, tipFils)
    note(`tip ${tipFils} from a slip`)
  }

  const online = venue.world
    ? onlineDay({
        t,
        company,
        till,
        rng,
        day: () => day,
        order,
        settleCheck: settle,
        openChecks: async (id) => {
          const full = await read(id)
          const open = []
          for (const check of full.checks.filter((c) => c.status === 'open')) {
            open.push({ id: check.id, openFils: (await view(check.id)).openFils })
          }
          return open
        },
        invoicesOf: async (id) => {
          for (const check of (await read(id)).checks) {
            if (check.invoiceId && check.totals.totalFils > 0) invoices.push(check.invoiceId)
          }
        },
        record,
        noting,
        note,
        lines,
        settle: () => venue.settle(),
        menu,
        world: venue.world,
      })
    : null

  const moveCash = async () => {
    const kind = rng.pick(['pay_in', 'pay_out', 'safe_drop', 'bank_deposit'] as const)
    const amountFils = rng.pick([500, 1_000, 2_500])
    if (kind !== 'pay_in' && shift().cashFils < amountFils) return
    await till.call(paymentsApi.drawer, { body: { kind, amountFils, reason: 'For the day' } })
    shift().cashFils += (kind === 'pay_in' ? 1 : -1) * amountFils
    note(`${kind} ${amountFils}`)
  }

  const walkOut = async () => {
    const tab = await till.call(nightlifeApi.openTab, { body: { name: `Table guest ${tabs.length + 1}` } })
    tabs.push(tab.id)
    await idChecked(till, tab.orderId)
    await till.call(orderingApi.addLines, {
      params: { id: tab.orderId },
      body: { lines: lines(2), send: true },
    })
    const left = await till.call(nightlifeApi.walkOut, { params: { id: tab.id }, body: {} })
    const done = await read(tab.orderId)
    for (const check of done.checks) if (check.invoiceId) walkedOut.push(check.invoiceId)
    // What was walked out on is owed, and the till tells it as put on account.
    record('house_account', left.outstandingFils)
    note(`walk-out owing ${left.outstandingFils}`)
    // Somebody sees at once that a dish on it was wrong.
    const [wrong] = done.checks.flatMap((c) => c.invoiceId ?? [])
    if (wrong && rng.chance(0.4)) await correct(wrong, true)
  }

  const collect = async () => {
    await venue.settle()
    const [account] = await office.call(ledgerApi.houseAccounts)
    const owes = account?.owedFils ?? 0
    if (!account || owes <= 0) return
    const amountFils = rng.chance(0.5) ? owes : rng.between(1, owes)
    await office.call(ledgerApi.receiveFromAccount, {
      params: { id: account.id },
      body: { date: day, method: 'bank', amountFils, reference: 'TRF' },
    })
    note(`account paid ${amountFils} to the bank`)
  }

  const subscribe = async () => {
    const method = rng.pick(['cash', 'card'] as const)
    const code = await office_.subscribe(method)
    cards.push({ code, paymentId: '', kind: 'pass', left: venue.office.planUses, used: false })
    record(method, venue.office.planFils)
    note(`subscription ${venue.office.planFils} by ${method}`)
  }
  const supplierBill = async () => {
    await office_.supplierBill(day)
    note('supplier bill')
  }
  const priceCredit = async () => {
    await venue.settle()
    await office_.priceCredit(day)
    note('price credit')
  }
  const paySupplier = async () => {
    await venue.settle()
    await office_.paySupplier(day)
    note('supplier paid')
  }

  const moves: [number, () => Promise<void>][] = [
    [30, sale],
    [8, guestSale],
    [10, refund],
    [5, officeRefund],
    [5, handOver],
    [7, sellValue],
    [3, takeBackCard],
    [5, takeDeposit],
    [2, returnDeposit],
    [5, moveCash],
    [3, walkOut],
    [3, collect],
    [4, slipTip],
    [3, subscribe],
    [4, supplierBill],
    [2, priceCredit],
    [2, paySupplier],
    // A guest's own phone: only where it can reach the server.
    ...(online
      ? ([
          [5, online.payByLink],
          [5, online.payLater],
          [4, online.bookAhead],
          [6, online.bookedGuestComes],
        ] as [number, () => Promise<void>][])
      : []),
  ]
  // Only where a test asks for more, so that a seed plays the same day as ever without it.
  moves.push(...(venue.extra?.({ record, note, order, tip, settle, invoices }) ?? []))
  const total = moves.reduce((s, [w]) => s + w, 0)
  const move = async () => {
    let roll = rng.between(1, total)
    for (const [weight, action] of moves) {
      roll -= weight
      if (roll <= 0) return action()
    }
  }

  // Noon to the evening, then past midnight before the drawer is closed: the same trading day.
  clock.set('2027-01-01T08:00:00Z')
  await openShift()
  // The kitchen has something to cook from before anything is sold.
  for (const ingredientId of venue.office.ingredients) await office_.supplierBill(day, ingredientId, 100)
  await venue.settle()
  // With a server in the venue, the afternoon is played with the line to the cloud down.
  await venue.line?.down()
  for (let i = 0; i < actions; i++) {
    if (i === Math.ceil(actions / 2)) await venue.line?.up()
    clock.advance({ minutes: rng.between(3, 40) })
    await move()
  }
  clock.set('2027-01-01T19:55:00Z')
  // Whoever booked for tonight has arrived by now.
  while (online?.waiting()) await online.bookedGuestComes()
  await sale()
  clock.set('2027-01-01T20:10:00Z')
  await sale()
  await refund()
  await closeShift()
  await venue.settle()

  day = DAYS[1]
  clock.set('2027-01-02T08:00:00Z')
  await openShift()
  // Yesterday's bills are given back today too.
  await refund()
  await officeRefund()
  for (let i = 0; i < actions / 2; i++) {
    clock.advance({ minutes: rng.between(3, 40) })
    await move()
  }
  await handOver()
  // The day is closed with the line down again: the cloud hears of it afterwards.
  await venue.line?.down()
  await closeShift()
  await venue.line?.up()
  await venue.settle()
  // The month's tips are shared out and the wages paid.
  const draft = await office.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
  tally.payrollTipsFils = draft.lines
    .flatMap((l) => l.earnings)
    .filter((e) => e.kind === 'tips')
    .reduce((s, e) => s + e.amountFils, 0)
  await office.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: draft.netFils } })
  await office.call(peopleApi.markPaid, { params: { id: draft.id }, body: { paidOn: '2027-01-02' } })
  // The early job of the next morning brings the worth of the stock into the books.
  await venue.settle()
  clock.set('2027-01-03T03:00:00Z')
  await venue.night()
  await venue.settle()
  tally.cards = cards.filter((c) => c.kind !== 'pass').map(({ code, left }) => ({ code, left }))
  return tally
}
