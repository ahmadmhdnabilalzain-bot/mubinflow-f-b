import { floorApi, PartyInput, reservationsApi, WaitlistInput } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, ChipGroup, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'
import { DetailsFields, detailsBody, NO_DETAILS } from './details-fields.tsx'
import { PartySize } from './party-size.tsx'

/** A party at the door: seat them now, or give them an honest wait. */
export function WalkInDialog({ occupied, onClose }: { occupied: string[]; onClose: () => void }) {
  const t = useT('reservations')
  const { lang } = useI18n()
  const errorText = useErrorText('reservations')
  const toast = useToast()
  const [party, setParty] = useState(2)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [tableIds, setTableIds] = useState<string[]>([])
  const [details, setDetails] = useState(() => ({ ...NO_DETAILS, language: lang }))
  const [problem, setProblem] = useState<string>()
  const tables = useApi(floorApi.listTables)
  const quote = useApi(reservationsApi.waitQuote, {
    query: { partySize: Math.max(1, party) },
    live: ['reservations'],
    keepPrevious: true,
  })
  const refreshes = [reservationsApi.day, reservationsApi.waitQuote]
  const seat = useAction(reservationsApi.walkIn, {
    refreshes,
    onDone: (r) => {
      const names = r.tableIds.map((id) => tables.data?.find((x) => x.id === id)?.name).join(', ')
      toast('done', t('seated_toast', { tables: names }))
      onClose()
    },
  })
  const wait = useAction(reservationsApi.addToWaitlist, {
    refreshes,
    onDone: (r) => {
      toast('done', t('waiting_toast', { name: r.name }))
      onClose()
    },
  })
  const raw = () => ({
    partySize: party,
    name: name.trim() || null,
    phone: phone.trim() || null,
    ...(tableIds.length ? { tableIds } : {}),
    ...detailsBody(details),
  })
  const seatNow = () => {
    const body = PartyInput.safeParse(raw())
    setProblem(body.success ? undefined : t('check.phone'))
    if (body.success) seat.mutate({ body: body.data })
  }
  const addToList = () => {
    const body = WaitlistInput.safeParse(raw())
    setProblem(body.success ? undefined : t('check.waitlist'))
    if (body.success) wait.mutate({ body: body.data })
  }
  const minutes = quote.data?.minutes
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('walk_in')}
      kind="panel"
      footer={
        <>
          <Button variant="secondary" size="lg" busy={wait.isPending} onClick={addToList}>
            {t('add_to_waitlist')}
          </Button>
          <Button size="lg" busy={seat.isPending} onClick={seatNow}>
            {t('seat_now')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <PartySize value={party} onChange={setParty} />
        <p role="status" className="rounded-card bg-sunken p-4 text-lg font-medium">
          {quote.data === undefined
            ? t('common:loading')
            : minutes === null
              ? t('wait.none')
              : minutes === 0
                ? t('wait.now')
                : t('wait.minutes', { count: minutes ?? 0 })}
        </p>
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
        <ChipGroup
          label={t('pick_table')}
          value={tableIds}
          onChange={setTableIds}
          options={(tables.data ?? []).map((x) => ({
            value: x.id,
            label: x.name,
            disabled: occupied.includes(x.id),
          }))}
        />
        <DetailsFields value={details} onChange={setDetails} />
        {(problem || seat.error || wait.error) && (
          <p role="alert" className="text-danger">
            {problem ?? errorText(seat.error ?? wait.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
