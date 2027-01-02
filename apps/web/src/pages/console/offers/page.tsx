import { type OfferSettings, orderingApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  Stat,
  Table,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const day = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' })
const CHANNELS = ['takeaway', 'own_delivery', 'phone', 'web', 'counter', 'aggregator'] as const

export default function OffersPage() {
  const t = useT('ordering')
  const { can } = useSession()
  const [from, setFrom] = useState(() => day(new Date(Date.now() - 30 * 86_400_000)))
  const [to, setTo] = useState(() => day(new Date()))
  const settings = useApi(orderingApi.offerSettings)
  const report = useApi(orderingApi.offerReport, { query: { from, to }, live: ['ordering'] })
  return (
    <>
      <PageHeader title={t('offers.title')} intro={t('offers.intro')} />
      <div className="grid gap-6">
        {can('ordering.setup') && (
          <QueryView query={settings}>{(data) => <Offer current={data} />}</QueryView>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <TextField
            type="date"
            label={t('history.from')}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <TextField type="date" label={t('history.to')} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <QueryView query={report}>{(data) => <Returns data={data} />}</QueryView>
      </div>
    </>
  )
}

type Report = NonNullable<ReturnType<typeof useApi<typeof orderingApi.offerReport>>['data']>

function Returns({ data }: { data: Report }) {
  const t = useT('ordering')
  const format = useFormat()
  const money = (fils: number | null) => (fils === null ? '' : format.money(fils))
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label={t('offers.issued')} value={format.number(data.issued)} />
        <Stat label={t('offers.redeemed')} value={format.number(data.redeemed)} />
        <Stat label={t('offers.discount')} value={format.money(data.discountFils)} />
        <Stat label={t('offers.sales')} value={format.money(data.salesFils)} />
      </div>
      {data.rows.length === 0 ? (
        <EmptyState title={t('offers.empty')} body={t('offers.empty_body')} />
      ) : (
        <>
          <div className="flex justify-end">
            <ExportButton
              fileName="offer-codes"
              rows={data.rows}
              columns={[
                { header: t('offers.code'), value: (r) => r.code },
                { header: t('offers.issued_on'), value: (r) => r.issuedOn },
                { header: t('history.number'), value: (r) => r.orderNumber },
                { header: t('offers.until'), value: (r) => r.expiresOn },
                { header: t('offers.used_on'), value: (r) => r.redeemedOn ?? '' },
                { header: t('offers.used_order'), value: (r) => r.redeemedOrderNumber ?? '' },
                { header: t('offers.discount'), kind: 'money', value: (r) => r.discountFils ?? 0 },
                { header: t('offers.sales'), kind: 'money', value: (r) => r.salesFils ?? 0 },
              ]}
            />
          </div>
          <Table
            caption={t('offers.title')}
            rows={data.rows.slice(0, 200)}
            rowKey={(r) => r.id}
            columns={[
              { key: 'code', header: t('offers.code'), cell: (r) => <span dir="ltr">{r.code}</span> },
              { key: 'issued', header: t('offers.issued_on'), cell: (r) => format.date(r.issuedOn) },
              { key: 'order', header: t('history.number'), cell: (r) => r.orderNumber, optional: true },
              {
                key: 'used',
                header: t('offers.used_on'),
                cell: (r) => (r.redeemedOn ? format.date(r.redeemedOn) : t('offers.not_yet')),
              },
              {
                key: 'sales',
                header: t('offers.sales'),
                align: 'end',
                cell: (r) => money(r.salesFils),
              },
            ]}
          />
        </>
      )}
    </>
  )
}

function Offer({ current }: { current: OfferSettings }) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const save = useAction(orderingApi.saveOffer, {
    refreshes: [orderingApi.offerSettings],
    onDone: () => toast('done', t('common:saved')),
  })
  const [form, setForm] = useState({
    ...current,
    percent: String(current.percentBp / 100),
    days: String(current.validDays),
    min: String(current.minOrderFils / 100),
  })
  const number = (key: 'percent' | 'days' | 'min', label: string) => (
    <TextField
      label={label}
      inputMode="numeric"
      dir="ltr"
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value.replace(/\D/g, '').slice(0, 5) })}
    />
  )
  return (
    <Card>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({
            body: {
              enabled: form.enabled,
              percentBp: Number(form.percent) * 100,
              validDays: Number(form.days),
              minOrderFils: Number(form.min) * 100,
              textEn: form.textEn,
              textAr: form.textAr,
              channels: form.channels,
            },
          })
        }}
      >
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <Toggle
          label={t('offers.on')}
          checked={form.enabled}
          onChange={(enabled) => setForm({ ...form, enabled })}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {number('percent', t('offers.percent'))}
          {number('days', t('offers.days'))}
          {number('min', t('offers.min'))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('offers.text_en')}
            dir="ltr"
            value={form.textEn}
            onChange={(e) => setForm({ ...form, textEn: e.target.value })}
          />
          <TextField
            label={t('offers.text_ar')}
            dir="rtl"
            value={form.textAr}
            onChange={(e) => setForm({ ...form, textAr: e.target.value })}
          />
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-semibold">{t('offers.channels')}</legend>
          {CHANNELS.map((channel) => (
            <Toggle
              key={channel}
              label={t(`channel.${channel}`)}
              checked={form.channels[channel]}
              onChange={(on) => setForm({ ...form, channels: { ...form.channels, [channel]: on } })}
            />
          ))}
          <p className="text-sm text-ink-soft">{t('offers.aggregator_why')}</p>
        </fieldset>
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}
