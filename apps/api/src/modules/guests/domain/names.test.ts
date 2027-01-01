import { describe, expect, it } from 'vitest'
import { nameKey, nameSkeletons, planSearch, searchText, skeleton } from './names.ts'

describe('names in either script', () => {
  it.each([
    ['محمد', ['Mohammed', 'Muhammad', 'Mohamed']],
    ['أحمد', ['Ahmed', 'Ahmad']],
    ['فاطمة', ['Fatima', 'Fatma']],
    ['خالد', ['Khalid', 'Khaled']],
    ['سارة', ['Sara', 'Sarah']],
    ['يوسف', ['Yousef', 'Yusuf']],
    ['عبدالله', ['Abdullah', 'Abdulla']],
    ['مريم', ['Mariam', 'Maryam']],
    ['إبراهيم', ['Ibrahim']],
    ['عائشة', ['Aisha', 'Ayesha']],
  ])('%s is found by its Latin spellings', (arabic, latin) => {
    for (const spelling of latin) expect(skeleton(spelling)).toBe(skeleton(arabic))
  })

  it('matches a name written with and without a space', () => {
    expect(nameKey('Abd Allah')).toBe(nameKey('عبدالله'))
    expect(nameSkeletons('عبد الله')).toContain(skeleton('Abdullah'))
  })

  it('finds a family name with or without the article', () => {
    for (const written of ['المنصوري', 'Al Mansoori', 'Almansoori']) {
      expect(nameSkeletons(written)).toContain(skeleton('Mansoori'))
    }
    expect(planSearch('المنصوري')).toMatchObject({ words: [{ skeleton: skeleton('Mansoori') }] })
  })

  it('does not call different names the same', () => {
    expect(nameKey('Khalid Saeed')).not.toBe(nameKey('Khalid Salem'))
    expect(nameKey('Ali')).toBe('')
  })
})

describe('the search box', () => {
  it('reads numbers as a regular number or part of a phone', () => {
    expect(planSearch('4821')).toEqual({ kind: 'number', regular: 4821, phone: '4821' })
    expect(planSearch('050 123')).toEqual({ kind: 'number', regular: 50123, phone: '50123' })
    expect(planSearch('+971501234567')).toEqual({ kind: 'number', regular: null, phone: '501234567' })
    expect(planSearch('٤٥٦٧')).toEqual({ kind: 'number', regular: 4567, phone: '4567' })
    expect(planSearch('  ')).toEqual({ kind: 'empty' })
  })

  it('keeps one line per guest that holds every way to find them', () => {
    const line = searchText({
      name: 'Fatima Al Mansoori',
      regularNumber: 4821,
      phones: ['+971501234567'],
      email: 'f@example.com',
      companyName: 'Gulf Trading',
      tags: ['Regular Friday'],
    })
    for (const part of [
      'fatima',
      `^${skeleton('فاطمة')}`,
      '#4821 ',
      '971501234567',
      'gulf trading',
      'friday',
    ]) {
      expect(line).toContain(part)
    }
  })
})
