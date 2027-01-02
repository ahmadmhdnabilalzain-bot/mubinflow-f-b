import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>
const TODAY = '2027-01-01'

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  manager = await t.person(company, 'manager', { pin: '246810' })
})

const id = () => crypto.randomUUID()
const bill = () => counterOrder(manager, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
const onAccount = (
  who: typeof manager,
  checkId: string,
  amountFils: number,
  method: 'owner' | 'house_account',
  detail?: string,
) =>
  who.call(paymentsApi.pay, {
    params: { id: checkId },
    body: { paymentId: id(), method, amountFils, ...(detail ? { detail } : {}) },
  })

describe('the owner’s account', () => {
  it('takes a meal of the owners, booked as money they took out', async () => {
    const meal = await bill()
    await onAccount(manager, meal.checkId, meal.totalFils, 'owner', 'Mr Khalid and two guests')
    await t.drainEvents()
    const b = await books(company, TODAY)
    expect(b['Money the owners took out']).toBe(meal.totalFils)
    expect(Object.values(b).reduce((a, x) => a + x, 0)).toBe(0)
  })

  it('is for somebody who may give credit, and says whose it was', async () => {
    const meal = await bill()
    await expect(onAccount(cashier, meal.checkId, meal.totalFils, 'owner', 'Khalid')).rejects.toMatchObject({
      status: 403,
    })
    await expect(onAccount(manager, meal.checkId, meal.totalFils, 'owner')).rejects.toMatchObject({
      code: 'detail_required',
    })
  })
})

describe('a house account', () => {
  it('is a real account, never a name typed at the till', async () => {
    const meal = await bill()
    await expect(
      onAccount(manager, meal.checkId, meal.totalFils, 'house_account', 'Creek Offices'),
    ).rejects.toMatchObject({ code: 'account_required' })
  })
})
