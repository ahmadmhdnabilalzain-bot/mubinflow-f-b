import { peopleApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('how was your shift', () => {
  it('keeps no name, time or device, and shows a week only after it ends and from five answers', async () => {
    t.clock.set('2027-03-09T19:00:00Z')
    const company = await t.company()
    const manager = await t.person(company, 'manager')
    const waiter = await t.person(company, 'waiter')
    for (const answer of ['good', 'good', 'okay', 'hard'] as const) {
      await waiter.call(peopleApi.answerPulse, { body: { answer } })
    }
    const lastWeek = async () =>
      (await manager.call(peopleApi.pulse)).weeks.find((w) => w.week === '2027-03-08')
    // Still running.
    expect(await lastWeek()).toBeUndefined()
    t.clock.set('2027-03-16T08:00:00Z')
    const later = await t.person(company, 'manager')
    const seen = async () => (await later.call(peopleApi.pulse)).weeks[0]
    expect(await seen()).toEqual({ week: '2027-03-08', answers: null })

    t.clock.set('2027-03-14T19:00:00Z')
    const again = await t.person(company, 'waiter')
    await again.call(peopleApi.answerPulse, { body: { answer: 'hard' } })
    t.clock.set('2027-03-16T09:00:00Z')
    expect(await seen()).toEqual({ week: '2027-03-08', answers: { good: 2, okay: 1, hard: 2 } })

    await t.as(company, async (ctx) => {
      const { rows } = await sql<Record<string, unknown>>`select * from people.pulse`.execute(ctx.tx)
      expect(rows).toHaveLength(5)
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
        [
          'answer',
          'branchId',
          'companyId',
          'createdAt',
          'id',
          'rowNode',
          'rowVersion',
          'updatedAt',
          'week',
        ].sort(),
      )
      // Whenever they answered, the row says only the week.
      expect(new Set(rows.map((r) => String(r.createdAt))).size).toBe(1)
      expect(new Set(rows.map((r) => String(r.rowVersion))).size).toBe(1)
      const audit = await ctx.tx
        .selectFrom('platform.audit')
        .select('action')
        .where('action', 'like', '%pulse%')
        .execute()
      expect(audit).toEqual([])
    })

    await expect(waiter.call(peopleApi.pulse)).rejects.toBeTruthy()
    const other = await t.company()
    expect((await other.owner.call(peopleApi.pulse)).weeks.every((w) => w.answers === null)).toBe(true)
  })
})
