import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
})
afterAll(() => t.close())

const signedIn = async (role: 'kitchen' | 'host') => {
  const who = { email: `${role}@shared.example.com`, password: 'correct horse battery' }
  await company.owner.call(identityApi.createUser, {
    body: { name: role, ...who, roles: [{ branchId: null, builtinRole: role, roleId: null }] },
  })
  const login = await t.anonymous().call(identityApi.login, { body: who })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  return new Client(t.app, { token: login.token, branchId: company.branchId })
}

// Screens that ask at the same moment share one answer. It must show what was done before they asked, and must not
// reach somebody who may not read it.
it('answers many screens at once with what is there, and refuses who may not look', async () => {
  const kitchen = await signedIn('kitchen')
  const host = await signedIn('host')
  const look = () => Promise.all(Array.from({ length: 8 }, () => company.owner.call(orderingApi.board)))
  const early = look()
  const opened = await company.owner.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })
  for (const board of await look()) expect(board.orders.map((o) => o.id)).toContain(opened.id)
  await early
  const asked = await Promise.allSettled([
    kitchen.call(orderingApi.kitchen, { query: {} }),
    host.call(orderingApi.kitchen, { query: {} }),
  ])
  expect(asked.map((a) => a.status)).toEqual(['fulfilled', 'rejected'])
})
