import { type EnergyBoard, energyApi, Utility } from '@mubinflow/contracts'
import { addDays, newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Row = EnergyBoard['utilities'][number]
type Waiting = EnergyBoard['waiting'][number]

/** "1,250.5" typed as units, in thousandths. Zero when it is not a number. */
const milli = (text: string) => {
  const clean = text.trim().replace(',', '.')
  return /^\d+(\.\d{0,3})?$/.test(clean) ? Math.round(Number(clean) * 1_000) : 0
}

/** What electricity, water and gas cost against what was sold, and what runs while the doors are locked. */
export default function EnergyPage() {
  const t = useT('insights')
  const { can } = useSession()
  const board = useApi(energyApi.board, { live: ['insights'] })
  const [reading, setReading] = useState<'new' | Waiting | null>(null)
  const money = can('insights.view')
  return (
    <>
      <PageHeader
        title={t('energy.title')}
        intro={t('energy.intro')}
        actions={
          <>
            <ExportButton
              fileName="energy-by-hour"
              rows={(board.data?.utilities ?? []).flatMap((u) =>
                u.hours.map((h) => ({ ...h, of: u.utility })),
              )}
              columns={[
                { header: t('energy.utility'), value: (r) => t(`energy.kind.${r.of}`) },
                { header: t('energy.hour'), kind: 'number', value: (r) => r.hour },
                { header: t('energy.sales'), kind: 'money', value: (r) => r.salesFils },
                { header: t('energy.cost'), kind: 'money', value: (r) => r.costFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <div className="grid max-w-3xl gap-4">
        <ReadMeter />
        <QueryView query={board}>
          {(data) => (
            <>
              {money && data.waiting.length > 0 && (
                <Card title={t('energy.waiting')}>
                  <ul className="grid gap-2">
                    {data.waiting.map((w) => (
                      <li
                        key={w.purchasingBillId}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <Bill bill={w} />
                        <Button variant="secondary" onClick={() => setReading(w)}>
                          {t('energy.take_in', { number: w.number })}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              {money && data.utilities.length === 0 && (
                <EmptyState title={t('energy.none')} body={t('energy.none_body')} />
              )}
              {data.utilities.map((u) => (
                <UtilityCard key={u.utility} row={u} />
              ))}
              {money && (
                <Button variant="quiet" className="justify-self-start" onClick={() => setReading('new')}>
                  {t('energy.add_bill')}
                </Button>
              )}
              {data.readings.length > 0 && <Readings readings={data.readings} />}
            </>
          )}
        </QueryView>
      </div>
      {reading && <BillDialog bill={reading === 'new' ? null : reading} onClose={() => setReading(null)} />}
    </>
  )
}

function Bill({ bill }: { bill: Waiting }) {
  const format = useFormat()
  return (
    <span>
      {bill.supplierName} · {format.date(bill.date)} · {format.money(bill.costFils)}
    </span>
  )
}

function ReadMeter() {
  const t = useT('insights')
  const errorText = useErrorText('insights')
  const toast = useToast()
  const [utility, setUtility] = useState<Utility>('electricity')
  const [value, setValue] = useState('')
  const [id, setId] = useState(newId)
  const read = useAction(energyApi.readMeter, {
    refreshes: [energyApi.board],
    onDone: () => {
      setValue('')
      setId(newId())
      toast('done', t('energy.read_saved'))
    },
  })
  const send = (moment: 'closing' | 'opening') =>
    read.mutate({ params: { id }, body: { utility, valueMilli: milli(value), moment } })
  return (
    <Card title={t('energy.read_meter')}>
      <div className="grid gap-3">
        <p className="text-sm text-ink-soft">{t('energy.read_hint')}</p>
        <SelectField
          label={t('energy.utility')}
          value={utility}
          onChange={(e) => setUtility(e.target.value as Utility)}
          options={Utility.options.map((u) => ({ value: u, label: t(`energy.kind.${u}`) }))}
        />
        <TextField
          label={t('energy.meter_shows')}
          inputMode="decimal"
          dir="ltr"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {read.error && (
          <p role="alert" className="text-danger">
            {errorText(read.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="lg" disabled={!milli(value) || read.isPending} onClick={() => send('closing')}>
            {t('energy.locking_up')}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            disabled={!milli(value) || read.isPending}
            onClick={() => send('opening')}
          >
            {t('energy.opening')}
          </Button>
        </div>
      </div>
    </Card>
  )
}

function UtilityCard({ row }: { row: Row }) {
  const t = useT('insights')
  const format = useFormat()
  const title = t(`energy.kind.${row.utility}`)
  const clock = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <section aria-label={title}>
      <Card title={title}>
        <div className="grid gap-2">
          <p className="text-sm text-ink-soft">
            {t('energy.bill_of', {
              cost: format.money(row.costFils),
              from: format.date(row.from),
              to: format.date(row.to),
            })}
          </p>
          <p className="font-medium">
            {t('energy.per_day', { cost: format.money(row.perDayFils) })}
            {row.shareOfSalesBp !== null &&
              ` · ${t('energy.of_sales', { percent: format.percent(row.shareOfSalesBp) })}`}
          </p>
          {row.closedPerDayFils !== null && row.closedShareBp !== null ? (
            <p className="text-lg font-semibold">
              {t('energy.while_shut', {
                cost: format.money(row.closedPerDayFils),
                percent: format.percent(row.closedShareBp),
              })}
            </p>
          ) : (
            <p>{t('energy.not_measured')}</p>
          )}
          <p className="text-sm text-ink-soft">
            {row.nights ? t('energy.estimate', { count: row.nights }) : t('energy.even')}
          </p>
          <details>
            <summary className="cursor-pointer py-2 font-medium">{t('energy.by_hour')}</summary>
            <Table
              caption={`${title}: ${t('energy.by_hour')}`}
              rows={row.hours}
              rowKey={(h) => String(h.hour)}
              columns={[
                {
                  key: 'hour',
                  header: t('energy.hour'),
                  cell: (h) => (
                    <span className="flex flex-wrap items-center gap-2">
                      <bdi dir="ltr">{clock(h.hour)}</bdi>
                      {h.closed && <Badge>{t('energy.shut')}</Badge>}
                    </span>
                  ),
                },
                { key: 'sales', header: t('energy.sales'), cell: (h) => format.money(h.salesFils) },
                { key: 'cost', header: t('energy.cost'), cell: (h) => format.money(h.costFils) },
              ]}
            />
          </details>
        </div>
      </Card>
    </section>
  )
}

function Readings({ readings }: { readings: EnergyBoard['readings'] }) {
  const t = useT('insights')
  const format = useFormat()
  return (
    <Card title={t('energy.readings')}>
      <ul className="grid gap-1 text-sm">
        {readings.map((r) => (
          <li key={r.id}>
            {format.dateTime(r.at)} · {t(`energy.kind.${r.utility}`)} ·{' '}
            <bdi dir="ltr">{format.number(r.valueMilli / 1_000)}</bdi> · {t(`energy.moment.${r.moment}`)} ·{' '}
            {r.byName}
          </li>
        ))}
      </ul>
    </Card>
  )
}

function BillDialog({ bill, onClose }: { bill: Waiting | null; onClose: () => void }) {
  const t = useT('insights')
  const errorText = useErrorText('insights')
  const [id] = useState(newId)
  const [utility, setUtility] = useState<Utility>('electricity')
  const [from, setFrom] = useState(() => (bill ? addDays(bill.date, -30) : ''))
  const [to, setTo] = useState(() => (bill ? addDays(bill.date, -1) : ''))
  const [units, setUnits] = useState('')
  const [costFils, setCost] = useState<number | null>(bill?.costFils ?? null)
  const save = useAction(energyApi.saveBill, { refreshes: [energyApi.board], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('energy.add_bill')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!from || !to || !milli(units) || !costFils}
          onClick={() =>
            save.mutate({
              params: { id },
              body: {
                utility,
                from,
                to,
                unitsMilli: milli(units),
                costFils: costFils ?? 0,
                purchasingBillId: bill?.purchasingBillId ?? null,
              },
            })
          }
        >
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
        <SelectField
          label={t('energy.utility')}
          value={utility}
          onChange={(e) => setUtility(e.target.value as Utility)}
          options={Utility.options.map((u) => ({ value: u, label: t(`energy.kind.${u}`) }))}
        />
        <TextField
          label={t('energy.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField label={t('energy.to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <TextField
          label={t('energy.units')}
          inputMode="decimal"
          dir="ltr"
          value={units}
          onChange={(e) => setUnits(e.target.value)}
        />
        <MoneyField label={t('energy.bill_cost')} value={costFils} onChange={setCost} />
      </div>
    </Dialog>
  )
}
