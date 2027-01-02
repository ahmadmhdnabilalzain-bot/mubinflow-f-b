import { complianceApi, nightlifeApi, paymentsApi, ticketsApi, ticketsPublicApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { eventBody, seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'
import { payOnline, useTestGateway } from '../../../test/payments-fixture.ts'

/** Tickets bought from the venue's page: held, paid, shown at the door, given up, refunded. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function night(places = 5) {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({ venueTypes: ['nightclub'], alcoholLicensed: true })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items)
  await useTestGateway(company)
  const { owner } = company
  const { id: eventId } = await owner.call(nightlifeApi.createEvent, {
    body: eventBody({ ticketed: true, name: 'Oud night' }),
  })
  await owner.call(complianceApi.saveAnswers, { body: { answers: { events: true } } })
  const permit = await owner.call(complianceApi.addItem, {
    body: { ruleKey: 'ticketing_permit', holderName: 'Oud night' },
  })
  await owner.call(complianceApi.addRecord, { params: { id: permit.id }, body: { expiresOn: '2027-01-01' } })
  await owner.call(nightlifeApi.publishEvent, { params: { id: eventId } })
  const tierId = crypto.randomUUID()
  await owner.call(ticketsApi.saveSale, {
    params: { id: eventId },
    body: {
      online: true,
      tiers: [{ id: tierId, name: 'Entry', nameAr: 'دخول', priceFils: 10_000, places }],
    },
  })
  const branchId = company.branchId
  const guest = t.anonymous()
  const page = () => guest.call(ticketsPublicApi.page, { params: { branchId } })
  const order = (people: number, phone = '0501234567') => ({
    requestId: crypto.randomUUID(),
    eventId,
    tierId,
    people,
    name: 'Rana',
    phone,
    ofAge: true as const,
    language: 'en' as const,
  })
  const buy = (body: ReturnType<typeof order>) =>
    guest.call(ticketsPublicApi.buy, { params: { branchId }, body })
  const status = (id: string) => guest.call(ticketsPublicApi.status, { params: { branchId, id } })
  const entries = async () =>
    (await owner.call(nightlifeApi.entries, { params: { id: eventId } })).filter((e) => e.status === 'listed')
  return { company, owner, eventId, tierId, page, order, buy, status, entries }
}

describe('tickets online', () => {
  it('are bought and paid by a guest, and their code finds them at the door', async () => {
    const n = await night()
    expect((await n.page()).events[0]?.tiers[0]).toMatchObject({ name: 'Entry', left: 5 })
    const wanted = n.order(2)
    const { payUrl } = await n.buy(wanted)
    // Sent again after a lost answer, it is the same order.
    await n.buy(wanted)
    expect(await n.entries()).toHaveLength(1)
    expect((await n.page()).events[0]?.tiers[0]?.left).toBe(3)
    expect(await n.status(wanted.requestId)).toMatchObject({ status: 'waiting', code: null })

    await payOnline(t, payUrl)
    await t.drainEvents()
    const paid = await n.status(wanted.requestId)
    expect(paid).toMatchObject({
      status: 'paid',
      people: 2,
      code: expect.stringMatching(/^T[0-9A-Z_-]{10}$/),
    })
    t.clock.set('2027-01-01T18:00:00Z')
    const found = await n.owner.call(ticketsApi.find, {
      params: { id: n.eventId },
      query: { code: paid.code as string },
    })
    const admitted = await n.owner.call(nightlifeApi.admit, {
      params: { id: n.eventId },
      body: { admissionId: crypto.randomUUID(), entryId: found.entryId, people: 2, wristband: 'Z1' },
    })
    expect(admitted).toMatchObject({ checkId: null })
    await expect(
      n.owner.call(ticketsApi.find, { params: { id: n.eventId }, query: { code: 'T0000000000' } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('keeps to the number of places, also when two buy the last at once', async () => {
    const n = await night(3)
    const both = await Promise.allSettled([n.buy(n.order(2)), n.buy(n.order(2, '0507654321'))])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await n.page()).events[0]?.tiers[0]?.left).toBe(1)
    await expect(n.buy(n.order(2, '0509999999'))).rejects.toMatchObject({ code: 'sold_out' })
    await expect(
      n.owner.call(ticketsApi.saveSale, { params: { id: n.eventId }, body: { online: false, tiers: [] } }),
    ).rejects.toMatchObject({ code: 'tier_sold' })
  })

  it('gives the places back when nobody pays', async () => {
    const n = await night(2)
    const wanted = n.order(2)
    await n.buy(wanted)
    expect((await n.page()).events[0]?.tiers[0]?.left).toBe(0)
    t.clock.set('2027-01-01T09:30:00Z')
    await t.app.worker.runDueSchedules()
    await t.drainEvents()
    expect((await n.page()).events[0]?.tiers[0]?.left).toBe(2)
    expect(await n.status(wanted.requestId)).toMatchObject({ status: 'cancelled' })
  })

  it('no longer opens the door once the money is given back', async () => {
    const n = await night()
    const wanted = n.order(1)
    const { payUrl } = await n.buy(wanted)
    await payOnline(t, payUrl)
    await t.drainEvents()
    const [sale] = (await n.owner.call(paymentsApi.sales, { query: {} })).items
    const invoiceId = sale?.invoiceId as string
    await n.owner.call(paymentsApi.refund, {
      params: { id: invoiceId },
      body: { refundId: crypto.randomUUID(), reason: 'Cannot come' },
    })
    await t.drainEvents()
    expect(await n.status(wanted.requestId)).toMatchObject({ status: 'cancelled', code: null })
  })
})
