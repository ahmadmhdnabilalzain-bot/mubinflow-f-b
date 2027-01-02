import type { Ctx } from '../../../platform/context.ts'

/** What a credit note took off a bill, and how much of it off what the guest still owed on account. */
export interface Credited {
  onAccountFils: number
  totalFils: number
  vatFils: number
}

/**
 * A module that keeps something against a bill, such as a debt, answers with what to do once a credit note is made,
 * or null when the bill is not its business. It refuses by throwing.
 */
type CreditFollower = (ctx: Ctx, orderId: string) => Promise<((credited: Credited) => Promise<void>) | null>

const followers = new Map<string, CreditFollower>()

export function followCredit(name: string, follower: CreditFollower): void {
  followers.set(name, follower)
}

/** Call before the credit note is made; call what it returns afterwards. */
export async function creditFollower(ctx: Ctx, orderId: string | null) {
  if (!orderId) return null
  for (const follower of followers.values()) {
    const after = await follower(ctx, orderId)
    if (after) return after
  }
  return null
}
