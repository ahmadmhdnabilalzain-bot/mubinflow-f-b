import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../harness.ts'

/** Money on account, and money of the owner. */

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

describe('accounts that pay later', () => {
  it('are not opened up or settled from a till after a PIN', async () => {
    const manager = await t.person(company, 'manager', { pin: '6173' })
    const { pairingCode } = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Till', kind: 'till' },
      branchId: company.branchId,
    })
    const till = new Client(t.app, { branchId: company.branchId })
    const paired = await till.call(identityApi.pairDevice, { body: { code: pairingCode } })
    till.deviceToken = paired.deviceToken
    const signedIn = await till.call(identityApi.pinLogin, {
      body: { userId: manager.userId, pin: '6173' },
    })
    till.token = signedIn.token
    await expect(till.call(ledgerApi.houseAccounts)).rejects.toMatchObject({ status: 403 })
    await manager.call(ledgerApi.houseAccounts)
  })
})

describe('what the owner paid', () => {
  it('is booked only by somebody who looks after all branches', async () => {
    await company.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const accountant = await t.person(company, 'accountant', { branchId: company.branchId })
    const asset = (paidFrom: 'owner_capital' | 'owned_before' | 'bank') =>
      accountant.call(ledgerApi.addAsset, {
        body: {
          name: 'Oven',
          branchId: company.branchId,
          boughtOn: '2026-12-01',
          grossFils: 1_000_000,
          months: 60,
          paidFrom,
        },
      })
    for (const paidFrom of ['owner_capital', 'owned_before'] as const) {
      await expect(asset(paidFrom)).rejects.toMatchObject({ status: 403 })
    }
    // Their own branch's money is theirs to book.
    await asset('bank')
    const accounts = await company.owner.call(ledgerApi.accounts)
    const cost = accounts.find((a) => a.type === 'expense')?.id as string
    await expect(
      accountant.call(ledgerApi.addExpense, {
        body: {
          date: '2026-12-01',
          accountId: cost,
          grossFils: 5_000,
          paidFrom: 'owner_capital',
          branchId: company.branchId,
        },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })
})
