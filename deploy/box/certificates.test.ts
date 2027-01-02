import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, type JsonWebKey, verify, X509Certificate } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { request as httpsRequest } from 'node:https'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { thumbprint } from './acme.ts'
import { type CertificateSetup, ensureCertificate, savedCertificate } from './certificates.ts'
import { cloudflare, duckdns } from './dns.ts'
import { openFront } from './front.ts'
import { defaults, folders, type Settings } from './settings.ts'
import { readStatus } from './status.ts'
import { freePort, workFolder } from './test-support.ts'

/**
 * A certificate authority of our own that speaks ACME the way Let's Encrypt does: it checks every signature, reads the
 * DNS record before it agrees, checks the request with openssl and signs it with openssl.
 */
const work = workFolder()
const at = (name: string) => path.join(work.path, name)
const records = new Map<string, string>()
const seen = { orders: 0, badNonceOnce: true }
let authority: Server
let directoryUrl = ''

const openssl = (...args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' })
const decode = (text: string) => JSON.parse(Buffer.from(text, 'base64url').toString() || 'null')

function startAuthority(): Promise<void> {
  openssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '3650',
    '-subj',
    '/CN=Test Authority',
    '-keyout',
    at('ca.key'),
    '-out',
    at('ca.pem'),
  )
  let nonce = 0
  const accounts = new Map<string, JsonWebKey>()
  const token = 'tok-123'
  let state = { authorization: 'pending', order: 'pending', name: '', cert: '' }
  let base = ''
  authority = createServer(async (request, response) => {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'replay-nonce': `n${++nonce}`, ...headers })
      response.end(typeof body === 'string' ? body : JSON.stringify(body))
    }
    if (request.url === '/directory') {
      return send(200, {
        newNonce: `${base}/nonce`,
        newAccount: `${base}/account`,
        newOrder: `${base}/order`,
      })
    }
    if (request.url === '/nonce') return send(200, '')
    let raw = ''
    for await (const chunk of request) raw += chunk
    const message = JSON.parse(raw) as { protected: string; payload: string; signature: string }
    const header = decode(message.protected)
    const jwk = header.jwk ?? accounts.get(header.kid)
    const good = verify(
      'sha256',
      Buffer.from(`${message.protected}.${message.payload}`),
      { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
      Buffer.from(message.signature, 'base64url'),
    )
    if (!good || header.url !== `${base}${request.url}`) return send(403, { detail: 'bad signature' })
    if (seen.badNonceOnce) {
      seen.badNonceOnce = false
      return send(400, { type: 'urn:ietf:params:acme:error:badNonce' })
    }
    const payload = message.payload ? decode(message.payload) : undefined
    const order = () => ({
      status: state.order,
      authorizations: [`${base}/authz`],
      finalize: `${base}/finalize`,
      ...(state.cert ? { certificate: `${base}/cert` } : {}),
    })
    if (request.url === '/account') {
      accounts.set(`${base}/account/1`, jwk)
      return send(201, {}, { location: `${base}/account/1` })
    }
    if (request.url === '/order') {
      seen.orders += 1
      state = { authorization: 'pending', order: 'pending', name: payload.identifiers[0].value, cert: '' }
      return send(201, order(), { location: `${base}/order/1` })
    }
    if (request.url === '/order/1') return send(200, order())
    if (request.url === '/authz') {
      return send(200, {
        status: state.authorization,
        challenges: [{ type: 'dns-01', url: `${base}/challenge`, token }],
      })
    }
    if (request.url === '/challenge') {
      const expected = createHash('sha256')
        .update(`${token}.${thumbprint(createPublicKey({ key: jwk, format: 'jwk' }))}`)
        .digest('base64url')
      state.authorization = records.get(state.name) === expected ? 'valid' : 'invalid'
      return send(200, {})
    }
    if (request.url === '/finalize') {
      if (state.authorization !== 'valid') return send(403, { detail: 'not proven' })
      writeFileSync(at('request.der'), Buffer.from(payload.csr, 'base64url'))
      openssl('req', '-inform', 'DER', '-in', at('request.der'), '-verify', '-noout')
      writeFileSync(at('extensions'), `subjectAltName=DNS:${state.name}\n`)
      openssl(
        'x509',
        '-req',
        '-inform',
        'DER',
        '-in',
        at('request.der'),
        '-CA',
        at('ca.pem'),
        '-CAkey',
        at('ca.key'),
        '-CAcreateserial',
        '-days',
        '90',
        '-extfile',
        at('extensions'),
        '-out',
        at('issued.pem'),
      )
      state.order = 'valid'
      state.cert = readFileSync(at('issued.pem'), 'utf8')
      return send(200, order())
    }
    if (request.url === '/cert') return send(200, state.cert)
    return send(404, { detail: 'unknown' })
  })
  return new Promise((resolve) => {
    authority.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${(authority.address() as { port: number }).port}`
      directoryUrl = `${base}/directory`
      resolve()
    })
  })
}

const NAME = 'palm.duckdns.org'
const pointed: string[] = []
const setup = (extra: Partial<CertificateSetup> = {}): CertificateSetup => ({
  directoryUrl,
  provider: {
    set: async (name, value) => void records.set(name, value),
    clear: async (name) => void records.delete(name),
    point: async (name, address) => void pointed.push(`${name} ${address}`),
  },
  visible: async () => undefined,
  address: () => '192.168.1.20',
  pauseMs: 10,
  ...extra,
})
let settings: Settings

beforeAll(async () => {
  settings = { ...defaults(at('home')), httpsName: NAME }
  await startAuthority()
})
afterAll(async () => {
  await new Promise((resolve) => authority.close(resolve))
  work.remove()
})

const certificateStatus = () =>
  readStatus(folders(settings.home).status).filter((l) => l.kind === 'certificate')

describe('the certificate for https', () => {
  it('says so when the name cannot be proven', async () => {
    const wrong = setup()
    wrong.provider.set = async () => undefined
    expect(await ensureCertificate(settings, wrong)).toBeNull()
    expect(certificateStatus().at(-1)).toMatchObject({ ok: false })
  })

  it('is got by writing a DNS record, and the computer points the name at itself', async () => {
    const issued = await ensureCertificate(settings, setup())
    const read = new X509Certificate(issued?.cert ?? '')
    expect(read.checkHost(NAME)).toBe(NAME)
    expect(read.verify(new X509Certificate(readFileSync(at('ca.pem'))).publicKey)).toBe(true)
    expect(records.size).toBe(0)
    expect(pointed.at(-1)).toBe(`${NAME} 192.168.1.20`)
    expect(certificateStatus().at(-1)).toMatchObject({ ok: true })
  })

  it('is kept while it has more than a month, and renewed after', async () => {
    const before = seen.orders
    await ensureCertificate(settings, setup())
    expect(seen.orders).toBe(before)
    const later = new Date(Date.now() + 70 * 86_400_000)
    await ensureCertificate(settings, setup(), later)
    expect(seen.orders).toBe(before + 1)
  })

  it('goes on with the old one when renewing fails', async () => {
    const old = savedCertificate(settings)
    const down = setup({ directoryUrl: 'http://127.0.0.1:9/directory' })
    const kept = await ensureCertificate(settings, down, new Date(Date.now() + 70 * 86_400_000))
    expect(kept?.cert).toBe(old?.cert)
    expect(certificateStatus().at(-1)?.ok).toBe(false)
  })

  it('serves phones over https at the front door, and live updates with it', async () => {
    const app = createServer((request, response) => {
      response.end(
        JSON.stringify({
          proto: request.headers['x-forwarded-proto'],
          for: request.headers['x-forwarded-for'],
        }),
      )
    })
    app.on('upgrade', (_request, socket) =>
      socket.end('HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n'),
    )
    const [target, httpPort, httpsPort] = await Promise.all([freePort(), freePort(), freePort()])
    await new Promise<void>((resolve) => app.listen(target, '127.0.0.1', resolve))
    const front = await openFront({ target, httpPort, httpsPort, host: '127.0.0.1' })
    await front.secure(savedCertificate(settings) ?? { key: '', cert: '' })

    const over = (servername: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const onward = httpsRequest(
          { host: '127.0.0.1', port: httpsPort, servername, ca: readFileSync(at('ca.pem')), headers },
          (reply) => {
            let body = ''
            reply.on('data', (chunk) => {
              body += chunk
            })
            reply.on('end', () => resolve({ status: reply.statusCode ?? 0, body }))
          },
        )
        onward.on('error', reject)
        onward.end()
      })
    // The certificate is accepted for the name, and what a visitor claims about itself is thrown away.
    const answer = await over(NAME, { 'x-forwarded-for': '1.2.3.4', 'x-forwarded-proto': 'http' })
    expect(JSON.parse(answer.body)).toEqual({ proto: 'https', for: '127.0.0.1' })
    await expect(over('someone-else.duckdns.org')).rejects.toThrow()
    const upgraded = await fetch(`http://127.0.0.1:${httpPort}/`)
    expect(await upgraded.json()).toMatchObject({ proto: 'http' })

    await new Promise((resolve) => app.close(resolve))
    app.closeAllConnections()
    const away = await fetch(`http://127.0.0.1:${httpPort}/`)
    expect(away.status).toBe(503)
    expect(await away.text()).toContain('Starting')
    await front.close()
  })
})

