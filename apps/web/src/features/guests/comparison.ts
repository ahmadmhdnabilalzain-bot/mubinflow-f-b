import type { Campaign } from '@mubinflow/contracts'

type Comparison = NonNullable<Campaign['comparison']>

/** Below this many people in a group, a difference may well be chance. */
const SMALL_GROUP = 30

/**
 * What the message seems to have brought: what those written to spent per head, less what those held back spent per
 * head, times those written to. Below zero it is said as "nothing more".
 */
export function broughtBack(c: Comparison) {
  const each = c.written ? c.writtenSpendFils / c.written : 0
  const heldEach = c.held ? c.heldSpendFils / c.held : 0
  return {
    eachFils: Math.round(each),
    heldEachFils: Math.round(heldEach),
    extraFils: Math.max(0, Math.round((each - heldEach) * c.written)),
    small: Math.min(c.written, c.held) < SMALL_GROUP,
  }
}
