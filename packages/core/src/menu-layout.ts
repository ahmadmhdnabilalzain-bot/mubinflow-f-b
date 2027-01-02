/**
 * What a menu says beyond a name and a price, worked out the same way for the phone, paper and pictures.
 */

export interface SizedDish {
  id: string
  sizes: readonly { name: string; nameAr: string | null; priceFils: number }[]
}

export interface PriceGrid {
  columns: { name: string; nameAr: string | null }[]
  /** One price per column, or null where the dish has no such size. */
  rows: Map<string, (number | null)[]>
}

const columnKey = (name: string) => name.trim().toLocaleLowerCase()

/**
 * One grid for a section: every size any dish has is a column, in the order the fullest dishes list them. A dish
 * without sizes has no row, and is written as usual.
 */
export function priceGrid(dishes: readonly SizedDish[]): PriceGrid | null {
  const sized = dishes.filter((d) => d.sizes.length > 0)
  if (sized.length === 0) return null
  const columns: PriceGrid['columns'] = []
  const keys: string[] = []
  // The dish with the most sizes sets the order; another's extra size goes after the one it follows there.
  for (const dish of [...sized].sort((a, b) => b.sizes.length - a.sizes.length)) {
    let after = -1
    for (const size of dish.sizes) {
      const key = columnKey(size.name)
      let at = keys.indexOf(key)
      if (at < 0) {
        at = after + 1
        keys.splice(at, 0, key)
        columns.splice(at, 0, { name: size.name, nameAr: size.nameAr })
      }
      after = at
    }
  }
  const rows = new Map(
    sized.map((d) => [
      d.id,
      keys.map((key) => d.sizes.find((s) => columnKey(s.name) === key)?.priceFils ?? null),
    ]),
  )
  return { columns, rows }
}

export interface MenuFees {
  /** 0 when the business is not registered: then nothing is said about VAT. */
  vatBp: number
  serviceChargeBp: number
  municipalityFeeBp: number
  priceBasis: 'all_inclusive' | 'vat_inclusive' | 'exclusive'
}

const percent = (bp: number) => `${bp / 100}%`

/** "All prices are in AED and include 7% municipality fee and 5% VAT.", from what the branch really charges. */
export function feeSentence(fees: MenuFees, lang: 'en' | 'ar'): string {
  const ar = lang === 'ar'
  const vat =
    fees.vatBp > 0 ? (ar ? `ضريبة القيمة المضافة ${percent(fees.vatBp)}` : `${percent(fees.vatBp)} VAT`) : ''
  const fee =
    fees.municipalityFeeBp > 0
      ? ar
        ? `رسم البلدية ${percent(fees.municipalityFeeBp)}`
        : `${percent(fees.municipalityFeeBp)} municipality fee`
      : ''
  const service =
    fees.serviceChargeBp > 0
      ? ar
        ? `رسم الخدمة ${percent(fees.serviceChargeBp)}`
        : `${percent(fees.serviceChargeBp)} service charge`
      : ''
  const join = (parts: string[]) => parts.filter(Boolean).join(ar ? ' و' : ' and ')
  const all = fees.priceBasis === 'all_inclusive'
  const inside = join(all ? [service, fee, vat] : fees.priceBasis === 'vat_inclusive' ? [vat] : [])
  const added = join(all ? [] : fees.priceBasis === 'vat_inclusive' ? [service, fee] : [service, fee, vat])
  const first = ar
    ? `جميع الأسعار بالدرهم الإماراتي${inside ? ` وتشمل ${inside}` : ''}.`
    : `All prices are in AED${inside ? ` and include ${inside}` : ''}.`
  if (!added) return first
  return ar
    ? `${first} يُضاف إليها ${added}.`
    : `${first} ${added[0]?.toUpperCase()}${added.slice(1)} will be added.`
}

/** "5 pm" or "5:30 pm" from "17:00", as guests read it. */
export function clockWords(time: string, lang: 'en' | 'ar'): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const hour = h % 12 || 12
  const clock = m ? `${hour}:${String(m).padStart(2, '0')}` : String(hour)
  if (lang === 'ar') return `${clock} ${h < 12 ? 'صباحاً' : 'مساءً'}`
  return `${clock} ${h < 12 ? 'am' : 'pm'}`
}

/** "1 September", with the year only when it is not this one. */
export function dayWords(day: string, today: string, lang: 'en' | 'ar'): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
}

export const countryWords = (code: string, lang: 'en' | 'ar'): string =>
  new Intl.DisplayNames([lang === 'ar' ? 'ar-AE' : 'en-GB'], { type: 'region' }).of(code) ?? code

export interface DrinkFacts {
  originCountry?: string | null | undefined
  drinkStyle?: string | null | undefined
  drinkStyleAr?: string | null | undefined
  abvBp?: number | null | undefined
}

