import { channelsApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliver, latte, orderMessage, registerForVat, seedApp } from './channels-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** What the delivery apps took from guests for us shows where the money is looked up. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
})
afterAll(() => t.close())

it('lists an app sale among the payments, and what was taken back off it', async () => {
  const company: TestCompany = await t.company()
  await registerForVat(company)
  const menu = await seedMenu(t, company)
  const app = await seedApp(company)
  expect(await deliver(t, app, orderMessage(t.clock.now(), 'M1', [latte(menu)]))).toBe(200)
  await t.drainEvents()
  const [order] = (await company.owner.call(channelsApi.queue)).waiting
  await company.owner.call(channelsApi.accept, { params: { id: order?.id ?? '' } })
  await company.owner.call(channelsApi.ready, { params: { id: order?.id ?? '' } })
  await t.drainEvents()
  const list = () =>
    company.owner.call(paymentsApi.list, {
      query: { from: '2027-01-01', to: '2027-01-01', method: 'aggregator' },
    })
  expect(await list()).toMatchObject([
    { kind: 'payment', method: 'aggregator', amountFils: 2_000, by: 'Talabat' },
  ])
  await company.owner.call(channelsApi.cancel, {
    params: { id: order?.id ?? '' },
    body: { made: true, reason: 'App called' },
  })
  await t.drainEvents()
  expect((await list()).map((r) => [r.kind, r.amountFils]).sort()).toEqual([
    ['payment', 2_000],
    ['refund', 2_000],
  ])
})
