import { PageSlug } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { slugFrom } from './slug.ts'

describe('the name proposed for a public page', () => {
  it.each([
    ['Saffron House', 'saffron-house'],
    ['Café Noûr & Co.', 'cafe-nour-co'],
    ['  --Al Bahar--  ', 'al-bahar'],
    ['مطعم الزعفران', 'my-venue'],
    [
      'A very long name of a restaurant that goes on and on forever',
      'a-very-long-name-of-a-restaurant-that-go',
    ],
  ])('%s becomes %s', (name, slug) => {
    expect(slugFrom(name)).toBe(slug)
    expect(PageSlug.parse(slug)).toBe(slug)
  })
})
