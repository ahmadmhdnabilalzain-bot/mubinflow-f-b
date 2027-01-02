import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { openMail } from '../../../platform/mail/account.ts'
import type { Services } from '../../../platform/services.ts'

export interface PasswordResetMessage {
  email: string
  language: 'en' | 'ar'
  companyName: string
  /** Opens the page that sets a new password. Good for half an hour, once. */
  link: string
}

export interface PasswordResetSender {
  send(message: PasswordResetMessage): Promise<void>
}

const senders = new WeakMap<Services, PasswordResetSender>()

/** Takes the place of the company's email account, as in tests. */
export function setPasswordResetSender(services: Services, sender: PasswordResetSender | null): void {
  if (sender) senders.set(services, sender)
  else senders.delete(services)
}

/**
 * Whether this server can send a link to anybody at all. Asked without an address, so that the answer cannot tell
 * which addresses exist. A server that does not run for real notes the link in its log.
 */
export async function canSendResetLinks(services: Services): Promise<boolean> {
  if (senders.has(services) || services.config.env !== 'production') return true
  const account = await withSystem(services.db, (tx) =>
    tx.selectFrom('platform.mailAccount').select('id').where('provider', '<>', 'test').executeTakeFirst(),
  )
  return account !== undefined
}

const words = {
  en: (company: string, link: string) => ({
    subject: 'Set a new password',
    text: `Somebody asked to set a new password for your account at ${company}.\n\nOpen this link within 30 minutes:\n${link}\n\nIf it was not you, ignore this message. Your password stays as it is.`,
  }),
  ar: (company: string, link: string) => ({
    subject: 'تعيين كلمة مرور جديدة',
    text: `طُلب تعيين كلمة مرور جديدة لحسابك في ${company}.\n\nافتح هذا الرابط خلال 30 دقيقة:\n${link}\n\nإن لم تكن أنت من طلب ذلك فتجاهل الرسالة، وتبقى كلمة مرورك كما هي.`,
  }),
}

/**
 * How one company's link leaves: through its own email account. Opened inside the company's transaction, used after
 * it, so that no transaction waits for the email service.
 */
export async function resetSenderOf(ctx: Ctx): Promise<PasswordResetSender> {
  const given = senders.get(ctx.services)
  if (given) return given
  const mail = await openMail(ctx)
  const { services } = ctx
  if (!mail) {
    return {
      send: async (message) => {
        if (services.config.env !== 'production') {
          services.log.info({ link: message.link }, 'Test sender: password reset link')
        }
      },
    }
  }
  return {
    send: async (message) => {
      await mail.sender.send({
        to: message.email,
        from: mail.from,
        fromName: mail.fromName,
        ...words[message.language](message.companyName, message.link),
      })
    },
  }
}
