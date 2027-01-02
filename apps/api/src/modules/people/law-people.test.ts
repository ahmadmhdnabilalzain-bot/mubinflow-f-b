import { identityApi, type PayrollSettings, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { paidShares } from './domain/leave.ts'
import { USUAL_LAYOUT, wageFile } from './domain/wps.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function hire(company: TestCompany, more: Partial<StaffInput> = {}) {
  const id = newId()
  await company.owner.call(peopleApi.saveStaff, {
    params: { id },
    body: {
      name: 'Ravi',
      job: 'cook',
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2025-01-01',
      ...more,
    },
  })
  await company.owner.call(peopleApi.addPay, {
    params: { id },
    body: { fromDate: '2025-01-01', basicFils: 300_000 },
  })
  return id
}
const rules = async (company: TestCompany, change: Partial<PayrollSettings>) =>
  company.owner.call(peopleApi.savePayrollSettings, {
    body: { ...(await company.owner.call(peopleApi.payrollSettings)), ...change },
  })

describe('days off owed for rest days and holidays worked', () => {
  it('owes a day for each, until it is given, and nothing where the day is paid', async () => {
    const company = await t.company()
    // Rests on Sundays.
    const staffId = await hire(company)
    for (const day of ['2026-12-02', '2026-12-27', '2026-12-28']) {
      await company.owner.call(peopleApi.correctAttendance, {
        body: { staffId, day, from: '09:00', to: '17:00', reason: 'Paper sheet' },
      })
    }
    const owed = () => company.owner.call(peopleApi.substituteDays)
    expect(await owed()).toEqual([])
    await rules(company, { restDayRule: 'day_off', holidayRule: 'day_off' })
    expect(await owed()).toMatchObject([
      { workedOn: '2026-12-02', reason: 'holiday', givenOn: null },
      { workedOn: '2026-12-27', reason: 'rest_day', givenOn: null },
    ])
    const give = (workedOn: string, givenOn: string) =>
      company.owner.call(peopleApi.giveSubstituteDay, { body: { staffId, workedOn, givenOn } })
    await expect(give('2026-12-27', '2026-12-27')).rejects.toMatchObject({ code: 'substitute_before' })
    await expect(give('2026-12-28', '2026-12-30')).rejects.toMatchObject({ code: 'substitute_not_owed' })
    await give('2026-12-27', '2026-12-30')
    await expect(give('2026-12-27', '2026-12-31')).rejects.toMatchObject({ code: 'substitute_not_owed' })
    expect((await owed()).map((d) => d.givenOn)).toEqual([null, '2026-12-30'])
  })
})

describe('kinds of leave the company adds', () => {
  it('records them with their own name, limit and pay', async () => {
    const company = await t.company()
    const staffId = await hire(company)
    const hajj = {
      id: newId(),
      name: 'Hajj leave',
      nameAr: 'إجازة الحج',
      daysPerYear: 3,
      paid: 'unpaid' as const,
    }
    await rules(company, { leaveTypes: [hajj] })
    const add = (from: string, to: string) =>
      company.owner.call(peopleApi.addLeave, {
        body: { staffId, kind: 'other', typeId: hajj.id, from, to },
      })
    await add('2027-02-01', '2027-02-02')
    await expect(add('2027-03-01', '2027-03-02')).rejects.toMatchObject({ code: 'leave_too_long' })
    const { requests, types } = await company.owner.call(peopleApi.listLeave)
    expect(types).toEqual([hajj])
    expect(requests).toMatchObject([{ kind: 'other', typeName: 'Hajj leave', typeNameAr: 'إجازة الحج' }])
  })

  it('pays each day as the kind says', () => {
    const shares = paidShares(
      '2025-01-01',
      [{ kind: 'other', from: '2027-02-01', to: '2027-02-01', paid: 'half' }],
      { probationMonths: 6 } as never,
    )
    expect(shares.get('2027-02-01')?.share).toBe('half')
  })
})

describe('a copy of one’s own data', () => {
  it('gives a member of staff everything about themselves and nothing about others', async () => {
    const company = await t.company()
    const waiter = await t.person(company, 'waiter', { name: 'Sami' })
    const staffId = await hire(company, { name: 'Sami', job: 'waiter', userId: waiter.userId })
    await hire(company, { name: 'Somebody else' })
    await company.owner.call(peopleApi.saveBank, {
      params: { id: staffId },
      body: { iban: 'AE070331234567890123456', routingCode: '302620122' },
    })
    const data = await waiter.call(peopleApi.myData)
    expect(data.staff.name).toBe('Sami')
    expect(data.pay).toMatchObject([{ basicFils: 300_000 }])
    expect(data.bank.iban).toBe('AE070331234567890123456')
    expect(JSON.stringify(data)).not.toContain('Somebody else')
    await expect(company.owner.call(peopleApi.myData)).rejects.toMatchObject({ code: 'not_staff' })
  })
})

describe('the wage file as the paying agent wants it', () => {
  const employee = {
    staffId: 's',
    name: 'Sam',
    personId: '1234567',
    routingCode: '302620122',
    account: 'AE070331234567890123456',
    startDate: '2027-02-01',
    endDate: '2027-02-28',
    days: 28,
    fixedFils: 400_000,
    variableFils: 10_000,
    unpaidDays: 0,
    overtimeFils: 6_000,
    leaveFils: 1_000,
  }
  const employer = { employerId: '0000001234567', routingCode: '402620108', reference: null }
  const now = new Date('2027-02-28T08:05:09Z')

  it('adds the variable pay record, whose parts add up, and follows the layout asked for', () => {
    const file = wageFile(employer, [employee], '2027-02', now, {
      ...USUAL_LAYOUT,
      variableRecords: true,
    })
    expect(file.content?.split('\r\n')[1]).toBe(
      'EVP,00000001234567,302620122,0.00,0.00,0.00,0.00,60.00,30.00,10.00',
    )
    const other = wageFile(employer, [employee], '2027-02', now, {
      variableRecords: false,
      separator: '|',
      controlFirst: true,
      amounts: 'fils',
    })
    const [first, second] = other.content?.split('\r\n') ?? []
    expect(first).toBe('SCR|0000001234567|402620108|2027-02-28|1205|022027|1|410000|AED|')
    expect(second).toContain('|400000|10000|0')
  })
})

describe('Emiratisation by establishment', () => {
  it('counts each trade licence by itself', async () => {
    const company = await t.company()
    const second = newId()
    await company.owner.call(identityApi.saveLegalEntity, {
      params: { id: second },
      body: { name: 'Second Kitchen LLC', emirate: 'DXB' },
    })
    const branch = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    await company.owner.call(identityApi.moveBranch, {
      params: { id: branch.id },
      body: { entityId: second, from: '2027-01-01' },
    })
    await hire(company)
    await hire(company, { name: 'Omar', homeBranchId: branch.id, branchIds: [branch.id], nationality: 'uae' })
    const { establishments } = await company.owner.call(peopleApi.overview)
    expect(establishments.map((e) => [e.name.includes('Second'), e.headcount, e.emiratis])).toEqual([
      [false, 1, 0],
      [true, 1, 1],
    ])
  })
})
