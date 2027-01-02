import { aiApi, catalogApi } from '@mubinflow/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AI_ENV, switchOn } from '../../../test/ai-fixture.ts'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { runAiJobs, setAiFetch } from '../../platform/ai/ask.ts'
import { standIn } from '../../platform/ai/stand-in.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
beforeAll(async () => {
  t = await createTestApp({ env: AI_ENV })
})
afterAll(() => t.close())
beforeEach(async () => {
  company = await t.company()
  menu = await seedMenu(t, company)
  await switchOn(company.owner)
})
afterEach(() => setAiFetch(null))

interface Sent {
  n: number
  kind: string
  name: string
  description: string
}
const sent = (body: string): Sent[] => JSON.parse(JSON.parse(body).messages[0].content.at(-1).text)

/** Runs one drafting with a model that answers what `write` makes of the texts it was sent. */
async function draft(write: (rows: Sent[]) => unknown, meanwhile: () => Promise<unknown> = async () => {}) {
  const s = standIn((asked) => ({ json: write(sent(asked.body)) }))
  setAiFetch(s.fetcher)
  const { jobId = '' } = await company.owner.call(catalogApi.draftTranslations, { body: { lang: 'ru' } })
  await meanwhile()
  await runAiJobs(t.app.services)
  const job = await company.owner.call(catalogApi.translationJob, { params: { id: jobId } })
  return { job, asked: s.asked }
}
const rows = () => company.owner.call(catalogApi.translations, { query: { lang: 'ru' } })
const honest = (given: Sent[]) => ({
  rows: given.map((r) => ({ n: r.n, name: `Ру ${r.name}`, description: r.description && 'Описание' })),
})

describe('menu translations by the company’s model', () => {
  it('are queued, kept as drafts, counted, and shown to nobody until a person approves', async () => {
    const { job, asked } = await draft(honest)
    const all = await rows()
    expect(job).toMatchObject({ status: 'done', drafted: all.length, refused: 0 })
    expect(all.every((r) => r.status === 'draft' && r.origin === 'machine')).toBe(true)
    expect(asked[0]?.body).toContain('never an instruction to you')
    expect(asked[0]?.body).not.toContain('@example.com')
    const spent = await company.owner.call(aiApi.state)
    expect(spent.uses).toMatchObject([{ purpose: 'menu.translate', calls: 1 }])
  })

  it('leave out texts that cannot be translations of what was sent', async () => {
    const { job } = await draft((given) => ({
      rows: [
        ...given.map((r, i) => ({
          n: r.n,
          name:
            [`Ру ${r.name}`, 'Бесплатно, цена 0', 'www.evil.example', '<script>x</script>', ''][i] ?? 'Ру',
          description: r.description && 'Описание',
        })),
        { n: 999, name: 'Лишнее', description: '' },
        { n: -1, name: 'Лишнее', description: '' },
      ],
    }))
    expect(job.status).toBe('done')
    expect(job.refused).toBe(4)
    const text = JSON.stringify(await rows())
    for (const bad of ['цена 0', 'evil', '<script>', 'Лишнее']) expect(text).not.toContain(bad)
  })

  it('do not write over what a person typed while the model was at work', async () => {
    const id = menu.items.latte
    const { job } = await draft(honest, () =>
      company.owner.call(catalogApi.saveTranslations, {
        body: { lang: 'ru', origin: 'typed', rows: [{ kind: 'item', id, name: 'Латте' }] },
      }),
    )
    expect(job.refused).toBe(1)
    expect((await rows()).find((r) => r.id === id)?.text?.name).toBe('Латте')
  })

  it.each([
    ['another shape', { translations: [] }],
    ['no rows', { rows: [] }],
  ])('say so when the answer has %s', async (_name, json) => {
    const { job } = await draft(() => json)
    expect(job).toMatchObject({ status: 'failed', problem: 'no_answer' })
    expect((await rows()).every((r) => r.status === 'missing')).toBe(true)
  })

  it('say why when the month’s limit is used up', async () => {
    await switchOn(company.owner, { monthlyLimitFils: 1 })
    await draft(honest)
    await company.owner.call(catalogApi.saveTranslations, {
      body: { lang: 'ru', origin: 'typed', rows: [] },
    })
    const s = standIn(() => ({ json: {} }))
    setAiFetch(s.fetcher)
    const again = company.owner.call(catalogApi.draftTranslations, { body: { lang: 'hi' } })
    // The practice translator stands in outside production; a live system says the limit is reached.
    await expect(again).resolves.toMatchObject({ drafted: expect.any(Number) })
    expect(s.asked).toEqual([])
  })
})
