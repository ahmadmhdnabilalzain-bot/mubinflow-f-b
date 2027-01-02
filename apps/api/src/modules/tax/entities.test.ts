import { identityApi, ledgerApi, paymentsApi, purchasingApi, stockApi, taxApi } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { seedMenu } from '../../../test/menu-fixture.ts'
import { counterOrder } from '../../../test/payments-fixture.ts'
import { sell } from '../../../test/two-servers.ts'
import { TestEInvoiceProvider, useEInvoiceProvider } from './infrastructure/einvoice-provider.ts'

const TRN_A = '100000000000003'
const TRN_B = '100000000000013'
const GROUP_TRN = '100000000000023'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const today = () => t.clock.now().toISOString().slice(0, 10)
const period = () => ({ from: `${today().slice(0, 8)}01`, to: `${today().slice(0, 8)}28` })

/** A business with a branch in Dubai under its own number, and one in Sharjah under a second company. */
async function twoCompanies() {
  const first = await t.company({ address: 'Marina Walk 1', tradeLicenceNo: 'CN-1' })
  await first.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm', legalName: 'Palm LLC', trn: TRN_A, language: 'en' },
  })
  const second = crypto.randomUUID()
  await first.owner.call(identityApi.saveLegalEntity, {
    params: { id: second },
    body: { name: 'Palm Sharjah LLC', trn: TRN_B, emirate: 'SHJ', tradeLicenceNo: 'SHJ-9' },
  })
  const branch = await first.owner.call(identityApi.createBranch, {
    body: { name: 'Majaz', emirate: 'SHJ', venueTypes: ['restaurant'], address: 'Buheira Corniche' },
  })
  const owner = new Client(t.app, { token: first.owner.token ?? '', branchId: branch.id })
  const sharjah: TestCompany = { companyId: first.companyId, branchId: branch.id, owner }
  return { dubai: first, sharjah, second }
}

const move = (company: TestCompany, branchId: string, entityId: string, from = today()) =>
  company.owner.call(identityApi.moveBranch, { params: { id: branchId }, body: { entityId, from } })

describe('a business with one company', () => {
  it('is as it was: one entity from the company itself, and nothing named on its return', async () => {
    const company = await t.company()
    const { entities, moves } = await company.owner.call(identityApi.legalEntities)
    expect(entities).toMatchObject([{ id: company.companyId, primary: true }])
    expect(moves).toEqual([])
    expect(await company.owner.call(taxApi.vatReturn, { query: period() })).not.toHaveProperty('business')
  })
})

