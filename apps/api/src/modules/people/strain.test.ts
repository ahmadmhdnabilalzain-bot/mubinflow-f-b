import { identityApi, peopleApi, StrainLimits } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('too much work', () => {
  it('names who closed late and came back early, by the venue’s figures, only to its managers', async () => {
    t.clock.set('2027-03-20T08:00:00Z')
    const company = await t.company()
    const manager = await t.person(company, 'manager')
    const staff = async (name: string) => {
      const id = newId()
      await company.owner.call(peopleApi.saveStaff, {
        params: { id },
        body: {
          name,
          job: 'waiter',
          homeBranchId: company.branchId,
          branchIds: [company.branchId],
          startDate: '2026-01-01',
        },
      })
      return id
    }
    const ravi = await staff('Ravi')
    const omar = await staff('Omar')
    const work = (staffId: string, day: string, from: string, to: string) =>
      manager.call(peopleApi.correctAttendance, {
        body: { staffId, day, from, to, breakMinutes: 60, reason: 'Clock was down' },
      })
    // Ravi closes at 02:00 and is back at 10:00, twice. Omar works office hours.
    for (const day of ['2027-03-08', '2027-03-10']) {
      await work(ravi, day, '17:00', '02:00')
      await work(
        ravi,
        day.replace(/\d\d$/, (d) => String(Number(d) + 1).padStart(2, '0')),
        '10:00',
        '18:00',
      )
      await work(omar, day, '09:00', '17:00')
    }

    const view = await manager.call(peopleApi.strain)
    expect(view.people.map((p) => p.staff.name)).toEqual(['Ravi'])
    expect(view.people[0]).toMatchObject({
      flags: ['short_rest'],
      shortRests: 2,
      shortestRestMinutes: 8 * 60,
      lateNights: 2,
    })

    await manager.call(peopleApi.saveStrainLimits, {
      body: StrainLimits.parse({ restHours: 8, lateNights: 2 }),
    })
    expect((await manager.call(peopleApi.strain)).people[0]?.flags).toEqual(['late_nights'])

    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(peopleApi.strain)).rejects.toMatchObject({ code: 'forbidden' })
    const { id: mall } = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const atMall = await t.person(company, 'manager', { branchId: mall })
    expect((await atMall.call(peopleApi.strain)).people).toEqual([])
  })
})
