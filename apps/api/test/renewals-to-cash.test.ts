import { complianceApi, ledgerApi, peopleApi, StaffCostPrices } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

// One permit and one visa followed from where their dates are typed to the money that will be left.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('renewals in the cash forecast', () => {
  it('takes what a renewal costs out of the week it falls in, and drops it once renewed', async () => {
    t.clock.set('2027-03-10T08:00:00Z')
    const company = await t.company()
    const { owner } = company
    const { id: permit } = await owner.call(complianceApi.addItem, { body: { title: 'Signboard permit' } })
    await owner.call(complianceApi.addRecord, {
      params: { id: permit },
      body: { issuedOn: '2026-03-20', expiresOn: '2027-03-19' },
    })
    const staffId = newId()
    await owner.call(peopleApi.saveStaff, {
      params: { id: staffId },
      body: {
        name: 'Ravi',
        job: 'cook',
        homeBranchId: company.branchId,
        branchIds: [company.branchId],
        startDate: '2027-01-01',
      },
    })
    await owner.call(peopleApi.saveDocument, {
      params: { id: newId() },
      body: { staffId, kind: 'visa', expiresOn: '2027-04-05' },
    })
    const rows = () => owner.call(ledgerApi.renewals)
    const counted = async () =>
      (await owner.call(ledgerApi.cashForecast)).weeks.map(
        (w) => w.items.find((i) => i.kind === 'renewals')?.amountFils ?? 0,
      )

    // Listed without a cost, and nothing taken off until somebody says what it costs.
    expect((await rows()).map((r) => [r.source, r.date, r.costFils])).toEqual([
      ['licence', '2027-03-19', null],
      ['staff', '2027-04-05', null],
    ])
    expect((await counted()).every((v) => v === 0)).toBe(true)

    await owner.call(complianceApi.saveRenewalCost, { params: { id: permit }, body: { costFils: 120_000 } })
    await owner.call(peopleApi.saveStaffCostPrices, { body: StaffCostPrices.parse({ visa: 500_000 }) })
    const weeks = await counted()
    expect(weeks[1]).toBe(-120_000)
    expect(weeks[3]).toBe(-500_000)
    expect(weeks.reduce((s, v) => s + v, 0)).toBe(-620_000)

    t.clock.advance({ minutes: 5 })
    await owner.call(complianceApi.addRecord, {
      params: { id: permit },
      body: { issuedOn: '2027-03-10', expiresOn: '2028-03-09' },
    })
    expect((await rows()).map((r) => r.source)).toEqual(['staff'])

    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(ledgerApi.renewals)).rejects.toMatchObject({ code: 'forbidden' })
    const other = await t.company()
    await expect(
      other.owner.call(complianceApi.saveRenewalCost, { params: { id: permit }, body: { costFils: 1 } }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })
})
