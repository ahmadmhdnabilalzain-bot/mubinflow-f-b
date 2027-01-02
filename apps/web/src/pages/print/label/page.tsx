import { ALLERGENS } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/compliance/ar.json'
import en from '@/shared/i18n/locales/compliance/en.json'
import { Button, ChipGroup, TextField } from '@/shared/ui'

/** The local clock of the branch as a date-and-time field wants it. */
const local = (addHours = 0) => new Date(Date.now() + (4 + addHours) * 3_600_000).toISOString().slice(0, 16)

/** "01/01/2027 14:30": the same for everyone who reads the label. */
const stamp = (value: string) =>
  value ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)} ${value.slice(11, 16)}` : ''

/** A label for prepared food, in both languages, sized for a small label printer. */
export default function LabelPage() {
  const t = useT('compliance')
  const { me, branch } = useSession()
  const [food, setFood] = useState('')
  const [madeAt, setMadeAt] = useState(() => local())
  const [useBy, setUseBy] = useState(() => local(48))
  const [allergens, setAllergens] = useState<string[]>([])
  const [copies, setCopies] = useState('1')
  const count = Math.min(Math.max(Number(copies) || 1, 1), 50)
  const wrong = useBy <= madeAt
  const word = (key: keyof typeof en) => `${en[key]} / ${ar[key]}`
  const names = (words: Record<string, string>, separator: string) =>
    allergens.map((a) => words[`allergen.${a}`]).join(separator)

  return (
    <main className="mx-auto grid max-w-3xl gap-6 p-4 print:m-0 print:p-0">
      <style>{'@page { size: 60mm 40mm; margin: 0 }'}</style>
      <form className="grid gap-4 print:hidden" onSubmit={(e) => e.preventDefault()}>
        <div className="flex items-center gap-3">
          <Link
            to="/safety"
            aria-label={t('common:back')}
            className="grid size-14 place-items-center rounded-control hover:bg-sunken"
          >
            <ArrowLeft className="size-6 rtl:rotate-180" aria-hidden />
          </Link>
          <h1 className="text-2xl font-semibold">{t('label.title')}</h1>
        </div>
        <TextField label={t('label.food')} value={food} onChange={(e) => setFood(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField
            type="datetime-local"
            label={t('label.made')}
            value={madeAt}
            onChange={(e) => setMadeAt(e.target.value)}
          />
          <TextField
            type="datetime-local"
            label={t('label.use_by')}
            value={useBy}
            onChange={(e) => setUseBy(e.target.value)}
            error={wrong ? t('label.wrong_dates') : undefined}
          />
          <TextField
            type="number"
            min={1}
            max={50}
            label={t('label.copies')}
            value={copies}
            onChange={(e) => setCopies(e.target.value)}
          />
        </div>
        <p className="text-sm text-ink-soft">{t('label.chilled_rule')}</p>
        <ChipGroup
          label={t('label.allergens')}
          options={ALLERGENS.map((a) => ({ value: a, label: t(`allergen.${a}`) }))}
          value={allergens}
          onChange={setAllergens}
        />
        <div>
          <Button size="lg" disabled={!food.trim() || wrong} onClick={() => window.print()}>
            {t('label.print')}
          </Button>
        </div>
      </form>
      <div className="flex flex-wrap gap-4 print:block">
        {Array.from({ length: count }, (_, i) => (
          <article
            // biome-ignore lint/suspicious/noArrayIndexKey: copies are identical and never move
            key={i}
            data-testid="food-label"
            // The label reads the same whatever language the screen is in.
            dir="ltr"
            className={`h-[40mm] w-[60mm] overflow-hidden border border-black p-[2mm] text-[8pt] leading-tight text-black print:break-after-page print:border-0 ${i > 0 ? 'hidden print:block' : ''}`}
          >
            <p dir="auto" className="truncate text-[11pt] font-bold">
              {food || t('label.food')}
            </p>
            <p>{word('label.made')}</p>
            <p dir="ltr" className="font-semibold">
              {stamp(madeAt)}
            </p>
            <p>{word('label.use_by')}</p>
            <p dir="ltr" className="text-[10pt] font-bold">
              {stamp(useBy)}
            </p>
            <p className="font-semibold">
              {en['label.contains']}: {allergens.length ? names(en, ', ') : en['label.none']}
            </p>
            <p dir="rtl" className="font-semibold">
              {ar['label.contains']}: {allergens.length ? names(ar, '، ') : ar['label.none']}
            </p>
            <p className="truncate text-[6pt]">
              {me.company.name} · {branch.name} · {me.user.name}
            </p>
          </article>
        ))}
      </div>
    </main>
  )
}
