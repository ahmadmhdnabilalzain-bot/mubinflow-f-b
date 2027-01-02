import { describe, expect, it } from 'vitest'
import { picturePages } from './menu-picture.ts'

const dishes = (n: number) => Array.from({ length: n }, (_, i) => i)
const sizes = (pages: number[][]) => pages.map((p) => p.length)

describe('how many pictures a section needs', () => {
  it('puts a few dishes beside the photo on one square', () => {
    expect(sizes(picturePages(dishes(3), 'square', true))).toEqual([3])
  })
  it('goes on to a second picture rather than writing smaller', () => {
    expect(sizes(picturePages(dishes(8), 'square', true))).toEqual([3, 3, 2])
    expect(sizes(picturePages(dishes(8), 'square', false))).toEqual([6, 2])
    expect(sizes(picturePages(dishes(8), 'tall', true))).toEqual([8])
  })
  it('makes one picture of a section without dishes', () => {
    expect(sizes(picturePages([], 'tall', false))).toEqual([0])
  })
})
