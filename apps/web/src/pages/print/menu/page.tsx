import { catalogApi, type MenuStyle, type PrintableMenu } from '@mubinflow/contracts'
import { formatAed, legendOf, menuPrice, signsOf } from '@mubinflow/core'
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
      </header>
      <div className="border-y border-black py-2 text-sm">
        <Both {...text('print.vat')} />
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
        <section key={`${section.id}-${section.pork}`} className="grid gap-3">
          <h2 className="border-b border-black pb-1 text-xl font-semibold">
            <Both en={section.name} ar={section.nameAr} />
            {section.pork && <Both {...text('mark.pork')} className="text-base font-bold" />}
          </h2>
          {section.items.map((dish) => (
            <DishLine key={dish.id} dish={dish} style={menu.style} />
          ))}
        </section>
      ))}
      <Foot menu={menu} />
      {menu.dailyKcal && (
        <footer className="border-t border-black pt-2 text-sm">
          <Both {...text('print.daily', menu.dailyKcal)} />
        </footer>
      )}
    </main>
  )
}

function DishLine({ dish, style }: { dish: Dish; style: MenuStyle | undefined }) {
  const signs = signsOf(dish, style?.signs ?? [])
  const marks = [
    ...(dish.containsPork ? ['mark.pork'] : []),
    ...(dish.containsAlcohol ? ['mark.alcohol'] : []),
  ]
  const words = (keys: string[], table: Record<string, string>, join: string) =>
    keys.map((k) => table[k] ?? k).join(join)
  const allergens = dish.allergens.map((a) => `allergen.${a}`)
  const diets = dish.diets.map((d) => `diet.${d}`)
  // Paper outlives the day, so a market price is named and no figure printed.
  const per100 = dish.soldBy === 'weight' && dish.priceUnit === '100g'
  const unit = per100 ? ' / 100 g' : dish.soldBy === 'weight' ? ' / kg' : ''
  const price = (fils: number) =>
    dish.marketPrice
      ? 'Market price · سعر السوق'
      : `${menuPrice(per100 ? Math.round(fils / 10) : fils, style?.price ?? 'decimals')}${unit}`
  return (
    <article className="break-inside-avoid">
      <div className="flex items-start justify-between gap-4 font-semibold">
        <span lang="en" dir="ltr" className="flex-1">
          {dish.name}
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
        </span>
      </div>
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
