import { guestsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import type { Answer, Request, Transport } from '../../platform/connectors/connector.ts'
import { sendReplies } from './application/reviews.ts'
import { practiceReplies } from './infrastructure/reviews/companies/practice.ts'
import { reviewCompany } from './infrastructure/reviews/registry.ts'

/** Public reviews beside our own feedback, answered only on a person's word. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-01-01T15:00:00Z')
})
afterAll(() => t.close())

const NOW = new Date('2027-01-01T15:00:00Z')

describe('google', () => {
  const values = {
    clientId: 'id',
    clientSecret: 'secret-token',
    refreshToken: 'refresh-token',
    accountId: '123',
    locationId: '456',
  }
  function network(answer: (key: string) => Answer | Error) {
    const calls: { url: URL; request: Request }[] = []
    const send: Transport = async (url, request) => {
      const address = new URL(url)
      calls.push({ url: address, request })
      const got = answer(`${request.method} ${address.pathname}`)
      if (got instanceof Error) throw got
      return got
    }
    return { calls, site: (v = values) => reviewCompany('google')?.connect(v, { send, now: NOW }) }
  }
  const said = (text: string, status = 200): Answer => ({ status, headers: {}, text })
  const page = JSON.stringify({
    reviews: [
      {
        reviewId: 'r-1',
        reviewer: { displayName: 'A guest' },
        starRating: 'TWO',
        comment: 'Cold food',
        createTime: '2027-01-01T10:00:00Z',
      },
    ],
  })
  const working = () =>
    network((key) =>
      said(key === 'POST /token' ? '{"access_token":"T"}' : key.startsWith('GET') ? page : '{}'),
    )

  it('signs in with the refresh token, reads and answers, on Google only', async () => {
    const net = working()
    const site = net.site()
    await expect(site?.list()).resolves.toMatchObject([{ id: 'r-1', rating: 2, comment: 'Cold food' }])
    await site?.reply('r-1', 'Sorry')
    expect(net.calls.map((c) => `${c.request.method} ${c.url.host}${c.url.pathname}`)).toEqual([
      'POST oauth2.googleapis.com/token',
      'GET mybusiness.googleapis.com/v4/accounts/123/locations/456/reviews',
      'PUT mybusiness.googleapis.com/v4/accounts/123/locations/456/reviews/r-1/reply',
    ])
    expect(net.calls.every((c) => !c.url.href.includes('secret-token'))).toBe(true)
  })

  it('takes a refusal, a broken answer, silence and a made-up address as nothing', async () => {
    for (const answer of [() => said('', 403), () => said('<html>'), () => new Error('timed out')]) {
      await expect(network(answer).site()?.list()).rejects.toThrow()
      await expect(network(answer).site()?.reply('r-1', 'x')).rejects.toThrow()
    }
    const net = working()
    await expect(net.site({ ...values, locationId: '../x' })?.list()).rejects.toThrow()
    await expect(net.site()?.reply('../../other', 'x')).rejects.toThrow()
    expect(net.calls.filter((c) => c.url.host === 'mybusiness.googleapis.com')).toEqual([])
  })
})

it('brings reviews into the feedback list once and publishes only what a person approved', async () => {
  const company = await t.company()
  const owner = company.owner
  await owner.call(guestsApi.saveReviewAccount, { body: { provider: 'test' } })
  await owner.call(guestsApi.fetchReviews)
  await owner.call(guestsApi.fetchReviews)
  const list = await owner.call(guestsApi.feedback, { query: { show: 'open' } })
  expect(list.items).toHaveLength(2)
  // Public reviews do not move the figure of our own guests.
  expect(list.count).toBe(0)
  const poor = list.items.find((f) => f.rating === 2) as (typeof list.items)[number]
  expect(poor).toMatchObject({ public: true, source: 'test', replyApprovedAt: null })
  expect(poor.suggestion).toMatch(/شكر/)

  const before = practiceReplies.length
  await t.drainEvents()
  await t.as(company, (ctx) => sendReplies(ctx))
  expect(practiceReplies.length).toBe(before)

  // What is said in public in the venue's name is not for the floor.
  const waiter = await t.person(company, 'waiter')
  await expect(
    waiter.call(guestsApi.replyToReview, { params: { id: poor.id }, body: { text: 'no' } }),
  ).rejects.toMatchObject({ status: 403 })
  await expect(waiter.call(guestsApi.draftReviewReply, { params: { id: poor.id } })).rejects.toMatchObject({
    status: 403,
  })

  await owner.call(guestsApi.replyToReview, { params: { id: poor.id }, body: { text: 'نعتذر منكم' } })
  await t.drainEvents()
  expect(practiceReplies.slice(before)).toEqual([{ reviewId: 'practice-2', text: 'نعتذر منكم' }])
  await expect(
    owner.call(guestsApi.replyToReview, { params: { id: poor.id }, body: { text: 'again' } }),
  ).rejects.toMatchObject({ code: 'review_answered' })
  const after = await owner.call(guestsApi.feedback, { query: { show: 'all' } })
  expect(after.items.find((f) => f.id === poor.id)?.replySentAt).not.toBeNull()
  // Fetched again, the answer given here stays.
  await owner.call(guestsApi.fetchReviews)
  expect(
    (await owner.call(guestsApi.feedback, { query: { show: 'all' } })).items.find((f) => f.id === poor.id),
  ).toMatchObject({ replyText: 'نعتذر منكم' })
})
