import { readdirSync } from 'node:fs'
import type { ConnectorField, ConnectorInfo, Words } from '@mubinflow/contracts'
import { callOutside } from '../outside.ts'

/**
 * What every outside company declares about itself, whatever it does: text messages, email, riders, delivery apps. One
 * file declares one company; its folder is the list.
 */
export interface Connector {
  /** Lower case, digits and "_". Stored with the account: never change it. */
  id: string
  name: Words
  fields: ConnectorField[]
  abilities: string[]
  confirmed: boolean
  note?: Words
  partnerOnly?: boolean
  /** Where the interface was taken from, with the date it was read, and what could not be confirmed. */
  sources: string[]
}

export async function companiesIn<T extends Connector>(folder: URL): Promise<readonly T[]> {
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .sort()
  const modules = await Promise.all(
    files.map((name) => import(new URL(name, folder).href) as Promise<{ default: T }>),
  )
  return modules.map((m) => m.default)
}

export const infoOf = ({
  id,
  name,
  fields,
  abilities,
  confirmed,
  note,
  partnerOnly,
}: Connector): ConnectorInfo => ({
  id,
  name,
  fields,
  abilities,
  confirmed,
  ...(note ? { note } : {}),
  ...(partnerOnly ? { partnerOnly } : {}),
})

export const missingFields = (company: Connector, values: Record<string, string>): string[] =>
  company.fields.filter((f) => f.required && !values[f.key]).map((f) => f.key)

/** A field of an account, in both languages. */
export const field = (
  key: string,
  en: string,
  ar: string,
  more: { secret?: boolean; required?: boolean; hint?: Words; options?: ConnectorField['options'] } = {},
): ConnectorField => ({
  key,
  label: { en, ar },
  secret: more.secret ?? false,
  required: more.required ?? true,
  ...(more.hint ? { hint: more.hint } : {}),
  ...(more.options ? { options: more.options } : {}),
})

export interface Request {
  method?: 'GET' | 'POST' | 'PUT'
  headers?: Record<string, string>
  body?: string
}

export interface Answer {
  status: number
  headers: Record<string, string | string[] | undefined>
  text: string
}

/** How a driver reaches its company. Tests put a stand-in here; nothing else goes out. */
export type Transport = (url: string, request: Request) => Promise<Answer>

/** Only https, only public addresses, a time limit and a limit on the answer, whoever typed the address. */
export const outsideTransport: Transport = async (url, request) => {
  const response = await callOutside(url, { ...request, timeoutMs: 15_000 })
  return { status: response.status, headers: response.headers, text: response.body.toString() }
}

export const ok = (answer: Answer) => answer.status >= 200 && answer.status < 300

/** The answer as JSON, or an empty object where it is not. */
export function json(answer: Answer): Record<string, unknown> {
  try {
    const value = JSON.parse(answer.text) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const form = (values: Record<string, string>) => new URLSearchParams(values).toString()
export const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
