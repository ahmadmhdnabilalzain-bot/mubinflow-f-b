import type { Allergen, GuestItem, GuestLineInput } from '@mubinflow/contracts'
import { activeGroups, settleChoices } from '@mubinflow/core'
import { withSpice } from './spice.ts'

/** The chosen option ids of each group. One taken twice is in the list twice. */
export type Picked = Record<string, string[]>
/** A dish chosen in a step of a set menu, with that dish's own choices. */
export interface StepDish {
  itemId: string
  picked: Picked
}
export type Steps = Record<string, StepDish[]>

export const times = (list: readonly string[], id: string) => list.filter((x) => x === id).length

/** The usual choice is made already, so most dishes are one tap. */
export const defaults = (item: GuestItem): Picked => {
  const chosen = new Set(settleChoices(item.groups, null, []).map((c) => c.optionId))
  return Object.fromEntries(
    activeGroups(item.groups, chosen).map((g) => [
      g.id,
      g.options.filter((o) => chosen.has(o.id)).map((o) => o.id),
    ]),
  )
}

export const asked = (item: GuestItem, picked: Picked) =>
  activeGroups(item.groups, new Set(Object.values(picked).flat()))

export const complete = (item: GuestItem, picked: Picked) =>
  asked(item, picked).every((g) => (picked[g.id]?.length ?? 0) >= g.min)

/** Only what is still asked: an answer to a question that went away is not sent. */
export const optionsOf = (item: GuestItem | undefined, picked: Picked) =>
  (item ? asked(item, picked) : []).flatMap((g) => {
    const list = picked[g.id] ?? []
    return [...new Set(list)].map((optionId) => ({ optionId, qty: times(list, optionId) }))
  })

/** The answers of a line in the basket, to change them. */
export function pickedFrom(item: GuestItem, options: GuestLineInput['options']): Picked {
  const taken = (options ?? []).flatMap((o) => Array<string>(o.qty ?? 1).fill(o.optionId))
  const picked: Picked = {}
  // A chosen option can ask a further question, so its group joins only once that option is known.
  for (const group of activeGroups(item.groups, new Set(taken))) {
    picked[group.id] = taken.filter((id) => group.options.some((o) => o.id === id))
  }
  return picked
}

/** The fewest of a dish one order takes. */
export const least = (item: GuestItem) => (item.soldBy === 'portion' ? (item.minQty ?? 1) : 1)

/** Whether a plus beside the dish makes sense at all: not sold out, not weighed, priced on the day or not served now. */
export const orderable = (item: GuestItem) => !item.soldOut && !item.askStaff && item.priced !== false

/**
 * What goes into the basket at a tap of the plus. Null when the dish's own sheet has to open first: there is something
 * to choose, such as a size, even one with a usual answer, or the guest has to read a warning before it goes in.
 * Extras and things left off are not a choice that has to be made.
 */
export function quickLine(item: GuestItem, allergies: readonly Allergen[]): GuestLineInput | null {
  const picked = withSpice(item, defaults(item))
  const toChoose = asked(item, picked).some((g) => g.min > 0)
  const warned =
    item.needsId ||
    (item.substituteAllergens?.length ?? 0) > 0 ||
    allergies.some((a) => item.allergens.includes(a))
  // A set menu is put together by the guest.
  if (warned || toChoose || item.comboSteps.length > 0) return null
  return { menuItemId: item.id, qty: least(item) * 1000, options: optionsOf(item, picked) }
}
