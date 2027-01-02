import { identityApi, ledgerApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, sell, until } from '../../../test/two-servers.ts'
import { chargeHouseAccount } from './index.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The owner, talking to the server in the venue. */
let venue: Client
/** The other branch, which has no server of its own. */
let mall: string

const login = async (t: TestApp) => {
  const result = await t.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (result.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: result.token, branchId: servers.company.branchId })
}

beforeAll(async () => {
  servers = await createTwoServers()
  const { company } = servers
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const second = await company.owner.call(identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'SHJ', venueTypes: ['cafe'] },
  })
  mall = second.id
  await servers.connect()
  venue = await login(servers.venue)
}, 30_000)
afterAll(() => servers.close())

const rows = <T>(t: TestApp, work: Parameters<TestApp['as']>[1]) => t.as(servers.company, work) as Promise<T>
const entries = (t: TestApp, sourceType: string) =>
  rows<{ id: string; date: string }[]>(t, (ctx) =>
    ctx.tx.selectFrom('ledger.entry').select(['id', 'date']).where('sourceType', '=', sourceType).execute(),
  )
/** Nothing is left behind and nothing clashed. */
const clean = async () => {
  for (const t of [servers.cloud, servers.venue]) {
    const stuck = await rows<unknown[]>(t, (ctx) =>
      ctx.tx.selectFrom('platform.syncWaiting').select(['tableName', 'error']).execute(),
    )
    expect(stuck).toEqual([])
  }
  const clashes = await rows<unknown[]>(servers.cloud, (ctx) =>
    ctx.tx
      .selectFrom('platform.syncConflict')
      .select(['tableName', 'reason'])
      .where('tableName', 'like', 'ledger.%')
      .execute(),
  )
  expect(clashes).toEqual([])
}
const account = async (client: Client, code: string) =>
  (await client.call(ledgerApi.accounts)).find((a) => a.code === code)?.id ?? ''

