import type { GuestItem, GuestMenu } from '@mubinflow/contracts'
import { legendOf, menuPrice, type SignChoice, signsOf } from '@mubinflow/core'
import type { ReactNode } from 'react'
import { fileUrl } from '@/shared/api/client'
import { contained, containsText } from './allergens.ts'
import { orderable } from './choices.ts'
import { NOTHING, verdict, type Wants } from './filter.ts'
import { useText } from './text.ts'
import { cx } from './ui.tsx'

/** Each place has its shape: the list a square, the dish's own sheet a wide one. */
export const picture = (id: string, width: 160 | 640) =>
  `/api/files/${id}?w=${width}&crop=${width === 160 ? 'square' : 'wide'}`

export function Menu({
  menu,
  wants = NOTHING,
  basket,
  onPick,
}: {
  menu: GuestMenu
  wants?: Wants
  /** Left out where nothing can be ordered: there is no plus then. */
  basket?: Basket | undefined
  onPick: (item: GuestItem) => void
}) {
  const x = useText()
  const items = new Map(menu.items.map((i) => [i.id, i]))
  // Written as the branch writes its menus.
  const chosen: SignChoice[] = menu.style?.signs ?? []
  const price = (fils: number) => (menu.style ? menuPrice(fils, menu.style.price, x.lang) : x.money(fils))
  const legend = legendOf(menu.items, chosen)
  const note = (x.lang === 'ar' ? menu.style?.noteAr : menu.style?.noteEn) || menu.style?.noteEn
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
                <li
                  key={id}
                  className={cx('rounded-card border border-line bg-surface', item.soldOut && 'bg-sunken')}
                >
                  <Dish
                    items={items}
                    item={item}
                    ask={said.get(id) === 'ask'}
                    price={price}
                    signs={signsOf(item, chosen)}
                    logo={menu.style?.healthyLogoFileId ?? null}
                    onPick={() => onPick(item)}
                    add={basket && orderable(item) ? <Add item={item} basket={basket} /> : null}
                    edit={basket && orderable(item) ? <Edit item={item} basket={basket} /> : null}
                  />
                </li>
              ) : null
            })}
          </ul>
        </section>
      ))}
      {menu.dailyKcal && <p className="pb-4 text-sm text-ink-soft">{x.t('daily_kcal', menu.dailyKcal)}</p>}
      {(legend.length > 0 || note) && (
        <footer className="grid gap-1 border-t border-line py-3 text-sm text-ink-soft">
          {legend.length > 0 && (
            <p className="flex flex-wrap gap-x-3">
              {legend.map((s) => (
                <span key={s.sign}>
                  <bdi className="font-semibold">({s.letter})</bdi> {x.t(`sign.${s.sign}`)}
                </span>
              ))}
            </p>
          )}
          {note && <p>{note}</p>}
        </footer>
      )}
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
  price,
  signs,
  logo,
  onPick,
  add,
  edit,
}: {
  add: ReactNode
  edit: ReactNode
  item: GuestItem
  items: ReadonlyMap<string, GuestItem>
  price: (fils: number) => string
  signs: readonly SignChoice[]
  /** Not known to be as they asked. */
  ask: boolean
  logo: string | null
  onPick: () => void
}) {
  const x = useText()
  const description = (x.lang === 'ar' && item.descriptionAr) || item.description
  const contains = containsText(x, contained(item, items))
  return (
    <div className="flex h-full flex-wrap content-between items-start">
      <button
        type="button"
        onClick={onPick}
        className="flex min-w-0 flex-1 gap-3 self-stretch rounded-card p-3 text-start"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold">
            {x.name(item)}
            {signs.length > 0 && (
              <bdi className="ms-2 text-sm font-semibold text-ink-soft">
                {signs.map((s) => `(${s.letter})`).join(' ')}
              </bdi>
            )}
          </span>
          {/* In bold in the list itself, as Ras Al Khaimah asks. Used in every emirate. */}
          {(item.containsPork || item.containsAlcohol) && (
            <span className="text-sm font-bold uppercase">
              {[
                item.containsPork && x.t('mark.pork'),
                item.containsAlcohol && x.t('mark.alcohol'),
                x.t('mark.non_halal'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
          {description && <span className="line-clamp-2 text-sm text-ink-soft">{description}</span>}
          {contains && <span className="text-sm text-ink-soft">{contains}</span>}
          <Sizes item={item} price={price} />
          {ask && <span className="text-sm font-semibold text-warn">{x.t('filter.ask')}</span>}
          <span className="mt-auto flex flex-wrap items-baseline gap-x-3 pt-1">
            {/* The sizes above say the prices. With an offer the line stays, to show what it was. */}
            {(!listsSizes(item) || item.usualPriceFils !== null) && (
              <span className="font-semibold num">{priceWords(x, item, price)}</span>
            )}
            {item.usualPriceFils !== null && (
              <s className="text-sm text-ink-soft num">{price(item.usualPriceFils)}</s>
            )}
            {item.calories !== null && (
              <span className="text-sm text-ink-soft num">
                {x.t('calories', { calories: item.calories })}
              </span>
            )}
            {item.healthyApproved && logo && (
              <img src={fileUrl(logo, 96)} alt="" className="h-6 self-center" />
            )}
            {item.nutriMark && (
              <span className="text-sm text-ink-soft" dir="ltr">
                Nutri-Mark {item.nutriMark.toUpperCase()}
              </span>
            )}
            {item.perPerson && <span className="text-sm">{x.t('per_person')}</span>}
            {(item.minQty ?? 1) > 1 && (
              <span className="text-sm">{x.t('at_least', { min: item.minQty ?? 1 })}</span>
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
      {add}
      {edit}
    </div>
  )
}

export interface Basket {
  qty: (item: GuestItem) => number
  add: (item: GuestItem) => void
  more: (item: GuestItem) => void
  less: (item: GuestItem) => void
  edit: (item: GuestItem) => void
}

const ROUND = 'grid size-12 shrink-0 place-items-center rounded-control text-2xl font-semibold'

/** The plus stands beside the name and stays there. Once the dish is in, the number and a minus stand under it. */
function Add({ item, basket }: { item: GuestItem; basket: Basket }) {
  const x = useText()
  const qty = basket.qty(item)
  const name = x.name(item)
  return (
    <div className="flex shrink-0 flex-col items-center gap-1 pe-3 pt-3 pb-1">
      <button
        type="button"
        aria-label={x.t(qty === 0 ? 'add_dish' : 'more_of', { name })}
        disabled={qty >= 20}
        onClick={() => (qty === 0 ? basket.add(item) : basket.more(item))}
        className={cx(ROUND, 'bg-brand text-on-brand disabled:opacity-50')}
      >
        +
      </button>
      {qty > 0 && (
        <>
          <output aria-label={x.t('quantity')} className="text-lg font-semibold num">
            {qty}
          </output>
          <button
            type="button"
            aria-label={x.t('less_of', { name })}
            onClick={() => basket.less(item)}
            className={cx(ROUND, 'border border-line')}
          >
            −
          </button>
        </>
      )}
    </div>
  )
}

/** For options and a note, once the dish is in the basket. */
function Edit({ item, basket }: { item: GuestItem; basket: Basket }) {
  const x = useText()
  if (basket.qty(item) === 0) return null
  return (
    <div className="w-full px-3 pb-2">
      <button
        type="button"
        aria-label={x.t('edit_dish', { name: x.name(item) })}
        onClick={() => basket.edit(item)}
        className="min-h-12 pe-4 font-semibold text-brand underline underline-offset-2"
      >
        {x.t('edit')}
      </button>
    </div>
  )
}

/** "AED 12.00 / 100 g", "Market price", or the price alone. */
function priceWords(x: ReturnType<typeof useText>, item: GuestItem, price: (fils: number) => string): string {
  if (item.priced === false) return x.t('market_price')
  if (item.soldBy !== 'weight') return price(item.priceFils)
  return item.priceUnit === '100g'
    ? x.t('per_100g', { price: price(Math.round(item.priceFils / 10)) })
    : x.t('per_kg', { price: price(item.priceFils) })
}

const listsSizes = (item: GuestItem): boolean =>
  (item.groups.find((g) => g.kind === 'size')?.options.length ?? 0) > 1 &&
  item.priced !== false &&
  item.soldBy !== 'weight'

/** Every size with what it costs, side by side: half and full, glass and bottle, alone and as a meal. */
function Sizes({ item, price }: { item: GuestItem; price: (fils: number) => string }) {
  const x = useText()
  const size = item.groups.find((g) => g.kind === 'size')
  if (!size || !listsSizes(item)) return null
  return (
    <span className="flex flex-wrap gap-x-3 text-sm">
      {size.options.map((o) => (
        <span key={o.id}>
          {x.name(o)} <span className="num">{price(item.priceFils + o.priceFils)}</span>
        </span>
      ))}
    </span>
  )
}
