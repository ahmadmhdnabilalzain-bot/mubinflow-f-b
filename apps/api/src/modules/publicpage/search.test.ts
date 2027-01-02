import { publicPageApi as api, guestOrderingApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { venueStructuredData } from './index.ts'

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
})
afterAll(() => t.close())

const save = (published: boolean, content: Record<string, unknown> = {}) =>
  company.owner.call(api.save, {
    params: { branchId: company.branchId },
    body: { slug: 'found-house', published, content },
  })
const data = async (lang: 'en' | 'ar' = 'en') => {
  const json = await venueStructuredData(t.app.services, 'found-house', lang)
  return json === null ? null : JSON.parse(json)
}
const get = (url: string) => t.app.http.inject({ method: 'GET', url })

describe('search data of a published page', () => {
  it('is there only while the page is published', async () => {
    await save(false)
    expect(await data()).toBeNull()
    expect((await get('/sitemap.xml')).body).not.toContain('found-house')
    await save(true)
    expect(await data()).toMatchObject({ '@type': 'Restaurant' })
    const sitemap = await get('/sitemap.xml')
    expect(sitemap.headers['content-type']).toContain('application/xml')
    expect(sitemap.body).toContain('/v/found-house?lang=ar</loc>')
    expect((await get('/robots.txt')).body).toContain('/sitemap.xml')
  })

  it('tells the menu of the online shop, never its alcohol, and hours only where guests can book', async () => {
    await seedMenu(t, company)
    await save(true)
    const before = await data()
    expect(before).not.toHaveProperty('hasMenu')
    expect(before).not.toHaveProperty('openingHoursSpecification')

    const rules = await company.owner.call(reservationsApi.getRules)
    await company.owner.call(reservationsApi.saveRules, { body: { ...rules, online: true } })
    const { paused: _, busy: __, url: ___, ...shop } = await company.owner.call(guestOrderingApi.getShop)
    await company.owner.call(guestOrderingApi.saveShop, { body: { ...shop, enabled: true, pickup: true } })
    const after = await data()
    expect(after.openingHoursSpecification).toHaveLength(1)
    const text = JSON.stringify(after.hasMenu)
    expect(text).toContain('Latte')
    expect(text).not.toContain('Mojito')

    await save(true, { pickup: false, dineIn: false })
    const hidden = await data()
    for (const key of ['hasMenu', 'openingHoursSpecification', 'acceptsReservations', 'potentialAction']) {
      expect(hidden).not.toHaveProperty(key)
    }
  })

  it('gives a venue with its own web address that address, and lists its page only there', async () => {
    await save(true)
    await t.as(company, (ctx) =>
      ctx.tx
        .insertInto('ordering.webAddress')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          host: 'order.found-house.test',
          verifiedAt: ctx.now.toISOString(),
        })
        .execute(),
    )
    expect(await data('ar')).toMatchObject({ url: 'https://order.found-house.test/v/found-house?lang=ar' })
    expect((await get('/sitemap.xml')).body).not.toContain('found-house')
    const own = await t.app.http.inject({
      method: 'GET',
      url: '/sitemap.xml',
      headers: { host: 'order.found-house.test' },
    })
    expect(own.body).toContain('<loc>https://order.found-house.test/v/found-house</loc>')
    const rules = await t.app.http.inject({
      method: 'GET',
      url: '/robots.txt',
      headers: { host: 'order.found-house.test' },
    })
    expect(rules.body).toContain('Sitemap: https://order.found-house.test/sitemap.xml')
  })
})
