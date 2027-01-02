import { VenueType } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { equipmentFor } from './equipment.ts'

const need = (types: Parameters<typeof equipmentFor>[0], device: string) =>
  equipmentFor(types).find((e) => e.device === device)?.need

describe('what a venue needs', () => {
  it('gives every kind of venue a till, a printer and a router', () => {
    for (const type of VenueType.options) {
      for (const device of ['till', 'printer', 'router']) expect(need([type], device)).toBe('needed')
    }
  })

  it('asks for what the kind of venue calls for', () => {
    expect(need(['bakery'], 'scale')).toBe('needed')
    expect(need(['restaurant'], 'scale')).toBeUndefined()
    expect(need(['cloud_kitchen'], 'drawer')).toBe('useful')
    expect(need(['nightclub'], 'server')).toBe('needed')
    // A venue of two kinds takes the stronger of the two.
    expect(need(['cloud_kitchen', 'cafe'], 'drawer')).toBe('needed')
  })
})
