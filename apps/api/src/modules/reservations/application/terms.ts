import type { BookingRules, DepositRule } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { getFloorPlan } from '../../floor/index.ts'
import { holdToMinimum, type Night, nightOn } from '../../nightlife/index.ts'
import { amountsDue, termsFor } from '../domain/availability.ts'
import { amountsOf, type SpendTerms, spendTerms } from '../domain/spend.ts'
import { type Row, spendOf, termsOf } from '../infrastructure/mapping.ts'

export interface Sitting {
  date: string
  /** Minutes after midnight of the business day. */
  minutes: number
  party: number
  tableIds: readonly string[]
}

export interface Priced {
  night: Night | null
  spend: SpendTerms | null
}

/** What the venue's rules and the night of that date ask of a party at these tables. */
export function priceWith(
  rules: BookingRules,
  night: Night | null,
  areaOf: ReadonlyMap<string, string>,
  sitting: Sitting,
  agreed?: SpendTerms | null,
): Priced {
  const price = sitting.tableIds.map((id) => night?.prices.get(id)).find((p) => p !== undefined) ?? null
  const spend = spendTerms(
    rules.spend,
    {
      tableIds: sitting.tableIds,
      areaIds: sitting.tableIds.flatMap((id) => areaOf.get(id) ?? []),
      weekday: new Date(`${sitting.date}T00:00:00Z`).getUTCDay(),
      minutes: sitting.minutes,
      party: sitting.party,
      eventNight: night !== null,
    },
    price,
    agreed,
  )
  return { night, spend }
}

export async function price(ctx: Ctx, rules: BookingRules, sitting: Sitting, agreed?: SpendTerms | null) {
  const areaOf = new Map((await getFloorPlan(ctx)).tables.map((t) => [t.id, t.areaId]))
  return priceWith(rules, await nightOn(ctx, sitting.date), areaOf, sitting, agreed)
}

/** The columns of a booking that say what it owes. */
export function dueColumns(
  deposits: readonly DepositRule[],
  priced: Priced,
  party: number,
  agreed?: DepositRule | null,
) {
  if (priced.spend) {
    const amounts = amountsOf(priced.spend, party)
    return {
      depositFils: amounts.payFils,
      noShowFeeFils: amounts.feeFils,
      minSpendFils: amounts.minSpendFils,
      depositTerms: null,
      spendTerms: JSON.stringify(priced.spend),
    }
  }
  const terms = termsFor(deposits, party, agreed)
  return {
    ...amountsDue(deposits, party, agreed),
    depositTerms: terms ? JSON.stringify(terms) : null,
    minSpendFils: 0,
    spendTerms: null,
  }
}

/** What is due for a booking that is being moved or resized: what was agreed holds while its rule still fits. */
export async function dueAfter(ctx: Ctx, rules: BookingRules, row: Row, sitting: Sitting) {
  // The same tables on the same night for as many people keep what was agreed. Anybody who moves or changes their
  // number where a night puts a price on a table is asked that price.
  const unchanged =
    row.businessDay === sitting.date &&
    row.partySize === sitting.party &&
    [...row.tableIds].sort().join() === [...sitting.tableIds].sort().join()
  const priceOn = async (date: string, tableIds: readonly string[]) => {
    const night = await nightOn(ctx, date)
    return tableIds.some((id) => night?.prices.has(id))
  }
  const keeps =
    unchanged ||
    !((await priceOn(row.businessDay, row.tableIds)) || (await priceOn(sitting.date, sitting.tableIds)))
  const priced = await price(ctx, rules, sitting, keeps ? spendOf(row) : null)
  return dueColumns(rules.deposits, priced, sitting.party, termsOf(row))
}

/** Keeps the minimum spend of a booking with the nights' code, which charges what is missing to it. */
export async function keepMinimum(ctx: Ctx, row: Row): Promise<void> {
  const over = row.status === 'cancelled' || row.status === 'no_show'
  // What was paid ahead has been spent already.
  const minSpendFils = over ? 0 : Math.max(0, Number(row.minSpendFils) - Number(row.aheadFils))
  // Most bookings have no minimum and never had one.
  if (minSpendFils === 0 && !row.spendTerms) return
  const night = minSpendFils ? await nightOn(ctx, row.businessDay) : null
  const priced = row.tableIds.find((id) => night?.prices.has(id))
  await holdToMinimum(ctx, {
    reservationId: row.id,
    minSpendFils,
    tableId: priced ?? row.tableIds[0] ?? null,
    eventId: priced ? (night?.eventId ?? null) : null,
    name: row.name,
    phone: row.phone,
    covers: row.partySize,
  })
}
