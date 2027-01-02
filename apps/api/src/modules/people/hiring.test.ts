import { peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { forgetOldApplicants } from './application/hiring.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function setup() {
  t.clock.set('2027-01-05T08:00:00Z')
  const company = await t.company()
  const id = newId()
  const save = (open = true) =>
    company.owner.call(peopleApi.saveOpening, {
      params: { id },
      body: { title: 'Waiter wanted', job: 'waiter', about: 'Evenings', open },
    })
  await save()
  const guest = t.anonymous()
  const apply = (over: Record<string, unknown> = {}) =>
    guest.call(peopleApi.apply, {
      params: { id },
      body: { name: 'Ravi Kumar', phone: '050 123 4567', agreed: true, ...over } as never,
    })
  const seen = () => company.owner.call(peopleApi.hiring)
  return { company, id, save, guest, apply, seen }
}

describe('hiring', () => {
  it('takes an application from the public link, once, with the details sealed', async () => {
    const { company, id, guest, apply, seen } = await setup()
    expect(await guest.call(peopleApi.jobPage, { params: { id } })).toMatchObject({
      title: 'Waiter wanted',
      keepDays: 180,
    })
    await apply()
    await apply({ email: 'ravi@example.com' })
    await apply({ name: 'Bot', website: 'x' })
    await expect(apply({ agreed: false })).rejects.toMatchObject({ status: 422 })
    const { applicants } = await seen()
    expect(applicants).toMatchObject([
      { name: 'Ravi Kumar', phone: '050 123 4567', email: 'ravi@example.com' },
    ])
    await t.as(company, async (ctx) => {
      const row = await ctx.tx.selectFrom('people.applicant').selectAll().executeTakeFirstOrThrow()
      expect(JSON.stringify(row)).not.toContain('123 4567')
      expect(JSON.stringify(row)).not.toContain('example.com')
    })
  })

  it('keeps an application that somebody sends again under the same name with another number', async () => {
    const { apply, seen } = await setup()
    await apply()
    await apply({ phone: '050 999 9999' })
    expect((await seen()).applicants.map((a) => a.phone).sort()).toEqual(['050 123 4567', '050 999 9999'])
  })

  it('closes the link with the opening, and keeps one company’s openings from another', async () => {
    const { id, save, guest, apply, seen } = await setup()
    await save(false)
    await expect(guest.call(peopleApi.jobPage, { params: { id } })).rejects.toMatchObject({ status: 404 })
    await expect(apply()).rejects.toMatchObject({ status: 404 })
    const other = await t.company()
    await expect(
      other.owner.call(peopleApi.saveOpening, {
        params: { id },
        body: { title: 'x', job: 'cook', about: '' },
      }),
    ).rejects.toThrow()
    expect((await seen()).openings[0]?.title).toBe('Waiter wanted')
  })

  it('makes a hired applicant a member of staff and deletes the application', async () => {
    const { company, apply, seen } = await setup()
    await apply()
    const id = (await seen()).applicants[0]?.id ?? ''
    await company.owner.call(peopleApi.hireApplicant, { params: { id }, body: { startDate: '2027-02-01' } })
    expect((await seen()).applicants).toEqual([])
    const staff = await company.owner.call(peopleApi.listStaff)
    expect(staff.map((s) => [s.name, s.job])).toContainEqual(['Ravi Kumar', 'waiter'])
  })

  it('forgets applicants after the time the company chose', async () => {
    const { company, apply } = await setup()
    await company.owner.call(peopleApi.saveHiringRules, { body: { keepDays: 30 } })
    await apply()
    // Counted in the database: a month on, the owner has to sign in again.
    const left = () =>
      t.as(
        company,
        async (ctx) => (await ctx.tx.selectFrom('people.applicant').select('id').execute()).length,
      )
    t.clock.advance({ days: 29 })
    await t.as(company, forgetOldApplicants)
    expect(await left()).toBe(1)
    t.clock.advance({ days: 3 })
    await t.as(company, forgetOldApplicants)
    expect(await left()).toBe(0)
  })
})