describe('the books with a server in the venue', () => {
  it('books what the venue sold and spent offline, into the same accounts as the cloud', async () => {
    await servers.unplug()
    await sell(servers.venue, servers.company, 10_500)
    const expense = await venue.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: await account(venue, '6140'),
        grossFils: 2_100,
        vatFils: 100,
        paidFrom: 'petty_cash',
        branchId: servers.company.branchId,
      },
    })
    await until(
      'the venue to book the sale',
      async () => (await entries(servers.venue, 'invoice')).length > 0,
    )
    // The cloud sets up its own chart while the two cannot see each other.
    expect(await account(servers.company.owner, '6140')).toBe(await account(venue, '6140'))

    // Bookkeeping of the whole company is not done on a venue server, nor is the money of another branch.
    await expect(venue.call(ledgerApi.profitNow)).rejects.toMatchObject({ code: 'cloud_only' })
    await expect(venue.call(taxApi.listVatReturns)).rejects.toMatchObject({ code: 'cloud_only' })
    await expect(
      venue.call(ledgerApi.addExpense, {
        body: {
          date: '2027-01-01',
          accountId: await account(venue, '6140'),
          grossFils: 100,
          paidFrom: 'petty_cash',
          branchId: mall,
        },
      }),
    ).rejects.toMatchObject({ code: 'expense_other_branch' })

    servers.cable.plugIn()
    await servers.settled()
    expect(await entries(servers.cloud, 'invoice')).toHaveLength(1)
    expect(await entries(servers.cloud, 'expense')).toHaveLength(1)
    expect((await servers.company.owner.call(ledgerApi.listExpenses)).items.map((e) => e.id)).toEqual([
      expense.id,
    ])
    const profit = await servers.company.owner.call(ledgerApi.profitNow)
    expect(profit.periods[0]?.current).toMatchObject({ salesFils: 10_000, otherFils: 2_000 })
    const audit = await servers.company.owner.call(taxApi.auditFile, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    expect(audit.content).toContain('B1-000001')
    await clean()

    // Both sides cancel the same expense without hearing of each other: it is undone once.
    await servers.unplug()
    await venue.call(ledgerApi.cancelExpense, { params: { id: expense.id } })
    await servers.company.owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } })
    servers.cable.plugIn()
    await servers.settled()
    await until('the venue to be quiet', async () => (await entries(servers.venue, 'reversal')).length === 1)
    expect(await entries(servers.cloud, 'reversal')).toHaveLength(1)
    const total = await rows<{ vatFils: number }[]>(servers.cloud, (ctx) =>
      ctx.tx.selectFrom('tax.purchase').select('vatFils').execute(),
    )
    expect(total.reduce((s, p) => s + p.vatFils, 0)).toBe(0)
    await clean()
  }, 60_000)

  it('sends a venue only what belongs to its branch, whole entries or nothing', async () => {
    // A payroll of the whole company with wages of the venue's branch, and bookkeeping of the head office.
    await servers.company.owner.call(ledgerApi.postJournal, {
      body: {
        date: '2027-01-01',
        branchId: null,
        note: 'Head office',
        lines: [
          { accountId: await account(servers.company.owner, '6000'), debitFils: 500, creditFils: 0 },
          { accountId: await account(servers.company.owner, '2100'), debitFils: 0, creditFils: 500 },
        ],
      },
    })
    await servers.cloud.as({ companyId: servers.company.companyId }, (ctx) =>
      ctx.emit('people.payroll_approved', {
        payrollId: crypto.randomUUID(),
        month: '2027-01',
        grossFils: 700,
        deductionsFils: 0,
        netFils: 700,
        gratuityFils: 0,
        employerPensionFils: 0,
        byBranch: [{ branchId: servers.company.branchId, grossFils: 700 }],
        dueOn: '2027-02-01',
      }),
    )
    await until(
      'the cloud to book the wages',
      async () => (await entries(servers.cloud, 'payroll')).length === 1,
    )
    await sell(servers.cloud, { ...servers.company, branchId: mall }, 1_050)
    await servers.settled()
    await clean()
    expect(await entries(servers.venue, 'payroll')).toEqual([])
    expect(await entries(servers.venue, 'manual')).toEqual([])
  }, 60_000)

  it('numbers without gaps and without doubles, with both sides selling', async () => {
    const other = { ...servers.company, branchId: mall }
    await servers.unplug()
    const sale = await sell(servers.venue, servers.company, 5_250)
    await sell(servers.cloud, other, 2_100)
    const till = await login(servers.venue)
    const fixed = await till.call(taxApi.reissueInvoice, {
      params: { id: sale.id },
      body: { buyer: { name: 'Gulf Trading LLC', trn: '100000000000003', address: 'Deira' } },
    })
    await till.call(taxApi.createCreditNote, { body: { invoiceId: fixed.id, reason: 'Cold food' } })
    await sell(servers.cloud, other, 2_100)
    servers.cable.plugIn()
    await servers.settled()

    const numbers = async (table: 'tax.invoice' | 'tax.creditNote') => {
      const found = await rows<{ number: string }[]>(servers.cloud, (ctx) =>
        ctx.tx.selectFrom(table).select('number').orderBy('number').execute(),
      )
      return found.map((r) => r.number)
    }
    await until('everything to arrive', async () => (await numbers('tax.creditNote')).length === 2)
    expect(await numbers('tax.invoice')).toEqual([
      'B1-000001',
      'B1-000002',
      'B1-000003',
      'B2-000001',
      'B2-000002',
      'B2-000003',
    ])
    expect(await numbers('tax.creditNote')).toEqual(['B1-CN-000001', 'B1-CN-000002'])
    await clean()
  }, 60_000)

  it('carries what a venue spent in a closed year, when the venue only comes back afterwards', async () => {
    const owner = await login(servers.cloud)
    const till = await login(servers.venue)
    const carried = async () => {
      const s = await owner.call(ledgerApi.statements, { query: { from: '2027-01-01', to: '2027-12-31' } })
      return s.trialBalance
        .filter((r) => r.code === '3100')
        .reduce((n, r) => n + r.debitFils - r.creditFils, 0)
    }
    const before = await carried()
    await servers.unplug()
    await till.call(ledgerApi.addExpense, {
      body: {
        date: '2026-12-30',
        accountId: await account(till, '6140'),
        grossFils: 7_000,
        vatFils: 0,
        paidFrom: 'petty_cash',
        branchId: servers.company.branchId,
      },
    })
    // The cloud closes the year without having heard of it.
    await owner.call(ledgerApi.closeYear, { body: { yearEnd: '2026-12-31' } })
    servers.cable.plugIn()
    await servers.settled()
    await until('the late cost to be carried', async () => (await carried()) === before + 7_000)
    // It changed a closed year, and the year says so: the figure it was closed with stays beside what it is now.
    const closedYear = async () => (await owner.call(ledgerApi.years)).find((y) => y.to === '2026-12-31')
    await until('the year to list it', async () => ((await closedYear())?.changes.length ?? 0) > 0)
    const year = await closedYear()
    expect(year?.changes).toMatchObject([{ date: '2026-12-30', totalFils: 7_000 }])
    expect((year?.resultFils ?? 0) - (year?.nowResultFils ?? 0)).toBe(7_000)
    await clean()
  }, 60_000)

  it('holds the credit limit in the venue while it is offline, and adds it all up when it returns', async () => {
    const accountId = crypto.randomUUID()
    const owner = await login(servers.cloud)
    await owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: 10_000 },
    })
    await until('the venue to hear of the account', async () => {
      const found = await rows<unknown[]>(servers.venue, (ctx) =>
        ctx.tx.selectFrom('ledger.houseAccount').select('id').where('id', '=', accountId).execute(),
      )
      return found.length === 1
    })
    await servers.unplug()
    const charge = (t: TestApp, amountFils: number) =>
      t.as(servers.company, (ctx) =>
        chargeHouseAccount(ctx, {
          accountId,
          paymentId: crypto.randomUUID(),
          amountFils,
          number: '1',
          date: '2027-01-01',
        }),
      )
    await charge(servers.venue, 6_000)
    await expect(charge(servers.venue, 6_000)).rejects.toMatchObject({ code: 'over_credit_limit' })
    servers.cable.plugIn()
    await servers.settled()
    const owed = async () =>
      (await owner.call(ledgerApi.houseAccounts)).find((a) => a.id === accountId)?.owedFils
    await until('the cloud to add up what the venue charged', async () => (await owed()) === 6_000)
    await servers.settled()
    // The cloud's figure has come down, and the venue's own charge is not counted twice.
    const choice = (await venue.call(ledgerApi.houseAccountChoices)).find((a) => a.id === accountId)
    expect(choice?.availableFils).toBe(4_000)
    await clean()
  }, 60_000)

  it('takes in late sales for days the cloud has closed and filed, and declares them next', async () => {
    await servers.unplug()
    const late = await sell(servers.venue, servers.company, 21_000)
    await until('the venue to book it', async () => (await entries(servers.venue, 'invoice')).length >= 4)

    servers.cloud.clock.set('2027-02-05T08:00:00Z')
    const owner = await login(servers.cloud)
    await owner.call(ledgerApi.closePeriod, { body: { through: '2027-01-31' } })
    const january = { from: '2027-01-01', to: '2027-01-31' }
    const filed = await owner.call(taxApi.fileVatReturn, { body: january })

    servers.cable.plugIn()
    await servers.settled()
    await until('the late sale to arrive', async () => {
      const found = await rows<unknown[]>(servers.cloud, (ctx) =>
        ctx.tx.selectFrom('ledger.entry').select('id').where('sourceKey', '=', late.id).execute(),
      )
      return found.length === 1
    })
    expect((await entries(servers.cloud, 'invoice')).every((e) => e.date === '2027-01-01')).toBe(true)
    const january2 = await owner.call(taxApi.vatReturn, { query: january })
    expect(january2.boxes).toEqual(filed.boxes)
    expect(january2.arrivedAfterFiling).toBe(1)
    const february = await owner.call(taxApi.vatReturn, { query: { from: '2027-02-01', to: '2027-02-28' } })
    expect(february.documents).toMatchObject([{ number: late.number, late: true, vatFils: 1_000 }])
    await clean()
  }, 60_000)
})
