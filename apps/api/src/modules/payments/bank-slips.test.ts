import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { remindDeposits } from './application/bank-slips.ts'

/** Cash taken to the bank is followed until the slip is in (7.5.9). */

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await company.owner.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 50_000 } })
  await company.owner.call(paymentsApi.drawer, {
    body: { kind: 'bank_deposit', amountFils: 20_000, reason: 'Evening run' },
  })
})
afterAll(() => t.close())

const deposits = () =>
  company.owner.call(paymentsApi.bankDeposits, { query: { from: '2027-01-01', to: '2027-01-31' } })
const reminders = () =>
  t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('platform.notification')
      .select('kind')
      .where('kind', 'like', 'payments.deposit_%')
      .execute(),
  )

it('waits for its slip, is pointed out when late, and is confirmed once', async () => {
  const [waiting] = await deposits()
  expect(waiting).toMatchObject({ amountFils: 20_000, confirmation: null, daysWaiting: 0 })
  await t.as(company, (ctx) => remindDeposits(ctx))
  expect(await reminders()).toEqual([])

  t.clock.advance({ days: 3 })
  await t.as(company, (ctx) => remindDeposits(ctx))
  await t.as(company, (ctx) => remindDeposits(ctx))
  expect(await reminders()).toEqual([{ kind: 'payments.deposit_unconfirmed' }])

  const confirm = (slipNumber: string, bankedFils: number) =>
    company.owner.call(paymentsApi.confirmBankDeposit, {
      params: { id: waiting?.id ?? '' },
      body: { slipNumber, bankedFils, fileId: null },
    })
  await confirm('SL-1', 19_900)
  expect((await deposits())[0]?.confirmation).toMatchObject({ slipNumber: 'SL-1', bankedFils: 19_900 })
  // The bank got less than left the drawer: somebody is told.
  expect((await reminders()).map((r) => r.kind)).toContain('payments.deposit_differs')
  await expect(confirm('SL-2', 20_000)).rejects.toMatchObject({ code: 'deposit_confirmed' })
})

it('is only for the people who look after the shifts', async () => {
  const cashier = await t.person(company, 'cashier', { name: 'Omar' })
  await expect(
    cashier.call(paymentsApi.bankDeposits, { query: { from: '2027-01-01', to: '2027-01-31' } }),
  ).rejects.toMatchObject({ status: 403 })
})
