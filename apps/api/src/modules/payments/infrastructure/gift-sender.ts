import type { Ctx } from '../../../platform/context.ts'
import type { Services } from '../../../platform/services.ts'

/**
 * How a gift card's code reaches the friend it was bought for. Whoever sends messages says so at start, so that taking
 * money does not depend on the module that writes to phones.
 */
export interface GiftCardSender {
  /** A message with a code can reach a phone from this branch. */
  ready(ctx: Ctx): Promise<boolean>
  send(
    ctx: Ctx,
    message: {
      phone: string
      name: string
      from: string
      amount: string
      code: string
      note: string
      language: 'en' | 'ar'
      /** The same key is only sent once. */
      key: string
    },
  ): Promise<void>
}

const senders = new WeakMap<Services, GiftCardSender>()

export const setGiftCardSender = (services: Services, sender: GiftCardSender) => {
  senders.set(services, sender)
}

export const giftCardSender = (ctx: Ctx): GiftCardSender | null => senders.get(ctx.services) ?? null
