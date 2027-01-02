import { type Channel, complianceApi, identityApi, type LogInput, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { saveFile } from '../../platform/files.ts'
import { complianceStatus, eventReadiness, mayServe, setUpCompliance } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

/** 1 January 2027 is a Friday. Times in comments are Dubai time, UTC + 4. */
const at = (time: string, day = '2027-01-01') =>
  t.clock.set(new Date(`${day}T${time}:00+04:00`).toISOString())

async function fresh(
  branch: Parameters<TestApp['company']>[0] = {},
  options: Parameters<TestApp['company']>[1] = {},
) {
  at('09:00')
  const company = await t.company(branch, options)
  await t.drainEvents()
  return company
}
const overview = (c: TestCompany) => c.owner.call(complianceApi.overview)
const itemOf = async (c: TestCompany, ruleKey: string) => {
  const item = (await overview(c)).items.find((i) => i.ruleKey === ruleKey)
  if (!item) throw new Error(`no ${ruleKey}`)
  return item
}
const addFridge = async (c: TestCompany, name = 'Walk-in', kind: 'fridge' | 'freezer' = 'fridge') => {
  const id = newId()
  await c.owner.call(complianceApi.saveEquipment, { params: { id }, body: { kind, name } })
  return id
}
const log = (c: TestCompany, body: LogInput) => c.owner.call(complianceApi.record, { body })

describe('the list of licences', () => {
  it('is made for a new branch and stays the same when made again', async () => {
    const c = await fresh({ alcoholLicensed: true }, { licenceOnFile: false })
    const first = await overview(c)
    expect(first.setUp).toBe(false)
    expect(first.readiness.ready).toBe(false)
    expect(first.items.map((i) => i.ruleKey)).toEqual(
      expect.arrayContaining(['trade_licence_dxb', 'alcohol_licence_dxb', 'civil_defence', 'pic_dxb']),
    )
    expect(first.items.every((i) => i.state === 'missing')).toBe(true)
    // Two at once, as when the event and the owner meet.
    await Promise.all([
      t.as(c, (ctx) => setUpCompliance(ctx, c.branchId)),
      t.as(c, (ctx) => setUpCompliance(ctx, c.branchId)),
    ])
    expect((await overview(c)).items).toHaveLength(first.items.length)
    expect((await c.owner.call(complianceApi.plans)).filter((p) => p.kind === 'pest')).toHaveLength(1)
  })

  it('asks for other papers as soon as the branch may serve something else', async () => {
    const c = await fresh()
    expect((await overview(c)).items.map((i) => i.ruleKey)).not.toContain('alcohol_licence_dxb')
    const branch = (await c.owner.call(identityApi.me)).branches[0]
    await c.owner.call(identityApi.updateBranch, {
      params: { id: c.branchId },
      body: { ...(branch as NonNullable<typeof branch>), alcoholLicensed: true },
    })
    await t.drainEvents()
    expect(await itemOf(c, 'alcohol_licence_dxb')).toMatchObject({ state: 'missing' })
  })

  it('follows the answers and keeps the history of what no longer applies', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { outdoor_seating: true } } })
    expect((await overview(c)).setUp).toBe(true)
    const terrace = await itemOf(c, 'outdoor_dxb')
    await c.owner.call(complianceApi.addRecord, {
      params: { id: terrace.id },
      body: { number: 'OT-1', expiresOn: '2027-08-01' },
    })
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { outdoor_seating: false } } })
    expect((await overview(c)).items.map((i) => i.ruleKey)).not.toContain('outdoor_dxb')
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { outdoor_seating: true } } })
    expect(await itemOf(c, 'outdoor_dxb')).toMatchObject({ id: terrace.id, number: 'OT-1', state: 'valid' })
  })

  it('keeps the old certificate on renewal, with fresh ticks for the next one', async () => {
    const c = await fresh()
    const { id } = await itemOf(c, 'trade_licence_dxb')
    const add = (expiresOn: string | null, number: string) =>
      c.owner.call(complianceApi.addRecord, { params: { id }, body: { number, expiresOn } })
    await expect(add(null, 'x')).rejects.toMatchObject({ code: 'expiry_needed' })
    await add('2026-12-31', 'TL-2026')
    expect(await itemOf(c, 'trade_licence_dxb')).toMatchObject({ state: 'expired', daysLeft: -1 })
    await c.owner.call(complianceApi.setStep, { params: { id }, body: { step: 'pay', done: true } })
    const before = await c.owner.call(complianceApi.item, { params: { id } })
    expect(before.steps.find((s) => s.key === 'pay')).toMatchObject({ done: true, doneByName: 'Owner' })
    t.clock.advance({ minutes: 1 })
    await add('2027-12-31', 'TL-2027')
    const after = await c.owner.call(complianceApi.item, { params: { id } })
    expect(after).toMatchObject({ state: 'valid', number: 'TL-2027' })
    expect(after.records.map((r) => r.number)).toEqual(['TL-2027', 'TL-2026'])
    expect(after.steps.every((s) => !s.done)).toBe(true)
    await expect(t.as(c, (ctx) => ctx.tx.deleteFrom('compliance.itemRecord').execute())).rejects.toThrow(
      /permission denied|append-only/,
    )
  })

  it('reminds once at each step, louder as the date comes closer', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: {} } })
    const { id } = await itemOf(c, 'civil_defence')
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { gas: true } } })
    await c.owner.call(complianceApi.addRecord, { params: { id }, body: { expiresOn: '2027-03-01' } })
    // Two months pass, longer than a sign-in lasts, so the alerts are read from the database.
    const mine = () =>
      t.as(c, (ctx) =>
        ctx.tx
          .selectFrom('platform.notification')
          .select(['severity', 'params'])
          .where('kind', 'in', ['compliance.expiring', 'compliance.expired'])
          .execute(),
      )
    const run = async (day: string) => {
      at('09:00', day)
      await t.app.worker.runDueSchedules()
    }
    await run('2027-01-02')
    await run('2027-01-03')
    expect(await mine()).toMatchObject([{ severity: 'info', params: { days: 58 } }])
    await run('2027-02-22')
    await run('2027-03-02')
    expect((await mine()).map((n) => n.severity).sort()).toEqual(['critical', 'critical', 'info'])
  })

  it('answers the owner’s home page with the most urgent first', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: {} } })
    const { id } = await itemOf(c, 'civil_defence')
    await c.owner.call(complianceApi.addRecord, { params: { id }, body: { expiresOn: '2026-12-01' } })
    const status = await t.as(c, (ctx) => complianceStatus(ctx))
    expect(status.ready).toBe(false)
    expect(status.attention[0]).toMatchObject({ severity: 'critical', state: 'expired' })
    expect(status.readiness.expired).toBe(1)
  })

  it('only lets people of the company be responsible', async () => {
    const c = await fresh()
    const rival = await fresh()
    const { id } = await itemOf(c, 'trade_licence_dxb')
    const stranger = (await rival.owner.call(identityApi.me)).user.id
    await expect(
      c.owner.call(complianceApi.updateItem, {
        params: { id },
        body: { responsibleUserId: stranger, note: '', dismissedReason: '' },
      }),
    ).rejects.toMatchObject({ code: 'unknown_person' })
  })

  it('shows every branch in one calendar, to those who may see them', async () => {
    const c = await fresh()
    const marina = await c.owner.call(identityApi.createBranch, {
      body: { name: 'Marina', emirate: 'SHJ', venueTypes: ['cafe'] },
    })
    await t.drainEvents()
    const branches = async (who: TestCompany['owner']) =>
      new Set((await who.call(complianceApi.groupCalendar)).items.map((i) => i.branchId))
    expect(await branches(c.owner)).toEqual(new Set([c.branchId, marina.id]))
    const local = await t.person(c, 'manager', { branchId: c.branchId })
    expect(await branches(local)).toEqual(new Set([c.branchId]))
  })

  it('adds a permit per person and refuses one the branch cannot have', async () => {
    const c = await fresh({ emirate: 'SHJ' })
    const addable = await c.owner.call(complianceApi.addable)
    expect(addable.map((a) => a.ruleKey)).toContain('health_card')
    const body = { ruleKey: 'health_card', holderName: 'Ravi' }
    const first = await c.owner.call(complianceApi.addItem, { body })
    expect(await c.owner.call(complianceApi.addItem, { body })).toEqual(first)
    await expect(
      c.owner.call(complianceApi.addItem, { body: { ruleKey: 'alcohol_licence_dxb' } }),
    ).rejects.toMatchObject({ code: 'rule_not_for_branch' })
  })
})

