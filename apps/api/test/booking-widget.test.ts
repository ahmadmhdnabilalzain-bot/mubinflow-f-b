import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** The booking page goes into a restaurant's own website; nothing else may be framed by another site. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const headersOf = async (url: string) => (await t.app.http.inject({ url })).headers
const branch = '01a2cfd5-6b00-7913-94c9-edb06edfd968'

it('lets another website frame the booking page of a branch', async () => {
  const headers = await headersOf(`/book/${branch}`)
  expect(headers['content-security-policy']).toContain('frame-ancestors *')
  expect(headers['x-frame-options']).toBeUndefined()
})

it.each(['/', '/login', `/book/manage/${branch}.secret`, `/book/${branch}/other`, `/order/${branch}`])(
  'keeps %s out of other sites',
  async (url) => {
    const headers = await headersOf(url)
    expect(headers['content-security-policy']).toContain("frame-ancestors 'self'")
    expect(headers['x-frame-options']).toBe('SAMEORIGIN')
  },
)
