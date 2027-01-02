import { identityApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

/** A manager approves from their own phone, without walking to the till (7.5.2). */

let t: TestApp
let company: TestCompany
let cashier: Awaited<ReturnType<TestApp['person']>>
let manager: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  cashier = await t.person(company, 'cashier', { name: 'Omar' })
  manager = await t.person(company, 'manager', { name: 'Sara' })
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 50_000 } })
})
afterAll(() => t.close())

const payIn = { kind: 'pay_in' as const, amountFils: 1_000, reason: 'Change brought' }
const ask = () =>
  cashier.call(identityApi.askApproval, {
    body: { permission: 'payments.drawer', branchId: company.branchId },
  })
const status = (id: string) => cashier.call(identityApi.approvalStatus, { params: { id } })

describe('an approval asked of a phone', () => {
  it('lets the action through once, after a manager says yes', async () => {
    const { id } = await ask()
    expect(await status(id)).toMatchObject({ state: 'waiting', approvalToken: null })
    const waiting = await manager.call(identityApi.approvalRequests)
    expect(waiting).toMatchObject([{ id, requestedBy: 'Omar', permission: 'payments.drawer' }])
    await manager.call(identityApi.answerApproval, { params: { id }, body: { yes: true } })

    const answered = await status(id)
    expect(answered).toMatchObject({ state: 'approved', approverName: 'Sara' })
    const token = answered.approvalToken as string
    await cashier.call(paymentsApi.drawer, { body: payIn, approval: token })
    await expect(cashier.call(paymentsApi.drawer, { body: payIn, approval: token })).rejects.toMatchObject({
      status: 403,
    })
    // The token is handed over once: asking again gives nothing to use.
    expect((await status(id)).approvalToken).toBeNull()
  })

  it('cannot be answered by the one who asked, by somebody without the right, or by a stranger', async () => {
    const { id } = await ask()
    const answer = (who: typeof manager) =>
      who.call(identityApi.answerApproval, { params: { id }, body: { yes: true } })
    await expect(answer(cashier)).rejects.toMatchObject({ status: 403 })
    const waiter = await t.person(company, 'waiter', { name: 'Noor' })
    await expect(answer(waiter)).rejects.toMatchObject({ status: 403 })
    expect(await waiter.call(identityApi.approvalRequests)).toEqual([])
    const other = await t.company()
    await expect(answer(other.owner as never)).rejects.toMatchObject({ status: 404 })
    await expect(manager.call(identityApi.approvalStatus, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it('says no when refused, and lapses after two minutes', async () => {
    const refused = await ask()
    await manager.call(identityApi.answerApproval, { params: { id: refused.id }, body: { yes: false } })
    expect(await status(refused.id)).toMatchObject({ state: 'refused', approvalToken: null })

    const old = await ask()
    t.clock.advance({ minutes: 3 })
    expect(await status(old.id)).toMatchObject({ state: 'lapsed' })
    await expect(
      manager.call(identityApi.answerApproval, { params: { id: old.id }, body: { yes: true } }),
    ).rejects.toMatchObject({ code: 'approval_lapsed' })
  })
})
