import { ALLERGENS } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'

/** A missing text shows its key, and "allergen.eggs" on a screen is an allergy that may not be read as one. */

type Texts = Record<string, string>
const read = (files: Record<string, Texts>) =>
  Object.entries(files).map(([path, texts]) => ({ path: path.replace('./', ''), texts }))
const modules = read(import.meta.glob<Texts>('./locales/*/*.json', { eager: true, import: 'default' }))
const staff = read(import.meta.glob<Texts>('./staff/*.json', { eager: true, import: 'default' }))

const expected = [...ALLERGENS].sort()
const namesIn = (texts: Texts, prefix: string) =>
  Object.entries(texts)
    .filter(([key, text]) => key.startsWith(prefix) && text.trim())
    .map(([key]) => key.slice(prefix.length))
    .sort()

describe('allergen names', () => {
  const showing = modules.filter((m) => Object.keys(m.texts).some((key) => key.startsWith('allergen.')))

  it('are looked for where screens show them', () => {
    const names = new Set(showing.map((m) => m.path.split('/')[1]))
    for (const needed of ['catalog', 'compliance', 'guest', 'guests', 'ordering', 'stock']) {
      expect([...names]).toContain(needed)
    }
  })

  it('are all there, in English and Arabic, and no others', () => {
    for (const { path, texts } of showing) {
      expect([path, namesIn(texts, 'allergen.')]).toEqual([path, expected])
    }
  })

  it('are all there in a staff language that has any of them', () => {
    for (const { path, texts } of staff) {
      for (const prefix of new Set(
        Object.keys(texts).flatMap((k) => k.match(/^\w+:allergen\./)?.[0] ?? []),
      )) {
        expect([path, prefix, namesIn(texts, prefix)]).toEqual([path, prefix, expected])
      }
    }
  })
})
