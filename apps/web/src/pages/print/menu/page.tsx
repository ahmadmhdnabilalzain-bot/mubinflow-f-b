import { catalogApi, type MenuStyle, type PrintableMenu } from '@mubinflow/contracts'
import {
  bySubgroup,
  dishNotes,
  drinkLine,
  feeSentence,
  formatAed,
  legendOf,
  menuPrice,
  menuWord,
  priceGrid,
  scheduleWords,
  signsOf,
} from '@mubinflow/core'
import { Fragment } from 'react'
import { useParams } from 'react-router'
import { fileUrl, useApi } from '@/shared/api'
import ar from '@/shared/i18n/locales/catalog/ar.json'
import en from '@/shared/i18n/locales/catalog/en.json'
import { PrintButton, QueryView } from '@/shared/ui'

type Dish = PrintableMenu['sections'][number]['items'][number]
const EN = en as Record<string, string>
const AR = ar as Record<string, string>

/** Paper carries both languages at once, whatever language the person printing it works in. */
function Both({ en: english, ar: arabic, className }: { en: string; ar: string | null; className?: string }) {
  return (
    <span className={`flex flex-wrap justify-between gap-x-6 ${className ?? ''}`}>
      <span lang="en" dir="ltr">
        {english}
      </span>
      {arabic && (
        <span lang="ar" dir="rtl">
          {arabic}
        </span>
      )}
    </span>
  )
}

const text = (key: string, params: Record<string, number | string> = {}) => {
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (all, k: string) => String(params[k] ?? all))
  return { en: fill(EN[key] ?? key), ar: fill(AR[key] ?? key) }
}

export default function PrintMenuPage() {
  const { id = '' } = useParams()
  const menu = useApi(catalogApi.printableMenu, { params: { id } })
  return <QueryView query={menu}>{(data) => <Sheet menu={data} />}</QueryView>
}

function Sheet({ menu }: { menu: PrintableMenu }) {
  const hasPork = menu.sections.some((s) => s.pork)
  const today = menu.today ?? ''
  return (
    <main className="mx-auto grid max-w-3xl gap-6 bg-white p-6 text-black">
      <div className="flex justify-end" data-no-print>
        <PrintButton />
      </div>
      <header className="grid justify-items-center gap-2 text-center">
        {menu.logoFileId && (
          <img src={fileUrl(menu.logoFileId, 320)} alt="" className="h-20 object-contain" />
        )}
        <h1 className="text-3xl font-semibold">
          <span dir="ltr">{menu.brandName}</span>
          {menu.brandNameAr && (
            <span lang="ar" dir="rtl" className="block">
              {menu.brandNameAr}
            </span>
          )}
        </h1>
        <p className="flex flex-wrap justify-center gap-x-3 text-lg">
          <span dir="ltr">{menu.name}</span>
          {menu.nameAr && (
            <>
              <span aria-hidden>·</span>
              <span lang="ar" dir="rtl">
                {menu.nameAr}
              </span>
            </>
          )}
        </p>
        {scheduleWords(menu.schedule, today, 'en') && (
          <Both
            en={scheduleWords(menu.schedule, today, 'en')}
            ar={scheduleWords(menu.schedule, today, 'ar')}
            className="justify-center text-sm"
          />
        )}
      </header>
      {(menu.style?.highlightEn || menu.style?.highlightAr) && (
        <div className="border-2 border-black p-2 text-center text-lg font-semibold">
          <Both
            en={menu.style.highlightEn ?? ''}
            ar={menu.style.highlightAr ?? null}
            className="justify-center"
          />
        </div>
      )}
      <div className="border-y border-black py-2 text-sm">
        {menu.fees ? (
          // The service charge has a line of its own below.
          <Both
            en={feeSentence({ ...menu.fees, serviceChargeBp: 0, municipalityFeeBp: 0 }, 'en')}
            ar={feeSentence({ ...menu.fees, serviceChargeBp: 0, municipalityFeeBp: 0 }, 'ar')}
          />
        ) : (
          <Both {...text('print.vat')} />
        )}
        <Both {...text('print.allergy')} />
        {hasPork && <Both {...text('print.pork_apart')} className="font-bold" />}
        {menu.serviceChargeBp > 0 && (
          <Both {...text('print.service', { percent: menu.serviceChargeBp / 100 })} className="font-bold" />
        )}
        {menu.municipalityFeeBp > 0 && (
          <Both
            {...text(menu.feeInPrices ? 'print.fee_included' : 'print.fee_added', {
              percent: menu.municipalityFeeBp / 100,
            })}
            className="font-bold"
          />
        )}
        {menu.minimumChargeFils !== null && menu.minimumChargeFils > 0 && (
          <Both
            {...text('print.minimum', { amount: formatAed(menu.minimumChargeFils) })}
            className="font-bold"
          />
        )}
      </div>
      {menu.sections.map((section) => (
        <Section key={`${section.id}-${section.pork}`} section={section} style={menu.style} today={today} />
      ))}
      {menu.sections.some((s) => s.items.some((d) => d.raw)) && (
        <Both en={menuWord('rawWarning', 'en')} ar={menuWord('rawWarning', 'ar')} className="text-sm" />
      )}
      <Foot menu={menu} />
      {menu.dailyKcal && (
        <footer className="border-t border-black pt-2 text-sm">
          <Both {...text('print.daily', menu.dailyKcal)} />
        </footer>
      )}
    </main>
  )
}

