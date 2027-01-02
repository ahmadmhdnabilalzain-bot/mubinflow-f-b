/**
 * Comparing a payout statement of a delivery app with our own orders. Pure rules: `statement.test.ts` is the table an
 * accountant reviews.
 */
import type { AppTerms, DifferenceKind } from '@mubinflow/contracts'
import { applyRate, type Fils, parseAed } from '@mubinflow/core'
import { vatRateOn } from '@mubinflow/uae-rules'
import { orderCode } from './rules.ts'

/** Rounding that is nobody's fault. */
export const TOLERANCE_FILS = 2

export interface RawRow {
  ref: string
  net: string
  gross: string
  commission: string
  commissionVat: string
  promotion: string
  refund: string
  otherFees: string
}

export interface Row {
  ref: string
  netFils: Fils
  /** Null when the file has no such column. */
  grossFils: Fils | null
  commissionFils: Fils
  commissionVatFils: Fils
  promotionFils: Fils
  refundFils: Fils
  otherFeesFils: Fils
}

const amount = (text: string): Fils => (text.trim() ? parseAed(text.replaceAll(',', '')) : 0)
/** Apps write deductions with or without a minus. They are deductions either way. */
const taken = (text: string): Fils => Math.abs(amount(text))

export function readRow(raw: RawRow): Row {
  return {
    ref: orderCode(raw.ref),
    netFils: amount(raw.net),
    grossFils: raw.gross.trim() ? Math.abs(amount(raw.gross)) : null,
    commissionFils: taken(raw.commission),
    commissionVatFils: taken(raw.commissionVat),
    promotionFils: taken(raw.promotion),
    refundFils: taken(raw.refund),
    otherFeesFils: taken(raw.otherFees),
  }
}

/** One of our orders, as far as money goes. */
export interface OurOrder {
  id: string
  ref: string
  code: string
  day: string
  /** The invoice less credit notes: what the app owes before it takes anything. Zero when cancelled. */
  totalFils: Fils
  /** The restaurant's own discount, already off the total. */
  discountFils: Fils
  /** Money cleared and commission booked on earlier statements. */
  settledFils: Fils
  cancelled: boolean
}

export function expectedCommission(
  terms: AppTerms,
  order: Pick<OurOrder, 'totalFils' | 'discountFils'>,
): Fils {
  const base = order.totalFils + (terms.commissionOn === 'full_price' ? order.discountFils : 0)
  return order.totalFils === 0 ? 0 : applyRate(base, terms.commissionBp) + terms.feePerOrderFils
}

export interface Finding {
  kind: DifferenceKind
  ref: string | null
  orderId: string | null
  day: string | null
  expectedFils: Fils
  actualFils: Fils
  /** What the app still owes because of this. */
  claimFils: Fils
}

export interface MatchedLine {
  ref: string
  orderId: string | null
  netFils: Fils
  /** Commission agreed to: this is booked as a cost. What was taken above it stays owed to us. */
  feeFils: Fils
  feeVatFils: Fils
}

export interface Comparison {
  lines: MatchedLine[]
  findings: Finding[]
  /** Orders an earlier statement left open and this one pays. */
  paidUp: string[]
}

/** A row that says again exactly what an earlier one said about a sale: the order is listed twice. */
const sale = (row: Row) => row.netFils > 0 || row.commissionFils > 0
const signature = (row: Row) =>
  [
    row.netFils,
    row.grossFils,
    row.commissionFils,
    row.commissionVatFils,
    row.promotionFils,
    row.refundFils,
    row.otherFeesFils,
  ].join('|')

/** The delivery app's VAT on its commission, at the rate of the order's day. */
const vatOn = (fils: Fils, day: string) => applyRate(fils, vatRateOn(day))

function compareOrder(
  row: Row,
  order: OurOrder,
  terms: AppTerms,
): { line: MatchedLine; findings: Finding[] } {
  const about = { ref: order.code, orderId: order.id, day: order.day }
  const expected = expectedCommission(terms, order)
  const overCommission = row.commissionFils - expected
  const feeFils = overCommission > TOLERANCE_FILS ? expected : row.commissionFils
  const dueVat = vatOn(feeFils, order.day)
  const overVat = row.commissionVatFils - dueVat
  const feeVatFils =
    Math.abs(overVat) > TOLERANCE_FILS ? Math.min(row.commissionVatFils, dueVat) : row.commissionVatFils
  const line = { ref: order.code, orderId: order.id, netFils: row.netFils, feeFils, feeVatFils }
  /** What stays owed once this line is booked. Every finding is a part of it, and they add up to it. */
  const owed = order.totalFils - order.settledFils - row.netFils - feeFils - feeVatFils
  const findings: Finding[] = []
  const add = (kind: DifferenceKind, expectedFils: Fils, actualFils: Fils, claimFils: Fils) =>
    findings.push({ kind, ...about, expectedFils, actualFils, claimFils })

  if (order.cancelled) {
    if (owed !== 0) add('cancelled_charged', 0, row.netFils, owed)
    return { line, findings }
  }
  const ourValue = order.totalFils + order.discountFils
  if (row.grossFils !== null && Math.abs(ourValue - row.grossFils) > TOLERANCE_FILS) {
    add('value_differs', ourValue, row.grossFils, ourValue - row.grossFils)
  }
  if (overCommission > TOLERANCE_FILS) add('commission_differs', expected, row.commissionFils, overCommission)
  if (overVat > TOLERANCE_FILS) add('vat_differs', dueVat, row.commissionVatFils, overVat)
  if (row.refundFils > 0) add('refund', 0, row.refundFils, row.refundFils)
  const unagreed = row.promotionFils - order.discountFils
  if (row.promotionFils > 0 && unagreed > TOLERANCE_FILS) {
    add('promotion', order.discountFils, row.promotionFils, unagreed)
  }
  if (row.otherFeesFils > 0) add('other_fee', 0, row.otherFeesFils, row.otherFeesFils)
  const explained = findings.reduce((s, f) => s + f.claimFils, 0)
  if (Math.abs(owed - explained) > TOLERANCE_FILS) {
    add('net_differs', row.netFils + (owed - explained), row.netFils, owed - explained)
  }
  return { line, findings }
}

