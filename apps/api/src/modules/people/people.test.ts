import {
  channelsApi,
  identityApi,
  ledgerApi,
  paymentsApi,
  peopleApi,
  type StaffInput,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder, giveTrn } from '../../../test/payments-fixture.ts'
import { saveFile } from '../../platform/files.ts'
import { lessonForMistake } from './application/lessons.ts'
import {
  noteCreditNote,
  noteSale,
  remindEmiratisation,
  remindExpiringDocuments,
  remindWages,
} from './application/reminders.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

type Line = { staffId: string; netFils: number }

const staffInput = (branchId: string, more: Partial<StaffInput> = {}) => ({
  name: 'Ravi',
  job: 'cook' as const,
  homeBranchId: branchId,
  branchIds: [branchId],
  startDate: '2025-01-01',
  ...more,
})

async function hire(company: TestCompany, more: Partial<StaffInput> = {}, basicFils = 300_000) {
  const id = newId()
  await company.owner.call(peopleApi.saveStaff, { params: { id }, body: staffInput(company.branchId, more) })
  await company.owner.call(peopleApi.addPay, {
    params: { id },
    body: { fromDate: more.startDate ?? '2025-01-01', basicFils, housingFils: 100_000 },
  })
  return id
}

/** No two people of a company may share a PIN. */
const pinOf = new Map<string, string>()

/** A waiter with a sign-in, linked to a staff file. */
async function member(company: TestCompany, name: string, more: Partial<StaffInput> = {}) {
  const pin = String(2000 + pinOf.size)
  const client = await t.person(company, 'waiter', { name, pin })
  pinOf.set(client.userId, pin)
  const staffId = await hire(company, { name, job: 'waiter', userId: client.userId, ...more })
  return { client, staffId }
}

