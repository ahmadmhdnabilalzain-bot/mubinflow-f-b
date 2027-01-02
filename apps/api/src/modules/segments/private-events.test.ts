import { cateringApi, floorApi, privateEventsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'

const id = () => crypto.randomUUID()
let t: TestApp
let co: TestCompany
let hall: string
beforeAll(async () => {
  t = await createTestApp()
  co = await t.company()
  await giveTrn(co)
  await co.owner.call(floorApi.quickSetup, {
    body: { areas: [{ name: 'Private room', count: 2, seats: 8 }] },
  })
  hall = (await co.owner.call(floorApi.getPlan)).areas[0]?.id ?? ''
})
afterAll(() => t.close())

const save = (eventId: string, startTime: string, endTime: string) =>
  co.owner.call(privateEventsApi.saveEvent, {
    params: { id: eventId },
    body: {
      title: 'Birthday',
      clientName: 'Rana',
      day: '2027-02-10',
      guests: 20,
      areaId: hall,
      startTime,
      endTime,
    },
  })

describe('a private event in a restaurant', () => {
  it('goes from inquiry to final invoice', async () => {
    const eventId = id()
    await save(eventId, '18:00', '22:00')
    await co.owner.call(privateEventsApi.addQuote, {
      params: { id: eventId },
      body: {
        id: id(),
        guests: 20,
        lines: [{ id: id(), kind: 'per_head', name: 'Set dinner', unitFils: 15_000 }],
      },
    })
    await co.owner.call(privateEventsApi.accept, { params: { id: eventId }, body: { version: 1 } })
    const take = (amountFils: number) =>
      co.owner.call(privateEventsApi.takePayment, {
        params: { id: eventId },
        body: { paymentId: id(), method: 'bank_transfer', amountFils },
      })
    await take(100_000)
    const done = await take(200_000)
    expect(done.invoices.map((i) => i.kind)).toEqual(['deposit', 'final'])
    expect(done).toMatchObject({ atVenue: true, areaId: hall, paidFils: 300_000 })
  })

  it('holds the room once at a time, and stays apart from catering', async () => {
    const eventId = id()
    await expect(save(eventId, '20:00', '23:00')).rejects.toMatchObject({ code: 'area_taken' })
    await save(eventId, '12:00', '15:00')
    // A restaurant does no catering away from home, and neither list shows the other's events.
    await expect(co.owner.call(cateringApi.events, { query: {} })).rejects.toMatchObject({ code: 'pack_off' })
    await expect(co.owner.call(cateringApi.event, { params: { id: eventId } })).rejects.toBeTruthy()
    const open = await co.owner.call(privateEventsApi.events, { query: {} })
    expect(open.map((e) => e.title)).toEqual(['Birthday', 'Birthday'])
  })
})
