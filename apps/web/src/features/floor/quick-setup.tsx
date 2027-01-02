import { floorApi, QuickSetupInput, type TableKind } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/floor/ar.json'
import en from '@/shared/i18n/locales/floor/en.json'
import { Button, CheckboxField, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'
import { useSendingKey } from './sending-key.ts'

interface Line {
  key: 'hall' | 'outside' | 'bar' | 'vip'
  kind: TableKind
  count: string
  seats: string
  outdoor: boolean
  smoking: boolean
}

const START: Line[] = [
  { key: 'hall', kind: 'table', count: '12', seats: '4', outdoor: false, smoking: false },
  { key: 'outside', kind: 'table', count: '6', seats: '4', outdoor: true, smoking: false },
  { key: 'bar', kind: 'bar_seat', count: '', seats: '1', outdoor: false, smoking: false },
  { key: 'vip', kind: 'vip', count: '', seats: '8', outdoor: false, smoking: false },
]

/** "12 tables in the hall, 6 outside": one short form that creates and names them all. */
export function QuickSetup({ onDone }: { onDone?: () => void }) {
  const t = useT('floor')
  const errorText = useErrorText('floor')
  const toast = useToast()
  const [lines, setLines] = useState(START)
  const [problem, setProblem] = useState<string>()
  const create = useAction(floorApi.quickSetup, {
    refreshes: [floorApi.getPlan, floorApi.listTables],
    onDone: () => {
      toast('done', t('setup.done'))
      onDone?.()
    },
  })
  const set = (key: Line['key'], change: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const sendingKey = useSendingKey(lines)
  const total = lines.reduce((sum, l) => sum + (Number(l.count) || 0), 0)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body = QuickSetupInput.safeParse({
      sendingKey,
      areas: lines
        .filter((l) => Number(l.count) > 0)
        .map((l) => ({
          // Areas carry their name in both languages from the start.
          name: en[`setup.area.${l.key}`],
          nameAr: ar[`setup.area.${l.key}`],
          kind: l.kind,
          count: Number(l.count),
          seats: Number(l.seats),
          outdoor: l.outdoor,
          smoking: l.smoking,
        })),
    })
    setProblem(body.success ? undefined : t('setup.check'))
    if (body.success) create.mutate({ body: body.data })
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {lines.map((line) => (
        <fieldset
          key={line.key}
          className="grid grid-cols-2 items-end gap-3 rounded-card border border-line p-4 sm:grid-cols-[1fr_6rem_6rem_auto]"
        >
          <legend className="sr-only">{t(`setup.area.${line.key}`)}</legend>
          <p className="col-span-2 self-center font-medium sm:col-span-1" aria-hidden>
            {t(`setup.area.${line.key}`)}
          </p>
          <TextField
            label={t('setup.count')}
            aria-label={`${t(`setup.area.${line.key}`)}: ${t('setup.count')}`}
            inputMode="numeric"
            dir="ltr"
            value={line.count}
            placeholder="0"
            onChange={(e) => set(line.key, { count: e.target.value.replace(/\D/g, '') })}
          />
          <TextField
            label={t('seats')}
            aria-label={`${t(`setup.area.${line.key}`)}: ${t('seats')}`}
            inputMode="numeric"
            dir="ltr"
            value={line.seats}
            onChange={(e) => set(line.key, { seats: e.target.value.replace(/\D/g, '') })}
          />
          <div className="col-span-2 sm:col-span-1">
            <CheckboxField
              label={t('area.smoking')}
              checked={line.smoking}
              onChange={(smoking) => set(line.key, { smoking })}
            />
          </div>
        </fieldset>
      ))}
      {(problem || create.error) && (
        <p role="alert" className="text-sm text-danger">
          {problem ?? errorText(create.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={create.isPending} disabled={total === 0}>
        {t('setup.create', { count: total })}
      </Button>
    </form>
  )
}

export function QuickSetupDialog({ onClose }: { onClose: () => void }) {
  const t = useT('floor')
  return (
    <Dialog open onClose={onClose} title={t('setup.title')} description={t('setup.intro')} size="lg">
      <QuickSetup onDone={onClose} />
    </Dialog>
  )
}
