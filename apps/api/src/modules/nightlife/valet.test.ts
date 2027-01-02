import { nightlifeApi, orderingApi, valetApi, valetPublicApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { idChecked } from '../../../test/id-checked.ts'
import { seedNightMenu, setUpNights } from '../../../test/night-fixture.ts'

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

  it('keeps a car left overnight, and brings it when its owner comes back', async () => {
    const v = await venue()
    const car = await v.park()
    const token = v.tokenOf(car.url)
    const leave = () => v.guest.call(valetPublicApi.stay, { params: { branchId: v.branchId, token } })
    await leave()
    await leave()
    expect(await v.see(car.url)).toMatchObject({ status: 'overnight' })
    expect((await v.owner.call(valetApi.list))[0]).toMatchObject({ id: car.id, status: 'overnight' })
    // Still here: its plate is not taken in a second time.
    await expect(v.park()).rejects.toMatchObject({ code: 'plate_here' })
    // The next day.
    await v.ask(car.url)
    expect(await v.see(car.url)).toMatchObject({ status: 'asked' })
    await v.owner.call(valetApi.mark, { params: { id: car.id }, body: { status: 'returned' } })
    await expect(leave()).rejects.toMatchObject({ code: 'car_gone' })
  })

  it('offers a taxi where the bill has drinks, with the number the venue gave', async () => {
    const company = await t.company({ venueTypes: ['lounge'], alcoholLicensed: true })
    const menu = await seedNightMenu(t, company)
    await setUpNights(company, menu.items, { taxiPhone: '800 4 8294' })
    const { owner, branchId } = company
    const order = await owner.call(orderingApi.openOrder, { body: { channel: 'counter' } })
    const add = (menuItemId: string) =>
      owner.call(orderingApi.addLines, {
        params: { id: order.id },
        body: { lines: [{ menuItemId, qty: 1_000 }], send: true },
      })
    const way = () => owner.call(valetApi.forOrder, { params: { id: order.id } })
    await add(menu.items.latte)
    expect(await way()).toMatchObject({ car: null, taxiPhone: null })
    await idChecked(owner, order.id)
    await add(menu.items.mojito)
    expect(await way()).toMatchObject({ car: null, taxiPhone: '800 4 8294' })

    const car = await owner.call(valetApi.park, { body: { plate: 'AD 5 900', orderId: order.id } })
    await owner.call(valetApi.stayForOrder, { params: { id: order.id } })
    expect((await way()).car).toMatchObject({ status: 'overnight' })
    // The guest's own page offers the number too.
    const guest = t.anonymous()
    const token = car.url.split('/').at(-1) as string
    expect(await guest.call(valetPublicApi.status, { params: { branchId, token } })).toMatchObject({
      taxiPhone: '800 4 8294',
    })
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
    expect(await v.owner.call(valetApi.forOrder, { params: { id: order.id } })).toEqual({
      car: null,
      taxiPhone: null,
    })
    expect((await v.owner.call(nightlifeApi.tabs)).length).toBe(0)
  })
})
