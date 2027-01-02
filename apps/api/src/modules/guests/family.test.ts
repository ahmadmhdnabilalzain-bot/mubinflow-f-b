import { familyApi, guestsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { removeGrownUps } from './application/family.ts'
import { guestForOrder } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const parent = (company: TestCompany, name = 'Huda', phone = '0502223344') =>
  company.owner.call(guestsApi.create, { body: { name, phones: [phone] } })
const child = { name: 'Omar', birthYear: 2020, birthMonth: 1, birthDay: 10, allergies: ['peanuts' as const] }
const stored = (company: TestCompany) =>
  t.as(company, (ctx) => ctx.tx.selectFrom('guests.child').selectAll().execute())

describe('the family card', () => {
  it('keeps a child only with the parent’s yes, sealed, and shows what matters at the table', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const { id } = await parent(company)
    const childId = crypto.randomUUID()
    const save = (consent: boolean, body = child) =>
      company.owner.call(familyApi.save, { params: { id, childId }, body: { ...body, consent } })
    await expect(save(false)).rejects.toMatchObject({ code: 'family_consent_needed' })
    await expect(save(true, { ...child, birthYear: 2008 })).rejects.toMatchObject({ code: 'child_age' })
    await expect(save(true, { ...child, birthYear: 2028 })).rejects.toMatchObject({ code: 'child_age' })
    await save(true)
    await save(true)

    expect(await company.owner.call(familyApi.children, { params: { id } })).toMatchObject([
      { name: 'Omar', age: 6, birthdayIn: 9, allergies: ['peanuts'] },
    ])
    const rows = await stored(company)
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toMatch(/Omar|peanuts|2020/)
    const order = await t.as(company, (ctx) => guestForOrder(ctx, id))
    expect(order?.children?.[0]).toMatchObject({ name: 'Omar', allergies: ['peanuts'] })
    const profile = await company.owner.call(guestsApi.get, { params: { id } })
    expect(profile.consents.filter((c) => c.purpose === 'family')).toHaveLength(1)
    const audit = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('details')
        .where('action', 'like', 'guests.family%')
        .execute(),
    )
    expect(JSON.stringify(audit)).not.toMatch(/Omar|peanuts/)
  })

  it('is gone when the parent takes the yes back, or the child turns 18', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const { id } = await parent(company)
    const add = (body: typeof child) =>
      company.owner.call(familyApi.save, {
        params: { id, childId: crypto.randomUUID() },
        body: { ...body, consent: true },
      })
    await add(child)
    await company.owner.call(familyApi.withdraw, { params: { id } })
    expect(await stored(company)).toEqual([])
    const profile = await company.owner.call(guestsApi.get, { params: { id } })
    expect(profile.consents.find((c) => c.purpose === 'family')?.granted).toBe(false)

    await add({ ...child, name: 'Big', birthYear: 2010 })
    await add(child)
    expect(await t.as(company, removeGrownUps)).toBe(0)
    t.clock.set('2028-02-01T08:00:00Z')
    expect(await t.as(company, removeGrownUps)).toBe(1)
    expect(await stored(company)).toHaveLength(1)
  })

  it('stays with its company and its parent, needs the right, and goes with an erased parent', async () => {
    t.clock.set('2027-01-01T08:00:00Z')
    const company = await t.company()
    const other = await t.company()
    const a = await parent(company)
    const b = await parent(company, 'Sara', '0505556677')
    const childId = crypto.randomUUID()
    await company.owner.call(familyApi.save, {
      params: { id: a.id, childId },
      body: { ...child, consent: true },
    })
    await expect(other.owner.call(familyApi.children, { params: { id: a.id } })).rejects.toMatchObject({
      status: 404,
    })
    await expect(
      company.owner.call(familyApi.save, {
        params: { id: b.id, childId },
        body: { ...child, consent: true },
      }),
    ).rejects.toMatchObject({ status: 404 })
    await company.owner.call(familyApi.remove, { params: { id: b.id, childId } })
    expect(await stored(company)).toHaveLength(1)
    const accountant = await t.person(company, 'accountant', { branchId: company.branchId })
    await expect(accountant.call(familyApi.children, { params: { id: a.id } })).rejects.toMatchObject({
      status: 403,
    })
    await company.owner.call(guestsApi.erase, { params: { id: a.id } })
    expect(await stored(company)).toEqual([])
  })
})
