import { guestOrderingApi as api, guestsApi, orderingApi } from '@mubinflow/contracts'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setPushTransport } from '../src/platform/notices/send.ts'
import { shopVisitor } from './guest-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { decrypt, pushPhone } from './push-fixture.ts'

/** A guest installs the venue's app, asks for its offers, gets a campaign and stops them again. */

let t: TestApp
let company: TestCompany
const pushed: { endpoint: string; message: { title: string; body: string; url: string } }[] = []
let answer = 201
const device = pushPhone()
const ENDPOINT = 'https://push.example.com/guest'

beforeAll(async () => {
  t = await createTestApp()
  // 10:00 in the UAE: inside the hours offers may be sent.
  t.clock.set('2027-01-01T06:00:00Z')
  company = await t.company()
  await seedMenu(t, company)
  const current = await company.owner.call(orderingApi.board).then(() => company.owner.call(api.getShop))
  const { url: _url, paused: _paused, busy: _busy, ...settings } = current
  await company.owner.call(api.saveShop, { body: { ...settings, enabled: true, pickup: true } })
  setPushTransport(t.app.services, async (endpoint, _headers, body) => {
    if (answer === 201) {
      pushed.push({ endpoint, message: JSON.parse(decrypt(body, device.ecdh, device.auth)) })
    }
    return answer
  })
})
afterAll(() => t.close())

const url = (path: string) => `/api/guest/app/${company.branchId}/${path}`
const get = (path: string) => t.app.http.inject({ method: 'GET', url: url(path) })
const shop = () => t.anonymous().call(api.shopInfo, { params: { branchId: company.branchId } })

async function recognised(number: string) {
  const guest = await shopVisitor(t, company.branchId)
  const { testCode = '' } = await guest.call(api.phoneCode, { body: { phone: number, language: 'en' } })
  await guest.call(api.phoneVerify, { body: { code: testCode, name: 'Noor Ali', language: 'en' } })
  return guest
}
const subscription = { endpoint: ENDPOINT, keys: device.keys }
const campaign = (name: string, sendAt: string) =>
  company.owner.call(guestsApi.createCampaign, {
    body: {
      name,
      audience: { ready: 'all' },
      channel: 'app',
      messageEn: `${name} this week`,
      messageAr: 'عرض هذا الأسبوع',
      sendAt,
    },
  })
const approve = () =>
  company.owner.call(guestsApi.saveMarketingSettings, {
    body: { from: '09:00', to: '18:00', maxPerWeek: 5, approvalConfirmed: true },
  })
const reach = async () =>
  (await company.owner.call(guestsApi.countSegment, { body: { audience: { ready: 'all' }, channel: 'app' } }))
    .reachable
const sentNow = async () => {
  await t.app.worker.runDueSchedules()
  return pushed.splice(0)
}

describe('the app of a venue', () => {
  it('has the venue name, its colour and square icons, with and without a logo', async () => {
    const manifest = (await get('manifest.webmanifest')).json()
    expect(manifest).toMatchObject({
      start_url: `/order/${company.branchId}`,
      id: `/order/${company.branchId}`,
      scope: '/',
      display: 'standalone',
    })
    expect(manifest.name).toBeTruthy()
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i)
    for (const size of [180, 192, 512]) {
      const icon = await get(`icon-${size}.png`)
      expect(icon.headers['content-type']).toBe('image/png')
      expect(await sharp(icon.rawPayload).metadata()).toMatchObject({ width: size, height: size })
    }
    expect((await get('icon-999.png')).statusCode).toBe(404)
    expect(
      (await t.app.http.inject({ url: `/api/guest/app/${crypto.randomUUID()}/manifest.webmanifest` }))
        .statusCode,
    ).toBe(404)
  })

  it('offers notifications only where the venue does telemarketing, and only to a proven guest', async () => {
    expect((await shop()).app.offers).toBeNull()
    await approve()
    const { app } = await shop()
    expect(app.joinPath).toMatch(/^\/join\//)
    expect(app.offers?.publicKey).toBeTruthy()
    expect(app.offers?.wording.en).toContain('I agree')

    const stranger = await shopVisitor(t, company.branchId)
    await expect(
      stranger.call(api.appOffers, { body: { subscription, language: 'en' } }),
    ).rejects.toMatchObject({ code: 'guest_unknown' })
    expect(await reach()).toBe(0)
  })

  it('shows a campaign inside the sending hours, with the consent on record, and stops when asked', async () => {
    const guest = await recognised('050 111 2222')
    await guest.call(api.appOffers, { body: { subscription, language: 'en' } })
    await guest.call(api.appOffers, { body: { subscription, language: 'en' } })
    expect(await reach()).toBe(1)
    const { items } = await company.owner.call(guestsApi.list, { query: {} })
    const noor = await company.owner.call(guestsApi.get, { params: { id: items[0]?.id ?? '' } })
    expect(noor.marketing).toEqual(['app'])

    await campaign('Lunch', '2027-01-01T06:05:00Z')
    expect(await sentNow()).toEqual([])
    t.clock.set('2027-01-01T06:10:00Z')
    await t.app.worker.runDueSchedules()
    // Prepared in one round of jobs, sent in the next.
    t.clock.advance({ minutes: 1 })
    const got = await sentNow()
    expect(got).toEqual([
      {
        endpoint: ENDPOINT,
        message: { title: expect.any(String), body: 'Lunch this week', url: `/order/${company.branchId}` },
      },
    ])

    await guest.call(api.stopAppOffers, { body: { endpoint: ENDPOINT, language: 'en' } })
    expect(await reach()).toBe(0)
    expect((await company.owner.call(guestsApi.get, { params: { id: noor.id } })).marketing).toEqual([])
  })

  it('forgets a phone whose app was removed, and does not count it as sent', async () => {
    const guest = await recognised('050 333 4444')
    await guest.call(api.appOffers, { body: { subscription, language: 'en' } })
    t.clock.set('2027-01-02T06:00:00Z')
    answer = 410
    await campaign('Dinner', '2027-01-02T06:01:00Z')
    t.clock.set('2027-01-02T06:10:00Z')
    await t.app.worker.runDueSchedules()
    t.clock.advance({ minutes: 1 })
    await t.app.worker.runDueSchedules()
    expect(await reach()).toBe(0)
    const { items } = await company.owner.call(guestsApi.campaigns)
    expect(items.find((c) => c.name === 'Dinner')).toMatchObject({ recipients: 1, sent: 0 })
    answer = 201
  })
})
