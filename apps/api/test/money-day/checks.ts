import {
  guestsApi,
  insightsApi,
  ledgerApi,
  paymentsApi,
  type ReportKind,
  stockApi,
  taxApi,
} from '@mubinflow/contracts'

import { expect } from 'vitest'
import type { Client } from '../harness.ts'
import type { Tally } from './day.ts'
import type { Venue } from './venue.ts'

/** Every place that tells what happened to the money, set beside the others and beside the notebook, to the fils. */

const FROM = '2027-01-01'
const TO = '2027-01-02'
/** The end of the month, which is where the payroll is booked. */
const CLOSED = '2027-01-31'

const add = (into: Record<string, number>, key: string, fils: number) => {
  into[key] = (into[key] ?? 0) + fils
}
const clean = (sums: Record<string, number>) =>
  Object.fromEntries(Object.entries(sums).filter(([, v]) => v !== 0))

/** Invoices and credit notes of the two days, as the tax module tells them. */
export async function papers(who: Client) {
  const invoices = []
  let cursor: string | undefined
  do {
    const page = await who.call(taxApi.listInvoices, {
      query: { from: FROM, to: TO, limit: 100, ...(cursor ? { cursor } : {}) },
    })
    invoices.push(...page.items)
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  const details = []
  for (const row of invoices) details.push(await who.call(taxApi.getInvoice, { params: { id: row.id } }))
  return details
}

export async function figures(who: Client) {
  const details = await papers(who)
  const sold = { net: 0, service: 0, fee: 0, vat: 0, total: 0, rounding: 0 }
  const credited = { net: 0, service: 0, fee: 0, vat: 0, total: 0, rounding: 0 }
  for (const { invoice, creditNotes } of details) {
    for (const [sum, document] of [
      [sold, invoice] as const,
      ...creditNotes.map((n) => [credited, n] as const),
    ]) {
      sum.net += document.totals.netFils
      sum.service += document.totals.serviceChargeFils
      sum.fee += document.totals.municipalityFeeFils
      sum.vat += document.totals.vatFils
      sum.total += document.totals.totalFils
      sum.rounding += document.totals.roundingFils
    }
  }
  const { trialBalance } = await who.call(ledgerApi.statements, { query: { from: FROM, to: CLOSED } })
  const books: Record<string, number> = {}
  for (const a of trialBalance) add(books, a.name, a.debitFils - a.creditFils)
  const vat = await who.call(taxApi.vatReturn, { query: { from: FROM, to: '2027-03-31' } })
  const boxes = vat.boxes.filter((b) => /^1[a-g]$/.test(b.box))
  return {
    details,
    sold,
    credited,
    books: clean(books),
    vatReturn: {
      vat: boxes.reduce((s, b) => s + b.vatFils, 0),
      amount: boxes.reduce((s, b) => s + b.amountFils, 0),
    },
  }
}

export async function check(venue: Venue, tally: Tally): Promise<void> {
  const who = venue.company.owner
  const { details, sold, credited, books, vatReturn } = await figures(who)
  const net = (key: keyof typeof sold) => sold[key] - credited[key]

  // Each invoice is paid by exactly what is on it.
  for (const { invoice } of details) {
    const paid = invoice.payments.reduce((s, p) => s + p.amountFils, 0)
    expect(paid, `payments on ${invoice.number}`).toBe(invoice.totals.totalFils)
  }

  // Day reports against the notebook, and each drawer adds up.
  for (const day of [FROM, TO]) {
    const report = await who.call(paymentsApi.dayReport, { params: { day } })
    for (const [side, refund] of [
      [report.taken, false],
      [report.givenBack, true],
    ] as const) {
      const noted: Record<string, number> = {}
      for (const m of tally.money.filter((m) => m.day === day && m.refund === refund)) {
        add(noted, m.method, m.amountFils + m.tipFils)
      }
      const told: Record<string, number> = {}
      for (const line of side) add(told, line.method, line.amountFils + line.tipFils)
      expect(clean(told), `${refund ? 'given back' : 'taken'} on ${day}`).toEqual(clean(noted))
    }
    const c = report.cash
    expect(
      c.floatFils +
        c.salesFils +
        c.aheadFils +
        c.tipsFils -
        c.refundsFils +
        c.payInFils -
        c.payOutFils -
        c.droppedFils,
      `drawer lines on ${day}`,
    ).toBe(c.expectedFils)
    // A day with no shift has no count.
    expect(c.countedFils ?? 0, `count on ${day}`).toBe(c.expectedFils)
    // One drawer, however many shifts: it started with the first float, and with what later shifts had to add.
    const shifts = tally.shifts.filter((s) => s.day === day)
    const added = shifts
      .slice(1)
      .reduce((sum, _, i) => sum + Math.max(0, 50_000 - (shifts[i]?.cashFils ?? 0)), 0)
    if (shifts.length) expect(c.floatFils, `float on ${day}`).toBe(50_000 + added)
  }

  // No tip is offered on a card payment that was given back.
  for (const offered of await who.call(paymentsApi.cardTips)) {
    const { back } = await venue.t.as(venue.company, (ctx) =>
      ctx.tx
        .selectFrom('payments.refund')
        .select((eb) => eb.fn.coalesce(eb.fn.sum<string>('amountFils'), eb.lit(0)).as('back'))
        .where('paymentId', '=', offered.paymentId)
        .executeTakeFirstOrThrow(),
    )
    expect(Number(back), `tip offered on ${offered.invoiceNumber}`).toBeLessThan(offered.amountFils)
  }

  // The VAT return against the papers.
  expect(vatReturn.vat, 'VAT return').toBe(net('vat'))
  expect(vatReturn.amount, 'VAT return, amounts').toBe(net('total') - net('vat') - net('rounding'))

  // The books: balanced, and each account says what its source says.
  const book = (name: string) => books[name] ?? 0
  expect(
    Object.values(books).reduce((s, x) => s + x, 0),
    'trial balance',
  ).toBe(0)
  const income = ['Food sales', 'Drink sales', 'Alcohol sales', 'Shisha sales', 'Other sales']
  expect(0 - income.reduce((s, n) => s + book(n), 0), 'sales in the books').toBe(net('net'))
  expect(0 - book('Service charge'), 'service charge').toBe(net('service'))
  expect(0 - book('Municipality and tourism fees to pay'), 'fees').toBe(net('fee'))
  expect(0 - book('VAT collected on sales'), 'VAT in the books').toBe(net('vat'))

  const byMethod: Record<string, number> = {}
  let tips = 0
  for (const m of tally.money) {
    const sign = m.refund ? -1 : 1
    add(byMethod, m.method, sign * (m.amountFils + m.tipFils))
    tips += sign * m.tipFils
  }
  // Card and online tips go through the payroll. Cash tips were taken by whoever received them.
  const cashTips = tally.money
    .filter((m) => m.method === 'cash')
    .reduce((s, m) => s + (m.refund ? -m.tipFils : m.tipFils), 0)
  expect(tally.payrollTipsFils, 'tips in the payroll').toBe(
    tally.noPayroll ? 0 : Math.max(0, tips - cashTips),
  )
  expect(0 - book('Tips belonging to staff'), 'tips owed').toBe(tips - tally.payrollTipsFils)
  expect(book('Wages to pay'), 'wages').toBe(0)

  // Bought, owed to the supplier and on the shelf.
  const bills = await who.call(ledgerApi.openBills)
  // More credited than is left to pay shows in the books only, until the next bill takes it.
  expect(Math.max(0, 0 - book('Owed to suppliers')), 'owed to suppliers').toBe(
    bills.reduce((s, b) => s + b.openFils, 0),
  )
  expect(book('VAT to claim back'), 'input VAT').toBe(tally.bought.vatFils)
  const claimed = (await who.call(taxApi.vatReturn, { query: { from: FROM, to: '2027-03-31' } })).boxes.find(
    (b) => b.box === '9',
  )
  expect(claimed?.vatFils ?? 0, 'input VAT on the return').toBe(tally.bought.vatFils)
  expect(claimed?.amountFils ?? 0, 'purchases on the return').toBe(tally.bought.netFils)
  const shelf = (await who.call(stockApi.list)).reduce((s, i) => s + (i.valueFils ?? 0), 0)
  // Each ingredient's worth is rounded to a fils by itself.
  expect(Math.abs(book('Food and drink in stock') - shelf), `stock ${shelf}`).toBeLessThanOrEqual(2)
  expect(book('Goods received, bill not yet in'), 'goods without a bill').toBe(0)
  expect(book('Card payments on the way to the bank'), 'card money').toBe(byMethod.card ?? 0)
  expect(book('Online payments on the way to the bank'), 'online money').toBe(byMethod.online ?? 0)

  const deposits = await who.call(paymentsApi.deposits)
  expect(0 - book('Guest deposits not yet used'), 'deposits held').toBe(
    deposits.reduce((s, d) => s + d.leftFils, 0),
  )
  const { liability } = await who.call(guestsApi.loyaltySetup)
  expect(0 - book('Gift cards not yet used'), 'gift cards and passes').toBe(
    liability.giftCardFils + liability.passFils,
  )
  expect(0 - book('Guest credit not yet used'), 'store credit').toBe(liability.storeCreditFils)

  const accounts = await who.call(ledgerApi.houseAccounts)
  const accountsOwe = accounts.reduce((s, a) => s + a.owedFils, 0)
  const walkedOut = await venue.t.as(venue.company, async (ctx) => {
    const rows = await ctx.tx
      .selectFrom('nightlife.walkOutDebt')
      .select('amountFils')
      .where('state', '=', 'owed')
      .execute()
    return rows.reduce((s, r) => s + Number(r.amountFils), 0)
  })
  expect(book('Owed by account customers'), 'customers owe').toBe(accountsOwe + walkedOut)

  const owed = await who.call(paymentsApi.owedRefunds)
  expect(0 - book('Bills not yet matched to a payment'), 'still to give back').toBe(
    owed.reduce((s, o) => s + o.owedFils, 0),
  )

  // Every card holds what the notebook says.
  for (const card of tally.cards) {
    const { balanceFils } = await who.call(paymentsApi.giftCard, { body: { code: card.code } })
    expect(balanceFils, `card ${card.code}\n${tally.log.join('\n')}`).toBe(card.left)
  }

  // The owner's reports.
  const report = (kind: ReportKind) =>
    who.call(insightsApi.report, { params: { report: kind }, query: { from: FROM, to: TO } })
  const days = await report('days')
  const column = (key: string) => days.totals[days.columns.findIndex((c) => c.key === key)] as number
  for (const key of ['net', 'vat', 'total', 'service', 'fee', 'rounding'] as const) {
    expect(column(key), `report ${key}`).toBe(net(key))
  }
  const methods = await report('methods')
  const amountAt = methods.columns.findIndex((c) => c.key === 'amount')
  // Money still owed on a credit note has not gone back by any way yet.
  const stillOwed = owed.reduce((s, o) => s + o.owedFils, 0)
  expect(Number(methods.totals[amountAt]) - stillOwed, 'report by way of paying').toBe(net('total'))
}

/** The year is closed as the accountant would: January's figures stay, and February starts from nothing. */
export async function checkYearEnd(venue: Venue, who: Client = venue.company.owner) {
  const january = { from: FROM, to: CLOSED }
  const before = await who.call(ledgerApi.statements, { query: january })
  const settings = await who.call(ledgerApi.settings)
  await who.call(ledgerApi.saveSettings, { body: { ...settings, yearEndMonth: 1 } })
  venue.clock.set('2027-02-02T08:00:00Z')
  const accountant = await venue.accountant()
  await accountant.call(ledgerApi.closeYear, { body: { yearEnd: CLOSED } })
  await venue.settle()
  const after = await accountant.call(ledgerApi.statements, { query: january })
  expect(after.profitFils, 'profit of the closed year').toBe(before.profitFils)
  expect(after.profitAndLoss, 'its profit and loss').toEqual(before.profitAndLoss)
  const february = await accountant.call(ledgerApi.statements, {
    query: { from: '2027-02-01', to: '2027-02-02' },
  })
  expect(february.profitFils, 'profit of the new year so far').toBe(0)
  const total = february.trialBalance.reduce((sum, a) => sum + a.debitFils - a.creditFils, 0)
  expect(total, 'books balance after the close').toBe(0)
}
