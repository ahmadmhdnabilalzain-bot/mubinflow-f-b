import { allocate } from '@mubinflow/core'

export interface QuoteAmount {
  lineId: string
  fils: number
}

export const quoteTotal = (lines: readonly { unitFils: number; qty: number }[]): number =>
  lines.reduce((sum, l) => sum + l.unitFils * l.qty, 0)

/** What of each quoted line no invoice carries yet. */
export function notYetInvoiced(
  quoted: readonly QuoteAmount[],
  invoiced: readonly (readonly QuoteAmount[])[],
): QuoteAmount[] {
  const taken = new Map<string, number>()
  for (const part of invoiced) for (const s of part) taken.set(s.lineId, (taken.get(s.lineId) ?? 0) + s.fils)
  return quoted.map((q) => ({ lineId: q.lineId, fils: Math.max(0, q.fils - (taken.get(q.lineId) ?? 0)) }))
}

/**
 * The lines of one part invoice: the money received, spread over what is still to be invoiced in proportion. Taking
 * all that is left gives every line exactly its rest, so the parts together are the quote to the fils.
 */
export function partOf(remaining: readonly QuoteAmount[], amountFils: number): QuoteAmount[] {
  const open = remaining.filter((r) => r.fils > 0)
  const total = open.reduce((sum, r) => sum + r.fils, 0)
  if (!Number.isInteger(amountFils) || amountFils <= 0 || amountFils > total) {
    throw new RangeError('The amount is more than is left, or nothing')
  }
  const shares = allocate(
    amountFils,
    open.map((r) => r.fils),
  )
  return open.map((r, i) => ({ lineId: r.lineId, fils: shares[i] as number })).filter((s) => s.fils > 0)
}

/** The first payment that confirms an event, in whole fils. */
export const depositDue = (totalFils: number, depositBp: number): number =>
  Math.round((totalFils * depositBp) / 10_000)

/** What an invoice still carries of each quoted line after credit notes took some of it back. */
export function standing(
  shares: readonly QuoteAmount[],
  totalFils: number,
  creditedFils: number,
): QuoteAmount[] {
  const left = totalFils - creditedFils
  if (left <= 0) return []
  return creditedFils <= 0 ? [...shares] : partOf(shares, left)
}
