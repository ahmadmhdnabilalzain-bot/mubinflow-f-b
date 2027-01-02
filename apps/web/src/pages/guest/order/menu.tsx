import type { GuestItem, GuestMenu } from '@mubinflow/contracts'
import { contained, containsText } from './allergens.ts'
import { NOTHING, verdict, type Wants } from './filter.ts'
import { useText } from './text.ts'
import { cx } from './ui.tsx'

/** Each place has its shape: the list a square, the dish's own sheet a wide one. */
export const picture = (id: string, width: 160 | 640) =>
  `/api/files/${id}?w=${width}&crop=${width === 160 ? 'square' : 'wide'}`

export function Menu({
  menu,
  wants = NOTHING,
  onPick,
}: {
  menu: GuestMenu
  wants?: Wants
  onPick: (item: GuestItem) => void
}) {
  const x = useText()
  const items = new Map(menu.items.map((i) => [i.id, i]))
  if (menu.sections.length === 0) return <p className="py-8 text-center">{x.t('menu.empty')}</p>
  // The small pictures in the list are credited together at the foot of the page.
  const credited = menu.items.filter((i) => i.imageFileId && i.pictureCredit)
  const said = new Map(menu.items.map((i) => [i.id, verdict(i, items, wants)]))
  const listed = [...new Set(menu.sections.flatMap((s) => s.itemIds))]
  const leftOut = listed.filter((id) => said.get(id) === 'hide').length
  const sections = menu.sections
    .map((s) => ({ ...s, itemIds: s.itemIds.filter((id) => said.get(id) !== 'hide') }))
    .filter((s) => s.itemIds.length > 0)
  return (
    <>
      <nav aria-label={x.t('menu.sections')} className="sticky top-0 z-10 -mx-3 bg-canvas px-3 py-2">
        <ul className="flex gap-2 overflow-x-auto">
          {sections.map((s) => (
            <li key={s.id} className="shrink-0">
              <a
                href={`#s-${s.id}`}
                className="flex min-h-11 items-center rounded-full border border-line bg-surface px-4 font-medium"
              >
                {x.name(s)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {leftOut > 0 && <p className="pb-2 text-ink-soft">{x.t('filter.left_out', { n: leftOut })}</p>}
      {sections.map((section) => (
        <section key={section.id} id={`s-${section.id}`} className="scroll-mt-16 pb-4">
          <h2 className="py-2 text-xl font-bold">{x.name(section)}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {section.itemIds.map((id) => {
              const item = items.get(id)
              return item ? (
                <li key={id}>
                  <Dish items={items} item={item} ask={said.get(id) === 'ask'} onPick={() => onPick(item)} />
                </li>
              ) : null
            })}
          </ul>
        </section>
      ))}
      {credited.length > 0 && (
        <footer className="pb-4 text-xs text-ink-soft">
          <h2 className="font-semibold">{x.t('photos')}</h2>
          <ul>
            {credited.map((i) => (
              <li key={i.id}>
                {x.name(i)}: <bdi>{i.pictureCredit}</bdi>
              </li>
            ))}
          </ul>
        </footer>
      )}
    </>
  )
}

function Dish({
  item,
  items,
  ask,
  onPick,
}: {
  item: GuestItem
  items: ReadonlyMap<string, GuestItem>
  /** Not known to be as they asked. */
  ask: boolean
  onPick: () => void
}) {
  const x = useText()
  const description = (x.lang === 'ar' && item.descriptionAr) || item.description
  const contains = containsText(x, contained(item, items))
  return (
    <button
      type="button"
      onClick={onPick}
      className={cx(
        'flex h-full w-full gap-3 rounded-card border border-line bg-surface p-3 text-start',
        item.soldOut && 'bg-sunken',
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-semibold">{x.name(item)}</span>
        {description && <span className="line-clamp-2 text-sm text-ink-soft">{description}</span>}
        {contains && <span className="text-sm text-ink-soft">{contains}</span>}
        {ask && <span className="text-sm font-semibold text-warn">{x.t('filter.ask')}</span>}
        <span className="mt-auto flex flex-wrap items-baseline gap-x-3 pt-1">
          <span className="font-semibold num">
            {item.askStaff === 'by_weight'
              ? x.t('per_kg', { price: x.money(item.priceFils) })
              : x.money(item.priceFils)}
          </span>
          {item.usualPriceFils !== null && (
            <s className="text-sm text-ink-soft num">{x.money(item.usualPriceFils)}</s>
          )}
          {item.calories !== null && (
            <span className="text-sm text-ink-soft num">{x.t('calories', { calories: item.calories })}</span>
          )}
          {item.soldOut && <span className="text-sm font-semibold">{x.t('sold_out')}</span>}
          {item.askStaff && <span className="text-sm font-semibold">{x.t(`ask.${item.askStaff}`)}</span>}
        </span>
      </span>
      {item.imageFileId && (
        <span className="grid w-20 shrink-0 justify-items-center gap-0.5">
          <img
            src={picture(item.imageFileId, 160)}
            alt=""
            loading="lazy"
            width={80}
            height={80}
            className="size-20 rounded-control object-cover"
          />
          {item.pictureMade && <span className="text-xs text-ink-soft">{x.t('picture_made_short')}</span>}
        </span>
      )}
    </button>
  )
}
