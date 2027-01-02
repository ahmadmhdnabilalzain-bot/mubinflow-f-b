import { devicesApi, identityApi, type OrderLineRequest, orderingApi, taxApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FakePrinter, fakePrinter, readPage } from '../../../../bridge/test/fake-printer.ts'
import { addPrinter, route, startBridge } from '../../../test/devices-fixture.ts'
import { seedTables } from '../../../test/floor-fixture.ts'
import { Client, createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { applyPayment } from '../ordering/index.ts'
import { ticketRows } from './domain/documents.ts'
import {
  askTerminalPayment,
  cancelTerminalPayment,
  openDrawer,
  printReport,
  startTerminalPayment,
  terminalPayment,
} from './index.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let tables: Awaited<ReturnType<typeof seedTables>>
let waiter: Client
let bridge: Awaited<ReturnType<typeof startBridge>>
let grill: FakePrinter
let bar: FakePrinter
let counter: FakePrinter
let spare: FakePrinter
const ids: Record<'grill' | 'bar' | 'counter' | 'spare', string> = {
  grill: '',
  bar: '',
  counter: '',
  spare: '',
}

beforeAll(async () => {
  t = await createTestApp()
  company = await t.company({ alcoholLicensed: true })
  await company.owner.call(identityApi.updateCompany, {
    body: { name: 'Palm Kitchen', legalName: 'Palm Kitchen LLC', trn: '100000000000003', language: 'en' },
  })
  menu = await seedMenu(t, company)
  tables = await seedTables(t, company)
  waiter = await t.person(company, 'waiter', { name: 'Sara' })
  await t.app.http.listen({ port: 0, host: '127.0.0.1' })
  ;[grill, bar, counter, spare] = await Promise.all([
    fakePrinter(),
    fakePrinter(),
    fakePrinter(),
    fakePrinter(),
  ])
  bridge = await startBridge(t.app, company.owner, company.branchId)
  ids.spare = (await addPrinter(company.owner, 'Pass', spare.address)).id
  ids.grill = (
    await addPrinter(company.owner, 'Hot kitchen', grill.address, {
      spareId: ids.spare,
      routes: [route('kitchen', { areas: ['pizza', 'grill', 'kitchen'] })],
    })
  ).id
  ids.bar = (
    await addPrinter(company.owner, 'Bar', bar.address, {
      routes: [route('kitchen', { areas: ['bar', 'coffee'] })],
    })
  ).id
  ids.counter = (
    await addPrinter(company.owner, 'Counter', counter.address, {
      drawer: true,
      routes: [route('receipt'), route('report'), route('label')],
    })
  ).id
  await t.drainEvents()
})
afterAll(async () => {
  for (const printer of [grill, bar, counter, spare]) printer.close()
  bridge.close()
  await t.close()
})
beforeEach(async () => {
  t.clock.advance({ seconds: 1 })
  await t.drainEvents()
  await bridge.work()
  for (const printer of [grill, bar, counter, spare]) {
    printer.pages.length = 0
    Object.assign(printer.state, { paper: 0x12, open: false, silent: false })
  }
  await t.as(company, async (ctx) => {
    await ctx.tx.updateTable('ordering.orderTable').set({ releasedAt: ctx.now.toISOString() }).execute()
    await ctx.tx.updateTable('devices.job').set({ dismissedAt: ctx.now.toISOString() }).execute()
  })
})

const line = (menuItemId: string, qty = 1, more: Partial<OrderLineRequest> = {}): OrderLineRequest => ({
  menuItemId,
  qty: qty * 1_000,
  ...more,
})
const order = async (table: string, lines: OrderLineRequest[], holdCourses: number[] = []) => {
  const opened = await waiter.call(orderingApi.openOrder, {
    body: { channel: 'waiter', tableIds: [table], covers: 2 },
  })
  return waiter.call(orderingApi.addLines, {
    params: { id: opened.id },
    body: { lines, send: true, holdCourses },
  })
}
const printed = async () => {
  await t.drainEvents()
  await bridge.work()
}
const pages = () => [grill.pages.length, bar.pages.length, counter.pages.length, spare.pages.length]
const jobs = (ref?: string) =>
  t.as(company, (ctx) => {
    let query = ctx.tx.selectFrom('devices.job').selectAll().orderBy('queuedAt').orderBy('id')
    if (ref) query = query.where('refId', '=', ref)
    return query.execute()
  })
/** The words a job puts on paper. */
const textOf = (job: { doc: unknown }) =>
  ((job.doc as { rows: Record<string, string>[] }).rows ?? [])
    .map((r) => r.text ?? `${r.left ?? ''} ${r.right ?? ''}`)
    .join('\n')
const ticketJobs = async (orderId: string) => {
  const tickets = await t.as(company, (ctx) =>
    ctx.tx.selectFrom('ordering.ticket').select('id').where('orderId', '=', orderId).execute(),
  )
  return (await jobs()).filter((j) => tickets.some((k) => k.id === j.refId))
}
const pay = async (checkId: string, amountFils: number) => {
  const paid = await t.as(company, (ctx) =>
    applyPayment(ctx, checkId, { paymentId: newId(), method: 'cash', amountFils, tipFils: 0 }),
  )
  await t.drainEvents()
  return paid.invoiceId as string
}
const sale = async (table: string) => {
  const sent = await order(table, [line(menu.items.latte, 2), line(menu.items.margherita)])
  const check = sent.checks[0]
  return pay(check?.id ?? '', check?.openFils ?? 0)
}

describe('kitchen paper', () => {
  it('sends each dish to the printer of its area, once', async () => {
    const sent = await order(tables.T1, [line(menu.items.margherita), line(menu.items.latte, 2)])
    await printed()
    expect(pages()).toEqual([1, 1, 0, 0])
    const page = readPage(grill.pages[0] as Buffer)
    expect(page).toMatchObject({ width: 576, cut: true, drawer: false })
    expect(page.height).toBeGreaterThan(300)
    const [first, second] = await ticketJobs(sent.id)
    const all = `${textOf(first as never)}\n${textOf(second as never)}`
    expect(all).toContain('1 × Margherita')
    expect(all).toContain('مارغريتا')
    expect(all).toContain('2 × Latte')
    // Nothing more comes out when the bridge asks again.
    await bridge.work()
    expect(pages()).toEqual([1, 1, 0, 0])
  })

  it('waits with a held course until it is fired', async () => {
    const sent = await order(tables.T2, [line(menu.items.margherita, 1, { course: 2 })], [2])
    await printed()
    expect(pages()).toEqual([0, 0, 0, 0])
    await waiter.call(orderingApi.fire, { params: { id: sent.id }, body: { course: 2 } })
    await printed()
    expect(pages()).toEqual([1, 0, 0, 0])
  })

  it('marks a partial cancellation as a change and a whole one as cancelled, only where it printed', async () => {
    const sent = await order(tables.T3, [line(menu.items.latte, 3), line(menu.items.margherita)])
    await printed()
    await company.owner.call(orderingApi.cancelLine, {
      params: { id: sent.lines.find((l) => l.name === 'Latte')?.id ?? '' },
      body: { reason: 'Guest changed their mind', made: false, qty: 1_000 },
    })
    await printed()
    expect(pages()).toEqual([1, 2, 0, 0])
    const cancellations = async (printer: string) =>
      (await ticketJobs(sent.id)).filter(
        (j) => j.peripheralId === printer && j.sourceKey?.startsWith('cancel:'),
      )
    const [change] = await cancellations(ids.bar)
    const slip = textOf(change as never)
    expect(slip).toContain('CHANGE')
    expect(slip).toContain('CANCEL 1 × Latte')
    expect(slip).toContain('Still to make')
    expect(slip).toContain('2 × Latte')
    expect(slip).toContain('Guest changed their mind')

    await company.owner.call(orderingApi.cancelLine, {
      params: { id: sent.lines.find((l) => l.name === 'Margherita')?.id ?? '' },
      body: { reason: 'Wrong table', made: true },
    })
    await printed()
    expect(pages()).toEqual([2, 2, 0, 0])
    const [whole] = await cancellations(ids.grill)
    expect(textOf(whole as never)).toMatch(/CANCELLED[\s\S]*Already made/)
  })

  it('prints nothing about a dish cancelled before it ever printed', async () => {
    const sent = await order(tables.T4, [line(menu.items.margherita, 1, { course: 2 })], [2])
    await company.owner.call(orderingApi.cancelLine, {
      params: { id: sent.lines[0]?.id ?? '' },
      body: { reason: 'Wrong item', made: false },
    })
    await printed()
    expect(pages()).toEqual([0, 0, 0, 0])
  })

  it('prints as often as the route says, and a station that names a printer gets its dishes there', async () => {
    await company.owner.call(orderingApi.saveStation, {
      params: { id: newId() },
      body: { name: 'Pizza oven', areas: ['pizza'], printer: 'Pass' },
    })
    await order(tables.T5, [line(menu.items.margherita)])
    await printed()
    expect(pages()).toEqual([1, 0, 0, 1])
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('ordering.station').set({ archivedAt: ctx.now.toISOString() }).execute(),
    )
  })
})

