import { guestOrderingApi, publicPageApi, webAddressApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { setDomainProbe, shopLink } from '../src/modules/ordering/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** A restaurant's own address: proved theirs, pointing here, then it opens their shop. */

let t: TestApp
let company: TestCompany
let other: TestCompany
const texts = new Map<string, string[]>()
const pointing = new Set<string>()

beforeAll(async () => {
  t = await createTestApp()
  setDomainProbe(t.app.services, {
    text: async (name) => texts.get(name) ?? [],
    addresses: async (name) =>
      pointing.has(name) || name === 'localhost' ? ['192.0.2.7'] : ['198.51.100.1'],
    secure: async () => true,
  })
  company = await t.company()
  other = await t.company()
  await company.owner.call(guestOrderingApi.saveShop, { body: { enabled: true } })
})
afterAll(() => t.close())

const allowed = async (domain: string) =>
  (await t.app.http.inject({ method: 'GET', url: `/api/guest/domain-allowed?domain=${domain}` })).statusCode

it('works only once it is theirs and points here, and then only for them', async () => {
  const host = 'order.palmkitchen.example'
  const set = await company.owner.call(webAddressApi.save, { body: { host: 'Order.PalmKitchen.example' } })
  expect(set).toMatchObject({ host, verified: false })
  expect(await allowed(host)).toBe(404)
  expect((await company.owner.call(webAddressApi.check)).found).toEqual({
    owned: false,
    pointsHere: false,
    secure: false,
  })

  pointing.add(host)
  expect((await company.owner.call(webAddressApi.check)).verified).toBe(false)
  texts.set(set.proof?.name ?? '', [set.proof?.value ?? ''])
  const checked = await company.owner.call(webAddressApi.check)
  expect(checked).toMatchObject({ verified: true, found: { owned: true, pointsHere: true, secure: true } })
  expect(await allowed(host)).toBe(200)
  // Links the system sends from now on carry their own name.
  expect(await t.as(company, (ctx) => shopLink(ctx.inBranch(company.branchId), null))).toBe(
    `https://${host}/order/${company.branchId}`,
  )

  const visit = (url: string, at = host) => t.app.http.inject({ method: 'GET', url, headers: { host: at } })
  expect((await visit('/')).headers.location).toBe(`/order/${company.branchId}`)
  expect((await visit('/book')).headers.location).toBe(`/book/${company.branchId}`)
  expect((await visit('/', 'somebody-else.example')).statusCode).not.toBe(302)
  expect((await visit('/api/health')).statusCode).toBe(200)

  // With a public page, that is the front door. The menu and booking addresses stay as they were.
  await company.owner.call(publicPageApi.save, {
    params: { branchId: company.branchId },
    body: { slug: 'palm-kitchen', published: true, content: {} },
  })
  expect((await visit('/')).headers.location).toBe('/v/palm-kitchen')
  expect((await visit('/book')).headers.location).toBe(`/book/${company.branchId}`)

  // Somebody else cannot take it over: their proof is another value.
  await other.owner.call(webAddressApi.save, { body: { host } })
  expect((await other.owner.call(webAddressApi.check)).verified).toBe(false)
  expect(await allowed(host)).toBe(200)

  pointing.delete(host)
  expect((await company.owner.call(webAddressApi.check)).verified).toBe(false)
  expect(await allowed(host)).toBe(404)
})

it('refuses what is not a name, and our own', async () => {
  for (const host of ['localhost', 'https://x.example', 'x', 'a b.example']) {
    await expect(company.owner.call(webAddressApi.save, { body: { host } })).rejects.toThrow()
  }
})