async function onTill(company: TestCompany, userId: string) {
  const { pairingCode } = await company.owner.call(identityApi.createDevice, {
    body: { name: 'Clock tablet', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  const login = await new Client(t.app, { deviceToken }).call(identityApi.pinLogin, {
    body: { userId, pin: pinOf.get(userId) ?? '' },
  })
  return new Client(t.app, { token: login.token, branchId: company.branchId })
}

const events = (company: TestCompany, type: string) =>
  t.as(company, async (ctx) =>
    (await ctx.tx.selectFrom('platform.event').select('payload').where('type', '=', type).execute()).map(
      (e) => e.payload as Record<string, unknown>,
    ),
  )

describe('staff files', () => {
  it('refuses to take on anybody under 15', async () => {
    const company = await t.company()
    const hired = (birthDate: string) =>
      company.owner.call(peopleApi.saveStaff, {
        params: { id: newId() },
        body: staffInput(company.branchId, { birthDate, startDate: '2027-01-01' }),
      })
    await expect(hired('2012-06-01')).rejects.toMatchObject({ code: 'too_young' })
    await hired('2011-12-31')
  })

  it('keeps pay and document numbers to those allowed, and logs every opening', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const id = await hire(company)
    const document = newId()
    await company.owner.call(peopleApi.saveDocument, {
      params: { id: document },
      body: { staffId: id, kind: 'passport', number: 'N1234567', expiresOn: '2029-01-01' },
    })
    const manager = await t.person(company, 'manager')
    const seen = await manager.call(peopleApi.getStaff, { params: { id } })
    expect(JSON.stringify(seen)).not.toContain('N1234567')
    expect(JSON.stringify(seen)).not.toContain('300000')
    await expect(manager.call(peopleApi.openSensitive, { params: { id } })).rejects.toMatchObject({
      status: 403,
    })
    await expect(
      manager.call(peopleApi.settlement, { params: { id }, query: { lastDay: '2027-03-01' } }),
    ).rejects.toMatchObject({ status: 403 })

    const accountant = await t.person(company, 'accountant')
    const open = await accountant.call(peopleApi.openSensitive, { params: { id } })
    expect(open.pay[0]?.basicFils).toBe(300_000)
    expect(open.documentNumbers[document]).toBe('N1234567')
    await accountant.call(peopleApi.openSensitive, { params: { id } })
    const log = await company.owner.call(identityApi.listAudit, {
      query: { action: 'people.sensitive_opened' },
    })
    expect(log.items).toHaveLength(2)

    const rival = await t.company()
    await expect(rival.owner.call(peopleApi.getStaff, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(rival.owner.call(peopleApi.openSensitive, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      rival.owner.call(peopleApi.saveStaff, { params: { id }, body: staffInput(rival.branchId) }),
    ).rejects.toThrow()
    expect(await rival.owner.call(peopleApi.listStaff)).toEqual([])
  })

  it('opens a passport scan or a doctor’s note only for those it concerns', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const upload = () =>
      t.as(company, (ctx) =>
        saveFile(ctx, {
          data: Buffer.from('scan'),
          mime: 'application/pdf',
          origin: 'document',
          isPublic: false,
        }),
      )
    const open = async (client: Client, id: string) =>
      (
        await t.app.http.inject({
          url: `/api/files/${id}`,
          headers: { authorization: `Bearer ${client.token}` },
        })
      ).statusCode
    const { client: waiter, staffId } = await member(company, 'Sara')
    const manager = await t.person(company, 'manager')
    const accountant = await t.person(company, 'accountant')

    const passport = (await upload()).id
    await company.owner.call(peopleApi.saveDocument, {
      params: { id: newId() },
      body: { staffId, kind: 'passport', fileId: passport },
    })
    expect(await open(manager, passport)).toBe(200)
    expect(await open(waiter, passport)).toBe(404)

    const note = (await upload()).id
    await waiter.call(peopleApi.requestLeave, {
      body: { kind: 'sick', from: '2027-01-05', to: '2027-01-06', fileId: note },
    })
    expect(await open(manager, note)).toBe(200)
    expect(await open(accountant, note)).toBe(404)

    // Nobody gets at a passport by handing it in as their own note.
    await expect(
      waiter.call(peopleApi.requestLeave, {
        body: { kind: 'sick', from: '2027-02-05', to: '2027-02-06', fileId: passport },
      }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('shows a branch manager only their own branch', async () => {
    const company = await t.company()
    const other = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const here = await hire(company)
    const there = await hire(company, { name: 'Lina', homeBranchId: other.id, branchIds: [other.id] })
    const manager = await t.person(company, 'manager', { branchId: company.branchId })
    const list = await manager.call(peopleApi.listStaff)
    expect(list.map((s) => s.id)).toEqual([here])
    await expect(manager.call(peopleApi.getStaff, { params: { id: there } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      manager.call(peopleApi.saveStaff, { params: { id: newId() }, body: staffInput(other.id) }),
    ).rejects.toMatchObject({ code: 'branch_not_yours' })
    await expect(
      manager.call(peopleApi.rotaWeek, { branchId: other.id, query: { week: '2027-01-04' } }),
    ).rejects.toMatchObject({
      status: 404,
    })
  })

  it('keeps people from giving themselves pay or somebody else’s file', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const other = await hire(company)
    const manager = await t.person(company, 'manager')
    await expect(
      manager.call(peopleApi.saveStaff, {
        params: { id: other },
        body: staffInput(company.branchId, { userId: manager.userId }),
      }),
    ).rejects.toMatchObject({ code: 'own_request' })
    const accountant = await t.person(company, 'accountant')
    const own = await hire(company, { name: 'Acc', userId: accountant.userId })
    await expect(
      accountant.call(peopleApi.addPay, {
        params: { id: own },
        body: { fromDate: '2027-02-01', basicFils: 9_000_000 },
      }),
    ).rejects.toMatchObject({ code: 'own_request' })
    await expect(
      accountant.call(peopleApi.addAdjustment, {
        body: { staffId: own, month: '2027-01', kind: 'bonus', amountFils: 100_000, note: 'for me' },
      }),
    ).rejects.toMatchObject({ code: 'own_request' })
  })

  it('does not approve a draft that has fallen behind', async () => {
    t.clock.set('2027-01-31T08:00:00Z')
    const company = await t.company()
    const id = await hire(company)
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
    await company.owner.call(peopleApi.addAdjustment, {
      body: { staffId: id, month: '2027-01', kind: 'bonus', amountFils: 5_000, note: 'after the draft' },
    })
    await expect(
      company.owner.call(peopleApi.approvePayroll, {
        params: { id: draft.id },
        body: { netFils: draft.netFils },
      }),
    ).rejects.toMatchObject({ code: 'payroll_changed' })
  })

  it('reminds about a document once at each step', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const id = await hire(company)
    await company.owner.call(peopleApi.saveDocument, {
      params: { id: newId() },
      body: { staffId: id, kind: 'health_card', expiresOn: '2027-01-24' },
    })
    const alerts = async () => (await company.owner.call(identityApi.listNotifications, { query: {} })).items
    await t.as(company, remindExpiringDocuments)
    await t.as(company, remindExpiringDocuments)
    expect(await alerts()).toHaveLength(1)
    t.clock.set('2027-01-12T08:00:00Z')
    await t.as(company, remindExpiringDocuments)
    expect(await alerts()).toHaveLength(2)
    const overview = await company.owner.call(peopleApi.overview)
    expect(overview.expiring).toMatchObject([{ kind: 'health_card', daysLeft: 12 }])
  })
})

describe('rota', () => {
  it('warns while planning, publishes to staff and lets only one colleague take a swap', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const omar = await member(company, 'Omar')
    const nour = await member(company, 'Nour')
    const shiftId = newId()
    await company.owner.call(peopleApi.saveShift, {
      params: { id: shiftId },
      body: {
        staffId: sara.staffId,
        day: '2027-01-05',
        from: '16:00',
        to: '02:00',
        breakMinutes: 60,
        job: 'waiter',
      },
    })
    const week = await company.owner.call(peopleApi.rotaWeek, { query: { week: '2027-01-06' } })
    expect(week.weekStart).toBe('2027-01-04')
    expect(week.shifts[0]).toMatchObject({ minutes: 540, published: false })
    expect(week.warnings).toMatchObject([{ code: 'over_day', minutes: 60 }])
    expect(week.days[1]?.plannedCostFils).toBeGreaterThan(0)
    // Nobody sees a draft.
    expect((await sara.client.call(peopleApi.myRota)).shifts).toEqual([])
    await company.owner.call(peopleApi.publishWeek, { body: { week: '2027-01-04' } })
    expect((await sara.client.call(peopleApi.myRota)).shifts).toHaveLength(1)
    const alerts = await sara.client.call(identityApi.listNotifications, { query: {} })
    expect(alerts.items.map((n) => n.kind)).toContain('people.rota_published')

    await expect(
      omar.client.call(peopleApi.requestSwap, { body: { shiftId, toStaffId: null } }),
    ).rejects.toMatchObject({
      status: 404,
    })
    await sara.client.call(peopleApi.requestSwap, { body: { shiftId, toStaffId: null } })
    const [offer] = (await omar.client.call(peopleApi.myRota)).offered
    const answers = await Promise.allSettled(
      [omar, nour].map((p) =>
        p.client.call(peopleApi.answerSwap, { params: { id: offer?.id ?? '' }, body: { answer: 'accept' } }),
      ),
    )
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
    await company.owner.call(peopleApi.decideSwap, {
      params: { id: offer?.id ?? '' },
      body: { approve: true },
    })
    const after = await company.owner.call(peopleApi.rotaWeek, { query: { week: '2027-01-04' } })
    expect([omar.staffId, nour.staffId]).toContain(after.shifts[0]?.staffId)
  })

  it('copies a week only into an empty one, even when asked twice at once', async () => {
    const company = await t.company()
    const id = await hire(company)
    await company.owner.call(peopleApi.saveShift, {
      params: { id: newId() },
      body: { staffId: id, day: '2027-01-05', from: '09:00', to: '17:00', job: 'cook' },
    })
    const copy = () =>
      company.owner.call(peopleApi.copyWeek, { body: { fromWeek: '2027-01-04', toWeek: '2027-01-11' } })
    const results = await Promise.allSettled([copy(), copy()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const week = await company.owner.call(peopleApi.rotaWeek, { query: { week: '2027-01-11' } })
    expect(week.shifts.map((s) => s.day)).toEqual(['2027-01-12'])
  })
})

describe('attendance', () => {
  it('records on a till, keeps a night shift together and corrects without losing the original', async () => {
    const company = await t.company()
    const sara = await member(company, 'Sara')
    t.clock.set('2027-01-05T14:00:00Z') // 18:00 in Dubai
    // Her own phone is not allowed until the branch says so.
    await expect(sara.client.call(peopleApi.clock, { body: { kind: 'in' } })).rejects.toMatchObject({
      code: 'use_device',
    })
    const till = await onTill(company, sara.client.userId)
    const twice = await Promise.allSettled([
      till.call(peopleApi.clock, { body: { kind: 'in' } }),
      till.call(peopleApi.clock, { body: { kind: 'in' } }),
    ])
    expect(twice.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    t.clock.set('2027-01-05T23:00:00Z') // 03:00 the next morning
    const out = await till.call(peopleApi.clock, { body: { kind: 'out' } })
    expect(out.status).toBe('out')
    const day = () =>
      company.owner.call(peopleApi.attendance, { query: { from: '2027-01-05', to: '2027-01-06' } })
    let view = await day()
    expect(view.rows).toMatchObject([{ day: '2027-01-05', workedMinutes: 540, status: 'ok' }])

    await sara.client.call(peopleApi.requestCorrection, {
      body: { day: '2027-01-05', from: '18:00', to: '02:00', reason: 'Forgot to clock out' },
    })
    view = await day()
    const [waiting] = view.corrections
    await company.owner.call(peopleApi.decideCorrection, {
      params: { id: waiting?.id ?? '' },
      body: { approve: true },
    })
    view = await day()
    expect(view.rows[0]?.workedMinutes).toBe(480)
    expect(view.rows[0]?.punches.filter((p) => p.replaced)).toHaveLength(2)
    await expect(
      company.owner.call(peopleApi.decideCorrection, {
        params: { id: waiting?.id ?? '' },
        body: { approve: true },
      }),
    ).rejects.toMatchObject({ code: 'already_decided' })
    // The punches themselves can never be rewritten.
    await expect(
      t.as(company, (ctx) => sql`update people.punch set at = now()`.execute(ctx.tx)),
    ).rejects.toThrow()
  })

  it('allows a phone only near the branch, and never approves a manager’s own hours', async () => {
    const company = await t.company()
    const sara = await member(company, 'Sara')
    t.clock.set('2027-01-05T06:00:00Z')
    await company.owner.call(peopleApi.saveAttendanceSettings, {
      body: { phoneAllowed: true, latitude: 25.08, longitude: 55.14, radiusMetres: 100 },
    })
    await expect(
      sara.client.call(peopleApi.clock, {
        body: { kind: 'in', location: { latitude: 25.2, longitude: 55.3 } },
      }),
    ).rejects.toMatchObject({ code: 'too_far' })
    const state = await sara.client.call(peopleApi.clock, {
      body: { kind: 'in', location: { latitude: 25.0801, longitude: 55.14 } },
    })
    expect(state.status).toBe('in')

    const manager = await t.person(company, 'manager')
    const managerStaff = await hire(company, { name: 'Mona', userId: manager.userId })
    t.clock.set('2027-01-06T06:00:00Z')
    await expect(
      manager.call(peopleApi.correctAttendance, {
        body: { staffId: managerStaff, day: '2027-01-05', from: '09:00', to: '17:00', reason: 'Was there' },
      }),
    ).rejects.toMatchObject({ code: 'own_request' })
  })
})

describe('leave', () => {
  it('checks the balance and refuses two requests for the same days', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara', { startDate: '2026-06-01' })
    // Seven months of service: 14 days.
    await expect(
      sara.client.call(peopleApi.requestLeave, {
        body: { kind: 'annual', from: '2027-02-01', to: '2027-02-20' },
      }),
    ).rejects.toMatchObject({ code: 'not_enough_leave' })
    const ask = () =>
      sara.client.call(peopleApi.requestLeave, {
        body: { kind: 'annual', from: '2027-02-01', to: '2027-02-05' },
      })
    const both = await Promise.allSettled([ask(), ask()])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const { requests } = await company.owner.call(peopleApi.listLeave)
    await company.owner.call(peopleApi.decideLeave, {
      params: { id: requests[0]?.id ?? '' },
      body: { approve: true },
    })
    const mine = await sara.client.call(peopleApi.myLeave)
    expect(mine.balance?.annualMilli).toBe(9_000)
    expect(mine.holidays.map((h) => h.date)).toContain('2027-12-02')
  })
})

describe('payroll', () => {
  it('drafts, approves, locks, pays and carries corrections into the next month', async () => {
    t.clock.set('2027-01-31T08:00:00Z')
    const company = await t.company()
    const ravi = await hire(company, { name: 'Ravi' })
    await company.owner.call(peopleApi.giveAdvance, {
      body: { staffId: ravi, amountFils: 120_000, paidOn: '2027-01-10', months: 2 },
    })
    expect(await events(company, 'people.advance_paid')).toMatchObject([
      { amountFils: 120_000, staffId: ravi },
    ])

    const manager = await t.person(company, 'manager')
    await expect(
      manager.call(peopleApi.preparePayroll, { body: { month: '2027-01' } }),
    ).rejects.toMatchObject({
      status: 403,
    })
    const accountant = await t.person(company, 'accountant')
    const draft = await accountant.call(peopleApi.preparePayroll, { body: { month: '2027-01' } })
    expect(draft).toMatchObject({ status: 'draft', dueOn: '2027-02-01', netFils: 340_000 })
    await expect(
      accountant.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: 340_000 } }),
    ).rejects.toMatchObject({ status: 403 })
    await expect(
      company.owner.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: 1 } }),
    ).rejects.toMatchObject({ code: 'payroll_changed' })
    const approve = () =>
      company.owner.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: 340_000 } })
    const both = await Promise.allSettled([approve(), approve()])
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const [approved, ...more] = await events(company, 'people.payroll_approved')
    expect(more).toEqual([])
    expect(approved).toMatchObject({
      month: '2027-01',
      grossFils: 400_000,
      deductionsFils: 60_000,
      netFils: 340_000,
      byBranch: [{ branchId: company.branchId, grossFils: 400_000 }],
      dueOn: '2027-02-01',
    })

    // Locked, in the code and in the database.
    await expect(
      accountant.call(peopleApi.preparePayroll, { body: { month: '2027-01' } }),
    ).rejects.toMatchObject({
      code: 'month_closed',
    })
    await expect(
      accountant.call(peopleApi.addAdjustment, {
        body: { staffId: ravi, month: '2027-01', kind: 'bonus', amountFils: 1_000, note: 'late bonus' },
      }),
    ).rejects.toMatchObject({ code: 'month_closed' })
    await expect(
      t.as(company, (ctx) => sql`update people.payroll_line set net_fils = 1`.execute(ctx.tx)),
    ).rejects.toThrow(/locked/)

    // The wage file refuses until bank details are there.
    const early = await accountant.call(peopleApi.wageFile, { params: { id: draft.id } })
    expect(early.content).toBeNull()
    expect(early.problems.map((p) => p.code)).toEqual(
      expect.arrayContaining(['employer_id', 'employer_bank', 'person_id', 'account']),
    )
    await accountant.call(peopleApi.savePayrollSettings, {
      body: { employerId: '0000001234567', employerRoutingCode: '402620108' },
    })
    await accountant.call(peopleApi.saveBank, {
      params: { id: ravi },
      body: { labourPersonId: '123456', routingCode: '302620122', iban: 'AE070331234567890123456' },
    })
    const file = await accountant.call(peopleApi.wageFile, { params: { id: draft.id } })
    expect(file.content).toContain(
      'EDR,00000000123456,302620122,AE070331234567890123456,2027-01-01,2027-01-31,31,3400.00,0.00,0',
    )
    expect(file.content).toContain(',012027,1,3400.00,AED')

    await company.owner.call(peopleApi.markPaid, { params: { id: draft.id }, body: { paidOn: '2027-01-31' } })
    expect(await events(company, 'people.payroll_paid')).toMatchObject([{ netFils: 340_000 }])

    // Unpaid leave recorded afterwards for January is taken off in February.
    t.clock.set('2027-02-27T08:00:00Z')
    await company.owner.call(peopleApi.addLeave, {
      body: { staffId: ravi, kind: 'unpaid', from: '2027-01-20', to: '2027-01-20' },
    })
    const february = await accountant.call(peopleApi.preparePayroll, { body: { month: '2027-02' } })
    const line = february.lines[0]
    expect(line?.earnings.find((i) => i.kind === 'correction')?.amountFils).toBe(-13_333)
    expect(line?.deductions).toMatchObject([{ kind: 'advance', amountFils: 60_000 }])
    expect(february.changes).toMatchObject([{ kind: 'correction', beforeFils: 0, nowFils: -13_333 }])

    const slips = await accountant.call(peopleApi.payslip, { params: { payrollId: draft.id, staffId: ravi } })
    expect(slips.netFils).toBe(340_000)
  })

  it('shows staff only their own approved payslip', async () => {
    t.clock.set('2027-03-31T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const omar = await member(company, 'Omar')
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    expect(await sara.client.call(peopleApi.myPayslips)).toEqual([])
    await company.owner.call(peopleApi.approvePayroll, {
      params: { id: draft.id },
      body: { netFils: draft.netFils },
    })
    expect(await sara.client.call(peopleApi.myPayslips)).toHaveLength(1)
    await expect(
      sara.client.call(peopleApi.payslip, { params: { payrollId: draft.id, staffId: omar.staffId } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(sara.client.call(peopleApi.getPayroll, { params: { id: draft.id } })).rejects.toMatchObject({
      status: 403,
    })
  })

  it('settles a leaver with the month they leave', async () => {
    t.clock.set('2027-03-15T08:00:00Z')
    const company = await t.company()
    const id = await hire(company, { name: 'Ravi', startDate: '2023-12-01' }, 240_000)
    const result = await company.owner.call(peopleApi.endEmployment, {
      params: { id },
      body: { lastDay: '2027-03-31', reason: 'resigned' },
    })
    // 3 years and 121 days at AED 80 a day, 21 days a year.
    expect(result).toMatchObject({ serviceDays: 1216, gratuityFils: 559_693, payBy: '2027-04-14' })
    t.clock.set('2027-04-01T08:00:00Z')
    const payroll = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    expect(payroll.lines[0]?.earnings.find((i) => i.kind === 'gratuity')?.amountFils).toBe(559_693)
    expect(payroll.gratuityFils).toBeLessThan(0)
  })

  it('reminds of wages before the 1st until they are paid', async () => {
    t.clock.set('2027-05-25T08:00:00Z')
    const company = await t.company()
    await hire(company)
    await t.as(company, remindWages)
    await t.as(company, remindWages)
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items).toMatchObject([
      { kind: 'people.wages_due', params: { month: '2027-05', day: '2027-06-01' } },
    ])
  })
})

describe('wages moved by the bank', () => {
  const approved = async () => {
    t.clock.set('2027-07-01T06:00:00Z')
    const company = await t.company()
    await hire(company, { name: 'Amal' })
    await hire(company, { name: 'Bea' })
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-06' } })
    await company.owner.call(peopleApi.approvePayroll, {
      params: { id: draft.id },
      body: { netFils: draft.netFils },
    })
    return { company, payroll: await company.owner.call(peopleApi.getPayroll, { params: { id: draft.id } }) }
  }
  const move = (company: TestCompany, id: string, staffId: string, amountFils: number) =>
    company.owner.call(peopleApi.recordTransfers, {
      params: { id },
      body: { paidOn: '2027-07-01', lines: [{ staffId, amountFils }] },
    })

  it('counts each person, and is paid only when nobody is short', async () => {
    const { company, payroll } = await approved()
    const [amal, bea] = payroll.lines as unknown as [Line, Line]
    await move(company, payroll.id, amal.staffId, amal.netFils)
    const half = await company.owner.call(peopleApi.getPayroll, { params: { id: payroll.id } })
    expect(half.status).toBe('approved')
    expect(half.wages).toMatchObject({ shareBp: 5_000, compliant: false })
    expect(half.wages?.short).toEqual([{ staffId: bea.staffId, shortFils: bea.netFils }])
    // The same transfer typed twice is refused.
    await expect(move(company, payroll.id, amal.staffId, amal.netFils)).rejects.toMatchObject({
      code: 'transfer_too_much',
    })
    expect(await events(company, 'people.payroll_paid')).toHaveLength(0)
    await move(company, payroll.id, bea.staffId, bea.netFils)
    const done = await company.owner.call(peopleApi.getPayroll, { params: { id: payroll.id } })
    expect(done).toMatchObject({ status: 'paid', wages: { shareBp: 10_000, compliant: true } })
    expect(await events(company, 'people.payroll_paid')).toEqual([
      { payrollId: payroll.id, paidOn: '2027-07-01', netFils: payroll.netFils },
    ])
  })

  it('warns at each step while less than the share is out, and about a leaver’s money', async () => {
    const { company, payroll } = await approved()
    const kinds = async () =>
      (await company.owner.call(identityApi.listNotifications, { query: {} })).items.map((i) => i.kind)
    t.clock.set('2027-07-07T06:00:00Z')
    await t.as(company, remindWages)
    expect(await kinds()).toContain('people.wages_stage_permits')
    t.clock.set('2027-07-18T06:00:00Z')
    await t.as(company, remindWages)
    expect(await kinds()).toContain('people.wages_stage_dispute')
    await t.as(company, (ctx) =>
      ctx.tx
        .updateTable('people.staff')
        .set({ endDate: '2027-06-30' })
        .where('id', '=', payroll.lines[0]?.staffId ?? '')
        .execute(),
    )
    await t.as(company, remindWages)
    expect(await kinds()).toContain('people.final_pay_overdue')
  })

  it('says once when the twentieth person is taken on, unless the sector is not listed', async () => {
    t.clock.set('2027-07-01T06:00:00Z')
    const company = await t.company()
    for (let i = 0; i < 20; i++) {
      await company.owner.call(peopleApi.saveStaff, {
        params: { id: newId() },
        body: staffInput(company.branchId, { name: `Person ${i}` }),
      })
    }
    await t.as(company, remindEmiratisation)
    await t.as(company, remindEmiratisation)
    const { items } = await company.owner.call(identityApi.listNotifications, { query: {} })
    expect(items.filter((i) => i.kind === 'people.emiratis_small')).toHaveLength(1)
    expect(await company.owner.call(peopleApi.overview)).toMatchObject({
      emiratisRule: 'small',
      emiratisAskSector: true,
    })
    await company.owner.call(peopleApi.savePayrollSettings, { body: { emiratiSector: 'not_listed' } })
    expect(await company.owner.call(peopleApi.overview)).toMatchObject({ emiratisRule: 'none' })
  })
})

describe('tips and service charge shared by hours', () => {
  const sale = (company: TestCompany, day: string, serviceChargeFils: number) =>
    t.as(company, (ctx) =>
      noteSale(ctx, {
        id: newId(),
        branchId: company.branchId,
        staffId: null,
        businessDay: day,
        totals: { netFils: serviceChargeFils * 10, serviceChargeFils },
        payments: [],
      } as unknown as Parameters<typeof noteSale>[1]),
    )
  const worked = (company: TestCompany, staffId: string, day: string, from = '09:00', to = '17:00') =>
    company.owner.call(peopleApi.correctAttendance, {
      body: { staffId, day, from, to, reason: 'Paper sheet' },
    })
  const service = (draft: {
    lines: { staffId: string; earnings: { kind: string; amountFils: number }[] }[]
  }) =>
    Object.fromEntries(
      draft.lines.map((l) => [
        l.staffId,
        l.earnings.find((i) => i.kind === 'service_charge')?.amountFils ?? 0,
      ]),
    )
  const prepare = (company: TestCompany, month: string) =>
    company.owner.call(peopleApi.preparePayroll, { body: { month } })
  const approve = (company: TestCompany, draft: { id: string; netFils: number }) =>
    company.owner.call(peopleApi.approvePayroll, {
      params: { id: draft.id },
      body: { netFils: draft.netFils },
    })

  it('follows hours until the month is locked, then counts late ones in the next', async () => {
    t.clock.set('2027-06-01T05:00:00Z')
    const company = await t.company()
    await company.owner.call(peopleApi.savePayrollSettings, {
      body: { serviceChargeShareBp: 10_000, shareBy: 'hours' },
    })
    const { user } = await company.owner.call(identityApi.me)
    /** Months pass in this test, and a sign-in does not last that long. */
    const signInAgain = async () => {
      const login = await t.anonymous().call(identityApi.login, {
        body: { email: user.email ?? '', password: 'correct horse battery' },
      })
      if (login.next !== 'done') throw new Error('Sign-in did not finish')
      company.owner = new Client(t.app, { token: login.token, branchId: company.branchId })
    }
    const amal = await hire(company, { name: 'Amal', job: 'waiter' })
    const bea = await hire(company, { name: 'Bea', job: 'waiter' })
    t.clock.set('2027-06-30T20:00:00Z')
    await worked(company, amal, '2027-06-07')
    await worked(company, bea, '2027-06-07')
    await sale(company, '2027-06-07', 10_000)
    const first = await prepare(company, '2027-06')
    expect(service(first)).toEqual({ [amal]: 5_000, [bea]: 5_000 })

    // Another day of Bea reaches us while June is still a draft: the split moves, the total does not.
    await worked(company, bea, '2027-06-08')
    await expect(approve(company, first)).rejects.toMatchObject({ code: 'payroll_changed' })
    const again = await prepare(company, '2027-06')
    expect(service(again)).toEqual({ [amal]: 3_333, [bea]: 6_667 })
    await approve(company, again)

    // One more June day arrives after the lock: it weighs in July's sharing, nothing is taken back.
    t.clock.set('2027-07-30T20:00:00Z')
    await signInAgain()
    await worked(company, amal, '2027-06-09')
    await worked(company, amal, '2027-07-05')
    await worked(company, bea, '2027-07-05')
    await sale(company, '2027-07-05', 9_000)
    const july = await prepare(company, '2027-07')
    expect(service(july)).toEqual({ [amal]: 6_000, [bea]: 3_000 })
    await approve(company, july)

    t.clock.set('2027-08-30T20:00:00Z')
    await signInAgain()
    await worked(company, amal, '2027-08-02')
    await worked(company, bea, '2027-08-02')
    await sale(company, '2027-08-02', 8_000)
    expect(service(await prepare(company, '2027-08'))).toEqual({ [amal]: 4_000, [bea]: 4_000 })
  })
})

describe('sales per person and checklists', () => {
  it('counts a sale once and takes a credit note off', async () => {
    t.clock.set('2027-06-07T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    await company.owner.call(peopleApi.savePayrollSettings, {
      body: { serviceChargeShareBp: 10_000, tipsThroughPayroll: true, shareBy: 'equal' },
    })
    const till = await onTill(company, sara.client.userId)
    await till.call(peopleApi.clock, { body: { kind: 'in' } })
    t.clock.advance({ hours: 4 })
    await till.call(peopleApi.clock, { body: { kind: 'out' } })
    const invoice = {
      id: newId(),
      branchId: company.branchId,
      businessDay: '2027-06-07',
      staffId: sara.client.userId,
      totals: { netFils: 40_000, serviceChargeFils: 4_000 },
      payments: [
        { method: 'card', tipFils: 1_000 },
        { method: 'cash', tipFils: 500 },
      ],
    } as unknown as Parameters<typeof noteSale>[1]
    await t.as(company, (ctx) => noteSale(ctx, invoice))
    await t.as(company, (ctx) => noteSale(ctx, invoice))
    await t.as(company, (ctx) =>
      noteCreditNote(ctx, {
        ...invoice,
        id: newId(),
        invoiceId: invoice.id,
        totals: { ...invoice.totals, netFils: 10_000, serviceChargeFils: 1_000 },
      } as unknown as Parameters<typeof noteCreditNote>[1]),
    )
    const result = await company.owner.call(peopleApi.performance, {
      query: { from: '2027-06-07', to: '2027-06-07' },
    })
    expect(result.staff).toMatchObject([
      { salesFils: 30_000, invoices: 1, workedMinutes: 240, perHourFils: 7_500 },
    ])
    expect(result.days[0]?.labourBp).toBeGreaterThan(0)
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-06' } })
    const earned = (kind: string) => draft.lines[0]?.earnings.find((i) => i.kind === kind)?.amountFils
    expect([earned('service_charge'), earned('tips')]).toEqual([3_000, 1_000])
  })

  it('gives a delivery’s tips to its rider, all of them and outside the pool', async () => {
    t.clock.set('2027-06-07T08:00:00Z')
    const company = await t.company()
    const rider = await member(company, 'Rider')
    const waiter = await member(company, 'Waiter')
    await company.owner.call(peopleApi.savePayrollSettings, {
      body: { tipsThroughPayroll: true, shareBy: 'equal' },
    })
    t.clock.set('2027-06-07T20:00:00Z')
    for (const staffId of [rider.staffId, waiter.staffId]) {
      await company.owner.call(peopleApi.correctAttendance, {
        body: { staffId, day: '2027-06-07', from: '10:00', to: '18:00', reason: 'Paper sheet' },
      })
    }
    const driverId = newId()
    await company.owner.call(channelsApi.saveDriver, {
      params: { id: driverId },
      body: { name: 'Rider', userId: rider.client.userId },
    })
    const [delivered, byCourier, table] = [newId(), newId(), newId()]
    await t.as(company, async (ctx) => {
      for (const [orderId, driver] of [
        [delivered, driverId],
        [byCourier, null],
      ]) {
        await ctx.tx
          .insertInto('channels.delivery')
          .values({
            id: newId(),
            companyId: company.companyId,
            branchId: company.branchId,
            orderId: orderId as string,
            orderNumber: 1,
            driverId: driver ?? null,
            state: 'delivered',
            address: 'Villa 1',
            trackingToken: newId(),
          })
          .execute()
      }
    })
    for (const [orderId, tipFils] of [
      [delivered, 3_000],
      [byCourier, 500],
      [table, 1_000],
    ] as const) {
      await t.as(company, (ctx) =>
        noteSale(ctx, {
          id: newId(),
          orderId,
          branchId: company.branchId,
          staffId: waiter.client.userId,
          businessDay: '2027-06-07',
          totals: { netFils: 10_000, serviceChargeFils: 0 },
          payments: [{ method: 'card', tipFils }],
        } as unknown as Parameters<typeof noteSale>[1]),
      )
    }
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-06' } })
    const tips = (staffId: string) =>
      draft.lines.find((l) => l.staffId === staffId)?.earnings.find((i) => i.kind === 'tips')?.amountFils
    // The table's 10.00 is shared by two. The delivery's 30.00 is the rider's alone.
    expect([tips(rider.staffId), tips(waiter.staffId)]).toEqual([3_500, 500])
    expect(draft.warnings).toContainEqual({ staffId: null, code: 'rider_tips_apart' })
  })

  it('does not pay staff a card tip that was given back to the guest', async () => {
    t.clock.set('2027-06-07T08:00:00Z')
    const company = await t.company()
    const menu = await seedMenu(t, company)
    await giveTrn(company)
    const sara = await member(company, 'Sara')
    await company.owner.call(peopleApi.savePayrollSettings, {
      body: { tipsThroughPayroll: true, shareBy: 'equal' },
    })
    const till = await onTill(company, sara.client.userId)
    await till.call(peopleApi.clock, { body: { kind: 'in' } })
    t.clock.advance({ hours: 4 })
    await till.call(peopleApi.clock, { body: { kind: 'out' } })
    const cardSale = async () => {
      const order = await counterOrder(company.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
      const paymentId = newId()
      await company.owner.call(paymentsApi.startCard, {
        params: { id: order.checkId },
        body: { paymentId, amountFils: order.totalFils, tipFils: 500, tipFor: sara.client.userId },
      })
      const done = await company.owner.call(paymentsApi.cardResult, {
        params: { id: paymentId },
        body: { result: 'approved' },
      })
      return done.invoiceId as string
    }
    await cardSale()
    const back = await cardSale()
    await company.owner.call(paymentsApi.refund, {
      params: { id: back },
      body: { refundId: newId(), reason: 'Left', tips: true, cardDone: true },
    })
    await t.drainEvents()

    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-06' } })
    expect(draft.lines[0]?.earnings.find((i) => i.kind === 'tips')?.amountFils).toBe(500)
    await company.owner.call(peopleApi.approvePayroll, {
      params: { id: draft.id },
      body: { netFils: draft.netFils },
    })
    await t.drainEvents()
    const { trialBalance } = await company.owner.call(ledgerApi.statements, {
      query: { from: '2027-06-01', to: '2027-06-30' },
    })
    const tips = trialBalance.find((a) => a.name === 'Tips belonging to staff')
    expect((tips?.creditFils ?? 0) - (tips?.debitFils ?? 0)).toBe(0)
  })

  it('needs a photo where asked and keeps the first of two ticks', async () => {
    t.clock.set('2027-06-07T05:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const [plain, photo] = [newId(), newId()]
    await company.owner.call(peopleApi.saveChecklist, {
      params: { id: newId() },
      body: {
        name: 'Opening',
        moment: 'opening',
        items: [
          { id: plain, title: 'Lights on' },
          { id: photo, title: 'Fridge temperature', photoRequired: true },
        ],
      },
    })
    await expect(sara.client.call(peopleApi.tick, { params: { id: photo }, body: {} })).rejects.toMatchObject(
      {
        code: 'photo_needed',
      },
    )
    await Promise.all([
      sara.client.call(peopleApi.tick, { params: { id: plain }, body: {} }),
      company.owner.call(peopleApi.tick, { params: { id: plain }, body: {} }),
    ])
    const { lists, day } = await sara.client.call(peopleApi.tasks)
    expect(day).toBe('2027-06-07')
    expect(lists[0]?.items.filter((i) => i.done)).toHaveLength(1)
    await expect(sara.client.call(peopleApi.listChecklists)).rejects.toMatchObject({ status: 403 })
    const rival = await t.company()
    await expect(rival.owner.call(peopleApi.tick, { params: { id: plain }, body: {} })).rejects.toMatchObject(
      {
        status: 404,
      },
    )
  })
})

describe('importing a team', () => {
  const row = (more: Record<string, string> = {}) => ({
    name: 'Nadia',
    nameAr: 'نادية',
    job: 'Waiter',
    phone: '0501112222',
    startDate: '05/01/2027',
    basic: '2,500',
    housing: '800',
    transport: '',
    ...more,
  })

  it('adds everyone or nobody, and says which rows are wrong', async () => {
    t.clock.set('2027-01-04T08:00:00Z')
    const company = await t.company()
    const send = (rows: ReturnType<typeof row>[], as = company.owner) =>
      as.call(peopleApi.importStaff, { body: { rows } })
    const bad = await send([
      row(),
      row(),
      row({ name: 'Omar', job: 'astronaut', startDate: 'soon' }),
      row({ name: 'Sam', basic: '', housing: '500' }),
    ])
    expect(bad).toEqual({
      added: 0,
      problems: [
        { row: 2, code: 'twice' },
        { row: 3, code: 'job' },
        { row: 3, code: 'start' },
        { row: 4, code: 'amount' },
      ],
    })
    expect(await company.owner.call(peopleApi.listStaff)).toEqual([])

    expect(await send([row(), row({ name: 'Omar', job: 'طباخ', basic: '', housing: '' })])).toEqual({
      added: 2,
      problems: [],
    })
    const team = await company.owner.call(peopleApi.listStaff)
    expect(team.map((s) => [s.name, s.job, s.startDate, s.homeBranchId])).toEqual([
      ['Nadia', 'waiter', '2027-01-05', company.branchId],
      ['Omar', 'cook', '2027-01-05', company.branchId],
    ])
    const pay = await company.owner.call(peopleApi.openSensitive, { params: { id: team[0]?.id ?? '' } })
    expect(pay.pay).toMatchObject([{ basicFils: 250_000, housingFils: 80_000, fromDate: '2027-01-05' }])
    // The same file again adds nobody twice.
    expect((await send([row()])).problems).toEqual([{ row: 1, code: 'exists' }])

    // A manager may add people and not their pay.
    const manager = await t.person(company, 'manager')
    expect((await send([row({ name: 'Rami' })], manager)).problems).toEqual([
      { row: 1, code: 'pay_not_allowed' },
    ])
    const waiter = await t.person(company, 'waiter')
    await expect(send([row({ name: 'Zed' })], waiter)).rejects.toMatchObject({ status: 403 })
  })
})

describe('late, absent and commission', () => {
  it('marks who came late and who did not come, and pays commission on what each sold', async () => {
    t.clock.set('2027-03-01T05:00:00Z')
    const company = await t.company()
    const late = await member(company, 'Lara', { commissionBp: 250 })
    const gone = await member(company, 'Noor')
    for (const staffId of [late.staffId, gone.staffId]) {
      await company.owner.call(peopleApi.saveShift, {
        params: { id: newId() },
        body: { staffId, day: '2027-03-01', from: '09:00', to: '17:00', job: 'waiter' },
      })
    }
    await company.owner.call(peopleApi.publishWeek, { body: { week: '2027-03-01' } })
    // 09:25 in Dubai, fifteen minutes past what is let go.
    t.clock.set('2027-03-01T05:25:00Z')
    const till = await onTill(company, late.client.userId)
    await till.call(peopleApi.clock, { body: { kind: 'in', location: null } })
    t.clock.set('2027-03-01T13:00:00Z')
    const again = await onTill(company, late.client.userId)
    await again.call(peopleApi.clock, { body: { kind: 'out', location: null } })
    const { rows } = await company.owner.call(peopleApi.attendance, {
      query: { from: '2027-03-01', to: '2027-03-01' },
    })
    expect(rows.map((r) => [r.name, r.status, r.lateMinutes])).toEqual([
      ['Lara', 'late', 25],
      ['Noor', 'absent', 0],
    ])

    await t.as(company, (ctx) =>
      noteSale(ctx, {
        id: newId(),
        branchId: company.branchId,
        staffId: late.client.userId,
        businessDay: '2027-03-01',
        totals: { netFils: 200_000, serviceChargeFils: 0 },
        payments: [],
      } as unknown as Parameters<typeof noteSale>[1]),
    )
    // A missed day is counted once it has passed.
    t.clock.set('2027-03-02T08:00:00Z')
    const draft = await company.owner.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    const commission = (staffId: string) =>
      draft.lines.find((l) => l.staffId === staffId)?.earnings.find((i) => i.kind === 'commission')
        ?.amountFils
    // Two and a half percent of AED 2,000.
    expect([commission(late.staffId), commission(gone.staffId)]).toEqual([5_000, undefined])
    expect(draft.warnings).toContainEqual({ staffId: gone.staffId, code: 'absent_days', days: 1 })
  })
})

describe('my own papers', () => {
  it('names only my papers that run out within two months, and forgets one that was renewed', async () => {
    t.clock.set('2027-03-01T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const other = await member(company, 'Omar')
    const save = (staffId: string, kind: 'visa' | 'health_card' | 'passport', expiresOn: string) =>
      company.owner.call(peopleApi.saveDocument, {
        params: { id: newId() },
        body: { staffId, kind, expiresOn },
      })
    await save(sara.staffId, 'visa', '2027-03-21')
    await save(sara.staffId, 'health_card', '2027-02-27')
    await save(sara.staffId, 'passport', '2029-01-01')
    await save(other.staffId, 'visa', '2027-03-02')
    const mine = () => sara.client.call(peopleApi.myPapers)
    expect((await mine()).map((p) => [p.kind, p.daysLeft])).toEqual([
      ['health_card', -2],
      ['visa', 20],
    ])
    await save(sara.staffId, 'health_card', '2028-02-27')
    expect((await mine()).map((p) => p.kind)).toEqual(['visa'])
    expect(await company.owner.call(peopleApi.myPapers)).toEqual([])
  })
})

describe('what a swap shows before it is approved', () => {
  it('shows the manager the rule it breaks and the cost, and approves only with that accepted', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const omar = await member(company, 'Omar')
    const plan = async (staffId: string, from: string, to: string) => {
      const id = newId()
      await company.owner.call(peopleApi.saveShift, {
        params: { id },
        body: { staffId, day: '2027-01-05', from, to, breakMinutes: 0, job: 'waiter' },
      })
      return id
    }
    const shiftId = await plan(sara.staffId, '12:00', '16:00')
    await plan(omar.staffId, '14:00', '18:00')
    await company.owner.call(peopleApi.publishWeek, { body: { week: '2027-01-04' } })
    await sara.client.call(peopleApi.requestSwap, { body: { shiftId, toStaffId: omar.staffId } })
    const [offer] = (await omar.client.call(peopleApi.myRota)).offered
    // The colleague sees what it means for them, and no money.
    expect(offer?.check).toMatchObject({ needsAccept: true, restMinutes: 0, costChangeFils: null })
    const id = offer?.id ?? ''
    await omar.client.call(peopleApi.answerSwap, { params: { id }, body: { answer: 'accept' } })
    const week = await company.owner.call(peopleApi.rotaWeek, { query: { week: '2027-01-04' } })
    expect(week.swaps[0]?.check?.warnings.map((w) => w.code)).toContain('overlap')
    expect(week.swaps[0]?.check?.costChangeFils).not.toBeNull()
    const approve = (acceptWarnings?: boolean) =>
      company.owner.call(peopleApi.decideSwap, { params: { id }, body: { approve: true, acceptWarnings } })
    await expect(approve()).rejects.toMatchObject({ code: 'swap_breaks_rules' })
    await expect(approve(true)).resolves.toEqual({ ok: true })
  })
})

describe('this month’s tips as a person on the team sees them', () => {
  it('shows how they are split and only one’s own part, from the same rule as payroll', async () => {
    t.clock.set('2027-01-20T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const omar = await member(company, 'Omar')
    const settings = await company.owner.call(peopleApi.payrollSettings)
    await company.owner.call(peopleApi.savePayrollSettings, {
      body: { ...settings, tipsThroughPayroll: true, serviceChargeShareBp: 5_000, shareBy: 'hours' },
    })
    await t.as(company, async (ctx) => {
      const punch = (staffId: string, kind: 'in' | 'out', at: string) =>
        ctx.tx
          .insertInto('people.punch')
          .values({
            id: ctx.newId(),
            companyId: ctx.companyId,
            branchId: company.branchId,
            staffId,
            day: '2027-01-12',
            kind,
            at: `2027-01-12T${at}:00Z`,
            source: 'device' as const,
          })
          .execute()
      // Sara six hours, Omar two.
      await punch(sara.staffId, 'in', '06:00')
      await punch(sara.staffId, 'out', '12:00')
      await punch(omar.staffId, 'in', '06:00')
      await punch(omar.staffId, 'out', '08:00')
      await ctx.tx
        .insertInto('people.sale')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: company.branchId,
          sourceId: ctx.newId(),
          invoiceId: ctx.newId(),
          businessDay: '2027-01-12',
          netFils: 100_000,
          serviceChargeFils: 2_000,
          tipFils: 4_000,
        })
        .execute()
    })
    const seen = await sara.client.call(peopleApi.myTips)
    expect(seen).toMatchObject({
      month: '2027-01',
      shareBy: 'hours',
      tipsInPayroll: true,
      branches: [
        {
          tipsFils: 4_000,
          serviceShareFils: 1_000,
          people: 2,
          totalMinutes: 480,
          myMinutes: 360,
          myTipsFils: 3_000,
          myServiceFils: 750,
        },
      ],
    })
    // Nothing of anybody else's part is in the answer.
    expect(JSON.stringify(seen)).not.toContain(omar.staffId)
  })
})

describe('one-minute lessons', () => {
  it('reach the waiter who entered by mistake, once, and stay until read', async () => {
    t.clock.set('2027-01-20T08:00:00Z')
    const company = await t.company()
    const sara = await member(company, 'Sara')
    const me = await sara.client.call(identityApi.me)
    const voided = (mistake: boolean, byId: string, lineId = newId()) =>
      t.as(company, (ctx) =>
        lessonForMistake(ctx, {
          orderId: newId(),
          channel: 'waiter',
          guestId: null,
          tableIds: [],
          businessDay: '2027-01-20',
          line: { lineId, menuItemId: null, qty: 1_000, options: [] },
          made: false,
          reason: 'x',
          valueFils: 100,
          byId,
          mistake,
        }),
      )
    const mine = () => sara.client.call(peopleApi.myLessons)
    await voided(false, me.user.id)
    expect(await mine()).toEqual([])
    const line = newId()
    await voided(true, me.user.id, line)
    // The same event again, and another mistake the same day, do not pile up.
    await voided(true, me.user.id, line)
    await voided(true, me.user.id)
    const got = await mine()
    expect(got).toMatchObject([{ topic: 'entry', givenBy: null, readAt: null }])
    const alerts = await sara.client.call(identityApi.listNotifications, { query: {} })
    expect(alerts.items.map((n) => n.kind)).toContain('people.lesson')
    await sara.client.call(peopleApi.readLesson, { params: { id: got[0]?.id ?? '' } })
    expect((await mine())[0]?.readAt).not.toBeNull()

    // A manager gives one by hand, and sees who has read.
    await company.owner.call(peopleApi.giveLesson, {
      body: { id: newId(), staffId: sara.staffId, topic: 'offer' },
    })
    const seen = await company.owner.call(peopleApi.lessons)
    expect(seen.map((l) => [l.topic, Boolean(l.readAt)]).sort()).toEqual([
      ['entry', true],
      ['offer', false],
    ])
    await expect(
      sara.client.call(peopleApi.giveLesson, {
        body: { id: newId(), staffId: sara.staffId, topic: 'offer' },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
