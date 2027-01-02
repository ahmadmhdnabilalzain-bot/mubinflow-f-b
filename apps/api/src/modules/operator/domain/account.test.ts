import { describe, expect, it } from 'vitest'
import { type AccountFacts, refusalFor, standingOn } from './account.ts'

const active: AccountFacts = {
  status: 'active',
  trialEndsOn: null,
  unpaidSince: null,
  suspendFrom: null,
  closingOn: null,
  pausedFrom: null,
  pausedUntil: null,
}
const trial: AccountFacts = { ...active, status: 'trial', trialEndsOn: '2027-01-31' }
const at = (facts: AccountFacts, day: string) => {
  const { level, reason, warnings } = standingOn(facts, day)
  return [level, reason, ...warnings.map((w) => `${w.code} ${w.on}`)]
}

describe('a trial', () => {
  it('warns a week before, then gives a week, then limits the office, then stops new orders', () => {
    expect(at(trial, '2027-01-10')).toEqual(['full', 'trial'])
    expect(at(trial, '2027-01-24')).toEqual(['full', 'trial', 'trial_ends 2027-02-01'])
    expect(at(trial, '2027-01-31')).toEqual(['full', 'trial', 'trial_ends 2027-02-01'])
    expect(at(trial, '2027-02-01')).toEqual(['full', 'trial_ended', 'limited_soon 2027-02-08'])
    expect(at(trial, '2027-02-07')).toEqual(['full', 'trial_ended', 'limited_soon 2027-02-08'])
    expect(at(trial, '2027-02-08')).toEqual(['limited', 'trial_ended', 'selling_stops 2027-03-10'])
    expect(at(trial, '2027-03-09')).toEqual(['limited', 'trial_ended', 'selling_stops 2027-03-10'])
    expect(at(trial, '2027-03-10')).toEqual(['stopped', 'trial_ended'])
  })
})

describe('a paying customer', () => {
  const late = { ...active, unpaidSince: '2027-03-15' }

  it('is limited two weeks after an invoice was due, and never stopped by itself', () => {
    expect(at(late, '2027-03-07')).toEqual(['full', 'ok'])
    expect(at(late, '2027-03-08')).toEqual(['full', 'ok', 'payment_due 2027-03-15'])
    expect(at(late, '2027-03-15')).toEqual(['full', 'ok', 'payment_due 2027-03-15'])
    expect(at(late, '2027-03-16')).toEqual(['full', 'payment_late', 'limited_soon 2027-03-30'])
    expect(at(late, '2027-03-29')).toEqual(['full', 'payment_late', 'limited_soon 2027-03-30'])
    expect(at(late, '2027-03-30')).toEqual(['limited', 'payment_late'])
    expect(at(late, '2030-01-01')).toEqual(['limited', 'payment_late'])
  })

  it('is stopped only from the announced day, by a person', () => {
    const suspended = { ...active, suspendFrom: '2027-05-01' }
    expect(at(suspended, '2027-04-30')).toEqual(['full', 'ok', 'suspension 2027-05-01'])
    expect(at(suspended, '2027-05-01')).toEqual(['stopped', 'suspended'])
  })

  it('stops on the day they leave, and leaving hides no announced stop', () => {
    const leaving = { ...active, closingOn: '2027-06-01', suspendFrom: '2027-05-01' }
    expect(at(leaving, '2027-04-30')).toEqual(['full', 'ok', 'suspension 2027-05-01'])
    expect(at(leaving, '2027-05-01')).toEqual(['stopped', 'suspended'])
    expect(at({ ...active, closingOn: '2027-06-01' }, '2027-06-01')).toEqual(['stopped', 'suspended'])
  })

  it('sells again by itself the day after a pause', () => {
    const paused = { ...active, pausedFrom: '2027-07-01', pausedUntil: '2027-08-31' }
    expect(at(paused, '2027-06-30')).toEqual(['full', 'ok', 'pause_starts 2027-07-01'])
    expect(at(paused, '2027-07-01')).toEqual(['paused', 'paused'])
    expect(at(paused, '2027-08-31')).toEqual(['paused', 'paused'])
    expect(at(paused, '2027-09-01')).toEqual(['full', 'ok'])
  })
})

describe('what is refused', () => {
  const post = (path: string) => ({ method: 'POST', path })

  it('never stops service for a late payment', () => {
    for (const path of [
      '/ordering/orders',
      '/guest/orders',
      '/ordering/orders/:id/send',
      '/payments/payments',
    ]) {
      expect(refusalFor('limited', post(path))).toBeNull()
    }
    expect(refusalFor('limited', post('/reservations/bookings'))).toBeNull()
    expect(refusalFor('limited', post('/compliance/logs'))).toBeNull()
    expect(refusalFor('limited', post('/people/attendance'))).toBeNull()
    expect(refusalFor('limited', post('/stock/counts'))).toBe('account_limited')
    expect(refusalFor('limited', { method: 'GET', path: '/ledger/journal' })).toBeNull()
  })

  it('stops only new orders, so that open tables can be finished and paid', () => {
    for (const level of ['stopped', 'paused'] as const) {
      expect(refusalFor(level, post('/ordering/orders'))).toBe('selling_stopped')
      expect(refusalFor(level, post('/guest/orders'))).toBe('selling_stopped')
      expect(refusalFor(level, post('/ordering/orders/:id/lines'))).toBeNull()
      expect(refusalFor(level, post('/payments/payments'))).toBeNull()
    }
  })
})
