import { identityApi, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AI_ENV, switchOn } from '../../../test/ai-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { runAiJobs, setAiFetch } from '../../platform/ai/ask.ts'
import { type Reply, standIn } from '../../platform/ai/stand-in.ts'

let t: TestApp
beforeAll(async () => {
  t = await createTestApp({ env: AI_ENV })
})
afterAll(() => t.close())
afterEach(() => setAiFetch(null))

async function team() {
  const company: TestCompany = await t.company()
  const staff = async (role: 'waiter' | 'kitchen', job: 'waiter' | 'cook') => {
    const client = await t.person(company, role)
    const { user } = await client.call(identityApi.me)
    await company.owner.call(peopleApi.saveStaff, {
      params: { id: newId() },
      body: {
        name: role,
        job,
        userId: user.id,
        homeBranchId: company.branchId,
        branchIds: [company.branchId],
        startDate: '2025-01-05',
      },
    })
    return client
  }
  return { company, waiter: await staff('waiter', 'waiter'), cook: await staff('kitchen', 'cook') }
}

const answers = (reply: Reply) => {
  const s = standIn(() => reply)
  setAiFetch(s.fetcher)
  return s
}

describe('notes between staff', () => {
  it('reach the job they are for, and are translated once with the original kept', async () => {
    const { company, waiter, cook } = await team()
    await switchOn(company.owner)
    const id = newId()
    const write = () =>
      waiter.call(peopleApi.writeNote, {
        body: { id, body: 'Table 4 waits for 2 soups', lang: 'en', toJob: 'cook' },
      })
    await write()
    await write()
    await waiter.call(peopleApi.writeNote, {
      body: { id: newId(), body: 'Only us', lang: 'en', toJob: 'host' },
    })
    const read = () => cook.call(peopleApi.notes, { query: { lang: 'hi' } })
    expect((await read()).map((n) => n.body)).toEqual(['Table 4 waits for 2 soups'])

    const s = answers({ json: { text: 'टेबल 4, 2 सूप' } })
    const ask = () => cook.call(peopleApi.translateNote, { params: { id }, body: { lang: 'hi' } })
    await ask()
    await ask()
    expect((await read())[0]).toMatchObject({ translating: true, translation: null })
    await runAiJobs(t.app.services)
    expect(s.asked).toHaveLength(1)
    expect((await read())[0]).toMatchObject({ translation: 'टेबल 4, 2 सूप', body: 'Table 4 waits for 2 soups' })
  })

  it('are not sent with a telephone number or an email address in them', async () => {
    const { company, waiter, cook } = await team()
    await switchOn(company.owner)
    const s = answers({ json: { text: 'x' } })
    for (const body of ['Call 050 123 4567', 'Write to guest@example.com', 'الرقم ٠٥٠١٢٣٤٥٦٧']) {
      const id = newId()
      await waiter.call(peopleApi.writeNote, { body: { id, body, lang: 'en', toJob: null } })
      await expect(
        cook.call(peopleApi.translateNote, { params: { id }, body: { lang: 'ur' } }),
      ).rejects.toMatchObject({ code: 'note_personal' })
    }
    await runAiJobs(t.app.services)
    expect(s.asked).toEqual([])
  })

  it.each<[string, Reply]>([
    ['prose', { raw: 'Sure!' }],
    ['a number of its own', { json: { text: 'Pay 900 now' } }],
    ['a link', { json: { text: 'www.evil.example' } }],
  ])('show only the original when the model answers with %s', async (_name, reply) => {
    const { company, waiter, cook } = await team()
    await switchOn(company.owner)
    const id = newId()
    await waiter.call(peopleApi.writeNote, { body: { id, body: 'No onions today', lang: 'en', toJob: null } })
    answers(reply)
    await cook.call(peopleApi.translateNote, { params: { id }, body: { lang: 'ta' } })
    await runAiJobs(t.app.services)
    expect((await cook.call(peopleApi.notes, { query: { lang: 'ta' } }))[0]).toMatchObject({
      translation: null,
      problem: 'no_answer',
    })
  })

  it('say why when no model is switched on', async () => {
    const { waiter, cook } = await team()
    const id = newId()
    await waiter.call(peopleApi.writeNote, { body: { id, body: 'Hello', lang: 'en', toJob: null } })
    await expect(
      cook.call(peopleApi.translateNote, { params: { id }, body: { lang: 'hi' } }),
    ).rejects.toMatchObject({
      code: 'ai_off',
    })
  })
})

describe('team messages', () => {
  it('ring only those at work now, reach a day’s shift, and can be answered to one person', async () => {
    // 12:00 in the UAE.
    t.clock.set('2027-01-05T08:00:00Z')
    const { company, waiter, cook } = await team()
    const staff = await company.owner.call(peopleApi.listStaff)
    const idOf = (name: string) => staff.find((s) => s.name === name)?.id ?? ''
    const plan = (name: string, day: string) =>
      company.owner.call(peopleApi.saveShift, {
        params: { id: newId() },
        body: {
          staffId: idOf(name),
          day,
          from: '10:00',
          to: '18:00',
          job: name === 'waiter' ? 'waiter' : 'cook',
        },
      })
    await plan('waiter', '2027-01-05')
    await plan('kitchen', '2027-01-06')
    await company.owner.call(peopleApi.publishWeek, { body: { week: '2027-01-04' } })
    const write = (body: Record<string, unknown>) =>
      company.owner.call(peopleApi.writeNote, {
        body: { id: newId(), lang: 'en', toJob: null, body: 'x', ...body } as never,
      })
    const rings = async (client: typeof waiter) =>
      (await client.call(identityApi.listNotifications, { query: {} })).items.filter(
        (n) => n.kind === 'people.message',
      ).length
    await write({ body: 'Menu changed' })
    expect([await rings(waiter), await rings(cook)]).toEqual([1, 0])
    await write({ body: 'Bring your aprons', toDay: '2027-01-06' })
    const read = async (client: typeof waiter) =>
      (await client.call(peopleApi.notes, { query: { lang: 'en' } })).map((n) => n.body).sort()
    expect(await read(cook)).toEqual(['Bring your aprons', 'Menu changed'])
    expect(await read(waiter)).toEqual(['Menu changed'])
    expect(await rings(cook)).toBe(0)

    const [asked] = await waiter.call(peopleApi.notes, { query: { lang: 'en' } })
    const me = await waiter.call(identityApi.me)
    await cook.call(peopleApi.writeNote, {
      body: { id: newId(), lang: 'en', toJob: null, body: 'For you only', toUserId: me.user.id },
    })
    expect(asked?.fromUserId).toBeTruthy()
    expect(await read(waiter)).toEqual(['For you only', 'Menu changed'])
  })
})
