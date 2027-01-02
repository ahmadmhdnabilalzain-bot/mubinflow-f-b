import type { Ctx } from '../context.ts'
import type { Services } from '../services.ts'

/** Sends a short alert by WhatsApp or text message. The inbox module plugs its channels in here. */
export interface NoticeMessenger {
  /** Whether this branch has anything connected. */
  ready(ctx: Ctx): Promise<boolean>
  send(
    ctx: Ctx,
    message: { phone: string; name: string; language: 'en' | 'ar'; title: string; link: string; key: string },
  ): Promise<void>
}

const messengers = new WeakMap<Services, NoticeMessenger>()

export const setNoticeMessenger = (services: Services, messenger: NoticeMessenger) => {
  messengers.set(services, messenger)
}

export const messengerFor = (services: Services) => messengers.get(services)
