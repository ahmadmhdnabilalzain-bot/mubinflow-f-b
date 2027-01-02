import {
  EMIRATES,
  type Emirate,
  VAT_BOXES,
  type VatBox,
  type VatBoxRow,
  type VatDocument,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { CASH_PURCHASE_LIMIT } from '@mubinflow/uae-rules'

/** Box 1a to 1g, in the order of the form. */
export const EMIRATE_BOX: Record<Emirate, VatBox> = {
  AUH: '1a',
  DXB: '1b',
  SHJ: '1c',
  AJM: '1d',
  UAQ: '1e',
  RAK: '1f',
  FUJ: '1g',
}

export interface SaleForReturn {
  sourceType: 'invoice' | 'credit_note' | 'asset_sale' | 'intercompany_out'
  sourceId: string
  number: string
  date: string
  party: string | null
  emirate: Emirate
  /** Positive for an invoice, negative for a credit note. */
  breakdown: { category: string; taxableFils: number; vatFils: number }[]
}

export interface PurchaseForReturn {
  sourceType: 'bill' | 'supplier_credit' | 'expense' | 'settlement' | 'intercompany_in'
  sourceId: string
  number: string
  date: string
  party: string | null
  netFils: number
  recoverableVatFils: number
  blockedCash: boolean
  reverseCharge?: string | null
  rcVatFils?: number
  rcRecoverableFils?: number
}

export function salesEntries(
  sales: readonly SaleForReturn[],
  late: (date: string) => boolean,
): VatDocument[] {
  return sales.flatMap((sale) =>
    sale.breakdown.flatMap((row) => {
      const box =
        row.category === 'S'
          ? EMIRATE_BOX[sale.emirate]
          : row.category === 'Z'
            ? '4'
            : row.category === 'E'
              ? '5'
              : null
      // A sale without VAT of a business that is not registered is no supply to declare at the standard rate.
      if (!box || (row.category === 'S' && row.vatFils === 0)) return []
      return [
        {
          box,
          sourceType: sale.sourceType,
          sourceId: sale.sourceId,
          number: sale.number,
          date: sale.date,
          party: sale.party,
          amountFils: row.taxableFils,
          vatFils: row.vatFils,
          late: late(sale.date),
          blockedCash: false,
        } satisfies VatDocument,
      ]
    }),
  )
}

export function purchaseEntries(
  purchases: readonly PurchaseForReturn[],
  late: (date: string) => boolean,
): VatDocument[] {
  return purchases.flatMap((p) => {
    const about = {
      sourceType: p.sourceType,
      sourceId: p.sourceId,
      number: p.number,
      date: p.date,
      party: p.party,
      amountFils: p.netFils,
      late: late(p.date),
    }
    const entries: VatDocument[] = []
    if (p.recoverableVatFils !== 0) {
      const vatFils = p.blockedCash ? 0 : p.recoverableVatFils
      entries.push({ ...about, box: '9', vatFils, blockedCash: p.blockedCash })
    }
    // VAT the business declares itself: owed in one box, claimed in box 10.
    if (p.reverseCharge) {
      // Goods brought in have their own boxes, and what changes them afterwards another.
      const box = p.reverseCharge === 'services' ? '3' : p.sourceType === 'supplier_credit' ? '7' : '6'
      entries.push({ ...about, box, vatFils: p.rcVatFils ?? 0, blockedCash: false })
      if (p.rcRecoverableFils) {
        entries.push({ ...about, box: '10', vatFils: p.rcRecoverableFils, blockedCash: false })
      }
    }
    return entries
  })
}

/** The boxes of the return, with every total worked out from the documents. */
export function boxesOf(documents: readonly VatDocument[]): VatBoxRow[] {
  const rows = new Map<VatBox, VatBoxRow>(
    VAT_BOXES.map((box) => [box, { box, amountFils: 0, vatFils: 0, adjustmentFils: 0 }]),
  )
  const row = (box: VatBox) => rows.get(box) as VatBoxRow
  for (const d of documents) {
    row(d.box).amountFils += d.amountFils
    row(d.box).vatFils += d.vatFils
    if (d.late) row(d.box).adjustmentFils += d.vatFils
  }
  const add = (into: VatBox, from: VatBox[]) => {
    for (const box of from) {
      row(into).amountFils += row(box).amountFils
      row(into).vatFils += row(box).vatFils
      row(into).adjustmentFils += row(box).adjustmentFils
    }
  }
  add('8', [...EMIRATES.map((e) => EMIRATE_BOX[e]), '2', '3', '4', '5', '6', '7'])
  add('11', ['9', '10'])
  row('12').vatFils = row('8').vatFils
  row('13').vatFils = row('11').vatFils
  row('14').vatFils = row('8').vatFils - row('11').vatFils
  return [...rows.values()]
}

/**
 * Ids of purchases whose VAT cannot be claimed because too much was paid in cash: over the limit for one
 * purchase, or after the total cash of the last 12 months passed the yearly limit.
 */
export function blockedCashPurchases(
  payments: readonly { sourceId: string; date: string; amountFils: number }[],
): Set<string> {
  const counted = payments
    .filter((p) => p.date >= CASH_PURCHASE_LIMIT.validFrom)
    .sort((a, b) => a.date.localeCompare(b.date))
  const blocked = new Set<string>()
  const bySource = new Map<string, number>()
  for (const p of counted) {
    const own = (bySource.get(p.sourceId) ?? 0) + p.amountFils
    bySource.set(p.sourceId, own)
    const since = addDays(p.date, -365)
    const year = counted
      .filter((o) => o.date > since && o.date <= p.date)
      .reduce((s, o) => s + o.amountFils, 0)
    if (own > CASH_PURCHASE_LIMIT.perSupplyFils || year > CASH_PURCHASE_LIMIT.perYearFils) {
      blocked.add(p.sourceId)
    }
  }
  return blocked
}
