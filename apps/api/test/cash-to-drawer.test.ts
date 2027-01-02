import { devicesApi, identityApi, paymentsApi } from '@mubinflow/contracts'
import { formatAed, newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type FakePrinter, fakePrinter, readPage } from '../../bridge/test/fake-printer.ts'
import { addPrinter, route, startBridge } from './devices-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'
import { seedMenu } from './menu-fixture.ts'
import { counterOrder, giveTrn } from './payments-fixture.ts'

/** The money at the till and the things on the counter: the drawer, the receipt printer and the card terminal. */

let t: TestApp
let company: TestCompany
let cashier: Awaited<ReturnType<TestApp['person']>>
let printer: FakePrinter
let bridge: Awaited<ReturnType<typeof startBridge>>
let latte: string

beforeAll(async () => {
  t = await createTestApp()
  await t.app.http.listen({ port: 0, host: '127.0.0.1' })
})
afterAll(() => t.close())

beforeEach(async () => {
  t.clock.set('2027-01-01T08:00:00Z')
  company = await t.company()
  await giveTrn(company)
  latte = (await seedMenu(t, company)).items.latte
  cashier = await t.person(company, 'cashier')
  printer = await fakePrinter()
  bridge = await startBridge(t.app, company.owner, company.branchId)
  await addPrinter(company.owner, 'Counter', printer.address, { drawer: true, routes: [route('receipt')] })
  await cashier.call(paymentsApi.openShift, { body: { drawer: 'Till 1', floatFils: 20_000 } })
  return () => {
    printer.close()
    bridge.close()
  }
})

const order = () => counterOrder(cashier, [{ menuItemId: latte, qty: 1_000 }])
const opened = () =>
  t.as(company, async (ctx) =>
    (
      await ctx.tx
        .selectFrom('platform.audit')
        .select('details')
        .where('action', '=', 'devices.drawer_opened')
        .orderBy('at')
        .execute()
    ).map((row) => (row.details as { reason: string }).reason),
  )
const pages = () => printer.pages.map((page) => readPage(page))

it('follows a cash sale to the opened drawer and the printed receipt', async () => {
  const bill = await order()
  const pay = {
    params: { id: bill.checkId },
    body: { paymentId: newId(), method: 'cash' as const, amountFils: bill.totalFils, tenderedFils: 5_000 },
  }
  const { invoiceId } = await cashier.call(paymentsApi.pay, pay)
  // Sent again, as after a lost answer: no second drawer, no second receipt.
  await cashier.call(paymentsApi.pay, pay)
  await bridge.work()

  expect(pages().filter((p) => p.drawer)).toHaveLength(1)
  expect(pages().filter((p) => p.cut)).toHaveLength(1)
  expect(await opened()).toEqual(['cash_sale'])
  const job = await t.as(company, (ctx) =>
    ctx.tx
      .selectFrom('devices.job')
      .select(['doc', 'state'])
      .where('refId', '=', invoiceId as string)
      .executeTakeFirstOrThrow(),
  )
  expect(job.state).toBe('done')
  expect(JSON.stringify(job.doc)).toContain(formatAed(bill.totalFils))

  await t.person(company, 'manager', { pin: '246810' })
  const { approvalToken } = await cashier.call(identityApi.approve, {
    body: { pin: '246810', permission: 'payments.drawer', branchId: company.branchId } as never,
  })
  await cashier.call(paymentsApi.drawer, {
    body: { kind: 'no_sale', amountFils: 0, reason: 'Change for a guest' },
    approval: approvalToken,
  })
  await bridge.work()
  expect(pages().filter((p) => p.drawer)).toHaveLength(2)
  expect(await opened()).toEqual(['cash_sale', 'no_sale'])
})

const receiptJobs = (invoiceId: string) =>
  t.as(company, (ctx) =>
    ctx.tx.selectFrom('devices.job').select('doc').where('refId', '=', invoiceId).execute(),
  )
const payCash = async () => {
  const bill = await order()
  const paid = await cashier.call(paymentsApi.pay, {
    params: { id: bill.checkId },
    body: { paymentId: newId(), method: 'cash', amountFils: bill.totalFils },
  })
  return { ...bill, invoiceId: paid.invoiceId as string }
}

