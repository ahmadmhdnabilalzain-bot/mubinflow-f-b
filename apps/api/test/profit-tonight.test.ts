import { insightsApi, ledgerApi, paymentsApi, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/** Tonight's profit, taken apart: what sold, what it cost to make, who is clocked in, the day's share of the rest. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('adds up to one figure, with the wages of those clocked in and what the day still needs', async () => {
  const company = await t.company()
  await giveTrn(company)
  const menu = await seedMenu(t, company)
  const accounts = await company.owner.call(ledgerApi.accounts)
  await company.owner.call(ledgerApi.addExpense, {
    body: {
      date: '2027-01-01',
      accountId: accounts.find((a) => a.key === 'rent')?.id ?? '',
      grossFils: 5_000,
      paidFrom: 'bank',
      branchId: company.branchId,
    },
  })
  const staffId = newId()
  await company.owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name: 'Ravi',
      job: 'waiter',
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2025-01-01',
    },
  })
  await company.owner.call(peopleApi.addPay, {
    params: { id: staffId },
    body: { fromDate: '2025-01-01', basicFils: 240_000, housingFils: 60_000 },
  })
  // Clocked in at 06:00 here, and it is now noon: six of the eight hours.
  await t.as(company, (ctx) =>
    ctx.tx
      .insertInto('people.punch')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: company.branchId,
        staffId,
        day: '2027-01-01',
        kind: 'in',
        at: '2027-01-01T02:00:00Z',
        source: 'device',
      })
      .execute(),
  )
  const profit = async () => (await company.owner.call(insightsApi.home, { query: {} })).profit

  // 3,000 a month is 100 a day; six hours of eight are 75.
  expect(await profit()).toMatchObject({
    salesFils: 0,
    wagesFils: 7_500,
    wagesFrom: 'clock',
    fixedFils: 5_000,
    feesFils: 0,
    netFils: -12_500,
    breakEven: null,
  })

  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 30_000 } })
  const sold = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 10_000 }])
  await company.owner.call(paymentsApi.pay, {
    params: { id: sold.checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: sold.totalFils },
  })
  await t.drainEvents()
  const after = await profit()
  expect(after?.salesFils).toBeGreaterThan(0)
  expect(after?.netFils).toBe(
    (after?.salesFils ?? 0) -
      (after?.foodFils ?? 0) -
      (after?.wagesFils ?? 0) -
      (after?.fixedFils ?? 0) -
      (after?.feesFils ?? 0),
  )
  // The margherita has no recipe here, so what it cost to make is not known.
  expect(after?.foodEstimated).toBe(true)
  // A whole day of wages and rent has to be covered, not only what has passed.
  expect(after?.breakEven?.salesFils).toBeGreaterThanOrEqual(15_000)

  await t.as(company, (ctx) =>
    ctx.emit('payments.captured', {
      paymentId: newId(),
      purpose: 'check',
      referenceId: newId(),
      method: 'card',
      amountFils: 30_000,
      tipFils: 0,
      guestId: null,
      staffId: null,
      shiftId: null,
      businessDay: '2027-01-01',
    }),
  )
  await t.drainEvents()
  await company.owner.call(insightsApi.saveFees, { body: { aggregatorBp: 0, cardBp: 200 } })
  const withFees = await profit()
  expect(withFees?.feesFils).toBe(600)
  expect(withFees?.netFils).toBe((after?.netFils ?? 0) - (withFees?.feesFils ?? 0))
})
