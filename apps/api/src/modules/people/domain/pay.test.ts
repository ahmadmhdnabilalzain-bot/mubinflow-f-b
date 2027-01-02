import { deductionLimits, emiratiRules, labourRules } from '@mubinflow/uae-rules'
import { describe, expect, it } from 'vitest'
import { workOfDay } from './attendance.ts'
import { gratuity, serviceDays } from './gratuity.ts'
import { annualEarnedMilli, paidShares } from './leave.ts'
import { extraTime, type LineInput, payLine } from './pay.ts'
import { rotaWarnings, shortHours } from './rota.ts'
import { sharePool } from './share.ts'
import { ibanIsValid, wageFile } from './wps.ts'

const rules = labourRules('2027-01-01')
const staff = {
  startDate: '2025-01-01',
  endDate: null,
  contractType: 'full_time',
  weeklyHours: 48,
  dailyHours: 8,
  restDay: 0,
  shiftWorker: false,
  nationality: 'other' as string | null,
}
const cook = {
  fromDate: '2020-01-01',
  basicFils: 300_000,
  housingFils: 100_000,
  transportFils: 0,
  otherFils: 0,
}
const input = (month: string, more: Partial<LineInput> = {}): LineInput => ({
  month,
  staff,
  rates: [cook],
  worked: [],
  leave: [],
  rules,
  holidays: new Set(),
  ramadan: { from: '2027-02-08', to: '2027-03-08' },
  restDayRule: 'pay',
  holidayRule: 'pay',
  overtimeAfterMinutes: 15,
  limits: deductionLimits('2027-01-01'),
  pension: { uaeEmployeeBp: null, uaeEmployerBp: null, gccEmployeeBp: null, gccEmployerBp: null },
  emirati: emiratiRules('2027-01-01'),
  serviceChargeFils: 0,
  tipsFils: 0,
  commissionFils: 0,
  adjustments: [],
  advances: [],
  correctionFils: 0,
  leaveOwedMilli: 0,
  previousProvisionFils: 0,
  ...more,
})
const amount = (items: { kind: string; amountFils: number }[], kind: string) =>
  items.find((i) => i.kind === kind)?.amountFils

