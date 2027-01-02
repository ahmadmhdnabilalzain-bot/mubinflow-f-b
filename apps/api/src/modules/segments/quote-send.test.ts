import { cateringApi, cateringPublicApi, purchasingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { testMail } from '../../platform/mail/sender.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company({ venueTypes: ['catering'] })
})
afterAll(() => t.close())

async function quoted(email: string | null) {
  const eventId = id()
  await co.owner.call(cateringApi.saveEvent, {
    params: { id: eventId },
    body: { title: 'Wedding', clientName: 'Maha', email, day: '2027-03-01', guests: 20 },
  })
  await version(eventId, 6_000)
  return eventId
}
const version = (eventId: string, unitFils: number, validUntil: string | null = null) =>
  co.owner.call(cateringApi.addQuote, {
    params: { id: eventId },
    body: {
      id: id(),
      guests: 20,
      validUntil,
      lines: [{ id: id(), kind: 'per_head', name: 'Dinner', unitFils }],
    },
  })
const send = (eventId: string, channel: 'email' | 'whatsapp' = 'email') =>
  co.owner.call(cateringApi.send, { params: { id: eventId }, body: { channel, language: 'en' } })
const tokenIn = (text: string) => text.match(/\/quote\/([0-9a-f-]+)\/(\S+)/) as RegExpMatchArray
const client = () => t.anonymous()

describe('a quotation sent to a client', () => {
  it('is refused while nothing is connected, and without an address', async () => {
    const eventId = await quoted('maha@example.com')
    await expect(send(eventId)).rejects.toMatchObject({ code: 'send_not_connected' })
    await expect(send(eventId, 'whatsapp')).rejects.toMatchObject({ code: 'send_not_connected' })
    await co.owner.call(purchasingApi.saveSending, {
      body: {
        provider: 'test',
        url: '',
        fromAddress: 'sales@example.com',
        fromName: 'Sales',
        token: '',
        whatsappTemplate: '',
      },
    })
    await expect(send(await quoted(null))).rejects.toMatchObject({ code: 'client_no_email' })
  })

  it('arrives once, opens only with its secret, and the client accepts it', async () => {
    const eventId = await quoted('maha@example.com')
    await send(eventId)
    await send(eventId)
    testMail.length = 0
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect(testMail.map((m) => m.to)).toEqual(['maha@example.com'])
    const [, branchId, token] = tokenIn(testMail[0]?.text ?? '') as unknown as [string, string, string]
    const params = { branchId, token }
    await expect(
      client().call(cateringPublicApi.quote, { params: { branchId, token: `${token.split('.')[0]}.wrong` } }),
    ).rejects.toMatchObject({ code: 'not_found' })
    const seen = await client().call(cateringPublicApi.quote, { params })
    expect(seen).toMatchObject({ state: 'open', totalFils: 120_000, depositFils: 60_000 })
    await client().call(cateringPublicApi.accept, { params, body: { name: 'Maha Ali' } })
    await client().call(cateringPublicApi.accept, { params, body: { name: 'Maha Ali' } })
    const event = await co.owner.call(cateringApi.event, { params: { id: eventId } })
    expect(event).toMatchObject({ status: 'accepted', acceptedVersion: 1, acceptedBy: 'Maha Ali' })
    expect(event.sends).toMatchObject([{ status: 'sent', channel: 'email', version: 1 }])
  })

  it('cannot be accepted once replaced or expired', async () => {
    const eventId = await quoted('omar@example.com')
    testMail.length = 0
    await send(eventId)
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    const [, branchId, token] = tokenIn(testMail[0]?.text ?? '') as unknown as [string, string, string]
    const params = { branchId, token }
    await version(eventId, 7_000)
    expect((await client().call(cateringPublicApi.quote, { params })).state).toBe('replaced')
    await expect(
      client().call(cateringPublicApi.accept, { params, body: { name: 'Omar' } }),
    ).rejects.toMatchObject({ code: 'quote_closed' })

    const other = await quoted('sara@example.com')
    await version(other, 5_000, '2027-01-02')
    testMail.length = 0
    await send(other)
    t.clock.advance({ minutes: 2 })
    await t.app.worker.runDueSchedules()
    const [, b2, t2] = tokenIn(testMail[0]?.text ?? '') as unknown as [string, string, string]
    t.clock.set('2027-01-05T08:00:00Z')
    expect(
      (await client().call(cateringPublicApi.quote, { params: { branchId: b2, token: t2 } })).state,
    ).toBe('expired')
    t.clock.set('2027-01-01T08:00:00Z')
  })
})
