import { identityApi, type PunchKind, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { noteSale } from './application/reminders.ts'

/**
 * One month of a venue's staff, played through the API: March 2027, which has the last week of Ramadan and
 * Eid Al Fitr on 9 to 11 March. Every expected figure below is worked out by hand from docs/research/02, 1.3
 * to 1.5, not copied from what the program answered.
 */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** A moment in Dubai. */
const at = (day: string, time: string) => t.clock.set(`${day}T${time}:00+04:00`)

interface Person {
  staffId: string
  userId: string
  pin: string
  email: string
}

async function takeOn(
  company: TestCompany,
  name: string,
  pay: { basicFils: number; housingFils?: number; transportFils?: number },
  more: Partial<StaffInput> = {},
): Promise<Person> {
  const pin = String(3000 + name.charCodeAt(0))
  const client = await t.person(company, 'waiter', { name, pin })
  const me = await client.call(identityApi.me)
  const staffId = newId()
  const startDate = more.startDate ?? '2025-01-01'
  await company.owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name,
      job: 'waiter',
      userId: client.userId,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      restDay: 5,
      startDate,
      ...more,
    },
  })
  await company.owner.call(peopleApi.addPay, {
    params: { id: staffId },
    body: { fromDate: startDate, ...pay },
  })
  await company.owner.call(peopleApi.saveBank, {
    params: { id: staffId },
    body: {
      labourPersonId: `1000000000${name.charCodeAt(0)}`,
      routingCode: '302620122',
      iban: 'AE070331234567890123456',
    },
  })
  return { staffId, userId: client.userId, pin, email: me.user.email ?? '' }
}

/** Clocking with the PIN on the tablet of one branch, which is paired while working in that branch. */
async function tablet(company: TestCompany, ownerEmail: string, branchId: string) {
  const owner = await signIn(company, ownerEmail, branchId)
  const { pairingCode } = await owner.call(identityApi.createDevice, {
    body: { name: 'Clock tablet', kind: 'till' },
  })
  const { deviceToken } = await t.anonymous().call(identityApi.pairDevice, { body: { code: pairingCode } })
  return async (person: Person, kind: PunchKind) => {
    const login = await new Client(t.app, { deviceToken }).call(identityApi.pinLogin, {
      body: { userId: person.userId, pin: person.pin },
    })
    await new Client(t.app, { token: login.token, branchId }).call(peopleApi.clock, { body: { kind } })
  }
}

/** A fresh sign-in with a password: a month of the clock outlasts any session. */
async function signIn(company: TestCompany, email: string, branchId = company.branchId) {
  const login = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: login.token, branchId, companyId: company.companyId })
}

/** Clocking on the person's own phone, inside the branch. */
async function phone(company: TestCompany, person: Person, kind: PunchKind) {
  const own = await signIn(company, person.email)
  await own.call(peopleApi.clock, { body: { kind, location: { latitude: 25.2, longitude: 55.3 } } })
}

const sale = (company: TestCompany, branchId: string, day: string, person: Person, tipFils: number) =>
  t.as({ companyId: company.companyId, branchId }, (ctx) =>
    noteSale(ctx, {
      id: newId(),
      branchId,
      staffId: person.userId,
      businessDay: day,
      totals: { netFils: 100_000, serviceChargeFils: 0 },
      payments: [{ method: 'card', tipFils }],
    } as unknown as Parameters<typeof noteSale>[1]),
  )

