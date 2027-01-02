import { CASHBACK_REWARD, type Tier } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'

/** The rates in force when a sale was made. */
export interface EarnTerms {
  pointsPerAed: number
  pointValueFils: number
  multiplierBp: number
  /** Not on sales frozen before cashback existed. */
  cashbackBp?: number
  expiresOn: string | null
  /** Stamp cards and the menu items that fill them. */
  cards: { rewardId: string; menuItemIds: string[]; cost: number; valueFils: number }[]
}

export interface EarnLine {
  lineId: string
  menuItemId: string | null
  qty: number
  soldBy: string
  amountFils: number
}

export interface Earned {
  /** null for points. */
  rewardId: string | null
  amount: number
  valueFils: number
}

/**
 * What one invoice earns once refunds are taken off. Free items earn nothing, so a free coffee does not fill
 * the next card.
 */
export function earned(
  terms: EarnTerms,
  invoice: { totalFils: number; lines: readonly EarnLine[] },
  credits: readonly { totalFils: number; lines: readonly { lineId: string; qty: number }[] }[],
): Earned[] {
  const refunded = credits.reduce((s, c) => s + c.totalFils, 0)
  const spend = Math.max(0, invoice.totalFils - refunded)
  const points = Math.floor((spend * terms.pointsPerAed * terms.multiplierBp) / 100 / 10_000 + 1e-9)
  const result: Earned[] = [
    { rewardId: null, amount: points, valueFils: Math.round(points * terms.pointValueFils) },
  ]
  // Money back is counted in fils, one for one.
  if (terms.cashbackBp) {
    const fils = Math.floor((spend * terms.cashbackBp) / 10_000)
    result.push({ rewardId: CASHBACK_REWARD, amount: fils, valueFils: fils })
  }
  const back = new Map<string, number>()
  for (const credit of credits) {
    for (const line of credit.lines) back.set(line.lineId, (back.get(line.lineId) ?? 0) + line.qty)
  }
  for (const card of terms.cards) {
    let stamps = 0
    for (const line of invoice.lines) {
      if (!line.menuItemId || !card.menuItemIds.includes(line.menuItemId) || line.amountFils <= 0) continue
      const qty = line.qty - (back.get(line.lineId) ?? 0)
      if (qty <= 0) continue
      stamps += line.soldBy === 'weight' ? 1 : Math.floor(qty / 1000)
    }
    result.push({
      rewardId: card.rewardId,
      amount: stamps,
      valueFils: Math.round((stamps * card.valueFils) / card.cost),
    })
  }
  return result
}

export interface Entry {
  amount: number
  valueFils: number
  expiresOn: string | null
}

export interface Lot {
  amount: number
  valueFils: number
  expiresOn: string | null
}

/**
 * What is left of each thing earned, when everything taken away is counted against what expires first.
 * entries in the order they happened.
 */
export function openLots(entries: readonly Entry[]): Lot[] {
  const lots = entries.filter((e) => e.amount > 0).map((e) => ({ ...e }))
  // Soonest to expire is used first; never expiring goes last.
  lots.sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'))
  let used = -entries.reduce((s, e) => s + Math.min(0, e.amount), 0)
  return lots.flatMap((lot) => {
    const take = Math.min(lot.amount, used)
    used -= take
    const amount = lot.amount - take
    return amount > 0
      ? [{ amount, valueFils: Math.round((lot.valueFils * amount) / lot.amount), expiresOn: lot.expiresOn }]
      : []
  })
}

/** What has expired by today and not been used. */
export function expired(entries: readonly Entry[], today: string): { amount: number; valueFils: number } {
  return openLots(entries)
    .filter((lot) => lot.expiresOn !== null && lot.expiresOn < today)
    .reduce((s, lot) => ({ amount: s.amount + lot.amount, valueFils: s.valueFils + lot.valueFils }), {
      amount: 0,
      valueFils: 0,
    })
}

/** The day points earned today stop counting. */
export function expiryDay(day: string, months: number): string | null {
  if (months === 0) return null
  const date = new Date(`${day}T00:00:00Z`)
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()))
  // 31 January plus one month is the end of February, not in March.
  const end = target.getUTCDate() !== date.getUTCDate()
  const iso = target.toISOString().slice(0, 10)
  return end ? addDays(iso, -target.getUTCDate()) : iso
}

export function tierFor(tiers: readonly Tier[], yearFils: number): Tier | null {
  return (
    [...tiers].sort((a, b) => b.minYearFils - a.minYearFils).find((t) => yearFils >= t.minYearFils) ?? null
  )
}

/** Whether today is the birthday. Born on 29 February: the 28th in other years. */
export function isBirthday(birthday: { month: number; day: number }, today: string): boolean {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number]
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const wanted = birthday.month === 2 && birthday.day === 29 && !leap ? 28 : birthday.day
  return birthday.month === month && wanted === day
}