type Section = PrintableMenu['sections'][number]

/** "AED 48.00", "48 / 100 g" and the like, as this venue writes prices. */
function priceOf(dish: Dish, fils: number, style: MenuStyle | undefined) {
  // Paper outlives the day, so a market price is named and no figure printed.
  if (dish.marketPrice) return 'Market price · سعر السوق'
  const per100 = dish.soldBy === 'weight' && dish.priceUnit === '100g'
  const figure = menuPrice(per100 ? Math.round(fils / 10) : fils, style?.price ?? 'decimals')
  if (dish.soldBy !== 'weight') return figure
  // Written as menus write it: 850/kg.
  const gap = style?.price === 'number' ? '' : ' '
  return `${figure}${gap}/${gap}${per100 ? '100 g' : 'kg'}`
}

function Section({
  section,
  style,
  today,
}: {
  section: Section
  style: MenuStyle | undefined
  today: string
}) {
  const grid =
    section.layout === 'grid'
      ? priceGrid(section.items.map((d) => ({ id: d.id, sizes: d.marketPrice ? [] : d.sizes })))
      : null
  /** The dish shown big comes first among those under its heading. */
  const inOrder = (dishes: readonly Dish[]) =>
    [...dishes].sort(
      (a, b) => Number(b.id === section.featuredItemId) - Number(a.id === section.featuredItemId),
    )
  return (
    <section
      className={`grid gap-3 ${section.layout === 'framed' ? 'border-4 border-double border-black p-3' : ''}`}
    >
      <h2 className="border-b border-black pb-1 text-xl font-semibold">
        <Both en={section.name} ar={section.nameAr} />
        {section.third && <bdi className="block text-base font-normal">{section.third}</bdi>}
        {section.pork && <Both {...text('mark.pork')} className="text-base font-bold" />}
      </h2>
      {(section.note || section.noteAr) && <Both en={section.note ?? ''} ar={section.noteAr ?? null} />}
      {section.adds && (
        <Both
          en={`${menuWord('add', 'en')} ${section.adds.map((a) => `${a.name} ${menuPrice(a.priceFils, style?.price ?? 'decimals')}`).join(' · ')}`}
          ar={`${menuWord('add', 'ar')} ${section.adds.map((a) => `${a.nameAr ?? a.name} ${menuPrice(a.priceFils, style?.price ?? 'decimals', 'ar')}`).join(' · ')}`}
          className="text-sm font-semibold"
        />
      )}
      {section.pictureFileId && (
        <figure className="break-inside-avoid">
          <img src={fileUrl(section.pictureFileId, 640)} alt="" className="w-full" />
          <figcaption className="flex flex-wrap justify-center gap-x-4 border border-black p-1 text-sm">
            {section.items.map((d) => (
              <span key={d.id}>
                <bdi lang="en">{d.name}</bdi>
                {d.nameAr && (
                  <>
                    {' · '}
                    <bdi lang="ar">{d.nameAr}</bdi>
                  </>
                )}
              </span>
            ))}
          </figcaption>
        </figure>
      )}
      {bySubgroup(section.items, section.subgroups).map((part) => (
        <Fragment key={part.heading?.name ?? ''}>
          {part.heading && (
            <h3 className="font-semibold">
              <Both en={part.heading.name} ar={part.heading.nameAr ?? null} />
            </h3>
          )}
          {grid && part.dishes.some((d) => grid.rows.has(d.id)) && (
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-black text-sm">
                  <td />
                  {grid.columns.map((c) => (
                    <th key={c.name} scope="col" className="px-2 text-center">
                      <bdi className="block" lang="en">
                        {c.name}
                      </bdi>
                      {c.nameAr && (
                        <bdi className="block" lang="ar">
                          {c.nameAr}
                        </bdi>
                      )}
                    </th>
                  ))}
                  <td />
                </tr>
              </thead>
              <tbody>
                {part.dishes
                  .filter((d) => grid.rows.has(d.id))
                  .map((dish) => (
                    <tr key={dish.id} className="break-inside-avoid border-b border-black/30">
                      <th scope="row" className="text-start font-semibold" lang="en" dir="ltr">
                        {dish.dishNumber && `${dish.dishNumber}. `}
                        {dish.name}
                        {dish.third && <bdi className="block text-sm font-normal">{dish.third}</bdi>}
                      </th>
                      {grid.rows.get(dish.id)?.map((fils, at) => (
                        <td key={grid.columns[at]?.name} className="px-2 text-center num" dir="ltr">
                          {fils === null ? '' : priceOf(dish, fils, style)}
                        </td>
                      ))}
                      <td className="text-end font-semibold" lang="ar" dir="rtl">
                        {dish.nameAr}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          {inOrder(part.dishes)
            .filter((d) => !grid?.rows.has(d.id))
            .map((dish) => (
              <DishLine
                key={dish.id}
                dish={dish}
                style={style}
                today={today}
                big={dish.id === section.featuredItemId}
              />
            ))}
        </Fragment>
      ))}
    </section>
  )
}

function DishLine({
  dish,
  style,
  today,
  big,
}: {
  dish: Dish
  style: MenuStyle | undefined
  today: string
  big: boolean
}) {
  const signs = signsOf(dish, style?.signs ?? [])
  const marks = [
    ...(dish.containsPork ? ['mark.pork'] : []),
    ...(dish.containsAlcohol ? ['mark.alcohol'] : []),
  ]
  const words = (keys: string[], table: Record<string, string>, join: string) =>
    keys.map((k) => table[k] ?? k).join(join)
  const allergens = dish.allergens.map((a) => `allergen.${a}`)
  const diets = dish.diets.map((d) => `diet.${d}`)
  const price = (fils: number) => priceOf(dish, fils, style)
  const drink = { en: drinkLine(dish, 'en'), ar: drinkLine(dish, 'ar') }
  const notes = { en: dishNotes(dish, today, 'en'), ar: dishNotes(dish, today, 'ar') }
  return (
    <article className={`break-inside-avoid ${big ? 'border-2 border-black p-3 text-lg' : ''}`}>
      {big && dish.imageFileId && <img src={fileUrl(dish.imageFileId, 640)} alt="" className="mb-2 w-full" />}
      <div className="flex items-start justify-between gap-4 font-semibold">
        <span lang="en" dir="ltr" className="flex-1">
          {dish.dishNumber && `${dish.dishNumber}. `}
          {dish.name}
          {dish.isNew && (
            <span className="ms-2 border border-black px-1 text-xs">{menuWord('new', 'en')}</span>
          )}
          {signs.length > 0 && (
            <span className="ms-2 text-sm">{signs.map((s) => `(${s.letter})`).join(' ')}</span>
          )}
        </span>
        <span dir="ltr" className="num">
          {dish.sizes.length === 0 && dish.soldBy !== 'open' ? price(dish.priceFils) : ''}
          {/* Beside the price and in letters no smaller, as the calorie guides ask. */}
          {dish.calories !== null && (
            <span className="ms-3">
              {dish.calories} {EN['preview.kcal']} / {AR['preview.kcal']}
            </span>
          )}
        </span>
        <span lang="ar" dir="rtl" className="flex-1">
          {dish.nameAr}
          {dish.isNew && (
            <span className="ms-2 border border-black px-1 text-xs">{menuWord('new', 'ar')}</span>
          )}
        </span>
      </div>
      {dish.third && <bdi className="block text-sm">{dish.third}</bdi>}
      {(drink.en || drink.ar) && <Both en={drink.en} ar={drink.ar} className="text-sm" />}
      {(dish.description || dish.descriptionAr) && (
        <Both en={dish.description ?? ''} ar={dish.descriptionAr} className="text-sm" />
      )}
      {dish.sizes.map((s) => (
        <p key={s.name} className="flex justify-between gap-4 text-sm">
          <span dir="ltr">{s.name}</span>
          <span dir="ltr" className="num">
            {price(s.priceFils)}
          </span>
          <span lang="ar" dir="rtl">
            {s.nameAr}
          </span>
        </p>
      ))}
      {dish.extras && (
        <Both
          en={dish.extras
            .map((e) => `${e.name} +${menuPrice(e.priceFils, style?.price ?? 'decimals')}`)
            .join(' · ')}
          ar={dish.extras
            .map((e) => `${e.nameAr ?? e.name} +${menuPrice(e.priceFils, style?.price ?? 'decimals', 'ar')}`)
            .join(' · ')}
          className="text-sm font-semibold"
        />
      )}
      {dish.raw && (
        <Both en={menuWord('raw', 'en')} ar={menuWord('raw', 'ar')} className="text-sm font-semibold" />
      )}
      {notes.en.length > 0 && (
        <Both en={notes.en.join(' · ')} ar={notes.ar.join(' · ')} className="text-sm" />
      )}
      {(dish.perPerson || (dish.minQty ?? 1) > 1) && (
        <Both
          en={[dish.perPerson ? 'Per person' : '', (dish.minQty ?? 1) > 1 ? `At least ${dish.minQty}` : '']
            .filter(Boolean)
            .join(' · ')}
          ar={[dish.perPerson ? 'للشخص' : '', (dish.minQty ?? 1) > 1 ? `الحد الأدنى: ${dish.minQty}` : '']
            .filter(Boolean)
            .join(' · ')}
          className="text-sm"
        />
      )}
      {(dish.healthyApproved || dish.nutriMark) && (
        <p className="flex items-center justify-center gap-3 text-sm font-semibold">
          {dish.healthyApproved &&
            (style?.healthyLogoFileId ? (
              <img
                src={fileUrl(style.healthyLogoFileId, 96)}
                alt={`${EN['diet.healthy']} · ${AR['diet.healthy']}`}
                className="h-8 object-contain"
              />
            ) : (
              <span>
                {EN['diet.healthy']} · {AR['diet.healthy']}
              </span>
            ))}
          {dish.nutriMark && <span dir="ltr">Nutri-Mark {dish.nutriMark.toUpperCase()}</span>}
        </p>
      )}
      {marks.length > 0 && (
        <Both en={words(marks, EN, ' · ')} ar={words(marks, AR, ' · ')} className="text-sm font-bold" />
      )}
      {allergens.length > 0 && (
        <Both
          en={`${EN['preview.contains']} ${words(allergens, EN, ', ')}`}
          ar={`${AR['preview.contains']} ${words(allergens, AR, '، ')}`}
          className="text-sm"
        />
      )}
      {diets.length > 0 && (
        <Both en={words(diets, EN, ', ')} ar={words(diets, AR, '، ')} className="text-sm" />
      )}
    </article>
  )
}

/** One legend for the whole menu and the venue's own note. */
function Foot({ menu }: { menu: PrintableMenu }) {
  const legend = legendOf(
    menu.sections.flatMap((s) => s.items),
    menu.style?.signs ?? [],
  )
  const { noteEn = '', noteAr = '' } = menu.style ?? {}
  if (legend.length === 0 && !noteEn && !noteAr) return null
  const say = (table: Record<string, string>) =>
    legend.map((s) => `(${s.letter}) ${table[`style.sign.${s.sign}`] ?? s.sign}`).join(' · ')
  return (
    <footer className="border-t border-black pt-2 text-sm">
      {legend.length > 0 && <Both en={say(EN)} ar={say(AR)} />}
      {(noteEn || noteAr) && <Both en={noteEn} ar={noteAr} />}
    </footer>
  )
}
