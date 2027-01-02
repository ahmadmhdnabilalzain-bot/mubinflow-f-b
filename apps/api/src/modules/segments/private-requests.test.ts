import {
  cateringPublicApi,
  floorApi,
  identityApi,
  privateEventsApi,
  privateRequestApi,
  purchasingApi,
} from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { giveTrn, payOnline, useTestGateway } from '../../../test/payments-fixture.ts'
import { testMail } from '../../platform/mail/sender.ts'

// A guest asks for a private event, gets a quotation and pays the deposit online. 1 January 2027, 12:00 in Dubai.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const id = () => crypto.randomUUID()

async function venue() {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const { owner, branchId } = company
  await owner.call(floorApi.quickSetup, { body: { areas: [{ name: 'Terrace', count: 2, seats: 4 }] } })
  await giveTrn(company)
  await useTestGateway(company)
  await owner.call(privateRequestApi.saveSettings, { body: { open: true } })
  const guest = t.anonymous()
  const ask = (more: Record<string, unknown> = {}) =>
    guest.call(privateRequestApi.ask, {
      params: { branchId },
      body: {
        day: '2027-03-01',
        startTime: '19:00',
        guests: 40,
        name: 'Maha',
        phone: '0501234567',
        email: 'maha@example.com',
        note: 'Engagement',
        language: 'en',
        requestKey: id(),
        ...more,
      },
    })
  const events = async () => await owner.call(privateEventsApi.events, { query: { which: 'open' } })
  return { company, owner, branchId, guest, ask, events }
}

describe('a private event asked for online', () => {
  it('is not rewritten by sending it again once the team has it', async () => {
    const v = await venue()
    const requestKey = id()
    await v.ask({ requestKey })
    await v.owner.call(privateEventsApi.addQuote, {
      params: { id: requestKey },
      body: {
        id: id(),
        guests: 40,
        depositBp: 5_000,
        lines: [{ id: id(), kind: 'per_head', name: 'Dinner', unitFils: 10_000 }],
      },
    })
    await v.ask({ requestKey, guests: 200, name: 'Other', email: 'other@example.com', phone: '0509999999' })
    expect(await v.events()).toMatchObject([{ status: 'quoted', guests: 40, clientName: 'Maha' }])
  })

  it('arrives as an enquiry once, is quoted, and its deposit paid online is invoiced', async () => {
    const v = await venue()
    const [terrace] = (await v.owner.call(floorApi.getPlan)).areas
    const requestKey = id()
    await v.ask({ requestKey, areaId: terrace?.id })
    await v.ask({ requestKey, areaId: terrace?.id })
    expect(await v.events()).toMatchObject([{ status: 'inquiry', guests: 40, place: 'Terrace' }])
    await t.drainEvents()
    const { items } = await v.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.map((n) => n.kind)).toContain('segments.private_request')

    await v.owner.call(privateEventsApi.addQuote, {
      params: { id: requestKey },
      body: {
        id: id(),
        guests: 40,
        depositBp: 5_000,
        lines: [{ id: id(), kind: 'per_head', name: 'Dinner', unitFils: 10_000 }],
      },
    })
    await v.owner.call(purchasingApi.saveSending, {
      body: {
        provider: 'test',
        url: '',
        fromAddress: 'events@example.com',
        fromName: 'Events',
        token: '',
        whatsappTemplate: '',
      },
    })
    testMail.length = 0
    await v.owner.call(privateEventsApi.send, {
      params: { id: requestKey },
      body: { channel: 'email', language: 'en' },
    })
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    const [, branchId = '', token = ''] = testMail[0]?.text.match(/\/quote\/([0-9a-f-]+)\/(\S+)/) ?? []
    const params = { branchId, token }
    const look = () => v.guest.call(cateringPublicApi.quote, { params })
    expect(await look()).toMatchObject({ state: 'open', canPay: false, paidFils: 0 })
    await expect(
      v.guest.call(cateringPublicApi.pay, { params, body: { language: 'en' } }),
    ).rejects.toMatchObject({
      code: 'nothing_to_pay',
    })
    await v.guest.call(cateringPublicApi.accept, { params, body: { name: 'Maha' } })
    expect(await look()).toMatchObject({ canPay: true, depositFils: 200_000 })
    const { payUrl } = await v.guest.call(cateringPublicApi.pay, { params, body: { language: 'en' } })
    await payOnline(t, payUrl)
    await t.drainEvents()
    await t.drainEvents()
    expect(await look()).toMatchObject({ paidFils: 200_000 })
    const detail = await v.owner.call(privateEventsApi.event, { params: { id: requestKey } })
    expect(detail.invoices).toMatchObject([{ kind: 'deposit', totalFils: 200_000 }])
    await expect(
      v.guest.call(cateringPublicApi.pay, { params, body: { language: 'en' } }),
    ).rejects.toMatchObject({
      code: 'nothing_to_pay',
    })
  })

  it('is taken only while open, for a day to come, and not without end from one phone', async () => {
    const v = await venue()
    await expect(v.ask({ day: '2026-12-01' })).rejects.toMatchObject({ code: 'date_passed' })
    for (let i = 0; i < 3; i++) await v.ask()
    await expect(v.ask()).rejects.toMatchObject({ code: 'too_many_requests' })
    await v.owner.call(privateRequestApi.saveSettings, { body: { open: false } })
    await expect(v.ask({ phone: '0509999999' })).rejects.toMatchObject({ code: 'requests_closed' })
  })
})
