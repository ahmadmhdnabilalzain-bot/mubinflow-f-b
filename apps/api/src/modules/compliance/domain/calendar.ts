import type { ItemState } from '@mubinflow/contracts'
import { addDays, daysBetween, UAE_OFFSET_MINUTES } from '@mubinflow/core'
import { REMINDER_DAYS } from '@mubinflow/uae-rules'

/** Where a licence stands on a day. record: its latest certificate or confirmation, if any. */
export function itemState(
  record: { expiresOn: string | null } | undefined,
  leadDays: number,
  today: string,
): { state: ItemState; daysLeft: number | null } {
  if (!record) return { state: 'missing', daysLeft: null }
  if (!record.expiresOn) return { state: 'valid', daysLeft: null }
  const daysLeft = daysBetween(today, record.expiresOn)
  // Valid up to and including the expiry date.
  const state = daysLeft < 0 ? 'expired' : daysLeft <= leadDays ? 'due_soon' : 'valid'
  return { state, daysLeft }
}

/** The reminder a certificate has reached: each is sent once. Undefined while it is more than 90 days away. */
export function reminderFor(
  daysLeft: number,
): { step: number | 'expired'; severity: 'info' | 'warning' | 'critical' } | undefined {
  if (daysLeft < 0) return { step: 'expired', severity: 'critical' }
  const step = [...REMINDER_DAYS].sort((a, b) => a - b).find((d) => daysLeft <= d)
  if (step === undefined) return undefined
  return { step, severity: step > 30 ? 'info' : step > 7 ? 'warning' : 'critical' }
}

export interface PlanTimes {
  times: readonly string[]
  /** 0 is Sunday. Empty means every day. */
  days: readonly number[]
  startsAt: string
  endsAt: string | null
}

/**
 * The moment of a time on a business day. Before the closing hour it is after midnight,
 * so 01:00 on Friday's business day is early on Saturday.
 */
export function slotAt(businessDay: string, time: string, closingHour: number): string {
  const date = Number(time.slice(0, 2)) < closingHour ? addDays(businessDay, 1) : businessDay
  const utc = Date.parse(`${date}T${time}:00Z`) - UAE_OFFSET_MINUTES * 60_000
  return new Date(utc).toISOString()
}

/** The scheduled moments of a plan on one business day, only those while the plan was in force. */
export function slotsOn(plan: PlanTimes, businessDay: string, closingHour: number): string[] {
  const weekday = new Date(`${businessDay}T00:00:00Z`).getUTCDay()
  if (plan.days.length > 0 && !plan.days.includes(weekday)) return []
  return plan.times
    .map((time) => slotAt(businessDay, time, closingHour))
    .filter((at) => at >= plan.startsAt && (!plan.endsAt || at < plan.endsAt))
}

export type SlotStatus = 'later' | 'due' | 'missed'

/** A check can be answered from an hour before its time until the grace period ends. */
export function slotStatus(dueAt: string, now: Date, graceMinutes: number): SlotStatus {
  const minutes = (now.getTime() - Date.parse(dueAt)) / 60_000
  return minutes < -60 ? 'later' : minutes > graceMinutes ? 'missed' : 'due'
}
