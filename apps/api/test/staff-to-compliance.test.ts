import { complianceApi, identityApi, peopleApi, type StaffInput } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { Client, createTestApp, type TestApp, type TestCompany } from './harness.ts'

/** A certificate typed once in the staff file, followed to the branch's inspection list and back out again. */

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp()
  t.clock.set('2027-03-01T08:00:00Z')
  company = await t.company()
  await t.drainEvents()
})
afterAll(() => t.close())

const items = async (ruleKey: string) =>
  (await company.owner.call(complianceApi.overview)).items.filter((i) => i.ruleKey === ruleKey)

async function hire(name: string) {
  const id = newId()
  await company.owner.call(peopleApi.saveStaff, {
    params: { id },
    body: {
      name,
      job: 'cook',
      homeBranchId: company.branchId,
      branchIds: [company.branchId],
      startDate: '2026-01-01',
    } as StaffInput,
  })
  return id
}

it('puts health cards and training on the branch list without typing them again', async () => {
  const ravi = await hire('Ravi')
  const huda = await hire('Huda')
  const card = newId()
  const saveCard = (expiresOn: string) =>
    company.owner.call(peopleApi.saveDocument, {
      params: { id: card },
      body: { staffId: ravi, kind: 'health_card', number: 'HC-1', expiresOn },
    })
  await saveCard('2027-09-01')
  await company.owner.call(peopleApi.recordTraining, {
    body: {
      course: 'person_in_charge',
      provider: 'Food Safety Institute',
      completedOn: '2027-02-01',
      expiresOn: '2032-02-01',
      staffIds: [huda],
    },
  })
  await company.owner.call(peopleApi.recordTraining, {
    body: {
      course: 'basic_food_safety',
      completedOn: '2027-02-01',
      expiresOn: '2030-02-01',
      staffIds: [ravi, huda, huda],
    },
  })
  await t.drainEvents()

  expect(await items('health_card')).toMatchObject([
    { holderName: 'Ravi', state: 'valid', expiresOn: '2027-09-01', number: null, essential: true },
  ])
  expect((await items('pic_dxb'))[0]).toMatchObject({ state: 'valid', expiresOn: '2032-02-01' })
  expect((await items('basic_training_dxb')).map((i) => i.holderName).sort()).toEqual(['Huda', 'Ravi'])

  // Renewed, then corrected: the list follows, and the history stays.
  t.clock.advance({ minutes: 5 })
  await saveCard('2028-09-01')
  await t.drainEvents()
  t.clock.advance({ minutes: 5 })
  await saveCard('2028-08-01')
  await t.drainEvents()
  const [health] = await items('health_card')
  expect(health?.expiresOn).toBe('2028-08-01')
  const detail = await company.owner.call(complianceApi.item, { params: { id: health?.id ?? '' } })
  expect(detail.records).toHaveLength(3)
  expect(await items('health_card')).toHaveLength(1)

  // A card taken off the file, as after a mistake, stops counting.
  t.clock.advance({ minutes: 5 })
  await company.owner.call(peopleApi.removeDocument, { params: { id: card } })
  await t.drainEvents()
  expect(await items('health_card')).toMatchObject([{ holderName: 'Ravi', state: 'expired' }])

  // Two people of one name keep an entry each.
  const namesake = await hire('Ravi')
  await company.owner.call(peopleApi.saveDocument, {
    params: { id: newId() },
    body: { staffId: namesake, kind: 'health_card', expiresOn: '2028-01-01' },
  })
  await t.drainEvents()
  const ravis = (await items('health_card')).filter((i) => !i.dismissedReason)
  expect(ravis.map((i) => i.holderName)).toEqual([expect.stringMatching(/^Ravi \(.{4}\)$/)])

  // The certified person leaves: a replacement is needed, and their papers stop counting.
  await company.owner.call(peopleApi.addPay, {
    params: { id: huda },
    body: { fromDate: '2026-01-01', basicFils: 300_000 },
  })
  t.clock.set('2027-03-10T08:00:00Z')
  await company.owner.call(peopleApi.endEmployment, {
    params: { id: huda },
    body: { lastDay: '2027-03-09', reason: 'resigned' },
  })
  await t.drainEvents()
  // Dubai allows 45 days to have a replacement certified, and the line says so while they run.
  expect((await items('pic_dxb'))[0]).toMatchObject({
    expiresOn: '2027-04-24',
    warnings: ['in_charge_grace'],
  })
  const huds = (await items('basic_training_dxb')).find((i) => i.holderName === 'Huda')
  expect(huds?.dismissedReason).toBe('Not in the staff files under this name')
})

it('takes the longest of two courses for one rule, corrects a date and brings an entry back', async () => {
  const branch = await company.owner.call(identityApi.createBranch, {
    body: { name: 'Sharjah', emirate: 'SHJ', venueTypes: ['cafe'] },
  })
  await t.drainEvents()
  const shj = new Client(t.app, { token: company.owner.token, branchId: branch.id })
  const mine = async () =>
    (await shj.call(complianceApi.overview)).items.filter((i) => i.holderName === 'Salma')
  const salma = newId()
  const save = async (branchId: string) => {
    t.clock.advance({ minutes: 5 })
    await company.owner.call(peopleApi.saveStaff, {
      params: { id: salma },
      body: {
        name: 'Salma',
        job: 'cook',
        homeBranchId: branchId,
        branchIds: [branchId],
        startDate: '2026-01-01',
      } as StaffInput,
    })
    await t.drainEvents()
  }
  await save(branch.id)
  const course = async (kind: 'good_hygiene' | 'basic_food_safety', expiresOn: string) => {
    t.clock.advance({ minutes: 5 })
    await company.owner.call(peopleApi.recordTraining, {
      body: { course: kind, completedOn: '2027-01-15', expiresOn, staffIds: [salma] },
    })
    await t.drainEvents()
  }
  await course('good_hygiene', '2029-01-15')
  await course('basic_food_safety', '2027-06-01')
  expect(await mine()).toMatchObject([{ ruleKey: 'ghp_shj', expiresOn: '2029-01-15' }])

  // The same course recorded again puts its date right and stays one record.
  await course('good_hygiene', '2030-01-15')
  expect(await mine()).toMatchObject([{ expiresOn: '2030-01-15' }])
  const training = await company.owner.call(peopleApi.trainingOverview)
  expect(training.staff.find((s) => s.id === salma)?.trainings).toHaveLength(2)

  // Moved away and back: the entry is set aside and then returns.
  await save(company.branchId)
  expect((await mine())[0]?.dismissedReason).toBeTruthy()
  await save(branch.id)
  expect((await mine())[0]).toMatchObject({ dismissedReason: null, expiresOn: '2030-01-15' })
})

it('keeps the training page to the people who may see the team', async () => {
  const overview = await company.owner.call(peopleApi.trainingOverview)
  expect(overview.branches[0]).toMatchObject({ needsPersonInCharge: true, certified: [] })
  expect(overview.staff.filter((s) => s.name === 'Ravi')).toHaveLength(2)
  const waiter = await t.person(company, 'waiter')
  await expect(waiter.call(peopleApi.trainingOverview)).rejects.toMatchObject({ status: 403 })
  const rival = await t.company()
  await expect(
    rival.owner.call(peopleApi.recordTraining, {
      body: { course: 'first_aid', completedOn: '2027-03-01', staffIds: [overview.staff[0]?.id ?? ''] },
    }),
  ).rejects.toMatchObject({ status: 404 })
})
