import { NOTICE_KINDS } from '@mubinflow/contracts'
import { expect, it } from 'vitest'
import ar from '../../shared/i18n/locales/notices/ar.json'
import en from '../../shared/i18n/locales/notices/en.json'

/** The page where people choose their alerts shows them in groups, named after the first half of the kind. */
it('every group of alerts has a name in both languages', () => {
  const areas = [...new Set(Object.keys(NOTICE_KINDS).map((kind) => `area.${kind.split('.')[0]}`))]
  expect(areas.filter((key) => !(key in en) || !(key in ar))).toEqual([])
})
