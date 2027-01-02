import type { Allergen, OrderLineRequest, SellableItem, TakenBasket } from '@mubinflow/contracts'
import { activeGroups, allGroups, newId, settleChoices } from '@mubinflow/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { allergensOf } from '@/entities/order'
import { amountAt, type Price } from './prices-told.ts'

export type ChosenOption = { optionId: string; qty: number; onSide?: boolean | undefined }

/** The usual choice, made already, so most dishes are one tap. */
export const defaultOptions = (item: SellableItem): ChosenOption[] => settleChoices(item.groups, null, [])

/** What has been tapped but not sent. It stays on this device, so adding is instant and mistakes vanish. */
export interface BasketLine {
  key: string
  menuItemId: string
  qty: number
  options: ChosenOption[]
  choices?: { stepId: string; menuItemId: string; options: ChosenOption[] }[] | undefined
  openPriceFils?: number | undefined
  seat: number | null
  course: number
  note: string
  confirmAllergy: boolean
  /** What the person was shown when saying yes. */
  sawAllergens?: Allergen[] | undefined
  /** The price on the screen when it was added. Kept on this device only. */
  told?: Price | undefined
}

/** The key goes along, so that a basket sent again after a lost answer is not taken twice. */
export const toRequest = ({ told: _, ...line }: BasketLine): OrderLineRequest => ({
  ...line,
  course: line.course,
  note: line.note || null,
})

export const newLine = (line: Partial<BasketLine> & Pick<BasketLine, 'menuItemId'>): BasketLine => ({
  key: newId(),
  qty: 1_000,
  options: [],
  seat: null,
  course: 0,
  note: '',
  confirmAllergy: false,
  ...line,
})

/** Lines that are the same but for their quantity are shown, and counted, as one. */
const samePlain = (a: BasketLine, b: BasketLine) =>
  a.menuItemId === b.menuItemId &&
  a.seat === b.seat &&
  a.course === b.course &&
  !a.note &&
  !b.note &&
  !a.choices &&
  !b.choices &&
  a.openPriceFils === b.openPriceFils &&
  optionKey(a) === optionKey(b)

const optionKey = (line: BasketLine) =>
  line.options
    .map((o) => `${o.optionId}:${o.qty}:${o.onSide ? 1 : 0}`)
    .sort()
    .join()

const read = (key: string): BasketLine[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as BasketLine[]
  } catch {
    return []
  }
}

/**
 * The basket without what is on the order already. What is left over of a tapped line gets a new id, as the
 * server counts what it has under the old one.
 */
export function stillToSend(
  basket: BasketLine[],
  ordered: readonly { key: string | null; qty: number }[],
): BasketLine[] {
  const taken = new Map<string, number>()
  for (const line of ordered) {
    if (line.key) taken.set(line.key, (taken.get(line.key) ?? 0) + line.qty)
  }
  if (!basket.some((l) => taken.has(l.key))) return basket
  return basket.flatMap((l) => {
    const have = taken.get(l.key)
    if (have === undefined) return [l]
    return l.qty > have ? [{ ...l, key: newId(), qty: l.qty - have }] : []
  })
}

/** The sale on the counter screen is kept as the order 'counter'. */
const storageOf = (orderId: string | null) => `mf.basket.${orderId ?? 'counter'}`

/** Puts baskets taken over from a device that broke beside what this one holds for the same orders. */
export function keepTaken(taken: readonly TakenBasket[]): void {
  for (const { orderId, lines } of taken) {
    const mine = read(storageOf(orderId))
    const theirs = lines.map(({ key, note, ...line }) =>
      newLine({ ...line, ...(key ? { key } : {}), note: note ?? '' }),
    )
    const added = theirs.filter((l) => !mine.some((m) => m.key === l.key))
    localStorage.setItem(storageOf(orderId), JSON.stringify([...mine, ...added]))
  }
}

/** Lines that were on their way and came back, put beside what has been typed since. */
export function putBack(orderId: string, lines: readonly BasketLine[]): void {
  const mine = read(storageOf(orderId))
  const added = lines.filter((l) => !mine.some((m) => m.key === l.key))
  localStorage.setItem(storageOf(orderId), JSON.stringify([...mine, ...added]))
}

