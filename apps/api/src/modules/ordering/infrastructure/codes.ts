import type { Ctx } from '../../../platform/context.ts'
import type { Services } from '../../../platform/services.ts'

/** Sends the code that proves a guest holds a phone number. The inbox module plugs its channels in here. */
export type GuestCodeSender = (
  ctx: Ctx,
  message: { phone: string; code: string; language: 'en' | 'ar' },
) => Promise<void>

const senders = new WeakMap<Services, GuestCodeSender>()

export const setGuestCodeSender = (services: Services, sender: GuestCodeSender) => {
  senders.set(services, sender)
}

/**
 * The real sender, or else the built-in test one. A server that runs for real has no test sender: without a real one
 * the feature stays off.
 */
export function guestCodeSender(services: Services): { send: GuestCodeSender; testOnly: boolean } | null {
  const send = senders.get(services)
  if (send) return { send, testOnly: false }
  if (services.config.env === 'production') return null
  return {
    testOnly: true,
    send: async (_ctx, message) => {
      services.log.info({ phone: message.phone.slice(-4), code: message.code }, 'Test sender: guest code')
    },
  }
}
