import { Delete } from 'lucide-react'
import { useT } from '@/shared/i18n'
import { Button } from '@/shared/ui'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '−', '0', '.']

/** A temperature typed with big keys, so wet or gloved hands can do it. */
export function TempPad({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT('compliance')
  const press = (key: string) => {
    if (key === '−') return onChange(value.startsWith('-') ? value.slice(1) : `-${value}`)
    const next = value + key
    if (/^-?\d{0,3}(\.\d?)?$/.test(next)) onChange(next)
  }
  return (
    <div className="grid gap-3">
      <output
        aria-label={t('check.temperature')}
        dir="ltr"
        className="block rounded-card border border-line bg-sunken py-4 text-center text-5xl font-semibold num"
      >
        {value || '0'}
        <span className="text-2xl text-ink-soft"> °C</span>
      </output>
      <div dir="ltr" className="grid grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <Button
            key={key}
            variant="secondary"
            size="lg"
            aria-label={key === '−' ? t('check.minus') : key === '.' ? t('check.point') : key}
            onClick={() => press(key)}
          >
            {key}
          </Button>
        ))}
        <Button
          variant="quiet"
          size="lg"
          className="col-span-3"
          icon={<Delete className="size-5" aria-hidden />}
          onClick={() => onChange(value.slice(0, -1))}
        >
          {t('check.erase')}
        </Button>
      </div>
    </div>
  )
}

/** Tenths of a degree from what was typed, or null when nothing usable was typed. */
export const toTenths = (typed: string): number | null =>
  /\d/.test(typed) ? Math.round(Number(typed) * 10) : null
