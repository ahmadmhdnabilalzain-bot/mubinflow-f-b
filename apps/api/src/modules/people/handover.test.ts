import { identityApi, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function evening() {
  const company = await t.company()
  const closer = await t.person(company, 'waiter', { name: 'Sara' })
  const opener = await t.person(company, 'kitchen', { name: 'Ravi' })
  const manager = await t.person(company, 'manager', { name: 'Maya' })
  return { company, closer, opener, manager }
}

describe('the shift handover', () => {
  it('is read and signed by the next shift, once each, and the manager sees who signed', async () => {
    t.clock.set('2027-03-05T21:30:00Z') // 01:30 in Dubai: still the evening of the 5th.
    const { closer, opener, manager } = await evening()
    const id = newId()
    const write = () =>
      closer.call(peopleApi.writeHandover, {
        body: { id, broke: 'Ice machine stopped', ranOut: 'Oat milk', unhappy: 'Table 12 waited long' },
      })
    await write()
    await write()

    t.clock.advance({ hours: 8 })
    const [seen, ...more] = await opener.call(peopleApi.handovers)
    expect(more).toEqual([])
    expect(seen).toMatchObject({
      day: '2027-03-05',
      fromName: 'Sara',
      mine: false,
      broke: 'Ice machine stopped',
      ranOut: 'Oat milk',
      signatures: [],
      signedByMe: false,
    })

    await opener.call(peopleApi.signHandover, { params: { id } })
    await opener.call(peopleApi.signHandover, { params: { id } })
    const [signed] = await opener.call(peopleApi.handovers)
    expect(signed?.signedByMe).toBe(true)
    const [inBook] = await manager.call(peopleApi.handoverBook)
    expect(inBook?.signatures.map((s) => s.name)).toEqual(['Ravi'])
  })

  it('is not signed by whoever wrote it, and holds no telephone numbers', async () => {
    const { closer } = await evening()
    const id = newId()
    await closer.call(peopleApi.writeHandover, { body: { id } })
    await expect(closer.call(peopleApi.signHandover, { params: { id } })).rejects.toMatchObject({
      code: 'handover_own',
    })
    await expect(
      closer.call(peopleApi.writeHandover, { body: { id: newId(), unhappy: 'Call 050 123 4567' } }),
    ).rejects.toMatchObject({ code: 'handover_personal' })
  })

  it('stays in front of the team for a week while nobody signs it, then only in the book', async () => {
    t.clock.set('2027-04-01T10:00:00Z')
    const { company, closer, opener } = await evening()
    const old = newId()
    await closer.call(peopleApi.writeHandover, { body: { id: old, broke: 'Door handle' } })
    for (let i = 0; i < 4; i++) {
      t.clock.advance({ hours: 1 })
      const id = newId()
      await closer.call(peopleApi.writeHandover, { body: { id } })
      await opener.call(peopleApi.signHandover, { params: { id } })
    }
    expect((await opener.call(peopleApi.handovers)).map((h) => h.id)).toContain(old)
    t.clock.advance({ days: 8 })
    const later = await t.person(company, 'manager')
    expect((await later.call(peopleApi.handovers)).map((h) => h.id)).not.toContain(old)
    expect((await later.call(peopleApi.handoverBook)).map((h) => h.id)).toContain(old)
  })

  it('belongs to its branch and company, and only a manager sees the book', async () => {
    const { company, closer, opener } = await evening()
    const id = newId()
    await closer.call(peopleApi.writeHandover, { body: { id, broke: 'Fryer' } })
    const { id: mall } = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Mall', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const atMall = await t.person(company, 'waiter', { branchId: mall })
    await expect(atMall.call(peopleApi.signHandover, { params: { id } })).rejects.toMatchObject({
      code: 'not_found',
    })
    const other = await evening()
    await expect(other.opener.call(peopleApi.signHandover, { params: { id } })).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(opener.call(peopleApi.handoverBook)).rejects.toMatchObject({ code: 'forbidden' })
  })
})
