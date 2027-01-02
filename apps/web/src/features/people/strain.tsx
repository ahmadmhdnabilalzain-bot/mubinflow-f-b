import { peopleApi, type StrainLimits, type StrainView } from '@mubinflow/contracts'
import { useState } from 'react'
import { useDuration } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Card, Dialog, QueryView, TextField, useErrorText } from '@/shared/ui'

/** Who has been working too much, with what made it so. Nothing is shown about anybody within the limits. */
export function TooMuch() {
  const t = useT('people')
  const view = useApi(peopleApi.strain, { live: ['people.attendance'] })
  const [editing, setEditing] = useState(false)
  return (
    <div className="mb-4 print:hidden">
      <Card title={t('strain.title')}>
        <QueryView query={view}>
          {(data) => (
            <div className="grid gap-3">
              <p className="text-sm text-ink-soft">{t('strain.intro')}</p>
              {data.people.length === 0 ? <p>{t('strain.none')}</p> : <People data={data} />}
              <Button variant="quiet" className="justify-self-start" onClick={() => setEditing(true)}>
                {t('strain.limits')}
              </Button>
              {editing && <Limits initial={data.limits} onClose={() => setEditing(false)} />}
            </div>
          )}
        </QueryView>
      </Card>
    </div>
  )
}

function People({ data }: { data: StrainView }) {
  const t = useT('people')
  const localName = useLocalName()
  const duration = useDuration()
  const { limits } = data
  return (
    <ul className="grid gap-2">
      {data.people.map((p) => (
        <li key={p.staff.id} className="border-line border-t pt-2" data-testid="too-much">
          <span className="font-semibold">
            {localName(p.staff)} · {t(`job.${p.staff.job}`)}
          </span>
          <ul className="text-sm">
            {p.flags.map((flag) => (
              <li key={flag}>
                {flag === 'late_nights'
                  ? t('strain.lateNights', { count: p.lateNights, time: limits.lateAfter })
                  : flag === 'short_rest'
                    ? t('strain.shortRests', {
                        count: p.shortRests,
                        hours: limits.restHours,
                        shortest: duration(p.shortestRestMinutes ?? 0),
                      })
                    : t('strain.longWeek', { hours: duration(p.maxWeekMinutes) })}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

function Limits({ initial, onClose }: { initial: StrainLimits; onClose: () => void }) {
  const t = useT('people')
  const errorText = useErrorText('people')
  const [form, setForm] = useState(initial)
  const save = useAction(peopleApi.saveStrainLimits, { refreshes: [peopleApi.strain], onDone: onClose })
  const number = (key: 'lateNights' | 'restHours' | 'shortRests' | 'weekHours', label: string) => (
    <TextField
      label={label}
      type="number"
      inputMode="numeric"
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('strain.limits')}
      footer={
        <Button busy={save.isPending} onClick={() => save.mutate({ body: form })}>
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField
          label={t('strain.lateAfter')}
          type="time"
          value={form.lateAfter}
          onChange={(e) => setForm({ ...form, lateAfter: e.target.value })}
        />
        {number('lateNights', t('strain.maxLate'))}
        {number('restHours', t('strain.restHours'))}
        {number('shortRests', t('strain.maxShort'))}
        {number('weekHours', t('strain.weekHours'))}
      </div>
    </Dialog>
  )
}
