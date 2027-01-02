import { applyRate } from '@mubinflow/core'
import { DEEMED_SUPPLY, VAT_RATE_BP } from '@mubinflow/uae-rules'

export interface FreeSupplyEntry {
  recipient: string | null
  valueFils: number
}

/**
 * Whether goods given away in 12 months have become a supply: a recipient is left out up to AED 500, and no VAT is
 * due until the rest passes AED 2,000 of output tax. A gift to somebody not named counts on its own.
 */
export function deemedSupply(entries: readonly FreeSupplyEntry[], rateBp = VAT_RATE_BP) {
  const named = new Map<string, { name: string; valueFils: number }>()
  const unnamed: { name: null; valueFils: number }[] = []
  for (const entry of entries) {
    const key = entry.recipient?.trim().replace(/\s+/g, ' ').toLowerCase()
    if (!key) {
      unnamed.push({ name: null, valueFils: entry.valueFils })
      continue
    }
    const row = named.get(key) ?? { name: entry.recipient?.trim() as string, valueFils: 0 }
    row.valueFils += entry.valueFils
    named.set(key, row)
  }
  const rows = [...named.values(), ...unnamed]
  const over = rows.filter((r) => r.valueFils > DEEMED_SUPPLY.perRecipientFils)
  const vatFils = applyRate(
    over.reduce((s, r) => s + r.valueFils, 0),
    rateBp,
  )
  return {
    recipients: [...named.values()]
      .map((r) => ({ ...r, over: r.valueFils > DEEMED_SUPPLY.perRecipientFils }))
      .sort((a, b) => b.valueFils - a.valueFils),
    totalFils: entries.reduce((s, e) => s + e.valueFils, 0),
    vatFils,
    overTaxLimit: vatFils > DEEMED_SUPPLY.perYearVatFils,
  }
}
