import { complianceApi, nightlifeApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'
import { eventBody, givePermits, seedNightMenu, setUpNights } from './night-fixture.ts'

/** What the law asks before a night is announced and at its door. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function club(emirate: 'DXB' | 'AUH' = 'DXB') {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company({
    emirate,
    venueTypes: ['nightclub'],
    alcoholLicensed: true,
  })
  const menu = await seedNightMenu(t, company)
  await setUpNights(company, menu.items)
  return company.owner
}

type Owner = Awaited<ReturnType<typeof club>>

const plan = async (owner: Owner, more: Record<string, unknown>) =>
  (await owner.call(nightlifeApi.createEvent, { body: eventBody(more) })).id

const publish = (owner: Owner, id: string) => owner.call(nightlifeApi.publishEvent, { params: { id } })
const detail = (owner: Owner, id: string) => owner.call(nightlifeApi.event, { params: { id } })

async function paper(owner: Owner, ruleKey: string, holderName: string, body: Record<string, unknown>) {
  const { items } = await owner.call(complianceApi.overview)
  const found = items.find((i) => i.ruleKey === ruleKey && i.holderName === holderName)
  const id = found?.id ?? (await owner.call(complianceApi.addItem, { body: { ruleKey, holderName } })).id
  t.clock.advance({ minutes: 1 })
  await owner.call(complianceApi.addRecord, { params: { id }, body })
}

const PERFORMER = {
  name: 'Lina',
  nameAr: 'لينا',
  passport: 'X9988776',
  nationality: 'Jordan',
  profession: 'Singer',
}

describe('performers', () => {
  it('are on record before an Abu Dhabi show is published, with only the end of the passport shown', async () => {
    const company = await t.company({
      emirate: 'AUH',
      venueTypes: ['nightclub'],
      alcoholLicensed: true,
    })
    const owner = company.owner
    await owner.call(complianceApi.saveAnswers, { body: { answers: { entertainment: true } } })
    await paper(owner, 'trade_licence_auh', '', { expiresOn: '2028-01-01' })
    await paper(owner, 'entertainment_auh', '', { expiresOn: '2028-01-01' })
    const id = await plan(owner, { entertainment: true })
    expect((await detail(owner, id)).performersNeeded).toBe(true)
    await expect(publish(owner, id)).rejects.toMatchObject({ code: 'performer_missing' })
    await owner.call(nightlifeApi.addPerformer, { params: { id }, body: PERFORMER })
    const [recorded] = (await detail(owner, id)).performers
    expect(recorded).toMatchObject({ name: 'Lina', passportEnd: '776' })
    expect(JSON.stringify(recorded)).not.toContain('X9988776')
    await publish(owner, id)
    await owner.call(nightlifeApi.removePerformer, {
      params: { id, performerId: recorded?.id ?? '' },
    })
    expect((await detail(owner, id)).performers).toEqual([])
  })
})

describe('the trade licence before a Dubai event', () => {
  it('has to hold four weeks before it', async () => {
    const owner = await club()
    await givePermits({ owner } as never, '2028-01-01', 'Gala')
    // A licence that only starts two weeks before the night.
    await paper(owner, 'trade_licence_dxb', '', { issuedOn: '2027-01-01', expiresOn: '2028-01-01' })
    const id = await plan(owner, { special: true, name: 'Gala', date: '2027-01-15' })
    const early = await detail(owner, id)
    expect(early.permits.filter((p) => p.ready)).not.toHaveLength(0)
    // The renewed record alone starts too late, but the one before it covers the day.
    await publish(owner, id)

    const fresh = await club()
    await fresh.call(complianceApi.saveAnswers, { body: { answers: { events: true } } })
    await paper(fresh, 'trade_licence_dxb', '', { issuedOn: '2027-01-01', expiresOn: '2028-01-01' })
    await paper(fresh, 'event_permit_dxb', 'Gala', { expiresOn: '2027-01-15', number: 'EV-7' })
    const late = await plan(fresh, { special: true, name: 'Gala', date: '2027-01-15' })
    await expect(publish(fresh, late)).rejects.toMatchObject({ code: 'permit_missing' })
    const later = await plan(fresh, { special: true, name: 'Gala', date: '2027-02-15' })
    await paper(fresh, 'event_permit_dxb', 'Gala', { expiresOn: '2027-02-15', number: 'EV-7' })
    await publish(fresh, later)
    expect((await detail(fresh, later)).permitNumber).toBe('EV-7')
  })
})

describe('tickets and the door', () => {
  it('sells no ticket for a night that is not published', async () => {
    const owner = await club()
    const id = await plan(owner, { ticketed: true })
    const sell = () =>
      owner.call(nightlifeApi.addEntry, {
        params: { id },
        body: { kind: 'ticket', name: 'Omar', plusOnes: 0 },
      })
    await expect(sell()).rejects.toMatchObject({ code: 'event_not_published' })
    await paper(owner, 'trade_licence_dxb', '', { expiresOn: '2028-01-01' })
    await owner.call(complianceApi.saveAnswers, { body: { answers: { events: true } } })
    await paper(owner, 'ticketing_permit', 'Friday Night', { expiresOn: '2027-01-01', number: 'TK-42' })
    await publish(owner, id)
    await sell()
    expect((await detail(owner, id)).permitNumber).toBe('TK-42')
  })

  it('reminds the Abu Dhabi door that national dress is not admitted', async () => {
    for (const [emirate, expected] of [
      ['AUH', true],
      ['DXB', false],
    ] as const) {
      const owner = await club(emirate)
      const id = await plan(owner, {})
      await paper(owner, emirate === 'AUH' ? 'trade_licence_auh' : 'trade_licence_dxb', '', {
        expiresOn: '2028-01-01',
      })
      await publish(owner, id)
      expect((await owner.call(nightlifeApi.doorBoard)).noNationalDress).toBe(expected)
    }
  })
})