describe('printed once', () => {
  it('does not print again when the answer is lost and the computer restarts', async () => {
    await order(tables.T1, [line(menu.items.margherita)])
    await t.drainEvents()
    const real = globalThis.fetch
    const lost = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).endsWith('/result')) return Promise.reject(new Error('network down'))
      return real(input, init)
    })
    await bridge.running.poll()
    await bridge.running.idle()
    lost.mockRestore()
    expect(grill.pages).toHaveLength(1)
    bridge.restart()
    await bridge.work()
    expect(grill.pages).toHaveLength(1)
    expect((await jobs()).at(-1)).toMatchObject({ state: 'done' })
  })

  it('asks a person when it stopped in the middle, and prints a copy only when told', async () => {
    const sent = await order(tables.T2, [line(menu.items.margherita)])
    await t.drainEvents()
    // The program took the job, noted that it started, and died.
    const [job] = await ticketJobs(sent.id)
    const { Journal } = await import('../../../../bridge/src/journal.ts')
    new Journal(bridge.dir).started(`${job?.id}:${job?.attempt}`)
    bridge.restart()
    await bridge.work()
    expect(grill.pages).toHaveLength(0)
    const [problem] = await waiter.call(devicesApi.jobs, { query: {} })
    expect(problem).toMatchObject({ id: job?.id, state: 'unsure', printerName: 'Hot kitchen' })
    const { jobIds } = await waiter.call(devicesApi.retryJob, { params: { id: job?.id ?? '' }, body: {} })
    await bridge.work()
    expect(grill.pages).toHaveLength(1)
    expect(await waiter.call(devicesApi.job, { params: { id: jobIds[0] ?? '' } })).toMatchObject({
      state: 'done',
      copy: true,
    })
    expect(await waiter.call(devicesApi.jobs, { query: {} })).toEqual([])
  })
})

