import type { Ctx } from '../../../platform/context.ts'
import type { Services } from '../../../platform/services.ts'

/** Sends a guest the link to their receipt. The inbox module plugs its channels in here. */
export interface GuestReceiptSender {
  /** Whether this branch has WhatsApp or text messages connected. */
  ready(ctx: Ctx): Promise<boolean>
  send(ctx: Ctx, message: { phone: string; link: string; language: 'en' | 'ar'; key: string }): Promise<void>
}

const senders = new WeakMap<Services, GuestReceiptSender>()

export const setGuestReceiptSender = (services: Services, sender: GuestReceiptSender) => {
  senders.set(services, sender)
}

/** The real sender, or a built-in test one on a server that does not run for real, as for codes. */
export async function guestReceiptSender(ctx: Ctx): Promise<GuestReceiptSender['send'] | null> {
  const { services } = ctx
  const sender = senders.get(services)
  if (sender && (await sender.ready(ctx))) return sender.send
  if (services.config.env === 'production') return null
  return async (_ctx, message) => {
    services.log.info({ phone: message.phone.slice(-4), link: message.link }, 'Test sender: receipt')
  }
}
