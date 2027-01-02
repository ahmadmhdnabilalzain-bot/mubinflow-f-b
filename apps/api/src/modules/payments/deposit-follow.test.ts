import { paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { remindDeposits } from './application/bank-deposits.ts'

/** A deposit is chased until its slip is in, and the slip's amount is held against the drawer's. */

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

const kinds = () =>
  t.as(company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', 'like', 'payments.deposit_%')
        .orderBy('kind')
        .execute()
    ).map((r) => r.kind),
  )
const remind = () => t.as(company, (ctx) => remindDeposits(ctx))

it('reminds once when there is still no slip after two days, and says when the amounts differ', async () => {
  await remind()
  expect(await kinds()).toEqual([])
  t.clock.advance({ days: 3 })
  await remind()
  await remind()
  expect(await kinds()).toEqual(['payments.deposit_unconfirmed'])

  const [deposit] = await company.owner.call(paymentsApi.bankDeposits, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  await company.owner.call(paymentsApi.confirmDeposit, {
    params: { id: deposit?.id ?? '' },
    body: { reference: 'SL-1', bankedFils: 19_900 },
  })
  expect(await kinds()).toEqual(['payments.deposit_differs', 'payments.deposit_unconfirmed'])
  const [after] = await company.owner.call(paymentsApi.bankDeposits, {
    query: { from: '2027-01-01', to: '2027-01-31' },
  })
  expect(after?.slip).toMatchObject({ reference: 'SL-1', bankedFils: 19_900 })
})