describe('the name services', () => {
  it('asks DuckDNS the way it wants to be asked', async () => {
    const asked: string[] = []
    const send = (async (url: string) => {
      asked.push(url)
      return new Response('OK')
    }) as typeof fetch
    const dns = duckdns('secret-token', send)
    await dns.set('palm.duckdns.org', 'value')
    await dns.point('palm.duckdns.org', '192.168.1.20')
    expect(asked).toEqual([
      'https://www.duckdns.org/update?domains=palm&token=secret-token&txt=value',
      'https://www.duckdns.org/update?domains=palm&token=secret-token&ip=192.168.1.20',
    ])
    const refused = duckdns('no', (async () => new Response('KO')) as typeof fetch)
    await expect(refused.set('palm.duckdns.org', 'v')).rejects.toThrow('DuckDNS refused')
  })

  it('writes a record in a Cloudflare zone, replacing the one before', async () => {
    const asked: string[] = []
    const send = (async (url: string, init: RequestInit) => {
      const path = url.replace('https://api.cloudflare.com/client/v4', '')
      asked.push(`${init.method} ${path}`)
      const result = path.startsWith('/zones?name=venue.example.com')
        ? []
        : path.startsWith('/zones?name=')
          ? [{ id: 'z1' }]
          : path.includes('dns_records?')
            ? [{ id: 'old' }]
            : {}
      return Response.json({ success: true, result })
    }) as typeof fetch
    await cloudflare('t', send).point('venue.example.com', '10.0.0.5')
    expect(asked).toEqual([
      'GET /zones?name=venue.example.com',
      'GET /zones?name=example.com',
      'GET /zones/z1/dns_records?type=A&name=venue.example.com',
      'DELETE /zones/z1/dns_records/old',
      'POST /zones/z1/dns_records',
    ])
  })
})
