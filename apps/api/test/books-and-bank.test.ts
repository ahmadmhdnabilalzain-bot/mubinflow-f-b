import { identityApi, ledgerApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp } from './harness.ts'

/** What the bank says and what the books say, and where they part. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function ready() {
  const company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: '100000000000003', language: 'en' },
  })
  const accounts = await company.owner.call(ledgerApi.accounts)
  const spend = (grossFils: number) =>
    company.owner.call(ledgerApi.addExpense, {
      body: {
        date: '2027-01-01',
        accountId: accounts.find((a) => a.key === 'cleaning')?.id ?? '',
        grossFils,
        paidFrom: 'bank',
        branchId: company.branchId,
      },
    })
  return { ...company, accounts, spend }
}

it('says that a cancelled expense was matched to the statement, and opens the match when told to', async () => {
  const { owner, spend } = await ready()
  const expense = await spend(4_200)
  await spend(900)
  await owner.call(ledgerApi.importBank, {
    body: { rows: [{ date: '2027-01-01', description: 'Cleaner', amountFils: -4_200 }] },
  })
  const line = (await owner.call(ledgerApi.bank)).lines[0]
  const target = line?.suggestions.find((s) => s.kind === 'entry')?.id ?? ''
  await owner.call(ledgerApi.matchBankLine, {
    params: { id: line?.id ?? '' },
    body: { kind: 'entry', targetId: target },
  })

  // In the books and not at the bank: the one nobody matched, by name and amount.
  expect((await owner.call(ledgerApi.bank)).notOnStatement).toMatchObject([
    { date: '2027-01-01', amountFils: -900 },
  ])
  const listed = await owner.call(ledgerApi.listExpenses, { query: {} })
  expect(listed.items.find((e) => e.id === expense.id)?.bankMatched).toBe(true)
  await expect(owner.call(ledgerApi.cancelExpense, { params: { id: expense.id } })).rejects.toMatchObject({
    code: 'entry_matched',
  })
  await owner.call(ledgerApi.cancelExpense, { params: { id: expense.id }, body: { unmatch: true } })
  expect((await owner.call(ledgerApi.bank)).lines[0]?.matched).toBe(false)
})

it('has an account for costs that are owed before their bill comes', async () => {
  const { accounts } = await ready()
  expect(accounts.find((a) => a.key === 'accruals')).toMatchObject({ code: '2030', type: 'liability' })
})

it('puts the payout of the company the statement names first', async () => {
  const company = await ready()
  const paid = (provider: string) =>
    t.as(company, (ctx) =>
      ctx.emit('payments.settled', {
        settlementId: crypto.randomUUID(),
        provider,
        date: '2027-01-01',
        grossFils: 10_000,
        feeFils: 200,
        feeVatFils: 0,
        netFils: 9_800,
        paymentIds: [],
        method: 'card',
      }),
    )
  await paid('Magnati')
  await paid('Telr')
  await paid('Network')
  await t.drainEvents()
  await company.owner.call(ledgerApi.importBank, {
    body: { rows: [{ date: '2027-01-02', description: 'TRF TELR SETTLEMENT', amountFils: 9_800 }] },
  })
  const line = (await company.owner.call(ledgerApi.bank)).lines[0]
  expect(line?.suggestions[0]?.memo).toMatchObject({ provider: 'Telr' })
})

it('points to the payout that still has to be recorded when money comes in that the books do not know', async () => {
  const company = await ready()
  await company.owner.call(ledgerApi.importBank, {
    body: {
      rows: [
        { date: '2027-01-02', description: 'CARD SETTLEMENT', amountFils: 9_800 },
        { date: '2027-01-02', description: 'Charges', amountFils: -100 },
      ],
    },
  })
  const waiting = async () =>
    (await company.owner.call(ledgerApi.bank)).lines.map((l) => [l.amountFils, l.maybePayout])
  // No card money is on its way: nothing to point to.
  expect(await waiting()).toEqual(expect.arrayContaining([[9_800, false]]))
  await t.as(company, (ctx) =>
    ctx.emit('payments.captured', {
      paymentId: crypto.randomUUID(),
      purpose: 'check',
      referenceId: crypto.randomUUID(),
      method: 'card',
      amountFils: 10_000,
      tipFils: 0,
      guestId: null,
      staffId: null,
      shiftId: null,
      businessDay: '2027-01-01',
    }),
  )
  await t.drainEvents()
  expect(await waiting()).toEqual(
    expect.arrayContaining([
      [9_800, true],
      [-100, false],
    ]),
  )
})

it('treats reversing a matched entry from the journal as openly as cancelling the expense', async () => {
  const { owner, spend } = await ready()
  const expense = await spend(22_200)
  await owner.call(ledgerApi.importBank, {
    body: { rows: [{ date: '2027-01-01', description: 'Cleaner', amountFils: -22_200 }] },
  })
  const line = (await owner.call(ledgerApi.bank)).lines[0]
  const target = line?.suggestions[0]?.id ?? ''
  const match = () =>
    owner.call(ledgerApi.matchBankLine, {
      params: { id: line?.id ?? '' },
      body: { kind: 'entry', targetId: target },
    })
  await match()
  const entry = (await owner.call(ledgerApi.journal)).items.find((e) => e.sourceType === 'expense')
  expect(entry?.bankMatched).toBe(true)
  const reverse = (unmatch?: boolean) =>
    owner.call(ledgerApi.reverseEntry, {
      params: { id: entry?.id ?? '' },
      body: { date: '2027-01-01', ...(unmatch ? { unmatch } : {}) },
    })
  await expect(reverse()).rejects.toMatchObject({ code: 'entry_matched' })
  await reverse(true)
  // The expense is cancelled with it, the line is free again, and the cancelled entry is offered to nobody.
  expect(
    (await owner.call(ledgerApi.listExpenses, { query: {} })).items.find((e) => e.id === expense.id),
  ).toMatchObject({
    cancelled: true,
  })
  const after = await owner.call(ledgerApi.bank)
  expect(after.lines[0]).toMatchObject({ matched: false, suggestions: [] })
  expect(after.notOnStatement).toEqual([])
  await expect(match()).rejects.toMatchObject({ code: 'already_reversed' })
})
