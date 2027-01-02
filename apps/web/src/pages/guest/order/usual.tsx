import type { GuestItem, GuestMenu, GuestState, GuestUsual } from '@mubinflow/contracts'
import { activeGroups, allGroups } from '@mubinflow/core'
import type { Chosen } from './cart.ts'
import { lineTotal } from './cart.ts'
import { useText } from './text.ts'
import { Button } from './ui.tsx'

type Line = GuestUsual['lines'][number]

const picksFit = (item: GuestItem, picks: Line['options']) => {
  const options = new Map(
    allGroups(item.groups)
      .flatMap((g) => g.options)
      .map((o) => [o.id, o]),
  )
  return (
    picks.every((p) => options.get(p.optionId)?.soldOut === false) &&
    activeGroups(item.groups, new Set(picks.map((p) => p.optionId))).every((g) => {
      const chosen = picks.filter((p) => g.options.some((o) => o.id === p.optionId))
      const count = chosen.reduce((sum, p) => sum + p.qty, 0)
      return count >= g.min && count <= g.max
    })
  )
}

/** Whether a dish they had can be ordered today, just as they had it. */
export function stillOrderable(menu: GuestMenu, line: Line): boolean {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  const dish = (id: string) => {
    const item = items.get(id)
    return item && !item.soldOut && !item.askStaff ? item : null
  }
  const item = dish(line.menuItemId)
  if (!item || !picksFit(item, line.options)) return false
  return item.comboSteps.every((step) => {
    const picked = line.choices.filter((c) => c.stepId === step.id)
    return (
      picked.length >= step.min &&
      picked.length <= step.max &&
      picked.every((c) => {
        const part = dish(c.menuItemId)
        return part && step.choices.some((s) => s.itemId === c.menuItemId) && picksFit(part, c.options)
      })
    )
  })
}

/** "Your usual": one tap puts it in the basket. Anything they are allergic to is asked about before it is sent. */
export function Usual({
  menu,
  known,
  onRepeat,
  onPick,
}: {
  menu: GuestMenu
  known: NonNullable<GuestState['known']>
  onRepeat: (lines: Chosen['input'][]) => void
  onPick: (item: GuestItem) => void
}) {
  const x = useText()
  const items = new Map(menu.items.map((i) => [i.id, i]))
  const all = known.usual?.lines ?? []
  const lines = all.filter((l) => stillOrderable(menu, l))
  const input = (l: Line): Chosen['input'] => ({
    menuItemId: l.menuItemId,
    qty: l.qty,
    options: l.options,
    ...(l.choices.length ? { choices: l.choices } : {}),
  })
  const liked = known.liked.flatMap((id) => {
    const item = items.get(id)
    return item && !item.soldOut ? [item] : []
  })
  const warns = (id: string) => {
    const found = items.get(id)?.allergens.filter((a) => known.allergies.includes(a)) ?? []
    return found.length
      ? x.t('contains', { list: found.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')) })
      : null
  }
  if (lines.length === 0 && liked.length === 0) return null
  return (
    <section className="grid gap-2 rounded-card border border-line bg-surface p-3">
      {lines.length > 0 && (
        <>
          <h2 className="text-lg font-semibold">
            {x.t(known.usual?.kind === 'usual' ? 'usual.title' : 'usual.last')}
          </h2>
          <ul className="grid gap-1">
            {lines.map((l) => {
              const item = items.get(l.menuItemId)
              return item ? (
                <li key={l.menuItemId} className="flex justify-between gap-3">
                  <span>
                    <span className="num">{l.qty / 1000} × </span>
                    {x.name(item)}
                    {warns(l.menuItemId) && (
                      <span className="block text-sm font-semibold text-danger">{warns(l.menuItemId)}</span>
                    )}
                  </span>
                  <span className="num">{x.money(lineTotal(menu, { key: '', input: input(l) }))}</span>
                </li>
              ) : null
            })}
          </ul>
          {lines.length < all.length && <p className="text-sm text-ink-soft">{x.t('usual.some_missing')}</p>}
          <Button wide onClick={() => onRepeat(lines.map(input))}>
            {x.t('usual.again')}
          </Button>
        </>
      )}
      {liked.length > 0 && (
        <>
          <h2 className="font-semibold">{x.t('usual.liked')}</h2>
          <ul className="flex flex-wrap gap-2">
            {liked.map((item) => (
              <li key={item.id}>
                <Button look="secondary" onClick={() => onPick(item)}>
                  {x.name(item)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