describe('food safety checks', () => {
  it('asks what was done when a reading is outside the limit, tells the manager and plans a repeat', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    at('10:00')
    const slot = (await c.owner.call(complianceApi.today)).tasks.find(
      (x) => x.equipmentId === fridge && x.status === 'due',
    )
    expect(slot?.dueAt).toBe('2027-01-01T06:00:00.000Z')
    const reading = {
      kind: 'fridge' as const,
      planId: slot?.planId,
      dueAt: slot?.dueAt,
      tempTenthC: 70,
    }
    await expect(log(c, reading)).rejects.toMatchObject({ code: 'corrective_action_needed' })
    const saved = await log(c, { ...reading, correctiveAction: 'Moved the food' })
    expect(saved).toMatchObject({ result: 'fail', problem: 'too_warm' })
    const today = await c.owner.call(complianceApi.today)
    expect(today.rechecks).toMatchObject([{ logId: saved.id, dueAt: '2027-01-01T06:30:00.000Z' }])
    const notes = await c.owner.call(identityApi.listNotifications, { query: {} })
    expect(notes.items.find((n) => n.kind === 'compliance.check_failed')).toMatchObject({
      severity: 'critical',
      params: { subject: 'Walk-in' },
    })
    await log(c, { kind: 'fridge', equipmentId: fridge, recheckOf: saved.id, tempTenthC: 30 })
    expect((await c.owner.call(complianceApi.today)).rechecks).toEqual([])
  })

  it('takes one answer per time, even from two tablets at once, and none after the time has passed', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    at('10:30')
    const slot = (await c.owner.call(complianceApi.today)).tasks.find(
      (x) => x.equipmentId === fridge && x.status === 'due',
    )
    const reading = { kind: 'fridge' as const, planId: slot?.planId, dueAt: slot?.dueAt, tempTenthC: 30 }
    const both = await Promise.allSettled([log(c, reading), log(c, reading)])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    at('16:00', '2027-01-02')
    await expect(log(c, { ...reading, dueAt: '2027-01-02T06:00:00.000Z' })).rejects.toMatchObject({
      code: 'check_missed',
    })
    const { missed } = await c.owner.call(complianceApi.records, {
      query: { from: '2027-01-01', to: '2027-01-02', kind: 'fridge' },
    })
    // The fridge was added at 09:00: 14:00, 19:00 and 23:00 on the 1st and 10:00 on the 2nd were never read.
    expect(missed.map((m) => m.dueAt)).toEqual([
      '2027-01-02T06:00:00.000Z',
      '2027-01-01T19:00:00.000Z',
      '2027-01-01T15:00:00.000Z',
      '2027-01-01T10:00:00.000Z',
    ])
  })

  it('never changes a record: a correction is a new one that shows the old', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    const first = await log(c, { kind: 'fridge', equipmentId: fridge, tempTenthC: 40 })
    const fix = { kind: 'fridge' as const, equipmentId: fridge, tempTenthC: 35, correctsId: first.id }
    await expect(log(c, fix)).rejects.toMatchObject({ code: 'correction_reason_needed' })
    t.clock.advance({ minutes: 5 })
    const second = await log(c, { ...fix, correctionReason: 'Typed the wrong number' })
    await expect(log(c, { ...fix, correctionReason: 'again' })).rejects.toMatchObject({
      code: 'already_corrected',
    })
    const { entries } = await c.owner.call(complianceApi.records, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(entries).toMatchObject([
      { id: second.id, correctsId: first.id, tempTenthC: 35, userName: 'Owner' },
      { id: first.id, correctedById: second.id, tempTenthC: 40 },
    ])
    for (const change of ['update', 'delete'] as const) {
      await expect(
        t.as(
          c,
          async (ctx): Promise<unknown> =>
            change === 'update'
              ? ctx.tx.updateTable('compliance.safetyLog').set({ tempTenthC: 10 }).execute()
              : ctx.tx.deleteFrom('compliance.safetyLog').execute(),
        ),
      ).rejects.toThrow(/permission denied|append-only/)
    }
  })

  it('stamps the server’s time, whatever the device says', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    await log(c, {
      kind: 'fridge',
      equipmentId: fridge,
      tempTenthC: 30,
      deviceName: 'Kitchen tablet',
      deviceAt: '2026-12-01T08:00:00+04:00',
    })
    const { entries } = await c.owner.call(complianceApi.records, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(entries[0]).toMatchObject({
      recordedAt: '2027-01-01T05:00:00.000Z',
      deviceAt: '2026-12-01T04:00:00.000Z',
      deviceName: 'Kitchen tablet',
    })
  })

  it('counts a time after midnight with the night it belongs to', async () => {
    const c = await fresh({ venueTypes: ['bar'] })
    const fridge = await addFridge(c, 'Bar fridge')
    at('02:10', '2027-01-02')
    const today = await c.owner.call(complianceApi.today)
    expect(today.businessDay).toBe('2027-01-01')
    const slot = today.tasks.find((x) => x.equipmentId === fridge && x.dueAt === '2027-01-01T22:00:00.000Z')
    await log(c, { kind: 'fridge', planId: slot?.planId, dueAt: slot?.dueAt, tempTenthC: 40 })
    const { entries } = await c.owner.call(complianceApi.records, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(entries[0]?.businessDay).toBe('2027-01-01')
  })

  it('lets a venue be stricter than the law and never looser', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    const save = (maxTenthC: number) =>
      c.owner.call(complianceApi.saveLimit, { body: { kind: 'fridge', maxTenthC } })
    await expect(save(80)).rejects.toMatchObject({ code: 'looser_than_law' })
    await save(40)
    await expect(log(c, { kind: 'fridge', equipmentId: fridge, tempTenthC: 45 })).rejects.toMatchObject({
      code: 'corrective_action_needed',
    })
    const plans = await c.owner.call(complianceApi.plans)
    const plan = plans.find((p) => p.equipmentName === 'Walk-in')
    const tank = plans.find((p) => p.kind === 'water_tank')
    await expect(
      c.owner.call(complianceApi.savePlan, { params: { id: plan?.id ?? '' }, body: { times: ['09:00'] } }),
    ).rejects.toMatchObject({ code: 'more_times_needed' })
    await expect(
      c.owner.call(complianceApi.savePlan, { params: { id: tank?.id ?? '' }, body: { everyDays: 365 } }),
    ).rejects.toMatchObject({ code: 'looser_than_law' })
    await expect(
      c.owner.call(complianceApi.endPlan, { params: { id: tank?.id ?? '' } }),
    ).rejects.toMatchObject({ code: 'check_required' })
  })

  it('times cooling from the start by the server’s clock', async () => {
    const c = await fresh()
    const start = await log(c, { kind: 'cooling', stage: 'start', subject: 'Lentil soup', tempTenthC: 900 })
    t.clock.advance({ hours: 2, minutes: 10 })
    const mid = { kind: 'cooling' as const, stage: 'mid' as const, followsId: start.id, tempTenthC: 180 }
    await expect(log(c, mid)).rejects.toMatchObject({ details: { problem: 'too_slow' } })
    const late = await log(c, { ...mid, correctiveAction: 'Threw it away' })
    expect(late.result).toBe('fail')
    await expect(log(c, mid)).rejects.toMatchObject({ code: 'already_recorded' })
    expect((await c.owner.call(complianceApi.today)).coolings).toEqual([])
  })

  it('is open to the kitchen, which cannot change the rules or read other branches', async () => {
    const c = await fresh()
    const fridge = await addFridge(c)
    const cook = await t.person(c, 'kitchen', { branchId: c.branchId })
    await cook.call(complianceApi.record, { body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 30 } })
    await expect(cook.call(complianceApi.overview)).rejects.toMatchObject({ status: 403 })
    await expect(
      cook.call(complianceApi.saveLimit, { body: { kind: 'fridge', maxTenthC: 30 } }),
    ).rejects.toMatchObject({ status: 403 })
    const rival = await fresh()
    await expect(
      rival.owner.call(complianceApi.record, {
        body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 30 },
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      rival.owner.call(complianceApi.equipmentDetail, { params: { id: fridge }, query: {} }),
    ).rejects.toMatchObject({ status: 404 })
    const seen = await rival.owner.call(complianceApi.records, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(seen.entries).toEqual([])
  })
})

