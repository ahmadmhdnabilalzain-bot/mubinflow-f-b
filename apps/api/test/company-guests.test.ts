import { ledgerApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/** A company whose people eat and sign: who may, how much each a month, and the month's report for the company. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('lets only named people sign, each within a month’s limit, and reports the month to the company', async () => {
  const company = await t.company()
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  const owner = company.owner
  const accountId = newId()
  await owner.call(ledgerApi.saveHouseAccount, {
    params: { id: accountId },
    body: { name: 'Creek Offices', limitFils: null },
  })
  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
  const lunch = async (personId?: string) => {
    const sold = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await owner.call(paymentsApi.pay, {
      params: { id: sold.checkId },
      body: {
        paymentId: newId(),
        method: 'house_account',
        amountFils: sold.totalFils,
        accountId,
        detail: 'Creek Offices',
        ...(personId ? { personId } : {}),
      },
    })
    return sold.totalFils
  }
  // While nobody is named, whoever the venue lets may sign.
  const price = await lunch()

  const sara = newId()
  const omar = newId()
  const person = (personId: string, name: string, monthlyLimitFils: number | null, active = true) =>
    owner.call(ledgerApi.saveAccountPerson, {
      params: { id: accountId, personId },
      body: { name, reference: null, monthlyLimitFils, active },
    })
  await person(sara, 'Sara', price * 2)
  await person(omar, 'Omar', null)

  await expect(lunch()).rejects.toMatchObject({ code: 'person_required' })
  await lunch(sara)
  await lunch(sara)
  await expect(lunch(sara)).rejects.toMatchObject({ code: 'over_person_limit' })
  await lunch(omar)
  const [choice] = await owner.call(ledgerApi.houseAccountChoices)
  expect(choice?.people).toEqual([
    { id: omar, name: 'Omar', leftFils: null },
    { id: sara, name: 'Sara', leftFils: 0 },
  ])
  await person(omar, 'Omar', null, false)
  await expect(lunch(omar)).rejects.toMatchObject({ code: 'person_required' })

  await t.drainEvents()
  const report = await owner.call(ledgerApi.accountMonth, {
    params: { id: accountId },
    query: { month: '2027-01' },
  })
  expect(report.totalFils).toBe(price * 4)
  expect(report.people).toEqual([
    { name: null, reference: null, count: 1, amountFils: price, limitFils: null },
    { name: 'Omar', reference: null, count: 1, amountFils: price, limitFils: null },
    { name: 'Sara', reference: null, count: 2, amountFils: price * 2, limitFils: price * 2 },
  ])
  expect(report.lines).toHaveLength(4)
  expect(report.lines[0]?.invoiceNumber).toBeTruthy()
})
