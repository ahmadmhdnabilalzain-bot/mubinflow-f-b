/** What a conversation needs, worked out from times. Nothing here is a counter that two servers could disagree on. */
export interface ThreadTimes {
  /** The latest thing that came from the guest: a message or a call. */
  lastIncomingAt: string | null
  /** The latest thing we did towards the guest: a message or an answered call. */
  lastOutgoingAt: string | null
  doneAt: string | null
  snoozedUntil: string | null
  snoozedAt: string | null
}

const after = (a: string | null, b: string | null) =>
  a !== null && (b === null || Date.parse(a) > Date.parse(b))

/** Finished, until the guest writes or calls again. */
export const isDone = (t: ThreadTimes) => t.doneAt !== null && !after(t.lastIncomingAt, t.doneAt)

/** Put off until later. Something new from the guest brings it back at once. */
export const isSnoozed = (t: ThreadTimes, now: Date) =>
  t.snoozedUntil !== null &&
  Date.parse(t.snoozedUntil) > now.getTime() &&
  !after(t.lastIncomingAt, t.snoozedAt)

/** A missed call is a to-do until somebody writes, calls back or marks it done. */
export const hasMissedCall = (lastMissedAt: string | null, t: ThreadTimes) =>
  lastMissedAt !== null && after(lastMissedAt, t.lastOutgoingAt) && after(lastMissedAt, t.doneAt)
