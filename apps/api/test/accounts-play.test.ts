import {
  channelsApi,
  identityApi,
  ledgerApi,
  nightlifeApi,
  type OrderLineRequest,
  orderingApi,
  paymentsApi,
  peopleApi,
  purchasingApi,
  taxApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliver, margherita, orderMessage, seedApp } from './channels-fixture.ts'
import { seedTables } from './floor-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/**
 * The accountant's play: one quarter of a restaurant with a bar, January to March 2027, through the calls the screens
 * use, and every figure worked out by hand beside it. Dubai, registered for VAT, menu prices include VAT, no service
 * charge or fee. Margherita 45.00, latte 20.00, mojito 55.00. Money below is in fils.
 */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let owner: Client
let tables: string[]
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = newId
let email = ''

/** A month later the owner signs in again. */
async function on(iso: string) {
  await t.drainEvents()
  t.clock.set(iso)
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  owner = new Client(t.app, { token: login.token, branchId: company.branchId, companyId: company.companyId })
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
}

const item = (menuItemId: string, qty = 1): OrderLineRequest => ({ menuItemId, qty: qty * 1_000 })

async function sell(lines: OrderLineRequest[], ...pays: Parameters<typeof pay>[1][]) {
  const sold = await counterOrder(owner, lines, { sawId: true })
  let invoiceId: string | null = null
  for (const p of pays) invoiceId = await pay(sold.checkId, p)
  await t.drainEvents()
  return { ...sold, invoiceId }
}

async function pay(
  checkId: string,
  with_: {
    method: 'cash' | 'card' | 'gift_card' | 'deposit'
    amountFils: number
    tipFils?: number
    code?: string
    depositId?: string
  },
): Promise<string | null> {
  if (with_.method === 'card') {
    const paymentId = id()
    await owner.call(paymentsApi.startCard, {
      params: { id: checkId },
      body: { paymentId, amountFils: with_.amountFils, tipFils: with_.tipFils ?? 0 },
    })
    const done = await owner.call(paymentsApi.cardResult, {
      params: { id: paymentId },
      body: { result: 'approved' },
    })
    return done.invoiceId ?? null
  }
  const done = await owner.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), ...with_, method: with_.method },
  })
  return done.invoiceId ?? null
}

const account = async (code: string) =>
  (await owner.call(ledgerApi.accounts)).find((a) => a.code === code)?.id ?? ''

/** Debit less credit of every account that moved or holds something. */
async function balance(from: string, to: string) {
  const s = await owner.call(ledgerApi.statements, { query: { from, to } })
  return {
    statements: s,
    of: (code: string) =>
      s.trialBalance.filter((r) => r.code === code).reduce((n, r) => n + r.debitFils - r.creditFils, 0),
    all: Object.fromEntries(
      s.trialBalance
        .filter((r) => r.debitFils !== r.creditFils)
        .map((r) => [r.code, r.debitFils - r.creditFils]),
    ),
  }
}

const supplierBill = async (number: string, date: string, netFils: number) => {
  const supplierId = id()
  await owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: `Supplier ${number}`, trn: '100123456700003' },
  })
  await owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number,
      date,
      receiveNow: true,
      lines: [{ account: 'cleaning', description: 'Cleaning supplies', netFils, vatFils: netFils / 20 }],
    },
  })
}

const rent = async (date: string) =>
  owner.call(ledgerApi.addExpense, {
    body: {
      date,
      accountId: await account('6100'),
      // 10,000.00 and 500.00 VAT.
      grossFils: 1_050_000,
      vatFils: 50_000,
      paidFrom: 'bank',
      branchId: company.branchId,
    },
  })