/**
 * rows: the statement. orders: every app order of this account that could be on it. Orders of the statement's days that
 * are not on it, nor on an earlier one, are missing.
 */
export function compare(
  rows: readonly Row[],
  orders: readonly OurOrder[],
  terms: AppTerms,
  period: { from: string | null; to: string | null },
): Comparison {
  const byRef = new Map<string, OurOrder>()
  for (const order of orders) {
    byRef.set(orderCode(order.code), order)
    byRef.set(orderCode(order.ref), order)
  }
  const lines: MatchedLine[] = []
  const findings: Finding[] = []
  const paidUp: string[] = []
  // An app may split one order over several rows, such as the sale and a later charge.
  const merged = new Map<string, Row>()
  const said = new Set<string>()
  for (const [i, row] of rows.entries()) {
    const order = byRef.get(row.ref)
    const key = order ? order.id : row.ref || `row ${i}`
    // Listed twice: counted once, and shown to whoever reads the statement.
    if (sale(row) && said.has(`${key}|${signature(row)}`)) {
      findings.push({
        kind: 'listed_twice',
        ref: order?.code ?? (row.ref || null),
        orderId: order?.id ?? null,
        day: order?.day ?? null,
        expectedFils: row.netFils,
        actualFils: row.netFils * 2,
        claimFils: 0,
      })
      continue
    }
    said.add(`${key}|${signature(row)}`)
    const before = merged.get(key)
    if (!before) merged.set(key, { ...row })
    else {
      before.grossFils = before.grossFils === null ? row.grossFils : before.grossFils + (row.grossFils ?? 0)
      for (const field of [
        'netFils',
        'commissionFils',
        'commissionVatFils',
        'promotionFils',
        'refundFils',
        'otherFeesFils',
      ] as const) {
        before[field] += row[field]
      }
    }
  }

  const seen = new Set<string>()
  for (const [key, row] of merged) {
    const order = byRef.get(row.ref) ?? byRef.get(key)
    if (!order) {
      // A charge or a payment for something we do not know. A charge is booked and claimed back; a payment clears
      // no sale of ours. Both are questioned.
      lines.push({
        ref: row.ref,
        orderId: null,
        netFils: Math.min(0, row.netFils),
        feeFils: 0,
        feeVatFils: 0,
      })
      findings.push({
        kind: 'not_ours',
        ref: row.ref || null,
        orderId: null,
        day: null,
        expectedFils: 0,
        actualFils: row.netFils,
        claimFils: Math.max(0, -row.netFils),
      })
      continue
    }
    seen.add(order.id)
    if (order.settledFils !== 0) {
      const owed = order.totalFils - order.settledFils
      if (owed > TOLERANCE_FILS && row.netFils > 0 && row.commissionFils === 0) {
        const netFils = Math.min(row.netFils, owed)
        lines.push({ ref: order.code, orderId: order.id, netFils, feeFils: 0, feeVatFils: 0 })
        if (row.netFils >= owed - TOLERANCE_FILS) paidUp.push(order.id)
        continue
      }
      // Already settled: money paid again does not clear the order again. What is taken back is owed to us.
      lines.push({
        ref: order.code,
        orderId: order.id,
        netFils: Math.min(0, row.netFils),
        feeFils: 0,
        feeVatFils: 0,
      })
      findings.push({
        kind: 'paid_twice',
        ref: order.code,
        orderId: order.id,
        day: order.day,
        expectedFils: 0,
        actualFils: row.netFils,
        claimFils: Math.max(0, -row.netFils),
      })
      continue
    }
    const result = compareOrder(row, order, terms)
    lines.push(result.line)
    findings.push(...result.findings)
  }

  if (period.from && period.to) {
    for (const order of orders) {
      if (seen.has(order.id) || order.cancelled || order.settledFils !== 0) continue
      if (order.day < period.from || order.day > period.to) continue
      const due =
        order.totalFils -
        expectedCommission(terms, order) -
        vatOn(expectedCommission(terms, order), order.day)
      findings.push({
        kind: 'missing',
        ref: order.code,
        orderId: order.id,
        day: order.day,
        expectedFils: due,
        actualFils: 0,
        claimFils: due,
      })
    }
  }
  return { lines, findings, paidUp }
}

/** The date of a statement row as YYYY-MM-DD, from the usual ways of writing it. Null when it cannot be told. */
export function readDay(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text.trim())
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  // Day before month, as written in the Emirates.
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(text.trim())
  if (!local) return null
  const day = `${local[3]}-${local[2]?.padStart(2, '0')}-${local[1]?.padStart(2, '0')}`
  return Number.isNaN(Date.parse(day)) ? null : day
}
