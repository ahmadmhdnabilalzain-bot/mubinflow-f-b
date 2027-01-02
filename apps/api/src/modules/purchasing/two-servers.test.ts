import { purchasingApi as api, identityApi, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { saveFile } from '../../platform/files.ts'
import { testMail } from '../../platform/mail/sender.ts'
import { deliverOrderEmails, readWaitingBills } from './index.ts'

/** An order made and sent at a venue: the cloud sends the email, the supplier confirms there, the venue sees it. */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let venue: Client
const supplierId = newId()
const rice = newId()

beforeAll(async () => {
  servers = await createTwoServers()
  const { owner } = servers.company
  await owner.call(api.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Gulf Foods', email: 'orders@gulf.example.com' },
  })
  await owner.call(stockApi.saveIngredient, {
    params: { id: rice },
    body: { name: 'Rice', category: 'dry', baseUnit: 'g' },
  })
  await owner.call(api.saveSending, { body: { provider: 'test' } })
  await servers.connect()
  const login = await servers.venue.anonymous().call(identityApi.login, {
    body: { email: 'owner1@example.com', password: 'correct horse battery' },
  })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  venue = new Client(servers.venue.app, { token: login.token, branchId: servers.company.branchId })
}, 60_000)
afterAll(() => servers.close())

it('sends from the cloud what was ordered at the venue, and brings the confirmation back', async () => {
  testMail.length = 0
  // The account, with its token, never reaches the venue. Only that email can be used does.
  const accounts = await servers.venue.as(servers.company, (ctx) =>
    ctx.tx.selectFrom('platform.mailAccount').select('id').execute(),
  )
  expect(accounts).toEqual([])
  await until('the venue to know email is set up', async () => (await venue.call(api.channels)).email)

  await servers.unplug()
  const order = await venue.call(api.createOrder, {
    body: {
      supplierId,
      lines: [{ ingredientId: rice, packName: 'Bag', packQty: 5_000_000, packs: 1_000, priceFils: 2_000 }],
    },
  })
  await venue.call(api.sendOrder, { params: { id: order.id }, body: { channel: 'email' } })
  // A venue that has a cloud never sends by itself.
  await deliverOrderEmails(servers.venue.app.services)
  expect(testMail).toEqual([])

  servers.cable.plugIn()
  await servers.settled()
  // The cloud's own loop picks it up.
  await until('the email to leave', async () => testMail.length === 1)
  const token = /supplier-order\/([\w.-]+)/.exec(testMail[0]?.text ?? '')?.[1] ?? ''
  await servers.cloud.anonymous().call(api.confirmOrder, { params: { token } })
  await until('the venue to see it confirmed', async () => {
    const [seen] = (await venue.call(api.orders)).filter((o) => o.id === order.id)
    return seen?.sends[0]?.status === 'sent' && seen.sends[0].confirmedAt !== null
  })
  expect(testMail).toHaveLength(1)
}, 60_000)

it('reads in the cloud a bill photographed at the venue', async () => {
  await servers.company.owner.call(api.saveReader, { body: { provider: 'test' } })
  await until('the venue to know bills can be read', async () => (await venue.call(api.channels)).reader)
  const file = await servers.venue.as(servers.company, (ctx) =>
    saveFile(ctx, {
      data: Buffer.from('Number: V-1\nLine: Rice | 5 | kg | 20.00 | 1.00'),
      mime: 'text/plain',
      origin: 'document',
      isPublic: false,
    }),
  )
  const { id } = await venue.call(api.readBill, { body: { fileId: file.id } })
  // The cloud reads it once the file has arrived, and the venue gets what was read.
  await until(
    'the venue to have the draft',
    async () => {
      await readWaitingBills(servers.cloud.app.services)
      servers.cloud.clock.advance({ seconds: 31 })
      return (await venue.call(api.billDraft, { params: { id } })).status === 'ready'
    },
    30_000,
  )
  const draft = await venue.call(api.billDraft, { params: { id } })
  expect(draft).toMatchObject({ number: 'V-1', lines: [{ ingredientId: rice, qty: 5_000_000 }] })
}, 60_000)

it('brings to the cloud what a cook ticked on the plan while the venue was cut off', async () => {
  const tomorrow = (await venue.call(api.prepPlan, { query: {} })).day
  await servers.unplug()
  await venue.call(api.tickPrep, { params: { ingredientId: rice }, body: { day: tomorrow, done: true } })
  servers.cable.plugIn()
  await until('the tick to reach the cloud', async () => {
    const ticks = await servers.cloud.as(servers.company, (ctx) =>
      ctx.tx.selectFrom('purchasing.prepTick').select('byName').execute(),
    )
    return ticks.length === 1
  })
}, 30_000)
