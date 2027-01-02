import type { Ctx } from '../../../platform/context.ts'

type Guard = (ctx: Ctx) => Promise<void>
const guards: Guard[] = []

/** Lets another module refuse changes to the menu and its prices, such as the locked menu of a franchise. */
export const guardMenuChanges = (guard: Guard) => {
  guards.push(guard)
}

export async function assertMenuChangeAllowed(ctx: Ctx): Promise<void> {
  for (const guard of guards) await guard(ctx)
}
