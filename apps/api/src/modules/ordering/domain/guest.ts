import type {
  GuestLineStatus,
  GuestMode,
  GuestPayRequest,
  KitchenState,
  ShopSettings,
} from '@mubinflow/contracts'
import { isOn } from '@mubinflow/core'

/** Rules of ordering by guests that need no database. */

/** What each mode of a table allows. */
export const ordersByPhone = (mode: GuestMode) => mode === 'order' || mode === 'pay'
export const paysByPhone = (mode: GuestMode) => mode === 'pay' || mode === 'pay_only'

/** Hours a visit lasts at most. The bill being paid ends a table's visit earlier. */
export const VISIT_HOURS = { table: 4, shop: 3, kiosk: 0.25 } as const

export const LIMITS = {
  /** Orders one phone can send in ten minutes, and dishes in one visit. */
  ordersPerPhone: 6,
  dishesPerPhone: 60,
  /** Orders all phones of one table can send in ten minutes. */
  ordersPerTable: 20,
  /** Online orders one phone number can have open. */
  openPerNumber: 3,
  /**
   * Orders from unproven numbers that may wait for an answer at once. Past it nobody unproven can order online until
   * staff have looked. How many go through without being looked at is a setting of the shop.
   */
  unprovenWaiting: 60,
  /** Online orders of a branch waiting to be paid at once, before somebody unproven is turned away. */
  unpaidWaiting: 40,
  /** Wrong codes: per visit, and per table per day. */
  codeTries: 5,
  codeTriesPerTable: 40,
  /**
   * The code is the same for every table, so wrong ones are counted for the whole branch as well. Over a few hours
   * only: somebody guessing on purpose must not shut every guest out for the day.
   */
  codeTriesPerBranch: 50,
  codeBranchHours: 3,
  /** Messages with a code to one number in an hour. */
  codesPerHour: 3,
  /** Messages cost the venue money: all guests of a branch together in an hour. */
  codesPerBranchHour: 100,
  codeMinutes: 10,
  /** Receipts sent by message: of one invoice ever, and of a whole branch in an hour. */
  sendsPerReceipt: 3,
  receiptSendsPerBranchHour: 100,
  /** How long an order that must be paid first is held. */
  payWithinMinutes: 20,
  /** Longer than this after that, it is given up even when the payment company does not answer. */
  payGraceMinutes: 30,
  /** How far ahead a "later" order can be. */
  daysAhead: 7,
} as const

export const within = (times: readonly string[], now: Date, minutes: number) =>
  times.filter((t) => Date.parse(t) > now.getTime() - minutes * 60_000)

export function lineStatus(state: string, kitchen: KitchenState | null): GuestLineStatus {
  if (state === 'removed') return 'refused'
  if (state === 'cancelled') return 'cancelled'
  if (state === 'pending' || state === 'draft') return 'waiting'
  if (kitchen === 'preparing') return 'making'
  if (kitchen === 'ready') return 'ready'
  return kitchen === 'served' ? 'served' : 'received'
}

/**
 * What a guest pays now, never more than is open. "My dishes" carry their share of the charges: the lines' amounts
 * are scaled to the total of the check.
 */
export function amountToPay(
  wanted: GuestPayRequest,
  check: { openFils: number; totalFils: number; lines: readonly { lineId: string; amountFils: number }[] },
): number {
  const { openFils, totalFils, lines } = check
  if (wanted.what === 'all') return openFils
  if (wanted.what === 'share') return Math.min(openFils, Math.ceil(openFils / wanted.ways))
  if (wanted.what === 'amount') return Math.min(openFils, wanted.amountFils)
  const all = lines.reduce((s, l) => s + l.amountFils, 0)
  const mine = lines.filter((l) => wanted.lineIds.includes(l.lineId)).reduce((s, l) => s + l.amountFils, 0)
  return all === 0 ? 0 : Math.min(openFils, Math.round((mine * totalFils) / all))
}

/** Whether the shop is open at a moment. Empty hours mean always, and hours may run past midnight. */
export const openAt = (shop: Pick<ShopSettings, 'openFrom' | 'openTo'>, at: Date): boolean =>
  isOn({ from: shop.openFrom, to: shop.openTo }, at)

/** What is wrong with the wanted time of a pick-up or delivery, or null. No time means as soon as possible. */
export function timeProblem(
  shop: Pick<ShopSettings, 'openFrom' | 'openTo' | 'leadMinutes'>,
  wanted: string | null,
  now: Date,
): 'shop_closed' | 'too_soon' | 'too_far' | null {
  if (!wanted) return openAt(shop, now) ? null : 'shop_closed'
  const at = new Date(wanted)
  // Some grace for the minutes the guest spent filling in the page.
  if (at.getTime() < now.getTime() + (shop.leadMinutes - 5) * 60_000) return 'too_soon'
  if (at.getTime() > now.getTime() + LIMITS.daysAhead * 86_400_000) return 'too_far'
  return openAt(shop, at) ? null : 'shop_closed'
}

/**
 * A UAE number has to be a mobile: a code cannot be read on a land line, and premium numbers cost extra. A number of
 * another country has to be written with its country code, or "600 555555" would pass as one.
 */
export function canReceiveCode(typed: string, phone: string): boolean {
  if (phone.startsWith('+971')) return /^\+9715\d{8}$/.test(phone)
  return /^\s*(\+|00|\u0660\u0660)/.test(typed)
}

/** The lead and the cap that apply now. A busy kitchen takes longer and fewer at a time. */
export const pace = (
  shop: { leadMinutes: number; busyExtraMinutes: number; busyPerQuarter: number },
  busy: boolean,
) => ({
  leadMinutes: shop.leadMinutes + (busy ? shop.busyExtraMinutes : 0),
  perQuarter: busy ? shop.busyPerQuarter : null,
})

const QUARTER = 15 * 60_000
const quarterOf = (time: number) => Math.floor(time / QUARTER)

/**
 * The first moment from `wanted` on whose quarter of an hour still has room. `booked` are the moments orders are
 * already promised for. Null when a whole day of quarters is full.
 */
export function nextFreeTime(booked: readonly number[], wanted: number, perQuarter: number): number | null {
  const taken = new Map<number, number>()
  for (const time of booked) taken.set(quarterOf(time), (taken.get(quarterOf(time)) ?? 0) + 1)
  for (let i = 0; i < 96; i++) {
    const quarter = quarterOf(wanted) + i
    if ((taken.get(quarter) ?? 0) < perQuarter) return i === 0 ? wanted : quarter * QUARTER
  }
  return null
}
