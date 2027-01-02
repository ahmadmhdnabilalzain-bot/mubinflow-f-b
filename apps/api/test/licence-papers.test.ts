import { complianceApi, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { requirement } from '@mubinflow/uae-rules'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { complianceStatus } from '../src/modules/compliance/index.ts'
import { createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** What the law asks of the papers a venue keeps, and the warnings on them. */

let t: TestApp
beforeAll(async () => {
  t = await createTestApp()
})
afterAll(() => t.close())

async function venue(branch: Record<string, unknown> = {}) {
  t.clock.set('2027-03-01T08:00:00Z')
  const company = await t.company(branch)
  await t.drainEvents()
  return company
}

const overview = (c: TestCompany) => c.owner.call(complianceApi.overview)

async function line(c: TestCompany, ruleKey: string, holderName = '') {
  const item = (await overview(c)).items.find((i) => i.ruleKey === ruleKey && i.holderName === holderName)
  if (!item) throw new Error(`no ${ruleKey} ${holderName}`)
  return item
}

const add = async (c: TestCompany, ruleKey: string, holderName: string) =>
  (await c.owner.call(complianceApi.addItem, { body: { ruleKey, holderName } })).id

const record = (c: TestCompany, id: string, body: Record<string, unknown>) =>
  c.owner.call(complianceApi.addRecord, { params: { id }, body })

async function hire(c: TestCompany, name: string, job: string) {
  const id = newId()
  await c.owner.call(peopleApi.saveStaff, {
    params: { id },
    body: {
      name,
      job,
      homeBranchId: c.branchId,
      branchIds: [c.branchId],
      startDate: '2026-01-01',
    } as StaffInput,
  })
  return id
}

describe('the inspection grade', () => {
  it('warns in Dubai when the last grade is below C, until a better one is recorded', async () => {
    const c = await venue()
    const visit = (visitedOn: string, grade: string) =>
      c.owner.call(complianceApi.addVisit, {
        body: { visitedOn, authority: 'Dubai Municipality', result: 'conditions', grade },
      })
    await visit('2027-01-10', 'B')
    expect((await overview(c)).lowGrade).toBeNull()
    await visit('2027-02-10', 'D')
    expect((await overview(c)).lowGrade).toBe('D')
    expect((await t.as(c, (ctx) => complianceStatus(ctx))).attention).toContainEqual(
      expect.objectContaining({ kind: 'grade', severity: 'critical' }),
    )
    await visit('2027-02-20', 'A')
    expect((await overview(c)).lowGrade).toBeNull()
  })
})

describe('fire alarm equipment', () => {
  it('is due for replacement 5 years after the day it was fitted', async () => {
    const c = await venue()
    const equipment = await line(c, 'fire_alarm_replacement')
    await record(c, equipment.id, { issuedOn: '2022-05-01' })
    expect(await line(c, 'fire_alarm_replacement')).toMatchObject({
      expiresOn: '2027-05-01',
      state: 'due_soon',
    })
    expect((await c.owner.call(complianceApi.item, { params: { id: equipment.id } })).countsFromIssue).toBe(
      true,
    )
  })
})

describe('contracts', () => {
  it('carry the approved firm, and say so when none is named', async () => {
    const c = await venue()
    for (const key of [
      'pest_contract',
      'waste_contract',
      'oil_contract',
      'grease_contract',
      'water_tank_certificate',
    ]) {
      const item = await line(c, key)
      await record(c, item.id, { expiresOn: '2028-01-01' })
      expect((await line(c, key)).warnings).toEqual(['firm_missing'])
      t.clock.advance({ minutes: 1 })
      await record(c, item.id, { expiresOn: '2028-01-01', firm: 'Clean Co' })
      expect(await line(c, key)).toMatchObject({ firm: 'Clean Co', warnings: [] })
    }
  })
})

describe('the food safety refresher', () => {
  it('is warned a year after the course, well before the three years run out', async () => {
    const c = await venue()
    const id = await add(c, 'basic_training_dxb', 'Ravi')
    await record(c, id, { issuedOn: '2026-04-01', expiresOn: '2029-04-01' })
    expect((await line(c, 'basic_training_dxb', 'Ravi')).warnings).toEqual([])
    t.clock.advance({ minutes: 1 })
    await record(c, id, { issuedOn: '2026-03-01', expiresOn: '2029-03-01' })
    expect((await line(c, 'basic_training_dxb', 'Ravi')).warnings).toEqual(['refresher_due'])
  })
})

describe('health insurance', () => {
  it('has to cover the whole work permit, on the list and in the staff files', async () => {
    const c = await venue()
    const permit = await add(c, 'work_permit', 'Ravi')
    await record(c, permit, { expiresOn: '2029-01-01' })
    expect((await line(c, 'work_permit', 'Ravi')).warnings).toEqual(['insurance_short'])
    const cover = await add(c, 'health_insurance', 'Ravi')
    await record(c, cover, { expiresOn: '2028-01-01' })
    expect((await line(c, 'work_permit', 'Ravi')).warnings).toEqual(['insurance_short'])
    t.clock.advance({ minutes: 1 })
    await record(c, cover, { expiresOn: '2029-01-01' })
    expect((await line(c, 'work_permit', 'Ravi')).warnings).toEqual([])

    const huda = await hire(c, 'Huda', 'waiter')
    const paper = (kind: string, expiresOn: string) =>
      c.owner.call(peopleApi.saveDocument, {
        params: { id: newId() },
        body: { staffId: huda, kind: kind as never, expiresOn },
      })
    await paper('labour_card', '2029-01-01')
    await paper('health_insurance', '2027-12-31')
    expect((await overview(c)).uncovered).toEqual([
      { name: 'Huda', permitUntil: '2029-01-01', insuredUntil: '2027-12-31' },
    ])
    await paper('health_insurance', '2029-01-01')
    expect((await overview(c)).uncovered).toEqual([])
  })
})

describe('Sharjah', () => {
  it('asks for the extended hours permit only where the venue stays open long', async () => {
    const c = await venue({ emirate: 'SHJ' })
    const has = async () => (await overview(c)).items.some((i) => i.ruleKey === 'extended_hours_shj')
    expect((await overview(c)).questions.map((q) => q.key)).toContain('extended_hours')
    expect(await has()).toBe(false)
    await c.owner.call(complianceApi.saveAnswers, { body: { answers: { extended_hours: true } } })
    expect(await has()).toBe(true)
  })

  it('holds the managers line only while two managers have training in date', async () => {
    const c = await venue({ emirate: 'SHJ' })
    const train = async (staffIds: string[]) => {
      await c.owner.call(peopleApi.recordTraining, {
        body: { course: 'good_hygiene', completedOn: '2027-02-01', expiresOn: '2028-02-01', staffIds },
      })
      await t.drainEvents()
    }
    const first = await hire(c, 'Amal', 'manager')
    const cook = await hire(c, 'Ravi', 'cook')
    await train([first, cook])
    expect(await line(c, 'ghp_managers_shj')).toMatchObject({ state: 'missing' })
    t.clock.advance({ minutes: 5 })
    await train([await hire(c, 'Omar', 'manager')])
    expect(await line(c, 'ghp_managers_shj')).toMatchObject({ state: 'valid', expiresOn: '2028-02-01' })
  })
})

describe('the Dubai camera note', () => {
  it('names the picture rate, reception and where alcohol is served and stored', () => {
    const note = requirement('cctv_dxb')?.note?.en ?? ''
    for (const words of ['31 days', '10 pictures a second', 'reception', 'alcohol', 'store']) {
      expect(note).toContain(words)
    }
  })
})

describe('the person in charge of food safety', () => {
  const shift = (c: TestCompany, staffId: string, from: string, to: string) =>
    c.owner.call(peopleApi.saveShift, {
      params: { id: newId() },
      body: { day: '2027-03-02', job: 'cook', staffId, from, to, breakMinutes: 0 },
    })
  const day = async (c: TestCompany) =>
    (await c.owner.call(peopleApi.rotaWeek, { query: { week: '2027-03-02' } })).days.find(
      (d) => d.date === '2027-03-02',
    )
  const certify = (c: TestCompany, staffIds: string[]) =>
    c.owner.call(peopleApi.recordTraining, {
      body: { course: 'person_in_charge', completedOn: '2027-02-01', expiresOn: '2030-02-01', staffIds },
    })

  it('is warned on the rota for any part of a day without one, in Dubai and Ras Al Khaimah', async () => {
    for (const emirate of ['DXB', 'RAK']) {
      const c = await venue({ emirate })
      const amal = await hire(c, 'Amal', 'cook')
      const omar = await hire(c, 'Omar', 'cook')
      await shift(c, omar, '10:00', '18:00')
      // Nobody certified at all is warned too.
      expect((await day(c))?.noPersonInCharge).toBe(true)
      await certify(c, [amal])
      await shift(c, amal, '10:00', '15:00')
      expect((await day(c))?.noPersonInCharge).toBe(true)
      await shift(c, amal, '15:00', '18:00')
      expect((await day(c))?.noPersonInCharge).toBe(false)
    }
  })

  it('gives Dubai 30 days to name and 45 to certify a replacement', async () => {
    const c = await venue()
    const amal = await hire(c, 'Amal', 'cook')
    const omar = await hire(c, 'Omar', 'cook')
    await certify(c, [amal])
    await c.owner.call(peopleApi.addPay, {
      params: { id: amal },
      body: { fromDate: '2026-01-01', basicFils: 300_000 },
    })
    await c.owner.call(peopleApi.endEmployment, {
      params: { id: amal },
      body: { lastDay: '2027-02-28', reason: 'resigned' },
    })
    await shift(c, omar, '10:00', '18:00')
    expect(await day(c)).toMatchObject({
      noPersonInCharge: true,
      inChargeGrace: { replaceBy: '2027-03-30', certifyBy: '2027-04-14' },
    })
  })
})
