import { identityApi, ledgerApi, orderingApi, taxApi } from '@mubinflow/contracts'
import { formatAed, newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { type FakePrinter, fakePrinter, readPage } from '../../bridge/test/fake-printer.ts'
import { printReceipt } from '../src/modules/devices/index.ts'
import { applyPayment } from '../src/modules/ordering/index.ts'
import { addPrinter, route, startBridge } from './devices-fixture.ts'
import { seedTables } from './floor-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'

/** One table's evening, from the first order to the receipt in the guest's hand and the books. */

let t: TestApp
let company: TestCompany
let printer: FakePrinter
let bridge: Awaited<ReturnType<typeof startBridge>>

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company()
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  await t.app.http.listen({ port: 0, host: '127.0.0.1' })
  printer = await fakePrinter()
  bridge = await startBridge(t.app, company.owner, company.branchId)
})
afterAll(async () => {
  printer.close()
  bridge.close()
  await t.close()
})

it('prints what was ordered, then a receipt with the figures that are in the books', async () => {
  const menu = await seedMenu(t, company)
  const tables = await seedTables(t, company)
  await addPrinter(company.owner, 'Only printer', printer.address, {
    drawer: true,
    routes: [route('kitchen'), route('receipt')],
  })
  const order = await company.owner.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [tables.T1] },
  })
  const sent = await company.owner.call(orderingApi.addLines, {
    params: { id: order.id },
    body: {
      send: true,
      lines: [
        { menuItemId: menu.items.margherita, qty: 2_000 },
        { menuItemId: menu.items.latte, qty: 1_000 },
      ],
    },
  })
  await t.drainEvents()
  await bridge.work()
  const kitchenPages = printer.pages.length
  expect(kitchenPages).toBeGreaterThan(0)

  const check = sent.checks[0]
  const paid = await t.as(company, (ctx) =>
    applyPayment(ctx, check?.id ?? '', {
      paymentId: newId(),
      method: 'cash',
      amountFils: check?.openFils ?? 0,
      tipFils: 0,
    }),
  )
  await t.drainEvents()
  const invoiceId = paid.invoiceId as string
  // As the till does it when cash is taken: the receipt and the drawer together.
  const { jobIds } = await t.as(company, (ctx) => printReceipt(ctx, { invoiceId, openDrawer: true }))
  await bridge.work()
  expect(printer.pages).toHaveLength(kitchenPages + 1)
  expect(readPage(printer.pages.at(-1) as Buffer)).toMatchObject({ drawer: true, cut: true, width: 576 })

  const invoice = await company.owner.call(taxApi.invoiceDocument, { params: { id: invoiceId } })
  expect(invoice.copy).toBe(true)
  const job = await t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('devices.job')
      .select('doc')
      .where('id', '=', jobIds[0] ?? '')
      .executeTakeFirstOrThrow(),
  )
  const paper = JSON.stringify(job.doc)
  for (const fils of [invoice.totals.totalFils, invoice.totals.vatFils]) {
    expect(paper).toContain(formatAed(fils))
  }
  const { trialBalance } = await company.owner.call(ledgerApi.statements, {
    query: { from: '2027-01-01', to: '2027-01-02' },
  })
  const credit = (name: string) => trialBalance.find((a) => a.name === name)?.creditFils ?? 0
  expect(credit('VAT collected on sales')).toBe(invoice.totals.vatFils)
  // Sales of every kind and their VAT together are what the receipt asks for, to the fil.
  const sales = trialBalance.filter((a) => a.name.endsWith('sales')).reduce((sum, a) => sum + a.creditFils, 0)
  expect(sales).toBe(invoice.totals.totalFils)
  expect(trialBalance.find((a) => a.name === 'Cash in the tills')?.debitFils).toBe(invoice.totals.totalFils)
})
