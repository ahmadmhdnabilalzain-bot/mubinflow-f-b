import { ledgerApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { books, counterOrder, giveTrn } from './payments-fixture.ts'

// An office that pays at the end of the month, followed from the counter to the trial balance.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('from a bill on account to the books', () => {
  it('holds the limit, takes one payment for several bills and accounts for every fil', async () => {
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const till = company.owner
    const id = () => crypto.randomUUID()
    const accountId = id()
    await till.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: 20_000, termsDays: 14 },
    })

    const order = () =>
      counterOrder(till, [
        { menuItemId: menu.items.margherita, qty: 1_000 },
        { menuItemId: menu.items.latte, qty: 1_000 },
      ])
    const onAccount = async (checkId: string, extra: { accountId?: string } = { accountId }) => {
      const amountFils = (await till.call(paymentsApi.check, { params: { id: checkId } })).openFils
      const result = await till.call(paymentsApi.pay, {
        params: { id: checkId },
        body: { paymentId: id(), method: 'house_account', amountFils, detail: 'Creek Offices', ...extra },
      })
      return { amountFils, invoiceId: result.invoiceId as string }
    }

    const first = await order()
    await expect(onAccount(first.checkId, {})).rejects.toMatchObject({ code: 'account_required' })
    const one = await onAccount(first.checkId)
    const two = await onAccount((await order()).checkId)
    let owed = one.amountFils + two.amountFils

    // Bills until the next one would pass the limit: the till is refused and the bill stays open.
    for (;;) {
      const next = await order()
      const amountFils = (await till.call(paymentsApi.check, { params: { id: next.checkId } })).openFils
      if (owed + amountFils > 20_000) {
        await expect(onAccount(next.checkId)).rejects.toMatchObject({ code: 'over_credit_limit' })
        expect((await till.call(paymentsApi.check, { params: { id: next.checkId } })).openFils).toBe(
          amountFils,
        )
        break
      }
      await onAccount(next.checkId)
      owed += amountFils
    }

    // The second bill goes back: the office does not owe it any more.
    await till.call(paymentsApi.refund, {
      params: { id: two.invoiceId },
      body: { refundId: id(), reason: 'Never delivered' },
    })
    owed -= two.amountFils
    await t.drainEvents()

    const account = async () => (await till.call(ledgerApi.houseAccounts))[0]
    expect((await account())?.owedFils).toBe(owed)
    const statement = await till.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.closingFils).toBe(owed)
    expect(statement.open.reduce((s, o) => s + o.openFils, 0)).toBe(owed)
    const numbers = (await till.call(taxApi.listInvoices)).items.map((i) => i.number)
    expect(statement.open.every((o) => numbers.includes(o.invoiceNumber as string))).toBe(true)
    let b = await books(company, '2027-01-01')
    expect(b['Owed by account customers']).toBe(owed)

    await till.call(ledgerApi.receiveFromAccount, {
      params: { id: accountId },
      body: { date: '2027-01-01', method: 'bank', amountFils: owed },
    })
    await t.drainEvents()
    b = await books(company, '2027-01-01')
    expect(Object.values(b).reduce((sum, x) => sum + x, 0)).toBe(0)
    expect(b['Owed by account customers']).toBeUndefined()
    expect(b['Bills not yet matched to a payment']).toBeUndefined()
    expect(b.Bank).toBe(owed)
    expect(await account()).toMatchObject({ owedFils: 0 })
    expect((await till.call(ledgerApi.accountStatement, { params: { id: accountId } })).open).toEqual([])
  })
})
