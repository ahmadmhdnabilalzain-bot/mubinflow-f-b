import { guestsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { findOrCreateGuest } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('making up for a bad visit', () => {
  it('puts credit on the guest’s account with the answer, once, from somebody who may give it', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const guest = await t.as(company, (ctx) =>
      findOrCreateGuest(ctx, { name: 'Saif', phone: '0501112233', language: 'en', source: 'test' }),
    )
    await company.owner.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 1 } })
    await company.owner.call(guestsApi.addFeedback, { body: { rating: 2 } })
    const rows = (await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })).items
    const saif = rows.find((f) => f.guestName === 'Saif')
    const anonymous = rows.find((f) => f.guestName === null)
    const answer = (id: string, who = company.owner, offerFils = 5_000) =>
      who.call(guestsApi.handleFeedback, {
        params: { id },
        body: { note: 'Called and apologised', offerFils },
      })

    // Nobody to give it to.
    await expect(answer(anonymous?.id as string)).rejects.toMatchObject({ code: 'offer_needs_guest' })
    await answer(saif?.id as string)
    await expect(answer(saif?.id as string)).rejects.toMatchObject({ code: 'offer_made' })
    const accounts = await company.owner.call(guestsApi.listValue, { query: {} })
    expect(accounts).toMatchObject([
      { kind: 'store_credit', guestId: guest.id, balance: 5_000, expiresOn: '2027-04-01' },
    ])
    const done = (await company.owner.call(guestsApi.feedback, { query: { show: 'all' } })).items
    expect(done.find((f) => f.id === saif?.id)).toMatchObject({ offerFils: 5_000 })
  })

  it('needs the right to give credit', async () => {
    const company = await t.company()
    const guest = await t.as(company, (ctx) =>
      findOrCreateGuest(ctx, { name: 'Mona', phone: '0502223344', language: 'en', source: 'test' }),
    )
    await company.owner.call(guestsApi.addFeedback, { body: { guestId: guest.id, rating: 1 } })
    const [row] = (await company.owner.call(guestsApi.feedback, { query: {} })).items
    const cashier = await t.person(company, 'cashier', { branchId: company.branchId })
    await expect(
      cashier.call(guestsApi.handleFeedback, {
        params: { id: row?.id as string },
        body: { note: 'Sorry', offerFils: 5_000 },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('the do-not-serve list', () => {
  it('lists the blocked guests, for those who browse profiles', async () => {
    const company = await t.company()
    const make = (name: string, phone: string) =>
      company.owner.call(guestsApi.create, { body: { name, phones: [phone] } })
    const omar = await make('Omar', '0501234567')
    await make('Sara', '0507654321')
    await company.owner.call(guestsApi.setStatus, {
      params: { id: omar.id },
      body: { vip: false, blockedReason: 'Left without paying' },
    })
    const list = await company.owner.call(guestsApi.list, { query: { segment: 'blocked' } })
    expect(list.items.map((g) => g.name)).toEqual(['Omar'])
    const waiter = await t.person(company, 'waiter', { branchId: company.branchId })
    await expect(waiter.call(guestsApi.list, { query: { segment: 'blocked' } })).rejects.toMatchObject({
      status: 403,
    })
  })
})
