import { type BottleRun, nightlifeApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, TextField, useErrorText, useToast } from '@/shared/ui'

const REFRESH = [nightlifeApi.bottleRuns]

/** Bottles sold and not yet on their table. Each hand-over is said by whoever does it. */
export function BottleRuns() {
  const t = useT('nightlife')
  const runs = useApi(nightlifeApi.bottleRuns, { live: ['nightlife', 'ordering'] })
  if (!runs.data?.length) return null
  return (
    <section
      aria-label={t('runs.title')}
      className="mb-3 grid gap-2 rounded-card border border-line bg-surface p-3"
    >
      <h2 className="font-semibold">{t('runs.title')}</h2>
      <ul className="grid gap-2">
        {runs.data.map((run) => (
          <Run key={run.id} run={run} />
        ))}
      </ul>
    </section>
  )
}

function Run({ run }: { run: BottleRun }) {
  const t = useT('nightlife')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const [code, setCode] = useState('')
  const take = useAction(nightlifeApi.takeBottle, { refreshes: REFRESH })
  const deliver = useAction(nightlifeApi.deliverBottle, { refreshes: REFRESH })
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    take.mutate({ params: { id: run.id }, body: code ? { code: code.trim() } : {} }, failed)
    // The next scan starts in an empty box, whether this one was right or not.
    setCode('')
  }
  return (
    <li className="flex flex-wrap items-end justify-between gap-2">
      <span className="font-medium">
        <bdi>{name({ name: run.item, nameAr: run.itemAr })}</bdi> → <bdi>{run.where}</bdi>
        {run.takenBy && (
          <span className="block text-sm text-ink-soft">{t('runs.with', { name: run.takenBy })}</span>
        )}
      </span>
      {run.state === 'waiting' ? (
        <form onSubmit={submit} className="flex items-end gap-2">
          {run.needsCode && (
            <TextField
              label={t('runs.scan')}
              value={code}
              dir="ltr"
              autoComplete="off"
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          <Button type="submit" size="lg" busy={take.isPending} disabled={run.needsCode && !code.trim()}>
            {t('runs.take')}
          </Button>
        </form>
      ) : (
        <Button
          size="lg"
          busy={deliver.isPending}
          onClick={() => deliver.mutate({ params: { id: run.id } }, failed)}
        >
          {t('runs.delivered')}
        </Button>
      )}
    </li>
  )
}
