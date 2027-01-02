import type { MenuChange } from '@mubinflow/contracts'

/** A menu as it was published: enough to show what changed since, and to put it back. */
export interface MenuSnapshot {
  name: string
  nameAr: string | null
  channels: string[]
  branchIds: string[] | null
  schedule: unknown
  sections: {
    id: string
    name: string
    nameAr: string | null
    /** Missing in versions kept before sections had one. */
    style?: {
      note?: string | null
      noteAr?: string | null
      layout?: 'list' | 'grid' | 'framed'
      addGroupId?: string | null
      pictureFileId?: string | null
      featuredItemId?: string | null
      subgroups?: { name: string; nameAr?: string | null | undefined; itemIds: string[] }[]
    }
    items: { id: string; name: string; nameAr: string | null; priceFils: number }[]
  }[]
}

const settingsOf = (m: MenuSnapshot) => JSON.stringify([m.channels, m.branchIds, m.schedule])

const itemsOf = (m: MenuSnapshot) =>
  new Map(m.sections.flatMap((s) => s.items.map((i) => [i.id, i] as const)))

/** What a person would notice: dishes and sections that came or went, new prices and names. */
export function changesBetween(before: MenuSnapshot, after: MenuSnapshot): MenuChange[] {
  const changes: MenuChange[] = []
  const named = (kind: MenuChange['kind'], x: { name: string; nameAr: string | null }, more = {}) =>
    changes.push({ kind, name: x.name, nameAr: x.nameAr, ...more })
  if (before.name !== after.name || before.nameAr !== after.nameAr)
    named('renamed', after, { was: before.name })
  if (settingsOf(before) !== settingsOf(after)) named('settings', after)

  const oldSections = new Map(before.sections.map((s) => [s.id, s]))
  for (const section of after.sections) {
    const old = oldSections.get(section.id)
    if (!old) named('section_added', section)
    else if (old.name !== section.name || old.nameAr !== section.nameAr)
      named('renamed', section, { was: old.name })
  }
  const kept = new Set(after.sections.map((s) => s.id))
  for (const section of before.sections) if (!kept.has(section.id)) named('section_removed', section)

  const old = itemsOf(before)
  const now = itemsOf(after)
  for (const [id, item] of now) {
    const was = old.get(id)
    if (!was) named('added', item, { newFils: item.priceFils })
    else {
      if (was.priceFils !== item.priceFils) {
        named('price', item, { oldFils: was.priceFils, newFils: item.priceFils })
      }
      if (was.name !== item.name || was.nameAr !== item.nameAr) named('renamed', item, { was: was.name })
    }
  }
  for (const [id, item] of old) if (!now.has(id)) named('removed', item, { oldFils: item.priceFils })
  return changes
}
