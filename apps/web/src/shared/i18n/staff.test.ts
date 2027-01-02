import { describe, expect, it } from 'vitest'
import en from './en.ts'

const files = import.meta.glob<Record<string, string>>('./staff/*.json', { eager: true, import: 'default' })
const english = en as Record<string, Record<string, string>>
const original = (key: string) => {
  const [namespace = '', rest = ''] = key.split(/:(.*)/s)
  return english[namespace]?.[rest]
}
const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

describe('texts for staff in their own languages', () => {
  const all = Object.entries(files)
  const keys = Object.keys(all[0]?.[1] ?? {}).sort()

  it('has the same texts in every language, each of them one the screens use', () => {
    expect(all).toHaveLength(7)
    expect(keys.length).toBeGreaterThan(190)
    for (const [file, texts] of all) expect([file, Object.keys(texts).sort()]).toEqual([file, keys])
    expect(keys.filter((key) => original(key) === undefined)).toEqual([])
  })

  it('keeps every number and name that a text is filled with', () => {
    const broken = all.flatMap(([file, texts]) =>
      Object.entries(texts)
        .filter(([key, text]) => !text.trim() || String(holes(text)) !== String(holes(original(key) ?? '')))
        .map(([key]) => `${file} ${key}`),
    )
    expect(broken).toEqual([])
  })
})
