import { describe, expect, it } from 'vitest'
import { boardMoment, paginate } from './board-pages.ts'

const section = (id: string, count: number) => ({
  id,
  name: id,
  nameAr: null,
  items: Array.from({ length: count }, (_, i) => ({
    id: `${id}${i}`,
    name: `${id}${i}`,
    nameAr: null,
    priceFils: 100,
    usualPriceFils: null,
    byWeight: false,
    soldOut: false,
    calories: null,
    pictureFileId: null,
  })),
})

describe('the pages of a menu board', () => {
  it('fills each page, carries a long section on and never ends with a heading', () => {
    const pages = paginate([section('a', 3), section('b', 6)], 5)
    expect(pages.map((p) => p.map((s) => `${s.id}:${s.items.length}${s.continued ? '+' : ''}`))).toEqual([
      ['a:3'],
      ['b:4'],
      ['b:2+'],
    ])
    expect(paginate([], 5)).toEqual([])
  })

  const moment = (at: number, extra: Partial<Parameters<typeof boardMoment>[0]> = {}) =>
    boardMoment({ pages: 4, screens: 2, position: 1, pageSeconds: 10, language: 'en', at, ...extra })

  it('turns the screens of one board together, each on its own page', () => {
    expect([moment(0).page, moment(0, { position: 0 }).page]).toEqual([1, 0])
    expect([moment(10_000).page, moment(10_000, { position: 0 }).page]).toEqual([3, 2])
    expect(moment(20_000).page).toBe(1)
  })

  it('goes through the whole menu in one language and then the other', () => {
    const languages = [0, 10_000, 20_000, 30_000, 40_000].map(
      (at) => moment(at, { language: 'turns' }).language,
    )
    expect(languages).toEqual(['en', 'en', 'ar', 'ar', 'en'])
    expect(moment(0, { pages: 0 }).page).toBe(0)
  })
})
