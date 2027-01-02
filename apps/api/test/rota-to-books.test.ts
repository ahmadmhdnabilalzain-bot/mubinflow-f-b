import { identityApi, ledgerApi, paymentsApi, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

// A waiter's month, followed from the rota to the trial balance: a shift, the clock, a card tip, an advance,
// the payroll and the wages paid.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const onTill = async (company: TestCompany, userId: string) => {
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Staff door', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const { token } = await new Client(t.app, { deviceToken }).call(identityApi.pinLogin, {
    body: { userId, pin: '2468' },
  })
  return new Client(t.app, { token, branchId: company.branchId })
}

it('pays the tip through the wages and leaves the books even to the fil', async () => {
  t.clock.set('2027-01-04T06:00:00Z')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const owner = company.owner
  await owner.call(peopleApi.savePayrollSettings, { body: { tipsThroughPayroll: true, shareBy: 'hours' } })
  const person = await t.person(company, 'waiter', { name: 'Sara', pin: '2468' })
  const sara = newId()
  await owner.call(peopleApi.saveStaff, {
    params: { id: sara },
    body: {
      name: 'Sara',
      job: 'waiter',
      userId: person.userId,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2025-01-05',
    } as StaffInput,
  })
  await owner.call(peopleApi.addPay, {
    params: { id: sara },
    body: { fromDate: '2025-01-05', basicFils: 300_000, housingFils: 100_000 },
  })
  await owner.call(peopleApi.giveAdvance, {
    body: { staffId: sara, amountFils: 60_000, paidOn: '2027-01-04', months: 2 },
  })

  await owner.call(peopleApi.saveShift, {
    params: { id: newId() },
    body: { staffId: sara, day: '2027-01-04', from: '10:00', to: '18:00', job: 'waiter' },
  })
  await owner.call(peopleApi.publishWeek, { body: { week: '2027-01-04' } })
  const door = await onTill(company, person.userId)
  await door.call(peopleApi.clock, { body: { kind: 'in', location: null } })

  await owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 0 } })
  const order = await counterOrder(owner, [{ menuItemId: menu.items.latte, qty: 1_000 }])
  const paymentId = newId()
  await owner.call(paymentsApi.startCard, {
    params: { id: order.checkId },
    body: { paymentId, amountFils: order.totalFils, tipFils: 500 },
  })
  await owner.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'approved' } })
  t.clock.advance({ hours: 8 })
  await (await onTill(company, person.userId)).call(peopleApi.clock, {
    body: { kind: 'out', location: null },
  })
  await t.drainEvents()

  t.clock.set('2027-01-31T08:00:00Z')
  const draft = await owner.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
  const line = draft.lines[0]
  expect(line?.earnings.find((i) => i.kind === 'tips')?.amountFils).toBe(500)
  expect([draft.grossFils, draft.deductionsFils, draft.netFils]).toEqual([400_500, 30_000, 370_500])
  const params = { id: draft.id }
  await owner.call(peopleApi.approvePayroll, { params, body: { netFils: draft.netFils } })
  await owner.call(peopleApi.markPaid, { params, body: { paidOn: '2027-01-31' } })
  await t.drainEvents()
  // Delivered a second time, as after a crash: nothing is booked twice.
  await t.drainEvents()

  const { trialBalance } = await owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  const b = Object.fromEntries(trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]))
  expect(Object.values(b).reduce((sum, x) => sum + x, 0)).toBe(0)
  // The tip belonged to the staff, went out with the wages and is nobody's cost.
  expect(b['Tips belonging to staff'] ?? 0).toBe(0)
  expect(b['Salaries and wages']).toBe(400_000)
  expect(b['Wages to pay'] ?? 0).toBe(0)
  expect(b['Advances to staff']).toBe(30_000)
  expect(b.Bank).toBe(-60_000 - 370_500)
  expect(b['End-of-service cost']).toBe(draft.gratuityFils)
  expect(b['End-of-service benefits']).toBe(-draft.gratuityFils)
})
