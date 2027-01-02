import { type Bag, packingApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  CheckboxField,
  EmptyState,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [packingApi.bags]

export default function PackingPage() {
  const t = useT('segments')
  const bags = useApi(packingApi.bags, { live: ['segments'] })
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('packing.title')} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <QueryView query={bags}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title={t('packing.none')} body={t('packing.none_body')} />
            ) : (
              <ul className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {rows.map((bag) => (
                  <BagCard key={bag.id} bag={bag} />
                ))}
              </ul>
            )
          }
        </QueryView>
      </div>
    </div>
  )
}

function BagCard({ bag }: { bag: Bag }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const onError = (e: unknown) => toast('error', errorText(e))
  const [rider, setRider] = useState('')
  const check = useAction(packingApi.check, { refreshes: REFRESH })
  const waiting = useAction(packingApi.rider, { refreshes: REFRESH })
  const status = useAction(packingApi.setStatus, { refreshes: REFRESH })
  const all = bag.lines.every((l) => l.checked)
  const arrived = (e: FormEvent) => {
    e.preventDefault()
    waiting.mutate({ params: { id: bag.id }, body: { rider } }, { onError })
  }
  return (
    <li
      className={cx(
        'grid content-start gap-3 rounded-card border-2 bg-surface p-4',
        bag.status === 'ready' ? 'border-brand' : 'border-line',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xl font-bold">
          #{bag.orderNumber} {bag.customer && <span className="font-medium">{bag.customer}</span>}
        </p>
        <Badge tone={bag.status === 'ready' ? 'good' : 'info'}>{t(`packing.status.${bag.status}`)}</Badge>
      </div>
      <p className="text-ink-soft">
        {t(`channel.${bag.channel}`)} · {format.time(bag.createdAt)}
      </p>
      <ul className="grid gap-1">
        {bag.lines.map((l) => (
          <li key={l.lineId} className="min-h-14 content-center text-lg">
            <CheckboxField
              label={
                <span>
                  {format.number(l.qty / 1_000)} × {name(l)}
                  <span className="block text-base text-ink-soft">
                    {[l.brand, name({ name: l.options, nameAr: l.optionsAr })].filter(Boolean).join(' · ')}
                  </span>
                </span>
              }
              checked={l.checked}
              onChange={(checked) =>
                check.mutate({ params: { id: bag.id }, body: { lineId: l.lineId, checked } }, { onError })
              }
            />
          </li>
        ))}
      </ul>
      {bag.rider ? (
        <p className="font-semibold">{t('packing.rider_here', { rider: bag.rider })}</p>
      ) : (
        <form onSubmit={arrived} className="flex items-end gap-2">
          <TextField
            label={t('packing.rider')}
            className="flex-1"
            value={rider}
            onChange={(e) => setRider(e.target.value)}
          />
          <Button type="submit" size="lg" variant="secondary" disabled={!rider.trim()}>
            {t('packing.waiting')}
          </Button>
        </form>
      )}
      {bag.status === 'packing' ? (
        <Button
          size="lg"
          disabled={!all}
          onClick={() => status.mutate({ params: { id: bag.id }, body: { status: 'ready' } }, { onError })}
        >
          {t('packing.close')}
        </Button>
      ) : (
        <Button
          size="lg"
          onClick={() => status.mutate({ params: { id: bag.id }, body: { status: 'handed' } }, { onError })}
        >
          {t('packing.hand_over')}
        </Button>
      )}
    </li>
  )
}