describe('what a till does with the receipt', () => {
  it.each(['ask', 'never'] as const)('prints nothing by itself when set to "%s"', async (choice) => {
    await company.owner.call(devicesApi.saveReceiptChoice, { body: { tillId: null, choice } })
    expect((await cashier.call(devicesApi.receiptChoices)).mine).toBe(choice)
    const { invoiceId } = await payCash()
    expect(await receiptJobs(invoiceId)).toHaveLength(0)
    // Asked for, it still prints.
    await cashier.call(devicesApi.printReceipt, { body: { invoiceId } })
    expect(await receiptJobs(invoiceId)).toHaveLength(1)
  })

  it('keeps the choice of each till apart, and lets only a manager change it', async () => {
    const till = await company.owner.call(identityApi.createDevice, {
      body: { name: 'Bar till', kind: 'till' },
      branchId: company.branchId,
    })
    await company.owner.call(devicesApi.saveReceiptChoice, {
      body: { tillId: till.device.id, choice: 'never' },
    })
    const choices = await company.owner.call(devicesApi.receiptChoices)
    expect(choices).toMatchObject({ others: 'always', tills: [{ name: 'Bar till', choice: 'never' }] })
    await expect(
      cashier.call(devicesApi.saveReceiptChoice, { body: { tillId: null, choice: 'never' } }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('carries a code that opens the guest their own receipt', async () => {
    const { invoiceId } = await payCash()
    const [job] = await receiptJobs(invoiceId)
    const { rows } = (job as { doc: { rows: { type: string; data?: string }[] } }).doc
    const link = rows.find((r) => r.type === 'qr')?.data ?? ''
    const [, token] = /\/receipt\/([\w.-]+)$/.exec(link) ?? []
    const answer = await t.app.http.inject({ url: `/api/guest/receipt/${token}` })
    expect(answer.json()).toMatchObject({ id: invoiceId })
  })

  it('gives somebody who may only print the receipts of today, and older ones to those who see the books', async () => {
    const { invoiceId } = await payCash()
    const waiter = await t.person(company, 'waiter')
    const again = () => waiter.call(devicesApi.printReceipt, { body: { invoiceId } })
    await expect(again()).resolves.toMatchObject({ jobIds: [expect.any(String)] })
    t.clock.advance({ minutes: 60 * 24 })
    await expect(again()).rejects.toMatchObject({ status: 403 })
    // The cashier and the owner see invoices anyway.
    for (const who of [cashier, company.owner]) {
      await expect(
        who.call(devicesApi.printReceipt, { body: { invoiceId }, branchId: company.branchId }),
      ).resolves.toBeDefined()
    }
    await t.person(company, 'manager', { pin: '246810' })
    const { approvalToken } = await waiter.call(identityApi.approve, {
      body: { pin: '246810', permission: 'tax.view', branchId: company.branchId } as never,
    })
    await expect(
      waiter.call(devicesApi.printReceipt, { body: { invoiceId }, approval: approvalToken }),
    ).resolves.toBeDefined()
  })
})

describe('the shift report on paper', () => {
  it('prints the X report while the shift runs and the Z report once it is closed', async () => {
    const sale = await payCash()
    const till = await cashier.call(paymentsApi.till)
    const shiftId = till.shift?.id as string
    const print = (body: { shiftId: string } | { day: string }) =>
      company.owner.call(paymentsApi.printReport, { body, branchId: company.branchId })
    const textOf = async (jobIds: string[]) =>
      t.as(company, async (ctx) =>
        JSON.stringify(
          (
            await ctx.tx
              .selectFrom('devices.job')
              .select('doc')
              .where('id', '=', jobIds[0] as string)
              .executeTakeFirstOrThrow()
          ).doc,
        ),
      )
    const x = await textOf((await print({ shiftId })).jobIds)
    expect(x).toContain('X report')
    expect(x).toContain(formatAed(sale.totalFils))
    expect(x).toContain(formatAed(20_000 + sale.totalFils))

    await cashier.call(paymentsApi.countShift, {
      params: { id: shiftId },
      body: { notes: [{ fils: 20_000, count: 1 }] } as never,
    })
    await cashier.call(paymentsApi.closeShift, {
      params: { id: shiftId },
      body: { toSafeFils: 0, reason: 'short on purpose' },
    })
    const z = await textOf((await print({ shiftId })).jobIds)
    expect(z).toContain('Z report')
    expect(z).toContain('Counted')
    const day = await textOf((await print({ day: '2027-01-01' })).jobIds)
    expect(day).toContain('Day report')

    await bridge.work()
    expect(pages().filter((p) => p.cut).length).toBeGreaterThanOrEqual(4)
    // The cashier has no right to the figures without a manager.
    await expect(cashier.call(paymentsApi.printReport, { body: { shiftId } })).rejects.toMatchObject({
      status: 403,
    })
  })
})

describe('a card sent to the terminal', () => {
  const start = async () => {
    await company.owner.call(devicesApi.addPeripheral, {
      body: {
        kind: 'terminal',
        name: 'Card terminal',
        connection: 'test',
        address: '',
        provider: 'test',
        routes: [],
      },
    })
    await company.owner.call(paymentsApi.saveTillSettings, {
      body: { coinFils: 25, explainAboveFils: 100, terminal: 'connected' },
    })
    const bill = await counterOrder(cashier, [{ menuItemId: latte, qty: 2_000 }])
    const paymentId = newId()
    await cashier.call(paymentsApi.startCard, {
      params: { id: bill.checkId },
      body: { paymentId, amountFils: bill.totalFils },
    })
    const sent = await cashier.call(paymentsApi.sendToTerminal, { params: { id: paymentId } })
    expect(sent.state).toBe('waiting')
    return { bill, paymentId }
  }

  it('pays the bill when the terminal approves, and prints the receipt', async () => {
    const { bill } = await start()
    await bridge.work()
    await t.drainEvents()
    const view = await cashier.call(paymentsApi.check, { params: { id: bill.checkId } })
    expect(view).toMatchObject({ status: 'paid', pending: [] })
    expect(view.payments).toMatchObject([{ method: 'card', amountFils: bill.totalFils }])
    await bridge.work()
    expect(pages()).toHaveLength(1)
    expect(pages()[0]).toMatchObject({ drawer: false, cut: true })
  })

  it('charges nothing once the cashier has said declined', async () => {
    const { bill, paymentId } = await start()
    await cashier.call(paymentsApi.cardResult, { params: { id: paymentId }, body: { result: 'declined' } })
    await bridge.work()
    await t.drainEvents()
    const view = await cashier.call(paymentsApi.check, { params: { id: bill.checkId } })
    expect(view).toMatchObject({ status: 'open', openFils: bill.totalFils, payments: [] })
  })

  it('cannot be chosen where no terminal is set up', async () => {
    await expect(
      company.owner.call(paymentsApi.saveTillSettings, {
        body: { coinFils: 25, explainAboveFils: 100, terminal: 'connected' },
      }),
    ).rejects.toMatchObject({ code: 'no_terminal' })
  })
})

describe('with no hardware at all', () => {
  it('shows a practice printer’s pages on screen, with nothing waiting', async () => {
    await company.owner.call(devicesApi.addPeripheral, {
      body: {
        kind: 'printer',
        name: 'Practice',
        connection: 'test',
        address: '',
        routes: [route('kitchen')],
      },
    })
    await order()
    await t.drainEvents()
    const recent = await cashier.call(devicesApi.jobs, { query: { show: 'recent' } })
    const ticket = recent.find((job) => job.printerName === 'Practice')
    expect(ticket).toMatchObject({ kind: 'ticket', state: 'done', stuck: false })
    const picture = await cashier.call(devicesApi.jobPicture, { params: { id: ticket?.id as string } })
    expect(picture.png.length).toBeGreaterThan(100)
  })

  it('never lets the test terminal take money on a live system', async () => {
    const terminal = {
      kind: 'terminal' as const,
      name: 'Card terminal',
      connection: 'test' as const,
      address: '',
      provider: 'test' as const,
      routes: [],
    }
    await company.owner.call(devicesApi.addPeripheral, { body: terminal })
    const { config } = t.app.services
    const env = config.env
    config.env = 'production'
    try {
      await expect(company.owner.call(devicesApi.addPeripheral, { body: terminal })).rejects.toMatchObject({
        code: 'test_terminal_live',
      })
      // One set up before does not count either.
      await expect(
        company.owner.call(paymentsApi.saveTillSettings, {
          body: { coinFils: 25, explainAboveFils: 100, terminal: 'connected' },
        }),
      ).rejects.toMatchObject({ code: 'no_terminal' })
    } finally {
      config.env = env
    }
  })
})
