import type { GuestItem, GuestMenu } from '@mubinflow/contracts'
import {
  bySubgroup,
  dishNotes,
  drinkLine,
  feeSentence,
  legendOf,
  menuPrice,
  menuWord,
  priceGrid,
  type SignChoice,
  signsOf,
} from '@mubinflow/core'

import { Fragment, type ReactNode } from 'react'

import { contained, containsText } from './allergens.ts'
import { orderable } from './choices.ts'
import { NOTHING, verdict, type Wants } from './filter.ts'
import { useGuide } from './guide.tsx'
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
  const today = menu.today ?? ''
  const both = menu.style?.bothLanguages ?? false
  // Approved names in the venue's third language, written beside the others.
  const thirds = menu.translations?.[menu.style?.thirdLanguage ?? ''] ?? {}
  const highlight =
    (x.lang === 'ar' ? menu.style?.highlightAr : menu.style?.highlightEn) || menu.style?.highlightEn
  // The service charge and the municipality fee have sentences of their own, above the menu.
  const fees = menu.fees && feeSentence({ ...menu.fees, serviceChargeBp: 0, municipalityFeeBp: 0 }, x.lang)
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
      {highlight && (
        <p className="mb-3 rounded-card border-2 border-brand p-3 text-center font-semibold">{highlight}</p>
      )}
      {sections.map((section) => {
        const own = section.itemIds.flatMap((id) => items.get(id) ?? [])
        const note = (x.lang === 'ar' ? section.noteAr : section.note) || section.note
        const grid =
          section.layout === 'grid' ? priceGrid(own.map((i) => ({ id: i.id, sizes: sizesOf(i) }))) : null
        const dish = (item: GuestItem, big = false) => (
          <Dish
            items={items}
            item={item}
            big={big}
            both={both}
            third={thirds[item.id]?.name}
            today={today}
            ask={said.get(item.id) === 'ask'}
            price={price}
            signs={signsOf(item, chosen)}
            logo={menu.style?.healthyLogoFileId ?? null}
            onPick={() => onPick(item)}
            add={basket && orderable(item) ? <Add item={item} basket={basket} /> : null}
            edit={basket && orderable(item) ? <Edit item={item} basket={basket} /> : null}
          />
        )
        return (
          <section
            key={section.id}
            id={`s-${section.id}`}
            className={cx(
              'scroll-mt-16 pb-4',
              section.layout === 'framed' && 'mb-3 rounded-card border-2 border-ink px-2',
            )}
          >
            <h2 className="pt-2 text-xl font-bold">
              {x.name(section)}
              {both && <Other item={section} />}
              <Third name={thirds[section.id]?.name} />
            </h2>
            {note && <p className="text-sm text-ink-soft">{note}</p>}
            {section.adds && (
              <p className="text-sm font-medium">
                {menuWord('add', x.lang)}{' '}
                {section.adds.map((a) => `${x.name(a)} ${price(a.priceFils)}`).join(' · ')}
              </p>
            )}
            {section.pictureFileId && (
              <figure className="relative mt-2">
                <img
                  src={picture(section.pictureFileId, 640)}
                  alt=""
                  loading="lazy"
                  className="w-full rounded-card"
                />
                <figcaption className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-x-3 rounded-b-card bg-ink/70 p-2 text-sm font-semibold text-canvas">
                  {own.map((i) => (
                    <span key={i.id}>{x.name(i)}</span>
                  ))}
                </figcaption>
              </figure>
            )}
            {bySubgroup(own, section.subgroups).map((part) => (
              <Fragment key={part.heading?.name ?? ''}>
                {part.heading && <h3 className="pt-3 font-bold">{x.name(asNamed(part.heading))}</h3>}
                {grid && part.dishes.some((i) => grid.rows.has(i.id)) && (
                  <table className="mt-2 w-full border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-ink">
                        <td />
                        {grid.columns.map((c) => (
                          <th key={c.name} scope="col" className="px-1 py-1 text-end font-semibold">
                            {x.name(c)}
                          </th>
                        ))}
                        {basket && <td />}
                      </tr>
                    </thead>
                    <tbody>
                      {part.dishes
                        .filter((i) => grid.rows.has(i.id))
                        .map((item) => (
                          <tr key={item.id} className="border-b border-line">
                            <th scope="row" className="text-start font-medium">
                              <button
                                type="button"
                                className="min-h-11 w-full text-start"
                                onClick={() => onPick(item)}
                              >
                                {item.dishNumber && <span className="me-1.5">{item.dishNumber}.</span>}
                                {x.name(item)}
                                {both && <Other item={item} />}
                                <Third name={thirds[item.id]?.name} />
                              </button>
                            </th>
                            {grid.rows.get(item.id)?.map((fils, at) => (
                              <td
                                key={grid.columns[at]?.name}
                                className="whitespace-nowrap px-1 text-end num"
                              >
                                {fils === null ? '' : price(fils)}
                              </td>
                            ))}
                            {basket && <td>{orderable(item) && <Add item={item} basket={basket} />}</td>}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                )}
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {part.dishes
                    .filter((i) => !grid?.rows.has(i.id))
                    .sort(
                      (a, b) =>
                        Number(b.id === section.featuredItemId) - Number(a.id === section.featuredItemId),
                    )
                    .map((item) => {
                      const big = item.id === section.featuredItemId
                      return (
                        <li
                          key={item.id}
                          className={cx(
                            'rounded-card border border-line bg-surface',
                            big && 'border-2 sm:col-span-2',
                            item.soldOut && 'bg-sunken',
                          )}
                        >
                          {dish(item, big)}
                        </li>
                      )
                    })}
                </ul>
              </Fragment>
            ))}
          </section>
        )
      })}
      {menu.items.some((i) => i.raw) && <p className="pb-3 text-sm">{menuWord('rawWarning', x.lang)}</p>}
      {fees && <p className="pb-3 text-sm text-ink-soft">{fees}</p>}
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
  big,
  both,
  third,
  logo,
  today,
  onPick,
  add,
  edit,
}: {
  add: ReactNode
  edit: ReactNode
  /** The one dish of its section shown large. */
  big: boolean
  both: boolean
  third: string | undefined
  today: string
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
  const approx = useGuide()
  const description = (x.lang === 'ar' && item.descriptionAr) || item.description
  const contains = containsText(x, contained(item, items))
  const extras = item.groups.filter((g) => g.onMenu).flatMap((g) => g.options)
  return (
    <div className="flex h-full flex-wrap content-between items-start">
      <button
        type="button"
        onClick={onPick}
        className={cx(
          'flex min-w-0 flex-1 gap-3 self-stretch rounded-card p-3 text-start',
          big && 'flex-col-reverse',
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cx('font-semibold', big && 'text-xl')}>
            {item.dishNumber && <span className="me-1.5">{item.dishNumber}.</span>}
            {x.name(item)}
            {item.isNew && (
              <span className="ms-2 rounded-full bg-brand-soft px-2 text-xs font-bold">
                {menuWord('new', x.lang)}
              </span>
            )}
            {signs.length > 0 && (
              <bdi className="ms-2 text-sm font-semibold text-ink-soft">
                {signs.map((s) => `(${s.letter})`).join(' ')}
              </bdi>
            )}
            {both && <Other item={item} />}
            <Third name={third} />
          </span>
          {drinkLine(item, x.lang) && (
            <span className="text-sm text-ink-soft">{drinkLine(item, x.lang)}</span>
          )}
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
          {both && item.description && item.descriptionAr && (
            <bdi className="line-clamp-2 text-sm text-ink-soft">
              {x.lang === 'ar' ? item.description : item.descriptionAr}
            </bdi>
          )}
          {contains && <span className="text-sm text-ink-soft">{contains}</span>}
          <Sizes item={item} price={price} />
          {item.raw && <span className="text-sm font-semibold">{menuWord('raw', x.lang)}</span>}
          {extras.length > 0 && (
            <span className="text-sm font-medium">
              {extras.map((o) => `${x.name(o)} +${price(o.priceFils)}`).join(' · ')}
            </span>
          )}
          {dishNotes(item, today, x.lang).map((note) => (
            <span key={note} className="text-sm">
              {note}
            </span>
          ))}
          {ask && <span className="text-sm font-semibold text-warn">{x.t('filter.ask')}</span>}
          <span className="mt-auto flex flex-wrap items-baseline gap-x-3 pt-1">
            {/* The sizes above say the prices. With an offer the line stays, to show what it was. */}
            {(!listsSizes(item) || item.usualPriceFils !== null) && (
              <span className="font-semibold num">{priceWords(x, item, price)}</span>
            )}
            {item.priced !== false && item.soldBy !== 'weight' && approx(item.priceFils) && (
              <bdi className="text-sm text-ink-soft num">{approx(item.priceFils)}</bdi>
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
              <img src={`/api/files/${logo}?w=160`} alt="" className="h-6 self-center" />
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
            {/* One not served yet says from when, above: it did not run out. */}
            {item.soldOut && !item.notYet && <span className="text-sm font-semibold">{x.t('sold_out')}</span>}
            {item.askStaff && <span className="text-sm font-semibold">{x.t(`ask.${item.askStaff}`)}</span>}
          </span>
        </span>
        {item.imageFileId && (
          <span className={cx('grid shrink-0 justify-items-center gap-0.5', big ? 'w-full' : 'w-20')}>
            <img
              src={picture(item.imageFileId, big ? 640 : 160)}
              alt=""
              loading="lazy"
              width={80}
              height={80}
              className={cx('rounded-control object-cover', big ? 'h-auto w-full' : 'size-20')}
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

const sizesOf = (item: GuestItem) => {
  const size = item.groups.find((g) => g.kind === 'size')
  if (!size || item.priced === false || item.soldBy === 'weight') return []
  return size.options.map((o) => ({
    name: o.name,
    nameAr: o.nameAr,
    priceFils: item.priceFils + o.priceFils,
  }))
}

/** The name in the language the page is not in, on a menu that shows both. */
function Other({ item }: { item: { name: string; nameAr: string | null } }) {
  const x = useText()
  const other = x.lang === 'ar' ? item.name : item.nameAr
  return other ? <bdi className="block font-medium text-ink-soft">{other}</bdi> : null
}

const asNamed = (heading: { name: string; nameAr?: string | null | undefined }) => ({
  name: heading.name,
  nameAr: heading.nameAr ?? null,
})

const Third = ({ name }: { name: string | undefined }) =>
  name ? <bdi className="block text-sm font-medium text-ink-soft">{name}</bdi> : null