describe('when a printer fails', () => {
  it('prints on the spare and says so', async () => {
    await grill.unplug()
    const sent = await order(tables.T1, [line(menu.items.margherita)])
    await printed()
    await grill.plugIn()
    expect(pages()).toEqual([0, 0, 0, 1])
    const [job] = await ticketJobs(sent.id)
    expect(job).toMatchObject({ state: 'done', peripheralId: ids.spare, tried: [ids.grill] })
    const notices = await t.as(company, (ctx) =>
      ctx.tx.selectFrom('platform.notification').select(['kind']).execute(),
    )
    expect(notices.map((n) => n.kind)).toContain('devices.printed_on_spare')
  })

  it('tells the till within seconds when there is no spare, and prints once when retried', async () => {
    await bar.unplug()
    const sent = await order(tables.T2, [line(menu.items.latte)])
    const started = Date.now()
    await printed()
    expect(Date.now() - started).toBeLessThan(8_000)
    const [problem] = await waiter.call(devicesApi.jobs, { query: {} })
    expect(problem).toMatchObject({ state: 'failed', printerName: 'Bar', kind: 'ticket' })
    await bar.plugIn()
    await waiter.call(devicesApi.retryJob, { params: { id: problem?.id ?? '' }, body: {} })
    await bridge.work()
    expect(bar.pages).toHaveLength(1)
    // It never came out before, so it is no copy.
    expect((await ticketJobs(sent.id))[0]).toMatchObject({ state: 'done', copy: false })
  })

  it('does not send a page to a printer without paper, and shows it', async () => {
    bar.state.paper = 0x72
    await order(tables.T3, [line(menu.items.latte)])
    await printed()
    expect(bar.pages).toHaveLength(0)
    const { peripherals } = await company.owner.call(devicesApi.hardware)
    expect(peripherals.find((p) => p.id === ids.bar)).toMatchObject({ status: 'no_paper' })
    bar.state.paper = 0x1e
    const [problem] = await waiter.call(devicesApi.jobs, { query: {} })
    await waiter.call(devicesApi.retryJob, { params: { id: problem?.id ?? '' }, body: {} })
    await bridge.work()
    expect(bar.pages).toHaveLength(1)
    const after = await company.owner.call(devicesApi.hardware)
    expect(after.peripherals.find((p) => p.id === ids.bar)).toMatchObject({ status: 'paper_low' })
  })

  it('shows a job nothing takes, as when the bridge is off', async () => {
    await order(tables.T4, [line(menu.items.margherita)])
    await t.drainEvents()
    expect(await waiter.call(devicesApi.jobs, { query: {} })).toEqual([])
    t.clock.advance({ seconds: 25 })
    const [waiting] = await waiter.call(devicesApi.jobs, { query: {} })
    expect(waiting).toMatchObject({ state: 'waiting', stuck: true })
    // Written on paper by hand instead: it must not come out later.
    await waiter.call(devicesApi.dismissJob, { params: { id: waiting?.id ?? '' } })
    await bridge.work()
    expect(grill.pages).toHaveLength(0)
  })
})

