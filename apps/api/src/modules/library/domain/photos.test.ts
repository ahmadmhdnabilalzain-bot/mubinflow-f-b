import { describe, expect, it } from 'vitest'
import { matchFiles, wordsOfFile } from './photos.ts'

const items = [
  { id: 'machboos', name: 'Chicken machboos', nameAr: 'مجبوس دجاج' },
  { id: 'lamb', name: 'Lamb machboos', nameAr: 'مجبوس لحم' },
  { id: 'margherita', name: 'Margherita pizza', nameAr: 'بيتزا مارغريتا' },
  { id: 'hummus', name: 'Hummus', nameAr: 'حمّص' },
  { id: 'hummus-meat', name: 'Hummus with lamb', nameAr: 'حمّص باللحمة' },
]

describe('matching photos to dishes by file name', () => {
  it('reads past what cameras and phones add', () => {
    expect(wordsOfFile('IMG_2041 Chicken-machboos (2).JPG')).toEqual(['chicken', 'machboos'])
    expect(wordsOfFile('IMG_2041.jpg')).toEqual([])
  })

  it('finds the dish in either language, with a slip of the fingers', () => {
    expect(
      matchFiles(['chicken machboos.jpg', 'بيتزا مارغريتا.png', 'humus.jpg', 'margerita-pizza.jpg'], items),
    ).toEqual(['machboos', 'margherita', 'hummus', null])
    expect(matchFiles(['margerita-pizza.jpg'], items)).toEqual(['margherita'])
  })

  it('does not guess between two, or for a camera number', () => {
    expect(matchFiles(['machboos.jpg', 'IMG_0001.jpg', 'dessert.jpg'], items)).toEqual([null, null, null])
  })
})
