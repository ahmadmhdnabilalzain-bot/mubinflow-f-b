import { callOutside } from '../outside.ts'

/** The company that carries email, behind one small interface, with a test one that only remembers. */

export interface Email {
  to: string
  from: string
  fromName: string
  subject: string
  text: string
  /** Files sent with the message, such as a report. */
  attachments?: { filename: string; mime: string; contentBase64: string }[]
}

export interface EmailSender {
  send: (email: Email) => Promise<{ providerId: string }>
}

export class EmailError extends Error {
  readonly code: string
  constructor(code: string) {
    super(`The email service refused the message: ${code}`)
    this.code = code
  }
}

/**
 * An email service reached over https: POST {from, fromName, to, subject, text, attachments?} with a bearer token,
 * answering {id}.
 * Providers each have their own shape, so a named one is a few lines added here once its account exists.
 */
export function httpEmail(
  account: { url: string; token: string },
  outside: typeof callOutside = callOutside,
): EmailSender {
  return {
    send: async (email) => {
      const response = await outside(account.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${account.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(email),
      })
      if (response.status < 200 || response.status >= 300) throw new EmailError(String(response.status))
      let id: unknown
      try {
        id = (JSON.parse(response.body.toString()) as { id?: unknown }).id
      } catch {
        id = undefined
      }
      return { providerId: String(id ?? crypto.randomUUID()) }
    },
  }
}

/** What the test sender was asked to send, newest last. Tests read it; nothing leaves the machine. */
export const testMail: Email[] = []
let failNext: string | null = null
export const failNextTestEmail = (code = 'test_failure') => {
  failNext = code
}

export const testEmail: EmailSender = {
  send: async (email) => {
    if (failNext) {
      const code = failNext
      failNext = null
      throw new EmailError(code)
    }
    testMail.push(email)
    if (testMail.length > 200) testMail.shift()
    return { providerId: `test.${crypto.randomUUID()}` }
  },
}
