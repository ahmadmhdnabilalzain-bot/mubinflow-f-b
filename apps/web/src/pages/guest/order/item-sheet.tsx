import type { Allergen, GuestItem, GuestLineInput, GuestMenu } from '@mubinflow/contracts'
import { useState } from 'react'
import { built, contained, containsText } from './allergens.ts'
import { unitPrice } from './cart.ts'
import {
  asked,
  complete,
  defaults,
  least as fewest,
  optionsOf,
  type Picked,
  pickedFrom,
  type Steps,
  times,
} from './choices.ts'
import { useGuide } from './guide.tsx'
import { picture } from './menu.tsx'
import { ReadAloud } from './read-aloud.tsx'
import { hasUsualSpice, rememberSpice, withSpice } from './spice.ts'
import { spoken } from './spoken.ts'
import { useText } from './text.ts'
import { Button, cx, Field, Sheet } from './ui.tsx'

function Choices({
  item,
  picked,
  onChange,
}: {
  item: GuestItem
  picked: Picked
  onChange: (next: Picked) => void
}) {
  const x = useText()
  return asked(item, picked).map((group) => {
    const chosen = picked[group.id] ?? []
    const one = group.max === 1 && group.min === 1
    const toggle = (id: string) => {
      const next = one
        ? [id]
        : chosen.includes(id)
          ? chosen.filter((c) => c !== id)
          : [...chosen, id].slice(-group.max)
      const after: Picked = { ...picked, [group.id]: next }
      // An option that asks a further question starts it with its usual answer.
      for (const inner of group.options.flatMap((o) =>
        next.includes(o.id) && o.followUp ? o.followUp : [],
      )) {
        after[inner.id] ??= inner.options
          .filter((o) => o.isDefault && !o.soldOut)
          .slice(0, inner.max)
          .map((o) => o.id)
      }
      onChange(after)
    }
    return (
      <fieldset key={group.id}>
        <legend className="mb-1 font-semibold">
          {x.name(group)}
          {group.min > 0 && <span className="text-sm font-normal text-ink-soft"> {x.t('required')}</span>}
        </legend>
        <div className="flex flex-wrap gap-2">
          {group.options.map((option) => (
            <span key={option.id} className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={chosen.includes(option.id)}
                disabled={option.soldOut}
                onClick={() => toggle(option.id)}
                className={cx(
                  'min-h-12 rounded-control border px-4 disabled:opacity-50',
                  chosen.includes(option.id)
                    ? 'border-brand bg-brand text-on-brand'
                    : 'border-line bg-surface',
                )}
              >
                {x.name(option)}
                {option.priceFils > 0 && <span className="num"> +{x.money(option.priceFils)}</span>}
              </button>
              {option.maxQty > 1 && chosen.includes(option.id) && (
                <>
                  <Button
                    look="secondary"
                    aria-label={x.t('less_of', { name: x.name(option) })}
                    onClick={() => {
                      const next = [...chosen]
                      next.splice(next.lastIndexOf(option.id), 1)
                      onChange({ ...picked, [group.id]: next })
                    }}
                  >
                    −
                  </Button>
                  <output className="num">{times(chosen, option.id)}</output>
                  <Button
                    look="secondary"
                    aria-label={x.t('more_of', { name: x.name(option) })}
                    disabled={times(chosen, option.id) >= option.maxQty || chosen.length >= group.max}
                    onClick={() => onChange({ ...picked, [group.id]: [...chosen, option.id] })}
                  >
                    +
                  </Button>
                </>
              )}
            </span>
          ))}
        </div>
      </fieldset>
    )
  })
}

/** How much comes, and the venue's photo with a hand or a fork beside it. */
function Portion({ item }: { item: GuestItem }) {
  const x = useText()
  const said = [
    item.portionGrams && x.t('portion.grams', { grams: item.portionGrams }),
    item.pieces && x.t('portion.pieces', { count: item.pieces }),
    item.serves && x.t('portion.serves', { count: item.serves }),
  ].filter(Boolean)
  return (
    <>
      {said.length > 0 && (
        <p className="font-medium" data-testid="portion">
          {said.join(' · ')}
        </p>
      )}
      {item.sizePhotoFileId && (
        <figure className="grid gap-1">
          <img
            src={picture(item.sizePhotoFileId, 640)}
            alt={x.t('portion.photo')}
            loading="lazy"
            className="aspect-video w-full rounded-control object-cover"
          />
          <figcaption className="text-sm text-ink-soft">{x.t('portion.photo')}</figcaption>
        </figure>
      )}
    </>
  )
}

