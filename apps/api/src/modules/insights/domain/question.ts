import type { ReportKind } from '@mubinflow/contracts'
import { IsoDate } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'

/**
 * Turns a question in English or Arabic into a report that exists. Nothing here produces a figure: a reader only says
 * which report to run, over which days, for which branch or dish. A language service can take this place later by
 * implementing QuestionReader.
 */

export interface Known {
  today: string
  branches: readonly { id: string; name: string; nameAr: string | null }[]
  dishes: readonly { id: string; name: string; nameAr: string | null }[]
}

export interface Reading {
  /** Null when the question is not understood. */
  report: ReportKind | null
  from: string
  to: string
  /** True when the question named no period and the last seven days were taken. */
  assumedPeriod: boolean
  branchId: string | null
  dishId: string | null
}

export interface QuestionReader {
  read(question: string, known: Known): Promise<Reading>
}

/** One spelling for what people write several ways, and Latin digits. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}-]+/gu, ' ')
    .trim()
}

/** The first that matches wins, so the narrower questions stand before the wide ones. */
const TOPICS: readonly [ReportKind, readonly string[]][] = [
  ['prime', ['prime cost', 'التكلفه الاوليه']],
  ['tax', ['vat', 'tax', 'ضريبه', 'الضريبه']],
  ['discounts', ['discount', 'comp', 'given away', 'خصم', 'خصومات', 'مجانا']],
  ['refunds', ['refund', 'money back', 'مرتجع', 'استرجاع', 'المسترد']],
  ['voids', ['void', 'cancelled', 'canceled', 'الغاء', 'ملغاه', 'الملغي']],
  ['methods', ['payment method', 'cash', 'card', 'paid by', 'طرق الدفع', 'نقد', 'نقدا', 'البطاقه', 'بطاقه']],
  ['profit_dishes', ['profit', 'margin', 'ربح', 'ارباح', 'هامش']],
  ['hours', ['hour', 'busiest time', 'what time', 'ساعه', 'الساعات', 'اي وقت']],
  ['weekdays', ['weekday', 'day of the week', 'ايام الاسبوع']],
  [
    'items',
    [
      'best seller',
      'best selling',
      'top dish',
      'dishes',
      'items',
      'sold most',
      'الاكثر مبيعا',
      'الاطباق',
      'الاصناف',
    ],
  ],
  ['sections', ['section', 'category', 'categories', 'قسم', 'اقسام']],
  ['staff', ['staff', 'waiter', 'employee', 'who sold', 'موظف', 'الموظفين', 'نادل']],
  ['tables', ['table', 'طاوله', 'الطاولات']],
  ['channels', ['channel', 'delivery', 'takeaway', 'online', 'قناه', 'القنوات', 'توصيل']],
  ['branches', ['branches', 'which branch', 'الفروع', 'اي فرع']],
  [
    'days',
    [
      'sales',
      'sell',
      'sold',
      'revenue',
      'made',
      'earn',
      'turnover',
      'مبيعات',
      'المبيعات',
      'بعنا',
      'دخل',
      'ايراد',
    ],
  ],
]

const MONTHS: readonly (readonly string[])[] = [
  ['january', 'يناير'],
  ['february', 'فبراير'],
  ['march', 'مارس'],
  ['april', 'ابريل'],
  ['may', 'مايو'],
  ['june', 'يونيو'],
  ['july', 'يوليو'],
  ['august', 'اغسطس'],
  ['september', 'سبتمبر'],
  ['october', 'اكتوبر'],
  ['november', 'نوفمبر'],
  ['december', 'ديسمبر'],
]

const WEEKDAYS: readonly (readonly string[])[] = [
  ['sunday', 'الاحد'],
  ['monday', 'الاثنين'],
  ['tuesday', 'الثلاثاء'],
  ['wednesday', 'الاربعاء'],
  ['thursday', 'الخميس'],
  ['friday', 'الجمعه'],
  ['saturday', 'السبت'],
]

/** Days ahead have nothing to report: a question about them is not answered with the past. */
const AHEAD = [
  'tomorrow',
  'next week',
  'next month',
  'will we',
  'forecast',
  'غدا',
  'الاسبوع القادم',
  'الشهر القادم',
  'توقع',
]

