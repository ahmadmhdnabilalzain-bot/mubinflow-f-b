import { EventEmitter } from 'node:events'
import type { request as httpsRequest } from 'node:https'
import { describe, expect, it, vi } from 'vitest'
import {
  callOutside,
  checkAddress,
  checkAddressAndName,
  isPublicAddress,
  publicOnly,
  type Resolve,
} from './outside.ts'

const answers =
  (...addresses: string[]): Resolve =>
  (_name, done) =>
    done(
      null,
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    )

/** What the socket is given for a name, through the lookup the call hands to node:https. */
const look = (resolve: Resolve) =>
  new Promise<string>((done, fail) => {
    publicOnly(resolve)('sms.example.com', {}, (error, address) =>
      error ? fail(error) : done(String(address)),
    )
  })

/** Stands for node:https: answers once with this status and body, without a network. */
function transport(status: number, body = '', headers: Record<string, string> = {}) {
  return vi.fn((_url: unknown, _options: unknown, onResponse: (r: unknown) => void) => {
    const request = Object.assign(new EventEmitter(), {
      end: () => {
        const response = Object.assign(new EventEmitter(), {
          statusCode: status,
          headers,
          destroy: () => {},
        })
        onResponse(response)
        if (body) response.emit('data', Buffer.from(body))
        response.emit('end')
      },
    })
    return request
  }) as unknown as typeof httpsRequest & ReturnType<typeof vi.fn>
}

describe('which addresses are on the open internet', () => {
  it.each([
    ['this network', '0.1.2.3'],
    ['loopback', '127.0.0.1'],
    ['private 10', '10.2.3.4'],
    ['private 172', '172.31.255.255'],
    ['private 192', '192.168.1.1'],
    ['link-local, the cloud metadata', '169.254.169.254'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['protocol assignments', '192.0.0.8'],
    ['documentation', '203.0.113.9'],
    ['benchmarking', '198.19.0.1'],
    ['multicast', '224.0.0.1'],
    ['reserved', '240.0.0.1'],
    ['broadcast', '255.255.255.255'],
    ['IPv6 unspecified', '::'],
    ['IPv6 loopback', '::1'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 private', 'fd12:3456::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv4 mapped into IPv6', '::ffff:127.0.0.1'],
    ['the same in hex', '::ffff:a9fe:a9fe'],
    ['IPv4 through NAT64', '64:ff9b::a00:1'],
    ['IPv4 through 6to4', '2002:7f00:1::1'],
    ['Teredo', '2001::1'],
    ['IPv6 documentation', '2001:db8::1'],
    ['not an address', 'localhost'],
  ])('refuses %s', (_name, address) => {
    expect(isPublicAddress(address)).toBe(false)
  })

  it.each(['1.1.1.1', '100.128.0.1', '172.32.0.1', '2606:4700:4700::1111'])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })
})

describe('an address somebody typed in', () => {
  it.each([
    ['http://sms.example.com', 'not_https'],
    ['file:///etc/passwd', 'not_https'],
    ['https://user:secret@sms.example.com', 'credentials'],
    ['https://127.0.0.1/send', 'private'],
    ['https://2130706433/send', 'private'],
    ['https://0x7f.1/send', 'private'],
    ['https://[::1]/send', 'private'],
    ['https://[::ffff:10.0.0.1]/send', 'private'],
    ['https://169.254.169.254/latest/meta-data', 'private'],
    ['nonsense', 'invalid'],
  ])('refuses %s', async (address, reason) => {
    expect(() => checkAddress(address)).toThrow(reason)
    const request = transport(200)
    await expect(callOutside(address, { request })).rejects.toMatchObject({ reason })
    expect(request).not.toHaveBeenCalled()
  })

  it('refuses a name that resolves to a private address, also when only one of several does', async () => {
    await expect(look(answers('10.0.0.5'))).rejects.toMatchObject({ reason: 'private' })
    await expect(look(answers('93.184.216.34', '::1'))).rejects.toMatchObject({ reason: 'private' })
    await expect(checkAddressAndName('https://sms.example.com', answers('127.0.0.1'))).rejects.toMatchObject({
      reason: 'private',
    })
  })

  it('refuses it at the moment of connecting, whatever it answered before', async () => {
    // The real node:https, with a name that now points at this machine. Nothing is connected to.
    await expect(
      callOutside('https://rebound.example.com/send', { resolve: answers('127.0.0.1') }),
    ).rejects.toMatchObject({ reason: 'private' })
  })

  it('allows a public one and hands the socket that address', async () => {
    expect(await look(answers('93.184.216.34'))).toBe('93.184.216.34')
    const request = transport(200, '{"id":"1"}')
    const result = await callOutside('https://sms.example.com/send', {
      method: 'POST',
      body: '{}',
      request,
    })
    expect(result).toMatchObject({ status: 200 })
    expect(result.body.toString()).toBe('{"id":"1"}')
    expect(request.mock.calls[0]?.[1]).toMatchObject({ agent: false, lookup: expect.any(Function) })
  })

  it('does not follow a redirect', async () => {
    const request = transport(302, '', { location: 'https://169.254.169.254/' })
    await expect(callOutside('https://sms.example.com/', { request })).rejects.toMatchObject({
      reason: 'redirect',
    })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('stops reading an answer that is too large', async () => {
    const request = transport(200, 'x'.repeat(101))
    await expect(callOutside('https://files.example.com/', { request, maxBytes: 100 })).rejects.toThrow(
      'too large',
    )
  })
})
