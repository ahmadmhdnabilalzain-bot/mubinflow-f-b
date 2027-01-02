import { demosApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { operatorOwner, type StaffClient, staffWith } from '../../../test/operator-fixture.ts'
import { setDemoMaker } from './application/demos.ts'

let t: TestApp
let seller: StaffClient
beforeAll(async () => {
  t = await createTestApp()
  seller = await operatorOwner(t)
})
afterAll(async () => {
  setDemoMaker(null)
  await t.close()
})

describe('demo venues from the console', () => {
  it('are refused where real companies are served', async () => {
    expect(await seller.call(demosApi.demos)).toMatchObject({ allowed: false })
    await expect(seller.call(demosApi.makeDemo, { body: { kind: 'cafe' } })).rejects.toMatchObject({
      code: 'not_a_demo_site',
    })
  })

  it('are made one at a time on a demo installation, by the seller’s owner only', async () => {
    t.app.services.config.demoSite = true
    let finish: (ok: boolean) => void = () => {}
    setDemoMaker((_kind, done) => {
      finish = done
    })
    const support = await staffWith(t, seller, 'support')
    await expect(support.call(demosApi.makeDemo, { body: { kind: 'cafe' } })).rejects.toMatchObject({
      status: 403,
    })
    await seller.call(demosApi.makeDemo, { body: { kind: 'cafe' } })
    expect(await seller.call(demosApi.demos)).toMatchObject({ making: 'cafe' })
    await expect(seller.call(demosApi.makeDemo, { body: { kind: 'bar' } })).rejects.toMatchObject({
      code: 'demo_being_made',
    })
    finish(false)
    expect(await seller.call(demosApi.demos)).toMatchObject({ making: null, failed: 'cafe' })
    t.app.services.config.demoSite = false
  })
})