export function useBasket(orderId: string) {
  const storage = storageOf(orderId)
  const [lines, setState] = useState(() => read(storage))
  // Read and written at once, so that two quick taps both see the first one.
  const current = useRef(lines)
  const setLines = useCallback((change: (all: BasketLine[]) => BasketLine[]) => {
    current.current = change(current.current)
    setState(current.current)
  }, [])
  useEffect(() => {
    if (lines.length) localStorage.setItem(storage, JSON.stringify(lines))
    else localStorage.removeItem(storage)
  }, [storage, lines])

  /** Returns the key of the line that now holds it. */
  const add = useCallback(
    (line: BasketLine): string => {
      const same = line.choices ? undefined : current.current.find((l) => samePlain(l, line))
      setLines((all) =>
        same ? all.map((l) => (l.key === same.key ? { ...l, qty: l.qty + line.qty } : l)) : [...all, line],
      )
      return same?.key ?? line.key
    },
    [setLines],
  )
  const replace = useCallback(
    // Another quantity is more or less of the same tap. Anything else is a new one, or a sent copy would
    // swallow the change.
    (key: string, next: BasketLine): string => {
      const old = current.current.find((l) => l.key === key)
      const same = old && JSON.stringify({ ...old, qty: 0 }) === JSON.stringify({ ...next, qty: 0 })
      // Another dish or other extras are priced afresh.
      const stored = same ? next : { ...next, key: newId(), told: undefined }
      setLines((all) => all.map((l) => (l.key === key ? stored : l)))
      return stored.key
    },
    [setLines],
  )
  const remove = useCallback((key: string) => setLines((all) => all.filter((l) => l.key !== key)), [setLines])
  const clear = useCallback(() => setLines(() => []), [setLines])
  /** Notes the price of lines that have none yet; with `all`, of every line. The line stays the same one. */
  const tell = useCallback(
    (priceNow: (line: BasketLine) => Price | null, all = false) => {
      const next = current.current.map((line) => {
        const now = priceNow(line)
        return now && (all || line.told?.of !== now.of) ? { ...line, told: now } : line
      })
      if (next.some((line, i) => line !== current.current[i])) setLines(() => next)
    },
    [setLines],
  )
  return { lines, setLines, add, replace, remove, clear, tell }
}

/** What one of this line costs on this menu, or null for a dish the menu no longer has. */
export function priceOf(line: BasketLine, items: ReadonlyMap<string, SellableItem>): Price | null {
  const optionsOf = (menuItemId: string, chosen: readonly { optionId: string; qty: number }[]) => {
    const options = allGroups(items.get(menuItemId)?.groups ?? []).flatMap((g) => g.options)
    return chosen.reduce((s, c) => s + (options.find((o) => o.id === c.optionId)?.priceFils ?? 0) * c.qty, 0)
  }
  const item = items.get(line.menuItemId)
  if (!item) return null
  const extras =
    optionsOf(line.menuItemId, line.options) +
    (line.choices ?? []).reduce((s, c) => {
      const step = item.comboSteps.find((x) => x.id === c.stepId)
      const surcharge = step?.choices.find((x) => x.itemId === c.menuItemId)?.surchargeFils ?? 0
      return s + surcharge + optionsOf(c.menuItemId, c.options)
    }, 0)
  const of = JSON.stringify([line.menuItemId, line.options, line.choices ?? [], line.openPriceFils ?? null])
  return {
    unit: item.soldBy === 'open' || item.priced === false ? (line.openPriceFils ?? 0) : item.priceFils,
    extras,
    of,
  }
}

/** An estimate for the screen. The server prices the lines when they are sent. */
export function estimate(line: BasketLine, items: ReadonlyMap<string, SellableItem>): number {
  const price = priceOf(line, items)
  return price ? amountAt(price, line.qty, items.get(line.menuItemId)?.soldBy === 'weight') : 0
}

/** Which of the allergies at this table a line would bring. */
export function conflictsOf(
  line: BasketLine,
  items: ReadonlyMap<string, SellableItem>,
  allergies: readonly Allergen[],
): Allergen[] {
  const dishes = [{ menuItemId: line.menuItemId, options: line.options }, ...(line.choices ?? [])].flatMap(
    (d) => {
      const item = items.get(d.menuItemId)
      return item ? allergensOf(item, d.options) : []
    },
  )
  return [...new Set(dishes.filter((a) => allergies.includes(a)))]
}

/** Whether a tap can add the item straight away, or something has to be chosen first. */
export function needsChoice(item: SellableItem, options: ChosenOption[] = defaultOptions(item)): boolean {
  // A market price not set today is typed, and a dish taken several at a time starts at that number.
  if (item.soldBy !== 'portion' || item.comboSteps.length > 0 || item.priced === false) return true
  if ((item.minQty ?? 1) > 1) return true
  const chosen = new Set(options.map((c) => c.optionId))
  return activeGroups(item.groups, chosen).some(
    (g) => g.min > g.options.filter((o) => chosen.has(o.id)).length,
  )
}