describe('worked examples', () => {
  it('a cook who leaves after 3 years and 4 months', () => {
    // 1 May 2023 to 31 August 2026 on AED 2,400 basic: 21 days x (3 years + 123 days) x AED 80.
    expect(serviceDays('2023-05-01', '2026-08-31')).toBe(3 * 365 + 123)
    const end = gratuity({
      start: '2023-05-01',
      lastDay: '2026-08-31',
      basicFils: 240_000,
      wageFils: 330_000,
      unpaidDays: 0,
      partTime: false,
      weeklyHours: 48,
      rules,
    })
    expect(end.payableFils).toBe(560_614)

    const line = payLine(
      input('2026-08', {
        staff: { ...staff, startDate: '2023-05-01', endDate: '2026-08-31' },
        rates: [{ ...cook, basicFils: 240_000, housingFils: 90_000 }],
        leaveOwedMilli: 12_500,
        previousProvisionFils: 546_800,
      }),
    )
    expect(amount(line.earnings, 'gratuity')).toBe(560_614)
    // 12.5 days of leave not taken, at a thirtieth of basic a day.
    expect(amount(line.earnings, 'leave_payout')).toBe(100_000)
    expect(line.netFils).toBe(330_000 + 100_000 + 560_614)
    // The payout is in gross, so the provision it used up comes back out.
    expect(line.gratuityChangeFils).toBe(-546_800)
    expect(line.provisionFils).toBe(0)
  })

  it('pays no end-of-service before a full year, and never more than two years of wage', () => {
    const base = {
      basicFils: 300_000,
      wageFils: 300_000,
      unpaidDays: 0,
      partTime: false,
      weeklyHours: 48,
      rules,
    }
    expect(gratuity({ ...base, start: '2026-01-02', lastDay: '2026-12-31' }).payableFils).toBe(0)
    expect(gratuity({ ...base, start: '2026-01-01', lastDay: '2026-12-31' }).payableFils).toBe(210_000)
    expect(gratuity({ ...base, start: '1990-01-01', lastDay: '2026-12-31' }).payableFils).toBe(7_200_000)
    // Seven years: 5 x 21 + 2 x 30 days.
    expect(gratuity({ ...base, start: '2020-01-01', lastDay: '2026-12-31' }).payableFils).toBe(1_650_000)
    // Half of full-time hours earns half.
    const part = gratuity({
      ...base,
      start: '2026-01-01',
      lastDay: '2026-12-31',
      partTime: true,
      weeklyHours: 24,
    })
    expect(part.payableFils).toBe(105_000)
  })

  it('a month with unpaid leave, a public holiday worked and late overtime', () => {
    const line = payLine(
      input('2027-12', {
        leave: [{ kind: 'unpaid', from: '2027-12-13', to: '2027-12-14' }],
        holidays: new Set(['2027-12-02', '2027-12-03']),
        worked: [
          { day: '2027-12-02', segments: [[600, 1080]] },
          // 14:00 to midnight: two hours extra, both after 22:00.
          { day: '2027-12-06', segments: [[840, 1440]] },
        ],
      }),
    )
    expect(amount(line.earnings, 'unpaid_days')).toBe(-26_667)
    // A day's wage (4,000 / 30) plus half a day of basic (3,000 / 30 / 2).
    expect(amount(line.earnings, 'holiday')).toBe(18_333)
    expect(amount(line.earnings, 'night_overtime')).toBe(3_750)
    expect(line.netFils).toBe(400_000 - 26_667 + 18_333 + 3_750)
  })

  it('a February start is paid by the days of that month', () => {
    const line = payLine(input('2027-02', { staff: { ...staff, startDate: '2027-02-15' } }))
    expect(amount(line.earnings, 'basic')).toBe(150_000)
    expect(amount(line.earnings, 'housing')).toBe(50_000)
    expect(line.netFils).toBe(200_000)
  })

  it('in Ramadan the normal day is two hours shorter', () => {
    const worked = [{ day: '2027-02-10', segments: [[480, 960]] as [number, number][] }]
    const line = payLine(input('2027-02', { worked }))
    // Two hours over, at 125% of AED 12.50.
    expect(amount(line.earnings, 'overtime')).toBe(3_125)
    expect(
      payLine(input('2027-04', { worked: [{ day: '2027-04-07', segments: [[480, 960]] }] })).netFils,
    ).toBe(400_000)
  })

  it('unpaid leave for a whole short month leaves nothing, not a negative', () => {
    const line = payLine(
      input('2027-02', { leave: [{ kind: 'unpaid', from: '2027-02-01', to: '2027-02-28' }] }),
    )
    expect(line.netFils).toBe(0)
  })
})

describe('extra time', () => {
  const context = input('2027-04')
  const day = (date: string, hours: number) => ({
    day: date,
    segments: [[540, 540 + hours * 60]] as [number, number][],
  })

  it('counts hours past 48 in a week and pays the rest day on top', () => {
    // Monday 5 to Saturday 10 April at 8 hours, then Sunday, the rest day.
    const week = ['05', '06', '07', '08', '09', '10', '11'].map((d) => day(`2027-04-${d}`, 8))
    expect(extraTime('2027-04', staff, week, context)).toMatchObject({ overtimeMinutes: 0, restDays: 1 })
    const resting = { ...staff, restDay: 2 }
    // With the rest day on Tuesday, Sunday is the seventh working day: 8 hours past 48 minus Tuesday's.
    expect(extraTime('2027-04', resting, week, context)).toMatchObject({ overtimeMinutes: 0, restDays: 1 })
    const long = ['05', '06', '07', '08', '09', '10'].map((d) => day(`2027-04-${d}`, 9))
    expect(extraTime('2027-04', staff, long, context).overtimeMinutes).toBe(6 * 60)
  })

  it('does not pay shift workers the night rate', () => {
    const late = [{ day: '2027-04-05', segments: [[900, 1500]] as [number, number][] }]
    expect(extraTime('2027-04', staff, late, context)).toMatchObject({ nightOvertimeMinutes: 120 })
    expect(extraTime('2027-04', { ...staff, shiftWorker: true }, late, context)).toMatchObject({
      nightOvertimeMinutes: 0,
      overtimeMinutes: 120,
    })
  })
})

