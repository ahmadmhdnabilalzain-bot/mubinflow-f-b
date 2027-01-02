import { guestOrderingApi as api, inboxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { deliverOutbox } from '../src/modules/inbox/index.ts'
import { testOutbox } from '../src/modules/inbox/infrastructure/providers.ts'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** A guest at the table proves their phone: ordering asks, the inbox sends. */

let t: TestApp
let company: TestCompany
let guest: Awaited<ReturnType<typeof phoneAt>>

beforeAll(async () => {
  t = await createTestApp()
  await t.app.startBackground()
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await seedMenu(t, company)
  guest = await phoneAt(t, company, (await seedTables(t, company)).T1)
})
afterAll(() => t.close())

const connect = (body: object) =>
  company.owner.call(inboxApi.saveAccount, { params: { branchId: company.branchId }, body: body as never })

it('sends nothing by WhatsApp, which refuses a free text to somebody who never wrote', async () => {
  await connect({ channel: 'whatsapp', provider: 'test', phoneNumberId: '100200' })
  await guest.call(api.phoneCode, { body: { phone: '0501110001', language: 'en' } })
  await deliverOutbox(t.app.services)
  expect(testOutbox.filter((m) => m.to === '+971501110001')).toEqual([])
})

it('sends the code by text message, tells the page nothing, and lets the guest in with it', async () => {
  await connect({ channel: 'sms', provider: 'test', senderId: 'PALM' })
  const answer = await guest.call(api.phoneCode, { body: { phone: '0501110002', language: 'en' } })
  expect(answer).toEqual({ ok: true })
  await deliverOutbox(t.app.services)
  const sent = testOutbox.filter((m) => m.to === '+971501110002')
  expect(sent).toHaveLength(1)
  const code = /\d{6}/.exec(sent[0]?.text ?? '')?.[0] ?? ''
  const { known } = await guest.call(api.phoneVerify, {
    body: { code, name: 'Layla Hassan', language: 'en' },
  })
  expect(known).toMatchObject({ name: 'Layla Hassan' })
})
