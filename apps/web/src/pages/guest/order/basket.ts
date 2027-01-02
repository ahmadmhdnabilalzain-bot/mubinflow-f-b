import type { Chosen } from './cart.ts'

/** The plus and minus beside a dish work on the line of it that was put in last. */

const MOST = 20_000

const last = (cart: readonly Chosen[], itemId: string) => cart.findLast((l) => l.input.menuItemId === itemId)

export const inBasket = (cart: readonly Chosen[], itemId: string) =>
  cart.reduce((sum, l) => sum + (l.input.menuItemId === itemId ? l.input.qty : 0), 0) / 1000

export function oneMore(cart: readonly Chosen[], itemId: string): Chosen[] {
  const line = last(cart, itemId)
  return cart.map((l) =>
    l === line ? { ...l, input: { ...l.input, qty: Math.min(MOST, l.input.qty + 1000) } } : l,
  )
}

/** Below the fewest a dish is ordered in, the line goes. */
export function oneLess(cart: readonly Chosen[], itemId: string, least: number): Chosen[] {
  const line = last(cart, itemId)
  return cart.flatMap((l) => {
    if (l !== line) return [l]
    const qty = l.input.qty - 1000
    return qty < least * 1000 ? [] : [{ ...l, input: { ...l.input, qty } }]
  })
}

export const lineOf = last
