import { orderingApi, type SellableItem, type SellableMenu } from '@mubinflow/contracts'
import { dishNotes, localDate } from '@mubinflow/core'
import { Search } from 'lucide-react'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { EmptyState } from '@/shared/ui'
import { Chip } from './choice-chip.tsx'
import { searchDishes } from './dish-search.ts'
import { useTypingGoesTo } from './typing.ts'

const POPULAR = 'popular'

export function MenuPane({
  menu,
  items,
  counts,
  onPick,
  onDone,
}: {
  menu: SellableMenu
  items: ReadonlyMap<string, SellableItem>
  /** How many of each item wait to be sent. */
  counts: ReadonlyMap<string, number>
  onPick: (item: SellableItem) => void
  /** Enter with nothing typed: what comes after the last dish, for a sale made by keyboard. */
  onDone?: (() => void) | undefined
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const { lang } = useI18n()
  const today = localDate(new Date())
  const popular = useApi(orderingApi.popularItems)
  const settings = useApi(orderingApi.settings)
  const [search, setSearch] = useState('')
  const field = useTypingGoesTo<HTMLInputElement>()
  const [chosen, setChosen] = useState<string | null>(null)

  const sections = menu.menus.flatMap((m) => m.sections).filter((s) => s.itemIds.length > 0)
  // What the venue chose comes first, then what sells most. Where it asked for this hour's sellers, those lead.
  const picked = settings.data?.favouriteItemIds ?? []
  const hourly = settings.data?.popularThisHour ?? false
  const sellers = popular.data ?? []
  const favourites = [...new Set(hourly ? [...sellers, ...picked] : [...picked, ...sellers])].filter((id) =>
    items.has(id),
  )
  const current = chosen ?? (favourites.length ? POPULAR : sections[0]?.id)
  const needle = search.trim()
  const onTheMenu = menu.items.filter((i) => sections.some((s) => s.itemIds.includes(i.id)))
  const found = searchDishes(onTheMenu, needle)
  const ids = needle
    ? found.map((i) => i.id)
    : current === POPULAR
      ? favourites
      : (sections.find((s) => s.id === current)?.itemIds ?? [])

  // The offers that are on, so that nobody is surprised when the price goes back.
  const offers = [...new Map(menu.items.flatMap((i) => (i.offer ? [[i.offer.name, i.offer]] : []))).values()]

  if (sections.length === 0) {
    return <EmptyState title={t('menu.empty')} body={t('menu.empty_hint')} />
  }
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      <label className="relative block">
        <span className="sr-only">{t('menu.search')}</span>
        <Search
          className="pointer-events-none absolute inset-y-0 start-4 my-auto size-5 text-ink-soft"
          aria-hidden
        />
        <input
          ref={field}
          type="search"
          value={search}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // The scanner took this one, as a scale label or a guest's card: what it typed here is not a search.
            if (e.defaultPrevented) return setSearch('')
            e.preventDefault()
            const first = found.find((i) => !i.soldOut)
            // A scanner ends what it read with Enter: its number is the first found.
            if (first) {
              onPick(first)
              setSearch('')
            } else if (!needle) onDone?.()
            // Nothing matches: what is typed or scanned next takes its place instead of joining it.
            else e.currentTarget.select()
          }}
          onChange={(e) => setSearch(e.target.value)}
          data-scans
          placeholder={t('menu.search')}
          className="min-h-14 w-full rounded-control border border-line bg-surface ps-12 pe-4 text-lg"
        />
      </label>
      {!needle && (
        <fieldset className="flex min-w-0 shrink-0 gap-2 overflow-x-auto pb-1">
          <legend className="sr-only">{t('menu.sections')}</legend>
          {favourites.length > 0 && (
            <Chip on={current === POPULAR} onClick={() => setChosen(POPULAR)}>
              {t(
                hourly
                  ? 'menu.this_hour'
                  : picked.some((id) => items.has(id))
                    ? 'menu.favourites'
                    : 'menu.popular',
              )}
            </Chip>
          )}
          {sections.map((s) => (
            <Chip key={s.id} on={current === s.id} onClick={() => setChosen(s.id)}>
              <span className="whitespace-nowrap">{localName(s)}</span>
            </Chip>
          ))}
        </fieldset>
      )}
      {offers.map((offer) => (
        <p key={offer.name} role="status" className="rounded-control bg-warn-soft px-3 py-2 font-semibold">
          {offer.until
            ? t('menu.offer_until', { name: localName(offer), time: format.time(offer.until) })
            : localName(offer)}
        </p>
      ))}
      <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
        {ids.map((id) => {
          const item = items.get(id)
          if (!item) return null
          const count = counts.get(id)
          return (
            <li key={id} className="grid">
              <button
                type="button"
                disabled={item.soldOut}
                onClick={() => onPick(item)}
                className={cx(
                  'flex min-h-24 flex-col items-start justify-between gap-1 rounded-card border bg-surface p-3 text-start select-none active:bg-brand-soft disabled:opacity-50',
                  count ? 'border-brand border-2' : 'border-line',
                )}
              >
                <span className="flex w-full items-start justify-between gap-1">
                  <span className="line-clamp-2 font-medium">{localName(item)}</span>
                  {count ? (
                    <span className="rounded-full bg-brand px-2 text-sm font-semibold text-on-brand num">
                      {count}
                    </span>
                  ) : null}
                </span>
                <span className="text-sm text-ink-soft num">
                  {item.soldOut
                    ? item.notYet
                      ? // It did not run out: say from when it is served.
                        dishNotes(
                          { servedFrom: item.servedFrom, availableFrom: item.availableFrom },
                          today,
                          lang,
                        ).join(' · ')
                      : t('menu.sold_out')
                    : item.soldBy === 'open'
                      ? t('menu.open_price')
                      : item.priced === false
                        ? t('menu.market_price')
                        : format.amount(
                            item.priceUnit === '100g' ? Math.round(item.priceFils / 10) : item.priceFils,
                          )}
                  {!item.soldOut && item.usualPriceFils !== null && (
                    <s className="ms-2">{format.amount(item.usualPriceFils)}</s>
                  )}
                  {item.soldBy === 'weight' &&
                    item.priced !== false &&
                    (item.priceUnit === '100g' ? ` ${t('menu.per_100g')}` : ` / ${t('menu.kg')}`)}
                  {item.perPerson && ` ${t('menu.per_person')}`}
                  {(item.minQty ?? 1) > 1 && ` · ${t('sheet.at_least', { min: item.minQty ?? 1 })}`}
                </span>
                {!item.soldOut && item.remaining !== null && (
                  <span className="text-sm font-semibold text-warn">
                    {t('menu.left', { count: Math.max(0, item.remaining - (count ?? 0)) })}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
