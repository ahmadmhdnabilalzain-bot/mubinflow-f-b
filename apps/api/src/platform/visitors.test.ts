import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../test/harness.ts'

/** How many more requests an address has, as the server counts them. */
async function remaining(t: TestApp, branchId: string, forwardedFor: string): Promise<number> {
  const response = await t.app.http.inject({
    url: `/api/reservations/public/${branchId}`,
    remoteAddress: '10.0.0.1',
    headers: { 'x-forwarded-for': forwardedFor, 'x-forwarded-proto': 'https' },
  })
  return Number(response.headers['x-ratelimit-remaining'])
}

describe('whose word counts about a visitor', () => {
  let direct: TestApp
  let behindProxy: TestApp
  beforeAll(async () => {
    ;[direct, behindProxy] = await Promise.all([
      createTestApp(),
      createTestApp({ publicUrl: 'https://app.example.com' }),
    ])
  })
  afterAll(() => Promise.all([direct.close(), behindProxy.close()]))

  it('ignores a made-up address on a server people reach directly', async () => {
    const branch = crypto.randomUUID()
    const first = await remaining(direct, branch, '1.1.1.1')
    expect(await remaining(direct, branch, '2.2.2.2')).toBe(first - 1)
  })

  it('believes its own proxy, and not what the visitor wrote before it', async () => {
    const branch = crypto.randomUUID()
    const first = await remaining(behindProxy, branch, '9.9.9.1, 5.5.5.5')
    expect(await remaining(behindProxy, branch, '9.9.9.2, 5.5.5.5')).toBe(first - 1)
    expect(await remaining(behindProxy, branch, '9.9.9.1, 6.6.6.6')).toBe(first)
  })
})
