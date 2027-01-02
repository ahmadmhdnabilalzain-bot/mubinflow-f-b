import { describe, expect, it } from 'vitest'
import { readDate, readDirhams, readJob } from './import.ts'

describe('reading a staff list', () => {
  it('knows a job by its English or Arabic name', () => {
    expect(
      ['Waiter', 'KITCHEN HELPER', 'kitchen_helper', 'Waitress', 'نادل', 'أمين صندوق'].map(readJob),
    ).toEqual(['waiter', 'kitchen_helper', 'kitchen_helper', 'waiter', 'waiter', 'cashier'])
    expect(readJob('astronaut')).toBeNull()
  })

  it('reads dates written day first and refuses days that do not exist', () => {
    expect(readDate('31/01/2027')).toBe('2027-01-31')
    expect(readDate('2027-1-5')).toBe('2027-01-05')
    expect(readDate('05.02.2027')).toBe('2027-02-05')
    expect(readDate('31/02/2027')).toBeNull()
    expect(readDate('tomorrow')).toBeNull()
  })

  it('reads money as typed', () => {
    expect(readDirhams('AED 2,500')).toBe(250_000)
    expect(readDirhams('2500.5')).toBe(250_050)
    expect(readDirhams('-5')).toBeNull()
    expect(readDirhams('a lot')).toBeNull()
  })
})