describe('two companies in two emirates', () => {
  it('each write under their own name and number, and file their own return', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()

    const inDubai = await sell(t, dubai, 10_500)
    const inSharjah = await sell(t, sharjah, 21_000)
    expect(inDubai.number).toMatch(/^B\d+-000001$/)
    expect(inSharjah.number).toMatch(/^B\d+-000001$/)
    expect(inSharjah.number.split('-')[0]).not.toBe(inDubai.number.split('-')[0])
    const paper = (id: string, of: TestCompany) => of.owner.call(taxApi.invoiceDocument, { params: { id } })
    expect((await paper(inDubai.id, dubai)).seller).toMatchObject({ legalName: 'Palm LLC', trn: TRN_A })
    expect((await paper(inSharjah.id, sharjah)).seller).toMatchObject({
      legalName: 'Palm Sharjah LLC',
      trn: TRN_B,
      tradeLicenceNo: 'SHJ-9',
    })

    const first = await dubai.owner.call(taxApi.vatReturn, { query: period() })
    const other = await dubai.owner.call(taxApi.vatReturn, { query: { ...period(), entityId: second } })
    expect(first.business).toMatchObject({ trn: TRN_A })
    expect(other.business).toMatchObject({ trn: TRN_B, name: 'Palm Sharjah LLC' })
    expect(first.documents.map((d) => d.number)).toEqual([inDubai.number])
    expect(other.documents.map((d) => d.number)).toEqual([inSharjah.number])
    const box = (r: typeof first, name: string) => r.boxes.find((b) => b.box === name)?.vatFils
    expect([box(first, '1b'), box(first, '1c')]).toEqual([500, 0])
    expect([box(other, '1b'), box(other, '1c')]).toEqual([0, 1_000])

    const file = await dubai.owner.call(taxApi.auditFile, { query: { ...period(), entityId: second } })
    expect(file.fileName).toContain(TRN_B)
    expect(file.content).toContain(inSharjah.number)
    expect(file.content).not.toContain(inDubai.number)

    const profit = (entityId: string) =>
      dubai.owner.call(ledgerApi.statements, { query: { ...period(), entityId } })
    await t.drainEvents()
    expect((await profit(dubai.companyId)).profitFils).toBe(10_000)
    expect((await profit(second)).profitFils).toBe(20_000)
    // Its own books, which balance: what it has, less what it owes, is what it has earned.
    const own = await profit(second)
    const net = own.balanceSheet.reduce((s, r) => s + (r.type === 'asset' ? r.amountFils : -r.amountFils), 0)
    expect(net).toBe(own.earningsFils)
  })

  it('file as one where they are a tax group, and never add up otherwise', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    const a = await sell(t, dubai, 10_500)
    const b = await sell(t, sharjah, 21_000)
    const members = [dubai.companyId, second]
    await expect(
      dubai.owner.call(taxApi.saveTaxGroup, { body: { answer: 'group', trn: null, members } }),
    ).rejects.toMatchObject({ code: 'group_incomplete' })
    await dubai.owner.call(taxApi.saveTaxGroup, { body: { answer: 'group', trn: GROUP_TRN, members } })
    const one = await dubai.owner.call(taxApi.vatReturn, { query: { ...period(), entityId: second } })
    expect(one.business).toMatchObject({ id: dubai.companyId, trn: GROUP_TRN, grouped: true })
    expect(one.documents.map((d) => d.number).sort()).toEqual([a.number, b.number].sort())
    expect(one.boxes.find((x) => x.box === '14')?.vatFils).toBe(1_500)
  })

  it('moves a branch from a day on and leaves what was written as it was', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await expect(move(dubai, sharjah.branchId, second, addDays(today(), -2))).rejects.toMatchObject({
      code: 'move_in_past',
    })
    const before = await sell(t, sharjah, 10_500)
    await move(dubai, sharjah.branchId, second, addDays(today(), 1))
    await t.drainEvents()
    const same = await sell(t, sharjah, 10_500)
    const paper = (id: string) => sharjah.owner.call(taxApi.invoiceDocument, { params: { id } })
    expect((await paper(same.id)).seller.trn).toBe(TRN_A)

    t.clock.advance({ days: 1 })
    const after = await sell(t, sharjah, 10_500)
    expect((await paper(after.id)).seller.trn).toBe(TRN_B)
    // Numbers of the new company start at one, in their own series.
    expect(after.number).toMatch(/-000001$/)
    expect(after.number.split('-')[0]).not.toBe(before.number.split('-')[0])
    expect((await paper(before.id)).seller.trn).toBe(TRN_A)

    // A refund and a correction stay with the company that wrote the original.
    const note = await sharjah.owner.call(taxApi.createCreditNote, {
      body: { invoiceId: before.id, reason: 'Cold' },
    })
    expect(note.number.split('-')[0]).toBe(before.number.split('-')[0])
    const corrected = await sharjah.owner.call(taxApi.reissueInvoice, {
      params: { id: same.id },
      body: { buyer: { name: 'Gulf Trading LLC', trn: TRN_B, address: 'Deira', emirate: 'DXB' } },
    })
    expect((await paper(corrected.id)).seller.trn).toBe(TRN_A)
  })

  it('books a supplier’s e-invoice only for the company it was sent to', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    const provider = new TestEInvoiceProvider()
    useEInvoiceProvider(provider)
    provider.inbox.set(TRN_B, [
      {
        providerId: 'in-1',
        supplierName: 'Gulf Foods LLC',
        supplierTrn: '100000000000033',
        number: 'GF-7',
        date: today(),
        netFils: 10_000,
        vatFils: 500,
        totalFils: 10_500,
        data: {},
      },
    ])
    await dubai.owner.call(taxApi.saveEInvoiceSettings, {
      body: {
        enabled: true,
        licenceAuthority: 'DED',
        itemType: 'S',
        itemCode: '996331',
        providerAppointedOn: today(),
      },
    })
    await dubai.owner.call(taxApi.checkIncoming)
    const [received] = await dubai.owner.call(taxApi.listIncoming)
    const params = { id: received?.id ?? '' }
    await expect(dubai.owner.call(purchasingApi.draftFromEInvoice, { params })).rejects.toMatchObject({
      code: 'einvoice_other_company',
    })
    await expect(sharjah.owner.call(purchasingApi.draftFromEInvoice, { params })).resolves.toHaveProperty(
      'id',
    )
    useEInvoiceProvider(new TestEInvoiceProvider())
  })

  it('asks about VAT on stock sent between them, and declares it on both sides once answered', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await dubai.owner.call(stockApi.importRows, {
      body: {
        rows: [
          {
            name: 'Flour',
            category: 'dry',
            unit: 'kg',
            openingQty: 25,
            openingPrice: 4,
            reorderLevel: 0,
          },
        ],
      },
    })
    const [flour] = await dubai.owner.call(stockApi.list)
    const { id } = await dubai.owner.call(stockApi.createTransfer, {
      body: {
        direction: 'send',
        otherBranchId: sharjah.branchId,
        lines: [{ ingredientId: flour?.id ?? '', qty: 10_000_000 }],
      },
    })
    await t.drainEvents()
    const asked = await dubai.owner.call(taxApi.intercompany)
    expect(asked).toMatchObject({
      answer: 'unasked',
      documents: [{ netFils: 4_000, vatFils: 200, seller: { trn: TRN_A }, buyer: { trn: TRN_B } }],
    })
    const returnOf = (entityId: string) =>
      dubai.owner.call(taxApi.vatReturn, { query: { ...period(), entityId } })
    expect((await returnOf(second)).documents).toEqual([])

    await dubai.owner.call(taxApi.saveIntercompany, { body: { answer: 'charge' } })
    expect((await returnOf(dubai.companyId)).documents).toMatchObject([
      { sourceType: 'intercompany_out', vatFils: 200 },
    ])
    expect((await returnOf(second)).documents).toMatchObject([
      { sourceType: 'intercompany_in', vatFils: 200 },
    ])

    // Goods refused at the door come back, and the charge with them.
    await sharjah.owner.call(stockApi.moveTransfer, {
      params: { id },
      body: { action: 'cancel', reason: 'Torn bags', photoFileIds: [] },
    })
    await t.drainEvents()
    expect((await returnOf(dubai.companyId)).boxes.find((b) => b.box === '14')?.vatFils).toBe(0)

    const members = [dubai.companyId, second]
    await dubai.owner.call(taxApi.saveTaxGroup, { body: { answer: 'group', trn: GROUP_TRN, members } })
    expect((await returnOf(dubai.companyId)).documents).toEqual([])
    expect((await dubai.owner.call(taxApi.intercompany)).documents.every((d) => d.disregarded)).toBe(true)
  })
})

