import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { request as httpsRequest } from 'node:https'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type CertificateSetup, ensureCertificate, savedCertificate } from './certificates.ts'
import { cloudflare, duckdns } from './dns.ts'
import { openFront } from './front.ts'
import { defaults, folders, type Settings } from './settings.ts'
import { readStatus } from './status.ts'
import { startAuthority } from './test-authority.ts'
import { freePort, workFolder } from './test-support.ts'

const work = workFolder()
const at = (name: string) => path.join(work.path, name)
let authority: Awaited<ReturnType<typeof startAuthority>>

const NAME = 'palm.duckdns.org'
const pointed: string[] = []
const setup = (extra: Partial<CertificateSetup> = {}): CertificateSetup => ({
  directoryUrl: authority.directoryUrl,
  provider: {
    set: async (name, value) => void authority.records.set(name, value),
    clear: async (name) => void authority.records.delete(name),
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
  authority = await startAuthority(work.path)
})
afterAll(async () => {
  await authority.close()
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
    expect(authority.records.size).toBe(0)
    expect(pointed.at(-1)).toBe(`${NAME} 192.168.1.20`)
    expect(certificateStatus().at(-1)).toMatchObject({ ok: true })
  })

  it('is kept while it has more than a month, and renewed after', async () => {
    const before = authority.seen.orders
    await ensureCertificate(settings, setup())
    expect(authority.seen.orders).toBe(before)
    const later = new Date(Date.now() + 70 * 86_400_000)
    await ensureCertificate(settings, setup(), later)
    expect(authority.seen.orders).toBe(before + 1)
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
