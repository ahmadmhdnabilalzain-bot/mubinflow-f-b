import type { MenuBoardView } from '@mubinflow/contracts'

type Section = MenuBoardView['sections'][number]
export interface BoardPart extends Section {
  /** Carried on from the page before. */
  continued: boolean
}

/** Cuts the menu into pages of so many lines. A section's heading takes a line and never ends a page. */
export function paginate(sections: readonly Section[], lines: number): BoardPart[][] {
  const pages: BoardPart[][] = []
  let page: BoardPart[] = []
  let free = lines
  const turn = () => {
    if (page.length) pages.push(page)
    page = []
    free = lines
  }
  for (const section of sections) {
    let rest = section.items
    let continued = false
    while (rest.length > 0) {
      if (free < 2) turn()
      const items = rest.slice(0, free - 1)
      page.push({ ...section, items, continued })
      free -= items.length + 1
      rest = rest.slice(items.length)
      continued = true
    }
  }
  turn()
  return pages
}

/**
 * What one screen shows at a moment. Screens side by side turn together, by the clock, and show pages that follow
 * each other. "turns" goes through the whole menu in English, then in Arabic.
 */
export function boardMoment(input: {
  pages: number
  screens: number
  position: number
  pageSeconds: number
  language: 'en' | 'ar' | 'side' | 'turns'
  at: number
}): { page: number; language: 'en' | 'ar' | 'side' } {
  const { pages, screens, position, pageSeconds, language, at } = input
  const turn = Math.floor(at / (pageSeconds * 1000))
  const rounds = Math.max(1, Math.ceil(pages / Math.max(1, screens)))
  const page = pages === 0 ? 0 : ((turn % rounds) * Math.max(1, screens) + position) % pages
  if (language !== 'turns') return { page, language }
  return { page, language: Math.floor(turn / rounds) % 2 === 0 ? 'en' : 'ar' }
}
