/** The totals printed on a supplier's bill. Null where the bill does not say. */
export interface PrintedTotals {
  netFils: number | null
  vatFils: number | null
  totalFils: number | null
}

/** Where the lines and the totals printed on the bill disagree, beyond a few fils of rounding. Shown, never forced. */
export function totalsGap(
  lines: readonly { netFils: number; vatFils: number }[],
  printed: PrintedTotals,
): { what: 'net' | 'vat' | 'total'; linesFils: number; printedFils: number }[] {
  const net = lines.reduce((s, l) => s + l.netFils, 0)
  const vat = lines.reduce((s, l) => s + l.vatFils, 0)
  const checks = [
    ['net', net, printed.netFils],
    ['vat', vat, printed.vatFils],
    ['total', net + vat, printed.totalFils],
  ] as const
  return checks.flatMap(([what, linesFils, printedFils]) =>
    printedFils !== null && Math.abs(linesFils - printedFils) > 5 ? [{ what, linesFils, printedFils }] : [],
  )
}
