import { floorApi, peopleApi, reservationsApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { noteSale } from './application/reminders.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** 2027-01-04 is a Monday, 2027-01-08 a Friday. */
const WEEK = '2027-01-04'

const hire = (company: TestCompany, name: string, more: Partial<StaffInput> = {}) => {
  const id = newId()
  return company.owner
    .call(peopleApi.saveStaff, {
      params: { id },
      body: {
        name,
        job: 'waiter',
        homeBranchId: company.branchId,
        branchIds: [company.branchId],
        startDate: '2025-01-01',
        ...more,
      } as StaffInput,
    })
    .then(() => id)
}

/** A busy Friday evening on each of the four Fridays before. */
const pastFridays = async (company: TestCompany) => {
  for (const day of ['2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01']) {
    for (let bill = 0; bill < 10; bill++) {
      await t.as(company, (ctx) =>
        noteSale(ctx, {
          id: newId(),
          branchId: company.branchId,
          staffId: null,
          businessDay: day,
          // 21:00 in Dubai.
          issuedAt: `${day}T17:00:00.000Z`,
          covers: 4,
          totals: { netFils: 20_000, serviceChargeFils: 0 },
          payments: [],
        } as unknown as Parameters<typeof noteSale>[1]),
      )
    }
  }
}

describe('a suggested rota', () => {
  it('follows past sales and bookings, waits for a person to accept, and plans nothing twice', async () => {
    t.clock.set('2027-01-03T08:00:00Z')
    const company = await t.company()
    await pastFridays(company)
    await company.owner.call(floorApi.quickSetup, {
      body: { areas: [{ name: 'Hall', nameAr: 'الصالة', count: 8, seats: 4 }] },
    })
    const names = ['Amal', 'Bea', 'Chen']
    const ids: string[] = []
    for (const name of names) ids.push(await hire(company, name))

    const ask = (settings?: { guestsPerWaiter: number; guestsPerCook: number }) =>
      company.owner.call(peopleApi.suggestRota, { body: { week: WEEK, ...(settings ? { settings } : {}) } })
    const proposal = await ask({ guestsPerWaiter: 20, guestsPerCook: 25 })
    expect(proposal.historyWeeks).toBe(4)
    expect(proposal.days.find((d) => d.date === '2027-01-08')?.peakGuests).toBe(40)
    expect(proposal.shifts.map((s) => s.day)).toEqual(['2027-01-08', '2027-01-08'])
    expect(proposal.shifts.every((s) => s.staffId && ids.includes(s.staffId))).toBe(true)
    // Nothing was planned by asking.
    expect((await company.owner.call(peopleApi.rotaWeek, { query: { week: WEEK } })).shifts).toEqual([])

    // A booking on Saturday raises what is expected.
    await company.owner.call(reservationsApi.book, {
      body: {
        date: '2027-01-09',
        time: '20:00',
        partySize: 4,
        name: 'Office party',
        source: 'phone',
      },
    })
    const withBooking = await ask()
    expect(withBooking.settings.guestsPerWaiter).toBe(20)
    expect(withBooking.days.find((d) => d.date === '2027-01-09')).toMatchObject({
      bookedGuests: 4,
      peakGuests: 4,
    })
    expect(withBooking.shifts.filter((s) => s.day === '2027-01-09')).toHaveLength(1)

    const accept = () =>
      company.owner.call(peopleApi.acceptSuggestion, { body: { week: WEEK, shifts: withBooking.shifts } })
    const both = await Promise.all([accept(), accept()])
    expect(both.map((r) => r.added).sort()).toEqual([0, 3])
    const week = await company.owner.call(peopleApi.rotaWeek, { query: { week: WEEK } })
    expect(week.shifts.map((s) => s.published)).toEqual([false, false, false])
    expect(week.warnings).toEqual([])
    expect((await ask()).shifts).toEqual([])

    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(peopleApi.suggestRota, { body: { week: WEEK } })).rejects.toMatchObject({
      status: 403,
    })
    const rival = await t.company()
    await expect(
      rival.owner.call(peopleApi.acceptSuggestion, { body: { week: WEEK, shifts: withBooking.shifts } }),
    ).rejects.toMatchObject({ status: 404 })
  })
})
