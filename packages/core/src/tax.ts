import { allocate, assertFils, type BasisPoints, type Fils, roundDiv } from './money.ts'

/**
 * How menu prices relate to what the guest pays.
 * - all_inclusive: the menu price is the final price; VAT, fee and service charge are inside it
 * - vat_inclusive: VAT on the item is inside; service charge and fee (with their VAT) are added
 * - exclusive: everything is added. Only for business quotes: UAE law requires guest-facing prices to include VAT
 */
export type PriceBasis = 'all_inclusive' | 'vat_inclusive' | 'exclusive'

export interface FeeProfile {
  vatBp: BasisPoints
  serviceChargeBp: BasisPoints
  municipalityFeeBp: BasisPoints
  /** Is the municipality or tourism fee also charged on the service charge? Unresolved in UAE sources, so a setting. */
  feeOnServiceCharge: boolean
  /** Is VAT charged on the municipality or tourism fee? Unresolved in UAE sources, so a setting. */
  vatOnFee: boolean
  priceBasis: PriceBasis
}

/** S standard, Z zero-rated, E exempt, O outside VAT (the PINT AE category codes). */
export type VatCategory = 'S' | 'Z' | 'E' | 'O'

/**
 * The treatment of several things sold as one that cannot be taken apart, such as a set at one price: that of its main
 * part, the category with the largest value among them.
 */
export function mainSupplyCategory(
  parts: readonly { vatCategory: VatCategory; valueFils: Fils }[],
): VatCategory | null {
  const values = new Map<VatCategory, Fils>()
  for (const part of parts) values.set(part.vatCategory, (values.get(part.vatCategory) ?? 0) + part.valueFils)
  // Between equals the standard rate: the answer must not depend on the order the parts were chosen in.
  const order: VatCategory[] = ['S', 'Z', 'E', 'O']
  return [...values].sort(([a, x], [b, y]) => y - x || order.indexOf(a) - order.indexOf(b))[0]?.[0] ?? null
}

export interface TaxableLine {
  id: string
  /** Line amount in the profile's price basis, after every discount. */
  amountFils: Fils
  vatCategory: VatCategory
  /** False for things like deposits or gift cards, which carry no service charge or fee. */
  chargeable: boolean
}

export interface TaxedLine {
  id: string
  netFils: Fils
  vatFils: Fils
}

export interface VatBreakdown {
  category: VatCategory
  rateBp: BasisPoints
  taxableFils: Fils
  vatFils: Fils
}

export interface TaxResult {
  /** Items only, before VAT, service charge and fee. */
  netFils: Fils
  serviceChargeFils: Fils
  municipalityFeeFils: Fils
  /** Total VAT, including VAT on service charge and, where set, on the fee. */
  vatFils: Fils
  totalFils: Fils
  lines: TaxedLine[]
  vatBreakdown: VatBreakdown[]
}

export const STANDALONE_RESTAURANT: FeeProfile = {
  vatBp: 500,
  serviceChargeBp: 0,
  municipalityFeeBp: 0,
  feeOnServiceCharge: false,
  vatOnFee: false,
  priceBasis: 'all_inclusive',
}

const D = 10_000n

interface GroupTotals {
  net: Fils
  service: Fils
  fee: Fils
  itemVat: Fils
  chargeVat: Fils
}

/**
 * Works out one group of lines that share the same treatment.
 * Every component is rounded once from the exact fraction, and the net absorbs the odd fils,
 * so an all-inclusive menu price is always exactly what the guest pays.
 */
