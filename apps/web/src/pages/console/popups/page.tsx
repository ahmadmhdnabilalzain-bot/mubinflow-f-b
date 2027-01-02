import { EMIRATES, identityApi, popupApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { todayDate } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  EmptyState,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function PopupsPage() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const { branch } = useSession()
  const list = useApi(popupApi.list, { live: ['segments'] })
  const [id, setId] = useState(newId)
  const [day, setDay] = useState(todayDate)
  const [place, setPlace] = useState('')
  const [emirate, setEmirate] = useState(branch.emirate)
  const done = () => {
    setId(newId())
    setPlace('')
    toast('done', t('popup.opened'))
  }
  const open = useAction(popupApi.open, { refreshes: [popupApi.list, identityApi.me], onDone: done })
  const close = useAction(popupApi.close, { refreshes: [popupApi.list, identityApi.me] })
  const onError = (e: unknown) => toast('error', errorText(e))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    open.mutate({ params: { id }, body: { fromBranchId: branch.id, day, place, emirate } }, { onError })
  }
  return (
    <>
      <PageHeader title={t('popup.title')} intro={t('popup.intro')} />
      <div className="grid gap-5 lg:max-w-2xl">
        <Card title={t('popup.new')}>
          <form onSubmit={submit} className="grid gap-3">
            <p className="text-ink-soft">{t('popup.from', { name: name(branch) })}</p>
            <TextField
              label={t('popup.place')}
              required
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label={t('day')}
                type="date"
                required
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
              <SelectField
                label={t('popup.emirate')}
                value={emirate}
                onChange={(e) => setEmirate(e.target.value as typeof emirate)}
                options={EMIRATES.map((x) => ({ value: x, label: t(`popup.emirates.${x}`) }))}
              />
            </div>
            <Button type="submit" busy={open.isPending} disabled={!place.trim()}>
              {t('popup.open')}
            </Button>
          </form>
        </Card>
        <Cashless />
        <QueryView query={list}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('popup.none')} />
            ) : (
              <ul className="grid gap-2">
                {rows.map((p) => (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-4"
                  >
                    <span>
                      <span className="font-semibold">{p.place}</span> · {format.date(p.day)}{' '}
                      <Badge tone={p.open ? 'good' : 'neutral'}>
                        {t(p.open ? 'popup.is_open' : 'popup.closed')}
                      </Badge>
                    </span>
                    {p.open && (
                      <Button
                        variant="secondary"
                        onClick={() => close.mutate({ params: { id: p.id } }, { onError })}
                      >
                        {t('popup.close')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </div>
    </>
  )
}

function Cashless() {
  const t = useT('segments')
  const { branch, can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const stall = branch.venueTypes.some((v) => v === 'food_truck' || v === 'catering')
  const setting = useApi(popupApi.cashless, { enabled: stall && can('payments.take'), live: ['segments'] })
  const save = useAction(popupApi.saveCashless, { refreshes: [popupApi.cashless] })
  if (!stall || !can('segments.setup') || !setting.data) return null
  return (
    <CheckboxField
      label={t('popup.cashless')}
      checked={setting.data.on}
      onChange={(on) => save.mutate({ body: { on } }, { onError: (e) => toast('error', errorText(e)) })}
    />
  )
}
