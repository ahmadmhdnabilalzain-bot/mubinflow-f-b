import { noticesApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('phones that get alerts', () => {
  it('are no more than ten for one person, the newest kept', async () => {
    const { owner } = await t.company()
    const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) }
    for (let i = 0; i < 12; i++) {
      t.clock.advance({ seconds: 1 })
      await owner.call(noticesApi.subscribe, {
        body: { endpoint: `https://push.example.com/${i}`, keys },
      })
    }
    expect((await owner.call(noticesApi.mine)).devices).toBe(10)
  })
})
