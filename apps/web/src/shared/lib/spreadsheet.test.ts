import { expect, it } from 'vitest'
import { parseCsv } from './spreadsheet.ts'

it('reads CSV as Excel writes it', () => {
  expect(parseCsv('\uFEFFName,Price\r\n"Fish, grilled",45\r\n"Say ""hi""","1\n2"\r\n\r\n')).toEqual([
    ['Name', 'Price'],
    ['Fish, grilled', '45'],
    ['Say "hi"', '1\n2'],
  ])
  expect(parseCsv('a;b\n1,5;2')).toEqual([
    ['a', 'b'],
    ['1,5', '2'],
  ])
})
