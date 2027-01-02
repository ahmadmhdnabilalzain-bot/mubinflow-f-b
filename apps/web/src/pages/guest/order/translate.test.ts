import type { GuestMenu } from '@mubinflow/contracts'
import { expect, it } from 'vitest'
import en from '../../../shared/i18n/locales/guest/en.json'
import { fixedWords } from './fixed-words.ts'
import { translateMenu } from './translate.ts'

const menu = {
  sections: [{ id: 's', name: 'Mains', nameAr: 'الرئيسية', itemIds: ['i', 'j'] }],
  items: [
    {
      id: 'i',
      name: 'Lentil soup',
      nameAr: 'شوربة عدس',
      description: 'Warm',
      descriptionAr: 'دافئة',
      groups: [],
    },
    { id: 'j', name: 'Bread', nameAr: 'خبز', description: null, descriptionAr: null, groups: [] },
  ],
  translations: { ru: { i: { name: 'Чечевичный суп', description: null } } },
} as unknown as GuestMenu

it('shows what was approved and English wherever there is none', () => {
  const russian = translateMenu(menu, 'ru')
  expect(russian.items.map((i) => [i.name, i.nameAr, i.description])).toEqual([
    ['Чечевичный суп', null, 'Warm'],
    ['Bread', null, null],
  ])
  expect(russian.sections[0]?.name).toBe('Mains')
})

it('has every allergen, diet and warning in each language, always with the English beside it', () => {
  const needed = Object.keys(en).filter((k) =>
    /^(allergen|diet)\.|^(contains|alcohol|pork|allergy_agree|allergy_send)$/.test(k),
  )
  for (const lang of ['ru', 'hi', 'ur', 'tl', 'zh']) {
    const words = fixedWords(lang)
    expect(Object.keys(words).sort()).toEqual(needed.sort())
    for (const key of needed) {
      expect(words[key]).toContain((en as Record<string, string>)[key])
    }
  }
})
