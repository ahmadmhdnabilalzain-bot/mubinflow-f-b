import { complianceApi, identityApi, wallApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (day: string) => t.clock.set(new Date(`${day}T09:00:00+04:00`).toISOString())

async function fresh(branch: Parameters<TestApp['company']>[0] = {}) {
  at('2027-01-10')
  const company = await t.company(branch, { licenceOnFile: false })
  await t.drainEvents()
  return company
}

/** A stored picture of the venue's wall. */
const photo = (c: TestCompany) =>
  t.as(c, async (ctx) => {
    const { id } = await saveFile(ctx, {
      data: Buffer.from('%PDF-1.4 wall'),
      mime: 'application/pdf',
      origin: 'document',
      isPublic: false,
    })
    return id
  })
const thing = async (c: TestCompany, key: string) => {
  const found = (await c.owner.call(wallApi.wall)).things.find((x) => x.key === key)
  if (!found) throw new Error(`no ${key}`)
  return found
}

describe('the walk round', () => {
  it('lists what this kind of venue must show', async () => {
    const plain = await fresh()
    const keys = (await plain.owner.call(wallApi.wall)).things.map((x) => x.key)
    expect(keys).toContain('wall_trade_licence')
    expect(keys).not.toContain('wall_shisha_age')
    const shisha = await fresh({ shishaLicensed: true, venueTypes: ['shisha'] })
    expect((await shisha.owner.call(wallApi.wall)).things.map((x) => x.key)).toContain('wall_shisha_age')
  })

  it('wants a photo for "it is there", and asks again when the paper is renewed', async () => {
    const c = await fresh()
    const key = 'wall_trade_licence'
    expect((await thing(c, key)).state).toBe('never')
    await expect(c.owner.call(wallApi.check, { body: { key, seen: 'ok' } })).rejects.toMatchObject({
      code: 'wall_photo_needed',
    })
    const item = (await c.owner.call(complianceApi.overview)).items.find(
      (i) => i.ruleKey === 'trade_licence_dxb',
    )
    const record = (expiresOn: string) =>
      c.owner.call(complianceApi.addRecord, {
        params: { id: item?.id ?? '' },
        body: { number: 'TL', expiresOn },
      })
    await record('2027-12-31')
    await c.owner.call(wallApi.check, { body: { key, seen: 'ok', photoId: await photo(c) } })
    expect(await thing(c, key)).toMatchObject({
      state: 'ok',
      expiresOn: '2027-12-31',
      last: { byName: 'Owner' },
    })
    t.clock.advance({ minutes: 1 })
    await record('2028-12-31')
    expect((await thing(c, key)).state).toBe('renewed')
    t.clock.advance({ minutes: 1 })
    await c.owner.call(wallApi.check, { body: { key, seen: 'ok', photoId: await photo(c) } })
    expect((await thing(c, key)).state).toBe('ok')
  })

  it('keeps a problem on top until somebody finds it put right', async () => {
    const c = await fresh()
    const key = 'wall_prices'
    const before = (await c.owner.call(wallApi.wall)).openCount
    await c.owner.call(wallApi.check, { body: { key, seen: 'damaged', note: 'Torn' } })
    const wall = await c.owner.call(wallApi.wall)
    expect(wall.things[0]).toMatchObject({ key, state: 'problem', last: { note: 'Torn' } })
    expect(wall.openCount).toBe(before)
    t.clock.advance({ minutes: 1 })
    await c.owner.call(wallApi.check, { body: { key, seen: 'ok', photoId: await photo(c) } })
    expect((await c.owner.call(wallApi.wall)).openCount).toBe(before - 1)
    await expect(t.as(c, (ctx) => ctx.tx.deleteFrom('compliance.wallCheck').execute())).rejects.toThrow(
      /permission denied|append-only/,
    )
  })

  it('lets a manager add their own, or say one is not needed', async () => {
    const c = await fresh()
    const { key } = await c.owner.call(wallApi.add, { body: { title: 'Wet floor sign by the bar' } })
    expect(await thing(c, key)).toMatchObject({ kind: 'own', state: 'never' })
    await c.owner.call(wallApi.need, { body: { key, notNeededReason: 'Bar was moved' } })
    expect((await thing(c, key)).state).toBe('off')
    await c.owner.call(wallApi.need, {
      body: { key: 'wall_civil_defence', notNeededReason: 'Landlord keeps it' },
    })
    expect(await thing(c, 'wall_civil_defence')).toMatchObject({
      state: 'off',
      notNeededReason: 'Landlord keeps it',
    })
    await c.owner.call(wallApi.need, { body: { key: 'wall_civil_defence', notNeededReason: null } })
    expect((await thing(c, 'wall_civil_defence')).state).toBe('never')
    await expect(c.owner.call(wallApi.need, { body: { key: 'wall_nothing' } })).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(
      c.owner.call(wallApi.check, { body: { key: 'wall_zadna', seen: 'missing' } }),
    ).rejects.toMatchObject({ code: 'not_found' })
  })

  it('lets staff walk round, and nobody from another company or branch see it', async () => {
    const c = await fresh()
    const waiter = await t.person(c, 'waiter')
    await waiter.call(wallApi.check, { body: { key: 'wall_prices', seen: 'missing' } })
    await expect(waiter.call(wallApi.add, { body: { title: 'x' } })).rejects.toMatchObject({
      code: 'forbidden',
    })
    const other = await fresh()
    expect((await thing(other, 'wall_prices')).state).toBe('never')
    const second = (
      await c.owner.call(identityApi.createBranch, {
        body: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
      })
    ).id
    await t.drainEvents()
    const manager = await t.person(c, 'manager', { branchId: second })
    expect((await manager.call(wallApi.wall)).things.every((x) => x.state === 'never')).toBe(true)
  })
})
