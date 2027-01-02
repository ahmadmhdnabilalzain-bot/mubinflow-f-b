/** The report shelf (E91): which reports apply to a branch, when each is due and whether it is done. */
import { complianceApi, identityApi, taxApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const shelf = async (c: TestCompany, branchId?: string) =>
  await c.owner.call(complianceApi.reportShelf, branchId ? { branchId } : undefined)
const one = async (c: TestCompany, key: string) => (await shelf(c)).find((r) => r.key === key)

const withTrn = (c: TestCompany) =>
  c.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })

describe('the report shelf', () => {
  it('shows only what applies to the branch’s emirate and kind', async () => {
    t.clock.set('2027-01-10T10:00:00+04:00')
    const dubai = await t.company({ emirate: 'DXB' })
    const keys = (await shelf(dubai)).map((r) => r.key)
    expect(keys).toContain('checks')
    expect(keys).toContain('fee_statement')
    // Not registered for VAT and without an alcohol licence.
    expect(keys).not.toContain('vat_return')
    expect(keys).not.toContain('alcohol')
    await withTrn(dubai)
    expect((await shelf(dubai)).map((r) => r.key)).toContain('vat_return')

    const abuDhabi = await t.company({ emirate: 'AUH', alcoholLicensed: true })
    const auh = (await shelf(abuDhabi)).map((r) => r.key)
    expect(auh).toContain('alcohol')
    expect(auh).not.toContain('fee_statement')
  })

  it('keeps back what the person may not see', async () => {
    const c = await t.company()
    const manager = await t.person(c, 'manager')
    const cashier = await t.person(c, 'cashier')
    const accountant = await t.person(c, 'accountant')
    expect((await manager.call(complianceApi.reportShelf)).map((r) => r.key)).toContain('walk')
    const keys = (await accountant.call(complianceApi.reportShelf)).map((r) => r.key)
    expect(keys).toContain('checks')
    // The walk round is recorded by those who work the floor, not by the books.
    expect(keys).not.toContain('walk')
    await expect(cashier.call(complianceApi.reportShelf)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('says when this period’s is due and whether it is done', async () => {
    t.clock.set('2027-01-10T10:00:00+04:00')
    const c = await t.company({ emirate: 'SHJ', venueTypes: ['hotel_outlet'] })
    await withTrn(c)
    // Sharjah hotels: last month's statement by the 15th.
    expect(await one(c, 'fee_statement')).toMatchObject({
      period: '2026-12',
      dueOn: '2027-01-15',
      status: 'due',
    })
    expect(await one(c, 'wages')).toMatchObject({ period: '2026-12', dueOn: '2027-01-01', status: 'late' })
    // A year ending in December, filed within nine months.
    expect(await one(c, 'corporate_tax')).toMatchObject({
      period: '2026-12-31',
      dueOn: '2027-09-30',
      status: 'due',
    })
    expect(await one(c, 'checks')).toMatchObject({ period: null, dueOn: null, status: 'when_asked' })

    await c.owner.call(complianceApi.markReport, {
      params: { key: 'wages' },
      body: { period: '2026-12', done: true },
    })
    expect(await one(c, 'wages')).toMatchObject({ status: 'done', doneByName: expect.any(String) })
    // A tick taken back.
    await c.owner.call(complianceApi.markReport, {
      params: { key: 'wages' },
      body: { period: '2026-12', done: false },
    })
    expect(await one(c, 'wages')).toMatchObject({ status: 'late' })

    const vat = await one(c, 'vat_return')
    expect(vat).toMatchObject({ dueOn: '2027-01-28', status: 'due', canMark: false })
    const [from, to] = (vat?.period ?? '').split('/') as [string, string]
    await c.owner.call(taxApi.fileVatReturn, { body: { from, to, reference: 'FTA-1' } })
    expect(await one(c, 'vat_return')).toMatchObject({ status: 'done' })
    // Filing is what makes the VAT return done: it is not ticked by hand.
    await expect(
      c.owner.call(complianceApi.markReport, {
        params: { key: 'vat_return' },
        body: { period: vat?.period ?? '', done: true },
      }),
    ).rejects.toMatchObject({ code: 'report_not_ticked' })
  })
})
