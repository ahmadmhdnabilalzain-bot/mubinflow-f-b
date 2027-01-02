import { guestOrderingApi as api, inboxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliverOutbox } from '../src/modules/inbox/index.ts'
import { testOutbox } from '../src/modules/inbox/infrastructure/providers.ts'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { payOnline, useTestGateway } from './payments-fixture.ts'

/** A guest pays at the table and has the receipt sent: ordering asks, the inbox sends. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let token: string

beforeAll(async () => {
  t = await createTestApp()
  await t.app.startBackground()
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  await useTestGateway(company)
  await company.owner.call(api.saveSettings, { body: { defaultMode: 'pay' } })
  const guest = await phoneAt(t, company, tables.T1)
  await guest.call(api.send, {
    body: {
      lines: [
        { menuItemId: menu.items.latte, qty: 1_000, options: [{ optionId: menu.options['Full fat'] ?? '' }] },
      ],
    },
  })
  const started = await guest.call(api.pay, { body: { pay: { what: 'all' }, tipFils: 0, language: 'en' } })
  await payOnline(t, started.payUrl)
  await t.drainEvents()
  token = (await guest.call(api.payment, { params: { id: started.paymentId } })).receiptToken ?? ''
})
afterAll(() => t.close())

it('does not offer it while nothing is connected on a live system, and sends it once by text message', async () => {
  const { config } = t.app.services
  const was = config.env
  config.env = 'production'
  try {
    expect((await t.anonymous().call(api.receipt, { params: { token } })).canSend).toBe(false)
  } finally {
    config.env = was
  }
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'sms', provider: 'test', senderId: 'PALM' },
  })
  expect((await t.anonymous().call(api.receipt, { params: { token } })).canSend).toBe(true)
  const ask = () =>
    t.anonymous().call(api.sendReceipt, { params: { token }, body: { phone: '0505111222', language: 'en' } })
  await ask()
  await ask()
  await deliverOutbox(t.app.services)
  const sent = testOutbox.filter((m) => m.to === '+971505111222')
  // Asked twice in a minute, sent once.
  expect(sent).toHaveLength(1)
  expect(sent[0]?.text).toContain(`/receipt/${token}`)
})

it('is not offered once the venue switched that text off', async () => {
  await company.owner.call(inboxApi.saveText, {
    params: { kind: 'receipt' },
    body: { bodyEn: '{link}', bodyAr: '{link}', enabled: false },
  })
  const { config } = t.app.services
  const was = config.env
  config.env = 'production'
  try {
    expect((await t.anonymous().call(api.receipt, { params: { token } })).canSend).toBe(false)
  } finally {
    config.env = was
  }
})
