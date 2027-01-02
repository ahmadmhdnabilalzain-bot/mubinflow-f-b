import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { findOrCreateGuest, guestForOrder } from './index.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const add = (c: TestCompany, name: string, phone: string) =>
  t.as(c, (ctx) => findOrCreateGuest(ctx, { name, phone, language: 'en', source: 'test' }))

describe('finding or creating a guest', () => {
  it('knows one person by their number, however it is typed, also when asked at once', async () => {
    const [a, b] = await Promise.all([
      add(company, 'Sara', '050 111 2233'),
      add(company, 'Sara A', '+971501112233'),
    ])
    expect(a.id).toBe(b.id)
    expect((await add(company, 'Someone', '00971 50 111 2233')).id).toBe(a.id)
    const seen = await t.as(company, (ctx) => guestForOrder(ctx, a.id))
    expect(seen).toMatchObject({ visits: 0, allergies: [], blocked: false })
    expect(seen?.regularNumber).toMatch(/^\d{4}$/)
    await expect(add(company, 'No phone', '12')).rejects.toMatchObject({ code: 'phone_invalid' })
  })

  it('keeps the guests of one company away from another', async () => {
    const other = await t.company()
    const mine = await add(company, 'Omar', '0502223344')
    const theirs = await add(other, 'Omar', '0502223344')
    expect(theirs.id).not.toBe(mine.id)
    expect(await t.as(other, (ctx) => guestForOrder(ctx, mine.id))).toBeNull()
  })
})
