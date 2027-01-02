import { useText } from './text.ts'
import { Button } from './ui.tsx'

export interface Way {
  id: string
  name: { en: string; ar: string }
  asksPhone?: boolean | undefined
}

/** Paying later and the like, beside the card. */
export function OtherWays({
  ways,
  busy,
  phone,
  onPhone,
  onChoose,
}: {
  ways: Way[]
  busy: boolean
  phone: string
  onPhone: (phone: string) => void
  onChoose: (id: string) => void
}) {
  const x = useText()
  return (
    <section aria-label={x.t('bill.other_ways')} className="grid gap-2">
      <h2 className="font-semibold">{x.t('bill.other_ways')}</h2>
      {ways.some((way) => way.asksPhone) && (
        <label className="grid gap-1">
          {x.t('bill.mobile')}
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => onPhone(e.target.value)}
            className="min-h-12 rounded-control border border-line bg-surface px-3"
          />
        </label>
      )}
      {ways.map((way) => (
        <Button
          key={way.id}
          wide
          disabled={busy || (way.asksPhone && phone.trim().length < 9)}
          onClick={() => onChoose(way.id)}
        >
          {x.lang === 'ar' ? way.name.ar : way.name.en}
        </Button>
      ))}
    </section>
  )
}
