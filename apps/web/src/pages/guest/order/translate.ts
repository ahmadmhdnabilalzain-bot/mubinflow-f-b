import type { GuestMenu } from '@mubinflow/contracts'

/**
 * The menu with approved names and descriptions put in place of the English ones. What has none stays English, so the
 * Arabic fields are emptied: a page in another language never mixes Arabic in.
 */
export function translateMenu(menu: GuestMenu, lang: string): GuestMenu {
  const texts = menu.translations?.[lang] ?? {}
  const named = <T extends { id: string; name: string; nameAr: string | null }>(thing: T): T => ({
    ...thing,
    name: texts[thing.id]?.name ?? thing.name,
    nameAr: null,
  })
  return {
    ...menu,
    // The page is in one further language now: none is written beside it.
    ...(menu.style ? { style: { ...menu.style, thirdLanguage: null } } : {}),
    sections: menu.sections.map(named),
    items: menu.items.map((item) => ({
      ...named(item),
      description: texts[item.id]?.description ?? item.description,
      descriptionAr: null,
      groups: item.groups.map((group) => ({ ...named(group), options: group.options.map(named) })),
    })),
  }
}
