import { guestsApi, journeyApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { sell } from '../../../test/two-servers.ts'
import { prepareCampaigns } from './application/campaigns.ts'
import { followNewGuests, journeyOverview } from './application/journey.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const words = {
  send: true,
  channel: 'whatsapp' as const,
  first: { afterDays: 5, messageEn: 'Come back for a coffee', messageAr: 'عودوا لشرب القهوة' },
  second: { afterDays: 5, messageEn: 'See you a third time?', messageAr: 'نراكم مرة ثالثة؟' },
}

async function venue(): Promise<TestCompany> {
  const company = await t.company()
  await company.owner.call(guestsApi.saveMarketingSettings, {
    body: { from: '09:00', to: '21:00', maxPerWeek: 2, approvalConfirmed: true },
  })
  return company
}
async function guest(company: TestCompany, name: string, phone: string, agrees: boolean) {
  const { id } = await company.owner.call(guestsApi.create, { body: { name, phones: [phone] } })
  if (agrees)
    await company.owner.call(guestsApi.setMarketing, { params: { id }, body: { channels: ['whatsapp'] } })
  return id
}
async function visit(company: TestCompany, id: string) {
  await sell(t, company, 5_000, id)
  await t.drainEvents()
}
const campaigns = async (company: TestCompany) =>
  (await company.owner.call(guestsApi.campaigns)).items.map((c) => [c.goal, c.guestIds])
const follow = (company: TestCompany) => t.as(company, followNewGuests)

describe('the first three weeks', () => {
  it('follows new guests, writes once to those who agreed and have not come back, and counts who stayed', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await venue()
    const stays = await guest(company, 'Stays', '0501110001', true)
    const once = await guest(company, 'Once', '0501110002', true)
    const quiet = await guest(company, 'Quiet', '0501110003', false)
    for (const id of [stays, once, quiet]) await visit(company, id)

    // Off until switched on.
    t.clock.advance({ days: 6 })
    expect(await follow(company)).toBe(0)
    await company.owner.call(journeyApi.saveSettings, { body: words })
    await visit(company, stays)
    expect((await company.owner.call(journeyApi.overview)).onTheWay).toMatchObject([
      { name: 'Once', visits: 1, daysLeft: 16, mayMessage: true },
      { name: 'Quiet', visits: 1, mayMessage: false },
      { name: 'Stays', visits: 2 },
    ])

    // Stays came today, Quiet never agreed: only Once is written to.
    await follow(company)
    await follow(company)
    const first = await campaigns(company)
    expect(first).toHaveLength(1)
    expect(first[0]?.[0]).toBe('journey:first')
    expect(first[0]?.[1]).toEqual([once])
    // Said as written only once there is a message for them.
    await t.as(company, prepareCampaigns)
    const written = await company.owner.call(journeyApi.overview)
    expect(written.onTheWay.map((g) => [g.name, g.written])).toEqual([
      ['Once', 'first'],
      ['Quiet', null],
      ['Stays', null],
    ])

    // A week on, the second step for the guest who came twice.
    t.clock.advance({ days: 7 })
    await follow(company)
    expect((await campaigns(company)).filter((c) => c[0] === 'journey:second')).toEqual([
      ['journey:second', [stays]],
    ])

    await visit(company, stays)
    t.clock.set('2027-02-10T08:00:00Z')
    expect(await t.as(company, journeyOverview)).toMatchObject({
      decided: 3,
      cameTwice: 1,
      madeIt: 1,
      onTheWay: [],
    })
  })

  it('will not send without words and the telemarketing approval', async () => {
    const company = await t.company()
    await expect(company.owner.call(journeyApi.saveSettings, { body: words })).rejects.toMatchObject({
      code: 'approval_needed',
    })
    const ready = await venue()
    await expect(
      ready.owner.call(journeyApi.saveSettings, {
        body: { ...words, second: { ...words.second, messageAr: '' } },
      }),
    ).rejects.toMatchObject({ code: 'journey_words' })
    const waiter = await t.person(ready, 'waiter', { branchId: ready.branchId })
    await expect(waiter.call(journeyApi.overview)).rejects.toMatchObject({ status: 403 })
  })
})
