import { Delete } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useT } from '../i18n/index.tsx'
import { cx } from '../lib/cx.ts'
import { Button } from './button.tsx'

/** Number pad for PINs. Works by touch and keyboard. Digits are never shown. */
export function PinPad({
  label,
  busy,
  error,
  onSubmit,
}: {
  label: string
  busy?: boolean
  error?: string | undefined
  onSubmit: (pin: string) => void
}) {
  const t = useT('common')
  const [pin, setPin] = useState('')
  const press = useEffectEvent((key: string, event?: KeyboardEvent) => {
    if (busy) return
    if (/^\d$/.test(key)) setPin((p) => (p.length < 6 ? p + key : p))
    else if (key === 'Backspace') setPin((p) => p.slice(0, -1))
    else if (key === 'Enter' && pin.length >= 4) {
      // Enter confirms the PIN. It must not also press whatever has focus, such as the close button.
      event?.preventDefault()
      submit()
    }
  })
  const submit = () => {
    onSubmit(pin)
    setPin('')
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => press(event.key, event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="mx-auto grid w-full max-w-72 gap-4">
      <div className="text-center">
        <p className="text-sm text-ink-soft">{label}</p>
        <p className="mt-3 flex h-5 justify-center gap-3" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              className={cx(
                'size-3.5 rounded-full border-2',
                i < pin.length ? 'border-brand bg-brand' : i < 4 ? 'border-ink-soft' : 'border-line',
              )}
            />
          ))}
        </p>
        <p className="mt-2 min-h-5 text-sm text-danger" role="alert">
          {error}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2.5" dir="ltr">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <Button key={d} variant="secondary" size="lg" className="text-2xl num" onClick={() => press(d)}>
            {d}
          </Button>
        ))}
        <Button variant="quiet" size="lg" aria-label={t('delete')} onClick={() => press('Backspace')}>
          <Delete className="size-6" aria-hidden />
        </Button>
        <Button variant="secondary" size="lg" className="text-2xl num" onClick={() => press('0')}>
          0
        </Button>
        <Button size="lg" busy={busy ?? false} disabled={pin.length < 4} onClick={submit}>
          {t('confirm')}
        </Button>
      </div>
    </div>
  )
}
