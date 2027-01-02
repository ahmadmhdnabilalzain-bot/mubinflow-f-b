import type { PhoneSystem } from '@mubinflow/contracts'
import { z } from 'zod'
import { hmac, sameText } from './signatures.ts'

/**
 * One phone system reporting its calls. To add another, describe how it proves who it is and how to read what it sends.
 * The formats are written down in docs/modules/inbox.md.
 */
export interface PhoneLine {
  /** Whether the request really comes from this system. */
  genuine: (request: { headers: Record<string, unknown>; body: Buffer }, secret: string, now: Date) => boolean
  /** The call events in one request. Anything else the system sends gives none. */
  read: (body: unknown, now: Date) => CallEvent[]
}

export interface CallEvent {
  /** The system's own name for the call, the same on every event of it. */
  ref: string
  number: string
  state: 'ringing' | 'answered' | 'ended' | 'missed'
  at: Date
  durationSeconds?: number
  recordingUrl?: string
}

const header = (headers: Record<string, unknown>, name: string) => {
  const value = headers[name]
  return typeof value === 'string' ? value : ''
}

/** Five minutes either way, so a captured request cannot be played again later. */
const FRESH_MS = 5 * 60_000

const When = z.union([z.iso.datetime({ offset: true, local: true }), z.number()]).optional()
const moment = (value: string | number | undefined, now: Date) => {
  const at = value === undefined ? now : new Date(typeof value === 'number' ? value * 1_000 : value)
  return Number.isNaN(at.getTime()) ? now : at
}

const Generic = z.object({
  callId: z.string().min(1).max(100),
  from: z.string().min(1).max(30),
  event: z.enum(['ringing', 'answered', 'ended', 'missed']),
  at: When,
  durationSeconds: z.int().min(0).max(86_400).optional(),
  recordingUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional(),
})

const generic: PhoneLine = {
  genuine: ({ headers, body }, secret, now) => {
    const timestamp = header(headers, 'x-mf-timestamp')
    if (!/^\d{9,11}$/.test(timestamp)) return false
    if (Math.abs(Number(timestamp) * 1_000 - now.getTime()) > FRESH_MS) return false
    const expected = `sha256=${hmac(secret, Buffer.concat([Buffer.from(`${timestamp}.`), body]))}`
    return sameText(header(headers, 'x-mf-signature'), expected)
  },
  read: (body, now) => {
    const call = Generic.safeParse(body)
    if (!call.success) return []
    const { callId, from, event, at, durationSeconds, recordingUrl } = call.data
    return [
      {
        ref: callId,
        number: from,
        state: event,
        at: moment(at, now),
        ...(durationSeconds === undefined ? {} : { durationSeconds }),
        ...(recordingUrl ? { recordingUrl } : {}),
      },
    ]
  },
}

/**
 * 3CX (CRM integration, "ReportCall"). 3CX cannot sign, so it sends the secret in a header. The template in the docs makes it
 * send {number, type, startTime, durationSeconds, recordingUrl}, with CallType Inbound, Missed, Notanswered or Outbound.
 */
const ThreeCx = z.object({
  number: z.string().min(1).max(30),
  type: z.string().max(30),
  startTime: z.string().max(40).optional(),
  durationSeconds: z.coerce.number().int().min(0).max(86_400).optional(),
  callId: z.string().max(100).optional(),
  recordingUrl: z.string().max(500).optional(),
})
const threeCx: PhoneLine = {
  genuine: ({ headers }, secret) => sameText(header(headers, 'x-mf-key'), secret),
  read: (body, now) => {
    const call = ThreeCx.safeParse(body)
    if (!call.success) return []
    const { number, type, startTime, durationSeconds, callId, recordingUrl } = call.data
    const kind = type.toLowerCase()
    const state =
      kind === 'ringing'
        ? 'ringing'
        : kind === 'inbound'
          ? 'ended'
          : kind === 'missed' || kind === 'notanswered'
            ? 'missed'
            : null
    // Outbound calls are not calls to answer.
    if (!state) return []
    // UAE time is what a venue's phone system shows.
    const at = moment(
      startTime && !/[Z+]/.test(startTime) ? `${startTime.replace(' ', 'T')}+04:00` : startTime,
      now,
    )
    return [
      {
        ref: callId || `3cx:${number}:${startTime ?? Math.floor(now.getTime() / 60_000)}`,
        number,
        state,
        at,
        ...(durationSeconds === undefined ? {} : { durationSeconds }),
        ...(recordingUrl?.startsWith('http') ? { recordingUrl } : {}),
      },
    ]
  },
}

/**
 * Yeastar P-Series webhooks. Signed with X-Signature: base64 HMAC-SHA256 of the body. The event 30011 "call status changed"
 * carries its details as a JSON string in "msg".
 */
const Yeastar = z.object({ type: z.number(), msg: z.string() })
const Members = z.object({
  call_id: z.string(),
  members: z.array(
    z.object({
      inbound: z.object({ from: z.string(), member_status: z.string() }).optional(),
    }),
  ),
})
const yeastar: PhoneLine = {
  genuine: ({ headers, body }, secret) =>
    sameText(header(headers, 'x-signature'), hmac(secret, body, 'base64')),
  read: (body, now) => {
    const outer = Yeastar.safeParse(body)
    if (!outer.success || outer.data.type !== 30_011) return []
    let inner: unknown
    try {
      inner = JSON.parse(outer.data.msg)
    } catch {
      return []
    }
    const call = Members.safeParse(inner)
    if (!call.success) return []
    return call.data.members.flatMap(({ inbound }) => {
      if (!inbound) return []
      const status = inbound.member_status.toUpperCase()
      const state =
        status === 'RING' || status === 'ALERT'
          ? 'ringing'
          : status === 'ANSWER' || status === 'ANSWERED'
            ? 'answered'
            : status === 'BYE'
              ? 'ended'
              : null
      return state ? [{ ref: call.data.call_id, number: inbound.from, state, at: now }] : []
    })
  },
}

/**
 * A caller ID box on an ordinary telephone line. It writes lines such as "NMBR = 0501234567" to a serial port, the form
 * caller ID modems use; the bridge posts each one as {text}. The box knows only that somebody rings, not whether the
 * call was answered, so people mark that on the screen. It cannot sign, so the bridge sends the secret in a header.
 */
const Box = z.object({ text: z.string().max(500) })
const box: PhoneLine = {
  genuine: ({ headers }, secret) => sameText(header(headers, 'x-mf-key'), secret),
  read: (body, now) => {
    const heard = Box.safeParse(body)
    // "P" and "O" stand for a withheld number and one from abroad that the line did not pass on.
    const number = heard.success ? /\bNMBR\s*[=:]\s*(\+?[0-9]{4,20})/.exec(heard.data.text)?.[1] : undefined
    // Boxes repeat the number between rings: within a minute it is one call.
    return number
      ? [{ ref: `box:${number}:${Math.floor(now.getTime() / 60_000)}`, number, state: 'ringing', at: now }]
      : []
  },
}

export const PHONE_LINES: Record<PhoneSystem, PhoneLine> = { generic, '3cx': threeCx, yeastar, box }
