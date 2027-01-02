import { complianceApi, type LogInput, stockApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { deliveryLimits, receivingRange } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { setUpCompliance } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

const at = (time: string, day = '2027-01-01') =>
  t.clock.set(new Date(`${day}T${time}:00+04:00`).toISOString())

async function fresh(branch: Parameters<TestApp['company']>[0] = {}) {
  at('09:00')
  const company = await t.company(branch)
  await t.drainEvents()
  await t.as(company, (ctx) => setUpCompliance(ctx, company.branchId))
  return company
}
const log = (c: TestCompany, body: LogInput) => c.owner.call(complianceApi.record, { body })
const today = (c: TestCompany) => c.owner.call(complianceApi.today)
const notices = (c: TestCompany, kind: string) =>
  t.as(c, (ctx) =>
    ctx.tx.selectFrom('platform.notification').select(['kind', 'params']).where('kind', '=', kind).execute(),
  )

describe('chilled goods in Sharjah', () => {
  it('have a lower bound of -3 C, and nowhere else', () => {
    expect(receivingRange('chilled', '2027-01-01', 'SHJ')).toEqual({ maxTenthC: 50, minTenthC: -30 })
    expect(receivingRange('chilled', '2027-01-01', 'DXB')).toEqual({ maxTenthC: 50 })
    expect(deliveryLimits('chilled', 'SHJ')).toEqual({ maxTenthC: 50, minTenthC: -30 })
    expect(deliveryLimits('chilled', 'AUH')).toEqual({ maxTenthC: 50 })
  })

  it('are judged against it in a delivery check', async () => {
    const shj = await fresh({ emirate: 'SHJ' })
    const dxb = await fresh()
    const cold = { kind: 'delivery', storage: 'chilled', tempTenthC: -50, subject: 'Milk' } as const
    await expect(log(shj, cold)).rejects.toMatchObject({ code: 'corrective_action_needed' })
    expect(await log(dxb, cold)).toMatchObject({ result: 'ok' })
  })
})

describe('food out of temperature', () => {
  it('is thrown away after 2 hours when hot and 4 hours when cold', async () => {
    const c = await fresh()
    await expect(log(c, { kind: 'holding', subject: 'Rice' })).rejects.toMatchObject({
      code: 'storage_needed',
    })
    const rice = await log(c, { kind: 'holding', subject: 'Rice', storage: 'hot' })
    const salad = await log(c, { kind: 'holding', subject: 'Salad', storage: 'chilled' })
    expect((await today(c)).timers).toMatchObject([
      { food: 'Rice', discardBy: '2027-01-01T07:00:00.000Z' },
      { food: 'Salad', discardBy: '2027-01-01T09:00:00.000Z' },
    ])
    at('11:01')
    await t.app.worker.runDueSchedules()
    expect(await notices(c, 'compliance.food_overdue')).toMatchObject([{ params: { food: 'Rice' } }])
    // Serving it now needs an explanation. Cold food still has time.
    await expect(log(c, { kind: 'holding', followsId: rice.id, passed: true })).rejects.toMatchObject({
      code: 'corrective_action_needed',
    })
    expect(await log(c, { kind: 'holding', followsId: rice.id, passed: false })).toMatchObject({
      result: 'ok',
    })
    expect(await log(c, { kind: 'holding', followsId: salad.id, passed: true })).toMatchObject({
      result: 'ok',
    })
    expect((await today(c)).timers).toEqual([])
  })

  it('thaws for 72 hours unless the venue confirms another figure', async () => {
    const c = await fresh()
    await expect(log(c, { kind: 'thawing', subject: 'Lamb' })).rejects.toMatchObject({
      code: 'method_needed',
    })
    expect(await c.owner.call(complianceApi.thawRule)).toMatchObject({
      cookWithinHours: 72,
      confirmed: false,
      confidence: 'unclear',
    })
    await c.owner.call(complianceApi.saveThawRule, { body: { cookWithinHours: 24 } })
    await log(c, { kind: 'thawing', subject: 'Lamb', method: 'fridge' })
    expect((await today(c)).timers).toMatchObject([
      { kind: 'thawing', discardBy: '2027-01-02T05:00:00.000Z' },
    ])
  })
})

describe('reheated food', () => {
  it('is never cooled again, unless it is a new batch', async () => {
    const c = await fresh()
    await log(c, { kind: 'reheating', subject: 'Lentil soup', tempTenthC: 800, minutes: 20 })
    const cool = { kind: 'cooling', stage: 'start', subject: 'lentil soup ', tempTenthC: 750 } as const
    await expect(log(c, cool)).rejects.toMatchObject({ code: 'never_recool' })
    expect(await log(c, { ...cool, freshBatch: true })).toMatchObject({ result: 'ok' })
    expect(await log(c, { ...cool, subject: 'Rice' })).toMatchObject({ result: 'ok' })
  })
})

describe('chilled prepared food', () => {
  it('cannot be made without a use-by date', async () => {
    const c = await fresh()
    const item = async (name: string, kind: 'bought' | 'prepared') => {
      const id = newId()
      await c.owner.call(stockApi.saveIngredient, {
        params: { id },
        body: { name, category: 'dry', baseUnit: 'g', storage: 'chilled', kind, stocked: true },
      })
      return id
    }
    const chickpeas = await item('Chickpeas', 'bought')
    const hummus = await item('Hummus', 'prepared')
    await c.owner.call(stockApi.saveRecipe, {
      params: { kind: 'prep', id: hummus },
      body: { outputQty: 1_000_000, lines: [{ ingredientId: chickpeas, qty: 500_000 }] },
    } as never)
    const make = (extra: { expiresOn?: string }) =>
      c.owner.call(stockApi.produce, { body: { ingredientId: hummus, plannedQty: 1_000_000, ...extra } })
    await expect(make({})).rejects.toMatchObject({ code: 'chilled_expiry_needed' })
    expect(await make({ expiresOn: '2027-01-03' })).toEqual({ ok: true })
  })
})

describe('used cooking oil and water tanks', () => {
  it('does not open a collection paper to whoever has its address', async () => {
    const c = await fresh()
    const file = await t.as(c, async (ctx) => {
      const id = ctx.newId()
      await ctx.services.files.write(id, Buffer.from('a manifest'))
      await ctx.tx
        .insertInto('platform.file')
        .values({
          id,
          companyId: ctx.companyId,
          mime: 'application/pdf',
          size: 10,
          origin: 'document',
          isPublic: false,
          permission: null,
        })
        .execute()
      return id
    })
    await c.owner.call(complianceApi.addOilCollection, {
      body: {
        collectedOn: '2027-01-01',
        litresMilli: 1_000,
        manifestNo: 'M-1',
        collector: 'Green Oil LLC',
        fileIds: [file],
      },
    })
    const row = await t.as(c, (ctx) =>
      ctx.tx
        .selectFrom('platform.file')
        .select('permission')
        .where('id', '=', file)
        .executeTakeFirstOrThrow(),
    )
    expect(row.permission).toBe('compliance.view')
  })

  it('keeps each collection for the inspector, and asks for a monthly tank inspection', async () => {
    const c = await fresh()
    const collect = (collectedOn: string) =>
      c.owner.call(complianceApi.addOilCollection, {
        body: { collectedOn, litresMilli: 45_000, manifestNo: 'M-77', collector: 'Green Oil LLC' },
      })
    await expect(collect('2027-01-02')).rejects.toMatchObject({ code: 'date_ahead' })
    await collect('2027-01-01')
    const pack = await c.owner.call(complianceApi.inspection, {
      query: { from: '2027-01-01', to: '2027-01-01' },
    })
    expect(pack.oilCollections).toMatchObject([{ litresMilli: 45_000, manifestNo: 'M-77' }])
    const plans = await c.owner.call(complianceApi.plans)
    expect(plans.find((p) => p.kind === 'water_tank_inspection')).toMatchObject({ everyDays: 30 })
  })
})
