import { createHmac } from 'node:crypto'
import { catalogApi, inboxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { readOwner } from './domain/owner-words.ts'
import { testOutbox } from './infrastructure/providers.ts'

/** The assistant a person who works here asks on WhatsApp (E39). */

describe('what was written', () => {
  it('is a price change only when dish and figure are plain', () => {
    expect(readOwner('set latte to 18')).toEqual({ kind: 'price', mode: 'set', dish: 'latte', fils: 1_800 })
    expect(readOwner('Raise the latte by a dirham')).toEqual({
      kind: 'price',
      mode: 'up',
      dish: 'latte',
      fils: 100,
    })
    expect(readOwner('lower price of latte by 0.5 AED')).toMatchObject({ mode: 'down', fils: 50 })
    expect(readOwner('ارفع اللاتيه درهم')).toEqual({ kind: 'price', mode: 'up', dish: 'اللاتيه', fils: 100 })
    expect(readOwner('خلي سعر اللاتيه ب ١٨')).toEqual({
      kind: 'price',
      mode: 'set',
      dish: 'اللاتيه',
      fils: 1_800,
    })
    expect(readOwner('how was last night?').kind).toBe('question')
    expect(readOwner('make it cheaper').kind).toBe('question')
    expect(readOwner('نعم').kind).toBe('yes')
  })
})

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let account: { id: string }
const PHONE = '+971509998877'
let n = 0

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await company.owner.call(inboxApi.saveAccount, {
    params: { branchId: company.branchId },
    body: { channel: 'whatsapp', provider: 'test', phoneNumberId: `99${++n}`, appSecret: 'app-secret' },
  })
  const row = await t.as(company, (ctx) =>
    ctx.tx.selectFrom('inbox.account').select(['id', 'phoneNumberId']).executeTakeFirstOrThrow(),
  )
  account = { id: row.id }
})

let message = 0
async function writes(text: string, id = `wamid.${++message}`) {
  const row = await t.as(company, (ctx) =>
    ctx.tx.selectFrom('inbox.account').select('phoneNumberId').executeTakeFirstOrThrow(),
  )
  const body = JSON.stringify({
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: row.phoneNumberId },
              messages: [
                {
                  id,
                  from: PHONE.slice(1),
                  timestamp: String(Math.floor(t.clock.now().getTime() / 1000)),
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  })
  const before = testOutbox.length
  const response = await t.app.http.inject({
    method: 'POST',
    url: `/api/inbox/whatsapp/${account.id}`,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': `sha256=${createHmac('sha256', 'app-secret').update(body).digest('hex')}`,
    },
    payload: body,
  })
  expect(response.statusCode).toBe(200)
  return testOutbox.slice(before).map((m) => m.text)
}
const price = async () =>
  (await company.owner.call(catalogApi.getItem, { params: { id: menu.items.latte } })).priceFils

describe('the assistant on WhatsApp', () => {
  const link = async () => {
    const { code } = await company.owner.call(inboxApi.linkMyAssistant)
    const [hello] = await writes(`link ${code}`)
    expect(hello).toContain('linked')
  }

  it('changes a price only after a yes, and once', async () => {
    await link()
    const before = await price()
    const [ask] = await writes('raise latte by 1')
    expect(ask).toContain('yes or no')
    expect(await price()).toBe(before)
    const [done] = await writes('yes', 'wamid.yes-once')
    expect(done).toContain('now costs')
    expect(await writes('yes', 'wamid.yes-once')).toEqual([])
    expect(await price()).toBe(before + 100)
    expect((await writes('yes'))[0]).toContain('Nothing is waiting')
    // None of it is in the guests' conversations.
    expect((await company.owner.call(inboxApi.threads, { query: {} })).items).toEqual([])
  })

  it('answers about the figures, and gives a stranger nothing', async () => {
    const [stranger] = await writes('sales yesterday')
    expect(stranger ?? '').not.toContain('AED')
    await link()
    const [answer] = await writes('sales yesterday')
    expect(answer).toMatch(/\d{4}-\d{2}-\d{2}/)
    await company.owner.call(inboxApi.unlinkMyAssistant)
    expect((await writes('set latte to 99')).join()).not.toContain('yes or no')
    expect(await price()).not.toBe(9_900)
  })
})