describe('deductions stay within their limits', () => {
  it('caps advance repayment, fines and the total', () => {
    const line = payLine(
      input('2027-04', {
        adjustments: [
          { kind: 'penalty', amountFils: 100_000, note: 'late' },
          { kind: 'meals', amountFils: 500_000, note: 'meals' },
        ],
        advances: [{ id: 'a', leftFils: 300_000, instalmentFils: 150_000 }],
      }),
    )
    // Five days of AED 4,000 / 30.
    expect(amount(line.deductions, 'penalty')).toBe(66_667)
    expect(line.deductionsFils).toBe(200_000)
    expect(line.netFils).toBe(200_000)
    expect(line.advanceTaken).toEqual([])
    expect(line.warnings.map((w) => w.code)).toContain('deduction_limited')
    const plain = payLine(
      input('2027-04', { advances: [{ id: 'a', leftFils: 300_000, instalmentFils: 150_000 }] }),
    )
    expect(plain.advanceTaken).toEqual([{ id: 'a', amountFils: 80_000 }])
  })

  it('asks for pension rates and checks the Emirati minimum wage', () => {
    const line = payLine(input('2027-04', { staff: { ...staff, nationality: 'uae' } }))
    expect(line.warnings.map((w) => w.code)).toEqual(['pension_not_set', 'emirati_minimum'])
    const set = payLine(
      input('2027-04', {
        staff: { ...staff, nationality: 'gcc' },
        pension: { uaeEmployeeBp: null, uaeEmployerBp: null, gccEmployeeBp: 500, gccEmployerBp: 1_000 },
      }),
    )
    expect(set.deductionsFils).toBe(20_000)
    expect(set.employerPensionFils).toBe(40_000)
  })
})

describe('leave', () => {
  it('earns nothing for six months, then 2 days a month, then 30 a year', () => {
    const earned = (on: string) => annualEarnedMilli('2026-01-01', on, rules)
    expect(earned('2026-05-31')).toBe(0)
    expect(earned('2026-06-30')).toBe(12_000)
    expect(earned('2026-12-31')).toBe(30_000)
    expect(earned('2027-03-31')).toBe(37_500)
  })

  it('splits sick leave into full, half and unpaid days', () => {
    const shares = paidShares('2025-01-01', [{ kind: 'sick', from: '2027-01-01', to: '2027-02-19' }], rules)
    const count = (share: string) => [...shares.values()].filter((s) => s.share === share).length
    expect([count('full'), count('half'), count('unpaid')]).toEqual([15, 30, 5])
    const probation = paidShares(
      '2026-12-01',
      [{ kind: 'sick', from: '2027-01-01', to: '2027-01-02' }],
      rules,
    )
    expect([...probation.values()].map((s) => s.share)).toEqual(['unpaid', 'unpaid'])
  })
})

describe('attendance', () => {
  const at = (time: string, date = '2027-01-01') => `${date}T${time}:00+04:00`

  it('keeps a night shift with the day it started and takes breaks out', () => {
    const work = workOfDay('2027-01-01', [
      { kind: 'in', at: at('18:00') },
      { kind: 'break_start', at: at('22:00') },
      { kind: 'break_end', at: at('23:00') },
      { kind: 'out', at: at('03:00', '2027-01-02') },
    ])
    expect(work).toMatchObject({ workedMinutes: 480, breakMinutes: 60, incomplete: false, status: 'out' })
  })

  it('does not count a day with no clock out', () => {
    expect(workOfDay('2027-01-01', [{ kind: 'in', at: at('10:00') }])).toMatchObject({
      workedMinutes: 0,
      incomplete: true,
    })
  })
})

