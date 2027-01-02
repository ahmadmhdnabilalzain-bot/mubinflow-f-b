import { peopleApi, StaffCostPrices } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('what the team will cost', () => {
  it('lists renewals, tickets and end of service per person, for those who may see pay', async () => {
    t.clock.set('2027-03-10T08:00:00Z')
    const company = await t.company()
    const accountant = await t.person(company, 'accountant')
    const manager = await t.person(company, 'manager')
    const add = async (name: string, basicFils: number | null) => {
      const id = newId()
      await company.owner.call(peopleApi.saveStaff, {
        params: { id },
        body: {
          name,
          job: 'cook',
          homeBranchId: company.branchId,
          branchIds: [company.branchId],
          startDate: '2025-06-01',
        },
      })
      if (basicFils) {
        await company.owner.call(peopleApi.addPay, {
          params: { id },
          body: { fromDate: '2025-06-01', basicFils },
        })
      }
      return id
    }
    const ravi = await add('Ravi', 300_000)
    await add('Omar', null)
    await company.owner.call(peopleApi.saveDocument, {
      params: { id: newId() },
      body: { staffId: ravi, kind: 'visa', expiresOn: '2027-07-20' },
    })
    await accountant.call(peopleApi.saveStaffCostPrices, {
      body: StaffCostPrices.parse({ visa: 550_000, ticket: 180_000 }),
    })

    const costs = await accountant.call(peopleApi.staffCosts)
    expect(costs.months[0]).toBe('2027-03')
    expect(costs.noPay.map((p) => p.name)).toEqual(['Omar'])
    const items = costs.people.find((p) => p.staff.id === ravi)?.items ?? []
    expect(items.find((i) => i.kind === 'visa')).toMatchObject({ month: '2027-07', amountFils: 550_000 })
    expect(items.find((i) => i.kind === 'ticket')).toMatchObject({ date: '2027-06-01', amountFils: 180_000 })
    // 21 days of basic a year for the first five years: 3,000 × 12/365 × 21 a year, about 175 a month.
    const monthly = items.filter((i) => i.kind === 'end_of_service')
    expect(monthly).toHaveLength(12)
    const year = monthly.reduce((sum, i) => sum + (i.amountFils ?? 0), 0)
    expect(year).toBeGreaterThan(200_000)
    expect(year).toBeLessThan(220_000)

    await expect(manager.call(peopleApi.staffCosts)).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    expect((await other.owner.call(peopleApi.staffCosts)).people).toEqual([])
  })
})
