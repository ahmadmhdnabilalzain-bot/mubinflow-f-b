import type { Allergen, SellableGroup, SellableItem } from '@mubinflow/contracts'
import { activeGroups, settleChoices } from '@mubinflow/core'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useFoodWords } from '@/entities/order'
import { ScaleButton } from '@/features/devices/scale-button'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, MoneyField, TextField } from '@/shared/ui'
import { type BasketLine, conflictsOf, defaultOptions } from './basket.ts'
import { Chip, Stepper } from './choice-chip.tsx'

type Chosen = BasketLine['options']

/** How much of the group is chosen: an extra taken twice counts twice. */
const taken = (group: SellableGroup, chosen: Chosen) =>
  chosen.filter((c) => group.options.some((o) => o.id === c.optionId)).reduce((sum, c) => sum + c.qty, 0)

function toggle(group: SellableGroup, chosen: Chosen, optionId: string): Chosen {
  const inGroup = new Set(group.options.map((o) => o.id))
  if (chosen.some((c) => c.optionId === optionId)) {
    // A required single choice stays chosen.
    return group.min === 1 && group.max === 1 ? chosen : chosen.filter((c) => c.optionId !== optionId)
  }
  const others = group.max === 1 ? chosen.filter((c) => !inGroup.has(c.optionId)) : chosen
  if (taken(group, others) >= group.max) return chosen
  return [...others, { optionId, qty: 1 }]
}

const asked = (item: SellableItem, chosen: Chosen) =>
  activeGroups(item.groups, new Set(chosen.map((c) => c.optionId)))

export const complete = (item: SellableItem, chosen: Chosen) =>
  asked(item, chosen).every((g) => {
    const count = taken(g, chosen)
    return count >= g.min && count <= g.max
  })

