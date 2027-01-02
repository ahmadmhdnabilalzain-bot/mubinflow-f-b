import { insightsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** From an event to the venue's own cameras: its own right, and every opening in the log. */

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const settings = (pattern: string) => ({
  cameras: [{ name: 'Till', pattern }],
  minutesBefore: 2,
  minutesAfter: 3,
})

describe('the camera link', () => {
  it('is made from the venue’s address, only for those with the right, and written down', async () => {
    company = await t.company()
    const owner = company.owner
    const event = {
      about: 'difference' as const,
      ref: newId(),
      branchId: company.branchId,
      at: '2027-01-01T12:00:00.000Z',
    }
    await expect(owner.call(insightsApi.openCameras, { body: event })).rejects.toMatchObject({
      code: 'no_camera',
    })
    await expect(
      owner.call(insightsApi.saveCameraSettings, { body: settings('http://a:b@cam/[time]') }),
    ).rejects.toMatchObject({ code: 'camera_password' })
    await owner.call(insightsApi.saveCameraSettings, { body: settings('http://nvr.local/p?from=[start]') })
    await expect(owner.call(insightsApi.camerasHere)).resolves.toEqual({ count: 1 })
    await expect(owner.call(insightsApi.openCameras, { body: event })).resolves.toEqual({
      links: [{ name: 'Till', url: 'http://nvr.local/p?from=2027-01-01T11:58:00Z' }],
    })
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(insightsApi.openCameras, { body: event })).rejects.toMatchObject({ status: 403 })
    const log = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('action')
        .where('action', '=', 'insights.camera_opened')
        .execute(),
    )
    expect(log).toHaveLength(1)
  })
})
