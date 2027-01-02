import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import * as contracts from '@mubinflow/contracts'
import { EVERY_PLAN_PAGES, featureOfApi, featureOfPage, INCLUDED, PLAN_FEATURES } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'

// Somebody adding an endpoint or a page has to say which plans include it. These tests are how they find out.

const isEndpoint = (value: unknown): value is contracts.Endpoint =>
  typeof value === 'object' && value !== null && 'method' in value && 'path' in value && 'access' in value

const endpoints = Object.values(contracts as Record<string, unknown>)
  .filter((group): group is Record<string, unknown> => typeof group === 'object' && group !== null)
  .flatMap((group) => Object.values(group).filter(isEndpoint))

const root = path.resolve(import.meta.dirname, '../../../../..')
const pages = globSync('apps/web/src/pages/**/route.ts', { cwd: root }).map((file) => {
  const found = /path: '([^']*)'/.exec(readFileSync(path.join(root, file), 'utf8'))
  if (!found) throw new Error(`No path in ${file}`)
  return found[1] ?? ''
})

/** Listed as part of every plan: not a feature, and named in the list. */
const inEveryPlan = (p: string) =>
  contracts.EVERY_PLAN_API.some((start) => p === start || p.startsWith(`${start}/`))

describe('what the plans include', () => {
  it('is decided for every endpoint', () => {
    expect(endpoints.length).toBeGreaterThan(500)
    const forgotten = endpoints
      .filter((e) => (featureOfApi(e.path) === null) !== inEveryPlan(e.path))
      .map((e) => `${e.method} ${e.path}`)
    expect(forgotten, 'add these to features.ts: to a feature, or to EVERY_PLAN_API').toEqual([])
  })

  it('is decided for every page, by one list only', () => {
    expect(pages.length).toBeGreaterThan(120)
    const neither = pages.filter((p) => featureOfPage(p) === null && !EVERY_PLAN_PAGES.includes(p))
    expect(neither, 'add these to features.ts: to PAGE_PATHS, or to EVERY_PLAN_PAGES').toEqual([])
    const both = pages.filter((p) => featureOfPage(p) !== null && EVERY_PLAN_PAGES.includes(p))
    expect(both).toEqual([])
  })

  it('lists no page that does not exist', () => {
    expect(EVERY_PLAN_PAGES.filter((p) => !pages.includes(p))).toEqual([])
  })

  it('offers every feature in some plan or extra', () => {
    const offered = new Set(Object.values(INCLUDED).flat())
    expect(PLAN_FEATURES.filter((f) => !offered.has(f))).toEqual([])
  })
})
