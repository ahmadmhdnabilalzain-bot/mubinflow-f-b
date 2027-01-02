import { taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { deemedSupply } from './domain/free-supply.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const AED = 100

describe('free goods', () => {
  it('leaves out AED 500 a person, and says when the VAT on the rest passes AED 2,000', () => {
    expect(deemedSupply([{ recipient: 'Sara', valueFils: 500 * AED }])).toMatchObject({ vatFils: 0 })
    // One name, however it was typed.
    expect(
      deemedSupply([
        { recipient: 'Sara Ali', valueFils: 300 * AED },
        { recipient: ' sara  ali ', valueFils: 201 * AED },
      ]),
    ).toMatchObject({ vatFils: 25_05, overTaxLimit: false })
    expect(deemedSupply([{ recipient: 'Big', valueFils: 40_000 * AED }])).toMatchObject({
      overTaxLimit: false,
    })
    expect(deemedSupply([{ recipient: 'Big', valueFils: 40_001 * AED }])).toMatchObject({
      overTaxLimit: true,
    })
  })

  it('records gifts of the last 12 months, corrected by a negative line', async () => {
    const company = await t.company()
    const add = (date: string, valueFils: number) =>
      company.owner.call(taxApi.addFreeSupply, {
        body: { date, recipient: 'Omar', description: 'Cake', valueFils },
      })
    await add('2025-12-01', 900 * AED)
    await add('2027-01-01', 700 * AED)
    const report = await add('2027-01-01', -100 * AED)
    expect(report).toMatchObject({ totalFils: 600 * AED, vatFils: 30 * AED })
    expect(report.entries).toHaveLength(2)
    expect(report.recipients).toEqual([{ name: 'Omar', valueFils: 600 * AED, over: true }])
    await expect(add('2027-02-01', 100)).rejects.toMatchObject({ code: 'future_date' })
    const cashier = await t.person(company, 'cashier')
    await expect(
      cashier.call(taxApi.addFreeSupply, {
        body: { date: '2027-01-01', description: 'Cake', valueFils: 100 },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})
