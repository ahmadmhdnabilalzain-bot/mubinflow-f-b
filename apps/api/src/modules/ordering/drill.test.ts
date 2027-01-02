import { orderingApi, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { books, counterOrder, giveTrn } from '../../../test/payments-fixture.ts'

// A fire drill: ten minutes of practice as if the card machine or the internet were gone.

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('takes the card away for ten minutes, ticks off what was done and touches no figure', async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const owner = company.owner

  const started = await owner.call(orderingApi.startPractice, { body: { drill: 'no_card' } })
  expect(started).toMatchObject({ on: true, drill: 'no_card', done: { sent: false, paid: false } })
  expect(Date.parse(started.endsAt ?? '') - t.clock.now().getTime()).toBe(10 * 60_000)

  const order = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
  const view = await owner.call(paymentsApi.check, { params: { id: order.checkId } })
  await expect(
    owner.call(paymentsApi.startCard, {
      params: { id: order.checkId },
      body: { paymentId: newId(), amountFils: view.openFils, tipFils: 0 },
    }),
  ).rejects.toMatchObject({ code: 'drill_no_card' })
  expect((await owner.call(orderingApi.practice)).done).toEqual({ sent: true, paid: false })
  await owner.call(paymentsApi.pay, {
    params: { id: order.checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: view.cashDueFils },
  })
  expect((await owner.call(orderingApi.practice)).done).toEqual({ sent: true, paid: true })

  await t.drainEvents()
  expect(await books(company, '2027-01-01')).toEqual({})

  t.clock.advance({ minutes: 11 })
  expect(await owner.call(orderingApi.practice)).toMatchObject({ on: false, drill: null })
})

it('leaves the card alone when the drill is the internet, and an ordinary practice is no drill', async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  const company = await t.company()
  const menu = await seedMenu(t, company)
  await giveTrn(company)
  const owner = company.owner
  const started = await owner.call(orderingApi.startPractice, { body: { drill: 'no_internet' } })
  expect(started.drill).toBe('no_internet')
  const order = await counterOrder(owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
  const view = await owner.call(paymentsApi.check, { params: { id: order.checkId } })
  await owner.call(paymentsApi.startCard, {
    params: { id: order.checkId },
    body: { paymentId: newId(), amountFils: view.openFils, tipFils: 0 },
  })
  const plain = await owner.call(orderingApi.startPractice, { body: {} })
  expect(plain).toMatchObject({ drill: null })
})
