import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let waiter: Client
let manager: Client

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  menu = await seedMenu(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  manager = await t.person(company, 'manager', { name: 'Omar' })
})
afterAll(() => t.close())

const LATE = { kind: 'percent' as const, value: 2_000, reason: 'Late' }
const ask = (orderId: string = crypto.randomUUID(), permission = 'ordering.discount_large') =>
  waiter.call(identityApi.askApproval, {
    body: {
      permission,
      branchId: company.branchId,
      what: 'Table T1',
      action: { method: 'POST', path: `/ordering/orders/${orderId}/discounts`, body: LATE },
    },
  })
const collect = (id: string, who = waiter) => who.call(identityApi.collectApproval, { params: { id } })
const decide = (id: string, approve: boolean, who = manager) =>
  who.call(identityApi.decideApproval, { params: { id }, body: { approve } })

describe('asking a manager to approve from their phone', () => {
  it('tells the people who may approve, and only they see the question', async () => {
    const { id } = await ask()
    await t.drainEvents()
    const notes = (await manager.call(identityApi.listNotifications, { query: {} })).items
    expect(notes.find((n) => n.kind === 'identity.approval_asked')).toMatchObject({ link: '/approvals' })
    expect(await manager.call(identityApi.waitingApprovals)).toContainEqual(
      expect.objectContaining({ id, requestedName: 'Sara', what: 'Table T1' }),
    )
    expect(await waiter.call(identityApi.waitingApprovals)).toEqual([])
    await expect(decide(id, true, waiter)).rejects.toMatchObject({ status: 403 })
    expect((await collect(id)).state).toBe('waiting')
  })

  it('gives the one who asked a yes that works once, for that permission only', async () => {
    const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 1_000 }], send: false, holdCourses: [] },
    })
    const { id } = await ask(order.id)
    await decide(id, true)
    await expect(collect(id, manager)).rejects.toMatchObject({ status: 404 })
    const answer = await collect(id)
    expect(answer).toMatchObject({ state: 'approved', approverName: 'Omar' })
    expect((await collect(id)).state).toBe('gone')

    const discount = (approval: string | null) =>
      waiter.call(orderingApi.addDiscount, {
        params: { id: order.id },
        body: LATE,
        ...(approval ? { approval } : {}),
      })
    await expect(discount(null)).rejects.toMatchObject({ status: 403 })
    await expect(discount(answer.approvalToken)).resolves.toBeTruthy()
    await expect(discount(answer.approvalToken)).rejects.toMatchObject({ status: 403 })
  })

  it('takes a no, and nothing answered too late', async () => {
    const refused = await ask()
    await decide(refused.id, false)
    expect(await collect(refused.id)).toMatchObject({ state: 'refused', approvalToken: null })
    await expect(decide(refused.id, true)).rejects.toMatchObject({ code: 'approval_gone' })

    const late = await ask()
    t.clock.advance({ minutes: 6 })
    await expect(decide(late.id, true)).rejects.toMatchObject({ code: 'approval_gone' })
    expect((await collect(late.id)).state).toBe('gone')
  })

  it('says which dish and how much, from the order itself and not from the one who asks', async () => {
    const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
    const sent = await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.margherita, qty: 2_000 }], send: true, holdCourses: [] },
    })
    const line = sent.lines[0]
    const { id } = await waiter.call(identityApi.askApproval, {
      body: {
        permission: 'ordering.void_sent',
        branchId: company.branchId,
        what: 'Take order',
        action: {
          method: 'POST',
          path: `/ordering/lines/${line?.id}/cancel`,
          body: { reason: 'Cold', made: true, qty: 1_000 },
        },
      },
    })
    const row = (await manager.call(identityApi.waitingApprovals)).find((r) => r.id === id)
    expect(row?.subject).toEqual({
      name: 'Margherita',
      nameAr: 'مارغريتا',
      amountFils: (line?.amountFils ?? 0) / 2,
      fromFils: null,
      toFils: null,
    })
    expect(row?.figures).toEqual({ reason: 'Cold' })
  })

  it('goes on listing the questions when one names something of a branch', async () => {
    await waiter.call(identityApi.askApproval, {
      body: {
        permission: 'ordering.discount_large',
        branchId: company.branchId,
        what: 'Containers',
        action: {
          method: 'POST',
          path: `/segments/container-loans/${crypto.randomUUID()}/return`,
          body: { returnId: crypto.randomUUID(), back: 1 },
        },
      },
    })
    await expect(manager.call(identityApi.waitingApprovals)).resolves.toBeDefined()
  })
})
