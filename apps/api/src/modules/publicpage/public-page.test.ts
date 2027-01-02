import { publicPageApi as api, guestOrderingApi, reservationsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
let company: TestCompany
let other: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  other = await t.company()
})
afterAll(() => t.close())

const params = () => ({ branchId: company.branchId })
const page = (over: { slug?: string; published?: boolean; content?: Record<string, unknown> } = {}) => ({
  slug: 'saffron-house',
  published: true,
  content: { headlineEn: 'Book or order', whatsapp: '050 123 4567' },
  ...over,
})
const save = (over?: Parameters<typeof page>[0]) =>
  company.owner.call(api.save, { params: params(), body: page(over) })
const show = (slug = 'saffron-house') => t.anonymous().call(api.show, { params: { slug } })

describe('the public page', () => {
  it('is there only once it is published', async () => {
    const before = await company.owner.call(api.settings, { params: params() })
    expect(before.settings).toBeNull()
    await save({ published: false })
    await expect(show()).rejects.toMatchObject({ code: 'not_found' })
    const saved = await save()
    expect(saved.url).toMatch(/\/v\/saffron-house$/)
    expect(await show()).toMatchObject({ headlineEn: 'Book or order', whatsapp: '971501234567' })
  })

  it('offers only what the venue has switched on, and only what the page does not hide', async () => {
    await save()
    expect(await show()).toMatchObject({ dineIn: false, delivery: false, pickup: false })
    const rules = await company.owner.call(reservationsApi.getRules)
    await company.owner.call(reservationsApi.saveRules, { body: { ...rules, online: true } })
    const shop = await company.owner.call(guestOrderingApi.getShop)
    const { paused: _, busy: __, url: ___, ...settings } = shop
    await company.owner.call(guestOrderingApi.saveShop, {
      body: { ...settings, enabled: true, pickup: true, delivery: false },
    })
    expect(await show()).toMatchObject({ dineIn: true, delivery: false, pickup: true })
    await save({ content: { pickup: false, call: false } })
    expect(await show()).toMatchObject({ dineIn: true, pickup: false, phone: null, whatsapp: null })
  })

  it('keeps one name for one venue', async () => {
    await save()
    await expect(
      other.owner.call(api.save, { params: { branchId: other.branchId }, body: page() }),
    ).rejects.toMatchObject({ code: 'page_name_taken' })
  })

  it('is edited only by someone with the permission in that branch', async () => {
    await expect(other.owner.call(api.settings, { params: params() })).rejects.toMatchObject({
      status: 404,
    })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(api.save, { params: params(), body: page() })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('counts what each link brings', async () => {
    await save()
    const from = (source: 'instagram' | 'google', step: 'view' | 'dine_in' | 'booked') =>
      t.anonymous().call(api.visit, { params: { slug: 'saffron-house' }, body: { source, step } })
    await from('instagram', 'view')
    await from('instagram', 'view')
    await from('instagram', 'dine_in')
    await from('instagram', 'booked')
    await from('google', 'view')
    const { sources } = await company.owner.call(api.settings, { params: params() })
    expect(sources).toEqual([
      { source: 'instagram', views: 2, choices: 1, bookings: 1 },
      { source: 'google', views: 1, choices: 0, bookings: 0 },
    ])
  })

  it('offers the waiting list only where it is open, in the venue’s order, with its booking times', async () => {
    await save({ content: { order: ['contact', 'choices'] } })
    const rules = await company.owner.call(reservationsApi.getRules)
    await company.owner.call(reservationsApi.saveRules, {
      body: { ...rules, online: true, waitlistOnline: false },
    })
    expect((await show()).extras).not.toContain('waitlist')
    await company.owner.call(reservationsApi.saveRules, {
      body: { ...rules, online: true, waitlistOnline: true },
    })
    const page = await show()
    expect(page.extras).toContain('waitlist')
    expect(page.order.slice(0, 3)).toEqual(['contact', 'choices', 'more'])
    expect(page.hours[0]).toMatchObject({ from: '12:00', to: '22:00' })
  })
})