it('keeps the books of a quarter as an accountant works them out by hand', async () => {
  company = await t.company({ alcoholLicensed: true, venueTypes: ['restaurant', 'lounge'] })
  owner = company.owner
  email = (await owner.call(identityApi.me)).user.email ?? ''
  await giveTrn(company)
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company).then((made) => Object.values(made as Record<string, string>))
  const app = await seedApp(company)
  const waiter = id()
  await owner.call(peopleApi.saveStaff, {
    params: { id: waiter },
    body: {
      name: 'Sara',
      job: 'waiter',
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2027-01-01',
    },
  })
  // 3,000.00 basic and 1,000.00 housing.
  await owner.call(peopleApi.addPay, {
    params: { id: waiter },
    body: { fromDate: '2027-01-01', basicFils: 300_000, housingFils: 100_000 },
  })

  // ---------- Opening balances ----------
  await owner.call(ledgerApi.postJournal, {
    body: {
      date: '2027-01-01',
      branchId: null,
      note: 'Opening balances',
      lines: [
        { accountId: await account('1100'), debitFils: 10_000_000, creditFils: 0 },
        { accountId: await account('1020'), debitFils: 500_000, creditFils: 0 },
        { accountId: await account('3900'), debitFils: 0, creditFils: 10_500_000 },
      ],
    },
  })

  // ---------- January ----------
  await on('2027-01-05T08:00:00Z')
  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  // Two pizzas and two mojitos, 200.00 by card with a 10.00 tip. VAT 200 × 5/105 = 9.52.
  await sell([item(menu.items.margherita, 2), item(menu.items.mojito, 2)], {
    method: 'card',
    amountFils: 20_000,
    tipFils: 1_000,
  })
  // A latte in cash, 20.00, VAT 0.95.
  const latte = await sell([item(menu.items.latte)], { method: 'cash', amountFils: 2_000 })
  // A gift card of 500.00 sold for cash, and a deposit of 200.00 by card: owed, not yet income, no VAT yet.
  const gift = await owner.call(paymentsApi.sellValue, {
    body: { paymentId: id(), kind: 'gift_card', amountFils: 50_000, method: 'cash' },
  })
  const depositPayment = id()
  await owner.call(paymentsApi.takeDeposit, {
    body: { paymentId: depositPayment, method: 'card', amountFils: 20_000, detail: 'Birthday table' },
  })
  // Supplies 1,000.00 + 50.00 VAT, and January's rent.
  await supplierBill('S-1', '2027-01-05', 100_000)
  await rent('2027-01-05')
  await t.drainEvents()
  // The card company pays the two card takings, 410.00, keeping 5.00 and 0.25 VAT on it.
  const cards = await owner.call(paymentsApi.unsettled, { query: { method: 'card', until: '2027-01-05' } })
  await owner.call(paymentsApi.recordSettlement, {
    params: { id: id() },
    body: {
      method: 'card',
      provider: 'Card company',
      date: '2027-01-05',
      feeFils: 500,
      feeVatFils: 25,
      netFils: 41_000 - 525,
      paymentIds: cards.map((c) => c.id),
    },
  })

  // Wages of January, with the tip, approved on the 31st and paid from the bank on 1 February.
  await on('2027-01-31T08:00:00Z')
  await owner.call(peopleApi.savePayrollSettings, { body: { tipsThroughPayroll: true, shareBy: 'equal' } })
  const payroll = await owner.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
  // Nobody clocked in, so the 10.00 tip has nobody to go to: it stays owed to the staff, and the draft says so.
  expect(payroll.warnings.map((w) => w.code)).toEqual(['pool_not_shared'])
  // End of service: 21 days of basic a year, for January's 31 days: 3,000.00 × 21/30 × 31/365 = 178.36.
  expect(payroll.gratuityFils).toBe(17_836)
  await owner.call(peopleApi.approvePayroll, {
    params: { id: payroll.id },
    body: { netFils: payroll.netFils },
  })
  await on('2027-02-01T08:00:00Z')
  await owner.call(peopleApi.markPaid, { params: { id: payroll.id }, body: { paidOn: '2027-02-01' } })
  await t.drainEvents()
  const supplier = (await owner.call(ledgerApi.openBills)).find((b) => b.number === 'S-1')
  await owner.call(ledgerApi.pay, {
    body: {
      date: '2027-02-01',
      method: 'bank',
      bills: [{ billId: supplier?.id ?? '', amountFils: 105_000 }],
    },
  })

  // January is closed. Nothing was used and not billed.
  await owner.call(ledgerApi.answerAccruals, {
    body: { month: '2027-01', branchId: company.branchId, items: [] },
  })
  await owner.call(ledgerApi.closePeriod, { body: { through: '2027-01-31' } })
  const january = await balance('2027-01-01', '2027-01-31')
  // Sales without VAT: the card bill is 190.48 in all (200.00 less 9.52), of it food 85.72 (the odd fil) and
  // alcohol 104.76; the latte 19.05.
  expect([january.of('4000'), january.of('4020'), january.of('4010')]).toEqual([-8_572, -10_476, -1_905])
  // Output VAT 9.52 + 0.95.
  expect(january.of('2200')).toBe(-1_047)
  expect([january.of('6100'), january.of('6150'), january.of('6200')]).toEqual([1_000_000, 100_000, 500])

  // ---------- February ----------
  await on('2027-02-05T08:00:00Z')
  // The latte of January is given back: a credit note in February for a closed month. January must not move.
  await owner.call(paymentsApi.refund, {
    params: { id: latte.invoiceId as string },
    body: { refundId: id(), reason: 'Wrong drink, returned' },
  })
  // A pizza paid with the gift card: 45.00, VAT 2.14.
  await sell([item(menu.items.margherita)], { method: 'gift_card', amountFils: 4_500, code: gift.code })
  // Four mojitos, 220.00: the 200.00 deposit and 20.00 cash. VAT 10.48.
  const [deposit] = await owner.call(paymentsApi.deposits)
  await sell(
    [item(menu.items.mojito, 4)],
    { method: 'deposit', amountFils: 20_000, depositId: deposit?.id ?? '' },
    { method: 'cash', amountFils: 2_000 },
  )
  // A delivery app order of two pizzas, 90.00: VAT 4.29, income 85.71.
  expect(await deliver(t, app, orderMessage(t.clock.now(), 'A1', [margherita(menu, 2)]))).toBe(200)
  await t.drainEvents()
  const order = (await owner.call(channelsApi.queue)).waiting.find((o) => o.code === 'A1')
  await owner.call(channelsApi.accept, { params: { id: order?.id ?? '' } })
  await owner.call(channelsApi.handOver, { params: { id: order?.id ?? '' } })
  await t.drainEvents()
  // It pays 66.37: 90.00 less 25% commission (22.50) and 1.13 VAT on it.
  const statement = await owner.call(channelsApi.readStatement, {
    body: {
      appId: app.id,
      fileName: 'talabat.xlsx',
      paidOn: '2027-02-05',
      receivedFils: 6_637,
      columns: { ref: 'Order ID' },
      rows: [
        {
          ref: 'A1',
          net: '66.37',
          gross: '90.00',
          commission: '22.50',
          commissionVat: '1.13',
          date: '2027-02-05',
        },
      ],
    },
  })
  expect(statement.differences).toEqual([])
  await owner.call(channelsApi.bookStatement, { params: { id: statement.id } })
  await rent('2027-02-05')

  // ---------- March ----------
  await on('2027-03-05T08:00:00Z')
  await rent('2027-03-05')
  // A guest drinks a mojito on a tab and walks out: written off. The VAT of 2.62 stays due.
  const tab = await owner.call(nightlifeApi.openTab, { body: { name: 'Gone', tableId: tables[0] } })
  await owner.call(orderingApi.idCheck, {
    params: { id: tab.orderId },
    body: { kind: 'alcohol', outcome: 'passed', document: 'emirates_id' },
  })
  await owner.call(nightlifeApi.addDrink, { params: { id: tab.id }, body: { menuItemId: menu.items.mojito } })
  await owner.call(nightlifeApi.walkOut, { params: { id: tab.id }, body: {} })
  await owner.call(nightlifeApi.writeOff, { params: { id: tab.id } })

  // ---------- The quarter ----------
  await on('2027-04-02T08:00:00Z')
  const q = await balance('2027-01-01', '2027-03-31')
  /*
   * Income without VAT
   *   food      85.72 (Jan) + 42.86 (gift card pizza) + 85.71 (app)           = 214.29
   *   alcohol   104.76 (Jan) + 209.52 (four mojitos) + 52.38 (walked out)     = 366.66
   *   drinks    19.05 (latte) - 19.05 (credit note)                           =   0.00
   * Output VAT  9.52 + 0.95 - 0.95 + 2.14 + 10.48 + 4.29 + 2.62              =  29.05
   * Input VAT   supplies 50.00 + rent 3 × 500.00 + card fee 0.25 + app 1.13   = 1,551.38
   * Costs       rent 30,000.00, supplies 1,000.00, card fee 5.00, commission 22.50, bad debt 52.38 + 2.62
   */
  expect(q.of('4000')).toBe(-21_429)
  expect(q.of('4020')).toBe(-36_666)
  expect(q.of('4010')).toBe(0)
  expect(q.of('2200')).toBe(-2_905)
  expect(q.of('1500')).toBe(155_138)
  expect([q.of('6100'), q.of('6150'), q.of('6200'), q.of('6210')]).toEqual([3_000_000, 100_000, 500, 2_250])
  /* Owed and held: nothing on any clearing account, the gift card has 455.00 left, the deposit is used up. */
  expect([
    q.of('1200'),
    q.of('1220'),
    q.of('1240'),
    q.of('2000'),
    q.of('2300'),
    q.of('2310'),
    q.of('2400'),
  ]).toEqual([0, 0, 0, 0, 0, -45_500, -1_000])
  /*
   * Bank: 100,000.00 opening + 404.75 card company + 66.37 app - 1,050.00 supplier - 3 × 10,500.00 rent - wages paid.
   */
  const wagesPaid = payroll.netFils
  expect(wagesPaid).toBe(400_000)
  expect([q.of('6000'), q.of('6010'), q.of('2110'), q.of('2100')]).toEqual([400_000, 17_836, -17_836, 0])
  expect(q.of('1100')).toBe(10_000_000 + 40_475 + 6_637 - 105_000 - 3_150_000 - wagesPaid)
  /* Cash: the safe and the drawers together hold 5,000.00 + 500.00 gift card + 20.00 + 20.00 - 20.00 returned. */
  expect(q.of('1010') + q.of('1020')).toBe(500_000 + 50_000 + 2_000 + 2_000 - 2_000)

  // The VAT return says what the books say.
  const vat = await owner.call(taxApi.vatReturn, { query: { from: '2027-01-01', to: '2027-03-31' } })
  const box = (n: string) => vat.boxes.find((b) => b.box === n)
  expect(box('1b')?.vatFils).toBe(2_905)
  expect(box('12')?.vatFils).toBe(2_905)
  expect(box('13')?.vatFils).toBe(155_138)
  expect(box('14')?.vatFils).toBe(2_905 - 155_138)
  // And the amounts: sales 214.29 + 366.66; purchases 1,000.00 supplies, 30,000.00 rent, 5.00 and 22.50 of fees.
  expect(box('1b')?.amountFils).toBe(58_095)
  expect(box('9')?.amountFils).toBe(3_102_750)

  // Profit and loss, and that every side balances.
  const staff = q.of('6000') + q.of('6010')
  const badDebt = q.of('6905')
  const { profitFils, balanceSheet, earningsFils, cashFlow } = q.statements
  const income = 21_429 + 36_666
  const costs = 3_000_000 + 100_000 + 500 + 2_250 + badDebt + staff
  expect(profitFils).toBe(income - costs)
  const side = (type: string) =>
    balanceSheet.filter((r) => r.type === type).reduce((n, r) => n + r.amountFils, 0)
  expect(side('asset')).toBe(side('liability') + side('equity') + earningsFils)
  expect(cashFlow.closingFils).toBe(q.of('1100') + q.of('1010') + q.of('1020') + q.of('1030'))
  expect(cashFlow.openingFils + cashFlow.rows.reduce((n, r) => n + r.amountFils, 0)).toBe(
    cashFlow.closingFils,
  )
  // Opening balances entered inside the quarter are what the business started with, not money that came in.
  expect(cashFlow.openingFils).toBe(10_500_000)
  expect(cashFlow.rows.map((r) => r.sourceType)).not.toContain('manual')

  // January, closed, has not moved since.
  const after = await balance('2027-01-01', '2027-01-31')
  expect(after.all).toEqual(january.all)
  // Each month can be closed, February and March after the question about costs not billed.
  for (const month of ['2027-02', '2027-03']) {
    await owner.call(ledgerApi.answerAccruals, { body: { month, branchId: company.branchId, items: [] } })
    const steps = await owner.call(ledgerApi.monthEnd, { query: { month } })
    const open = steps.steps.filter((s) => !s.done).map((s) => s.key)
    expect([month, open.filter((k) => !['bank_imported', 'payroll'].includes(k))]).toEqual([month, []])
    await owner.call(ledgerApi.closePeriod, { body: { through: steps.to } })
  }
})
