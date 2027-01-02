import type { GuestState } from '@mubinflow/contracts'
import { useState } from 'react'
import { api } from './api.ts'
import { problemText, useText } from './text.ts'
import { Button, Field, Problem, Sheet } from './ui.tsx'

/** "Have you been here before": a code to the phone brings the guest's allergies and wishes. */
export function Known({ state, onDone }: { state: GuestState; onDone: () => void }) {
  const x = useText()
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const [form, setForm] = useState({ phone: '', code: '', name: '' })
  const [error, setError] = useState<unknown>(null)
  const [wrong, setWrong] = useState(false)
  const set = (key: keyof typeof form) => (v: string) => setForm({ ...form, [key]: v })
  const run = async (work: () => Promise<unknown>) => {
    setError(null)
    setWrong(false)
    try {
      await work()
    } catch (e) {
      setError(e)
    }
  }
  if (state.known) {
    const { name, allergies, card } = state.known
    return (
      <div className="grid gap-2 rounded-control bg-brand-soft p-3">
        <p>
          <span className="font-semibold">{x.t('known.hello', { name })}</span>{' '}
          {allergies.length > 0 &&
            x.t('known.allergies', {
              list: allergies.map((a) => x.t(`allergen.${a}`)).join(x.t('list_comma')),
            })}
        </p>
        {card && (
          <dl aria-label={x.t('app.card')} className="grid gap-1 text-sm">
            <div className="flex justify-between gap-3">
              <dt>{x.t('card.points')}</dt>
              <dd className="font-semibold num">
                {card.points}
                {card.pointsValueFils > 0 && ` · ${x.money(card.pointsValueFils)}`}
              </dd>
            </div>
            {card.stamps.map((stamp) => (
              <div key={stamp.name} className="flex justify-between gap-3">
                <dt>{x.name(stamp)}</dt>
                <dd className="font-semibold num" dir="ltr">
                  {stamp.have} / {stamp.need}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    )
  }
  if (!state.canKnow) return null
  return (
    <>
      <Button look="quiet" onClick={() => setOpen(true)}>
        {x.t('known.open')}
      </Button>
      {open && (
        <Sheet title={x.t('known.title')} onClose={() => setOpen(false)}>
          <div className="grid gap-3">
            <p>{x.t('known.why')}</p>
            <Field
              label={x.t('phone')}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              ltr
              value={form.phone}
              onChange={set('phone')}
              maxLength={20}
            />
            {!sent ? (
              <Button
                wide
                disabled={form.phone.trim().length < 7}
                onClick={() =>
                  run(async () => {
                    await api.phoneCode({ phone: form.phone, language: x.lang })
                    setSent(true)
                  })
                }
              >
                {x.t('known.send')}
              </Button>
            ) : (
              <>
                <Field
                  label={x.t('known.code')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  ltr
                  value={form.code}
                  onChange={set('code')}
                  maxLength={6}
                />
                <Field
                  label={x.t('your_name')}
                  autoComplete="name"
                  value={form.name}
                  onChange={set('name')}
                  maxLength={80}
                />
                <Button
                  wide
                  disabled={form.code.length !== 6 || !form.name.trim()}
                  onClick={() =>
                    run(async () => {
                      const { known } = await api.phoneVerify({
                        code: form.code,
                        name: form.name,
                        language: x.lang,
                      })
                      if (!known) return setWrong(true)
                      setOpen(false)
                      onDone()
                    })
                  }
                >
                  {x.t('known.confirm')}
                </Button>
              </>
            )}
            <Problem>{wrong ? x.t('known.wrong') : error ? problemText(x, error) : null}</Problem>
          </div>
        </Sheet>
      )}
    </>
  )
}
