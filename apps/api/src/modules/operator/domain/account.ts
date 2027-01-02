import { addDays } from '@mubinflow/core'

/**
 * Where a customer stands, and what that limits. Pure: the same rule runs in the cloud and on a venue's own server.
 *
 * A change takes effect when a business day starts, which is after closing time, so a restaurant is never cut off in the
 * middle of service. Each step is announced before it comes.
 */
export const DAYS = {
  /** Warned before a trial ends. */
  trialNotice: 7,
  /** After a trial ends, everything still works this long. */
  trialGrace: 7,
  /** Then selling goes on and the office is limited this long, before new orders stop. */
  trialLimited: 30,
  /** An unpaid invoice limits the office this many days after it was due. Selling never stops by itself. */
  lateGrace: 14,
  /** Reminded this long before an invoice is due. */
  paymentNotice: 7,
  /** The shortest notice before the seller may stop an account. */
  suspensionNotice: 14,
  /** The longest pause within a year. */
  pauseYearly: 120,
} as const

export interface AccountFacts {
  status: 'trial' | 'active'
  trialEndsOn: string | null
  /** The earliest due date of an invoice that is not paid. */
  unpaidSince: string | null
  suspendFrom: string | null
  /** The day the customer chose to close the account. */
  closingOn: string | null
  pausedFrom: string | null
  pausedUntil: string | null
}

/** limited: office work stops, selling goes on. stopped and paused: also no new orders; open ones are finished. */
export type AccountLevel = 'full' | 'limited' | 'paused' | 'stopped'
export type AccountReason =
  'ok' | 'trial' | 'trial_ended' | 'payment_late' | 'paused' | 'suspended' | 'licence_old'
export type WarningCode =
  | 'trial_ends'
  | 'limited_soon'
  | 'selling_stops'
  | 'suspension'
  | 'pause_starts'
  | 'payment_due'
  | 'licence_old'
export interface Warning {
  code: WarningCode
  /** The first day the change applies. */
  on: string
}
export interface Standing {
  level: AccountLevel
  reason: AccountReason
  warnings: Warning[]
}

export function standingOn(facts: AccountFacts, today: string): Standing {
  const warnings: Warning[] = []
  const stand = (level: AccountLevel, reason: AccountReason): Standing => ({ level, reason, warnings })

  // Whichever comes first: the seller's announced stop, or the day the customer leaves.
  const stopFrom = [facts.suspendFrom, facts.closingOn].filter((day): day is string => !!day).sort()[0]
  if (stopFrom) {
    if (today >= stopFrom) return stand('stopped', 'suspended')
    warnings.push({ code: 'suspension', on: stopFrom })
  }
  if (facts.pausedFrom && facts.pausedUntil) {
    if (today >= facts.pausedFrom && today <= facts.pausedUntil) return stand('paused', 'paused')
    if (today < facts.pausedFrom) warnings.push({ code: 'pause_starts', on: facts.pausedFrom })
  }
  if (facts.status === 'trial' && facts.trialEndsOn) {
    const limitedOn = addDays(facts.trialEndsOn, DAYS.trialGrace + 1)
    const stopsOn = addDays(limitedOn, DAYS.trialLimited)
    if (today <= facts.trialEndsOn) {
      if (today >= addDays(facts.trialEndsOn, -DAYS.trialNotice)) {
        warnings.push({ code: 'trial_ends', on: addDays(facts.trialEndsOn, 1) })
      }
      return stand('full', 'trial')
    }
    if (today < limitedOn) {
      warnings.push({ code: 'limited_soon', on: limitedOn })
      return stand('full', 'trial_ended')
    }
    if (today < stopsOn) {
      warnings.push({ code: 'selling_stops', on: stopsOn })
      return stand('limited', 'trial_ended')
    }
    return stand('stopped', 'trial_ended')
  }
  if (facts.unpaidSince) {
    const limitedOn = addDays(facts.unpaidSince, DAYS.lateGrace + 1)
    if (today >= limitedOn) return stand('limited', 'payment_late')
    if (today > facts.unpaidSince) {
      warnings.push({ code: 'limited_soon', on: limitedOn })
      return stand('full', 'payment_late')
    }
    // An invoice that has just been written needs no banner yet.
    if (today >= addDays(facts.unpaidSince, -DAYS.paymentNotice)) {
      warnings.push({ code: 'payment_due', on: facts.unpaidSince })
    }
  }
  return stand('full', 'ok')
}

/** Office work that waits until the account is in order. Booking, food safety and clocking in stay: service needs them. */
const LIMITED_PATHS = [
  '/ledger',
  '/purchasing',
  '/stock',
  '/people/rota',
  '/people/staff',
  '/people/templates',
  '/people/payrolls',
  '/people/payroll-settings',
  '/people/advances',
  '/people/adjustments',
  '/guests/campaigns',
  '/guests/import',
  '/identity/branches',
]

/** What opens a new order. Adding to one that is open, serving and paying stay possible. */
const OPENS_ORDER = ['POST /ordering/orders', 'POST /guest/orders', 'POST /guest/shop/:branchId/start']

export const opensOrder = (operation: { method: string; path: string }): boolean =>
  OPENS_ORDER.includes(`${operation.method} ${operation.path}`)

export type Refusal = 'account_limited' | 'selling_stopped'

export function refusalFor(level: AccountLevel, operation: { method: string; path: string }): Refusal | null {
  if (level === 'full' || operation.method === 'GET') return null
  if (level !== 'limited' && opensOrder(operation)) return 'selling_stopped'
  const office = LIMITED_PATHS.some(
    (start) => operation.path === start || operation.path.startsWith(`${start}/`),
  )
  return office ? 'account_limited' : null
}
