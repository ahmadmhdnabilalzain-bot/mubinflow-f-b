import { identityApi, ledgerApi, paymentsApi, purchasingApi, taxApi } from '@mubinflow/contracts'
import { expect } from 'vitest'
import { Client, type TestApp, type TestCompany } from '../harness.ts'
import { seedMenu } from '../menu-fixture.ts'
import { counterOrder, giveTrn } from '../payments-fixture.ts'
import { papers } from './checks.ts'
import type { Random } from './random.ts'

/** Two companies of one business, each with its branch: their books and VAT returns stay apart and add up. */
export async function playGroup(t: TestApp, rng: Random): Promise<void> {
  t.clock.set('2027-01-01T08:00:00Z')
  const first = await t.company()
  const menu = await seedMenu(t, first)
  await giveTrn(first)
  const second = rng.id()
  await first.owner.call(identityApi.saveLegalEntity, {
    params: { id: second },
    body: { name: 'Palm Sharjah LLC', trn: '100999999900003', emirate: 'SHJ', tradeLicenceNo: 'SHJ-9' },
  })
  const branch = await first.owner.call(identityApi.createBranch, {
    body: { name: 'Majaz', emirate: 'SHJ', venueTypes: ['restaurant'], address: 'Buheira Corniche' },
  })
  await first.owner.call(identityApi.moveBranch, {
    params: { id: branch.id },
    body: { entityId: second, from: '2027-01-01' },
  })
  await t.drainEvents()
  const there: TestCompany = {
    ...first,
    branchId: branch.id,
    owner: new Client(t.app, { token: first.owner.token ?? '', branchId: branch.id }),
  }
  const supplierId = rng.id()
  await first.owner.call(purchasingApi.saveSupplier, {
    params: { id: supplierId },
    body: { name: 'Gulf', trn: '100123456700003' },
  })

  const venues = [
    { at: first, entityId: first.companyId, bought: 0 },
    { at: there, entityId: second, bought: 0 },
  ]
  for (const venue of venues) {
    const till = venue.at.owner
    await till.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 10_000 } })
    for (let i = rng.between(3, 6); i > 0; i--) {
      const order = await counterOrder(till, [
        { menuItemId: menu.items.margherita, qty: rng.between(1, 3) * 1_000 },
      ])
      const params = { id: order.checkId }
      const paymentId = rng.id()
      let invoiceId: string
      if (rng.chance(0.5)) {
        const { cashDueFils } = await till.call(paymentsApi.check, { params })
        const paid = await till.call(paymentsApi.pay, {
          params,
          body: { paymentId, method: 'cash', amountFils: cashDueFils },
        })
        invoiceId = paid.invoiceId as string
      } else {
        await till.call(paymentsApi.startCard, {
          params,
          body: { paymentId, amountFils: order.totalFils, tipFils: rng.pick([0, 300]) },
        })
        const done = await till.call(paymentsApi.cardResult, {
          params: { id: paymentId },
          body: { result: 'approved' },
        })
        invoiceId = done.invoiceId as string
      }
      if (rng.chance(0.3)) {
        await till.call(paymentsApi.refund, {
          params: { id: invoiceId },
          body: { refundId: rng.id(), reason: 'Cold', cardDone: true, tips: rng.chance(0.5) },
        })
      }
    }
    const netFils = rng.between(1_000, 9_000)
    venue.bought = Math.round(netFils * 0.05)
    await till.call(purchasingApi.postBill, {
      body: {
        supplierId,
        number: `B-${venue.at.branchId.slice(-6)}`,
        date: '2027-01-01',
        lines: [{ account: 'maintenance', description: 'Repair', netFils, vatFils: venue.bought }],
      },
    })
  }
  await t.drainEvents()

  const period = { from: '2027-01-01', to: '2027-01-31' }
  const statement = async (entityId?: string) => {
    const { trialBalance } = await first.owner.call(ledgerApi.statements, {
      query: { ...period, ...(entityId ? { entityId } : {}) },
    })
    const byName: Record<string, number> = {}
    for (const a of trialBalance) byName[a.name] = (byName[a.name] ?? 0) + a.debitFils - a.creditFils
    return byName
  }
  const parts: Record<string, number>[] = []
  for (const venue of venues) {
    const documents = await papers(venue.at.owner)
    const vat = documents.reduce(
      (s, d) => s + d.invoice.totals.vatFils - d.creditNotes.reduce((c, n) => c + n.totals.vatFils, 0),
      0,
    )
    const back = await first.owner.call(taxApi.vatReturn, {
      query: { from: '2027-01-01', to: '2027-03-31', entityId: venue.entityId },
    })
    const boxes = (pattern: RegExp) =>
      back.boxes.filter((b) => pattern.test(b.box)).reduce((s, b) => s + b.vatFils, 0)
    expect(boxes(/^1[a-g]$/), 'output VAT of a company').toBe(vat)
    expect(boxes(/^9$/), 'input VAT of a company').toBe(venue.bought)
    const books = await statement(venue.entityId)
    expect(
      Object.values(books).reduce((s, x) => s + x, 0),
      'a company balances',
    ).toBe(0)
    expect(0 - (books['VAT collected on sales'] ?? 0), 'VAT in a company’s books').toBe(vat)
    expect(books['VAT to claim back'] ?? 0).toBe(venue.bought)
    parts.push(books)
  }
  // The business as a whole is the two together.
  const all = await statement()
  for (const name of new Set([...Object.keys(all), ...parts.flatMap((p) => Object.keys(p))])) {
    expect(all[name] ?? 0, name).toBe(parts.reduce((s, p) => s + (p[name] ?? 0), 0))
  }
}
