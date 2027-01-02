import { identityApi, orderingApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
let company: TestCompany

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const ago = (days: number) => localDate(new Date(t.clock.now().getTime() - days * 86_400_000))

describe('how far back a person may look', () => {
  it('is set by the owner and holds on dated lists', async () => {
    const manager = await t.person(company, 'manager', { name: 'Omar' })
    const old = { from: ago(90), to: ago(0) }
    await expect(manager.call(orderingApi.history, { query: old })).resolves.toBeTruthy()

    const omar = (await company.owner.call(identityApi.listUsers)).find((u) => u.name === 'Omar')
    expect(omar?.reportDays).toBeNull()
    const { id, hasPassword, hasPin, hasTwoStep, ...rest } = omar as NonNullable<typeof omar>
    await company.owner.call(identityApi.updateUser, {
      params: { id },
      body: { ...rest, reportDays: 30 } as never,
    })

    await expect(manager.call(orderingApi.history, { query: old })).rejects.toMatchObject({
      code: 'history_limit',
    })
    await expect(
      manager.call(orderingApi.history, { query: { from: ago(10), to: ago(0) } }),
    ).resolves.toBeTruthy()
    await expect(manager.call(orderingApi.history, { query: {} })).resolves.toBeTruthy()
    // The owner is never shut out.
    await expect(company.owner.call(orderingApi.history, { query: old })).resolves.toBeTruthy()
  })
})
