import { identityApi, insightsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** "Take it back" (E100): a setting of the last day undone by whoever could have made the change. */

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())
beforeEach(async () => {
  t.clock.set('2027-01-01T10:00:00Z')
  company = await t.company()
})

const cameras = (name: string) => ({
  cameras: [{ name, pattern: 'http://nvr.local/p?from=[start]' }],
  minutesBefore: 2,
  minutesAfter: 3,
})
const save = (name: string) => company.owner.call(insightsApi.saveCameraSettings, { body: cameras(name) })
const names = async () => (await company.owner.call(insightsApi.cameraSettings)).cameras.map((c) => c.name)
const changes = () => company.owner.call(identityApi.settingChanges)
const undo = (id: string) => company.owner.call(identityApi.takeBackSetting, { params: { id } })

describe('taking a setting back', () => {
  it('puts back what was there, newest first, and says who changed and who took back', async () => {
    await save('Till')
    t.clock.advance({ minutes: 1 })
    await save('Bar')
    // Saving the same again is no change.
    await save('Bar')
    const [newer, older] = await changes()
    expect(await changes()).toHaveLength(2)
    expect([newer?.canTakeBack, older?.canTakeBack, newer?.key]).toEqual([true, false, 'insights.cameras'])
    await expect(undo(older?.id as string)).rejects.toMatchObject({ code: 'changed_since' })
    await undo(newer?.id as string)
    expect(await names()).toEqual(['Till'])
    await expect(undo(newer?.id as string)).rejects.toMatchObject({ code: 'taken_back_already' })
    await undo(older?.id as string)
    // There was none before the first change.
    expect(await names()).toEqual([])
    expect((await changes()).every((c) => c.takenBackBy !== null && !c.canTakeBack)).toBe(true)
  })

  it('is for the same right and for a day only', async () => {
    await save('Till')
    const [change] = await changes()
    const waiter = await t.person(company, 'waiter')
    expect(await waiter.call(identityApi.settingChanges)).toEqual([])
    await expect(
      waiter.call(identityApi.takeBackSetting, { params: { id: change?.id as string } }),
    ).rejects.toMatchObject({ status: 403 })
    t.clock.advance({ hours: 25 })
    expect(await changes()).toEqual([])
    await expect(undo(change?.id as string)).rejects.toMatchObject({ status: 404 })
  })
})