export function Options({
  item,
  chosen,
  onChange,
}: {
  item: SellableItem
  chosen: Chosen
  onChange: (chosen: Chosen) => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const change = (next: Chosen) => onChange(settleChoices(item.groups, chosen, next))
  return asked(item, chosen).map((group) => (
    <fieldset key={group.id} className="grid gap-2">
      <legend className="mb-2 font-semibold">
        {localName(group)}
        {group.min > 0 && (
          <span className="ms-2 text-sm font-normal text-ink-soft">{t('sheet.required')}</span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {group.options.map((option) => {
          const picked = chosen.find((c) => c.optionId === option.id)
          // As many as the menu allows of this one, within what the group still has room for.
          const most = picked ? Math.min(option.maxQty, group.max - taken(group, chosen) + picked.qty) : 0
          return (
            <div key={option.id} className="flex items-center gap-2">
              <Chip
                on={chosen.some((c) => c.optionId === option.id)}
                disabled={option.soldOut}
                onClick={() => change(toggle(group, chosen, option.id))}
              >
                {localName(option)}
                {option.priceFils > 0 && (
                  <span className="ms-2 text-sm opacity-80 num">+{format.amount(option.priceFils)}</span>
                )}
              </Chip>
              {picked && option.maxQty > 1 && (
                <Stepper
                  value={picked.qty}
                  max={most}
                  onChange={(qty) => onChange(chosen.map((c) => (c === picked ? { ...c, qty } : c)))}
                  label={localName(option)}
                  less={t('sheet.less_of', { name: localName(option) })}
                  more={t('sheet.more_of', { name: localName(option) })}
                />
              )}
              {picked && (group.kind === 'extra' || group.kind === 'choice') && (
                <Chip
                  on={picked.onSide === true}
                  onClick={() =>
                    onChange(chosen.map((c) => (c === picked ? { ...c, onSide: !c.onSide } : c)))
                  }
                >
                  {t('sheet.on_side', { name: localName(option) })}
                </Chip>
              )}
            </div>
          )
        })}
      </div>
    </fieldset>
  ))
}

/** Everything that can be chosen about one item. Opens only when something has to be, or to change a line. */
export function ItemSheet({
  item,
  items,
  line,
  allergies,
  seats,
  onClose,
  onSave,
  onRemove,
}: {
  item: SellableItem
  items: ReadonlyMap<string, SellableItem>
  /** The line being changed, or a fresh one. */
  line: BasketLine & { isNew: boolean }
  allergies: readonly Allergen[]
  seats: number
  onClose: () => void
  onSave: (line: BasketLine) => void
  onRemove?: (() => void) | undefined
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const words = useFoodWords()
  const [options, setOptions] = useState(() => (line.isNew ? defaultOptions(item) : line.options))
  const [choices, setChoices] = useState(() => line.choices ?? [])
  const least = item.soldBy === 'portion' ? (item.minQty ?? 1) : 1
  const typed = item.soldBy === 'open' || item.priced === false
  const [qty, setQty] = useState(item.soldBy === 'weight' ? 1 : Math.max(least, line.qty / 1000))
  const [grams, setGrams] = useState(item.soldBy === 'weight' && !line.isNew ? String(line.qty / 1000) : '')
  const [price, setPrice] = useState(line.openPriceFils ?? null)
  const [seat, setSeat] = useState(line.seat)
  const [course, setCourse] = useState(line.course)
  const [note, setNote] = useState(line.note)

  const draft: BasketLine = {
    key: line.key,
    menuItemId: item.id,
    qty: item.soldBy === 'weight' ? Math.round(Number(grams) * 1000) : qty * 1000,
    options,
    ...(item.comboSteps.length ? { choices } : {}),
    ...(typed && price !== null ? { openPriceFils: price } : {}),
    seat,
    course,
    note,
    confirmAllergy: line.confirmAllergy,
  }
  const conflicts = conflictsOf(draft, items, allergies)
  const ready =
    complete(item, options) &&
    item.comboSteps.every((s) => {
      const picked = choices.filter((c) => c.stepId === s.id)
      return (
        picked.length >= s.min &&
        picked.length <= s.max &&
        picked.every((c) => {
          const dish = items.get(c.menuItemId)
          return dish && complete(dish, c.options)
        })
      )
    }) &&
    (item.soldBy !== 'weight' || Number(grams) > 0) &&
    (!typed || price !== null)

  const pick = (stepId: string, max: number, menuItemId: string) => {
    const dish = items.get(menuItemId)
    if (!dish) return
    const others = choices.filter((c) => c.stepId !== stepId)
    const mine = choices.filter((c) => c.stepId === stepId)
    if (mine.some((c) => c.menuItemId === menuItemId)) {
      setChoices([...others, ...mine.filter((c) => c.menuItemId !== menuItemId)])
    } else if (max === 1 || mine.length < max) {
      setChoices([
        ...others,
        ...(max === 1 ? [] : mine),
        { stepId, menuItemId, options: defaultOptions(dish) },
      ])
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={localName(item)}
      footer={
        <>
          {onRemove && (
            <Button variant="secondary" size="lg" className="me-auto" onClick={onRemove}>
              {t('sheet.remove')}
            </Button>
          )}
          <Button
            size="lg"
            disabled={!ready}
            onClick={() =>
              onSave({ ...draft, confirmAllergy: conflicts.length > 0, sawAllergens: conflicts })
            }
          >
            {conflicts.length > 0 ? t('sheet.add_anyway') : line.isNew ? t('sheet.add') : t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {(item.substituteAllergens?.length ?? 0) > 0 && (
          <p role="note" className="flex gap-2 rounded-card border border-line p-3 font-semibold text-warn">
            <TriangleAlert className="size-6 shrink-0" aria-hidden />
            {t('sheet.substitute', { allergens: words.allergens(item.substituteAllergens) })}
          </p>
        )}
        {conflicts.length > 0 && (
          <p role="alert" className="flex gap-2 rounded-card bg-danger-soft p-3 font-semibold text-danger">
            <TriangleAlert className="size-6 shrink-0" aria-hidden />
            {t('allergy.contains', { allergens: words.allergens(conflicts) })}
          </p>
        )}
        {item.soldBy === 'weight' && (
          <TextField
            label={t('sheet.grams')}
            inputMode="numeric"
            dir="ltr"
            autoFocus
            value={grams}
            onChange={(e) => setGrams(e.target.value.replace(/\D/g, '').slice(0, 5))}
            hint={
              typed
                ? undefined
                : item.priceUnit === '100g'
                  ? t('sheet.per_100g', { price: format.money(Math.round(item.priceFils / 10)) })
                  : t('sheet.per_kilo', { price: format.money(item.priceFils) })
            }
          />
        )}
        {item.soldBy === 'weight' && <ScaleButton onWeight={(read) => setGrams(String(read))} />}
        {typed && <MoneyField label={t('sheet.price')} value={price} onChange={setPrice} autoFocus />}
        <Options item={item} chosen={options} onChange={setOptions} />
        {item.comboSteps.map((step) => (
          <div key={step.id} className="grid gap-3">
            <fieldset className="grid gap-2">
              <legend className="mb-2 font-semibold">{localName(step)}</legend>
              <div className="flex flex-wrap gap-2">
                {step.choices.map((choice) => {
                  const dish = items.get(choice.itemId)
                  return (
                    dish && (
                      <Chip
                        key={choice.itemId}
                        on={choices.some((c) => c.stepId === step.id && c.menuItemId === choice.itemId)}
                        disabled={dish.soldOut}
                        onClick={() => pick(step.id, step.max, choice.itemId)}
                      >
                        {localName(dish)}
                        {choice.surchargeFils > 0 && (
                          <span className="ms-2 text-sm opacity-80 num">
                            +{format.amount(choice.surchargeFils)}
                          </span>
                        )}
                      </Chip>
                    )
                  )
                })}
              </div>
            </fieldset>
            {choices
              .filter((c) => c.stepId === step.id)
              .map((c) => {
                const dish = items.get(c.menuItemId)
                return (
                  dish &&
                  dish.groups.length > 0 && (
                    <div key={c.menuItemId} className="grid gap-3 border-s-4 border-line ps-3">
                      <Options
                        item={dish}
                        chosen={c.options}
                        onChange={(next) =>
                          setChoices(choices.map((x) => (x === c ? { ...c, options: next } : x)))
                        }
                      />
                    </div>
                  )
                )
              })}
          </div>
        ))}
        {item.soldBy !== 'weight' && (
          <Stepper
            value={qty}
            min={least}
            onChange={setQty}
            label={t('sheet.quantity')}
            less={t('sheet.less')}
            more={t('sheet.more')}
          />
        )}
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 font-semibold">{t('seat.label')}</legend>
          <Chip on={seat === null} onClick={() => setSeat(null)}>
            {t('seat.none')}
          </Chip>
          {Array.from({ length: seats }, (_, i) => i + 1).map((n) => (
            <Chip key={n} on={seat === n} onClick={() => setSeat(n)}>
              {n}
            </Chip>
          ))}
        </fieldset>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-2 font-semibold">{t('course.label')}</legend>
          {[0, 1, 2, 3].map((c) => (
            <Chip key={c} on={course === c} onClick={() => setCourse(c)}>
              {t(`course.${c}`)}
            </Chip>
          ))}
        </fieldset>
        <TextField
          label={t('sheet.note')}
          hint={t('sheet.note_hint')}
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Dialog>
  )
}
