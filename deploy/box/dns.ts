/**
 * Where the name lives. DuckDNS gives names away; Cloudflare serves a name one has bought. Both are told the address of
 * this computer in the local network, so phones there find it.
 */
import { resolveTxt } from 'node:dns/promises'
import { networkInterfaces } from 'node:os'
import type { DnsRecords } from './acme.ts'

export interface DnsProvider extends DnsRecords {
  point(name: string, address: string): Promise<void>
}

type Fetch = typeof fetch

export function duckdns(token: string, send: Fetch = fetch): DnsProvider {
  const call = async (name: string, extra: Record<string, string>) => {
    const label =
      name
        .replace(/\.duckdns\.org$/i, '')
        .split('.')
        .at(-1) ?? name
    const query = new URLSearchParams({ domains: label, token, ...extra })
    const answer = await (await send(`https://www.duckdns.org/update?${query}`)).text()
    if (!answer.startsWith('OK')) throw new Error('DuckDNS refused. Check the name and the token.')
  }
  return {
    set: (name, value) => call(name, { txt: value }),
    clear: (name) => call(name, { txt: 'none', clear: 'true' }),
    point: (name, address) => call(name, { ip: address }),
  }
}

export function cloudflare(token: string, send: Fetch = fetch): DnsProvider {
  const api = async <T>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    const response = await send(`https://api.cloudflare.com/client/v4${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const answer = (await response.json()) as { success: boolean; result: T; errors?: { message: string }[] }
    if (!answer.success)
      throw new Error(`Cloudflare refused: ${answer.errors?.[0]?.message ?? response.status}`)
    return answer.result
  }
  /** The part of the name that was bought: the longest ending Cloudflare knows. */
  const zoneOf = async (name: string) => {
    const labels = name.split('.')
    for (let from = 0; from < labels.length - 1; from++) {
      const found = await api<{ id: string }[]>(`/zones?name=${labels.slice(from).join('.')}`)
      if (found[0]) return found[0].id
    }
    throw new Error('Cloudflare does not serve this name')
  }
  const records = async (zone: string, type: string, name: string) =>
    api<{ id: string }[]>(`/zones/${zone}/dns_records?type=${type}&name=${name}`)
  const remove = async (zone: string, type: string, name: string) => {
    for (const { id } of await records(zone, type, name))
      await api(`/zones/${zone}/dns_records/${id}`, 'DELETE')
  }
  const write = async (type: string, name: string, forName: string, content: string) => {
    const zone = await zoneOf(forName)
    await remove(zone, type, name)
    await api(`/zones/${zone}/dns_records`, 'POST', { type, name, content, ttl: 60, proxied: false })
  }
  return {
    set: (name, value) => write('TXT', `_acme-challenge.${name}`, name, value),
    clear: async (name) => remove(await zoneOf(name), 'TXT', `_acme-challenge.${name}`),
    point: (name, address) => write('A', name, name, address),
  }
}

/** The address of this computer in the venue's network. */
export function localAddress(): string | null {
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
  const ipv4 = all.filter((a) => a.family === 'IPv4' && !a.internal)
  const private_ = ipv4.find((a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
  return (private_ ?? ipv4[0])?.address ?? null
}

export async function waitForRecord(name: string, value: string, tries = 40, pauseMs = 5_000): Promise<void> {
  for (let i = 0; i < tries; i++) {
    const found = await resolveTxt(`_acme-challenge.${name}`).catch(() => [])
    if (found.some((parts) => parts.join('') === value)) return
    await new Promise((resolve) => setTimeout(resolve, pauseMs))
  }
  throw new Error('The DNS record did not appear')
}
