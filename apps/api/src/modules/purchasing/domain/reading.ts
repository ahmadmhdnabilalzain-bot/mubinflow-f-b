/** What is read from a bill, and joining its lines to what the company already knows. Pure: no database. */

export interface ReadLine {
  /** As printed. */
  text: string
  /** In the unit printed, such as 10 for "10 kg". */
  quantity: number | null
  unit: string | null
  /** Money in dirhams as printed, without VAT. */
  netAed: number | null
  vatAed: number | null
}

export interface ReadBill {
  supplierName: string | null
  supplierTrn: string | null
  number: string | null
  /** YYYY-MM-DD. */
  date: string | null
  netAed: number | null
  vatAed: number | null
  totalAed: number | null
  lines: ReadLine[]
}

export interface KnownIngredient {
  id: string
  name: string
  nameAr: string | null
  baseUnit: 'g' | 'ml' | 'pc'
  packs: readonly { name: string; qty: number }[]
}

/** What a person chose before for the same wording from the same supplier. */
export interface Learned {
  account: string
  ingredientId: string | null
  /** Milli base units in one billed unit, such as 10 000 000 for a 10 kg box. */
  perUnitQty: number | null
}

export interface Joined {
  account: string
  ingredientId: string | null
  /** Milli base units, when the quantity could be worked out. */
  qty: number | null
  how: 'learned' | 'name' | 'none'
}

/** The wording without amounts and punctuation, so that "Chicken breast 10KG" and "chicken breast, 5 kg" are the same. */
export function textKey(text: string): string {
  return words(text).join(' ')
}

const UNITS = new Set(['kg', 'g', 'gm', 'gms', 'kgs', 'l', 'ltr', 'ml', 'pc', 'pcs', 'x', 'nos'])

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFKC')
      // "10kg" is an amount, not a word.
      .replace(/[\d.,]+\s*(kg|kgs|g|gm|gms|ml|l|ltr|pc|pcs)?\b/g, ' ')
      .split(/[^\p{L}]+/u)
      .filter((w) => w && !UNITS.has(w))
      .map((w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w))
  )
}

/** The ingredient whose whole name is in the wording. The longest name wins: "chicken breast" over "chicken". */
function byName(text: string, ingredients: readonly KnownIngredient[]): KnownIngredient | undefined {
  const said = new Set(words(text))
  let best: { item: KnownIngredient; size: number } | undefined
  for (const item of ingredients) {
    for (const name of [item.name, item.nameAr]) {
      const parts = words(name ?? '')
      if (parts.length === 0 || !parts.every((p) => said.has(p))) continue
      if (!best || parts.length > best.size) best = { item, size: parts.length }
    }
  }
  return best?.item
}

/** Milli base units in one of the printed unit, when it is a plain measure or a pack of this ingredient. */
function unitSize(unit: string | null, item: KnownIngredient): number | null {
  const u = unit?.trim().toLowerCase().replace(/\.$/, '') ?? ''
  const pack = item.packs.find((p) => p.name.toLowerCase() === u)
  if (pack) return pack.qty
  const measure: Record<string, [string, number]> = {
    kg: ['g', 1_000_000],
    kgs: ['g', 1_000_000],
    كجم: ['g', 1_000_000],
    كيلو: ['g', 1_000_000],
    g: ['g', 1_000],
    gm: ['g', 1_000],
    l: ['ml', 1_000_000],
    ltr: ['ml', 1_000_000],
    لتر: ['ml', 1_000_000],
    ml: ['ml', 1_000],
    pc: ['pc', 1_000],
    pcs: ['pc', 1_000],
    nos: ['pc', 1_000],
    each: ['pc', 1_000],
    حبة: ['pc', 1_000],
  }
  const found = measure[u]
  return found && found[0] === item.baseUnit ? found[1] : null
}

export function joinLine(
  line: { text: string; quantity: number | null; unit: string | null },
  ingredients: readonly KnownIngredient[],
  learned: ReadonlyMap<string, Learned>,
): Joined {
  const known = learned.get(textKey(line.text))
  const item = known?.ingredientId
    ? ingredients.find((i) => i.id === known.ingredientId)
    : known
      ? undefined
      : byName(line.text, ingredients)
  if (!item) {
    return {
      account: known?.account ?? 'other',
      ingredientId: null,
      qty: null,
      how: known ? 'learned' : 'none',
    }
  }
  const size = unitSize(line.unit, item) ?? known?.perUnitQty ?? null
  return {
    account: 'stock',
    ingredientId: item.id,
    qty:
      size !== null && line.quantity !== null && line.quantity > 0 ? Math.round(line.quantity * size) : null,
    how: known ? 'learned' : 'name',
  }
}
