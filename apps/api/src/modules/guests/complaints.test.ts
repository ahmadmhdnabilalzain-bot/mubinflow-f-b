import { complaintsApi, guestsApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { followUpComplaints } from './application/complaint-cases.ts'
import { findOrCreateGuest } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const guestIn = (company: TestCompany, name: string, phone: string) =>
  t.as(company, (ctx) => findOrCreateGuest(ctx, { name, phone, language: 'en', source: 'test' }))
const rows = async (company: TestCompany) =>
  (await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })).items
const run = async (company: TestCompany) => {
  await t.as(company, followUpComplaints)
  await t.drainEvents()
}
const notices = (company: TestCompany) =>
  t.as(company, (ctx) => ctx.tx.selectFrom('platform.notification').select(['kind', 'userId']).execute())
const questionsSent = async (company: TestCompany) =>
  (
    await t.as(company, (ctx) =>
      ctx.tx.selectFrom('inbox.message').select('body').where('kind', '=', 'complaint_followup').execute(),
    )
  ).map((m) => m.body)
const tokenIn = (body: string | undefined) => /\/ask\/([\w-]+)/.exec(body ?? '')?.[1] as string

describe('a complaint followed to the end', () => {
  it('has a deadline at once, one person, a cost, and one question that can open it again', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const manager = await t.person(company, 'manager', { branchId: company.branchId, name: 'Maya' })
    const guest = await guestIn(company, 'Saif', '0501112233')
    await company.owner.call(guestsApi.addFeedback, {
      body: { guestId: guest.id, rating: 2, comment: 'Cold' },
    })
    await company.owner.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 5 } })

    const all = await rows(company)
    const bad = all.find((f) => f.rating === 2) as (typeof all)[number]
    // A happy visit is not a complaint.
    expect(all.find((f) => f.rating === 5)?.complaint).toBeNull()
    expect(bad).toMatchObject({
      canAsk: true,
      complaint: { dueAt: '2027-01-02T08:00:00.000Z', overdue: false, inChargeName: null },
    })

    const people = await company.owner.call(complaintsApi.people)
    expect(people.map((p) => p.name)).toContain('Maya')
    await company.owner.call(complaintsApi.take, { params: { id: bad.id }, body: { userId: manager.userId } })
    expect((await rows(company)).find((f) => f.id === bad.id)?.complaint?.inChargeName).toBe('Maya')
    expect(await notices(company)).toContainEqual({ kind: 'guests.complaint_yours', userId: manager.userId })

    // Past its deadline: said once, however often the server looks.
    t.clock.advance({ hours: 25 })
    await run(company)
    await run(company)
    const late = (await notices(company)).filter((n) => n.kind === 'guests.complaint_late')
    expect(late).toHaveLength(2)
    expect(await company.owner.call(complaintsApi.figures)).toMatchObject({ open: 1, overdue: 1 })

    await manager.call(guestsApi.handleFeedback, {
      params: { id: bad.id },
      body: { note: 'Called, apologised', costFils: 1_500, askOk: true },
    })
    expect(await company.owner.call(complaintsApi.figures)).toMatchObject({
      open: 0,
      overdue: 0,
      costFils: 1_500,
    })
    // Not before its time.
    await run(company)
    expect((await rows(company)).find((f) => f.id === bad.id)?.complaint?.askedAt).toBeNull()

    t.clock.advance({ days: 3 })
    await run(company)
    await run(company)
    const sent = await questionsSent(company)
    expect(sent).toHaveLength(1)
    const token = tokenIn(sent[0])

    const anyone = t.anonymous()
    expect(await anyone.call(complaintsApi.question, { params: { token } })).toMatchObject({
      kind: 'complaint',
      answered: false,
    })
    await anyone.call(complaintsApi.answer, {
      params: { token },
      body: { answer: 'no', comment: 'Nobody called me' },
    })
    // A second tap changes nothing.
    await anyone.call(complaintsApi.answer, { params: { token }, body: { answer: 'yes' } })
    const again = (await rows(company)).find((f) => f.id === bad.id)
    expect(again).toMatchObject({
      handledAt: null,
      complaint: { answer: 'no', answerComment: 'Nobody called me', inChargeName: 'Maya' },
    })
    expect(await notices(company)).toContainEqual({
      kind: 'guests.complaint_not_right',
      userId: manager.userId,
    })
    expect(await company.owner.call(complaintsApi.figures)).toMatchObject({
      open: 1,
      answered: 1,
      putRight: 0,
    })
  })

  it('asks nobody who did not agree, and nobody without a profile', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const guest = await guestIn(company, 'Mona', '0502223344')
    await company.owner.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 1 } })
    await company.owner.call(guestsApi.addFeedback, { body: { rating: 1 } })
    const all = await rows(company)
    const mona = all.find((f) => f.guestName === 'Mona')?.id as string
    const nobody = all.find((f) => f.guestName === null)?.id as string
    await expect(
      company.owner.call(guestsApi.handleFeedback, {
        params: { id: nobody },
        body: { note: 'Sorry', askOk: true },
      }),
    ).rejects.toMatchObject({ code: 'ask_needs_guest' })
    await company.owner.call(guestsApi.handleFeedback, { params: { id: mona }, body: { note: 'Sorry' } })
    t.clock.advance({ days: 5 })
    await run(company)
    expect(await questionsSent(company)).toEqual([])
    expect((await rows(company)).find((f) => f.id === mona)?.complaint?.askedAt).toBeNull()
  })

  it('stays inside its branch and its company, and needs the right', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const other = await t.company()
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    await company.owner.call(guestsApi.addFeedback, { body: { rating: 1 } })
    const [row] = await rows(company)
    const id = row?.id as string
    const elsewhere = await t.person(company, 'manager', { branchId: second.id, name: 'Far' })
    const waiter = await t.person(company, 'waiter', { branchId: company.branchId })
    const take = (who: typeof company.owner, userId: string) =>
      who.call(complaintsApi.take, { params: { id }, body: { userId } })
    // Somebody who does not work there cannot be put in charge, or take it.
    await expect(take(company.owner, elsewhere.userId)).rejects.toMatchObject({ code: 'complaint_person' })
    await expect(take(elsewhere, elsewhere.userId)).rejects.toMatchObject({ status: 404 })
    await expect(take(other.owner, elsewhere.userId)).rejects.toMatchObject({ status: 404 })
    await expect(take(waiter, waiter.userId)).rejects.toMatchObject({ status: 403 })
    expect(await other.owner.call(complaintsApi.figures)).toMatchObject({ open: 0 })
    await expect(
      t.anonymous().call(complaintsApi.question, { params: { token: 'x'.repeat(24) } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('uses the deadlines the owner set', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    await company.owner.call(complaintsApi.saveSettings, { body: { answerHours: 4, askAfterDays: 0 } })
    await company.owner.call(guestsApi.addFeedback, { body: { rating: 3 } })
    expect((await rows(company))[0]?.complaint?.dueAt).toBe('2027-01-01T12:00:00.000Z')
  })
})
