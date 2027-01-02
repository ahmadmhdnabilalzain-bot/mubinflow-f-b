import { identityApi, noticesApi, purchasingApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { testMail } from '../mail/sender.ts'
import { deliverNotices } from './send.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>

beforeAll(async () => {
  servers = await createTwoServers()
  const owner = servers.company.owner
  await owner.call(purchasingApi.saveSending, {
    body: { provider: 'test', fromAddress: 'alerts@example.com' },
  })
  await owner.call(noticesApi.saveChoice, {
    body: { kind: 'insights.cash_short', inApp: true, push: true, email: true, whatsapp: false },
  })
  await servers.connect()
}, 60_000)
afterAll(() => servers.close())

it('sends an alert raised in the venue once, from the cloud, when it arrives there', async () => {
  const { company, venue, cloud } = servers
  testMail.length = 0
  await servers.unplug()
  await venue.as(company, (ctx) =>
    ctx.notify({
      kind: 'insights.cash_short',
      permission: 'insights.receive_alerts',
      branchId: company.branchId,
    }),
  )
  await venue.drainEvents()
  await deliverNotices(venue.app.services)
  expect(testMail).toHaveLength(0)

  servers.cable.plugIn()
  await servers.settled()
  await until('the email to leave', async () => {
    await cloud.drainEvents()
    await deliverNotices(cloud.app.services)
    return testMail.length === 1
  })
  await deliverNotices(venue.app.services)
  await deliverNotices(cloud.app.services)
  expect(testMail).toHaveLength(1)
  // Choices are made in the cloud; the venue has them for the alerts it shows.
  const venueList = await company.owner.call(identityApi.listNotifications, { query: {} })
  expect(venueList.items.map((n) => n.kind)).toContain('insights.cash_short')
})
