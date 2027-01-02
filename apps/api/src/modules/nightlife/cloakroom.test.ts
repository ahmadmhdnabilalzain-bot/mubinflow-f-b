import { cloakPublicApi, nightlifeApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

/** A cloakroom without paper: a code on the guest's own phone, and a hook for each thing. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

describe('the cloakroom by code', () => {
  it('gives the guest a page with their number, which says when it was handed back', async () => {
    const { owner, branchId } = await t.company({ venueTypes: ['lounge'] })
    const coat = await owner.call(nightlifeApi.takeCoat, { body: { items: 2, place: 'Hook 14' } })
    expect(coat).toMatchObject({ number: 1, place: 'Hook 14', url: expect.stringContaining('/coat/') })
    expect((await owner.call(nightlifeApi.cloak))[0]).toMatchObject({ place: 'Hook 14', url: coat.url })

    const guest = t.anonymous()
    const token = coat.url.split('/').at(-1) as string
    const see = (branch = branchId, code = token) =>
      guest.call(cloakPublicApi.status, { params: { branchId: branch, token: code } })
    const page = await see()
    expect(page).toMatchObject({ number: 1, items: 2, handedBack: false })
    // The page says nothing of where it hangs: only staff go there.
    expect(page).not.toHaveProperty('place')

    await expect(
      see(branchId, `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`),
    ).rejects.toMatchObject({ status: 404 })
    await expect(see(crypto.randomUUID())).rejects.toMatchObject({ status: 404 })

    await owner.call(nightlifeApi.returnCoat, { params: { id: coat.id } })
    expect(await see()).toMatchObject({ handedBack: true })
  })
})
