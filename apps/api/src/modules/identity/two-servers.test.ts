import { identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { totpCode } from '../../platform/crypto.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
beforeAll(async () => {
  servers = await createTwoServers()
}, 30_000)
afterAll(() => servers.close())

describe('recovery with a server in the venue', () => {
  it('works at the venue without internet, and ends old sessions everywhere once the line is back', async () => {
    const { cloud, venue, company } = servers
    const { secret } = await company.owner.call(identityApi.startTwoStep)
    const { recoveryCodes } = await company.owner.call(identityApi.confirmTwoStep, {
      body: { secret, code: totpCode(secret, cloud.clock.now()) },
    })
    await servers.connect()
    await servers.unplug()
    const email = 'owner1@example.com'
    const password = 'set while offline!'
    await venue
      .anonymous()
      .call(identityApi.recover, { body: { email, recoveryCode: recoveryCodes[0] as string, password } })
    const done = await venue
      .anonymous()
      .call(identityApi.login, { body: { email, password, code: recoveryCodes[1] as string } })
    expect(done).toMatchObject({ next: 'done' })

    servers.cable.plugIn()
    await servers.settled()
    await until('the cloud to end the old session', () =>
      company.owner.call(identityApi.me).then(
        () => false,
        () => true,
      ),
    )
    const atCloud = await cloud
      .anonymous()
      .call(identityApi.login, { body: { email, password, code: recoveryCodes[2] as string } })
    expect(atCloud).toMatchObject({ next: 'done' })
    // A code used at the venue is used everywhere.
    await expect(
      new Client(cloud.app).call(identityApi.login, {
        body: { email, password, code: recoveryCodes[1] as string },
      }),
    ).rejects.toMatchObject({ code: 'wrong_login' })
  }, 60_000)
})
