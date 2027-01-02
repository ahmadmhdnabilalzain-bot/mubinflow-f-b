import type { Ctx } from '../../../platform/context.ts'
import type { Services } from '../../../platform/services.ts'

/** A link sent to a guest's phone: their receipt, or the page to pay an order. */
export type GuestLink =
  { kind: 'receipt'; link: string } | { kind: 'payment_link'; link: string; number: string; amount: string }

export type GuestLinkMessage = GuestLink & { phone: string; language: 'en' | 'ar'; key: string }

/** The inbox module plugs its channels in here. */
export interface GuestLinkSender {
  /** Whether this branch has WhatsApp or text messages connected, and the text is switched on. */
  ready(ctx: Ctx, kind: GuestLink['kind']): Promise<boolean>
  send(ctx: Ctx, message: GuestLinkMessage): Promise<void>
}

const senders = new WeakMap<Services, GuestLinkSender>()

export const setGuestLinkSender = (services: Services, sender: GuestLinkSender) => {
  senders.set(services, sender)
}

/** The real sender, or a built-in test one on a server that does not run for real, as for codes. */
export async function guestLinkSender(
  ctx: Ctx,
  kind: GuestLink['kind'],
): Promise<GuestLinkSender['send'] | null> {
  const { services } = ctx
  const sender = senders.get(services)
  if (sender && (await sender.ready(ctx, kind))) return sender.send
  if (services.config.env === 'production') return null
  return async (_ctx, message) => {
    services.log.info({ phone: message.phone.slice(-4), link: message.link }, 'Test sender: guest link')
  }
}
