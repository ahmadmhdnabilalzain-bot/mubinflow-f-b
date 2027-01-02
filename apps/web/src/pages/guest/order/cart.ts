import type { GuestItem, GuestLineInput, GuestMenu } from '@mubinflow/contracts'
import { allGroups, newId } from '@mubinflow/core'

/** What the guest has chosen and not sent yet. Kept over a reload, gone when the tab closes. */
export interface Chosen {
  key: string
  input: GuestLineInput
}

/**
 * The basket without what the venue says it has already: sent, with the answer lost on the way. What is left of
 * a line is a new line, so that reading the same news again changes nothing. Null when nothing had arrived.
 */
export function notArrived(
  cart: readonly Chosen[],
  taken: readonly { key: string; qty: number }[],
): Chosen[] | null {
  const have = new Map(taken.map((t) => [t.key, t.qty]))
  if (!cart.some((l) => have.has(l.key))) return null
  return cart.flatMap((line) => {
    const got = have.get(line.key)
    if (got === undefined) return [line]
    const left = line.input.qty - got
    return left > 0 ? [{ key: newId(), input: { ...line.input, qty: left } }] : []
  })
}

/** The price of one, as the menu adds it up. The server works it out again and says so if it differs. */
export function unitPrice(menu: GuestMenu, input: GuestLineInput): number {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  const optionsOf = (item: GuestItem | undefined, picked: GuestLineInput['options']) =>
    (picked ?? []).reduce((sum, p) => {
      const option = allGroups(item?.groups ?? [])
        .flatMap((g) => g.options)
        .find((o) => o.id === p.optionId)
      return sum + (option?.priceFils ?? 0) * (p.qty ?? 1)
    }, 0)
  const item = items.get(input.menuItemId)
  const parts = (input.choices ?? []).reduce((sum, choice) => {
    const step = item?.comboSteps.find((s) => s.id === choice.stepId)
    const surcharge = step?.choices.find((c) => c.itemId === choice.menuItemId)?.surchargeFils ?? 0
    return sum + surcharge + optionsOf(items.get(choice.menuItemId), choice.options)
  }, 0)
  return (item?.priceFils ?? 0) + optionsOf(item, input.options) + parts
}

export const lineTotal = (menu: GuestMenu, line: Chosen) =>
  Math.round((unitPrice(menu, line.input) * line.input.qty) / 1000)

export const cartTotal = (menu: GuestMenu, cart: readonly Chosen[]) =>
  cart.reduce((sum, line) => sum + lineTotal(menu, line), 0)

/** The basket as the tax on it is worked out: one amount per dish, with how that dish is taxed. */
export const cartLines = (menu: GuestMenu, cart: readonly Chosen[]) =>
  cart.map((line) => ({
    amountFils: lineTotal(menu, line),
    noVat: menu.items.find((i) => i.id === line.input.menuItemId)?.noVat ?? false,
  }))

/** The basket with the carrier bag put in or taken out, as the guest ticked. Never put in by itself. */
export function withBag(cart: readonly Chosen[], bagItemId: string, wanted: boolean): Chosen[] {
  const rest = cart.filter((l) => l.input.menuItemId !== bagItemId)
  if (!wanted) return rest
  if (rest.length < cart.length) return [...cart]
  return [...rest, { key: newId(), input: { menuItemId: bagItemId, qty: 1000 } }]
}
