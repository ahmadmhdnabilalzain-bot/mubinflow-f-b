import { channelsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('keeps a rider register, warns, asks for the daily kit check and tells the road rule', async () => {
  const company = await t.company()
  const id = newId()
  await company.owner.call(channelsApi.saveDriver, {
    params: { id },
    body: { name: 'Bilal', birthDate: '2007-01-01', vehicleYear: 2020 },
  })
  const rider = async () => {
    const board = await company.owner.call(channelsApi.deliveries)
    expect(board.roadNotices).toEqual(['fast_lane'])
    return board.drivers[0]
  }
  expect(await rider()).toMatchObject({
    vehicle: 'motorcycle',
    warnings: ['rider_age', 'vehicle_age', 'no_certificate'],
    kitCheckDue: true,
  })
  await expect(
    company.owner.call(channelsApi.kitCheck, {
      params: { id },
      body: { uniform: true, noBackpack: false, noPassenger: true, vehicleSystem: true } as never,
    }),
  ).rejects.toMatchObject({ status: 422 })
  await company.owner.call(channelsApi.kitCheck, {
    params: { id },
    body: { uniform: true, noBackpack: true, noPassenger: true, vehicleSystem: true },
  })
  expect((await rider())?.kitCheckDue).toBe(false)
  t.clock.advance({ days: 1 })
  expect((await rider())?.kitCheckDue).toBe(true)
})
