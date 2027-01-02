import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../../../../..')
const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
const files = (pattern: string) => globSync(pattern, { cwd: root })

type Texts = Record<string, string>
const locales = 'apps/web/src/shared/i18n/locales'
const modules = files(`${locales}/*`).map((dir) => path.basename(dir))
const texts = (module: string, lang: 'en' | 'ar'): Texts =>
  JSON.parse(read(`${locales}/${module}/${lang}.json`))

/** "guests_few" and "guests_other" are one text in two forms. Arabic has more forms than English. */
const name = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '')
const names = (table: Texts) => [...new Set(Object.keys(table).map(name))].sort()
/** Arabic may take the Arabic form of a name: {nameAr} for {name}. */
const blanks = (text: string) => [...text.matchAll(/\{(\w+?)(?:Ar)?\}/g)].map((m) => m[1]).sort()

describe.each(modules)('texts of %s', (module) => {
  const en = texts(module, 'en')
  const ar = texts(module, 'ar')

  it('exist in both languages', () => {
    // A rule that brings its English sentence along only needs the Arabic one.
    const needed = (table: Texts) => names(table).filter((key) => !/^validation\..* /.test(key))
    expect(needed(ar)).toEqual(needed(en))
  })

  it('fill in the same blanks in both languages', () => {
    const different = Object.keys(en)
      // A form such as "one guest" may leave its number out.
      .filter((key) => key === name(key) && ar[key] !== undefined)
      .filter((key) => String(blanks(en[key] ?? '')) !== String(blanks(ar[key] ?? '')))
    expect(different).toEqual([])
  })

  it('have a form for every number', () => {
    const counted = (table: Texts) => new Set(Object.keys(table).filter((key) => key.endsWith('_few')))
    const open = [...counted(ar)].map(name).filter((key) => !ar[`${key}_other`] && !ar[key])
    expect(open).toEqual([])
  })
})

const known = new Map(
  modules.map((module) => [
    module,
    new Set(Object.keys(texts(module, 'en')).flatMap((key) => [key, name(key)])),
  ]),
)
const has = (module: string, key: string) => known.get(module)?.has(key) ?? false

it('exist for every text a screen names', () => {
  const missing: string[] = []
  for (const file of files('apps/web/src/**/*.tsx')) {
    const code = read(file)
    const spaces = new Map<string, Set<string>>()
    for (const [, variable = '', module = ''] of code.matchAll(/const (\w+) = useT\('(\w+)'\)/g)) {
      spaces.set(variable, (spaces.get(variable) ?? new Set()).add(module))
    }
    for (const [variable, named] of spaces) {
      for (const [, key = ''] of code.matchAll(new RegExp(`\\b${variable}\\('([^']+)'`, 'g'))) {
        const [other, rest] = key.split(':')
        const found = rest ? has(other ?? '', rest) : [...named].some((module) => has(module, key))
        if (!found) missing.push(`${file}: ${key}`)
      }
    }
  }
  expect(missing).toEqual([])
})

it('exist for every error a module can give', () => {
  const common = texts('common', 'en')
  const missing: string[] = []
  for (const file of files('apps/api/src/modules/*/**/*.ts')) {
    if (file.endsWith('.test.ts')) continue
    const module = file.split('/')[4] ?? ''
    const own = modules.includes(module) ? texts(module, 'en') : {}
    for (const [, code = ''] of read(file).matchAll(/\b(?:invalid|conflict|forbidden)\(\s*'([a-z_]+)'/g)) {
      if (!own[`errors.${code}`] && !common[`errors.${code}`]) missing.push(`${module}: ${code}`)
    }
  }
  expect([...new Set(missing)].sort()).toEqual([])
})
