import type { Ctx } from './context.ts'

type Check = (ctx: Ctx, number: string) => Promise<boolean>

/**
 * The do-not-call list is kept by the inbox, which depends on the guests module and not the other way round: it
 * hands the question in here.
 */
let check: Check = async () => false

export const setDoNotCallCheck = (next: Check): void => {
  check = next
}

export async function onDoNotCall(ctx: Ctx, numbers: readonly string[]): Promise<boolean> {
  for (const number of numbers) if (await check(ctx, number)) return true
  return false
}
