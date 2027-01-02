import { aiApi, catalogApi, libraryApi, stockApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { type SeededMenu, seedMenu } from '../../../test/menu-fixture.ts'
import { runAiJobs, setAiFetch } from '../../platform/ai/ask.ts'
import { type Reply, standIn } from '../../platform/ai/stand-in.ts'
import { describeInstructions, usualStyle } from './domain/writing-styles.ts'

let t: TestApp
let company: TestCompany
let menu: SeededMenu
let reply: Reply = { json: { en: 'Espresso and fresh milk', ar: 'إسبريسو وحليب طازج' } }
const model = standIn(() => reply)

beforeAll(async () => {
  setAiFetch(model.fetcher)
  t = await createTestApp({
    env: {
      MF_AI_ANTHROPIC_KEY: 'seller-key',
      MF_AI_MODELS: '{"anthropic":"claude-test"}',
      MF_AI_PRICES: '{"claude-test":{"input":1,"output":5}}',
    },
  })
  company = await t.company()
  menu = await seedMenu(t, company)
  const state = await company.owner.call(aiApi.state)
  await company.owner.call(aiApi.save, {
    body: { ...state.settings, provider: 'anthropic' },
  })
})
afterAll(async () => {
  setAiFetch(null)
  await t.close()
})

const ask = (itemId: string, style?: 'fine') =>
  company.owner.call(libraryApi.askDescription, { body: { itemId, ...(style ? { style } : {}) } })
const state = (id: string) => company.owner.call(libraryApi.description, { params: { id } })

it('has a style for each kind of venue, and tells the model to name only what is in the recipe', () => {
  expect([usualStyle('cafe'), usualStyle('nightclub'), usualStyle('restaurant')]).toEqual([
    'cafe',
    'bar',
    'casual',
  ])
  expect(describeInstructions('fine')).toContain('No adjectives, no praise')
  expect(describeInstructions('cafeteria')).toContain('Name only ingredients from that list')
})

it('refuses a dish with no recipe, and sends nothing', async () => {
  await expect(ask(menu.items.latte)).rejects.toMatchObject({ code: 'no_recipe' })
  expect(model.asked).toHaveLength(0)
})

it('proposes from the recipe alone, and changes nothing on the menu by itself', async () => {
  const milk = { id: '00000000-0000-7000-8000-0000000000f1' }
  await company.owner.call(stockApi.saveIngredient, {
    params: { id: milk.id },
    body: { name: 'Fresh milk', nameAr: 'حليب طازج', category: 'other', baseUnit: 'ml' } as never,
  })
  await company.owner.call(stockApi.saveRecipe, {
    params: { kind: 'item', id: menu.items.latte },
    body: { outputQty: 1_000, lines: [{ ingredientId: milk.id, qty: 200_000 }] } as never,
  })
  const before = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.latte } })
  const { id } = await ask(menu.items.latte, 'fine')
  await runAiJobs(t.app.services)
  expect(model.asked[0]?.body).toContain('Fresh milk')
  expect(await state(id)).toMatchObject({
    status: 'done',
    style: 'fine',
    description: 'Espresso and fresh milk',
    descriptionAr: 'إسبريسو وحليب طازج',
  })
  const after = await company.owner.call(catalogApi.getItem, { params: { id: menu.items.latte } })
  expect(after.description).toBe(before.description)
})

it('believes no answer that carries an address or a price', async () => {
  reply = { json: { en: 'Best at www.example.com', ar: 'أفضل' } }
  const { id } = await ask(menu.items.latte)
  await runAiJobs(t.app.services)
  expect(await state(id)).toMatchObject({ status: 'failed', description: null })
})