describe('rota warnings', () => {
  const person = {
    id: 'p',
    startDate: '2026-01-01',
    endDate: null,
    dailyHours: 8,
    birthDate: '2010-01-01',
    outdoor: true,
    job: 'bartender',
    healthCardExpiresOn: '2027-07-05',
  }
  const shift = (day: string, from = '12:00', to = '23:00') => ({
    id: day,
    staffId: 'p',
    day,
    from,
    to,
    breakMinutes: 60,
    job: 'bartender',
  })

  it('names each broken rule', () => {
    const days = [
      '2027-07-05',
      '2027-07-06',
      '2027-07-07',
      '2027-07-08',
      '2027-07-09',
      '2027-07-10',
      '2027-07-11',
    ]
    const warnings = rotaWarnings(
      '2027-07-05',
      [person],
      days.map((d) => shift(d)),
      { rules, isRamadan: () => false, onLeave: (_, d) => d === '2027-07-06', alcoholBranch: true },
    )
    expect(new Set(warnings.map((w) => w.code))).toEqual(
      new Set([
        'over_day',
        'over_week',
        'no_rest_day',
        'on_leave',
        'health_card',
        'midday_ban',
        'juvenile',
        'alcohol_age',
      ]),
    )
  })

  it('warns after six hours in Ramadan and shows short hours', () => {
    const warnings = rotaWarnings(
      '2027-02-08',
      [{ ...person, birthDate: null, outdoor: false, healthCardExpiresOn: null }],
      [shift('2027-02-09', '18:00', '02:00')],
      { rules, isRamadan: () => true, onLeave: () => false, alcoholBranch: false },
    )
    expect(warnings).toEqual([{ staffId: 'p', day: '2027-02-09', code: 'ramadan_hours', minutes: 60 }])
    const need = { weekday: 2, from: 17, to: 19, job: 'bartender' as const, count: 1 }
    expect(shortHours('2027-02-09', [need], [shift('2027-02-09', '18:00', '02:00')])).toEqual([
      { hour: 17, job: 'bartender', missing: 1 },
    ])
  })
})

describe('tips and the wage file', () => {
  it('shares a pool to the last fils', () => {
    const shares = sharePool(
      1_000,
      [
        { staffId: 'a', minutes: 600, points: 1 },
        { staffId: 'b', minutes: 600, points: 1 },
        { staffId: 'c', minutes: 600, points: 1 },
      ],
      'hours',
    )
    expect([...(shares?.values() ?? [])]).toEqual([334, 333, 333])
    expect(sharePool(1_000, [{ staffId: 'a', minutes: 0, points: 1 }], 'equal')).toBeNull()
  })

  it('writes the salary file only when nothing is missing', () => {
    expect(ibanIsValid('AE070331234567890123456')).toBe(true)
    expect(ibanIsValid('AE070331234567890123457')).toBe(false)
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
      variableFils: 3_125,
      unpaidDays: 0,
    }
    const employer = { employerId: '0000001234567', routingCode: '402620108', reference: 'PAY' }
    const now = new Date('2027-02-28T08:05:09Z')
    const file = wageFile(employer, [employee], '2027-02', now)
    expect(file.fileName).toBe('0000001234567270228120509.SIF')
    expect(file.content).toBe(
      'EDR,00000001234567,302620122,AE070331234567890123456,2027-02-01,2027-02-28,28,4000.00,31.25,0\r\n' +
        'SCR,0000001234567,402620108,2027-02-28,1205,022027,1,4031.25,AED,PAY\r\n',
    )
    const missing = wageFile(employer, [{ ...employee, personId: null, account: null }], '2027-02', now)
    expect(missing.content).toBeNull()
    expect(missing.problems.map((p) => p.code)).toEqual(['person_id', 'account'])
  })
})
