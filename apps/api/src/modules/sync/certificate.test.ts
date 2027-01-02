import { X509Certificate } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { useCloudCertificate } from '../../../../../deploy/box/certificates.ts'
import { startAuthority } from '../../../../../deploy/box/test-authority.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { setVenueDns } from './index.ts'

/**
 * https in a venue with nothing to set up there: the cloud has a domain for venues, the venue gets a name and a
 * certificate for it, and its private key never leaves it.
 */
const work = mkdtempSync(path.join(tmpdir(), 'mf-cert-'))
const certificates = path.join(work, 'venue')
const file = path.join(certificates, 'cloud-certificate.json')
const pointed: string[] = []
let authority: Awaited<ReturnType<typeof startAuthority>>
let servers: Awaited<ReturnType<typeof createTwoServers>>

beforeAll(async () => {
  authority = await startAuthority(work)
  process.env.MF_LAN_ADDRESS = '192.168.1.40'
  servers = await createTwoServers(
    {},
    {
      cloudEnv: { MF_VENUE_DOMAIN: 'venues.example.com', MF_ACME_DIRECTORY: authority.directoryUrl },
      venueEnv: { MF_CERT_DIR: certificates },
    },
  )
  setVenueDns(servers.cloud.app.services, {
    provider: {
      set: async (name, value) => void authority.records.set(name, value),
      clear: async (name) => void authority.records.delete(name),
      point: async (name, address) => void pointed.push(`${name} ${address}`),
    },
    visible: async () => undefined,
    pauseMs: 10,
  })
  await servers.connect()
}, 60_000)

afterAll(async () => {
  delete process.env.MF_LAN_ADDRESS
  await servers.close()
  await authority.close()
  rmSync(work, { recursive: true, force: true })
})

describe('a certificate from the cloud', () => {
  it('arrives at the venue by itself, for a name under the domain pointed at the venue', async () => {
    await until('the certificate', async () => existsSync(file), 30_000)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { name: string; cert: string; key: string }
    expect(saved.name).toMatch(/^v[0-9a-f]{20}\.venues\.example\.com$/)
    const read = new X509Certificate(saved.cert)
    expect(read.checkHost(saved.name)).toBe(saved.name)
    expect(read.verify(new X509Certificate(readFileSync(authority.caFile)).publicKey)).toBe(true)
    expect(pointed).toContain(`${saved.name} 192.168.1.40`)
    expect(authority.seen.orders).toBe(1)
  }, 40_000)

  it('is taken into use by the front door, which says which address phones open', async () => {
    const used: string[] = []
    const status = path.join(work, 'status')
    const take = async ({ cert }: { cert: string }) => void used.push(cert)
    const first = await useCloudCertificate(certificates, status, take, { cert: '', noted: 0 })
    await useCloudCertificate(certificates, status, take, first)
    expect(used).toHaveLength(1)
    const lines = readFileSync(path.join(status, 'status.jsonl'), 'utf8').trim().split('\n')
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? '').detail).toMatch(/^\d{4}-.*Z v[0-9a-f]{20}\.venues\.example\.com$/)
  })

  it('and the records of a restore are refused to anybody without a venue token', async () => {
    for (const address of ['certificate', 'recover', 'recovered']) {
      for (const authorization of ['', 'Bearer nobody']) {
        const answer = await servers.cloud.app.http.inject({
          method: 'POST',
          url: `/api/sync/node/${address}`,
          headers: authorization ? { authorization } : {},
          payload: { address: '192.168.1.40', recover: crypto.randomUUID(), changes: [] },
        })
        expect(`${address} ${answer.statusCode}`).toBe(`${address} 401`)
      }
    }
  })

  it('is refused to a server the cloud does not know, and to an address outside a venue', async () => {
    const ask = (body: object, authorization?: string) =>
      servers.cloud.app.http.inject({
        method: 'POST',
        url: '/api/sync/node/certificate',
        headers: authorization ? { authorization } : {},
        payload: body,
      })
    expect((await ask({ address: '192.168.1.40' })).statusCode).toBe(401)
    expect((await ask({ address: '8.8.8.8' }, 'Bearer nobody')).statusCode).toBeGreaterThanOrEqual(400)
    expect(pointed.some((p) => p.endsWith('8.8.8.8'))).toBe(false)
  })
})
