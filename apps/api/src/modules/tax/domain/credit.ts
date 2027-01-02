import type { InvoiceLine, InvoiceTotals, SaleLine } from '@mubinflow/contracts'
import { allocate, type FeeProfile, roundDiv, type VatBreakdown, type VatCategory } from '@mubinflow/core'
import { taxDocument } from './totals.ts'

/** What has already been credited of one invoice line. */
export interface Credited {
  qty: number
  grossFils: number
  discountFils: number
  amountFils: number
  netFils: number
  vatFils: number
}

export interface CreditPlan {
  lines: InvoiceLine[]
  totals: InvoiceTotals
  vatBreakdown: VatBreakdown[]
  /** Nothing of the invoice is left after this note. */
  full: boolean
}

export class CreditError extends Error {
  readonly code: 'nothing_left' | 'too_much' | 'unknown_line'
  constructor(code: CreditError['code']) {
    super(code)
    this.code = code
  }
}

const NOTHING: Credited = { qty: 0, grossFils: 0, discountFils: 0, amountFils: 0, netFils: 0, vatFils: 0 }

const share = (amount: number, part: number, whole: number) =>
  Number(roundDiv(BigInt(amount) * BigInt(part), BigInt(whole)))

/**
 * Works out a credit note. The tax of everything credited so far is calculated the same way as the invoice,
 * and this note is the difference to what earlier notes already reversed. So many small notes can never add up
 * to a fils more than the invoice, and crediting the rest always reaches exactly zero.
 */
export function planCredit(input: {
  invoiceLines: readonly InvoiceLine[]
  invoiceTotals: InvoiceTotals
  invoiceVat: readonly VatBreakdown[]
  profile: FeeProfile
  credited: ReadonlyMap<string, Credited>
  previous: readonly { totals: InvoiceTotals; vatBreakdown: readonly VatBreakdown[] }[]
  wanted: readonly { lineId: string; qty?: number | null | undefined }[] | null
}): CreditPlan {
  const { invoiceLines, credited, previous } = input
  const done = (lineId: string) => credited.get(lineId) ?? NOTHING
  const left = (l: InvoiceLine) => l.qty - done(l.lineId).qty

  const wanted =
    input.wanted ?? invoiceLines.filter((l) => left(l) > 0).map((l) => ({ lineId: l.lineId, qty: undefined }))
  if (wanted.length === 0) throw new CreditError('nothing_left')

  const parts = new Map<string, Omit<Credited, 'netFils' | 'vatFils'>>()
  for (const want of wanted) {
    const line = invoiceLines.find((l) => l.lineId === want.lineId)
    if (!line) throw new CreditError('unknown_line')
    const remaining = left(line)
    if (remaining <= 0) throw new CreditError('nothing_left')
    const qty = (parts.get(line.lineId)?.qty ?? 0) + (want.qty ?? remaining)
    if (qty > remaining) throw new CreditError('too_much')
    const before = done(line.lineId)
    const take = (total: number, already: number) =>
      qty === remaining ? total - already : Math.min(share(total, qty, line.qty), total - already)
    parts.set(line.lineId, {
      qty,
      grossFils: take(line.grossFils, before.grossFils),
      discountFils: take(line.discountFils, before.discountFils),
      amountFils: take(line.amountFils, before.amountFils),
    })
  }

  const full = invoiceLines.every((l) => (parts.get(l.lineId)?.qty ?? 0) === left(l))
  // Whether anything that cost money stays uncredited. A free dish left over does not.
  const paidFor = invoiceLines.some(
    (l) => l.amountFils - done(l.lineId).amountFils - (parts.get(l.lineId)?.amountFils ?? 0) !== 0,
  )

  // Everything credited after this note, taxed like the invoice.
  const cumulative: SaleLine[] = invoiceLines.flatMap((line) => {
    const now = parts.get(line.lineId)
    const before = done(line.lineId)
    const amountFils = before.amountFils + (now?.amountFils ?? 0)
    if (!now && before.qty === 0) return []
    const { netFils: _n, vatFils: _v, ...sale } = line
    return [{ ...sale, amountFils }]
  })
  const whole = full ? null : taxDocument(cumulative, input.profile)
  const target = whole ? whole.totals : input.invoiceTotals
  const targetVat = whole ? whole.vatBreakdown : [...input.invoiceVat]

  const sum = (pick: (t: InvoiceTotals) => number) => previous.reduce((s, p) => s + pick(p.totals), 0)
  const rest = (pick: (t: InvoiceTotals) => number) => pick(target) - sum(pick)
  const totals: InvoiceTotals = {
    netFils: rest((t) => t.netFils),
    discountFils: [...parts.values()].reduce((s, p) => s + p.discountFils, 0),
    serviceChargeFils: rest((t) => t.serviceChargeFils),
    municipalityFeeFils: rest((t) => t.municipalityFeeFils),
    vatFils: rest((t) => t.vatFils),
    // Cash rounding is given back only with the last part that cost anything.
    roundingFils: paidFor ? 0 : input.invoiceTotals.roundingFils - sum((t) => t.roundingFils),
    totalFils: 0,
  }
  totals.totalFils =
    totals.netFils +
    totals.serviceChargeFils +
    totals.municipalityFeeFils +
    totals.vatFils +
    totals.roundingFils

  const vatBreakdown: VatBreakdown[] = targetVat
    .map((row) => {
      const before = previous.flatMap((p) => p.vatBreakdown.filter((b) => b.category === row.category))
      return {
        category: row.category as VatCategory,
        rateBp: row.rateBp,
        taxableFils: row.taxableFils - before.reduce((s, b) => s + b.taxableFils, 0),
        vatFils: row.vatFils - before.reduce((s, b) => s + b.vatFils, 0),
      }
    })
    .filter((row) => row.taxableFils !== 0 || row.vatFils !== 0)

  // The item net and VAT of this note, spread over its lines so that they add up exactly.
  const noteLines = invoiceLines.filter((l) => parts.has(l.lineId))
  const itemVatAll = whole
    ? whole.lines.reduce((s, l) => s + l.vatFils, 0)
    : invoiceLines.reduce((s, l) => s + l.vatFils, 0)
  const itemVat = itemVatAll - [...credited.values()].reduce((s, c) => s + c.vatFils, 0)
  const weight = (l: InvoiceLine) => Math.abs(parts.get(l.lineId)?.amountFils ?? 0)
  const nets = allocate(totals.netFils, noteLines.map(weight))
  const vats = allocate(
    itemVat,
    noteLines.map((l) => (l.vatCategory === 'S' ? weight(l) : 0)),
  )
  const lines = noteLines.map((line, i) => ({
    ...line,
    ...(parts.get(line.lineId) as Omit<Credited, 'netFils' | 'vatFils'>),
    netFils: nets[i] ?? 0,
    vatFils: vats[i] ?? 0,
  }))
  return { lines, totals, vatBreakdown, full }
}
