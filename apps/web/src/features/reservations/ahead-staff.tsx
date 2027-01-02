import { type Reservation, reservationsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, CheckboxField, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

const DOCUMENTS = ['emirates_id', 'passport', 'driving_licence', 'gcc_id'] as const

/** What a booked party paid for ahead, as the host looks after it: the ID, and what cannot be served. */
export function AheadForStaff({ reservation: r }: { reservation: Reservation }) {
  const t = useT('reservations')
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const { lang } = useI18n()
  const ahead = useApi(reservationsApi.aheadOfBooking, { params: { id: r.id }, live: ['ordering'] })
  const [document, setDocument] = useState<(typeof DOCUMENTS)[number]>('emirates_id')
  const [gone, setGone] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [requestId, setRequestId] = useState(newId)
  const refreshes = [reservationsApi.aheadOfBooking, reservationsApi.day]
  const seen = useAction(reservationsApi.aheadIdSeen, { refreshes })
  const cannot = useAction(reservationsApi.aheadCannotServe, {
    refreshes,
    onDone: () => {
      setGone([])
      setRequestId(newId())
      toast('done', t('ahead.sent_back'))
    },
  })
  const order = ahead.data?.order
  if (order?.state !== 'paid') return null
  return (
    <section aria-label={t('ahead.title')} className="grid gap-3 rounded-card border border-line p-3">
      <h3 className="font-semibold">{t('ahead.title')}</h3>
      {order.lines.map((l) => (
        <CheckboxField
          key={l.id}
          label={`${l.qty / 1000} × ${lang === 'ar' ? (l.nameAr ?? l.name) : l.name}`}
          checked={gone.includes(l.id)}
          onChange={(on) => setGone(on ? [...gone, l.id] : gone.filter((x) => x !== l.id))}
        />
      ))}
      {ahead.data?.idNeeded && (
        <div className="grid gap-2 rounded-card border border-warn bg-warn-soft p-3">
          <p>{t('ahead.id_needed')}</p>
          <SelectField
            label={t('ahead.document')}
            value={document}
            onChange={(e) => setDocument(e.target.value as typeof document)}
            options={DOCUMENTS.map((d) => ({ value: d, label: t(`ahead.document.${d}`) }))}
          />
          <Button
            size="lg"
            busy={seen.isPending}
            onClick={() => seen.mutate({ params: { id: r.id }, body: { document } })}
          >
            {t('ahead.id_seen')}
          </Button>
        </div>
      )}
      {gone.length > 0 && (
        <div className="grid gap-2">
          <TextField
            label={t('message_to_guest')}
            maxLength={300}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <Button
            size="lg"
            variant="secondary"
            busy={cannot.isPending}
            onClick={() =>
              cannot.mutate({
                params: { id: r.id },
                body: {
                  requestId,
                  lineIds: gone,
                  ...(message.trim() ? { message: message.trim() } : {}),
                },
              })
            }
          >
            {t('ahead.cannot_serve')}
          </Button>
        </div>
      )}
      {(seen.error || cannot.error) && (
        <p role="alert" className="text-danger">
          {errorText(seen.error ?? cannot.error)}
        </p>
      )}
    </section>
  )
}
