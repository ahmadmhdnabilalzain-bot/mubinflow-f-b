import type { GuestItem } from '@mubinflow/contracts'
import { allGroups, spiceChoice } from '@mubinflow/core'

/** "My spice level": kept on this phone only, as the place of the choice taken, mildest first. */
const KEY = 'mf.guest.spice'

const level = (): number | null => {
  try {
    const kept = localStorage.getItem(KEY)
    return kept === null ? null : Number(kept)
  } catch {
    return null
  }
}

const spiceGroups = (item: GuestItem) => allGroups(item.groups).filter((g) => g.spice)

export const hasUsualSpice = (item: GuestItem) => level() !== null && spiceGroups(item).length > 0

/** The choices already made on a dish, with the guest's own heat in place of the menu's usual answer. */
export function withSpice(item: GuestItem, picked: Record<string, string[]>): Record<string, string[]> {
  const mine = level()
  if (mine === null) return picked
  const out = { ...picked }
  for (const group of spiceGroups(item)) {
    const choice = spiceChoice(group.options, mine)
    if (choice) out[group.id] = [choice.id]
  }
  return out
}

/** Noted when a dish goes into the basket: what they took is what they like. */
export function rememberSpice(item: GuestItem, picked: Record<string, string[]>): void {
  for (const group of spiceGroups(item)) {
    const at = group.options.findIndex((o) => picked[group.id]?.includes(o.id))
    if (at < 0) continue
    try {
      localStorage.setItem(KEY, String(at))
    } catch {
      // Refused storage: they tap it again next time.
    }
  }
}
