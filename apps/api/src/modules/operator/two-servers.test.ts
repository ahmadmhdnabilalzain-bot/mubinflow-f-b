import {
  customersApi,
  featuresOf,
  identityApi,
  licenceApi,
  operatorAuthApi,
  orderingApi,
  purchasingApi,
  subscriptionApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_URL } from '../../../test/connection.ts'
import { Client, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { operatorOwner, STAFF_PASSWORD, type StaffClient } from '../../../test/operator-fixture.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { totpCode } from '../../platform/crypto.ts'

let servers: Awaited<ReturnType<typeof createTwoServers>>
let cloud: TestApp
let venue: TestApp
let company: TestCompany
let seller: StaffClient
let inVenue: Client

const today = (t: TestApp) => t.clock.now().toISOString().slice(0, 10)

const ownerOnVenue = async () => {
  const login = await venue
    .anonymous()
    .call(identityApi.login, { body: { email: 'owner1@example.com', password: 'correct horse battery' } })
  if (login.next !== 'done') throw new Error('Sign-in did not finish')
  inVenue = new Client(venue.app, {
    token: login.token,
    branchId: company.branchId,
    companyId: company.companyId,
  })
}
const state = () => inVenue.call(subscriptionApi.accountState)
const sellAtCounter = () => inVenue.call(orderingApi.openOrder, { body: { channel: 'counter' } })
const office = () =>
  inVenue.call(purchasingApi.saveSupplier, {
    params: { id: crypto.randomUUID() },
    body: { name: `Supplier ${crypto.randomUUID()}` },
  })
const licenceRows = () =>
  venue.as(company, (ctx) => ctx.tx.selectFrom('operator.licence').select(['body', 'signature']).execute())

beforeAll(async () => {
  servers = await createTwoServers()
  ;({ cloud, venue, company } = servers)
  seller = await operatorOwner(cloud)
  await servers.connect()
  await ownerOnVenue()
})
afterAll(() => servers.close())

describe('a venue server and the account', () => {
  it('receives a signed licence when the plan changes, and goes by it', async () => {
    await seller.call(customersApi.setCustomerPlan, {
      params: { id: company.companyId },
      body: { plan: 'restaurant' },
    })
    await until('the licence to arrive', async () => (await licenceRows()).length === 1)
    expect((await state()).features).toEqual(featuresOf('restaurant', [])) // The plan has no accounting: refused by the venue's server itself.
    await servers.unplug()
    await expect(office()).resolves.toBeDefined()
    await expect(sellAtCounter()).resolves.toBeDefined()
    await expect(inVenue.call(licenceApi.licence)).resolves.toMatchObject({
      onOwnServer: true,
      installationId: company.companyId,
      validUntil: addDays(today(venue), 90),
    })
  })

  it('goes on selling for months without the internet, warns early, and in the end limits only the office', async () => {
    const start = today(venue)
    venue.clock.advance({ days: 20 })
    await ownerOnVenue()
    expect(await state()).toMatchObject({ level: 'full', warnings: [] })
    venue.clock.advance({ days: 20 })
    await ownerOnVenue()
    expect(await state()).toMatchObject({
      level: 'full',
      warnings: [{ code: 'licence_old', on: addDays(start, 121) }],
    })
    venue.clock.advance({ days: 90 })
    await ownerOnVenue()
    expect(await state()).toMatchObject({ level: 'limited', reason: 'licence_old' })
    await expect(office()).rejects.toMatchObject({ code: 'account_limited' })
    await expect(sellAtCounter()).resolves.toBeDefined()
    // A clock set back does not help further than to the day the licence was written.
    venue.clock.set(`${addDays(start, -400)}T08:00:00Z`)
    await ownerOnVenue()
    expect((await state()).level).toBe('full')
    expect((await licenceRows()).length).toBe(1)
    venue.clock.set(cloud.clock.now().toISOString())
    await ownerOnVenue()
  })

  it('does not believe a licence that was changed', async () => {
    const [row] = await licenceRows()
    const change = (body: string) =>
      venue.as(company, (ctx) => ctx.tx.updateTable('operator.licence').set({ body }).execute())
    await change((row?.body ?? '').replace('"stock"', '"accounting"'))
    expect(await state()).toMatchObject({ level: 'limited', reason: 'licence_old' })
    await change(row?.body ?? '')
    expect((await state()).level).toBe('full')
  })

  it('loads a licence file by hand, but only the seller’s, for this server, and not an older one', async () => {
    const issue = (installationId: string) =>
      seller.call(customersApi.issueLicence, {
        body: {
          installationId,
          branchId: company.branchId,
          plan: 'complete',
          validUntil: addDays(today(cloud), 365),
        },
      })
    cloud.clock.advance({ minutes: 5 })
    const file = await issue(company.companyId)
    const load = (body: typeof file) => inVenue.call(licenceApi.importLicence, { body })
    await expect(load({ ...file, body: `${file.body.replace('complete', 'start')} ` })).rejects.toMatchObject(
      {
        code: 'licence_invalid',
      },
    )
    await expect(load(await issue(crypto.randomUUID()))).rejects.toMatchObject({ code: 'licence_invalid' })
    const [old] = await licenceRows()
    await load(file)
    expect((await state()).features).toContain('accounting')
    const publicKey = file.publicKey
    await expect(
      load({ body: old?.body ?? '', signature: old?.signature ?? '', publicKey }),
    ).rejects.toMatchObject({
      code: 'licence_older',
    })
  })

  it('tells the seller how the nightly backup went, also after a time without internet', async () => {
    const name = new URL(venue.app.services.config.databaseUrl).pathname.slice(1)
    const owner = new pg.Client({ connectionString: ADMIN_URL(name) })
    await owner.connect()
    // As deploy/nightly.sh does it.
    await owner.query('select operator.note_backup(true)')
    await owner.query('select operator.note_backup(false)')
    await owner.end()
    servers.cable.plugIn()
    await servers.settled()
    const again = await cloud.anonymous().call(operatorAuthApi.operatorLogin, {
      body: {
        email: seller.email,
        password: STAFF_PASSWORD,
        code: totpCode(seller.secret, cloud.clock.now()),
      },
    })
    if (again.next === 'done') seller.token = again.token
    await until('the reports to arrive', async () => {
      const detail = await seller.call(customersApi.customer, { params: { id: company.companyId } })
      return detail.venues[0]?.server?.lastBackupOk === false
    })
    const list = await seller.call(customersApi.listCustomers)
    expect(list[0]?.problems.map((p) => p.code)).toContain('backup_failed')
    // The console cannot be used on the venue's server, whoever asks.
    await expect(inVenue.call(customersApi.listCustomers)).rejects.toMatchObject({ status: 401 })
    // The cloud's accounts of the seller never travel to a venue.
    const staff = await venue.app.services.db
      .transaction()
      .execute(async (tx) => tx.selectFrom('operator.staff').selectAll().execute())
    expect(staff).toEqual([])
  })

  it('tells the seller when a new version did not start on the venue’s computer', async () => {
    const note = async (ok: boolean, detail: string) => {
      venue.clock.advance({ minutes: 1 })
      await venue.as(company, (ctx) =>
        ctx.tx
          .insertInto('upkeep.run')
          .values({
            id: ctx.newId(),
            companyId: ctx.companyId,
            branchId: company.branchId,
            kind: 'update',
            ok,
            at: ctx.now.toISOString(),
            detail,
          })
          .execute(),
      )
      await servers.settled()
      const list = await seller.call(customersApi.listCustomers)
      return list.find((c) => c.id === company.companyId)?.problems.filter((p) => p.code === 'update_failed')
    }
    expect(await note(false, 'taken_back:3.0.0')).toMatchObject([{ branchName: 'Main' }])
    expect(await note(true, 'installed:3.0.1')).toEqual([])
    // A version that could not be fetched yet is tried again the next night: nothing for the seller to do.
    expect(await note(false, 'not_fetched:offline')).toEqual([])
  })
})
