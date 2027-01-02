import { complianceApi, type LogInput, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { setUpCompliance } from './index.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function fresh(branch: Parameters<TestApp['company']>[0] = {}) {
  t.clock.set('2027-01-01T11:00:00+04:00')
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
const records = async (c: TestCompany) =>
  (await c.owner.call(complianceApi.records, { query: { from: '2027-01-01', to: '2027-01-01' } })).entries

describe('food sent out for delivery', () => {
  it('is judged hot or cold as it leaves, and needs an action when outside', async () => {
    const c = await fresh()
    const rice = { kind: 'dispatch', subject: 'Biryani', tempTenthC: 550 } as const
    await expect(log(c, rice)).rejects.toMatchObject({ code: 'storage_needed' })
    await expect(log(c, { ...rice, storage: 'hot' })).rejects.toMatchObject({
      code: 'corrective_action_needed',
    })
    expect(await log(c, { ...rice, storage: 'hot', tempTenthC: 650 })).toMatchObject({ result: 'ok' })
    await expect(
      log(c, { kind: 'dispatch', subject: 'Salad', storage: 'chilled', tempTenthC: 90 }),
    ).rejects.toMatchObject({ code: 'corrective_action_needed' })
  })
})

describe('delivery checks a day', () => {
  it('are counted against four in Dubai, and not asked for elsewhere', async () => {
    const dubai = await fresh()
    expect((await today(dubai)).receiving).toEqual({ done: 0, expected: 4 })
    await log(dubai, { kind: 'delivery', storage: 'chilled', tempTenthC: 30, subject: 'Milk' })
    expect((await today(dubai)).receiving).toEqual({ done: 1, expected: 4 })
    expect((await today(await fresh({ emirate: 'AUH' }))).receiving).toBeNull()
  })
})

describe('where a check was made', () => {
  const position = { lat: 25.2048, lng: 55.2708, accuracyM: 20 }
  const milk = { kind: 'delivery', storage: 'chilled', tempTenthC: 30, subject: 'Milk', position } as const

  it('is kept only while the branch asks for it', async () => {
    const c = await fresh()
    await log(c, milk)
    await c.owner.call(complianceApi.savePositionRule, { body: { record: true } })
    expect((await today(c)).recordPosition).toBe(true)
    t.clock.advance({ minutes: 1 })
    await log(c, milk)
    expect((await records(c)).map((e) => e.position).sort()).toEqual([null, position].sort())
  })
})

describe('the HACCP plan', () => {
  it('starts from the common steps and is signed off only when every hazard is analysed', async () => {
    const c = await fresh({ emirate: 'AUH' })
    const sign = () => c.owner.call(complianceApi.reviewHaccp, { body: {} })
    await expect(sign()).rejects.toMatchObject({ code: 'haccp_empty' })
    await c.owner.call(complianceApi.startHaccp, { body: { language: 'en' } })
    const plan = () => c.owner.call(complianceApi.haccp)
    const started = await plan()
    // The limits come from the law of the emirate, and nothing is judged for the owner.
    expect(started.steps.find((s) => s.step === 'Hot holding')?.criticalLimit).toContain('63°C')
    expect(started.unfinished).toHaveLength(started.steps.length)
    await expect(sign()).rejects.toMatchObject({ code: 'haccp_unfinished' })
    for (const { id, ...step } of started.steps) {
      await c.owner.call(complianceApi.saveHaccpStep, {
        params: { id },
        body: { ...step, likelihood: 2, severity: 3 },
      })
    }
    await sign()
    expect(await plan()).toMatchObject({ unfinished: [], changed: false })
    // A critical point without its limit is not analysed, and a change asks for a new signature.
    const cooking = (await plan()).steps.find((s) => s.step === 'Cooking')
    const { id, ...step } = cooking as NonNullable<typeof cooking>
    await c.owner.call(complianceApi.saveHaccpStep, { params: { id }, body: { ...step, criticalLimit: '' } })
    expect(await plan()).toMatchObject({ unfinished: [id], changed: true })
    const waiter = await t.person(c, 'waiter')
    await expect(
      waiter.call(complianceApi.saveHaccpStep, { params: { id }, body: step }),
    ).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('contractors and illness', () => {
  it('keeps who came, and seals who was ill and with what', async () => {
    const c = await fresh()
    await c.owner.call(complianceApi.addContractorVisit, {
      body: { kind: 'pest', contractor: 'Gulf Pest', visitedOn: '2027-01-01', fileIds: [] },
    })
    expect(await c.owner.call(complianceApi.contractorVisits)).toMatchObject([{ contractor: 'Gulf Pest' }])
    await c.owner.call(complianceApi.addIllness, {
      body: { person: 'Ravi', symptoms: 'Vomiting', reportedOn: '2027-01-01', action: 'excluded' },
    })
    const stored = await t.as(c, (ctx) => ctx.tx.selectFrom('compliance.illness').selectAll().execute())
    expect(JSON.stringify(stored)).not.toMatch(/Ravi|Vomiting/)
    const [report] = await c.owner.call(complianceApi.illnesses)
    expect(report).toMatchObject({ person: 'Ravi', symptoms: 'Vomiting', returned: null })
    const back = { params: { id: report?.id ?? '' }, body: { returnedOn: '2027-01-01', fileIds: [] } }
    await c.owner.call(complianceApi.returnFromIllness, back)
    await expect(c.owner.call(complianceApi.returnFromIllness, back)).rejects.toMatchObject({
      code: 'already_recorded',
    })
    const cook = await t.person(c, 'kitchen')
    await expect(cook.call(complianceApi.illnesses)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('kitchen cameras', () => {
  it('warn the manager at the third flag of a day, or at the figure the branch chose', async () => {
    const c = await fresh()
    const flag = (what: string) =>
      c.owner.call(complianceApi.addCameraFlag, {
        body: { flaggedAt: t.clock.now().toISOString(), what, correctiveAction: 'Told the cook' },
      })
    const warned = () => notices(c, 'compliance.camera_flags')
    await flag('No hair cover')
    await flag('No gloves')
    expect(await warned()).toHaveLength(0)
    await flag('Floor wet')
    expect(await warned()).toHaveLength(1)
    expect(await c.owner.call(complianceApi.cameraFlags)).toMatchObject({ warnAt: 3, today: 3 })
    const other = await fresh()
    await other.owner.call(complianceApi.saveCameraWarnAt, { body: { warnAt: 1 } })
    await other.owner.call(complianceApi.addCameraFlag, {
      body: { flaggedAt: t.clock.now().toISOString(), what: 'No apron', correctiveAction: 'Fixed' },
    })
    expect(await notices(other, 'compliance.camera_flags')).toHaveLength(1)
  })
})

describe('the rating on display', () => {
  it('is the newest awarded, with the address its code opens', async () => {
    const c = await fresh({ emirate: 'AUH' })
    const save = (level: number, awardedOn: string) =>
      c.owner.call(complianceApi.saveRating, {
        body: { level, awardedOn, link: 'https://example.ae/rating' },
      })
    await save(3, '2026-06-01')
    await save(2, '2025-06-01')
    expect((await c.owner.call(complianceApi.rating)).rating).toMatchObject({
      level: 3,
      link: 'https://example.ae/rating',
    })
    await expect(save(5, '2026-07-01')).rejects.toMatchObject({ code: 'invalid_input' })
  })
})

describe('blocked food and the authority', () => {
  it('is reminded until somebody records that the authority was told', async () => {
    const c = await fresh()
    const ingredientId = crypto.randomUUID()
    await c.owner.call(stockApi.saveIngredient, {
      params: { id: ingredientId },
      body: { name: 'Chicken', category: 'poultry', baseUnit: 'g', storage: 'chilled' },
    })
    await t.as(c, (ctx) =>
      ctx.emit('purchasing.goods_received', {
        receiptId: crypto.randomUUID(),
        supplierId: '0190b6a0-0000-7000-8000-000000000001',
        supplierName: 'Fresh Farms',
        receivedOn: '2027-01-01',
        valueFils: 10_000,
        lines: [
          {
            ingredientId,
            ingredientName: 'Chicken',
            batchId: null,
            batchCode: 'LOT-7',
            qty: 5_000_000,
            expiresOn: '2027-01-05',
            temperatureTenthC: 30,
            storage: 'chilled',
          },
        ],
      }),
    )
    await t.drainEvents()
    const [batch] = await c.owner.call(complianceApi.batches, { query: {} })
    const params = { id: batch?.id ?? '' }
    expect((await c.owner.call(complianceApi.batch, { params })).authority?.en).toBe('Dubai Municipality')
    await c.owner.call(complianceApi.blockBatch, { params, body: { reason: 'Smells wrong' } })
    t.clock.set('2027-01-02T08:05:00+04:00')
    await t.app.worker.runDueSchedules()
    expect(await notices(c, 'compliance.recall_tell_authority')).toMatchObject([
      { params: { authority: 'Dubai Municipality' } },
    ])
    await c.owner.call(complianceApi.recallAction, { params, body: { action: 'authority_told' } })
    await t.as(c, (ctx) => ctx.tx.deleteFrom('platform.notification').execute())
    t.clock.set('2027-01-03T08:05:00+04:00')
    await t.app.worker.runDueSchedules()
    expect(await notices(c, 'compliance.recall_tell_authority')).toHaveLength(0)
  })
})
