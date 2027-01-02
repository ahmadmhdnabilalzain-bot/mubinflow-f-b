import { describe, expect, it } from 'vitest'
import { judge, LEAST_DAYS } from './compare.ts'

const days = (value: number, n = 14) => Array.from({ length: n }, () => value)
const around = (value: number, spread: number, n = 14) =>
  Array.from({ length: n }, (_, i) => value + (i % 2 ? spread : -spread))

describe('did it get better', () => {
  it('says up or down when the difference is more than chance and worth acting on', () => {
    expect(judge(around(1_000, 50), around(1_300, 50))).toMatchObject({ verdict: 'up', changeBp: 3_000 })
    expect(judge(around(1_000, 50), around(800, 50))).toMatchObject({ verdict: 'down', changeBp: -2_000 })
  })

  it('says the same only when it is sure', () => {
    expect(judge(around(1_000, 30), around(1_010, 30))).toMatchObject({ verdict: 'same' })
    expect(judge(around(1_000, 900), around(1_100, 900))).toMatchObject({
      verdict: 'unclear',
      because: 'noisy',
    })
  })

  it('says nothing from too few days or from nothing', () => {
    expect(judge(days(10, LEAST_DAYS - 1), days(90))).toMatchObject({ because: 'few_days' })
    expect(judge(days(0), days(5))).toMatchObject({ because: 'nothing_before', changeBp: null })
  })

  it('takes out what the whole business did over the same time', () => {
    // A dish sold half as much again, while everything else did too.
    expect(judge(around(1_000, 20), around(1_500, 30), 1.5)).toMatchObject({
      verdict: 'same',
      changeBp: 0,
      afterPerDay: 1_500,
    })
  })
})