export function ItemSheet({
  menu,
  item,
  allergies,
  canOrder,
  line,
  onAdd,
  onClose,
}: {
  menu: GuestMenu
  item: GuestItem
  /** A line of the basket being changed. */
  line?: GuestLineInput | undefined
  allergies: readonly Allergen[]
  canOrder: boolean
  onAdd: (input: GuestLineInput) => void
  onClose: () => void
}) {
  const x = useText()
  const approx = useGuide()
  const items = new Map(menu.items.map((i) => [i.id, i]))
  const [picked, setPicked] = useState<Picked>(() =>
    line ? pickedFrom(item, line.options) : withSpice(item, defaults(item)),
  )
  const least = fewest(item)
  const [qty, setQty] = useState(line ? line.qty / 1000 : least)
  const [note, setNote] = useState(line?.note ?? '')
  const [agreed, setAgreed] = useState(line?.confirmAllergy ?? false)
  // The dishes chosen in each step of a set menu, with each dish's own choices.
  const [steps, setSteps] = useState<Steps>(() =>
    Object.fromEntries(
      item.comboSteps.flatMap((s) => {
        const chosen = (line?.choices ?? []).flatMap((c) => {
          const dish = c.stepId === s.id ? items.get(c.menuItemId) : undefined
          return dish ? [{ itemId: dish.id, picked: pickedFrom(dish, c.options) }] : []
        })
        if (line) return [[s.id, chosen]]
        const only = s.choices.length === 1 ? items.get(s.choices[0]?.itemId ?? '') : undefined
        return only ? [[s.id, [{ itemId: only.id, picked: withSpice(only, defaults(only)) }]]] : []
      }),
    ),
  )
  const choices = item.comboSteps.flatMap((s) =>
    (steps[s.id] ?? []).map((chosen) => ({
      stepId: s.id,
      menuItemId: chosen.itemId,
      options: optionsOf(items.get(chosen.itemId), chosen.picked),
    })),
  )
  /** A step of one swaps its dish; a step of several takes dishes until it is full, and a tap takes one out. */
  const pick = (step: { id: string; max: number }, dish: GuestItem) => {
    const now = steps[step.id] ?? []
    const without = now.filter((c) => c.itemId !== dish.id)
    const added = { itemId: dish.id, picked: withSpice(dish, defaults(dish)) }
    const next =
      step.max === 1
        ? [added]
        : without.length < now.length
          ? without
          : now.length < step.max
            ? [...now, added]
            : now
    setSteps({ ...steps, [step.id]: next })
  }
  const input: GuestLineInput = {
    menuItemId: item.id,
    qty: qty * 1000,
    options: optionsOf(item, picked),
    ...(item.comboSteps.length ? { choices } : {}),
    ...(note.trim() ? { note: note.trim() } : {}),
  }
  const dish = built(item, items, input)
  const conflicts = allergies.filter((a) => dish.allergens.includes(a))
  const ready =
    complete(item, picked) &&
    item.comboSteps.every((s) => {
      const chosen = steps[s.id] ?? []
      return (
        chosen.length >= s.min &&
        chosen.every((c) => {
          const dish = items.get(c.itemId)
          return dish !== undefined && complete(dish, c.picked)
        })
      )
    }) &&
    (conflicts.length === 0 || agreed)
  const orderable = canOrder && !item.soldOut && !item.askStaff
  const description = (x.lang === 'ar' && item.descriptionAr) || item.description

  return (
    <Sheet
      title={x.name(item)}
      onClose={onClose}
      footer={
        orderable ? (
          <div className="grid gap-2">
            {approx(unitPrice(menu, input) * qty) && (
              <p className="text-center text-sm text-ink-soft" data-testid="guide-amount">
                <bdi className="num">{approx(unitPrice(menu, input) * qty)}</bdi> · {x.t('guide.short')}
              </p>
            )}
            {conflicts.length > 0 && (
              <label className="flex items-start gap-3 rounded-control bg-danger-soft p-3 font-semibold text-danger">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-1 size-5"
                />
                {x.t('allergy_agree', {
                  list: conflicts.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')),
                })}
              </label>
            )}
            <Button
              wide
              disabled={!ready}
              onClick={() => {
                rememberSpice(item, picked)
                for (const c of choices) {
                  const dish = items.get(c.menuItemId)
                  const chosen = steps[c.stepId]?.find((s) => s.itemId === c.menuItemId)
                  if (dish && chosen) rememberSpice(dish, chosen.picked)
                }
                onAdd(agreed ? { ...input, confirmAllergy: true } : input)
              }}
            >
              {x.t(line ? 'save_line' : 'add', { amount: x.money(unitPrice(menu, input) * qty) })}
            </Button>
          </div>
        ) : (
          <p className="text-center font-semibold">
            {item.soldOut ? x.t('sold_out') : item.askStaff ? x.t(`ask.${item.askStaff}`) : x.t('ask.order')}
          </p>
        )
      }
    >
      <div className="grid gap-4">
        {item.imageFileId && (
          <figure className="grid gap-1">
            <img
              src={picture(item.imageFileId, 640)}
              alt=""
              className="aspect-video w-full rounded-control object-cover"
            />
            {item.pictureMade && (
              <figcaption className="text-sm font-medium text-ink-soft">{x.t('picture_made')}</figcaption>
            )}
            {item.pictureCredit && (
              <figcaption className="text-xs text-ink-soft">
                {x.t('photo_by', { credit: item.pictureCredit })}
              </figcaption>
            )}
          </figure>
        )}
        {description && <p>{description}</p>}
        <ReadAloud label={x.t('read.dish')} texts={() => [spoken(x, item, items)]} />
        <Portion item={item} />
        {(item.substituteAllergens?.length ?? 0) > 0 && (
          <p role="note" className="rounded-card border border-line p-3 font-semibold text-warn">
            {x.t('substitute_contains', {
              list: item.substituteAllergens.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')),
            })}
          </p>
        )}
        <p className="text-sm text-ink-soft" data-testid="contains" aria-live="polite">
          {[
            containsText(x, dish.allergens),
            ...item.diets.map((d) => x.t(`diet.${d}`)),
            item.containsAlcohol && x.t('alcohol'),
            item.containsPork && x.t('pork'),
            dish.calories !== null && x.t('calories', { calories: dish.calories }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {item.needsId && orderable && <p className="font-medium">{x.t('needs_id')}</p>}
        {orderable && (
          <>
            <Choices item={item} picked={picked} onChange={setPicked} />
            {hasUsualSpice(item) && <p className="text-sm text-ink-soft">{x.t('spice.usual')}</p>}
            {item.comboSteps.map((step) => {
              const chosen = steps[step.id] ?? []
              return (
                <fieldset key={step.id} className="grid gap-2">
                  <legend className="mb-1 font-semibold">
                    {x.name(step)}
                    {step.max > 1 && (
                      <span className="ms-2 font-normal text-ink-soft">
                        {x.t('picked_of', { picked: chosen.length, count: step.max })}
                      </span>
                    )}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {step.choices.map((c) => {
                      const option = items.get(c.itemId)
                      return option ? (
                        <button
                          key={c.itemId}
                          type="button"
                          aria-pressed={chosen.some((x) => x.itemId === c.itemId)}
                          disabled={option.soldOut || option.askStaff !== null}
                          onClick={() => pick(step, option)}
                          className={cx(
                            'min-h-12 rounded-control border px-4 disabled:opacity-50',
                            chosen.some((x) => x.itemId === c.itemId)
                              ? 'border-brand bg-brand text-on-brand'
                              : 'border-line bg-surface',
                          )}
                        >
                          {x.name(option)}
                          {c.surchargeFils > 0 && <span className="num"> +{x.money(c.surchargeFils)}</span>}
                          <span className="block text-sm">{containsText(x, contained(option, items))}</span>
                        </button>
                      ) : null
                    })}
                  </div>
                  {chosen.map((c) => {
                    const dish = items.get(c.itemId)
                    return dish ? (
                      <Choices
                        key={c.itemId}
                        item={dish}
                        picked={c.picked}
                        onChange={(next) =>
                          setSteps({
                            ...steps,
                            [step.id]: chosen.map((o) =>
                              o.itemId === c.itemId ? { ...o, picked: next } : o,
                            ),
                          })
                        }
                      />
                    ) : null
                  })}
                </fieldset>
              )
            })}
            <Field
              area
              label={x.t('note')}
              hint={x.t('note_hint')}
              value={note}
              onChange={setNote}
              maxLength={120}
            />
            <div className="flex items-center justify-center gap-4">
              <Button
                look="secondary"
                aria-label={x.t('less')}
                disabled={qty <= least}
                onClick={() => setQty(qty - 1)}
              >
                −
              </Button>
              <output aria-label={x.t('quantity')} className="text-xl font-semibold num">
                {qty}
              </output>
              <Button
                look="secondary"
                aria-label={x.t('more')}
                disabled={qty >= 20}
                onClick={() => setQty(qty + 1)}
              >
                +
              </Button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
