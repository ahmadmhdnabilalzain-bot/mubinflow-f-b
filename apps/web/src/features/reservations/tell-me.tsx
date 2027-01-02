import { reservationsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, ChipGroup, TextField, useErrorText } from '@/shared/ui'

/** The full times of a day: a guest picks one and is messaged if a table frees up. */
export function TellMe({
  branchId,
  date,
  party,
  known,
}: {
  branchId: string
  date: string
  party: number
  known: { name: string; phone: string }
}) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const errorText = useErrorText('reservations')
  const full = useApi(reservationsApi.onlineFull, { params: { branchId }, query: { date, partySize: party } })
  const [time, setTime] = useState('')
  const [form, setForm] = useState(known)
  const ask = useAction(reservationsApi.onlineWant)
  if (!full.data?.length) return null
  if (ask.isSuccess) return <p role="status">{t('tell.done')}</p>
  const ready = time && form.name.trim() && form.phone.replace(/\D/g, '').length >= 7
  return (
    <fieldset className="grid gap-3 rounded-card border border-line p-3" data-testid="tell-me">
      <legend className="px-1 font-medium">{t('tell.full')}</legend>
      <ChipGroup
        label={t('time')}
        value={time ? [time] : []}
        onChange={(next) => setTime(next.at(-1) ?? '')}
        options={full.data.map((s) => ({ value: s.time, label: s.time }))}
      />
      {time && (
        <>
          <TextField
            label={t('name')}
            autoComplete="name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <TextField
            label={t('phone')}
            type="tel"
            dir="ltr"
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          {ask.error && (
            <p role="alert" className="text-danger">
              {errorText(ask.error)}
            </p>
          )}
          <Button
            variant="secondary"
            busy={ask.isPending}
            disabled={!ready}
            onClick={() =>
              ask.mutate({
                params: { branchId },
                body: { date, time, partySize: party, ...form, language: lang },
              })
            }
          >
            {t('tell.me')}
          </Button>
        </>
      )}
    </fieldset>
  )
}
