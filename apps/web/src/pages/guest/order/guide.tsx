import type { GuestMenu } from '@mubinflow/contracts'
import { guideAmount } from '@mubinflow/core'
import { createContext, type ReactNode, useContext, useState } from 'react'
import { useText } from './text.ts'

type Rate = NonNullable<GuestMenu['guide']>[number]

const KEY = 'mf.guest.currency'

interface Guide {
  /** A price in the guest's own currency, as a guide. Null while none is chosen. Nothing is ever charged in it. */
  amount: (fils: number) => string | null
  rates: readonly Rate[]
  rate: Rate | undefined
  choose: (code: string) => void
}

const GuideContext = createContext<Guide>({
  amount: () => null,
  rates: [],
  rate: undefined,
  choose: () => {},
})
export const useGuide = () => useContext(GuideContext).amount

const kept = () => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

/** The currency this phone chose, of those the venue gives a rate for. */
export function GuideProvider({ rates, children }: { rates: GuestMenu['guide']; children: ReactNode }) {
  const x = useText()
  const [code, setCode] = useState(kept)
  const rate = rates?.find((r) => r.code === code)
  const amount = (fils: number) => {
    if (!rate) return null
    const format = new Intl.NumberFormat(x.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
      style: 'currency',
      currency: rate.code,
    })
    return `≈ ${format.format(guideAmount(fils, rate.rateMicros))}`
  }
  const choose = (next: string) => {
    setCode(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Refused storage: it holds while the page is open.
    }
  }
  return (
    <GuideContext.Provider value={{ amount, rates: rates ?? [], rate, choose }}>
      {children}
    </GuideContext.Provider>
  )
}

export function GuideChoice() {
  const { rates, rate, choose } = useContext(GuideContext)
  const x = useText()
  if (rates.length === 0) return null
  const names = new Intl.DisplayNames([x.lang], { type: 'currency' })
  return (
    <div className="grid gap-1">
      <select
        aria-label={x.t('guide.label')}
        value={rate?.code ?? ''}
        onChange={(e) => choose(e.target.value)}
        className="min-h-11 justify-self-start rounded-control border border-line bg-surface px-2"
      >
        <option value="">{x.t('guide.none')}</option>
        {rates.map((r) => (
          <option key={r.code} value={r.code}>
            {r.code} · {names.of(r.code)}
          </option>
        ))}
      </select>
      {rate && (
        <p className="text-sm text-ink-soft" data-testid="guide-note">
          {x.t(rate.code === 'USD' ? 'guide.peg' : 'guide.note', {
            code: rate.code,
            // Kept apart, so that an English name does not jumble an Arabic sentence.
            source: `\u2068${rate.source}\u2069`,
            date: new Intl.DateTimeFormat(x.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
              dateStyle: 'medium',
              timeZone: 'UTC',
            }).format(new Date(rate.asOf)),
          })}
        </p>
      )}
    </div>
  )
}
