import { type BodyInput, complianceApi, finesApi, identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { dailyReminders } from './application/reminders.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (day: string, time = '09:00') => t.clock.set(new Date(`${day}T${time}:00+04:00`).toISOString())

async function fresh() {
  at('2027-01-10')
  const company = await t.company()
  await t.drainEvents()
  return company
}
const book = (c: TestCompany) => c.owner.call(finesApi.book)
const add = (c: TestCompany, more: Partial<BodyInput<typeof finesApi.add>> = {}) =>
  c.owner.call(finesApi.add, {
    body: {
      authority: 'Dubai Municipality',
      reference: 'FN-100',
      category: 'food_safety',
      what: 'Food not covered in the cold room',
      issuedOn: '2027-01-05',
      amountFils: 200_000,
      payBy: '2027-02-05',
      objectBy: '2027-01-20',
      ...more,
    },
  })
const one = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('nothing there')
  return value
}
const first = async (c: TestCompany) => one((await book(c)).fines[0])
const step = (c: TestCompany, id: string, body: BodyInput<typeof finesApi.step>) =>
  c.owner.call(finesApi.step, { params: { id }, body })

describe('the fines book', () => {
  it('says what is due first, and never takes the same notice twice', async () => {
    const c = await fresh()
    await add(c)
    expect(await first(c)).toMatchObject({
      status: 'to_pay',
      next: 'object_or_pay',
      daysLeft: 10,
      amountFils: 200_000,
    })
    await expect(add(c, { amountFils: 1 })).rejects.toMatchObject({ code: 'fine_already_recorded' })
    // The same number written another way is the same notice.
    await expect(add(c, { reference: ' fn-100 ', authority: 'dubai municipality' })).rejects.toMatchObject({
      code: 'fine_already_recorded',
    })
    await expect(add(c, { reference: 'FN-101', payBy: '2027-01-01' })).rejects.toMatchObject({
      code: 'fine_date_order',
    })
    await expect(add(c, { reference: 'FN-102', issuedOn: '2027-01-11' })).rejects.toMatchObject({
      code: 'date_in_future',
    })
    expect((await book(c)).openFils).toBe(200_000)
  })

  it('takes a payment once, even when two people press together', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    const pay = () => step(c, id, { kind: 'paid', on: '2027-01-10', amountFils: 200_000, paidFrom: 'bank' })
    const tries = await Promise.allSettled([pay(), pay()])
    expect(tries.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    await expect(pay()).rejects.toMatchObject({ code: 'fine_not_open' })
    expect(await first(c)).toMatchObject({ status: 'paid', overdue: false })
    expect((await book(c)).paidYearFils).toBe(200_000)
    await t.drainEvents()
    const statements = await c.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    const row = JSON.stringify(statements)
    expect(row).toContain('Fines and penalties')
  })

  it('books nothing for a fine that is in the books already', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    await step(c, id, { kind: 'paid', on: '2027-01-10', amountFils: 200_000, paidFrom: 'recorded_already' })
    await t.drainEvents()
    const statements = await c.owner.call(ledgerApi.statements, {
      query: { from: '2027-01-01', to: '2027-01-31' },
    })
    expect(JSON.stringify(statements)).not.toContain('Fines and penalties')
  })

  it('follows an objection to its answer', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    await expect(step(c, id, { kind: 'decided', on: '2027-01-10', outcome: 'upheld' })).rejects.toMatchObject(
      {
        code: 'fine_not_objected',
      },
    )
    await expect(step(c, id, { kind: 'objected', on: '2027-01-21' })).rejects.toMatchObject({
      code: 'date_in_future',
    })
    at('2027-01-25')
    await expect(step(c, id, { kind: 'objected', on: '2027-01-25' })).rejects.toMatchObject({
      code: 'fine_objection_late',
    })
    // Handed in on time, written down later.
    await step(c, id, { kind: 'objected', on: '2027-01-18' })
    expect(await first(c)).toMatchObject({ status: 'objected', next: 'await_decision', overdue: false })
    await expect(step(c, id, { kind: 'objected', on: '2027-01-18' })).rejects.toMatchObject({
      code: 'fine_step_done',
    })
    await expect(
      step(c, id, { kind: 'decided', on: '2027-01-24', outcome: 'reduced' }),
    ).rejects.toMatchObject({ code: 'fine_new_amount' })
    await step(c, id, {
      kind: 'decided',
      on: '2027-01-24',
      outcome: 'reduced',
      amountFils: 50_000,
      payBy: '2027-03-01',
    })
    expect(await first(c)).toMatchObject({ status: 'to_pay', amountFils: 50_000, payBy: '2027-03-01' })
  })

  it('keeps what stops the next one and who has it, and counts repeats', async () => {
    const c = await fresh()
    await add(c)
    at('2027-01-10', '09:01')
    await add(c, { reference: 'FN-101', issuedOn: '2027-01-09' })
    const { fines, people } = await book(c)
    const latest = one(fines.find((f) => f.reference === 'FN-101'))
    expect(latest.earlierSameKind).toBe(1)
    await expect(step(c, latest.id, { kind: 'prevented', on: '2027-01-10' })).rejects.toMatchObject({
      code: 'fine_no_prevention',
    })
    await c.owner.call(finesApi.change, {
      params: { id: latest.id },
      body: {
        payBy: '2027-02-05',
        objectBy: null,
        prevention: 'Buy lids and check at closing',
        preventionUserId: one(people[0]).id,
        preventionDue: '2027-01-15',
      },
    })
    await step(c, latest.id, { kind: 'prevented', on: '2027-01-10', note: 'Lids bought' })
    const after = one((await book(c)).fines.find((f) => f.id === latest.id))
    expect(after).toMatchObject({ preventionDone: true, preventionUserName: 'Owner', objectBy: null })
  })

  it('takes a fine from an inspection violation, once', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.addVisit, {
      body: {
        visitedOn: '2027-01-09',
        authority: 'Dubai Municipality',
        result: 'conditions',
        violations: [
          { text: 'No hair nets', severity: 'minor', fineFils: 30_000 },
          { text: 'Dirty floor', severity: 'minor' },
        ],
      },
    })
    const { fines } = await book(c)
    expect(fines).toHaveLength(1)
    expect(fines[0]).toMatchObject({ what: 'No hair nets', amountFils: 30_000, payBy: null, next: 'pay' })
    expect(one(fines[0]).visitViolationId).toBeTruthy()
  })

  it('reminds once at each step and says when it is late', async () => {
    const c = await fresh()
    await add(c, { payBy: '2027-01-20', objectBy: null })
    const inbox = async () =>
      (await c.owner.call(identityApi.listNotifications)).items.filter((n) =>
        n.kind.startsWith('compliance.fine'),
      )
    const run = () => t.as(c, (ctx) => dailyReminders(ctx))
    await run()
    expect(await inbox()).toHaveLength(0)
    at('2027-01-13')
    await run()
    await run()
    expect(await inbox()).toHaveLength(1)
    at('2027-01-22')
    await run()
    expect((await inbox()).map((n) => n.kind).sort()).toEqual(['compliance.fine_due', 'compliance.fine_late'])
  })

  it('is closed to another company, to people without the right and to another branch', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    const other = await fresh()
    expect((await book(other)).fines).toEqual([])
    await expect(
      step(other, id, { kind: 'paid', on: '2027-01-10', amountFils: 1, paidFrom: 'bank' }),
    ).rejects.toMatchObject({ code: 'not_found' })
    const waiter = await t.person(c, 'waiter')
    await expect(waiter.call(finesApi.book)).rejects.toMatchObject({ code: 'forbidden' })
    const second = (
      await c.owner.call(identityApi.createBranch, {
        body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
      })
    ).id
    const manager = await t.person(c, 'manager', { branchId: second })
    expect((await manager.call(finesApi.book)).fines).toEqual([])
    await expect(
      manager.call(finesApi.change, {
        params: { id },
        body: { payBy: null, objectBy: null, preventionUserId: null, preventionDue: null },
      }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })

  it('keeps steps for good', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    await step(c, id, { kind: 'withdrawn', on: '2027-01-10', note: 'Typed twice' })
    expect((await book(c)).openFils).toBe(0)
    await expect(t.as(c, (ctx) => ctx.tx.deleteFrom('compliance.fineStep').execute())).rejects.toThrow(
      /permission denied|append-only/,
    )
    // A withdrawn notice can be typed again correctly.
    await add(c)
    expect((await book(c)).fines).toHaveLength(2)
  })
})

describe('paying a fine', () => {
  it('books no more than the fine', async () => {
    const c = await fresh()
    await add(c)
    const { id } = await first(c)
    const pay = (amountFils: number) =>
      step(c, id, { kind: 'paid', on: '2027-01-08', amountFils, paidFrom: 'bank' })
    await expect(pay(900_000)).rejects.toMatchObject({ code: 'fine_overpaid' })
    await pay(200_000)
  })
})
