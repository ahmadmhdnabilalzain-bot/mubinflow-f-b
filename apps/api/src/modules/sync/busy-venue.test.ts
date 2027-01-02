import { identityApi, orderingApi } from '@mubinflow/contracts'
import { afterAll, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers } from '../../../test/two-servers.ts'

const servers = await createTwoServers()
afterAll(() => servers.close())

// A venue server asks, with every change, whether its branch is still its own. Asked on a second database connection,
// as many changes at once as there are connections left all of them waiting for each other, for good.
it('takes more orders at the same moment than it has database connections', async () => {
  const { venue, company } = servers
  const who = { email: 'waiter@busy.example.com', password: 'correct horse battery' }
  await company.owner.call(identityApi.createUser, {
    body: { name: 'Youssef', ...who, roles: [{ branchId: null, builtinRole: 'waiter', roleId: null }] },
  })
  await servers.connect()
  await servers.settled()
  const login = await venue.anonymous().call(identityApi.login, { body: who })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  const waiter = new Client(venue.app, { token: login.token, branchId: company.branchId })
  const opened = await Promise.all(
    Array.from({ length: 60 }, () => waiter.call(orderingApi.openOrder, { body: { channel: 'takeaway' } })),
  )
  expect(new Set(opened.map((o) => o.number)).size).toBe(60)
})
