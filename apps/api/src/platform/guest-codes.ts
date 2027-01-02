import type { Ctx } from './context.ts'
import type { Services } from './services.ts'

/**
 * Sends the code that proves a guest holds a phone number. The inbox module plugs its channels in here; ordering and
 * guests send through it.
 */
export interface GuestCodeSender {
  /** Whether this branch has anything connected that reaches somebody who never wrote to it. */
  ready(ctx: Ctx): Promise<boolean>
  send(ctx: Ctx, message: { phone: string; code: string; language: 'en' | 'ar' }): Promise<void>
}

const senders = new WeakMap<Services, GuestCodeSender>()

export const setGuestCodeSender = (services: Services, sender: GuestCodeSender) => {
  senders.set(services, sender)
}

/**
 * The real sender, or else the built-in test one. A server that runs for real has no test sender: where nothing is
 * connected the feature stays off.
 */
export async function guestCodeSender(
  ctx: Ctx,
): Promise<{ send: GuestCodeSender['send']; testOnly: boolean } | null> {
  const { services } = ctx
  const sender = senders.get(services)
  if (sender && (await sender.ready(ctx))) return { send: sender.send, testOnly: false }
  if (services.config.env === 'production') return null
  return {
    testOnly: true,
    send: async (_ctx, message) => {
      services.log.info({ phone: message.phone.slice(-4), code: message.code }, 'Test sender: guest code')
    },
  }
}
