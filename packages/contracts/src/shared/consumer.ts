import { z } from 'zod'

const Words = z.string().trim().max(6000).default('')

/**
 * What a branch tells its guests before they buy: a minimum charge, and the terms and return rules of the online
 * shop (Cabinet Resolution 66/2023 and Decree-Law 14/2023). The owner writes the words.
 */
export const ConsumerNotice = z.object({
  /** Per guest. Empty: there is none. */
  minimumChargeFils: z.int().min(0).max(100_000_000).nullable().default(null),
  /**
   * The menu item a guest may add for a carrier bag on an order from home. Empty: none is offered. No emirate was
   * found to require a charge (docs/research/02, 6), so it is the venue's choice and never added by itself.
   */
  bagItemId: z.uuid().nullable().default(null),
  termsEn: Words,
  termsAr: Words,
  returnsEn: Words,
  returnsAr: Words,
})
export type ConsumerNotice = z.infer<typeof ConsumerNotice>
