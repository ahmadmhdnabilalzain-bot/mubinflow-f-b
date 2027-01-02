import { z } from 'zod'
import { hmac, sameText } from './signatures.ts'

/** Reads what Meta's WhatsApp Cloud API sends to the webhook. Unknown parts are passed over. */

export const signedByMeta = (body: Buffer, header: unknown, appSecret: string) =>
  typeof header === 'string' && sameText(header, `sha256=${hmac(appSecret, body)}`)

const Incoming = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ payload: z.string().optional(), text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ id: z.string(), title: z.string() }).optional(),
      list_reply: z.object({ id: z.string(), title: z.string() }).optional(),
    })
    .optional(),
  image: z
    .object({ id: z.string(), mime_type: z.string().optional(), caption: z.string().optional() })
    .optional(),
  audio: z.object({ id: z.string(), mime_type: z.string().optional() }).optional(),
  video: z.object({ id: z.string(), caption: z.string().optional() }).optional(),
  document: z
    .object({ id: z.string(), mime_type: z.string().optional(), filename: z.string().optional() })
    .optional(),
})

const Status = z.object({
  id: z.string(),
  status: z.string(),
  errors: z.array(z.object({ code: z.number().optional() })).optional(),
})

const Hook = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            contacts: z
              .array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() }))
              .optional(),
            messages: z.array(z.unknown()).optional(),
            statuses: z.array(z.unknown()).optional(),
          }),
        }),
      ),
    }),
  ),
})

export interface IncomingMessage {
  id: string
  /** International number with a plus. */
  from: string
  name: string | null
  at: Date
  kind: 'text' | 'button' | 'image' | 'audio' | 'video' | 'document' | 'other'
  text: string
  button: string | null
  media: { id: string; mime: string | null } | null
}

export interface WhatsAppEvents {
  messages: IncomingMessage[]
  statuses: { id: string; status: 'sent' | 'delivered' | 'read' | 'failed'; code: string | null }[]
}

function readMessage(raw: unknown, names: Map<string, string>): IncomingMessage | null {
  const parsed = Incoming.safeParse(raw)
  if (!parsed.success) return null
  const m = parsed.data
  const reply = m.interactive?.button_reply ?? m.interactive?.list_reply
  const media = m.image ?? m.audio ?? m.video ?? m.document
  const kind =
    reply || m.button
      ? 'button'
      : ((['text', 'image', 'audio', 'video', 'document'] as const).find((k) => k === m.type) ?? 'other')
  return {
    id: m.id,
    from: `+${m.from.replace(/^\+/, '')}`,
    name: names.get(m.from)?.slice(0, 120) ?? null,
    at: new Date(Number(m.timestamp) * 1_000),
    kind,
    text: (
      m.text?.body ??
      reply?.title ??
      m.button?.text ??
      m.image?.caption ??
      m.video?.caption ??
      m.document?.filename ??
      ''
    ).slice(0, 4_000),
    button: reply?.id ?? m.button?.payload ?? null,
    media: media ? { id: media.id, mime: 'mime_type' in media ? (media.mime_type ?? null) : null } : null,
  }
}

/** Only what arrived for this number of ours. One app can serve several numbers. */
export function readHook(body: unknown, phoneNumberId: string): WhatsAppEvents {
  const out: WhatsAppEvents = { messages: [], statuses: [] }
  const hook = Hook.safeParse(body)
  if (!hook.success) return out
  for (const { value } of hook.data.entry.flatMap((e) => e.changes)) {
    if (value.metadata && value.metadata.phone_number_id !== phoneNumberId) continue
    const names = new Map(
      value.contacts?.flatMap((c) => (c.profile ? [[c.wa_id, c.profile.name] as const] : [])),
    )
    for (const raw of value.messages ?? []) {
      const message = readMessage(raw, names)
      if (message) out.messages.push(message)
    }
    for (const raw of value.statuses ?? []) {
      const s = Status.safeParse(raw)
      if (!s.success) continue
      const status = (['sent', 'delivered', 'read', 'failed'] as const).find((x) => x === s.data.status)
      if (status)
        out.statuses.push({ id: s.data.id, status, code: s.data.errors?.[0]?.code?.toString() ?? null })
    }
  }
  return out
}
