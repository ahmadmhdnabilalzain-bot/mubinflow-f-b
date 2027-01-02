import { expect, it } from 'vitest'
import { splitByMonth } from './periods.ts'

it.each([
  ['since the beginning', {}, { from: null, to: null }, []],
  ['up to the end of a month', { to: '2027-02-28' }, { from: null, to: '2027-02-01' }, []],
  [
    'up to a day inside a month',
    { to: '2027-02-14' },
    { from: null, to: '2027-01-01' },
    [['2027-02-01', '2027-02-14']],
  ],
  ['whole months', { from: '2027-01-01', to: '2027-03-31' }, { from: '2027-01-01', to: '2027-03-01' }, []],
  [
    'part months on both sides of a whole one',
    { from: '2027-01-20', to: '2027-03-05' },
    { from: '2027-02-01', to: '2027-02-01' },
    [
      ['2027-01-20', '2027-01-31'],
      ['2027-03-01', '2027-03-05'],
    ],
  ],
  ['days inside one month', { from: '2027-01-05', to: '2027-01-09' }, null, [['2027-01-05', '2027-01-09']]],
  ['two part months', { from: '2027-01-20', to: '2027-02-05' }, null, [['2027-01-20', '2027-02-05']]],
  ['a stretch that ends before it starts', { from: '2027-02-02', to: '2027-02-01' }, null, []],
] as const)('%s', (_, range, months, edges) => {
  expect(splitByMonth(range)).toEqual({ months, edges: edges.map(([from, to]) => ({ from, to })) })
})
