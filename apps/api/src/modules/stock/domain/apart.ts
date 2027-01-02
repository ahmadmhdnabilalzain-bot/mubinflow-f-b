/*
 * Pork is kept in a room of its own, and so is alcohol where the venue marks one for it (a licence usually asks
 * for a locked store).
 */

export type Keeps = 'any' | 'pork' | 'alcohol'

export interface Stored {
  containsPork: boolean
  category: string
}

/** Why something may not be kept in a room, or null when it may. */
export function roomProblem(
  item: Stored,
  room: Keeps,
  hasAlcoholRoom: boolean,
): 'pork_apart' | 'alcohol_apart' | null {
  if (item.containsPork !== (room === 'pork')) return 'pork_apart'
  // A wine with pork in it does not exist: pork decides first.
  if (item.containsPork) return null
  if (room === 'alcohol' && item.category !== 'alcohol') return 'alcohol_apart'
  if (room !== 'alcohol' && item.category === 'alcohol' && hasAlcoholRoom) return 'alcohol_apart'
  return null
}