describe('a month of the staff side, March 2027', () => {
  it('pays every person what the rules give, to the fil', async () => {
    at('2027-03-01', '08:00')
    const company = await t.company()
    const { owner } = company
    // A month later the first session is over, so the owner's address is kept to sign in again.
    const ownerEmail = (await owner.call(identityApi.me)).user.email ?? ''
    const { id: marina } = await owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })

    const amal = await takeOn(
      company,
      'Amal',
      { basicFils: 300_000, housingFils: 100_000, transportFils: 50_000 },
      { job: 'cook', tipPoints: 0 },
    )
    const bilal = await takeOn(company, 'Bilal', { basicFils: 240_000 }, { restDay: 0 })
    const chen = await takeOn(company, 'Chen', { basicFils: 300_000 }, { job: 'cook', tipPoints: 0 })
    const dina = await takeOn(company, 'Dina', { basicFils: 200_000 }, { job: 'cleaner', tipPoints: 0 })
    const elan = await takeOn(
      company,
      'Elan',
      { basicFils: 365_000 },
      { job: 'cook', tipPoints: 0, startDate: '2024-03-01' },
    )
    const farah = await takeOn(
      company,
      'Farah',
      { basicFils: 240_000 },
      { branchIds: [company.branchId, marina] },
    )

    await owner.call(peopleApi.savePayrollSettings, {
      body: {
        tipsThroughPayroll: true,
        shareBy: 'hours',
        employerId: '0000000123456',
        employerRoutingCode: '302620122',
      },
    })
    await owner.call(peopleApi.saveAttendanceSettings, {
      body: { phoneAllowed: true, latitude: 25.2, longitude: 55.3 },
    })
    const main = await tablet(company, ownerEmail, company.branchId)
    const second = await tablet(company, ownerEmail, marina)

    // Dina borrows AED 2,000, to be repaid over four months.
    await owner.call(peopleApi.giveAdvance, {
      body: { staffId: dina.staffId, amountFils: 200_000, paidOn: '2027-03-01', months: 4 },
    })
    // Chen is sick for 18 days: 15 in full and 3 at half.
    await owner.call(peopleApi.addLeave, {
      body: { staffId: chen.staffId, kind: 'sick', from: '2027-03-01', to: '2027-03-18' },
    })
    // Elan resigns with the 15th as the last day, with 80 of the 90 days of leave earned already taken.
    await owner.call(peopleApi.adjustLeave, {
      body: { staffId: elan.staffId, daysMilli: -80_000, reason: 'Leave taken before the system' },
    })
    const settled = await owner.call(peopleApi.endEmployment, {
      params: { id: elan.staffId },
      body: { lastDay: '2027-03-15', reason: 'resigned' },
    })
    // 3 years and 15 days = 1,110 days. AED 3,650 x 21 / 30 = AED 2,555 a year; x 1,110 / 365 = AED 7,770.
    expect(settled).toMatchObject({ serviceDays: 1_110, gratuityFils: 777_000, payBy: '2027-03-29' })
    // 10 days x AED 3,650 / 30.
    expect(settled).toMatchObject({ leaveMilli: 10_000, leaveFils: 121_667 })

    // Amal, 1 March, Ramadan: a normal day is 6 hours, so 8 worked is 2 of overtime.
    at('2027-03-01', '09:00')
    await main(amal, 'in')
    at('2027-03-01', '13:00')
    await main(amal, 'break_start')
    at('2027-03-01', '14:00')
    await main(amal, 'break_end')
    at('2027-03-01', '18:00')
    await main(amal, 'out')
    // Bilal, same week: 6 hours in Ramadan is a full day and no more.
    at('2027-03-02', '12:00')
    await phone(company, bilal, 'in')
    at('2027-03-02', '15:00')
    await phone(company, bilal, 'break_start')
    at('2027-03-02', '16:00')
    await phone(company, bilal, 'break_end')
    at('2027-03-02', '19:00')
    await phone(company, bilal, 'out')
    // Amal on Eid, a public holiday.
    at('2027-03-10', '09:00')
    await main(amal, 'in')
    at('2027-03-10', '13:00')
    await main(amal, 'break_start')
    at('2027-03-10', '14:00')
    await main(amal, 'break_end')
    at('2027-03-10', '18:00')
    await main(amal, 'out')

    // Bilal is planned 12:00 to 21:00 on the 15th and comes 25 minutes late.
    const shiftId = newId()
    await owner.call(peopleApi.saveShift, {
      params: { id: shiftId },
      body: {
        staffId: bilal.staffId,
        day: '2027-03-15',
        from: '12:00',
        to: '21:00',
        breakMinutes: 60,
        job: 'waiter',
      },
    })
    await owner.call(peopleApi.publishWeek, { body: { week: '2027-03-15' } })
    at('2027-03-15', '12:25')
    await main(bilal, 'in')
    at('2027-03-15', '16:00')
    await main(bilal, 'break_start')
    at('2027-03-15', '17:00')
    await main(bilal, 'break_end')
    at('2027-03-15', '21:00')
    await main(bilal, 'out')

    // Farah: four hours in the first branch, eight in the second.
    at('2027-03-16', '12:00')
    await main(farah, 'in')
    at('2027-03-16', '16:00')
    await main(farah, 'out')
    at('2027-03-22', '10:00')
    await second(farah, 'in')
    at('2027-03-22', '14:00')
    await second(farah, 'break_start')
    at('2027-03-22', '15:00')
    await second(farah, 'break_end')
    at('2027-03-22', '19:00')
    await second(farah, 'out')

    // Amal works from 14:00 to midnight on the 17th: nine hours, the ninth after 22:00.
    at('2027-03-17', '14:00')
    await main(amal, 'in')
    at('2027-03-17', '18:00')
    await main(amal, 'break_start')
    at('2027-03-17', '19:00')
    await main(amal, 'break_end')
    at('2027-03-18', '00:00')
    await main(amal, 'out')
    // And on Friday the 19th, which is Amal's day of rest.
    at('2027-03-19', '09:00')
    await main(amal, 'in')
    at('2027-03-19', '13:00')
    await main(amal, 'break_start')
    at('2027-03-19', '14:00')
    await main(amal, 'break_end')
    at('2027-03-19', '18:00')
    await main(amal, 'out')

    // AED 1,055 of card tips in the first branch, AED 40 in the second.
    await sale(company, company.branchId, '2027-03-16', farah, 105_500)
    await sale(company, marina, '2027-03-22', farah, 4_000)

    at('2027-04-01', '09:00')
    const boss = await signIn(company, ownerEmail)

    const attendance = await boss.call(peopleApi.attendance, {
      query: { from: '2027-03-15', to: '2027-03-15' },
    })
    expect(attendance.rows.find((r) => r.staffId === bilal.staffId)).toMatchObject({
      status: 'late',
      lateMinutes: 25,
      workedMinutes: 455,
    })

    const draft = await boss.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    const line = (p: Person) => {
      const found = draft.lines.find((l) => l.staffId === p.staffId)
      if (!found) throw new Error('No pay line')
      return found
    }
    const items = (p: Person) =>
      Object.fromEntries(
        [...line(p).earnings, ...line(p).deductions].map((i) => [i.kind, i.amountFils] as const),
      )

    // Amal: an hour of basic is AED 3,000 / 30 / 8 = AED 12.50.
    expect(items(amal)).toEqual({
      basic: 300_000,
      housing: 100_000,
      transport: 50_000,
      // 2 hours x 12.50 x 1.25, and 1 hour x 12.50 x 1.50 after 22:00.
      overtime: 3_125,
      night_overtime: 1_875,
      // A day's wage, AED 4,500 / 30 = 150, plus half a day's basic, 50.
      holiday: 20_000,
      rest_day: 20_000,
    })
    expect(items(bilal)).toEqual({ basic: 240_000, tips: 81_500 })
    // Three half days: AED 3,000 / 30 / 2 x 3.
    expect(items(chen)).toEqual({ basic: 300_000, sick_half: -15_000 })
    // The instalment would be 500; not more than a fifth of the wage may be taken.
    expect(items(dina)).toEqual({ basic: 200_000, advance: 40_000 })
    // 15 of the 31 days of AED 3,650, then what leaving pays.
    expect(items(elan)).toEqual({ basic: 176_613, leave_payout: 121_667, gratuity: 777_000 })
    // 240 of the 1,055 minutes of the first branch's tips, and all of the second's.
    expect(items(farah)).toEqual({ basic: 240_000, tips: 28_000 })

    expect([amal, bilal, chen, dina, elan, farah].map((p) => line(p).netFils)).toEqual([
      495_000, 321_500, 285_000, 160_000, 1_075_280, 268_000,
    ])
    expect(draft).toMatchObject({
      grossFils: 2_644_780,
      deductionsFils: 40_000,
      netFils: 2_604_780,
      // Held for end of service at 31 March less 28 February; Elan's AED 7,665 comes back out.
      gratuityFils: -690_399,
    })
    expect(draft.warnings).toContainEqual({ staffId: dina.staffId, code: 'deduction_limited' })

    await boss.call(peopleApi.approvePayroll, { params: { id: draft.id }, body: { netFils: draft.netFils } })
    const file = await boss.call(peopleApi.wageFile, { params: { id: draft.id } })
    expect(file.problems).toEqual([])
    const records = (file.content ?? '')
      .trim()
      .split('\r\n')
      .map((r) => r.split(','))
    const edr = (p: string) => records.find((r) => r[0] === 'EDR' && r[1]?.endsWith(String(p.charCodeAt(0))))
    // start, end, days, fixed, variable, unpaid days
    expect(edr('Amal')?.slice(4)).toEqual(['2027-03-01', '2027-03-31', '31', '4500.00', '450.00', '0'])
    expect(edr('Chen')?.slice(4)).toEqual(['2027-03-01', '2027-03-31', '31', '2850.00', '0.00', '0'])
    expect(edr('Dina')?.slice(4)).toEqual(['2027-03-01', '2027-03-31', '31', '1600.00', '0.00', '0'])
    expect(edr('Elan')?.slice(4)).toEqual(['2027-03-01', '2027-03-15', '15', '1766.13', '8986.67', '0'])
    expect(records.at(-1)?.slice(0, 1)).toEqual(['SCR'])
    expect(records.at(-1)?.slice(5, 9)).toEqual(['032027', '6', '26047.80', 'AED'])
    expect((await boss.call(peopleApi.listAdvances))[0]?.leftFils).toBe(160_000)
  })

  it('shares each branch’s tips by the hours worked there, also when one day is split between two', async () => {
    at('2027-03-01', '08:00')
    const company = await t.company()
    const { owner } = company
    const ownerEmail = (await owner.call(identityApi.me)).user.email ?? ''
    const { id: marina } = await owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    const gita = await takeOn(
      company,
      'Gita',
      { basicFils: 240_000 },
      { branchIds: [company.branchId, marina] },
    )
    const hadi = await takeOn(company, 'Hadi', { basicFils: 240_000 })
    await owner.call(peopleApi.savePayrollSettings, { body: { tipsThroughPayroll: true, shareBy: 'hours' } })
    const main = await tablet(company, ownerEmail, company.branchId)
    const second = await tablet(company, ownerEmail, marina)

    // Gita: the morning at the Marina, the afternoon in the first branch beside Hadi.
    at('2027-03-24', '09:00')
    await second(gita, 'in')
    at('2027-03-24', '13:00')
    await second(gita, 'out')
    at('2027-03-24', '14:00')
    await main(gita, 'in')
    await main(hadi, 'in')
    at('2027-03-24', '18:00')
    await main(gita, 'out')
    await main(hadi, 'out')
    await sale(company, company.branchId, '2027-03-24', hadi, 1_000)
    await sale(company, marina, '2027-03-24', gita, 600)

    at('2027-04-01', '09:00')
    const boss = await signIn(company, ownerEmail)
    const draft = await boss.call(peopleApi.preparePayroll, { body: { month: '2027-03' } })
    const tips = (p: Person) =>
      draft.lines.find((l) => l.staffId === p.staffId)?.earnings.find((i) => i.kind === 'tips')?.amountFils
    // Half of the first branch's AED 10 and all of the Marina's AED 6; and eight hours in the day, no overtime.
    expect([tips(gita), tips(hadi)]).toEqual([1_100, 500])
    expect(draft.warnings).toEqual([])

    // The sales-per-hour report of each branch counts the same hours.
    const hours = async (branchId: string) => {
      const here = await signIn(company, ownerEmail, branchId)
      const report = await here.call(peopleApi.performance, {
        query: { from: '2027-03-24', to: '2027-03-24' },
      })
      return report.staff.find((p) => p.staffId === gita.staffId)?.workedMinutes
    }
    expect([await hours(company.branchId), await hours(marina)]).toEqual([240, 240])
  })
})
