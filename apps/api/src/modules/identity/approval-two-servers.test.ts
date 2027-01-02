import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let owner: Client
let till: Client

beforeAll(async () => {
  servers = await createTwoServers()
  const { company, venue } = servers
  owner = company.owner
  const email = 'till@example.com'
  await owner.call(identityApi.createUser, {
    body: {
      name: 'Maria',
      email,
      password: 'correct horse battery',
      roles: [{ branchId: company.branchId, builtinRole: 'cashier', roleId: null }],
    },
  })
  await servers.connect()
  const login = await venue.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  till = new Client(venue.app, { token: login.token, branchId: company.branchId })
}, 90_000)
afterAll(() => servers.close())

describe('asking a manager on their phone from a till of a venue server', () => {
  it('reaches a manager in the cloud, and the answer comes back to the till', async () => {
    const { id } = await till.call(identityApi.askApproval, {
      body: {
        permission: 'ordering.discount_large',
        branchId: servers.company.branchId,
        what: 'Table T1',
        action: {
          method: 'POST',
          path: `/ordering/orders/${crypto.randomUUID()}/discounts`,
          body: { kind: 'percent', value: 2_000, reason: 'Late' },
        },
      },
    })
    await until('the question to reach the cloud', async () =>
      (await owner.call(identityApi.waitingApprovals)).some((q) => q.id === id),
    )
    await owner.call(identityApi.decideApproval, { params: { id }, body: { approve: true } })
    let answer: { state: string; approvalToken: string | null } = { state: 'waiting', approvalToken: null }
    await until('the yes to reach the till', async () => {
      answer = await till.call(identityApi.collectApproval, { params: { id } })
      return answer.state !== 'waiting'
    })
    expect(answer.state).toBe('approved')
    expect(answer.approvalToken).toBeTruthy()
  }, 60_000)
})
