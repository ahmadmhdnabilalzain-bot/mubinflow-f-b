import { MAX_UPLOAD_BYTES } from '../../../platform/files.ts'
import { callOutside } from '../../../platform/outside.ts'

/** The companies that carry messages, behind one small interface each, with a test one that only remembers. */

export interface Outgoing {
  /** International number with a plus. */
  to: string
  text: string
  /** Up to three short buttons, or up to ten rows in a list. */
  choices?: { id: string; title: string }[] | undefined
  /** The label that opens a list. */
  listLabel?: string | undefined
  /** An approved WhatsApp text, used instead of the words outside the 24-hour window. */
  template?: { name: string; language: 'en' | 'ar'; values: string[] } | undefined
  /** SMS only: the name the message comes from. */
  sender?: string | undefined
}

export interface Provider {
  send: (message: Outgoing) => Promise<{ providerId: string }>
  /** A picture or file the guest sent. */
  media?: (id: string) => Promise<{ data: Buffer; mime: string } | null>
}

/** A refusal the provider explained. `retry` false: sending the same again would not help. */
export class SendError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export const META_API = 'https://graph.facebook.com/v23.0'

export function metaBody(m: Outgoing): Record<string, unknown> {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: m.to.replace(/^\+/, '') }
  if (m.template) {
    return {
      ...base,
      type: 'template',
      template: {
        name: m.template.name,
        language: { code: m.template.language },
        components: m.template.values.length
          ? [{ type: 'body', parameters: m.template.values.map((text) => ({ type: 'text', text })) }]
          : [],
      },
    }
  }
  if (m.choices?.length) {
    const list = m.choices.length > 3
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: list ? 'list' : 'button',
        body: { text: m.text },
        action: list
          ? {
              button: (m.listLabel ?? 'Choose').slice(0, 20),
              sections: [
                { rows: m.choices.slice(0, 10).map((c) => ({ id: c.id, title: c.title.slice(0, 24) })) },
              ],
            }
          : {
              buttons: m.choices.map((c) => ({
                type: 'reply',
                reply: { id: c.id, title: c.title.slice(0, 20) },
              })),
            },
      },
    }
  }
  return { ...base, type: 'text', text: { preview_url: true, body: m.text } }
}

function parsed(text: string): Record<string, unknown> {
  try {
    return (JSON.parse(text) ?? {}) as Record<string, unknown>
  } catch {
    return {}
  }
}

async function answer(response: Response): Promise<Record<string, unknown>> {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const error = data.error as { code?: number; message?: string } | undefined
    throw new SendError(String(error?.code ?? response.status), error?.message ?? response.statusText)
  }
  return data
}

/** Meta's WhatsApp Cloud API with the restaurant's own number. */
export function metaWhatsApp(
  account: { phoneNumberId: string; accessToken: string },
  fetcher: typeof fetch = fetch,
  outside: typeof callOutside = callOutside,
): Provider {
  const auth = { authorization: `Bearer ${account.accessToken}` }
  const signal = () => AbortSignal.timeout(20_000)
  return {
    send: async (message) => {
      const data = await answer(
        await fetcher(`${META_API}/${encodeURIComponent(account.phoneNumberId)}/messages`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify(metaBody(message)),
          signal: signal(),
        }),
      )
      const id = (data.messages as { id?: string }[] | undefined)?.[0]?.id
      if (!id) throw new SendError('no_id', 'WhatsApp gave no message id')
      return { providerId: id }
    },
    media: async (id) => {
      const about = await answer(
        await fetcher(`${META_API}/${encodeURIComponent(id)}`, { headers: auth, signal: signal() }),
      )
      if (typeof about.url !== 'string') return null
      // Meta says where the file is. That address is taken no more on trust than one a customer typed.
      const file = await outside(about.url, { headers: auth, maxBytes: MAX_UPLOAD_BYTES })
      if (file.status !== 200) return null
      return {
        data: file.body,
        mime: String(about.mime_type ?? file.headers['content-type'] ?? 'application/octet-stream'),
      }
    },
  }
}

/**
 * An SMS gateway reached over https: POST {from, to, text} with a bearer token, answering {id}. UAE providers each have
 * their own shape, so a named one is a few lines added here once its account exists.
 */
export function httpSms(
  account: { url: string; accessToken: string },
  outside: typeof callOutside = callOutside,
): Provider {
  return {
    send: async (message) => {
      // The restaurant typed this address in.
      const response = await outside(account.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${account.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: message.sender, to: message.to, text: message.text }),
      })
      const data = parsed(response.body.toString())
      if (response.status < 200 || response.status >= 300) {
        throw new SendError(String(response.status), 'The SMS provider refused the message')
      }
      return { providerId: String(data.id ?? data.messageId ?? crypto.randomUUID()) }
    },
  }
}

export interface Sent extends Outgoing {
  channel: 'whatsapp' | 'sms'
  providerId: string
}

/** What the test provider was asked to send, newest last. Tests read it; nothing leaves the machine. */
export const testOutbox: Sent[] = []
let failNext: string | null = null
export const failNextTestSend = (code = 'test_failure') => {
  failNext = code
}

export const testProvider = (channel: 'whatsapp' | 'sms'): Provider => ({
  send: async (message) => {
    if (failNext) {
      const code = failNext
      failNext = null
      throw new SendError(code, 'The test provider was told to fail')
    }
    const providerId = `test.${crypto.randomUUID()}`
    testOutbox.push({ ...message, channel, providerId })
    if (testOutbox.length > 500) testOutbox.shift()
    return { providerId }
  },
  media: async () => null,
})
