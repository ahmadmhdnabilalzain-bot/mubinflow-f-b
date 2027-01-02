import type { GuestItem, GuestMenu, GuestVisit } from '@mubinflow/contracts'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Brand, useBrand } from './brand.tsx'
import { ItemSheet } from './item-sheet.tsx'
import { Menu } from './menu.tsx'
import { useText } from './text.ts'
import { Button, Problem } from './ui.tsx'

/** The menu a phone saw last at this address, to look at without a connection. */
export interface SeenMenu {
  visit: GuestVisit
  menu: GuestMenu
  at: string
}

const key = () => `mf.guest.seen:${location.pathname}`

export function rememberMenu(visit: GuestVisit, menu: GuestMenu): void {
  try {
    localStorage.setItem(
      key(),
      JSON.stringify({ visit, menu, at: new Date().toISOString() } satisfies SeenMenu),
    )
  } catch {
    // A full or closed store: the page just needs a connection next time.
  }
}

export function seenMenu(): SeenMenu | null {
  try {
    return JSON.parse(localStorage.getItem(key()) ?? 'null') as SeenMenu | null
  } catch {
    return null
  }
}

const follow = (change: () => void) => {
  addEventListener('online', change)
  addEventListener('offline', change)
  return () => {
    removeEventListener('online', change)
    removeEventListener('offline', change)
  }
}

/** Whether the phone says it has a connection. */
export const useOnline = () => useSyncExternalStore(follow, () => navigator.onLine)

/** The kept menu, clearly dated, with nothing that could look like ordering. */
export function OfflineMenu({ seen }: { seen: SeenMenu }) {
  const x = useText()
  const [picked, setPicked] = useState<GuestItem | null>(null)
  useBrand(seen.visit.brand)
  // Back with a connection: load the real page.
  useEffect(() => follow(() => navigator.onLine && location.reload()), [])
  return (
    <div className="grid grid-cols-1 gap-2">
      <header className="flex items-center gap-3">
        <Brand brand={seen.visit.brand} />
        <h1 className="text-2xl font-bold">{x.name(seen.visit)}</h1>
      </header>
      <Problem>{x.t('offline.menu', { when: x.dateTime(seen.at) })}</Problem>
      <Button wide onClick={() => location.reload()}>
        {x.t('again')}
      </Button>
      <Menu menu={seen.menu} onPick={setPicked} />
      {picked && (
        <ItemSheet
          menu={seen.menu}
          item={picked}
          allergies={[]}
          canOrder={false}
          onClose={() => setPicked(null)}
          onAdd={() => setPicked(null)}
        />
      )}
    </div>
  )
}
