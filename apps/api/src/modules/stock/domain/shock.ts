/** A price shock: what a supplier asks now against what was usually paid. Pure. */
import { unitCostFrom } from '@mubinflow/core'

export interface BillPrice {
  ingredientId: string
  /** The bill, so that its lines count as one price. */
  billId: string
  /** UAE calendar date of the bill. */
  date: string
  qty: number
  netFils: number
  supplierName: string | null
}

export interface Shock {
  ingredientId: string
  usualUnitCostMicro: number
  unitCostMicro: number
  /** 1000 is ten percent dearer. */
  riseBp: number
  date: string
  supplierName: string | null
}

const USUAL_BILLS = 3

interface Bill {
  date: string
  qty: number
  netFils: number
  supplierName: string | null
}

const unitCost = (bills: readonly Bill[]) =>
  unitCostFrom(
    bills.reduce((s, b) => s + b.netFils, 0),
    bills.reduce((s, b) => s + b.qty, 0),
  )

/** One price for each bill of one ingredient, oldest first. Prices must come in the order they were entered. */
function perBill(prices: readonly BillPrice[]): Bill[] {
  return [...Map.groupBy(prices, (p) => p.billId).values()]
    .map((lines) => ({
      date: lines[0]?.date ?? '',
      qty: lines.reduce((s, l) => s + l.qty, 0),
      netFils: lines.reduce((s, l) => s + l.netFils, 0),
      supplierName: lines[0]?.supplierName ?? null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * The ingredients whose newest bill, dated on or after `since`, is more than `riseBp` above the usual. The usual is
 * the last three bills from before `since`, so a rise stays in view when later bills repeat the new price. An
 * ingredient first bought inside the window is compared with the bills before its newest one.
 */
export function priceShocks(prices: readonly BillPrice[], since: string, riseBp: number): Shock[] {
  const found: Shock[] = []
  for (const [ingredientId, own] of Map.groupBy(prices, (p) => p.ingredientId)) {
    const bills = perBill(own)
    const newest = bills.at(-1)
    if (!newest || newest.date < since) continue
    const older = bills.filter((b) => b.date < since)
    const usual = (older.length ? older : bills.slice(0, -1)).slice(-USUAL_BILLS)
    if (usual.reduce((s, b) => s + b.qty, 0) <= 0 || newest.qty <= 0) continue
    const before = unitCost(usual)
    const now = unitCost([newest])
    if (before <= 0) continue
    const rise = Math.round(((now - before) * 10_000) / before)
    if (rise <= riseBp) continue
    found.push({
      ingredientId,
      usualUnitCostMicro: before,
      unitCostMicro: now,
      riseBp: rise,
      date: newest.date,
      supplierName: newest.supplierName,
    })
  }
  return found.sort((a, b) => b.riseBp - a.riseBp)
}
