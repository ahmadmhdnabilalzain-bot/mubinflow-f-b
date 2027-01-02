import { identityApi, orderingApi, paymentsApi, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function newWaiter() {
  const company = await t.company()
  await giveTrn(company)
  const menu: SeededMenu = await seedMenu(t, company)
  const manager = await t.person(company, 'manager', { name: 'Maya' })
  const waiter = await t.person(company, 'manager', { name: 'Nima', pin: '2468' })
  const staffId = newId()
  await company.owner.call(peopleApi.saveStaff, {
    params: { id: staffId },
    body: {
      name: 'Nima',
      job: 'waiter',
      userId: waiter.userId,
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2026-12-30',
    },
  })
  return { company, menu, manager, waiter, staffId }
}

const done = (day: { tasks: { key: string; done: boolean }[] } | null | undefined) =>
  (day?.tasks ?? []).filter((task) => task.done).map((task) => task.key)

describe('the first shift', () => {
  it('is started for a new person, ticks itself from the clock and the practice till, and is signed', async () => {
    const { company, menu, manager, waiter, staffId } = await newWaiter()
    expect((await manager.call(peopleApi.firstDays)).waiting.map((w) => w.id)).toEqual([staffId])
    const id = newId()
    await manager.call(peopleApi.startFirstDay, { body: { id, staffId } })
    await manager.call(peopleApi.startFirstDay, { body: { id: newId(), staffId } })
    const board = await manager.call(peopleApi.firstDays)
    expect(board.items).toHaveLength(1)
    expect(board.waiting).toEqual([])

    await expect(manager.call(peopleApi.signFirstDay, { params: { id } })).rejects.toMatchObject({
      code: 'first_day_open',
    })
    const mine = async () => (await waiter.call(peopleApi.myFirstDay)).firstDay
    expect(done(await mine())).toEqual([])

    for (const task of ['safety', 'hygiene', 'allergy', 'team'] as const) {
      await waiter.call(peopleApi.tickFirstDay, { params: { id }, body: { task } })
      await waiter.call(peopleApi.tickFirstDay, { params: { id }, body: { task } })
    }
    await expect(
      waiter.call(peopleApi.tickFirstDay, { params: { id }, body: { task: 'practice_pay' } }),
    ).rejects.toMatchObject({ code: 'first_day_seen' })
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Door', kind: 'till' },
    })
    const door = new Client(t.app, { branchId: company.branchId })
    door.deviceToken = (await door.call(identityApi.pairDevice, { body: { code: pairingCode } })).deviceToken
    door.token = (
      await door.call(identityApi.pinLogin, { body: { userId: waiter.userId, pin: '2468' } })
    ).token
    await door.call(peopleApi.clock, { body: { kind: 'in', location: null } })

    await waiter.call(orderingApi.startPractice, { body: {} })
    const order = await waiter.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const full = await waiter.call(orderingApi.addLines, {
      params: { id: order.id },
      body: { lines: [{ menuItemId: menu.items.latte, qty: 1_000 }], send: true },
    })
    expect(done(await mine())).toContain('practice_send')
    expect(done(await mine())).not.toContain('practice_pay')
    const checkId = full.checks[0]?.id ?? ''
    const due = (await waiter.call(paymentsApi.check, { params: { id: checkId } })).cashDueFils
    await waiter.call(paymentsApi.pay, {
      params: { id: checkId },
      body: { paymentId: newId(), method: 'cash', amountFils: due },
    })
    expect(done(await mine())).toHaveLength(8)

    await manager.call(peopleApi.signFirstDay, { params: { id } })
    await manager.call(peopleApi.signFirstDay, { params: { id } })
    expect(await mine()).toBeNull()
    expect((await manager.call(peopleApi.firstDays)).items[0]?.signed?.by).toBe('Maya')
  })

  it('is signed by somebody else, and belongs to its company and branch', async () => {
    const { company, manager, waiter, staffId } = await newWaiter()
    const id = newId()
    await manager.call(peopleApi.startFirstDay, { body: { id, staffId } })
    await expect(waiter.call(peopleApi.signFirstDay, { params: { id } })).rejects.toMatchObject({
      code: 'own_request',
    })
    const other = await newWaiter()
    await expect(other.manager.call(peopleApi.signFirstDay, { params: { id } })).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(
      other.waiter.call(peopleApi.tickFirstDay, { params: { id }, body: { task: 'team' } }),
    ).rejects.toMatchObject({ code: 'not_found' })
    const { id: mall } = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const atMall = await t.person(company, 'manager', { branchId: mall })
    await expect(
      atMall.call(peopleApi.startFirstDay, { body: { id: newId(), staffId } }),
    ).rejects.toMatchObject({
      code: 'not_found',
    })
  })
})
