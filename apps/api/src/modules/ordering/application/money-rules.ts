import type { Ctx } from '../../../platform/context.ts'

/*
 * Rules other modules hold the money of an order to, without ordering knowing them: what must be so before money is
 * taken, and what is noted when somebody of the staff gives something away. Both run in the same transaction as the
 * thing they judge, so refusing undoes it.
 */

type SettleGuard = (ctx: Ctx, orderId: string) => Promise<void>

export interface Gift {
  orderId: string
  /** The discount or the repriced line this is about. The same key adds up. */
  key: string
  /** How much more is given than before. Less than nothing when some of it is taken back. */
  deltaFils: number
}

export interface GiftWatcher {
  given: (ctx: Ctx, gift: Gift) => Promise<void>
  takenBack: (ctx: Ctx, key: string) => Promise<void>
}

const guards = new Map<string, SettleGuard>()
const watchers = new Map<string, GiftWatcher>()

export function addSettleGuard(name: string, guard: SettleGuard): void {
  guards.set(name, guard)
}
export function onGiveAway(name: string, watcher: GiftWatcher): void {
  watchers.set(name, watcher)
}

/** Refuses, with the reason, when a bill of this order may not be paid or closed yet. */
export async function assertMaySettle(ctx: Ctx, orderId: string): Promise<void> {
  for (const guard of guards.values()) await guard(ctx, orderId)
}
export async function givenAway(ctx: Ctx, gift: Gift): Promise<void> {
  for (const watcher of watchers.values()) await watcher.given(ctx, gift)
}
export async function takenBack(ctx: Ctx, key: string): Promise<void> {
  for (const watcher of watchers.values()) await watcher.takenBack(ctx, key)
}
