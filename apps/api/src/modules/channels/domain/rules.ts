import type { AppOrderProblem, AppPricing, AppRules, DriverDocument } from '@mubinflow/contracts'
import { applyRate, type Fils } from '@mubinflow/core'
import { inMiddayBan, RIDER_PERMIT_FROM } from '@mubinflow/uae-rules'

/** What something costs on an app: the usual price with the app's mark-up, rounded up to its step. */
export function appPrice(baseFils: Fils, pricing: AppPricing): Fils {
  if (baseFils === 0) return 0
  const raw = baseFils + applyRate(baseFils, pricing.markupBp)
  return Math.ceil(raw / pricing.roundToFils) * pricing.roundToFils
}

/** How an order number is compared: as people type it from a tablet. */
export const orderCode = (text: string): string => text.replace(/[\s#]/g, '').toUpperCase()

export interface Arrival {
  totalFils: Fils
  note: string | null
  problems: readonly AppOrderProblem[]
}

/** Whether an order may go to the kitchen without a person reading it. */
export function mayAutoAccept(
  rules: AppRules,
  order: Arrival,
  now: { cooking: number; storeOpen: boolean },
): boolean {
  return (
    rules.autoAccept &&
    now.storeOpen &&
    order.problems.every((p) => p === 'price_differs' && !rules.autoHoldPrices) &&
    order.totalFils <= rules.autoMaxFils &&
    now.cooking < rules.autoMaxCooking &&
    !(rules.autoHoldNotes && order.note)
  )
}

const DAY = 86_400_000
/** How many days ahead a paper that runs out is worth saying. */
export const DOCUMENT_NOTICE_DAYS = 30

export function documentState(
  expires: Partial<Record<DriverDocument, string | null | undefined>>,
  today: string,
): { expired: DriverDocument[]; expiringSoon: DriverDocument[] } {
  const expired: DriverDocument[] = []
  const expiringSoon: DriverDocument[] = []
  for (const [document, day] of Object.entries(expires) as [DriverDocument, string | null][]) {
    if (!day) continue
    const left = (Date.parse(day) - Date.parse(today)) / DAY
    if (left < 0) expired.push(document)
    else if (left <= DOCUMENT_NOTICE_DAYS) expiringSoon.push(document)
  }
  return { expired, expiringSoon }
}

/**
 * Why a driver may not be sent out today: a licence or vehicle registration that has run out always, and from
 * the day the law asks for it, a rider permit that is missing or has run out.
 */
export function dispatchBlock(
  expires: Partial<Record<DriverDocument, string | null | undefined>>,
  today: string,
  permitNeeded: boolean,
): 'licence' | 'registration' | 'permit_missing' | 'permit_expired' | null {
  const { expired } = documentState(expires, today)
  if (expired.includes('licence')) return 'licence'
  if (expired.includes('registration')) return 'registration'
  if (!permitNeeded || today < RIDER_PERMIT_FROM) return null
  if (!expires.rider_permit) return 'permit_missing'
  return expired.includes('rider_permit') ? 'permit_expired' : null
}

/**
 * Whether the summer midday ban keeps a rider off the road at this moment. Only one who agreed this year, and
 * has not taken it back, may go.
 */
export function middayBlocked(at: Date, consentOn: string | null, applies: boolean): boolean {
  if (!applies || !inMiddayBan(at)) return false
  const year = at.toISOString().slice(0, 4)
  return !consentOn || !consentOn.startsWith(year)
}

/** Pay for trips and hours. Hours are paid to the minute. */
export function payFor(
  trips: number,
  minutes: number,
  rates: { payPerTripFils: number; payPerHourFils: number },
): { tripFils: number; hourFils: number; totalFils: number } {
  const tripFils = trips * rates.payPerTripFils
  const hourFils = Math.round((minutes * rates.payPerHourFils) / 60)
  return { tripFils, hourFils, totalFils: tripFils + hourFils }
}
