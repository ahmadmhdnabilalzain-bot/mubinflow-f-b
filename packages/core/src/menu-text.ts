/**
 * A menu as people have it when there is no spreadsheet: text copied out of a PDF, or read off a photo by the
 * phone. One dish per line with its price at the end; a short line without a price starts a section, a longer one
 * describes the dish above it.
 */
export interface MenuTextRow {
  section: string
  name: string
  nameAr: string
  description: string
  /** In dirhams, as written. Empty when the line had none. */
  price: string
}

const ARABIC = /[\u0600-\u06FF]/
const EASTERN = '٠١٢٣٤٥٦٧٨٩'
const western = (text: string) =>
  text.replace(/[٠-٩]/g, (d) => String(EASTERN.indexOf(d))).replaceAll('٫', '.')

const CURRENCY = String.raw`(?:AED|Dhs?\.?|درهم|د\.إ\.?)`
const PRICE = new RegExp(
  String.raw`^(.*?)[\s.·…_-]*(?:${CURRENCY}\s*)?(\d{1,5}(?:\.\d{1,2})?)\s*(?:${CURRENCY}|/-)?$`,
  'i',
)

/** Splits "Chicken machboos مجبوس دجاج" into its two names. */
function names(text: string): { name: string; nameAr: string } {
  const words = text.split(/\s*[|/–—]\s*|\s+/).filter(Boolean)
  const arabic = words.filter((w) => ARABIC.test(w))
  const other = words.filter((w) => !ARABIC.test(w))
  return { name: other.join(' '), nameAr: arabic.join(' ') }
}

const isDescription = (line: string) => line.split(/\s+/).length > 5 || /[,،]/.test(line)

export function readMenuText(text: string): MenuTextRow[] {
  const rows: MenuTextRow[] = []
  let section = ''
  let last: MenuTextRow | null = null
  for (const raw of text.split(/\r?\n/)) {
    const line = western(raw).replace(/\s+/g, ' ').trim()
    if (!line) {
      last = null
      continue
    }
    const priced = PRICE.exec(line)
    const dish = priced?.[1]?.trim()
    if (priced && dish) {
      const { name, nameAr } = names(dish)
      last = { section, name: name || nameAr, nameAr, description: '', price: priced[2] ?? '' }
      rows.push(last)
    } else if (priced) {
      // A price on its own line belongs to the dish above it.
      if (last && !last.price) last.price = priced[2] ?? ''
    } else if (last && isDescription(line)) {
      last.description = last.description ? `${last.description} ${line}` : line
    } else if (last && ARABIC.test(line) && !last.nameAr) {
      last.nameAr = line
    } else {
      section = line.replace(/[:：]$/, '')
      last = null
    }
  }
  return rows
}
