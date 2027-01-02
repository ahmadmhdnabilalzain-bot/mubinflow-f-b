import { complaintsApi, guestsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function missing(company: TestCompany, name: string, phone: string, agrees: boolean) {
  const { id } = await company.owner.call(guestsApi.create, { body: { name, phones: [phone] } })
  if (agrees) {
    await company.owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['whatsapp'] } })
  }
  const slip = crypto.randomUUID()
  await t.as(company, (ctx) =>
    ctx.tx
      .insertInto('guests.slip')
      .values({
        id: slip,
        companyId: ctx.companyId,
        guestId: id,
        lastVisit: '2026-11-01',
        detectedOn: '2027-01-01',
        daysSince: 61,
        usualDays: 7,
      })
      .execute(),
  )
  return { id, slip }
}
const sent = async (company: TestCompany) => {
  await t.drainEvents()
  return t.as(company, async (ctx) =>
    (await ctx.tx.selectFrom('inbox.message').select('body').where('kind', '=', 'why_left').execute()).map(
      (m) => m.body,
    ),
  )
}
const slipping = async (company: TestCompany) =>
  (await company.owner.call(guestsApi.slipping, { query: {} })).items

describe('why a regular left', () => {
  it('asks once, only those who agreed, and counts each answer once', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const yes = await missing(company, 'Yes', '0501230001', true)
    const no = await missing(company, 'No', '0501230002', false)
    expect(Object.fromEntries((await slipping(company)).map((s) => [s.name, s.canAsk]))).toEqual({
      Yes: true,
      No: false,
    })
    const ask = (id: string) => company.owner.call(complaintsApi.askWhy, { params: { id } })
    await expect(ask(no.slip)).rejects.toMatchObject({ code: 'why_may_not_ask' })
    await ask(yes.slip)
    await expect(ask(yes.slip)).rejects.toMatchObject({ code: 'why_may_not_ask' })
    const messages = await sent(company)
    expect(messages).toHaveLength(1)
    const token = /\/ask\/([\w-]+)/.exec(messages[0] as string)?.[1] as string

    const anyone = t.anonymous()
    expect(await anyone.call(complaintsApi.question, { params: { token } })).toMatchObject({
      kind: 'why_left',
      answered: false,
    })
    // The answer of a complaint means nothing here.
    await expect(
      anyone.call(complaintsApi.answer, { params: { token }, body: { answer: 'yes' } }),
    ).rejects.toMatchObject({ code: 'answer_missing' })
    await anyone.call(complaintsApi.answer, { params: { token }, body: { why: 'price', comment: 'Dear' } })
    await anyone.call(complaintsApi.answer, { params: { token }, body: { why: 'food' } })
    // Told on the phone by the other one, who would not be sent a message.
    await company.owner.call(complaintsApi.writeWhy, { params: { id: no.slip }, body: { why: 'moved' } })
    await company.owner.call(complaintsApi.writeWhy, { params: { id: no.slip }, body: { why: 'price' } })

    expect(await company.owner.call(complaintsApi.whyFigures)).toEqual({
      asked: 2,
      answered: 2,
      reasons: [{ reason: 'price', count: 2 }],
    })
    expect((await slipping(company)).find((s) => s.name === 'Yes')).toMatchObject({
      why: 'price',
      whyComment: 'Dear',
      canAsk: false,
    })
  })

  it('stays with its company', async () => {
    const company = await t.company()
    const other = await t.company()
    const { slip } = await missing(company, 'Ali', '0501230003', true)
    await expect(other.owner.call(complaintsApi.askWhy, { params: { id: slip } })).rejects.toMatchObject({
      status: 404,
    })
    expect(await other.owner.call(complaintsApi.whyFigures)).toMatchObject({ asked: 0 })
    const waiter = await t.person(company, 'waiter', { branchId: company.branchId })
    await expect(
      waiter.call(complaintsApi.writeWhy, { params: { id: slip }, body: { why: 'busy' } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