describe('traceability and recall', () => {
  const supplierId = newId()
  const chickenOf = new Map<string, string>()
  const chicken = async (c: TestCompany) => {
    const id = chickenOf.get(c.companyId) ?? newId()
    if (chickenOf.has(c.companyId)) return id
    chickenOf.set(c.companyId, id)
    await c.owner.call(stockApi.saveIngredient, {
      params: { id },
      body: { name: 'Chicken breast', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
    })
    return id
  }
  const receive = async (c: TestCompany, receiptId: string, temperatureTenthC: number, code = 'LOT-7') => {
    const ingredientId = await chicken(c)
    await t.as(c, (ctx) =>
      ctx.emit('purchasing.goods_received', {
        receiptId,
        supplierId,
        supplierName: 'Fresh Farms',
        supplierNameAr: 'المزارع الطازجة',
        receivedOn: '2027-01-01',
        valueFils: 10_000,
        lines: [
          {
            ingredientId,
            ingredientName: 'Chicken breast',
            ingredientNameAr: 'صدر دجاج',
            qty: 5_000_000,
            batchId: null,
            batchCode: code,
            expiresOn: '2027-01-05',
            temperatureTenthC,
          },
        ],
      }),
    )
  }
  const send = (c: TestCompany, orderId: string, lineId: string, businessDay: string) =>
    t.as(c, (ctx) =>
      ctx.emit('ordering.lines_sent', {
        orderId,
        channel: 'waiter',
        guestId: null,
        tableIds: [],
        businessDay,
        lines: [{ lineId, menuItemId: null, qty: 1_000, options: [] }],
      }),
    )

  it('notes each arrival once, warns when it came too warm and traces it both ways', async () => {
    const c = await fresh()
    const receiptId = newId()
    await receive(c, receiptId, 90)
    await receive(c, receiptId, 90)
    const orderId = newId()
    const lineId = newId()
    await send(c, orderId, lineId, '2027-01-02')
    await send(c, orderId, lineId, '2027-01-02')
    await send(c, newId(), newId(), '2027-01-09')
    await t.drainEvents()
    at('09:00', '2027-01-09')
    const batches = await c.owner.call(complianceApi.batches, { query: {} })
    expect(batches).toMatchObject([{ ingredientName: 'Chicken breast', tooWarm: true, expired: true }])
    for (const search of ['صدر', 'الطازجة']) {
      expect(await c.owner.call(complianceApi.batches, { query: { search } })).toMatchObject([
        { ingredientNameAr: 'صدر دجاج', supplierNameAr: 'المزارع الطازجة' },
      ])
    }
    const detail = await c.owner.call(complianceApi.batch, { params: { id: batches[0]?.id ?? '' } })
    expect(detail).toMatchObject({ usedFrom: '2027-01-01', usedTo: '2027-01-05' })
    expect(detail.days).toMatchObject([{ businessDay: '2027-01-02', orders: 1, items: [{ qty: 1_000 }] }])
    expect(detail.orderIds).toEqual([orderId])
    const back = await c.owner.call(complianceApi.traceDay, { query: { day: '2027-01-02' } })
    expect(back.batches).toHaveLength(1)
    const notes = await c.owner.call(identityApi.listNotifications, { query: {} })
    expect(notes.items.filter((n) => n.kind === 'compliance.received_warm')).toHaveLength(1)
  })

  it('blocks the whole supplier batch, also in other branches and on the next delivery', async () => {
    const c = await fresh()
    const other = await c.owner.call(identityApi.createBranch, {
      body: { name: 'Second', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const second = { companyId: c.companyId, branchId: other.id, owner: c.owner }
    await receive(c, newId(), 30)
    await receive(second, newId(), 30)
    await t.drainEvents()
    const [batch] = await c.owner.call(complianceApi.batches, { query: {} })
    const id = batch?.id ?? ''
    const params = { id }
    await expect(
      c.owner.call(complianceApi.recallAction, { params, body: { action: 'counted', qty: 1 } }),
    ).rejects.toMatchObject({ code: 'not_blocked' })
    await c.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Supplier recall' } })
    await expect(
      c.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Supplier recall' } }),
    ).rejects.toMatchObject({ code: 'already_blocked' })
    await receive(c, newId(), 30)
    await t.drainEvents()
    const all = await c.owner.call(complianceApi.batches, { query: {} })
    expect(all.map((b) => b.blocked)).toEqual([true, true])
    await c.owner.call(complianceApi.recallAction, { params, body: { action: 'disposed', qty: 5_000_000 } })
    const detail = await c.owner.call(complianceApi.batch, { params })
    expect(detail.elsewhere).toMatchObject([{ branchId: other.id, blocked: true }])
    expect(detail.recall).toMatchObject({ reason: 'Supplier recall', actions: [{ action: 'disposed' }] })
    await c.owner.call(complianceApi.recallAction, {
      params,
      body: { action: 'released', note: 'Lab result is clear' },
    })
    expect((await c.owner.call(complianceApi.batches, { query: {} })).some((b) => b.blocked)).toBe(false)
    // One branch's manager cannot free a lot that other branches hold too.
    await c.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Again' } })
    const local = await t.person(c, 'manager', { branchId: c.branchId })
    await expect(
      local.call(complianceApi.recallAction, { params, body: { action: 'released', note: 'fine' } }),
    ).rejects.toMatchObject({ status: 403 })
    // A batch of another branch cannot be reached through this one.
    await expect(c.owner.call(complianceApi.batch, { params, branchId: other.id })).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe('incidents and inspections', () => {
  it('numbers incidents and keeps what a fact said before', async () => {
    const c = await fresh()
    const body = {
      kind: 'food_poisoning' as const,
      happenedAt: '2027-01-01T08:00:00+04:00',
      summary: 'Guest unwell after lunch',
      facts: { symptoms: 'Nausea' },
    }
    const first = await c.owner.call(complianceApi.reportIncident, { body })
    const second = await c.owner.call(complianceApi.reportIncident, { body })
    expect([first.number, second.number]).toEqual([1, 2])
    await c.owner.call(complianceApi.updateIncident, {
      params: { id: first.id },
      body: { facts: { symptoms: 'Fever' }, status: 'closed' },
    })
    const { incidents, guides } = await c.owner.call(complianceApi.incidents)
    expect(guides.map((g) => g.kind)).toContain('allergic_reaction')
    const done = incidents.find((i) => i.id === first.id)
    expect(done).toMatchObject({ status: 'closed', facts: { symptoms: 'Fever' } })
    expect(done?.notes[0]?.text).toContain('"Nausea" → "Fever"')
  })

  it('follows violations until they are closed, and opens everything an inspector asks for', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.addVisit, {
      body: {
        visitedOn: '2027-01-01',
        authority: 'Dubai Municipality',
        result: 'conditions',
        grade: 'B',
        violations: [
          { text: 'Grease trap full', severity: 'major', deadline: '2027-01-03', fineFils: 50_000 },
        ],
      },
    })
    at('09:00', '2027-01-04')
    expect((await overview(c)).readiness.overdueViolations).toBe(1)
    const [visit] = await c.owner.call(complianceApi.visits)
    const violation = visit?.violations[0]
    expect(violation).toMatchObject({ overdue: true, fineFils: 50_000 })
    const close = () =>
      c.owner.call(complianceApi.closeViolation, {
        params: { id: violation?.id ?? '' },
        body: { note: 'Cleaned by the contractor' },
      })
    await close()
    await expect(close()).rejects.toMatchObject({ code: 'already_closed' })
    expect((await overview(c)).readiness.overdueViolations).toBe(0)

    const pack = await c.owner.call(complianceApi.inspection, {
      query: { from: '2027-01-01', to: '2027-01-04' },
    })
    expect(pack.items.length).toBeGreaterThan(10)
    expect(pack.visits[0]?.violations[0]?.status).toBe('closed')
    expect(pack.records.missed.length).toBeGreaterThan(0)
  })
})

describe('alcohol, shisha and events', () => {
  const may = (c: TestCompany, kind: 'alcohol' | 'shisha', time: string, channel?: Channel) =>
    t.as(c, (ctx) => mayServe(ctx, { kind, at: new Date(`${time}+04:00`), channel }))

  it('never allows them in Sharjah or without a licence', async () => {
    const shj = await fresh({ emirate: 'SHJ' })
    expect(await may(shj, 'shisha', '2027-01-01T20:00:00')).toMatchObject({ reason: 'emirate_ban' })
    const dry = await fresh()
    expect(await may(dry, 'alcohol', '2027-01-01T20:00:00')).toMatchObject({ reason: 'not_licensed' })
  })

  it('sells no alcohol without the licence on file, and asks before guests order it themselves', async () => {
    const c = await fresh({ venueTypes: ['bar'], alcoholLicensed: true }, { licenceOnFile: false })
    const at_ = '2027-01-01T20:00:00'
    expect(await may(c, 'alcohol', at_)).toMatchObject({ allowed: false, reason: 'licence_missing' })
    await t.recordAlcoholLicence(c)
    expect(await may(c, 'alcohol', at_)).toMatchObject({ allowed: true })
    for (const channel of ['table_qr', 'kiosk'] as const) {
      expect(await may(c, 'alcohol', at_, channel)).toMatchObject({ reason: 'not_self_order' })
    }
    for (const channel of ['phone', 'web', 'takeaway', 'own_delivery', 'aggregator'] as const) {
      expect(await may(c, 'alcohol', at_, channel)).toMatchObject({ reason: 'not_in_delivery' })
    }
    await c.owner.call(complianceApi.saveServing, {
      body: { alcoholSelfOrder: 'allow', alcoholPickup: 'allow' },
    })
    expect(await may(c, 'alcohol', at_, 'table_qr')).toMatchObject({ allowed: true })
    // Never for delivery, whatever was answered.
    expect(await may(c, 'alcohol', at_, 'own_delivery')).toMatchObject({ reason: 'not_in_delivery' })
  })

  it('keeps to the licence: its hours past midnight, dry days and its expiry date', async () => {
    const c = await fresh({ venueTypes: ['bar'], alcoholLicensed: true }, { licenceOnFile: false })
    await t.recordAlcoholLicence(c, '2027-01-10')
    expect(await may(c, 'alcohol', '2027-01-01T11:00:00')).toEqual({
      allowed: true,
      reason: null,
      minAge: 21,
    })
    await c.owner.call(complianceApi.saveServing, {
      body: { alcoholFrom: '18:00', alcoholTo: '03:00', dryDays: ['2027-01-05'] },
    })
    const at_ = async (time: string) => (await may(c, 'alcohol', time)).reason
    expect(await at_('2027-01-02T02:59:00')).toBeNull()
    expect(await at_('2027-01-02T03:00:00')).toBe('outside_hours')
    expect(await at_('2027-01-06T01:00:00')).toBe('dry_day')
    expect(await may(c, 'alcohol', '2027-01-01T20:00:00', 'own_delivery')).toMatchObject({
      reason: 'not_in_delivery',
    })
    expect(await at_('2027-01-10T20:00:00')).toBeNull()
    expect(await at_('2027-01-11T20:00:00')).toBe('licence_expired')
  })

  it('closes a shisha café at midnight unless specially licensed', async () => {
    const c = await fresh({ venueTypes: ['shisha'], shishaLicensed: true })
    expect((await may(c, 'shisha', '2027-01-01T23:59:00')).allowed).toBe(true)
    expect(await may(c, 'shisha', '2027-01-02T00:30:00')).toMatchObject({
      reason: 'outside_hours',
      minAge: 18,
    })
    await c.owner.call(complianceApi.saveServing, { body: { shishaSpecialHours: true } })
    expect((await may(c, 'shisha', '2027-01-02T00:30:00')).allowed).toBe(true)
  })

  it('logs ID checks with fixed reasons', async () => {
    const c = await fresh({ venueTypes: ['bar'], alcoholLicensed: true })
    const waiter = await t.person(c, 'waiter', { branchId: c.branchId })
    await expect(
      waiter.call(complianceApi.addIdCheck, {
        body: { kind: 'alcohol', outcome: 'refused', document: 'none' },
      }),
    ).rejects.toMatchObject({ status: 422 })
    await waiter.call(complianceApi.addIdCheck, {
      body: { kind: 'alcohol', outcome: 'refused', document: 'none', reason: 'no_id' },
    })
    const { checks } = await c.owner.call(complianceApi.serving)
    expect(checks).toMatchObject([{ outcome: 'refused', reason: 'no_id' }])
  })

  it('says which permits an event still needs', async () => {
    const c = await fresh({ venueTypes: ['lounge'] })
    const before = await t.as(c, (ctx) => eventReadiness(ctx, { date: '2027-03-01', name: 'DJ Noor' }))
    expect(before.ok).toBe(false)
    expect(before.needed.map((n) => n.ruleKey)).toEqual([
      'trade_licence_dxb',
      'entertainment_dxb',
      'event_permit_dxb',
    ])
    const give = (id: string) =>
      c.owner.call(complianceApi.addRecord, { params: { id }, body: { expiresOn: '2027-03-01' } })
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { entertainment: true } } })
    await give((await itemOf(c, 'trade_licence_dxb')).id)
    await give((await itemOf(c, 'entertainment_dxb')).id)
    const event = await c.owner.call(complianceApi.addItem, {
      body: { ruleKey: 'event_permit_dxb', holderName: 'DJ Noor' },
    })
    await give(event.id)
    const after = await t.as(c, (ctx) => eventReadiness(ctx, { date: '2027-03-01', name: 'dj noor' }))
    expect(after.ok).toBe(true)
  })
})

describe('private files', () => {
  it('opens a health card, a doctor’s note or a signature only for those it concerns', async () => {
    const c = await fresh()
    const upload = async () =>
      (
        await t.as(c, (ctx) =>
          saveFile(ctx, {
            data: Buffer.from('scan'),
            mime: 'application/pdf',
            origin: 'document',
            isPublic: false,
          }),
        )
      ).id
    const open = async (who: TestCompany['owner'], id: string) =>
      (
        await t.app.http.inject({
          url: `/api/files/${id}`,
          headers: { authorization: `Bearer ${who.token}` },
        })
      ).statusCode
    const cook = await t.person(c, 'kitchen')
    const manager = await t.person(c, 'manager')

    const card = await upload()
    const { id: item } = await c.owner.call(complianceApi.addItem, {
      body: { ruleKey: 'health_card', holderName: 'Ravi' },
    })
    await c.owner.call(complianceApi.addRecord, {
      params: { id: item },
      body: { expiresOn: '2027-12-01', fileIds: [card] },
    })

    const note = await upload()
    const { id: incident } = await c.owner.call(complianceApi.reportIncident, {
      body: { kind: 'injury', happenedAt: '2027-01-01T04:00:00.000Z', summary: 'Burn' },
    })
    await c.owner.call(complianceApi.updateIncident, { params: { id: incident }, body: { fileIds: [note] } })

    const signature = await upload()
    const fridge = await addFridge(c)
    await cook.call(complianceApi.record, {
      body: { kind: 'fridge', equipmentId: fridge, tempTenthC: 30, signatureId: signature },
    })

    for (const id of [card, note, signature]) {
      expect(await open(cook, id)).toBe(404)
      expect(await open(manager, id)).toBe(200)
    }

    // The branch's own licence stays open to all, and reaches a venue server for the inspector.
    const licence = await upload()
    const { id: trade } = await itemOf(c, 'trade_licence_dxb')
    await c.owner.call(complianceApi.addRecord, {
      params: { id: trade },
      body: { expiresOn: '2027-12-01', fileIds: [licence] },
    })
    expect(await open(cook, licence)).toBe(200)
  })
})
