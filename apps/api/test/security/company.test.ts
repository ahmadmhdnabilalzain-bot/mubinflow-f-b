import { canteenApi, groupsApi, identityApi, libraryApi, popupApi, setupApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'

/** What belongs to all branches is not changed by whoever runs one of them. */

let t: TestApp
let company: TestCompany
let manager: Client
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(identityApi.createBranch, {
    body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
  })
  manager = await t.person(company, 'manager', { branchId: company.branchId })
})
afterAll(() => t.close())

const SUPPLIERS = {
  kind: 'suppliers' as const,
  apply: true,
  fileName: 'suppliers.csv',
  rows: [{ name: 'Gulf Foods' }],
}
const refused = { code: 'all_branches_needed' }

describe('a file brought in', () => {
  it('needs the right in every branch when it writes what all branches share', async () => {
    await expect(manager.call(setupApi.runImport, { body: SUPPLIERS })).rejects.toMatchObject(refused)
    const { runId } = await company.owner.call(setupApi.runImport, {
      body: SUPPLIERS,
      branchId: company.branchId,
    })
    await expect(
      manager.call(setupApi.undoImport, { params: { id: runId as string } }),
    ).rejects.toMatchObject(refused)
  })

  it('still lets a manager bring in the staff of their branch', async () => {
    const done = await manager.call(setupApi.runImport, {
      body: { kind: 'staff', apply: false, fileName: 'staff.csv', rows: [{ name: 'Noor', role: 'waiter' }] },
    })
    expect(done.rows).toMatchObject([{ action: 'create' }])
  })

  it('is not brought in from a till after a PIN', async () => {
    const owner = await t.person(company, 'owner', { pin: '7391' })
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Till', kind: 'till' },
      branchId: company.branchId,
    })
    const onTill = new Client(t.app, { branchId: company.branchId })
    onTill.deviceToken = (
      await onTill.call(identityApi.pairDevice, { body: { code: pairingCode } })
    ).deviceToken
    const signedIn = await onTill.call(identityApi.pinLogin, { body: { userId: owner.userId, pin: '7391' } })
    onTill.token = signedIn.token
    await expect(onTill.call(setupApi.runImport, { body: SUPPLIERS })).rejects.toMatchObject({ status: 403 })
  })
})

describe('what all branches share', () => {
  it('is not changed from one of them', async () => {
    const id = newId()
    const calls = [
      () => manager.call(setupApi.takeSample),
      () => manager.call(setupApi.publishSample),
      () => manager.call(setupApi.makeDoorItems),
      () =>
        manager.call(libraryApi.add, {
          body: {
            brandId: id,
            menuId: null,
            sectionId: null,
            confirmed: true,
            dishes: [{ key: 'hummus', priceFils: 100 }],
            recipes: false,
            ingredients: [],
          },
        }),
      () => manager.call(groupsApi.franchise),
      () => manager.call(groupsApi.fees, { query: { month: '2026-12' } }),
      () =>
        manager.call(canteenApi.saveAccount, {
          params: { id },
          body: { name: 'Sami', code: 'E1', kind: 'prepaid' },
        }),
      () => manager.call(canteenApi.statements, { query: { month: '2026-12' } }),
      () => manager.call(popupApi.list),
    ]
    for (const [i, call] of calls.entries()) {
      await expect(call(), `call ${i}`).rejects.toMatchObject({ status: 403 })
    }
  })
})
