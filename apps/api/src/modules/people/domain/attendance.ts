import type { PunchKind } from '@mubinflow/contracts'
import { minuteOfDay } from './time.ts'

/** A punch that still counts: not cancelled by a correction. */
export interface CountedPunch {
  kind: PunchKind
  at: string
  /** Where it was recorded. */
  branchId?: string
}

export interface DayWork {
  /** Stretches of work in minutes of the day, breaks taken out. */
  segments: [number, number][]
  workedMinutes: number
  /** The worked minutes by the branch each stretch began in: one day may be split between two. */
  byBranch: Record<string, number>
  breakMinutes: number
  /** Minute of the day of the first clock in. */
  firstIn: number | null
  /** What the person is doing after the last punch. */
  status: 'out' | 'in' | 'break'
  /** Clocked in and never out, or out without in. */
  incomplete: boolean
}

/**
 * Turns one day's punches into worked time. Punches are in time order. A day still open counts up to `now`
 * when `now` is given, and not at all otherwise.
 */
export function workOfDay(day: string, punches: readonly CountedPunch[], now?: Date): DayWork {
  const segments: [number, number][] = []
  let breakMinutes = 0
  let openedAt: number | null = null
  let breakAt: number | null = null
  let firstIn: number | null = null
  let incomplete = false
  let openedIn = ''
  const byBranch: Record<string, number> = {}
  const close = (from: number, to: number) => {
    segments.push([from, to])
    if (openedIn) byBranch[openedIn] = (byBranch[openedIn] ?? 0) + to - from
  }
  for (const punch of punches) {
    const at = minuteOfDay(day, punch.at)
    if (punch.kind === 'in') {
      if (openedAt !== null || breakAt !== null) incomplete = true
      openedAt = at
      openedIn = punch.branchId ?? ''
      breakAt = null
      firstIn ??= at
    } else if (punch.kind === 'break_start') {
      if (openedAt === null) incomplete = true
      else close(openedAt, at)
      openedAt = null
      breakAt = at
    } else if (punch.kind === 'break_end') {
      if (breakAt === null) incomplete = true
      else breakMinutes += at - breakAt
      breakAt = null
      openedAt = at
      openedIn = punch.branchId ?? ''
    } else {
      if (openedAt !== null) close(openedAt, at)
      else if (breakAt !== null) breakMinutes += at - breakAt
      else incomplete = true
      openedAt = null
      breakAt = null
    }
  }
  const status = openedAt !== null ? 'in' : breakAt !== null ? 'break' : 'out'
  if (status !== 'out') {
    if (now) {
      const until = minuteOfDay(day, now)
      if (openedAt !== null && until > openedAt) close(openedAt, until)
      if (breakAt !== null) breakMinutes += Math.max(0, until - breakAt)
    } else incomplete = true
  }
  return {
    segments,
    workedMinutes: segments.reduce((sum, [from, to]) => sum + to - from, 0),
    byBranch,
    breakMinutes,
    firstIn,
    status,
    incomplete,
  }
}

const NEXT: Record<DayWork['status'], PunchKind[]> = {
  out: ['in'],
  in: ['break_start', 'out'],
  break: ['break_end', 'out'],
}
export const allowedNext = (status: DayWork['status']): PunchKind[] => NEXT[status]

/** Metres between two points on the earth. */
export function distanceMetres(a: [number, number], b: [number, number]): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b[0] - a[0])
  const dLon = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)))
}