describe('accounts and supplier e-invoices with two companies', () => {
  it('give each company its own statement of what an account owes it', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()
    const accountId = crypto.randomUUID()
    await dubai.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Marina Hotel', limitFils: null, termsDays: 30, blocked: false },
    })
    await dubai.owner.call(ledgerApi.addOpeningCharge, {
      params: { id: accountId },
      body: { number: 'OLD-1', date: addDays(today(), -10), amountFils: 4_000 },
    })
    const menu = await seedMenu(t, dubai)
    const bill = await counterOrder(sharjah.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await sharjah.owner.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'house_account',
        amountFils: bill.totalFils,
        accountId,
        detail: 'Marina Hotel',
      },
    })
    await t.drainEvents()

    const of = (entityId?: string) =>
      dubai.owner.call(ledgerApi.accountStatement, {
        params: { id: accountId },
        query: entityId ? { entityId } : {},
      })
    const first = await of()
    expect(first.seller).toMatchObject({ legalName: 'Palm LLC', trn: TRN_A })
    expect(first.companies.map((c) => c.id)).toEqual([dubai.companyId, second])
    expect([first.closingFils, first.account.owedFils]).toEqual([4_000, 4_000])
    const other = await of(second)
    expect(other.seller).toMatchObject({ legalName: 'Palm Sharjah LLC', trn: TRN_B })
    expect([other.closingFils, other.account.owedFils]).toEqual([bill.totalFils, bill.totalFils])

    // Money comes off the statement of the company it was paid to.
    await dubai.owner.call(ledgerApi.receiveFromAccount, {
      params: { id: accountId },
      body: { method: 'bank', amountFils: 4_000, date: today() },
    })
    expect((await of()).closingFils).toBe(0)
    expect((await of(second)).closingFils).toBe(bill.totalFils)
  })

  it('book a supplier e-invoice only under the company it is addressed to', async () => {
    const provider = new TestEInvoiceProvider()
    useEInvoiceProvider(provider)
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()
    await dubai.owner.call(taxApi.saveEInvoiceSettings, {
      body: {
        enabled: true,
        licenceAuthority: 'Dubai Economy',
        itemType: 'S',
        itemCode: '996331',
        providerAppointedOn: today(),
        tin: null,
        iban: null,
      },
    })
    const supplierId = crypto.randomUUID()
    await dubai.owner.call(purchasingApi.saveSupplier, {
      params: { id: supplierId },
      body: { name: 'Fresh Farms', trn: '100000000000103' },
    })
    provider.inbox.set(TRN_B, [
      {
        providerId: 'to-sharjah',
        supplierName: 'Fresh Farms LLC',
        supplierTrn: '100000000000103',
        number: 'FF-1',
        date: today(),
        netFils: 10_000,
        vatFils: 500,
        totalFils: 10_500,
        data: {},
      },
    ])
    await dubai.owner.call(taxApi.checkIncoming)
    const [incoming] = await dubai.owner.call(taxApi.listIncoming)
    const bill = (at: TestCompany) =>
      at.owner.call(purchasingApi.postBill, {
        body: {
          supplierId,
          number: 'FF-1',
          date: today(),
          einvoiceId: incoming?.id as string,
          lines: [{ account: 'cleaning', description: 'Hood', netFils: 10_000, vatFils: 500 }],
        },
      })
    await expect(bill(dubai)).rejects.toMatchObject({ code: 'einvoice_other_company' })
    expect(await dubai.owner.call(purchasingApi.bills)).toHaveLength(0)
    await bill(sharjah)
    expect(await sharjah.owner.call(purchasingApi.bills)).toHaveLength(1)
  })
})