function computeGroup(amount: Fils, vatBp: bigint, p: FeeProfile, chargeable: boolean): GroupTotals {
  const g = BigInt(amount)
  const s = chargeable ? BigInt(p.serviceChargeBp) : 0n
  const f = chargeable ? BigInt(p.municipalityFeeBp) : 0n
  const feeBase = p.feeOnServiceCharge ? D + s : D
  // Each factor is a share of the net amount, over D^3.
  const serviceF = s * D * D
  const feeF = f * feeBase * D
  const itemVatF = vatBp * D * D
  const chargeVatF = vatBp * (s * D + (p.vatOnFee ? f * feeBase : 0n))
  const one = D * D * D

  const denominator =
    p.priceBasis === 'all_inclusive'
      ? one + serviceF + feeF + itemVatF + chargeVatF
      : p.priceBasis === 'vat_inclusive'
        ? one + itemVatF
        : one
  const part = (factor: bigint) => Number(roundDiv(g * factor, denominator))

  const service = part(serviceF)
  const fee = part(feeF)
  const totalVat = part(itemVatF + chargeVatF)
  const itemVat = part(itemVatF)
  const chargeVat = totalVat - itemVat
  const net =
    p.priceBasis === 'all_inclusive'
      ? amount - service - fee - totalVat
      : p.priceBasis === 'vat_inclusive'
        ? amount - itemVat
        : amount
  return { net, service, fee, itemVat, chargeVat }
}

export function computeTax(lines: readonly TaxableLine[], profile: FeeProfile): TaxResult {
  const groups = new Map<string, TaxableLine[]>()
  for (const line of lines) {
    assertFils(line.amountFils, `line ${line.id}`)
    const key = `${line.vatCategory}:${line.chargeable}`
    groups.set(key, [...(groups.get(key) ?? []), line])
  }

  const taxed = new Map<string, TaxedLine>()
  const breakdown = new Map<VatCategory, VatBreakdown>()
  const result = { netFils: 0, serviceChargeFils: 0, municipalityFeeFils: 0, vatFils: 0 }

  for (const group of groups.values()) {
    const first = group[0]
    if (!first) continue
    const rateBp = first.vatCategory === 'S' ? profile.vatBp : 0
    const amount = group.reduce((sum, l) => sum + l.amountFils, 0)
    const t = computeGroup(amount, BigInt(rateBp), profile, first.chargeable)

    const signed = group.every((l) => l.amountFils >= 0) || group.every((l) => l.amountFils <= 0)
    if (!signed) throw new RangeError('A document cannot mix positive and negative lines')
    const weights = group.map((l) => Math.abs(l.amountFils))
    const vats = allocate(t.itemVat, weights)
    const nets =
      profile.priceBasis === 'vat_inclusive'
        ? group.map((l, i) => l.amountFils - (vats[i] ?? 0))
        : allocate(t.net, weights)
    group.forEach((l, i) => {
      taxed.set(l.id, { id: l.id, netFils: nets[i] ?? 0, vatFils: vats[i] ?? 0 })
    })

    const vat = t.itemVat + t.chargeVat
    result.netFils += t.net
    result.serviceChargeFils += t.service
    result.municipalityFeeFils += t.fee
    result.vatFils += vat
    const row = breakdown.get(first.vatCategory) ?? {
      category: first.vatCategory,
      rateBp,
      taxableFils: 0,
      vatFils: 0,
    }
    row.taxableFils += t.net + t.service + (profile.vatOnFee ? t.fee : 0)
    row.vatFils += vat
    breakdown.set(first.vatCategory, row)
  }

  return {
    ...result,
    totalFils: result.netFils + result.serviceChargeFils + result.municipalityFeeFils + result.vatFils,
    lines: lines.map((l) => taxed.get(l.id) ?? { id: l.id, netFils: 0, vatFils: 0 }),
    vatBreakdown: [...breakdown.values()],
  }
}

/** Takes VAT out of a VAT-inclusive amount, for example an expense receipt. */
export function extractVat(grossFils: Fils, vatBp: BasisPoints = 500): { netFils: Fils; vatFils: Fils } {
  assertFils(grossFils)
  const vatFils = Number(roundDiv(BigInt(grossFils) * BigInt(vatBp), D + BigInt(vatBp)))
  return { netFils: grossFils - vatFils, vatFils }
}
