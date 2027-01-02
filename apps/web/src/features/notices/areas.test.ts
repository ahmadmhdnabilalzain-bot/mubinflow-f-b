import { NOTICE_KINDS } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import ar from '../../shared/i18n/locales/notices/ar.json'
import en from '../../shared/i18n/locales/notices/en.json'

/** The alerts page groups the kinds by module, and every group needs its name. */
describe.each([
  ['en', en as Record<string, string>],
  ['ar', ar as Record<string, string>],
])('the groups of alerts in %s', (_lang, texts) => {
  it('all have a name', () => {
    const areas = [...new Set(Object.keys(NOTICE_KINDS).map((kind) => kind.split('.')[0] as string))]
    expect(areas.filter((area) => !texts[`area.${area}`])).toEqual([])
  })
})
