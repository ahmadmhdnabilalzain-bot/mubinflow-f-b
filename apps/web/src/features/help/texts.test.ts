import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

/** The pages of the side menu, which are the ones that show help. */
// Stock and purchasing keep their pages one folder deeper.
const folders = ['pages/{console,pos}/*/route.ts', 'pages/console/{stock,purchasing}/*/route.ts']
const pages = globSync(folders, { cwd: root }).flatMap((file) => {
  const route = read(file)
  const address = /path: '([^']*)'/.exec(route)?.[1]
  return route.includes('nav:') && address !== undefined ? [address || 'home'] : []
})

describe.each(['en', 'ar'])('help of the pages in %s', (lang) => {
  const texts: Record<string, string> = JSON.parse(read(`shared/i18n/locales/help/${lang}.json`))

  it('is written for every page in the menu, and for nothing else', () => {
    const written = [...new Set(Object.keys(texts).flatMap((k) => /^(.*)\.(body|first)$/.exec(k)?.[1] ?? []))]
    expect(written.sort()).toEqual([...pages].sort())
  })

  it('is short: a few sentences and one first step', () => {
    const sentences = (text: string) => text.split(/[.!؟?]+(?:\s|$)/).filter(Boolean).length
    for (const page of pages) {
      const body = sentences(texts[`${page}.body`] ?? '')
      expect({ page, body: body >= 2 && body <= 4 }).toEqual({ page, body: true })
      expect({ page, first: sentences(texts[`${page}.first`] ?? '') }).toEqual({ page, first: 1 })
    }
  })
})