describe('receipts and the drawer', () => {
  it('prints the invoice, opens the drawer with a log entry, and says copy the second time', async () => {
    const invoiceId = await sale(tables.T1)
    await printed()
    counter.pages.length = 0
    const first = await waiter.call(devicesApi.printReceipt, { body: { invoiceId } })
    await bridge.work()
    const again = await waiter.call(devicesApi.printReceipt, { body: { invoiceId } })
    await bridge.work()
    expect(counter.pages).toHaveLength(2)
    const one = await waiter.call(devicesApi.job, { params: { id: first.jobIds[0] ?? '' } })
    const two = await waiter.call(devicesApi.job, { params: { id: again.jobIds[0] ?? '' } })
    expect([one.copy, two.copy]).toEqual([false, true])
    // The copy is longer by its mark.
    expect(readPage(counter.pages[1] as Buffer).height).toBeGreaterThan(
      readPage(counter.pages[0] as Buffer).height,
    )
    // The tax module knows it was printed, so the browser says copy too.
    expect((await company.owner.call(taxApi.invoiceDocument, { params: { id: invoiceId } })).copy).toBe(true)
    const [job] = await jobs(invoiceId)
    const paper = textOf(job as never)
    for (const words of [
      'Tax Invoice',
      'فاتورة ضريبية',
      'TRN',
      '100000000000003',
      'Margherita',
      'مارغريتا',
      'AED ',
    ]) {
      expect(paper).toContain(words)
    }

    await t.as(company, (ctx) => openDrawer(ctx, { reason: 'change for a customer' }))
    await bridge.work()
    expect(readPageDrawerOnly(counter.pages[2] as Buffer)).toBe(true)
    const log = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('platform.audit')
        .select('details')
        .where('action', '=', 'devices.drawer_opened')
        .execute(),
    )
    expect(log.at(-1)?.details).toMatchObject({ reason: 'change for a customer', printer: 'Counter' })
    await expect(
      waiter.call(devicesApi.openDrawerTest, {
        params: { id: ids.counter },
        body: { reason: 'just looking' },
      }),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('never opens the drawer by trying again', async () => {
    await counter.unplug()
    await t.as(company, (ctx) => openDrawer(ctx, { reason: 'float' }))
    await bridge.work()
    await counter.plugIn()
    const [failed] = await waiter.call(devicesApi.jobs, { query: {} })
    expect(failed).toMatchObject({ kind: 'drawer', state: 'failed' })
    await expect(
      waiter.call(devicesApi.retryJob, { params: { id: failed?.id ?? '' }, body: {} }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it("prints another module's report once", async () => {
    const report = {
      title: { en: 'Shift report', ar: 'تقرير الوردية' },
      rows: [
        { type: 'heading' as const, en: 'Cash', ar: 'النقد' },
        { type: 'line' as const, en: 'Expected', ar: 'المتوقع', value: '1,250.00' },
        { type: 'rule' as const },
      ],
    }
    const key = newId()
    for (let i = 0; i < 2; i++) await t.as(company, (ctx) => printReport(ctx, { report, key }))
    await bridge.work()
    expect(counter.pages).toHaveLength(1)
  })

  it('prints a label the till can read back', async () => {
    await t.as(company, (ctx) =>
      ctx.tx.updateTable('catalog.item').set({ barcode: '42' }).where('id', '=', menu.items.steak).execute(),
    )
    const { jobIds } = await waiter.call(devicesApi.printLabel, {
      body: { name: 'Steak', nameAr: 'ستيك', grams: 350, pricePerKgFils: 32_000, plu: '42' },
    })
    await bridge.work()
    expect(counter.pages).toHaveLength(1)
    const job = await jobs().then((all) => all.find((j) => j.id === jobIds[0]))
    const { rows } = (job as { doc: unknown }).doc as { rows: { type: string; digits?: string }[] }
    const bars = rows.find((r) => r.type === 'barcode')
    expect(await waiter.call(devicesApi.scanned, { params: { code: bars?.digits ?? '' } })).toEqual({
      menuItemId: menu.items.steak,
      grams: 350,
      priceFils: null,
    })
    // A scale that puts the price on the label: 22, item 42, AED 12.40.
    const priced = '2200042012407'
    const asWeight = await waiter.call(devicesApi.scanned, { params: { code: priced } })
    expect(asWeight.priceFils).toBeNull()
    await company.owner.call(devicesApi.saveScaleLabels, { body: { pricePrefixes: ['22'] } })
    expect(await waiter.call(devicesApi.scanned, { params: { code: priced } })).toEqual({
      menuItemId: menu.items.steak,
      grams: null,
      priceFils: 1_240,
    })
    await expect(
      company.owner.call(devicesApi.saveScaleLabels, { body: { pricePrefixes: ['21'] } }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      waiter.call(devicesApi.scanned, { params: { code: '6291041500213' } }),
    ).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe('card terminal', () => {
  const answers = (attemptId: string) =>
    t
      .as(company, (ctx) =>
        ctx.tx
          .selectFrom('platform.event')
          .select('payload')
          .where('type', '=', 'devices.terminal_answered')
          .orderBy('id')
          .execute(),
      )
      .then((rows) =>
        rows
          .map((r) => r.payload as { attemptId: string; result: string })
          .filter((p) => p.attemptId === attemptId),
      )
  const inBranch = { companyId: '', branchId: '' }
  beforeAll(async () => {
    Object.assign(inBranch, company)
    await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'terminal', name: 'Front terminal', connection: 'test', provider: 'test', routes: [] },
    })
  })
  const start = (attemptId: string, amountFils: number) =>
    t.as(inBranch, (ctx) => startTerminalPayment(ctx, { attemptId, amountFils }))
  const state = (attemptId: string) => t.as(inBranch, (ctx) => terminalPayment(ctx, attemptId))

  it('charges once however often the till asks, and says how it went', async () => {
    const attempt = newId()
    await Promise.all([start(attempt, 11_900), start(attempt, 11_900)])
    await expect(start(attempt, 12_000)).rejects.toMatchObject({ code: 'payment_reused' })
    expect(await jobs(attempt)).toHaveLength(1)
    await bridge.work()
    expect(await state(attempt)).toMatchObject({ state: 'approved', slip: expect.stringContaining('TEST-') })
    expect(await answers(attempt)).toEqual([
      expect.objectContaining({ result: 'approved', amountFils: 11_900 }),
    ])
  })

  it('reports a lost answer as unsure, and asking again keeps it so', async () => {
    const attempt = newId()
    await start(attempt, 11_913)
    await bridge.work()
    expect(await state(attempt)).toMatchObject({ state: 'unsure' })
    await t.as(inBranch, (ctx) => askTerminalPayment(ctx, attempt))
    await bridge.work()
    expect((await answers(attempt)).map((a) => a.result)).toEqual(['unsure'])
  })

  it('gives up on a silent terminal, and still believes a late approval', async () => {
    const attempt = newId()
    await start(attempt, 5_000)
    const real = globalThis.fetch
    const lost = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).endsWith('/result')) return Promise.reject(new Error('network down'))
      return real(input, init)
    })
    await bridge.running.poll()
    await bridge.running.idle()
    lost.mockRestore()
    t.clock.advance({ minutes: 3 })
    await t.app.worker.runDueSchedules()
    expect(await state(attempt)).toMatchObject({ state: 'unsure' })
    await bridge.running.idle()
    // The job is closed, so the bridge is not given it again. The answer arrives late all the same.
    t.clock.advance({ seconds: 5 })
    const [job] = await jobs(attempt)
    await fetch(`${bridge.url}/api/devices/bridge/jobs/${job?.id}/result`, {
      method: 'POST',
      headers: { 'x-device-token': bridge.token, 'content-type': 'application/json' },
      body: JSON.stringify({ result: 'approved', slip: 'LATE-1' }),
    })
    expect(await state(attempt)).toMatchObject({ state: 'approved', slip: 'LATE-1' })
    expect((await answers(attempt)).map((a) => a.result)).toEqual(['unsure', 'approved'])
  })

  it('cancels at once what the terminal has not received', async () => {
    const attempt = newId()
    await start(attempt, 5_000)
    await t.as(inBranch, (ctx) => cancelTerminalPayment(ctx, attempt))
    await bridge.work()
    expect(await state(attempt)).toMatchObject({ state: 'cancelled' })
    expect((await answers(attempt)).map((a) => a.result)).toEqual(['cancelled'])
  })
})

describe('scale and customer screen', () => {
  it('reads the weight', async () => {
    await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'scale', name: 'Deli scale', connection: 'test', routes: [] },
    })
    const { jobIds } = await waiter.call(devicesApi.weigh, { body: {} })
    await bridge.work()
    expect(await waiter.call(devicesApi.job, { params: { id: jobIds[0] ?? '' } })).toMatchObject({
      state: 'done',
      grams: 350,
    })
  })

  it('shows on the second screen what the till rings up', async () => {
    const add = async (name: string, kind: 'till' | 'customer_display') => {
      const { device, pairingCode } = await company.owner.call(identityApi.createDevice, {
        body: { name, kind },
      })
      const { deviceToken } = await t
        .anonymous()
        .call(identityApi.pairDevice, { body: { code: pairingCode } })
      return { id: device.id, client: new Client(t.app, { deviceToken }) }
    }
    const till = await add('Till 1', 'till')
    const screen = await add('Customer screen', 'customer_display')
    expect(await screen.client.call(devicesApi.displayTills)).toEqual([{ id: till.id, name: 'Till 1' }])
    await waiter.call(devicesApi.showOnDisplay, {
      params: { till: till.id },
      body: {
        mode: 'order',
        totalFils: 4_000,
        lines: [
          { name: 'Latte', nameAr: 'لاتيه', qty: 2_000, soldBy: 'portion', note: null, amountFils: 4_000 },
        ],
      },
    })
    expect(await screen.client.call(devicesApi.display, { params: { till: till.id } })).toMatchObject({
      venueName: 'Palm Kitchen',
      totalFils: 4_000,
      lines: [{ name: 'Latte' }],
    })
    // A screen is not a bridge and cannot take the kitchen's tickets.
    await expect(screen.client.call(devicesApi.bridgeJobs)).rejects.toMatchObject({ status: 403 })
  })
})

describe('who may do what', () => {
  it('keeps one company and branch out of another', async () => {
    await order(tables.T1, [line(menu.items.latte)])
    await printed()
    const job = (await jobs()).at(-1)
    const rival = await t.company()
    await expect(
      rival.owner.call(devicesApi.retryJob, { params: { id: job?.id ?? '' }, body: {} }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      rival.owner.call(devicesApi.jobPicture, { params: { id: job?.id ?? '' } }),
    ).rejects.toMatchObject({
      status: 404,
    })
    expect((await rival.owner.call(devicesApi.hardware)).peripherals).toEqual([])
    const second = await company.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    await expect(
      company.owner.call(devicesApi.jobPicture, { params: { id: job?.id ?? '' }, branchId: second.id }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      company.owner.call(devicesApi.addPeripheral, {
        branchId: second.id,
        body: {
          kind: 'printer',
          name: 'X',
          connection: 'network',
          address: '10.0.0.1',
          spareId: ids.grill,
          routes: [],
        },
      }),
    ).rejects.toMatchObject({ code: 'spare_printer' })
    await expect(waiter.call(devicesApi.hardware)).rejects.toMatchObject({ status: 403 })
  })

  it('shows a job as a picture', async () => {
    await order(tables.T2, [line(menu.items.margherita)])
    await printed()
    const job = (await jobs()).find((j) => j.kind === 'ticket')
    const shown = await waiter.call(devicesApi.jobPicture, { params: { id: job?.id ?? '' } })
    expect(Buffer.from(shown.png, 'base64').subarray(1, 4).toString()).toBe('PNG')
  })
})

function readPageDrawerOnly(bytes: Buffer): boolean {
  const page = readPage(bytes)
  return page.drawer && page.height === 0
}

describe('a cancellation that overtakes its ticket', () => {
  it('sends no slip when the ticket was made without the dish', async () => {
    const sent = await order(tables.T3, [line(menu.items.margherita), line(menu.items.latte)])
    await company.owner.call(orderingApi.cancelLine, {
      params: { id: sent.lines.find((l) => l.name === 'Latte')?.id ?? '' },
      body: { reason: 'Wrong item', made: false },
    })
    await printed()
    expect(pages()).toEqual([1, 0, 0, 0])
    expect(await ticketJobs(sent.id)).toHaveLength(1)
  })
})

describe('allergies and the due time on kitchen paper', () => {
  const newest = async (orderId: string) => (await ticketJobs(orderId)).at(-1)
  const tell = (orderId: string) =>
    waiter.call(orderingApi.updateOrder, { params: { id: orderId }, body: { allergies: ['tree_nuts'] } })

  it('says on the first print when a pre-order is wanted, and for whom to take care', async () => {
    t.clock.set('2027-01-05T12:00:00+04:00')
    const till = await t.person(company, 'waiter', { name: 'Noor' })
    const opened = await till.call(orderingApi.openOrder, {
      body: {
        channel: 'phone',
        customerName: 'Mona',
        dueAt: '2027-01-05T12:05:00+04:00',
        handover: 'curbside',
        car: 'Silver sedan 123',
      },
    })
    await till.call(orderingApi.updateOrder, {
      params: { id: opened.id },
      body: { allergies: ['tree_nuts'] },
    })
    await till.call(orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [line(menu.items.margherita)], send: true },
    })
    await t.drainEvents()
    const paper = textOf((await newest(opened.id)) as never)
    expect(paper).toContain('ALLERGY: tree nuts')
    expect(paper).toContain('CURBSIDE')
    expect(paper).toContain('Silver sedan 123')
    expect(paper).toMatch(/Wanted at \/ مطلوب في\u200e?: 5 Jan 2027, 12:05/)
    waiter = await t.person(company, 'waiter', { name: 'Sara N' })
  })

  it('prints a warning for dishes already on paper when the allergy is told later, once', async () => {
    const sent = await order(tables.T4, [line(menu.items.margherita), line(menu.items.latte)])
    await printed()
    await tell(sent.id)
    await printed()
    await tell(sent.id)
    await printed()
    const warnings = (await ticketJobs(sent.id)).filter((j) => textOf(j as never).includes('ALLERGY TOLD'))
    // One for the hot kitchen and one for the bar.
    expect(warnings).toHaveLength(2)
    expect(textOf(warnings[0] as never)).toContain('ALLERGY: tree nuts')
    expect(textOf(warnings[0] as never)).not.toContain('CANCEL')
  })

  it('prints a reprint with what is known now', async () => {
    const sent = await order(tables.T5, [line(menu.items.margherita)])
    await printed()
    const [first] = await ticketJobs(sent.id)
    await tell(sent.id)
    await printed()
    const { jobIds } = await company.owner.call(devicesApi.retryJob, {
      params: { id: first?.id ?? '' },
      body: {},
    })
    const copy = (await jobs()).find((j) => j.id === jobIds[0])
    expect(copy?.copy).toBe(true)
    expect(textOf(copy as never)).toContain('ALLERGY: tree nuts')
    expect(textOf(copy as never)).toContain('1 × Margherita')
  })
})

describe('practising', () => {
  it('puts nothing on kitchen paper', async () => {
    const trainee = await t.person(company, 'manager', { name: 'Trainee' })
    await trainee.call(orderingApi.startPractice, { body: {} })
    const opened = await trainee.call(orderingApi.openOrder, {
      body: { channel: 'waiter', tableIds: [tables.T6] },
    })
    await trainee.call(orderingApi.addLines, {
      params: { id: opened.id },
      body: { lines: [line(menu.items.margherita)], send: true },
    })
    await trainee.call(orderingApi.updateOrder, { params: { id: opened.id }, body: { allergies: ['milk'] } })
    await printed()
    expect(pages()).toEqual([0, 0, 0, 0])
    expect(await ticketJobs(opened.id)).toEqual([])
    await trainee.call(orderingApi.stopPractice, { body: {} })
  })
})

describe('kitchen paper for a dish made again', () => {
  const head = {
    orderNumber: 7,
    tableNames: ['T1'],
    channel: 'waiter' as const,
    brand: null,
    customerName: null,
    covers: null,
    waiterName: null,
    stationName: null,
    stationNameAr: null,
    course: 0,
    rush: true,
    allergies: [],
    note: null,
    at: '2027-01-01T08:00:00Z',
  }
  const banners = (again: boolean) =>
    ticketRows({ ...head, again }, [], { kind: 'new' }, (key) => ({ en: key, ar: key })).flatMap((row) =>
      row.type === 'banner' ? [row.text] : [],
    )

  it('says so at the top', () => {
    expect(banners(true).join()).toContain('paper.again')
    expect(banners(false).join()).not.toContain('paper.again')
  })
})
