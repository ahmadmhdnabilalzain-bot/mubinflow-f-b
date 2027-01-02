import { EMIRATES, VENUE_TYPES } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import {
  type BranchProfile,
  CHECK_RULES,
  cleaningTasksFor,
  defaultAnswers,
  defaultTimes,
  limitsFor,
  questionsFor,
  REQUIREMENTS,
  requirementsFor,
  timesProblem,
} from '../src/index.ts'

const branch = (over: Partial<BranchProfile> = {}): BranchProfile => ({
  emirate: 'DXB',
  zone: 'mainland',
  venueTypes: ['restaurant'],
  insideHotel: false,
  alcoholLicensed: false,
  shishaLicensed: false,
  answers: {},
  ...over,
})
const keys = (over: Partial<BranchProfile> = {}) =>
  requirementsFor(branch(over), '2027-01-01').map((r) => r.key)

describe('the rule book', () => {
  it('gives every entry a source, a start date, both languages and a unique key', () => {
    for (const r of REQUIREMENTS) {
      expect(r.source, r.key).toMatch(/Research 02/)
      expect(r.validFrom, r.key).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(
        r.name.en && r.name.ar && r.authority.en && r.authority.ar && r.who.en && r.who.ar,
        r.key,
      ).toBeTruthy()
      expect(/[؀-ۿ]/.test(r.name.ar), r.key).toBe(true)
    }
    for (const r of Object.values(CHECK_RULES)) expect(r.source, r.kind).toMatch(/Research 02/)
    expect(new Set(REQUIREMENTS.map((r) => r.key)).size).toBe(REQUIREMENTS.length)
  })

  it('gives every emirate and venue type exactly one of the licences every branch needs', () => {
    for (const emirate of EMIRATES) {
      for (const venue of VENUE_TYPES) {
        const list = keys({ emirate, venueTypes: [venue] })
        const where = `${emirate} ${venue}`
        for (const family of ['trade_licence', 'food_permit', 'hassantuk', 'cctv']) {
          expect(
            list.filter((k) => k.startsWith(family)),
            `${where} ${family}`,
          ).toHaveLength(1)
        }
        expect(list, where).toEqual(
          expect.arrayContaining([
            'civil_defence',
            'pest_contract',
            'water_tank_certificate',
            'grease_contract',
            'health_card',
            'work_permit',
            'health_insurance',
            'menu_allergens',
            'single_use_plastic',
          ]),
        )
        expect(list.length, where).toBeLessThan(45)
      }
    }
  })

  it('adds what alcohol, shisha, music, terraces and riders bring', () => {
    const dubai = keys({
      venueTypes: ['lounge'],
      alcoholLicensed: true,
      shishaLicensed: true,
      answers: { entertainment: true, outdoor_seating: true, delivery_riders: true, events: true },
    })
    expect(dubai).toEqual(
      expect.arrayContaining([
        'alcohol_licence_dxb',
        'shisha_permit_dxb',
        'entertainment_dxb',
        'music_licence',
        'outdoor_dxb',
        'rider_permit',
        'event_permit_dxb',
        'ticketing_permit',
      ]),
    )
    expect(keys({ emirate: 'AUH', alcoholLicensed: true })).toContain('alcohol_licence_auh')
    expect(keys({ emirate: 'AUH', answers: { tourism_licence: true } })).toContain('potassium_salt_auh')
    expect(keys()).not.toContain('alcohol_licence_dxb')
  })

  it('never lists alcohol or shisha in Sharjah, even when the branch record says so', () => {
    const list = keys({ emirate: 'SHJ', alcoholLicensed: true, shishaLicensed: true })
    expect(list.filter((k) => /alcohol|shisha|smoking/.test(k))).toEqual([])
  })

  it('brings rules in on the day they start', () => {
    const auh = branch({ emirate: 'AUH' })
    const on = (day: string) => requirementsFor(auh, day).some((r) => r.key === 'calories_auh')
    expect([on('2027-05-31'), on('2027-06-01')]).toEqual([false, true])
  })

  it('asks only the questions that can change the list', () => {
    expect(questionsFor(branch())).not.toContain('tourism_licence')
    expect(questionsFor(branch({ emirate: 'AUH' }))).toContain('tourism_licence')
    expect(questionsFor(branch({ venueTypes: ['cloud_kitchen'] }))).not.toContain('outdoor_seating')
    expect(defaultAnswers(['cloud_kitchen']).delivery_riders).toBe(true)
  })
})

describe('limits and schedules', () => {
  it('lets a venue be stricter, never looser', () => {
    expect(limitsFor('fridge', 'DXB', { maxTenthC: 40 }).maxTenthC).toBe(40)
    expect(limitsFor('fridge', 'DXB', { maxTenthC: 80 }).maxTenthC).toBe(50)
    expect(limitsFor('hot_holding', 'DXB').minTenthC).toBe(600)
    expect(limitsFor('hot_holding', 'AUH', { minTenthC: 600 }).minTenthC).toBe(630)
  })

  it('fills in times for each kind of venue, also past midnight', () => {
    // Four readings of every unit a day, first at opening and last at closing.
    expect(defaultTimes('fridge', ['nightclub'])).toEqual(['17:00', '20:00', '23:00', '02:00'])
    expect(defaultTimes('freezer', ['restaurant'])).toHaveLength(4)
    // Hot food every hour of service, from opening to closing.
    const hot = defaultTimes('hot_holding', ['restaurant'])
    expect([hot[0], hot.at(-1), hot.length]).toEqual(['10:00', '23:00', 14])
    expect(timesProblem('hot_holding', defaultTimes('hot_holding', ['bar']))).toBeNull()
    expect(timesProblem('hot_holding', ['23:00', '00:00', '02:00'])).toBe('not_hourly')
    expect(timesProblem('fridge', ['09:00'])).toBe('too_few')
    expect(cleaningTasksFor(['bar']).map((c) => c.key)).toContain('bar')
    expect(cleaningTasksFor(['cafe']).map((c) => c.key)).not.toContain('bar')
  })
})

it('shows the online seller duty to a business that takes orders online without riders of its own', () => {
  const duty = (online_orders: boolean) => keys({ answers: { online_orders } }).includes('online_disclosure')
  expect(duty(true)).toBe(true)
  expect(duty(false)).toBe(false)
})
