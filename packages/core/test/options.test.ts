import { describe, expect, it } from 'vitest'
import { activeGroups, allGroups, settleChoices } from '../src/index.ts'

const dressing = { id: 'dressing', options: [{ id: 'ranch' }] }
const side = { id: 'side', options: [{ id: 'salad', followUp: dressing }, { id: 'fries' }] }

describe('options inside options', () => {
  it('asks the inner group only once its option is chosen', () => {
    expect(activeGroups([side], new Set(['fries'])).map((g) => g.id)).toEqual(['side'])
    expect(activeGroups([side], new Set(['salad'])).map((g) => g.id)).toEqual(['side', 'dressing'])
  })

  it('knows every group there is, for looking up names and prices', () => {
    expect(allGroups([side, side]).map((g) => g.id)).toEqual(['side', 'dressing'])
  })
})

describe('choosing on a screen', () => {
  const option = (id: string, isDefault = false, followUp?: Group) => ({
    id,
    isDefault,
    soldOut: false,
    followUp,
  })
  interface Group {
    id: string
    max: number
    options: { id: string; isDefault: boolean; soldOut: boolean; followUp?: Group | undefined }[]
  }
  const dressing: Group = { id: 'dressing', max: 1, options: [option('ranch', true), option('lemon')] }
  const side: Group = { id: 'side', max: 1, options: [option('salad', true, dressing), option('fries')] }
  const ids = (list: { optionId: string }[]) => list.map((c) => c.optionId)

  it('starts with the usual answers, the inner ones too', () => {
    expect(ids(settleChoices([side], null, []))).toEqual(['salad', 'ranch'])
  })

  it('drops the inner answer with its option and asks again with it', () => {
    const fries = settleChoices(
      [side],
      [{ optionId: 'salad', qty: 1 }],
      [
        { optionId: 'fries', qty: 1 },
        { optionId: 'ranch', qty: 1 },
      ],
    )
    expect(ids(fries)).toEqual(['fries'])
    expect(ids(settleChoices([side], fries, [{ optionId: 'salad', qty: 1 }]))).toEqual(['salad', 'ranch'])
  })
})