/** Whole words only for Latin script, so that "table" is not found in "vegetable". Arabic joins its articles on. */
const has = (text: string, phrase: string) =>
  /^[a-z0-9 -]+$/.test(phrase) ? new RegExp(`(^| )${phrase}(s|es)?( |$)`).test(text) : text.includes(phrase)

const any = (text: string, phrases: readonly string[]) => phrases.some((p) => has(text, p))

function period(text: string, today: string): { from: string; to: string } | null {
  const day = (d: string) => ({ from: d, to: d })
  // Only days there are: "2026-99-99" names none.
  const iso = text.match(/\d{4}-\d{2}-\d{2}/g)?.filter((d) => IsoDate.safeParse(d).success)
  if (iso?.length) return { from: iso[0] as string, to: iso.at(-1) as string }
  if (any(text, ['yesterday', 'امس', 'البارحه'])) return day(addDays(today, -1))
  // The week in the UAE runs from Monday.
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  if (any(text, ['last week', 'الاسبوع الماضي'])) {
    return { from: addDays(today, -weekday - 7), to: addDays(today, -weekday - 1) }
  }
  if (any(text, ['this week', 'هذا الاسبوع'])) return { from: addDays(today, -weekday), to: today }
  const firstOfMonth = `${today.slice(0, 7)}-01`
  if (any(text, ['last month', 'الشهر الماضي'])) {
    const end = addDays(firstOfMonth, -1)
    return { from: `${end.slice(0, 7)}-01`, to: end }
  }
  if (any(text, ['this month', 'هذا الشهر'])) return { from: firstOfMonth, to: today }
  const days = /(?:last|اخر) (\d{1,3}) (?:days?|يوم|يوما|ايام)/.exec(text)
  if (days) return { from: addDays(today, 1 - Math.min(92, Math.max(1, Number(days[1])))), to: today }
  if (any(text, ['today', 'tonight', 'اليوم', 'الليله'])) return day(today)
  // "May" is also a verb: it counts as the month only after "in".
  const month = MONTHS.findIndex((names) => names.some((n) => has(text, n === 'may' ? 'in may' : n)))
  if (month >= 0) {
    const number = String(month + 1).padStart(2, '0')
    const year = Number(today.slice(0, 4)) - (`${today.slice(0, 4)}-${number}-01` > today ? 1 : 0)
    const from = `${year}-${number}-01`
    const end = addDays(
      `${month === 11 ? year + 1 : year}-${String(((month + 1) % 12) + 1).padStart(2, '0')}-01`,
      -1,
    )
    return { from, to: end > today ? today : end }
  }
  const named = WEEKDAYS.findIndex((names) => any(text, names))
  if (named >= 0) {
    const back = (new Date(`${today}T00:00:00Z`).getUTCDay() - named + 7) % 7
    return day(addDays(today, -(back || 7)))
  }
  return null
}

/** The longest name found, so that "Chicken Wings" is not taken for "Chicken". */
function named<T extends { name: string; nameAr: string | null }>(
  text: string,
  list: readonly T[],
): T | null {
  const found = list.flatMap((item) =>
    [item.name, item.nameAr ?? ''].flatMap((name) => {
      const wanted = plain(name)
      return wanted.length > 2 && has(text, wanted) ? [{ item, length: wanted.length }] : []
    }),
  )
  return found.sort((a, b) => b.length - a.length)[0]?.item ?? null
}

export const localReader: QuestionReader = {
  async read(question, known) {
    const text = plain(question)
    const dish = named(text, known.dishes)
    const branch = named(text, known.branches)
    const asked = period(text, known.today)
    const topic = TOPICS.find(([, words]) => any(text, words))?.[0] ?? null
    // A dish by its name is a question about that dish, whatever else is said, unless it is about money given back.
    const report = any(text, AHEAD)
      ? null
      : dish && (topic === null || topic === 'days' || topic === 'items')
        ? 'items'
        : topic
    return {
      report,
      ...(asked ?? { from: addDays(known.today, -6), to: known.today }),
      assumedPeriod: asked === null,
      branchId: branch?.id ?? null,
      dishId: report === 'items' ? (dish?.id ?? null) : null,
    }
  },
}
