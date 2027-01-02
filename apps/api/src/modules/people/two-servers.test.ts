import { complianceApi, identityApi, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, type TestApp } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

const PASSWORD = 'correct horse battery'
/** Tables with salaries, bank details and pay rules. None may have a row in a venue. */
const MONEY = [
  'people.pay',
  'people.bank',
  'people.staffTerms',
  'people.payroll',
  'people.payrollLine',
  'people.adjustment',
  'people.advance',
  'people.advanceRepayment',
] as const

let servers: Awaited<ReturnType<typeof createTwoServers>>
/** The second branch, which is run by the cloud. */
let mall = ''
let waiter = { userId: '', staffId: '' }
/** The clock tablet in the venue, and the one in the other branch. */
let atVenue: Client
let atMall: Client

const at = (iso: string) => {
  for (const server of [servers.cloud, servers.venue]) server.clock.set(iso)
}

const signInOwner = async (t: TestApp, branchId: string) => {
  const login = await t.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: PASSWORD },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: login.token, branchId })
}

const tablet = async (t: TestApp, branchId: string) => {
  const owner = await signInOwner(t, branchId)
  const { pairingCode } = await owner.call(identityApi.createDevice, {
    body: { name: 'Clock tablet', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  return new Client(t.app, { deviceToken })
}

/** The waiter types their PIN and presses one button. */
async function press(t: TestApp, on: Client, branchId: string, kind: 'in' | 'out') {
  const { token } = await on.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '2468' } })
  return new Client(t.app, { token, branchId }).call(peopleApi.clock, { body: { kind, location: null } })
}

const rows = (t: TestApp, table: (typeof MONEY)[number] | 'people.punch' | 'people.staff') =>
  t.as(servers.company, async (ctx) => (await ctx.tx.selectFrom(table).select('id').execute()).length)

beforeAll(async () => {
  servers = await createTwoServers()
  const { company, cloud } = servers
  at('2027-01-28T08:00:00Z')
  const owner = await signInOwner(cloud, company.branchId)
  const branch = await owner.call(identityApi.createBranch, {
    body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
  })
  mall = branch.id
  const person = await cloud.person(company, 'waiter', { name: 'Sara', pin: '2468' })
  waiter = { userId: person.userId, staffId: newId() }
  const input: StaffInput = {
    name: 'Sara',
    job: 'waiter',
    userId: person.userId,
    homeBranchId: company.branchId,
    branchIds: [company.branchId, mall],
    startDate: '2025-01-01',
    nationality: 'other',
  } as StaffInput
  await owner.call(peopleApi.saveStaff, { params: { id: waiter.staffId }, body: input })
  await owner.call(peopleApi.addPay, {
    params: { id: waiter.staffId },
    body: { fromDate: '2025-01-01', basicFils: 300_000 },
  })
  await owner.call(peopleApi.saveBank, {
    params: { id: waiter.staffId },
    body: { iban: 'AE070331234567890123456', labourPersonId: '12345678901234' },
  })
  await owner.call(peopleApi.giveAdvance, {
    body: { staffId: waiter.staffId, amountFils: 30_000, paidOn: '2027-01-10', months: 3 },
  })
  await servers.connect()
  atVenue = await tablet(servers.venue, company.branchId)
  atMall = await tablet(cloud, mall)
}, 30_000)
afterAll(() => servers.close())

