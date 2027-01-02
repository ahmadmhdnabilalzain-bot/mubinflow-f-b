import type { Services } from '../../../platform/services.ts'

export interface PasswordResetMessage {
  email: string
  language: 'en' | 'ar'
  companyName: string
  /** Opens the page that sets a new password. Good for half an hour, once. */
  link: string
}

/** Sends password reset links. Whatever can send email plugs in here; nothing does yet. */
export interface PasswordResetSender {
  send(message: PasswordResetMessage): Promise<void>
}

const senders = new WeakMap<Services, PasswordResetSender>()

export function setPasswordResetSender(services: Services, sender: PasswordResetSender | null): void {
  if (sender) senders.set(services, sender)
  else senders.delete(services)
}

/** The real sender, or else the test one. A server that runs for real has no test sender. */
export function passwordResetSender(services: Services): PasswordResetSender | null {
  const sender = senders.get(services)
  if (sender) return sender
  if (services.config.env === 'production') return null
  return {
    send: async (message) => {
      services.log.info({ link: message.link }, 'Test sender: password reset link')
    },
  }
}
