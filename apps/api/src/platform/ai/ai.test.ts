import { aiApi } from '@mubinflow/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AI_ENV, switchOn } from '../../../test/ai-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { imageQuote, recordUse, releaseHold, reserveImages, sellerImageGrant } from './account.ts'
import { askModel, setAiFetch } from './ask.ts'
import { type Reply, standIn } from './stand-in.ts'
import type { AiRequest } from './types.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp({ env: AI_ENV })
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
})
afterEach(() => setAiFetch(null))

const request: AiRequest = {
  instructions: 'Read this.',
  text: 'Lentil soup 20',
  files: [{ data: Buffer.from('%PDF-1.4'), mime: 'application/pdf' }],
  schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
}
const use = (reply: Reply) => {
  const s = standIn(() => reply)
  setAiFetch(s.fetcher)
  return s
}
const ask = () => askModel(t.app.services, { companyId: company.companyId }, 'menu.read', request)
const state = () => company.owner.call(aiApi.state)

describe.each(['anthropic', 'gemini', 'openai'] as const)('%s', (provider) => {
  beforeEach(() => switchOn(company.owner, { provider }))

  it('is asked with the key and the model, and its answer comes back with the cost', async () => {
    const s = use({ json: { dishes: 1 } })
    await expect(ask()).resolves.toEqual({ dishes: 1 })
    expect(s.asked).toMatchObject([{ provider, key: `stand-in-${provider}` }])
    expect(s.asked[0]?.body).toContain(Buffer.from('%PDF-1.4').toString('base64'))
    const now = await state()
    expect(now.uses).toMatchObject([{ purpose: 'menu.read', calls: 1 }])
    expect(now.spentFils).toBeGreaterThan(0)
  })

  it.each([
    ['refuses', { refused: true }, 'refused'],
    ['stops half way', { cutOff: true }, 'too_long'],
    ['writes prose instead', { raw: 'Sure! Here is the menu:' }, 'no_answer'],
    ['answers with a page of html', { broken: '<html>busy</html>' }, 'no_answer'],
    ['is not there', { down: true }, 'unreachable'],
    ['does not know the key', { status: 401 }, 'wrong_key'],
    ['is overloaded', { status: 429 }, 'provider_busy'],
    ['fails', { status: 500 }, 'provider_500'],
  ] as const)('says why when it %s', async (_name, reply, code) => {
    use(reply)
    await expect(ask()).rejects.toMatchObject({ code })
  })
})

describe('keys and the limit', () => {
  it('makes no call while nothing is switched on', async () => {
    const s = use({ json: {} })
    await expect(ask()).rejects.toMatchObject({ code: 'ai_off' })
    expect(s.asked).toEqual([])
    expect((await state()).problem).toBe('ai_off')
  })

  it('stops at the month’s limit and starts again in the next month', async () => {
    await switchOn(company.owner, { monthlyLimitFils: 2 })
    const s = use({ json: {} })
    // One call costs 1,000 × 4 + 200 × 20 micro-dollars: a little under 3 fils.
    await ask()
    await expect(ask()).rejects.toMatchObject({ code: 'ai_limit_reached' })
    expect(s.asked).toHaveLength(1)
    t.clock.advance({ days: 40 })
    await expect(ask()).resolves.toEqual({})
  })

  it('counts an answer that was no use, because it still cost money', async () => {
    await switchOn(company.owner)
    use({ refused: true })
    await expect(ask()).rejects.toMatchObject({ code: 'refused' })
    expect((await state()).spentFils).toBeGreaterThan(0)
  })

  it('uses the company’s own key, kept sealed and never sent back', async () => {
    await switchOn(company.owner, { keySource: 'own' })
    await expect(ask()).rejects.toMatchObject({ code: 'ai_no_key' })
    await company.owner.call(aiApi.saveKey, { body: { provider: 'anthropic', apiKey: 'sk-venue-secret' } })
    const s = use({ json: {} })
    await ask()
    expect(s.asked[0]?.key).toBe('sk-venue-secret')
    const now = await state()
    expect(now.ownKeys).toEqual(['anthropic'])
    expect(JSON.stringify(now)).not.toContain('sk-venue-secret')
    const stored = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.aiKey').selectAll().executeTakeFirstOrThrow(),
    )
    expect(stored.sealedKey).not.toContain('secret')
    await company.owner.call(aiApi.saveKey, { body: { provider: 'anthropic', apiKey: null } })
    expect((await state()).problem).toBe('ai_no_key')
  })

  it('refuses a model whose price nobody set, because its cost could not be counted', async () => {
    await switchOn(company.owner, { models: { anthropic: 'unpriced-model' } })
    await expect(ask()).rejects.toMatchObject({ code: 'ai_no_price' })
  })

  it('is the owner’s to set up', async () => {
    const manager = await t.person(company, 'manager', { name: 'Omar' })
    await expect(manager.call(aiApi.state)).rejects.toMatchObject({ status: 403 })
  })
})

describe('pictures', () => {
  // A picture costs 0.04 dollars: 14.69 fils.
  const quote = () => t.as(company, (ctx) => imageQuote(ctx, 'fal'))
  const reserve = (count: number) => t.as(company, (ctx) => reserveImages(ctx, 'fal', count))

  beforeEach(() => switchOn(company.owner, { monthlyLimitFils: 100 }))

  it('says the price and what is left before anything is spent', async () => {
    const q = await quote()
    expect(q).toMatchObject({ problem: null, model: 'fal-test', keySource: 'seller', limitFils: 100 })
    expect(q.pricePerImageFils).toBeCloseTo(14.69)
    expect(q.leftFils).toBe(100)
  })

  it('refuses a batch that would pass the limit, also when two ask at once', async () => {
    await expect(reserve(7)).rejects.toMatchObject({ code: 'ai_limit_reached' })
    const both = await Promise.allSettled([reserve(4), reserve(4)])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  it('counts only pictures that came back and frees the rest', async () => {
    const { grant, holdId } = await reserve(6)
    expect(grant).toMatchObject({ keySource: 'seller', model: 'fal-test' })
    await t.as(company, (ctx) =>
      recordUse(ctx, grant, 'picture.make', { inputTokens: 0, outputTokens: 0, images: 2 }, holdId),
    )
    // Still set aside: the four not made yet.
    expect((await quote()).usedFils).toBeCloseTo(6 * 14.69)
    await t.as(company, (ctx) => releaseHold(ctx, holdId))
    expect((await quote()).usedFils).toBeCloseTo(2 * 14.69)
  })

  it('forgets a hold nobody released', async () => {
    await reserve(6)
    t.clock.advance({ hours: 1 })
    expect((await quote()).usedFils).toBe(0)
  })

  it('gives the seller’s scripts the seller’s key without a company', () => {
    const { ai } = t.app.services.config
    expect(sellerImageGrant(ai, 'fal')).toMatchObject({ apiKey: 'stand-in-fal', keySource: 'seller' })
    expect(sellerImageGrant(ai, 'openai')).toBeNull()
  })
})

describe('the seller’s key with no ceiling set', () => {
  it('is still held to the usual limit, whatever a new company writes in its own settings', async () => {
    const config = t.app.services.config.ai as { sellerLimitFils: number | null }
    const before = config.sellerLimitFils
    config.sellerLimitFils = null
    try {
      await switchOn(company.owner, { monthlyLimitFils: 100_000_000 })
      await expect(t.as(company, (ctx) => imageQuote(ctx, 'openai'))).resolves.toMatchObject({
        limitFils: 5_000,
      })
    } finally {
      config.sellerLimitFils = before
    }
  })
})