describe('staff with a server in the venue', () => {
  it('copies the roster to the venue and never a salary or a bank detail', async () => {
    const { cloud, venue } = servers
    const owner = await signInOwner(cloud, servers.company.branchId)
    await owner.call(peopleApi.addAdjustment, {
      body: { staffId: waiter.staffId, month: '2027-01', kind: 'bonus', amountFils: 5_000, note: 'Eid' },
    })
    // Written last, so everything before it was handled when it is there.
    await owner.call(peopleApi.saveStaff, {
      params: { id: newId() },
      body: {
        name: 'Omar',
        job: 'cook',
        homeBranchId: servers.company.branchId,
        branchIds: [servers.company.branchId],
        startDate: '2026-01-01',
      } as StaffInput,
    })
    await until('the new cook to arrive', async () => (await rows(venue, 'people.staff')) === 2)
    for (const table of MONEY) expect([table, await rows(venue, table)]).toEqual([table, 0])
    const local = await signInOwner(venue, servers.company.branchId)
    await expect(
      local.call(peopleApi.openSensitive, { params: { id: waiter.staffId } }),
    ).rejects.toMatchObject({ code: 'cloud_only' })
  })

  it('reads messages without internet, and one reading on two servers stays one', async () => {
    const { cloud, venue, company } = servers
    at('2027-01-28T09:00:00Z')
    const owner = await signInOwner(cloud, company.branchId)
    const id = newId()
    await owner.call(peopleApi.publishAnnouncement, {
      params: { id },
      body: { texts: [{ lang: 'en', title: 'Eid hours', body: 'We open at 12.' }] },
    })
    const signedIn = async (t: TestApp, on: Client, branchId: string) => {
      const { token } = await on.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '2468' } })
      return new Client(t.app, { token, branchId })
    }
    const here = () => signedIn(venue, atVenue, company.branchId)
    await until('the message to reach the venue', async () => {
      const mine = await (await here()).call(peopleApi.myAnnouncements)
      return mine.some((a) => a.id === id)
    })

    await servers.unplug()
    at('2027-01-28T10:00:00Z')
    await (await here()).call(peopleApi.readAnnouncement, { params: { id } })
    // The same person also presses it at the other branch, which the venue cannot see.
    await (await signedIn(cloud, atMall, mall)).call(peopleApi.readAnnouncement, { params: { id } })
    // A message the venue's manager writes while cut off.
    const local = await signInOwner(venue, company.branchId)
    const fromVenue = newId()
    await local.call(peopleApi.publishAnnouncement, {
      params: { id: fromVenue },
      body: {
        texts: [{ lang: 'en', title: 'Grill is down', body: 'No grill today.' }],
        branchId: company.branchId,
      },
    })

    servers.cable.plugIn()
    await servers.settled()
    const again = await signInOwner(cloud, company.branchId)
    await until('both messages and one reading in the cloud', async () => {
      const list = await again.call(peopleApi.listAnnouncements)
      return list.some((a) => a.id === fromVenue) && list.find((a) => a.id === id)?.read === 1
    })
    await until('one reading in the venue', async () => {
      const back = await signInOwner(venue, company.branchId)
      return (await back.call(peopleApi.announcementReaders, { params: { id } })).read.length === 1
    })
  }, 30_000)

  it('puts a health card typed in the cloud on the venue’s inspection list, once', async () => {
    const { cloud, venue, company } = servers
    at('2027-01-28T11:00:00Z')
    const owner = await signInOwner(cloud, company.branchId)
    await owner.call(peopleApi.saveDocument, {
      params: { id: newId() },
      body: { staffId: waiter.staffId, kind: 'health_card', expiresOn: '2027-12-31' },
    })
    const cards = async (t: TestApp) => {
      const client = await signInOwner(t, company.branchId)
      const { items } = await client.call(complianceApi.overview)
      return items.filter((i) => i.ruleKey === 'health_card')
    }
    for (const t of [venue, cloud]) {
      await until('the card on the list', async () => (await cards(t)).length === 1)
      expect(await cards(t)).toMatchObject([{ holderName: 'Sara', expiresOn: '2027-12-31' }])
    }
  }, 30_000)

  it('hands a shift over without internet, and it is read in the cloud once with its signature', async () => {
    const { cloud, venue, company } = servers
    at('2027-01-28T19:00:00Z')
    await servers.unplug()
    const local = await signInOwner(venue, company.branchId)
    const id = newId()
    await local.call(peopleApi.writeHandover, { body: { id, broke: 'Card machine cable' } })
    const { token } = await atVenue.call(identityApi.pinLogin, {
      body: { userId: waiter.userId, pin: '2468' },
    })
    const next = new Client(venue.app, { token, branchId: company.branchId })
    await next.call(peopleApi.signHandover, { params: { id } })
    // Answers with no name, whose time stamps are deliberately the start of the week, travel all the same.
    await next.call(peopleApi.answerPulse, { body: { answer: 'hard' } })
    await local.call(peopleApi.answerPulse, { body: { answer: 'good' } })
    servers.cable.plugIn()
    await servers.settled()
    const owner = await signInOwner(cloud, company.branchId)
    await until('the signed handover in the cloud', async () => {
      const [first] = await owner.call(peopleApi.handoverBook)
      return first?.id === id && first.signatures.length === 1
    })
    await until('both answers in the cloud', () =>
      cloud.as(
        company,
        async (ctx) => (await ctx.tx.selectFrom('people.pulse').select('id').execute()).length === 2,
      ),
    )
  }, 30_000)

  it('clocks without internet, and hours that arrive after approval are paid in the next month', async () => {
    const { cloud, venue, company } = servers
    await servers.unplug()
    // Eleven hours on the last Saturday of January, known to the venue only.
    at('2027-01-30T06:00:00Z')
    await press(venue, atVenue, company.branchId, 'in')
    at('2027-01-30T17:00:00Z')
    await press(venue, atVenue, company.branchId, 'out')

    at('2027-02-01T08:00:00Z')
    const owner = await signInOwner(cloud, company.branchId)
    const january = await owner.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
    await owner.call(peopleApi.approvePayroll, {
      params: { id: january.id },
      body: { netFils: january.netFils },
    })
    expect(await rows(cloud, 'people.punch')).toBe(0)

    servers.cable.plugIn()
    await servers.settled()
    await until('the punches to reach the cloud', async () => (await rows(cloud, 'people.punch')) === 2)

    at('2027-02-27T08:00:00Z')
    const later = await signInOwner(cloud, company.branchId)
    const february = await later.call(peopleApi.preparePayroll, { body: { month: '2027-02' } })
    expect(february.warnings).toContainEqual({
      staffId: waiter.staffId,
      code: 'late_hours',
      month: '2027-01',
      minutes: 660,
    })
    const line = february.lines.find((l) => l.staffId === waiter.staffId)
    expect(line?.earnings.find((i) => i.kind === 'correction')?.amountFils).toBeGreaterThan(0)
    await later.call(peopleApi.approvePayroll, {
      params: { id: february.id },
      body: { netFils: february.netFils },
    })
    at('2027-03-29T08:00:00Z')
    const last = await signInOwner(cloud, company.branchId)
    const march = await last.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    expect(march.warnings.filter((w) => w.code === 'late_hours')).toEqual([])
    for (const table of MONEY) expect([table, await rows(venue, table)]).toEqual([table, 0])
  }, 30_000)

  it('lets someone start in one branch and finish in another', async () => {
    const { cloud, venue, company } = servers
    at('2027-03-30T06:00:00Z')
    // The venue never hears of a clock-in made in the other branch.
    await press(cloud, atMall, mall, 'in')
    at('2027-03-30T14:00:00Z')
    const done = await press(venue, atVenue, company.branchId, 'out')
    expect(done.elsewhere).toBe(true)
    await expect(press(venue, atVenue, company.branchId, 'out')).rejects.toMatchObject({
      code: 'clock_order',
    })
    await servers.settled()
    const owner = await signInOwner(cloud, mall)
    await until('the day to be whole in the cloud', async () => {
      const { rows: days } = await owner.call(peopleApi.attendance, {
        query: { from: '2027-03-30', to: '2027-03-30' },
      })
      return days.some((d) => d.staffId === waiter.staffId && d.workedMinutes === 480 && d.status === 'ok')
    })
  }, 30_000)
})
