import { type CateringEvent, EMIRATES, type Emirate, floorApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Dialog, SelectField, TextArea, TextField, useErrorText, useToast } from '@/shared/ui'
import { CountField, todayDate } from './common.tsx'
import { useEventKind } from './events/kind.ts'

/** Notes an inquiry, or changes an event. */
export function EventForm({
  start,
  onClose,
  onSaved,
}: {
  start: CateringEvent | null
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const t = useT('segments')
  const { api, atVenue } = useEventKind()
  const localName = useLocalName()
  const areas = useApi(floorApi.getPlan, { enabled: atVenue })
  const toast = useToast()
  const errorText = useErrorText('segments')
  const [id] = useState(() => start?.id ?? newId())
  const [v, setV] = useState({
    title: start?.title ?? '',
    clientName: start?.clientName ?? '',
    phone: start?.phone ?? '',
    email: start?.email ?? '',
    trn: start?.trn ?? '',
    address: start?.address ?? '',
    emirate: start?.emirate ?? '',
    day: start?.day ?? todayDate(),
    startTime: start?.startTime ?? '',
    place: start?.place ?? '',
    areaId: start?.areaId ?? '',
    endTime: start?.endTime ?? '',
    note: start?.note ?? '',
  })
  const [guests, setGuests] = useState<number | null>(start?.guests ?? null)
  const save = useAction(api.saveEvent, { refreshes: [api.events, api.event] })
  const field = (key: keyof typeof v) => ({
    value: v[key],
    onChange: (e: { target: { value: string } }) => setV((old) => ({ ...old, [key]: e.target.value })),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(
      {
        params: { id },
        body: {
          ...v,
          areaId: atVenue && v.areaId ? v.areaId : null,
          emirate: v.emirate as Emirate | '',
          guests: guests ?? 0,
        },
      },
      { onSuccess: () => onSaved(id), onError: (e) => toast('error', errorText(e)) },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t(start ? 'catering.edit' : 'catering.new')} kind="panel">
      <form onSubmit={submit} className="grid gap-3">
        <TextField label={t('catering.what')} hint={t('catering.what_hint')} required {...field('title')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('day')} type="date" required {...field('day')} />
          <TextField label={t('catering.start')} type="time" {...field('startTime')} />
        </div>
        <CountField label={t('how_many')} value={guests} onChange={setGuests} />
        {atVenue ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t('private.area')}
              options={[
                { value: '', label: '—' },
                ...(areas.data?.areas ?? []).map((a) => ({ value: a.id, label: localName(a) })),
              ]}
              {...field('areaId')}
            />
            <TextField label={t('private.end')} type="time" {...field('endTime')} />
          </div>
        ) : (
          <TextField label={t('catering.place')} {...field('place')} />
        )}
        <TextField label={t('catering.client')} required {...field('clientName')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('phone')} type="tel" dir="ltr" {...field('phone')} />
          <TextField label={t('catering.email')} type="email" dir="ltr" {...field('email')} />
        </div>
        <TextField
          label={t('catering.trn')}
          hint={t('catering.trn_hint')}
          dir="ltr"
          inputMode="numeric"
          {...field('trn')}
        />
        <TextField label={t('catering.address')} {...field('address')} />
        <SelectField
          label={t('catering.emirate')}
          options={[
            { value: '', label: '—' },
            ...EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) })),
          ]}
          {...field('emirate')}
        />
        <TextArea label={t('catering.note')} {...field('note')} />
        <Button
          type="submit"
          busy={save.isPending}
          disabled={!v.title.trim() || !v.clientName.trim() || !guests}
        >
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}
