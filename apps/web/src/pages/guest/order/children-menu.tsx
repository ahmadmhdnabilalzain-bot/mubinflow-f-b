import type { GuestItem } from '@mubinflow/contracts'
import { picture } from './menu.tsx'
import { useText } from './text.ts'

/** The children's menu: big pictures a child can point at, and nothing else. Loaded when it is opened. */
export default function ChildrenMenu({
  items,
  onPick,
}: {
  items: readonly GuestItem[]
  onPick: (item: GuestItem) => void
}) {
  const x = useText()
  return (
    <ul className="grid grid-cols-2 gap-3 pb-4 sm:grid-cols-3">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            disabled={item.soldOut}
            onClick={() => onPick(item)}
            className="flex h-full w-full flex-col overflow-hidden rounded-card border border-line bg-surface text-start disabled:bg-sunken"
          >
            {item.imageFileId && (
              <img
                src={picture(item.imageFileId, 640)}
                alt=""
                loading="lazy"
                className="aspect-square w-full object-cover"
              />
            )}
            <span className="grid flex-1 content-between gap-1 p-3">
              <span className="text-xl font-bold">{x.name(item)}</span>
              <span className="font-semibold num">
                {item.soldOut ? x.t('sold_out') : x.money(item.priceFils)}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
