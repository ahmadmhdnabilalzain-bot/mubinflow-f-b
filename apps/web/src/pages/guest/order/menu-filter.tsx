import { ALLERGENS, type GuestItem } from '@mubinflow/contracts'
import { useState } from 'react'
import { NOTHING, type Wants } from './filter.ts'
import { useText } from './text.ts'
import { Button, cx, Sheet } from './ui.tsx'

const DIETS = ['vegetarian', 'vegan', 'halal'] as const

const toggled = <T,>(list: readonly T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value]

/** Choosing what to leave off the menu: allergens, and the diets this venue states for any dish. */
export function MenuFilter({
  items,
  wants,
  onChange,
}: {
  items: readonly GuestItem[]
  wants: Wants
  onChange: (wants: Wants) => void
}) {
  const x = useText()
  const [draft, setDraft] = useState<Wants | null>(null)
  const count = wants.without.length + wants.diets.length
  const stated = DIETS.filter((d) => items.some((i) => i.diets.includes(d)))
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button
      key={label}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'min-h-12 rounded-control border px-4',
        on ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface',
      )}
    >
      {label}
    </button>
  )
  return (
    <>
      <Button look={count ? 'secondary' : 'quiet'} onClick={() => setDraft(wants)}>
        {count ? x.t('filter.on', { n: count }) : x.t('filter.open')}
      </Button>
      {draft && (
        <Sheet
          title={x.t('filter.title')}
          onClose={() => setDraft(null)}
          footer={
            <div className="grid grid-cols-2 gap-2">
              <Button
                look="quiet"
                onClick={() => {
                  onChange(NOTHING)
                  setDraft(null)
                }}
              >
                {x.t('filter.clear')}
              </Button>
              <Button
                onClick={() => {
                  onChange(draft)
                  setDraft(null)
                }}
              >
                {x.t('filter.show')}
              </Button>
            </div>
          }
        >
          <div className="grid gap-4">
            <fieldset className="grid gap-2">
              <legend className="mb-1 font-semibold">{x.t('filter.without')}</legend>
              <div className="flex flex-wrap gap-2">
                {ALLERGENS.map((a) =>
                  chip(draft.without.includes(a), x.t(`allergen.${a}`), () =>
                    setDraft({ ...draft, without: toggled(draft.without, a) }),
                  ),
                )}
              </div>
            </fieldset>
            {stated.length > 0 && (
              <fieldset className="grid gap-2">
                <legend className="mb-1 font-semibold">{x.t('filter.diet')}</legend>
                <div className="flex flex-wrap gap-2">
                  {stated.map((d) =>
                    chip(draft.diets.includes(d), x.t(`diet.${d}`), () =>
                      setDraft({ ...draft, diets: toggled(draft.diets, d) }),
                    ),
                  )}
                </div>
              </fieldset>
            )}
            <p className="text-sm text-ink-soft">{x.t('filter.note')}</p>
          </div>
        </Sheet>
      )}
    </>
  )
}