/** "Belgium · Wheat beer · 5% ABV", leaving out what was not filled in. */
export function drinkLine(drink: DrinkFacts, lang: 'en' | 'ar'): string {
  const style = (lang === 'ar' && drink.drinkStyleAr) || drink.drinkStyle
  return [
    drink.originCountry ? countryWords(drink.originCountry, lang) : '',
    style ?? '',
    drink.abvBp != null
      ? lang === 'ar'
        ? `الكحول ${percent(drink.abvBp)}`
        : `${percent(drink.abvBp)} ABV`
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface ServedWindow {
  servedFrom?: string | null | undefined
  availableFrom?: string | null | undefined
}

/**
 * Whether a dish cannot be ordered yet. `day` is the business day and `time` the clock now; hours after midnight
 * and before the venue closes belong to the evening before, so they are later than any time of the day.
 */
export function notServedYet(
  dish: ServedWindow,
  now: { day: string; time: string; closingHour: number },
): boolean {
  if (dish.availableFrom && now.day < dish.availableFrom) return true
  if (!dish.servedFrom) return false
  const afterMidnight = Number(now.time.slice(0, 2)) < now.closingHour
  return !afterMidnight && now.time < dish.servedFrom
}

const WORDS = {
  en: {
    new: 'New',
    serves: 'Serves {n}',
    from: 'From {when}',
    protein: '{n} g protein',
    noDiscounts: 'Discounts not applicable',
    raw: 'Raw or undercooked',
    rawWarning:
      'Eating raw or undercooked meat, fish, shellfish or eggs may raise the risk of illness from food.',
    add: 'Add:',
    every: 'Served {days}',
    until: 'until {when}',
  },
  ar: {
    new: 'جديد',
    serves: 'يكفي {n}',
    from: 'من {when}',
    protein: 'بروتين {n} غ',
    noDiscounts: 'لا يشمله أي خصم',
    raw: 'نيّئ أو غير مطهو تماماً',
    rawWarning: 'تناول اللحوم أو الأسماك أو المحار أو البيض نيّئاً أو غير مطهو تماماً قد يسبب تسمماً غذائياً.',
    add: 'أضف:',
    every: 'يُقدَّم {days}',
    until: 'حتى {when}',
  },
} as const

export type MenuWord = keyof (typeof WORDS)['en']

export const menuWord = (key: MenuWord, lang: 'en' | 'ar', params: Record<string, string | number> = {}) =>
  WORDS[lang][key].replace(/\{(\w+)\}/g, (all, name: string) => String(params[name] ?? all))

export interface NotedDish {
  serves?: number | undefined
  servedFrom?: string | undefined
  availableFrom?: string | undefined
  proteinG?: number | undefined
  noDiscounts?: boolean | undefined
}

/** The short things written under a dish, in the order they are read. */
export function dishNotes(dish: NotedDish, today: string, lang: 'en' | 'ar'): string[] {
  const when = [
    dish.servedFrom ? clockWords(dish.servedFrom, lang) : '',
    dish.availableFrom ? dayWords(dish.availableFrom, today, lang) : '',
  ].filter(Boolean)
  return [
    dish.serves ? menuWord('serves', lang, { n: dish.serves }) : '',
    ...when.map((w) => menuWord('from', lang, { when: w })),
    dish.proteinG != null ? menuWord('protein', lang, { n: dish.proteinG }) : '',
    dish.noDiscounts ? menuWord('noDiscounts', lang) : '',
  ].filter(Boolean)
}

export interface Served {
  days?: readonly number[] | undefined
  from?: string | null | undefined
  to?: string | null | undefined
  startsOn?: string | null | undefined
  endsOn?: string | null | undefined
}

/** When a whole menu is sold, in words: "From 5 pm · From 1 September". Days of the week count from Sunday, 0. */
export function scheduleWords(schedule: Served | null | undefined, today: string, lang: 'en' | 'ar'): string {
  if (!schedule) return ''
  const day = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-GB', { weekday: 'long', timeZone: 'UTC' })
  // 2023-01-01 was a Sunday.
  const days =
    schedule.days && schedule.days.length > 0 && schedule.days.length < 7
      ? schedule.days
          .map((d) => day.format(new Date(Date.UTC(2023, 0, 1 + d))))
          .join(lang === 'ar' ? '، ' : ', ')
      : ''
  return [
    days ? menuWord('every', lang, { days }) : '',
    schedule.from ? menuWord('from', lang, { when: clockWords(schedule.from, lang) }) : '',
    schedule.to ? menuWord('until', lang, { when: clockWords(schedule.to, lang) }) : '',
    schedule.startsOn && schedule.startsOn > today
      ? menuWord('from', lang, { when: dayWords(schedule.startsOn, today, lang) })
      : '',
    schedule.endsOn ? menuWord('until', lang, { when: dayWords(schedule.endsOn, today, lang) }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface Subgroup {
  name: string
  nameAr?: string | null | undefined
  itemIds: readonly string[]
}

/** A section's dishes under their headings: those under none come first, and an empty heading is not written. */
export function bySubgroup<T extends { id: string }>(
  dishes: readonly T[],
  subgroups: readonly Subgroup[] = [],
): { heading: Subgroup | null; dishes: T[] }[] {
  const placed = new Set(subgroups.flatMap((g) => g.itemIds))
  const taken = new Set<string>()
  const parts = subgroups.map((heading) => {
    const own = dishes.filter((d) => heading.itemIds.includes(d.id) && !taken.has(d.id))
    for (const dish of own) taken.add(dish.id)
    return { heading: heading as Subgroup | null, dishes: own }
  })
  return [{ heading: null, dishes: dishes.filter((d) => !placed.has(d.id)) }, ...parts].filter(
    (p) => p.dishes.length > 0,
  )
}
