import { identityApi, ledgerApi, purchasingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** An oven bought on a supplier bill, followed into the books month by month, and then partly credited. */

let t: TestApp
let company: TestCompany
const supplierId = newId()

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  ownerEmail = (await company.owner.call(identityApi.me)).user.email ?? ''
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await company.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Kitchen House', trn: '100123456700003' },
  })
})
afterAll(() => t.close())

const books = async () => {
  const { trialBalance, profitAndLoss } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2029-12-31' },
  })
  expect(trialBalance.reduce((s, a) => s + a.debitFils - a.creditFils, 0)).toBe(0)
  return Object.fromEntries([
    ...trialBalance.map((a) => [a.name, a.debitFils - a.creditFils]),
    // Costs over several years: a trial balance starts them anew each year, the profit and loss adds them up.
    ...profitAndLoss.map((a) => [a.name, a.type === 'income' ? -a.amountFils : a.amountFils]),
  ]) as Record<string, number>
}

/** Runs the ledger's nightly job on the given day. */
const nightOf = async (day: string) => {
  t.clock.set(`${day}T08:00:00Z`)
  await t.app.worker.runDueSchedules()
  await t.drainEvents()
  await signInAgain()
}

/** Months have passed, so the owner signs in again. */
async function signInAgain() {
  const email = ownerEmail
  const session = await t.anonymous().call(identityApi.login, {
    body: { email, password: 'correct horse battery' },
  })
  if (session.next !== 'done') expect.fail('could not sign in')
  company = { ...company, owner: new Client(t.app, { ...company, token: session.token }) }
}
let ownerEmail: string

it('books an oven as equipment and writes it off month by month, once each', async () => {
  const { id } = await company.owner.call(purchasingApi.postBill, {
    body: {
      supplierId,
      number: 'KH-1',
      date: '2027-01-01',
      lines: [
        {
          account: 'equipment',
          description: 'Deck oven',
          netFils: 1_200_000,
          vatFils: 60_000,
          writeOffMonths: 12,
        },
        { account: 'cleaning', description: 'Degreaser', netFils: 10_000, vatFils: 500 },
      ],
    },
  })
  await t.drainEvents()
  expect((await company.owner.call(purchasingApi.bill, { params: { id } })).lines).toMatchObject([
    { writeOffMonths: 12 },
    { writeOffMonths: null },
  ])
  let now = await books()
  // VAT on the oven comes back, so the asset is its price without VAT. January is written off at once.
  expect(now['Equipment and fit-out']).toBe(1_200_000)
  expect(now['Wear of equipment (depreciation)']).toBe(100_000)
  await nightOf('2027-02-01')
  await nightOf('2027-02-02')
  now = await books()
  expect(now['Wear of equipment (depreciation)']).toBe(200_000)
  expect(now['Equipment value already used up']).toBe(-200_000)

  // AED 4,000 of it is credited: the months written off stay, the other ten carry what is left.
  const detail = await company.owner.call(purchasingApi.bill, { params: { id } })
  await company.owner.call(purchasingApi.creditBill, {
    params: { id },
    body: {
      number: 'CR-1',
      date: '2027-02-02',
      reason: 'Damaged door',
      lines: [{ billLineId: detail.lines[0]?.id ?? '', netFils: 400_000, vatFils: 20_000 }],
    },
  })
  await t.drainEvents()
  expect((await books())['Equipment and fit-out']).toBe(800_000)
  await nightOf('2027-03-01')
  expect((await books())['Wear of equipment (depreciation)']).toBe(260_000)
  await nightOf('2028-01-01')
  now = await books()
  // Everything that stayed is written off, not a fils more.
  expect(now['Wear of equipment (depreciation)']).toBe(800_000)
  expect(now['Equipment value already used up']).toBe(-800_000)
})
