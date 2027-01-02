import { guestOrderingApi as api } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { sendQueuedReceipts } from '../src/modules/ordering/index.ts'
import { saveMailAccount } from '../src/platform/mail/account.ts'
import { failNextTestEmail, testMail } from '../src/platform/mail/sender.ts'
import { seedTables } from './floor-fixture.ts'
import { phoneAt } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { type SeededMenu, seedMenu } from './menu-fixture.ts'
import { payOnline, useTestGateway } from './payments-fixture.ts'

/** A guest pays at the table and has the receipt emailed, from the company's one email account. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let token: string

beforeAll(async () => {
  t = await createTestApp()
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

const page = () => t.anonymous().call(api.receipt, { params: { token } })
const ask = (email: string, language: 'en' | 'ar' = 'en') =>
  t.anonymous().call(api.emailReceipt, { params: { token }, body: { email, language } })
const deliver = () => t.as(company, sendQueuedReceipts)
const queue = async () => {
  const { rows } = await t.as(company, ({ tx }) =>
    sql<{ status: string; addressSealed: string | null; linkSealed: string | null }>`
      select status, address_sealed as "addressSealed", link_sealed as "linkSealed"
      from ordering.receipt_email order by at, id`.execute(tx),
  )
  return rows
}
const connect = () =>
  t.as(company, (ctx) =>
    saveMailAccount(ctx, {
      provider: 'test',
      url: '',
      fromAddress: 'receipts@palm.example',
      fromName: 'Palm Kitchen',
      token: '',
    }),
  )

it('is not offered until an email account is connected', async () => {
  expect((await page()).canEmail).toBe(false)
  await expect(ask('noor@example.com')).rejects.toMatchObject({ code: 'messages_unavailable' })
  await connect()
  expect((await page()).canEmail).toBe(true)
})

it('sends the link once, keeping the address only until it has gone', async () => {
  await ask('Noor@Example.com')
  await ask('noor@example.com')
  // Waiting: one message, and neither the address nor the link can be read in the database.
  const [waiting, ...more] = await queue()
  expect(more).toHaveLength(0)
  expect(waiting?.status).toBe('queued')
  expect(`${waiting?.addressSealed} ${waiting?.linkSealed}`).not.toMatch(/noor|receipt\//i)

  testMail.length = 0
  await deliver()
  await deliver()
  expect(testMail).toHaveLength(1)
  expect(testMail[0]).toMatchObject({ to: 'noor@example.com', from: 'receipts@palm.example' })
  expect(testMail[0]?.text).toContain(`/receipt/${token}`)
  expect(await queue()).toEqual([{ status: 'sent', addressSealed: null, linkSealed: null }])
})

it('writes in Arabic when asked in Arabic, and notes what the service refused', async () => {
  testMail.length = 0
  await ask('layla@example.com', 'ar')
  await deliver()
  expect(testMail[0]?.subject).toMatch(/إيصال/)

  await ask('omar@example.com')
  failNextTestEmail()
  await deliver()
  const rows = await queue()
  expect(rows.filter((r) => r.status === 'failed')).toEqual([
    { status: 'failed', addressSealed: null, linkSealed: null },
  ])
  expect(rows.filter((r) => r.status === 'queued')).toHaveLength(0)
})

it('stops after a few sends of one receipt', async () => {
  await expect(
    (async () => {
      for (let n = 0; n < 10; n += 1) await ask(`guest${n}@example.com`)
    })(),
  ).rejects.toMatchObject({ code: 'receipt_too_often' })
})
