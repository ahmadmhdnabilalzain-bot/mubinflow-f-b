import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('counts without gaps or errors when several tills take the very first number at once', async () => {
  const company = await t.company()
  for (let round = 0; round < 40; round++) {
    const taken = await Promise.all(
      Array.from({ length: 6 }, () => t.as(company, (ctx) => ctx.nextNumber(`test.round_${round}`))),
    )
    expect(taken.sort()).toEqual([1, 2, 3, 4, 5, 6])
  }
}, 30_000)

it('saves a setting for the first time from two places at once', async () => {
  const company = await t.company()
  for (let round = 0; round < 40; round++) {
    await Promise.all(
      Array.from({ length: 6 }, (_, i) => t.as(company, (ctx) => ctx.saveSetting(`test.round_${round}`, i))),
    )
  }
}, 30_000)
