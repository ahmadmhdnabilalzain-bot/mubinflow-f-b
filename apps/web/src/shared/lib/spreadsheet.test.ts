import { describe, expect, it, vi } from 'vitest'
import { parseCsv, saveSheet } from './spreadsheet.ts'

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

const written = vi.hoisted(() => vi.fn((_rows: unknown[], _options: object) => ({ toFile: async () => {} })))
vi.mock('write-excel-file/browser', () => ({ default: written }))

describe('saving an Excel file', () => {
  it('builds it without a worker, which the content policy refuses', async () => {
    // A long list, such as a month's journal, made the library start a worker from a blob. The page's policy
    // allows no such script, so the button span for ever and no file came.
    await saveSheet('journal', [{ header: 'A', value: (row: { a: string }) => row.a }], [{ a: 'x' }])
    expect(written.mock.calls[0]?.[1]).toMatchObject({ worker: false })
  })
})
