import { applyRate, type BasisPoints, type Fils } from './money.ts'

/**
 * VAT a business declares on a purchase that came without any. What may not be claimed back is already inside the
 * cost of each line, above its price.
 */
export function reverseCharged(
  lines: readonly { netFils: Fils; costFils?: Fils | undefined }[],
  rateBp: BasisPoints,
): { vatFils: Fils; recoverableFils: Fils } {
  const vatFils = lines.reduce((s, l) => s + applyRate(l.netFils, rateBp), 0)
  const kept = lines.reduce((s, l) => s + (l.costFils ?? l.netFils) - l.netFils, 0)
  return { vatFils, recoverableFils: vatFils - kept }
}
