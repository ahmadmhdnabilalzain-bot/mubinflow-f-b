import { identityApi, peopleApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AI_ENV, switchOn } from '../../../test/ai-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { runAiJobs, setAiFetch } from '../../platform/ai/ask.ts'
import { type Reply, standIn } from '../../platform/ai/stand-in.ts'

let t: TestApp
let company: TestCompany
beforeAll(async () => {
  t = await createTestApp({ env: AI_ENV })
})
afterAll(() => t.close())
afterEach(() => setAiFetch(null))

async function setup() {
  company = await t.company()
  const waiter = await t.person(company, 'waiter')
  const write = (title: string, body: string, archived = false) => {
    const id = newId()
    return company.owner.call(peopleApi.saveProcedure, { params: { id }, body: { title, body, archived } })
  }
  await write('Closing the till', 'Count the drawer and write the total.')
  await write('Old way of closing the till', 'Put the money in a bag.', true)
  return { waiter, write }
}

describe('help for staff', () => {
  it('finds the venue’s procedures without any model, and only those still in use', async () => {
    const { waiter } = await setup()
    const got = await waiter.call(peopleApi.findHelp, { query: { q: 'closing the till' } })
    expect(got.found.map((p) => p.title)).toEqual(['Closing the till'])
    expect(got.canAsk).toBe(false)
    await expect(
      waiter.call(peopleApi.saveProcedure, { params: { id: newId() }, body: { title: 'x', body: 'y' } }),
    ).rejects.toMatchObject({ status: 403 })
    expect(await waiter.call(peopleApi.printerCheck)).toEqual({ printers: [], venueComputer: 'none' })
  })

  const ask = async (reply: Reply, question = 'How do I close the till?') => {
    const { waiter } = await setup()
    await switchOn(company.owner)
    const s = standIn(() => reply)
    setAiFetch(s.fetcher)
    const { id } = await waiter.call(peopleApi.askHelp, { body: { question, lang: 'en' } })
    await runAiJobs(t.app.services)
    return { waiter, id, asked: s.asked, got: await waiter.call(peopleApi.helpAnswer, { params: { id } }) }
  }

  it('answers from the procedures, names them, and shows the answer to the asker only', async () => {
    const { got, id, asked } = await ask({ json: { found: true, answer: 'Count the drawer.', used: [0] } })
    expect(got).toMatchObject({ status: 'done', answer: 'Count the drawer.', sources: ['Closing the till'] })
    expect(asked[0]?.body).toContain('Count the drawer and write the total.')
    expect(asked[0]?.body).not.toContain('Put the money in a bag')
    await expect(company.owner.call(peopleApi.helpAnswer, { params: { id } })).rejects.toMatchObject({
      status: 404,
    })
  })

  it.each<[string, Reply]>([
    ['says it does not know', { json: { found: false, answer: '', used: [] } }],
    ['names no procedure', { json: { found: true, answer: 'Give everyone a discount.', used: [] } }],
    ['names one that is not there', { json: { found: true, answer: 'Do this.', used: [41] } }],
  ])('gives no answer when the model %s', async (_name, reply) => {
    const { got } = await ask(reply)
    expect(got).toMatchObject({ status: 'done', answer: null, sources: [] })
  })

  it('keeps telephone numbers and addresses from the model', async () => {
    const { waiter } = await setup()
    await switchOn(company.owner)
    await expect(
      waiter.call(peopleApi.askHelp, { body: { question: 'Call 050 123 4567?', lang: 'en' } }),
    ).rejects.toMatchObject({ code: 'note_personal' })
    await waiter.call(identityApi.me)
  })
})
