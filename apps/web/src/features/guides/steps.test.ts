import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { type Permission, permissionsOf } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { GUIDE_ROLES, GUIDES } from './steps.ts'

const root = path.resolve(import.meta.dirname, '../..')
const routes = new Map(
  globSync('pages/{console,pos}/**/route.ts', { cwd: root }).map((file) => {
    const text = readFileSync(path.join(root, file), 'utf8')
    return [
      /path: '([^']*)'/.exec(text)?.[1] ?? '?',
      /permission: '([^']*)'/.exec(text)?.[1] as Permission | undefined,
    ]
  }),
)

describe('the role guides', () => {
  it.each(GUIDE_ROLES)('%s has ten steps, each on a page that role can open', (role) => {
    const allowed = new Set(permissionsOf(role))
    expect(GUIDES[role]).toHaveLength(10)
    for (const step of GUIDES[role]) {
      // A report's address is one page with the kind of report in it.
      const page = routes.has(step.path) ? step.path : step.path.replace(/^reports\/\w+$/, 'reports/:report')
      expect(routes.has(page), `${role}: no page ${step.path}`).toBe(true)
      const needed = routes.get(page)
      expect(step.permission, `${step.path} asks for ${needed}`).toBe(needed)
      expect(!needed || allowed.has(needed), `${role} may not open ${step.path}`).toBe(true)
    }
  })

  it.each(['en', 'ar'])('has words for every step in %s', (lang) => {
    const texts: Record<string, string> = JSON.parse(
      readFileSync(path.join(root, `shared/i18n/locales/guides/${lang}.json`), 'utf8'),
    )
    for (const role of GUIDE_ROLES) {
      for (const step of GUIDES[role]) {
        expect(texts[`${role}.${step.key}.title`], `${role}.${step.key}`).toBeTruthy()
        expect(texts[`${role}.${step.key}.body`], `${role}.${step.key}`).toBeTruthy()
      }
    }
  })
})
