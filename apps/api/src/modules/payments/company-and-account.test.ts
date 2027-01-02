import { ledgerApi, orderingApi, paymentsApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()
const venue = async () => {
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  return { company, menu, till: company.owner }
}
const order = (company: TestCompany, menuItemId: string, qty = 1_000) =>
  counterOrder(company.owner, [{ menuItemId, qty }])

describe('a company bill over AED 10,000', () => {
  it('asks for the address before the card is charged, not after', async () => {
    const { company, menu, till } = await venue()
    const { checkId, totalFils } = await order(company, menu.items.margherita, 250_000)
    expect(totalFils).toBeGreaterThan(1_000_000)
    const buyer = { name: 'Gulf Trading LLC', trn: '100000000000103' }
    await till.call(orderingApi.setBuyer, { params: { id: checkId }, body: { buyer } })
    const card = () =>
      till.call(paymentsApi.startCard, {
        params: { id: checkId },
        body: { paymentId: id(), amountFils: totalFils },
      })
    await expect(card()).rejects.toMatchObject({ code: 'buyer_address_needed' })
    await expect(
      till.call(paymentsApi.pay, {
        params: { id: checkId },
        body: { paymentId: id(), method: 'bank_transfer', amountFils: totalFils, detail: 'TRF-1' },
      }),
    ).rejects.toMatchObject({ code: 'buyer_address_needed' })

    await till.call(orderingApi.setBuyer, {
      params: { id: checkId },
      body: { buyer: { ...buyer, address: 'Deira', emirate: 'DXB' } },
    })
    const started = await card()
    const done = await till.call(paymentsApi.cardResult, {
      params: { id: started.id },
      body: { result: 'approved' },
    })
    expect(done.state).toBe('paid')
    expect(done.invoiceId).not.toBeNull()
    // Known from now on, by name or by tax number.
    for (const search of ['gulf', '100000000000103']) {
      expect(await till.call(taxApi.knownBuyers, { query: { search } })).toMatchObject([
        { name: 'Gulf Trading LLC', trn: '100000000000103', address: 'Deira', emirate: 'DXB' },
      ])
    }
  })
})

describe('money an account brings to the till', () => {
  it('goes into the open shift, pays the oldest invoices and is counted once', async () => {
    const { company, till } = await venue()
    const accountId = id()
    await till.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Creek Offices', limitFils: 100_000 },
    })
    for (const [number, date, amountFils] of [
      ['A-1', '2026-11-01', 10_000],
      ['A-2', '2026-12-01', 20_000],
    ] as const) {
      await till.call(ledgerApi.addOpeningCharge, {
        params: { id: accountId },
        body: { number, date, amountFils },
      })
    }
    const collect = (paymentId: string, amountFils: number) =>
      till.call(paymentsApi.collectAccount, {
        params: { id: accountId },
        body: { paymentId, method: 'cash', amountFils },
      })
    await expect(collect(id(), 5_000)).rejects.toMatchObject({ code: 'no_shift' })
    const shift = await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 1_000 } })
    await expect(collect(id(), 30_001)).rejects.toMatchObject({ code: 'more_than_open' })
    const paymentId = id()
    await collect(paymentId, 15_000)
    await collect(paymentId, 15_000)
    await t.drainEvents()

    const statement = await till.call(ledgerApi.accountStatement, { params: { id: accountId } })
    expect(statement.closingFils).toBe(15_000)
    expect(statement.open.map((o) => [o.number, o.openFils])).toEqual([['A-2', 15_000]])
    const choices = await till.call(ledgerApi.houseAccountChoices)
    expect(choices).toMatchObject([{ id: accountId, owedFils: 15_000 }])
    const b = await books(company, '2027-01-01')
    // The float came out of the safe, and the account's money is on top of it in the drawer.
    expect(b['Cash in the tills']).toBe(16_000)
    expect(b['Cash in the safe']).toBe(-1_000)
    expect(b['Owed by account customers']).toBe(15_000)

    const counted = await till.call(paymentsApi.countShift, {
      params: { id: shift.id },
      body: { notes: [{ fils: 1, count: 16_000 }] },
    })
    expect(counted.differenceFils).toBe(0)
  })
})
