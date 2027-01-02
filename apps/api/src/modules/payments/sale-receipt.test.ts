import { devicesApi, paymentsApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { giveTrn } from '../../../test/payments-fixture.ts'
import { jobRow, rowsToPrint } from '../devices/application/jobs.ts'

// The paper a buyer takes away for a gift card, pass or credit.

let t: TestApp
let company: TestCompany
let cashier: Awaited<ReturnType<TestApp['person']>>

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await giveTrn(company)
  cashier = await t.person(company, 'cashier')
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
})

const printer = () =>
  company.owner.call(devicesApi.addPeripheral, {
    body: { kind: 'printer', name: 'Counter', connection: 'test', address: '', routes: [{ use: 'receipt' }] },
  })
const sell = () => {
  const paymentId = crypto.randomUUID()
  return cashier
    .call(paymentsApi.sellValue, {
      body: { paymentId, kind: 'gift_card', amountFils: 10_000, method: 'cash' },
    })
    .then((sold) => ({ paymentId, code: sold.code ?? '' }))
}
const print = (paymentId: string, who = cashier) =>
  who.call(paymentsApi.printValueSale, { params: { id: paymentId }, body: {} })
/** What the printer is given, as words. */
const paper = (jobId: string) =>
  t.as(company, async (ctx) => {
    const job = await jobRow(ctx, jobId)
    if (!job) throw new Error('No job')
    return {
      printed: JSON.stringify(await rowsToPrint(ctx, job, true)),
      onScreen: JSON.stringify(await rowsToPrint(ctx, job)),
      stored: JSON.stringify(job),
    }
  })

it('has nothing to send where no printer is set up', async () => {
  const { paymentId } = await sell()
  expect(await print(paymentId)).toEqual({ jobIds: [] })
})

it('puts the amount and the code on paper for the buyer, and keeps the code out of the database', async () => {
  await printer()
  const { paymentId, code } = await sell()
  const { jobIds } = await print(paymentId)
  const page = await paper(jobIds[0] ?? '')
  expect(page.printed).toContain(code)
  expect(page.printed).toContain('100.00')
  expect(page.printed).toContain('This is not a tax invoice')
  expect(page.onScreen).not.toContain(code)
  expect(page.stored).not.toContain(code)
  // Ten minutes later neither a reprint of that job nor a new receipt gives the code away.
  t.clock.advance({ minutes: 11 })
  expect((await paper(jobIds[0] ?? '')).printed).not.toContain(code)
  const later = await paper((await print(paymentId)).jobIds[0] ?? '')
  expect(later.printed).not.toContain(code)
  expect(later.printed).toContain(code.slice(-4))
})

it('gives a colleague the receipt without the code, and nobody a receipt of another branch', async () => {
  await printer()
  const { paymentId, code } = await sell()
  const colleague = await t.person(company, 'cashier')
  const page = await paper((await print(paymentId, colleague)).jobIds[0] ?? '')
  expect(page.printed).not.toContain(code)
  expect(page.printed).toContain(code.slice(-4))
  const rival = await t.company()
  await expect(print(paymentId, rival.owner as never)).rejects.toMatchObject({ status: 404 })
})
