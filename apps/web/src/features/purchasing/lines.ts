import { parseQty } from '@/features/stock/units'

/** "12.50" dirhams in fils. Null when not an amount. */
export function parseMoney(text: string): number | null {
  const milli = parseQty(text, 100_000)
  return milli === null ? null : Math.round(milli / 1_000)
}
/** A number of packs, in thousandths. */
export const parsePacks = (text: string) => parseQty(text, 1_000)
export const packsText = (packs: number) => String(packs / 1_000)