describe('money of two companies', () => {
  /** What each company's own books say about one account. */
  const journalOf = async (owner: Client, entityId: string) => {
    const file = await owner.call(taxApi.auditFile, { query: { ...period(), entityId } })
    return file.content
  }

  it('pays only the invoices of the company it was paid to, and books it there', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()
    const accountId = crypto.randomUUID()
    await dubai.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Marina Hotel', limitFils: null, termsDays: 30, blocked: false },
    })
    await dubai.owner.call(ledgerApi.addOpeningCharge, {
      params: { id: accountId },
      body: { number: 'OLD-1', date: addDays(today(), -10), amountFils: 4_000 },
    })
    const menu = await seedMenu(t, dubai)
    const bill = await counterOrder(sharjah.owner, [{ menuItemId: menu.items.margherita, qty: 1_000 }])
    await sharjah.owner.call(paymentsApi.pay, {
      params: { id: bill.checkId },
      body: {
        paymentId: crypto.randomUUID(),
        method: 'house_account',
        amountFils: bill.totalFils,
        accountId,
        detail: 'Marina Hotel',
      },
    })
    await t.drainEvents()
    const owed = async (entityId: string) =>
      (await dubai.owner.call(ledgerApi.accountStatement, { params: { id: accountId }, query: { entityId } }))
        .closingFils
    const pay = (entityId: string, amountFils: number) =>
      dubai.owner.call(ledgerApi.receiveFromAccount, {
        params: { id: accountId },
        body: { entityId, method: 'bank', amountFils, date: today() },
      })

    // The first company's invoice is older, but the money went to the second.
    await pay(second, 1_000)
    expect(await owed(dubai.companyId)).toBe(4_000)
    expect(await owed(second)).toBe(bill.totalFils - 1_000)
    await expect(pay(second, bill.totalFils)).rejects.toMatchObject({ code: 'more_than_open' })
    const bankOf = async (entityId: string) =>
      (await journalOf(dubai.owner, entityId)).split('\n').filter((l) => l.includes('Bank')).length
    expect(await bankOf(second)).toBeGreaterThan(0)
    expect(await bankOf(dubai.companyId)).toBe(0)
  })

  it('takes at a till only what is owed to the company of that branch', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()
    const accountId = crypto.randomUUID()
    await dubai.owner.call(ledgerApi.saveHouseAccount, {
      params: { id: accountId },
      body: { name: 'Marina Hotel', limitFils: null, termsDays: 30, blocked: false },
    })
    // Owed to the first company only.
    await dubai.owner.call(ledgerApi.addOpeningCharge, {
      params: { id: accountId },
      body: { number: 'OLD-1', date: today(), amountFils: 4_000 },
    })
    await t.drainEvents()
    await expect(
      sharjah.owner.call(paymentsApi.collectAccount, {
        params: { id: accountId },
        body: { paymentId: crypto.randomUUID(), method: 'card', amountFils: 1_000 },
      }),
    ).rejects.toMatchObject({ code: 'more_than_open' })
  })

  it('books the VAT payment of the second company in its own books', async () => {
    const { dubai, sharjah, second } = await twoCompanies()
    await move(dubai, sharjah.branchId, second)
    await t.drainEvents()
    await dubai.owner.call(ledgerApi.recordVatPayment, {
      body: {
        periodTo: addDays(today(), -1),
        entityId: second,
        date: today(),
        amountFils: 700,
        claimedFils: 300,
      },
    })
    const bankOf = async (entityId: string) =>
      (await journalOf(dubai.owner, entityId)).split('\n').filter((l) => l.includes('Bank')).length
    expect(await bankOf(second)).toBeGreaterThan(0)
    expect(await bankOf(dubai.companyId)).toBe(0)
  })
})
