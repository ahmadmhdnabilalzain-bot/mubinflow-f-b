import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'
import { type SeededMenu, seedMenu } from '../menu-fixture.ts'

/** A yes from a manager's phone is for one thing, in one branch. A limit on what someone sees is not theirs to lift. */

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let waiter: Client
let manager: Client & { userId: string }
let marina = ''
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  waiter = await t.person(company, 'waiter')
  manager = await t.person(company, 'manager', { branchId: company.branchId })
  marina = (
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
    })
  ).id
})
afterAll(() => t.close())

async function openBill() {
  const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  await waiter.call(orderingApi.addLines, {
    params: { id: order.id },
    body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: false, holdCourses: [] },
  })
  return order.id
}
const discount = (value: number) => ({ kind: 'percent' as const, value, reason: 'Late' })
const give = (id: string, value: number, approval: string) =>
  waiter.call(orderingApi.addDiscount, { params: { id }, body: discount(value), approval })
const ask = (id: string, value: number, branchId: string | null = company.branchId) =>
  waiter.call(identityApi.askApproval, {
    body: {
      permission: 'ordering.discount_large',
      branchId,
      what: 'Table T1',
      action: { method: 'POST', path: `/ordering/orders/${id}/discounts`, body: discount(value) },
    },
  })
const yes = async (id: string) => {
  await manager.call(identityApi.decideApproval, { params: { id }, body: { approve: true } })
  return (await waiter.call(identityApi.collectApproval, { params: { id } })).approvalToken as string
}

describe('a yes from a manager’s phone', () => {
  it('shows what is asked for, and is for that and nothing else', async () => {
    const bill = await openBill()
    const other = await openBill()
    const { id } = await ask(bill, 2_000)
    expect(await manager.call(identityApi.waitingApprovals)).toContainEqual(
      expect.objectContaining({
        id,
        figures: { reason: 'Late' },
        subject: expect.objectContaining({ fromFils: 4_500, toFils: 3_600 }),
      }),
    )
    const token = await yes(id)
    // Asked for twenty percent on one bill: not spent on fifty, nor on another bill.
    await expect(give(bill, 5_000, token)).rejects.toMatchObject({ status: 403 })
    await expect(give(other, 2_000, token)).rejects.toMatchObject({ status: 403 })
    await expect(give(bill, 2_000, token)).resolves.toBeTruthy()
  })

  it('shows the sum the server works out, never one the asker sends along', async () => {
    const bill = await openBill()
    await waiter.call(identityApi.askApproval, {
      body: {
        permission: 'ordering.void_sent',
        branchId: company.branchId,
        what: 'Table T1',
        action: {
          method: 'POST',
          path: `/ordering/orders/${bill}/cancel`,
          body: { reason: 'Left', made: false, amountFils: 1 },
        },
      },
    })
    const row = (await manager.call(identityApi.waitingApprovals)).find(
      (r) => r.permission === 'ordering.void_sent',
    )
    expect(row?.subject?.amountFils).toBeGreaterThan(100)
    expect(row?.figures).toEqual({ reason: 'Left' })
  })

  it('is asked for in a branch of the one who asks, and answered there', async () => {
    const bill = await openBill()
    await expect(ask(bill, 2_000, null)).rejects.toMatchObject({ code: 'branch_required' })
    const { id } = await ask(bill, 2_000, marina)
    // The manager of the first branch has no say in Marina.
    await expect(
      manager.call(identityApi.decideApproval, { params: { id }, body: { approve: true } }),
    ).rejects.toMatchObject({ status: 403 })
  })
})

describe('how far back somebody may look', () => {
  it('is set by an owner only, and passes to the accounts they make', async () => {
    const rest = async () => {
      const found = (await company.owner.call(identityApi.listUsers)).find((u) => u.id === manager.userId)
      const { id, hasPassword, hasPin, hasTwoStep, ...user } = found as NonNullable<typeof found>
      return user
    }
    const change = async (who: Client, reportDays: number | null) =>
      who.call(identityApi.updateUser, {
        params: { id: manager.userId },
        body: { ...(await rest()), reportDays } as never,
      })
    await change(company.owner, 30)
    await expect(change(manager, null)).rejects.toMatchObject({ code: 'owner_only' })
    await expect(change(manager, 3_000)).rejects.toMatchObject({ code: 'owner_only' })
    const made = await manager.call(identityApi.createUser, {
      body: {
        name: 'Second Self',
        roles: [{ branchId: company.branchId, builtinRole: 'waiter', roleId: null }],
      },
    })
    expect(made.reportDays).toBe(30)
  })
})
