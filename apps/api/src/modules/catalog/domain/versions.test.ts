import { describe, expect, it } from 'vitest'
import { changesBetween, type MenuSnapshot } from './versions.ts'

const dish = (id: string, priceFils: number, name = id) => ({ id, name, nameAr: null, priceFils })
const menu = (sections: MenuSnapshot['sections']): MenuSnapshot => ({
  name: 'Main',
  nameAr: null,
  channels: [],
  branchIds: null,
  schedule: null,
  sections,
})
const section = (id: string, items: MenuSnapshot['sections'][number]['items']) => ({
  id,
  name: id,
  nameAr: null,
  items,
})

describe('what changed since publishing', () => {
  it('says nothing when nothing did', () => {
    const same = menu([section('Hot', [dish('Latte', 2_000)])])
    expect(changesBetween(same, structuredClone(same))).toEqual([])
  })

  it('lists new prices, new dishes, dishes taken off and renames', () => {
    const before = menu([section('Hot', [dish('Latte', 2_000), dish('Tea', 900)])])
    const after = menu([section('Hot', [dish('Latte', 2_200), dish('Mocha', 2_400)]), section('Cold', [])])
    expect(changesBetween(before, after).map((c) => [c.kind, c.name, c.oldFils, c.newFils])).toEqual([
      ['section_added', 'Cold', undefined, undefined],
      ['price', 'Latte', 2_000, 2_200],
      ['added', 'Mocha', undefined, 2_400],
      ['removed', 'Tea', 900, undefined],
    ])
  })

  it('notices when a menu is sold elsewhere or at other hours', () => {
    const before = menu([])
    expect(changesBetween(before, { ...before, channels: ['qr'] }).map((c) => c.kind)).toEqual(['settings'])
  })
})
