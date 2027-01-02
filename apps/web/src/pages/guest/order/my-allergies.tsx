import type { Allergen } from '@mubinflow/contracts'
import { ALLERGENS } from '@mubinflow/core'
import { useState } from 'react'
import { useText } from './text.ts'
import { Button, cx, Sheet } from './ui.tsx'

/**
 * For somebody the venue does not know: what they are allergic to, for this visit. It goes with the order to the
 * kitchen. Health data, so it is taken only with their yes.
 */
export function MyAllergies({
  mine,
  onChange,
}: {
  mine: readonly Allergen[]
  onChange: (allergies: Allergen[]) => void
}) {
  const x = useText()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Allergen[]>([])
  const [agreed, setAgreed] = useState(false)
  const list = (of: readonly Allergen[]) => of.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma'))
  const show = () => {
    setPicked([...mine])
    setAgreed(mine.length > 0)
    setOpen(true)
  }
  return (
    <>
      <Button look={mine.length ? 'secondary' : 'quiet'} onClick={show}>
        {mine.length ? x.t('mine.told', { list: list(mine) }) : x.t('mine.open')}
      </Button>
      {open && (
        <Sheet
          title={x.t('mine.title')}
          onClose={() => setOpen(false)}
          footer={
            <Button
              wide
              disabled={picked.length > 0 && !agreed}
              onClick={() => {
                onChange(picked)
                setOpen(false)
              }}
            >
              {x.t('mine.save')}
            </Button>
          }
        >
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-2">
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  aria-pressed={picked.includes(a)}
                  onClick={() =>
                    setPicked(picked.includes(a) ? picked.filter((p) => p !== a) : [...picked, a])
                  }
                  className={cx(
                    'min-h-12 rounded-control border px-4',
                    picked.includes(a)
                      ? 'border-danger bg-danger-soft font-semibold text-danger'
                      : 'border-line',
                  )}
                >
                  {x.t(`allergen.${a}`)}
                </button>
              ))}
            </div>
            <label className="flex items-start gap-3 rounded-control bg-sunken p-3">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-1 size-5"
              />
              {x.t('mine.consent')}
            </label>
          </div>
        </Sheet>
      )}
    </>
  )
}
