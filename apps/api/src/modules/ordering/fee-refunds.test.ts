import { guestOrderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from '../../../test/harness.ts'
import { remindFeeRefunds } from './application/guest/fee-refunds.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

it('tracks a fee asked back to the seventh working day, and says when it is due and late', async () => {
  const company = await t.company()
  const id = newId()
  const claim = {
    orderRef: 'W-14',
    guestName: 'Mariam',
    what: 'Packing fee',
    amountFils: 500,
    askedOn: '2027-01-01',
  }
  await company.owner.call(guestOrderingApi.saveFeeRefund, { params: { id }, body: claim })
  const list = () => company.owner.call(guestOrderingApi.feeRefunds)
  expect(await list()).toMatchObject([{ dueOn: '2027-01-12', state: 'open', overdue: false }])

  const remind = () => t.as(company, (ctx) => remindFeeRefunds(ctx))
  const notices = () =>
    t.as(company, async (ctx) =>
      (
        await ctx.tx
          .selectFrom('platform.notification')
          .select('kind')
          .where('kind', 'like', 'ordering.fee_refund%')
          .orderBy('kind')
          .execute()
      ).map((n) => n.kind),
    )
  await remind()
  expect(await notices()).toEqual([])
  t.clock.set('2027-01-11T09:00:00+04:00')
  await remind()
  expect(await notices()).toEqual(['ordering.fee_refund_due'])
  t.clock.set('2027-01-13T09:00:00+04:00')
  await remind()
  expect(await notices()).toEqual(['ordering.fee_refund_due', 'ordering.fee_refund_late'])
  expect((await list())[0]?.overdue).toBe(true)

  // Closing it needs the day and what happened.
  await expect(
    company.owner.call(guestOrderingApi.saveFeeRefund, {
      params: { id },
      body: { ...claim, state: 'refunded' },
    }),
  ).rejects.toMatchObject({ status: 422 })
  await company.owner.call(guestOrderingApi.saveFeeRefund, {
    params: { id },
    body: { ...claim, state: 'refunded', settledOn: '2027-01-13', outcome: 'Back to the card' },
  })
  expect(await list()).toMatchObject([{ state: 'refunded', overdue: false }])
})
