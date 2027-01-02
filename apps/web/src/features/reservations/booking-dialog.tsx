import { BookInput, type Reservation, reservationsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, Dialog, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'
import { DetailsFields, detailsBody, NO_DETAILS } from './details-fields.tsx'
import { PartySize } from './party-size.tsx'
import { TimePicker } from './times.tsx'

/** Errors a manager can decide to ignore. */
export const CAN_OVERBOOK = [
  'no_table_free',
  'too_many_arrivals',
  'closed_that_day',
  'table_taken',
  'table_too_small',
]

/** Made for a phone call: how many, when, name, number. Everything else is folded away. */
export function BookingDialog({
  date,
  initial,
  onClose,
}: {
  date: string
  /** What is already known, such as who is on the phone. */
  initial?: { name: string; phone: string }
  onClose: (booked?: Reservation) => void
}) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [party, setParty] = useState(2)
  const [day, setDay] = useState(date)
  const [time, setTime] = useState('')
  const [name, setName] = useState(initial?.name ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [source, setSource] = useState<'phone' | 'staff' | 'whatsapp' | 'partner'>('phone')
  const [details, setDetails] = useState(() => ({ ...NO_DETAILS, language: lang }))
  const [problem, setProblem] = useState<string>()
  const done = (r: Reservation) => {
    toast('done', t('booked_toast', { name: r.name }))
    if (r.blocked) toast('error', t('blocked_note'))
    onClose(r)
  }
  const refreshes = [reservationsApi.day, reservationsApi.availability]
  const book = useAction(reservationsApi.book, { refreshes, onDone: done })
  const over = useAction(reservationsApi.overbook, { refreshes, onDone: done })
  const input = () => {
    const body = BookInput.safeParse({
      date: day,
      time,
      partySize: party,
      name,
      phone: phone.trim() || null,
      source,
      ...detailsBody(details),
    })
    const wrong = body.success ? undefined : body.error.issues[0]?.path[0]
    setProblem(
      body.success
        ? undefined
        : t(wrong === 'phone' ? 'check.phone' : wrong === 'time' ? 'check.time' : 'check.name'),
    )
    return body.success ? body.data : null
  }
  const full = book.error && CAN_OVERBOOK.includes(book.error.code)
  const changed = () => {
    book.reset()
    over.reset()
  }
  return (
    <Dialog
      open
      onClose={() => onClose()}
      title={t('new_booking')}
      kind="panel"
      footer={
        <>
          {full && (
            <Button
              variant="secondary"
              size="lg"
              busy={over.isPending}
              onClick={() => {
                const body = input()
                if (body) over.mutate({ body: { book: body } })
              }}
            >
              {t('book_anyway')}
            </Button>
          )}
          <Button
            size="lg"
            busy={book.isPending}
            onClick={() => {
              const body = input()
              if (body) book.mutate({ body })
            }}
          >
            {t('book')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <PartySize
          value={party}
          onChange={(n) => {
            setParty(n)
            changed()
          }}
        />
        <TextField
          label={t('date')}
          type="date"
          value={day}
          onChange={(e) => {
            setDay(e.target.value || date)
            changed()
          }}
        />
        <TimePicker
          date={day}
          partySize={party}
          seating={details.seating}
          smoking={details.smoking}
          value={time}
          onChange={(next) => {
            setTime(next)
            changed()
          }}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('name')}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label={t('phone')}
            type="tel"
            dir="ltr"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <SelectField
          label={t('source')}
          value={source}
          onChange={(e) => setSource(e.target.value as typeof source)}
          options={(['phone', 'staff', 'whatsapp', 'partner'] as const).map((s) => ({
            value: s,
            label: t(`source.${s}`),
          }))}
        />
        <DetailsFields value={details} onChange={setDetails} />
        {(problem || book.error || over.error) && (
          <p role="alert" className="text-danger">
            {problem ?? errorText(over.error ?? book.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
