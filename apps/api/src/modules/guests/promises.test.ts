import { guestsApi, identityApi, promisesApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { findOrCreateGuest, guestForOrder } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const guestIn = (company: TestCompany, name: string, phone: string) =>
  t.as(company, (ctx) => findOrCreateGuest(ctx, { name, phone, language: 'en', source: 'test' }))
const owed = async (who: Client, q: string) =>
  (await who.call(guestsApi.lookup, { query: { q } }))[0]?.promises.map((p) => p.what)

describe('the promise book', () => {
  it('goes with the guest to every branch until somebody keeps it, once', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const guest = await guestIn(company, 'Saif', '0501112233')
    const { id } = await company.owner.call(promisesApi.make, {
      body: { guestId: guest.id, what: 'Next dessert on us' },
    })
    // The book is read oldest first.
    t.clock.advance({ minutes: 1 })
    await company.owner.call(promisesApi.make, {
      body: { guestId: guest.id, what: 'A window table', validUntil: '2027-01-02' },
    })

    const waiter = await t.person(company, 'waiter', { branchId: second.id })
    const there = new Client(t.app, { ...waiter, token: waiter.token, branchId: second.id })
    expect(await owed(there, '0501112233')).toEqual(['Next dessert on us', 'A window table'])
    const onOrder = await t.as(company, (ctx) => guestForOrder(ctx, guest.id))
    expect(onOrder?.promises?.map((p) => p.what)).toEqual(['Next dessert on us', 'A window table'])

    // A waiter gives it, but may not promise.
    await expect(
      there.call(promisesApi.make, { body: { guestId: guest.id, what: 'Free lunch' } }),
    ).rejects.toMatchObject({ status: 403 })
    await there.call(promisesApi.keep, { params: { id } })
    await expect(company.owner.call(promisesApi.keep, { params: { id } })).rejects.toMatchObject({
      code: 'promise_closed',
    })

    // The day passes: not owed any more, and said so in the book.
    t.clock.set('2027-01-03T08:00:00Z')
    expect(await owed(company.owner, '0501112233')).toEqual([])
    expect(await company.owner.call(promisesApi.list, { query: {} })).toEqual([])
    const closed = await company.owner.call(promisesApi.list, { query: { show: 'closed' } })
    expect(closed.map((p) => [p.what, p.state, p.closedAtBranchId])).toEqual(
      expect.arrayContaining([
        ['Next dessert on us', 'kept', second.id],
        ['A window table', 'ran_out', null],
      ]),
    )
  })

  it('can be made with the answer to a complaint, and goes when the guest asks to be forgotten', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const guest = await guestIn(company, 'Mona', '0502223344')
    await company.owner.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 1 } })
    const [row] = (await company.owner.call(guestsApi.feedback, { query: {} })).items
    await company.owner.call(guestsApi.handleFeedback, {
      params: { id: row?.id as string },
      body: { note: 'Sorry', promise: 'Coffee on us' },
    })
    expect(await owed(company.owner, '0502223344')).toEqual(['Coffee on us'])
    await company.owner.call(guestsApi.erase, { params: { id: guest.id } })
    expect(await company.owner.call(promisesApi.list, { query: {} })).toEqual([])
  })

  it('stays with its company and moves with a merged profile', async () => {
    const company = await t.company()
    const other = await t.company()
    const a = await guestIn(company, 'Old', '0503334455')
    const b = await guestIn(company, 'New', '0504445566')
    const { id } = await company.owner.call(promisesApi.make, {
      body: { guestId: a.id, what: 'Starter on us' },
    })
    await expect(other.owner.call(promisesApi.keep, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      other.owner.call(promisesApi.make, { body: { guestId: a.id, what: 'Nothing here' } }),
    ).rejects.toMatchObject({ status: 404 })
    await company.owner.call(guestsApi.merge, { body: { fromId: a.id, intoId: b.id } })
    expect(await owed(company.owner, '0504445566')).toEqual(['Starter on us'])
  })
})
