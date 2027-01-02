import type { SellableGroup, SellableItem, SellableOption } from '@mubinflow/contracts'
import { activeGroups, type Fils, roundDiv } from '@mubinflow/core'

export interface ChosenOption {
  optionId: string
  qty: number
  onSide?: boolean | undefined
}

export interface LineRequest {
  menuItemId: string
  /** Thousandths: 1000 is one portion. Grams x 1000 when sold by weight. */
  qty: number
  options: readonly ChosenOption[]
  /** For set menus: what was picked in each step, with its own options. */
  choices?: readonly { stepId: string; menuItemId: string; options: readonly ChosenOption[] }[] | undefined
  /** Only for open-price items. */
  openPriceFils?: Fils | undefined
}

export type Problem =
  | 'not_sold_here'
  | 'sold_out'
  | 'option_unknown'
  | 'option_sold_out'
  | 'too_few_options'
  | 'too_many_options'
  | 'combo_incomplete'
  | 'price_needed'
  | 'minimum_portions'
  | 'whole_portions_only'

export class SelectionError extends Error {
  readonly problem: Problem
  /** Names what is wrong, for the person. */
  readonly about: string
  /** For a dish that ran short: its Arabic name and how many are left. */
  readonly short: { aboutAr: string | null; left: number } | undefined
  constructor(problem: Problem, about: string, short?: { aboutAr: string | null; left: number }) {
    super(`${problem}: ${about}`)
    this.problem = problem
    this.about = about
    this.short = short
  }
}

/**
 * Chosen options checked against the item's groups, and against what the chosen options ask in turn. Sizes nobody
 * picked fall back to their default.
 */
export function checkOptions(
  groups: readonly SellableGroup[],
  chosen: readonly ChosenOption[],
): { group: SellableGroup; option: SellableOption; qty: number; onSide: boolean }[] {
  const pickFrom = (group: SellableGroup) => {
    let picked = group.options.flatMap((option) => {
      const qty = chosen.filter((c) => c.optionId === option.id).reduce((s, c) => s + c.qty, 0)
      const onSide =
        (group.kind === 'extra' || group.kind === 'choice') &&
        chosen.some((c) => c.optionId === option.id && c.onSide)
      return qty > 0 ? [{ group, option, qty, onSide }] : []
    })
    if (picked.length === 0 && group.min > 0) {
      picked = group.options
        .filter((o) => o.isDefault && !o.soldOut)
        .slice(0, group.max)
        .map((option) => ({ group, option, qty: 1, onSide: false }))
    }
    const count = picked.reduce((s, p) => s + p.qty, 0)
    if (count < group.min) throw new SelectionError('too_few_options', group.name)
    if (count > group.max) throw new SelectionError('too_many_options', group.name)
    for (const p of picked) {
      if (p.option.soldOut) throw new SelectionError('option_sold_out', p.option.name)
      if (p.qty > p.option.maxQty) throw new SelectionError('too_many_options', p.option.name)
    }
    return picked
  }
  const own = groups.map(pickFrom)
  const active = activeGroups(groups, new Set(own.flat().map((p) => p.option.id)))
  const known = new Set(active.flatMap((g) => g.options.map((o) => o.id)))
  for (const c of chosen) if (!known.has(c.optionId)) throw new SelectionError('option_unknown', c.optionId)
  const inner = active.filter((g) => !groups.some((top) => top.id === g.id))
  return [...own.flat(), ...inner.flatMap(pickFrom)]
}

/** Line amount: price of one, with options, times quantity. Weight prices are per kilogram. */
export function lineAmount(
  item: Pick<SellableItem, 'soldBy'>,
  unitFils: Fils,
  optionsFils: Fils,
  qty: number,
): Fils {
  const per = item.soldBy === 'weight' ? 1_000_000n : 1_000n
  const base = Number(roundDiv(BigInt(unitFils) * BigInt(qty), per))
  // Options such as "cleaned and cut" are charged once per line when sold by weight.
  return (
    base +
    (item.soldBy === 'weight' ? optionsFils : Number(roundDiv(BigInt(optionsFils) * BigInt(qty), 1_000n)))
  )
}

/** Allergens after the chosen options added and removed theirs. Removing never hides what another option adds. */
export function allergensWith(
  item: Pick<SellableItem, 'allergens'>,
  options: readonly Pick<SellableOption, 'addsAllergens' | 'removesAllergens'>[],
): SellableItem['allergens'] {
  const removed = new Set(options.flatMap((o) => o.removesAllergens))
  const added = options.flatMap((o) => o.addsAllergens)
  return [...new Set([...item.allergens.filter((a) => !removed.has(a)), ...added])]
}
