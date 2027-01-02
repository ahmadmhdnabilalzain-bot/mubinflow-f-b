import type { WallSeen, WallState } from '@mubinflow/contracts'
import { daysBetween } from '@mubinflow/core'

/** A look is repeated after this many days. A choice of the product, not a figure from the law. */
export const LOOK_AGAIN_DAYS = 30

export function wallState(input: {
  notNeeded: boolean
  expiresOn: string | null
  currentRecordId: string | null
  last: { seen: WallSeen; recordId: string | null; day: string } | null
  today: string
}): WallState {
  const { notNeeded, expiresOn, currentRecordId, last, today } = input
  if (notNeeded) return 'off'
  if (!last) return 'never'
  if (last.seen !== 'ok') return 'problem'
  if (expiresOn && expiresOn < today) return 'expired'
  // A new certificate arrived after the look: the old one may still be the one hanging.
  if (currentRecordId && currentRecordId !== last.recordId) return 'renewed'
  return daysBetween(last.day, today) >= LOOK_AGAIN_DAYS ? 'long_ago' : 'ok'
}

const ORDER: Record<WallState, number> = {
  problem: 0,
  expired: 1,
  renewed: 2,
  never: 3,
  long_ago: 4,
  ok: 5,
  off: 6,
}
export const byWallState = (a: { state: WallState }, b: { state: WallState }) =>
  ORDER[a.state] - ORDER[b.state]
