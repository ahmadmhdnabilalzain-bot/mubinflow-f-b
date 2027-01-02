import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import type { IncomingMessage } from 'node:http'
import { request as httpsRequest, type RequestOptions } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

/**
 * Calls an address that somebody outside this system chose: one a customer typed in, or one another company answered
 * with. Our server sits in a network with a database and a cloud's own services in it, so such an address must never
 * reach them. Use this, not fetch, for every address that is not written in our code.
 *
 * https only, no name or password in the address, no redirects, a time limit and a limit on the answer. The name is
 * resolved as part of connecting and every address it gives must be public, so a name cannot answer one way when it is
 * checked and another when it is used.
 */

export type RefusalReason = 'invalid' | 'not_https' | 'credentials' | 'private' | 'redirect'

/** The address was not called, or what it answered with was not followed. */
export class RefusedAddress extends Error {
  readonly reason: RefusalReason
  constructor(reason: RefusalReason) {
    super(`This address is not allowed: ${reason}`)
    this.reason = reason
  }
}

const v4 = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], // this network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, where clouds answer about their machines
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and broadcast
] as const) {
  v4.addSubnet(net, bits, 'ipv4')
}

/**
 * For IPv6 it is safer to say what is allowed: global unicast, 2000::/3. That leaves out loopback, link-local, private,
 * multicast, and every way of writing an IPv4 address inside (::ffff:, ::, 64:ff9b::).
 */
const v6Global = new BlockList()
v6Global.addSubnet('2000::', 3, 'ipv6')
const v6Special = new BlockList()
for (const [net, bits] of [
  ['2001::', 23], // protocol assignments, with Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4, an IPv4 address inside
  ['3fff::', 20], // documentation
] as const) {
  v6Special.addSubnet(net, bits, 'ipv6')
}

/** True for an address on the open internet. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !v4.check(address, 'ipv4')
  if (family === 6) return v6Global.check(address, 'ipv6') && !v6Special.check(address, 'ipv6')
  return false
}

export type Resolve = (
  hostname: string,
  done: (error: Error | null, addresses: LookupAddress[]) => void,
) => void

const systemResolve: Resolve = (hostname, done) => dnsLookup(hostname, { all: true, verbatim: true }, done)

/** What the socket uses to turn the name into an address. */
export function publicOnly(resolve: Resolve = systemResolve): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, (error, addresses) => {
      const first = addresses?.[0]
      if (error || !first) return callback(error ?? new RefusedAddress('invalid'), '', 4)
      if (!addresses.every((a) => isPublicAddress(a.address)))
        return callback(new RefusedAddress('private'), '', 4)
      if (options.all) (callback as (e: null, all: LookupAddress[]) => void)(null, addresses)
      else callback(null, first.address, first.family)
    })
  }
}

/** What can be told from the address as written. A bare IP never reaches the lookup, so it is judged here. */
export function checkAddress(address: string): URL {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    throw new RefusedAddress('invalid')
  }
  if (url.protocol !== 'https:') throw new RefusedAddress('not_https')
  if (url.username || url.password) throw new RefusedAddress('credentials')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && !isPublicAddress(host)) throw new RefusedAddress('private')
  return url
}

/** The same, and also what the name points to now. For saying so when an address is typed in; calling checks again. */
export async function checkAddressAndName(address: string, resolve: Resolve = systemResolve): Promise<void> {
  const url = checkAddress(address)
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return
  await new Promise<void>((done, refuse) => {
    resolve(url.hostname, (error, addresses) => {
      // A name that does not answer today is not a danger. The call itself will say.
      if (!error && !addresses.every((a) => isPublicAddress(a.address))) refuse(new RefusedAddress('private'))
      else done()
    })
  })
}

export interface OutsideCall {
  method?: 'GET' | 'POST' | 'PUT'
  headers?: Record<string, string>
  body?: string | Buffer
  timeoutMs?: number
  /** The largest answer that is taken. */
  maxBytes?: number
  /** For tests. */
  resolve?: Resolve
  request?: typeof httpsRequest
}

export interface OutsideAnswer {
  status: number
  headers: IncomingMessage['headers']
  body: Buffer
}

export async function callOutside(address: string, call: OutsideCall = {}): Promise<OutsideAnswer> {
  const url = checkAddress(address)
  const maxBytes = call.maxBytes ?? 1_000_000
  const options: RequestOptions = {
    method: call.method ?? 'GET',
    headers: {
      ...call.headers,
      ...(call.body === undefined ? {} : { 'content-length': String(Buffer.byteLength(call.body)) }),
    },
    lookup: publicOnly(call.resolve),
    // A connection of its own: one kept open from before would skip the lookup.
    agent: false,
    // Covers the whole call, not only silence on the line.
    signal: AbortSignal.timeout(call.timeoutMs ?? 20_000),
  }
  return new Promise((done, fail) => {
    const request = (call.request ?? httpsRequest)(url, options, (response) => {
      const status = response.statusCode ?? 0
      const stop = (error: Error) => {
        fail(error)
        response.destroy()
      }
      if (status >= 300 && status < 400) return stop(new RefusedAddress('redirect'))
      const parts: Buffer[] = []
      let size = 0
      response.on('data', (part: Buffer) => {
        size += part.length
        if (size > maxBytes) return stop(new Error('The answer is too large'))
        parts.push(part)
      })
      response.on('end', () => done({ status, headers: response.headers, body: Buffer.concat(parts) }))
      response.on('error', fail)
    })
    request.on('error', fail)
    request.end(call.body)
  })
}
