import { nightlifeApi, orderingApi, valetApi, valetPublicApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'

/** A car left with the valet: a number, a link for the guest, "bring my car", and the bill it belongs to. */
let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue() {
  const company = await t.company({ venueTypes: ['lounge'] })
  const { owner, branchId } = company
  const park = (more: { orderId?: string; plate?: string } = {}) =>
    owner.call(valetApi.park, { body: { plate: 'dubai a 12345', car: 'White Patrol', ...more } })
  const guest = t.anonymous()
  const tokenOf = (url: string) => url.split('/').at(-1) as string
  const see = (url: string) =>
    guest.call(valetPublicApi.status, { params: { branchId, token: tokenOf(url) } })
  const ask = (url: string) => guest.call(valetPublicApi.ask, { params: { branchId, token: tokenOf(url) } })
  return { company, owner, branchId, park, see, ask, guest, tokenOf }
}

describe('valet', () => {
  it('gives each car a number and the guest a link from which to ask for it', async () => {
    const v = await venue()
    const first = await v.park()
    const second = await v.park({ plate: 'Dubai B 7' })
    expect([first.number, second.number]).toEqual([1, 2])
    expect(await v.see(first.url)).toMatchObject({ number: 1, plate: 'DUBAI A 12345', status: 'parked' })

    await v.ask(first.url)
    await v.ask(first.url)
    expect(await v.see(first.url)).toMatchObject({ status: 'asked' })
    const list = await v.owner.call(valetApi.list)
    expect(list[0]).toMatchObject({ id: first.id, status: 'asked' })
    const notices = await t.as(v.company, (ctx) =>
      ctx.tx
        .selectFrom('platform.notification')
        .select('kind')
        .where('kind', '=', 'nightlife.car_asked')
        .execute(),
    )
    expect(notices.length).toBeGreaterThan(0)

    await v.owner.call(valetApi.mark, { params: { id: first.id }, body: { status: 'ready' } })
    expect(await v.see(first.url)).toMatchObject({ status: 'ready' })
    await v.owner.call(valetApi.mark, { params: { id: first.id }, body: { status: 'returned' } })
    await expect(v.ask(first.url)).rejects.toMatchObject({ code: 'car_gone' })
    expect((await v.owner.call(valetApi.list)).map((x) => x.id)).toEqual([second.id])
  })

  it('takes one plate in once, however it is typed, until the car has left', async () => {
    const v = await venue()
    const car = await v.park()
    await expect(v.park({ plate: 'Dubai-A 12345 ' })).rejects.toMatchObject({
      code: 'plate_here',
      details: { number: car.number },
    })
    await v.owner.call(valetApi.mark, { params: { id: car.id }, body: { status: 'returned' } })
    await expect(v.park()).resolves.toMatchObject({ number: 2 })
  })

  it('opens for nobody who only guesses, and for no other branch', async () => {
    const v = await venue()
    const car = await v.park()
    const token = v.tokenOf(car.url)
    const forged = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`
    await expect(
      v.guest.call(valetPublicApi.status, { params: { branchId: v.branchId, token: forged } }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      v.guest.call(valetPublicApi.status, { params: { branchId: crypto.randomUUID(), token } }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('is tied to a bill, where whoever takes the money sees it and can ask for the car', async () => {
    const v = await venue()
    const order = await v.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const car = await v.park({ orderId: order.id })
    expect(await v.owner.call(valetApi.forOrder, { params: { id: order.id } })).toMatchObject({
      car: { number: car.number, status: 'parked' },
    })
    await v.owner.call(valetApi.mark, { params: { id: car.id }, body: { status: 'asked' } })
    expect(await v.see(car.url)).toMatchObject({ status: 'asked' })
    const other = await v.owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    await v.owner.call(valetApi.tie, { params: { id: car.id }, body: { orderId: other.id } })
    expect(await v.owner.call(valetApi.forOrder, { params: { id: order.id } })).toEqual({ car: null })
    expect((await v.owner.call(nightlifeApi.tabs)).length).toBe(0)
  })
})
