import { describe, expect, it } from 'vitest'
import { pulseWeeks } from './pulse.ts'

const answers = (week: string, ...list: string[]) => list.map((answer) => ({ week, answer }))

describe('how the shifts felt', () => {
  it('shows a finished week only from five answers, and never the running one', () => {
    const weeks = pulseWeeks(
      '2027-03-15',
      [
        ...answers('2027-03-15', 'hard', 'hard', 'hard', 'hard', 'hard'),
        ...answers('2027-03-08', 'good', 'good', 'okay', 'hard', 'hard'),
        ...answers('2027-03-01', 'good', 'good', 'good', 'good'),
      ],
      2,
    )
    expect(weeks).toEqual([
      { week: '2027-03-08', answers: { good: 2, okay: 1, hard: 2 } },
      { week: '2027-03-01', answers: null },
    ])
  })
})
