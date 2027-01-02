import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { catalogApi, identityApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../test/harness.ts'
import { type SeededMenu, seedMenu } from '../test/menu-fixture.ts'
import { invoiceNumbers, sell } from '../test/two-servers.ts'
import { moveIn, moveOut } from './move.ts'

/** A venue that ran on its own, with months of records, moves to a cloud. */

let venue: TestApp
let cloud: TestApp
let company: TestCompany
let menu: SeededMenu
let file = ''
let written: Awaited<ReturnType<typeof moveOut>>
const picture = crypto.randomUUID()

beforeAll(async () => {
  venue = await createTestApp({ nodeKind: 'venue' })
  cloud = await createTestApp()
  // Somebody else is on the cloud already.
  await cloud.company()
  company = await venue.company()
  menu = await seedMenu(venue, company)
  await sell(venue, company, 2_500)
  await sell(venue, company, 4_000)
  await venue.as(company, async (ctx) => {
    await ctx.tx
      .insertInto('platform.file')
      .values({
        id: picture,
        companyId: ctx.companyId,
        mime: 'image/png',
        size: 3,
        isPublic: false,
        name: 'paper.png',
      })
      .execute()
    await ctx.services.files.write(picture, Buffer.from('abc'))
  })
  await venue.drainEvents()
  file = path.join(mkdtempSync(path.join(tmpdir(), 'mf-move-')), 'venue.mfmove')
  written = await moveOut(venue.app.services.config, file)
}, 60_000)
afterAll(async () => {
  await venue.close()
  await cloud.close()
})

const books = (t: TestApp) =>
  t.as(company, async (ctx) => {
    const lines = await ctx.tx
      .selectFrom('ledger.line')
      .select(['accountId', 'debitFils', 'creditFils'])
      .execute()
    // The totals are not sent: the other server works them out again from the lines.
    const totals = await ctx.tx
      .selectFrom('ledger.monthTotal')
      .select(['accountId', 'month', 'debitFils', 'creditFils'])
      .execute()
    return [
      ...lines.map((l) => `${l.accountId} ${l.debitFils} ${l.creditFils}`),
      ...totals.map((m) => `${m.accountId} ${m.month} ${m.debitFils} ${m.creditFils}`),
    ].sort()
  })

describe('moving to the cloud', () => {
  it('writes a file that shows nothing without its password', async () => {
    expect(written.rows).toBeGreaterThan(50)
    expect(written.files).toBe(1)
    const bytes = readFileSync(file)
    expect(bytes.includes('example.com')).toBe(false)
    await expect(moveIn(cloud.app.services.config, file, 'guessed')).rejects.toThrow('password is wrong')
    const damaged = `${file}.damaged`
    const changed = Buffer.from(bytes)
    changed[changed.length - 40] = (changed[changed.length - 40] ?? 0) ^ 1
    writeFileSync(damaged, changed)
    await expect(moveIn(cloud.app.services.config, damaged, written.password)).rejects.toThrow('damaged')
    await expect(moveOut(venue.app.services.config, file)).rejects.toThrow()
    expect(readFileSync(file).length).toBe(bytes.length)
  })

  it('is refused on a venue server', async () => {
    await expect(moveIn(venue.app.services.config, file, written.password)).rejects.toThrow('cloud server')
  })

  it('brings the company over, with its sales, books, files and the next invoice number', async () => {
    const moved = await moveIn(cloud.app.services.config, file, written.password)
    expect(moved).toMatchObject({ rows: written.rows, files: 1 })
    await cloud.drainEvents()

    // The owner signs in on the cloud with the same password and finds the menu.
    const email = await venue.as(company, async (ctx) => {
      const row = await ctx.tx.selectFrom('identity.appUser').select('email').executeTakeFirstOrThrow()
      return row.email ?? ''
    })
    const login = await new Client(cloud.app).call(identityApi.login, {
      // The test cloud has somebody else with the same address: the person says which company.
      body: { email, password: 'correct horse battery', companyId: company.companyId },
    })
    if (login.next !== 'done') throw new Error(`Sign-in did not finish: ${login.next}`)
    const owner = new Client(cloud.app, {
      token: login.token,
      branchId: company.branchId,
      companyId: company.companyId,
    })
    const items = await owner.call(catalogApi.itemIndex)
    expect(items.map((i) => i.id)).toContain(menu.items.latte)

    expect(await invoiceNumbers(cloud, company)).toEqual(await invoiceNumbers(venue, company))
    expect(await books(cloud)).toEqual(await books(venue))
    expect((await books(cloud)).length).toBeGreaterThan(0)
    expect((await cloud.app.services.files.read(picture)).toString()).toBe('abc')
    const next = await sell(cloud, company, 1_000)
    expect(next.number).toMatch(/-000003$/)
    await cloud.drainEvents()
    // What the venue had sealed opens here too.
    const sealed = await venue.as(company, (ctx) => ctx.seal('a secret'))
    const opened = await cloud.as(company, async (ctx) => await ctx.unseal([sealed]))
    expect(opened).toEqual(['a secret'])
  })

  it('does not bring the same company twice', async () => {
    await expect(moveIn(cloud.app.services.config, file, written.password)).rejects.toThrow('already')
  })
})
