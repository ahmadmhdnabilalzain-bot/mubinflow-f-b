import { type CashForecast, type LedgerSettings, ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { todayDate } from '@/features/ledger/common'
import { Renewals } from '@/features/ledger/renewals'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  Dialog,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Week = CashForecast['weeks'][number]
interface WhatIf {
  amountFils?: number
  date?: string
  monthly?: 'true' | 'false'
  salesBp?: number
}

const sum = (week: Week, sign: 1 | -1) =>
  week.items.filter((i) => i.amountFils * sign > 0).reduce((s, i) => s + i.amountFils, 0)

export default function CashFlowPage() {
  const t = useT('ledger')
  const { can } = useSession()
  const [whatIf, setWhatIf] = useState<WhatIf>({})
  const [settings, setSettings] = useState(false)
  const query = useApi(ledgerApi.cashForecast, { query: whatIf, live: ['ledger'], keepPrevious: true })
  return (
    <>
      <PageHeader
        title={t('cash.title')}
        intro={t('cash.intro')}
        actions={
          <>
            {can('ledger.manage') && (
              <Button variant="secondary" onClick={() => setSettings(true)}>
                {t('cash.settings')}
              </Button>
            )}
            <PrintButton />
          </>
        }
      />
      <QueryView query={query}>
        {(data) => <Forecast data={data} whatIf={whatIf} onWhatIf={setWhatIf} />}
      </QueryView>
      {settings && <Settings onClose={() => setSettings(false)} />}
    </>
  )
}

function Forecast({
  data,
  whatIf,
  onWhatIf,
}: {
  data: CashForecast
  whatIf: WhatIf
  onWhatIf: (value: WhatIf) => void
}) {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const [open, setOpen] = useState<Week | null>(null)
  const lowest = data.weeks.reduce((low, w) => (w.closingFils < low.closingFils ? w : low))
  const trying = Object.keys(whatIf).length > 0
  return (
    <div className="grid gap-5">
      {data.warningWeek && (
        <p
          role="alert"
          className="rounded-card border border-danger bg-danger-soft p-4 font-medium text-danger"
        >
          {t('cash.warning', { date: format.date(data.warningWeek), limit: format.money(data.limitFils) })}
        </p>
      )}
      {data.uncovered.length > 0 && (
        <ul className="grid gap-1 rounded-card border border-danger bg-danger-soft p-4 text-danger">
          {data.uncovered.map((c) => (
            <li key={`${c.date}:${c.party}:${c.amountFils}`} className="font-medium">
              {t('cash.uncovered', {
                party: c.party,
                amount: format.money(c.amountFils),
                date: format.date(c.date),
              })}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat
          label={t('cash.now')}
          value={format.money(data.nowFils)}
          note={data.accounts
            .filter((a) => a.balanceFils !== 0)
            .map((a) => `${name(a)}: ${format.amount(a.balanceFils)}`)
            .join(' · ')}
        />
        <Stat
          label={t('cash.lowest')}
          value={format.money(lowest.closingFils)}
          note={t('cash.week_of', { date: format.date(lowest.from) })}
          {...(lowest.closingFils < data.limitFils ? { tone: 'danger' as const } : {})}
        />
      </div>
      <WhatIfForm trying={trying} onApply={onWhatIf} />
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">{t(trying ? 'cash.weeks_what_if' : 'cash.weeks')}</h2>
        <ExportButton
          fileName={t('cash.title')}
          rows={data.weeks}
          columns={[
            { header: t('cash.week'), value: (w) => w.from, kind: 'date' },
            { header: t('cash.in'), value: (w) => sum(w, 1), kind: 'money' },
            { header: t('cash.out'), value: (w) => -sum(w, -1), kind: 'money' },
            { header: t('cash.end'), value: (w) => w.closingFils, kind: 'money' },
          ]}
        />
      </div>
      <Table
        caption={t('cash.weeks')}
        rows={data.weeks}
        rowKey={(w) => w.from}
        onOpen={setOpen}
        columns={[
          { key: 'week', header: t('cash.week'), cell: (w) => format.date(w.from) },
          {
            key: 'in',
            header: t('cash.in'),
            align: 'end',
            optional: true,
            cell: (w) => format.amount(sum(w, 1)),
          },
          {
            key: 'out',
            header: t('cash.out'),
            align: 'end',
            optional: true,
            cell: (w) => format.amount(-sum(w, -1) || 0),
          },
          {
            key: 'end',
            header: t('cash.end'),
            align: 'end',
            cell: (w) => (
              <span className={w.closingFils < data.limitFils ? 'font-semibold text-danger' : 'font-medium'}>
                <bdi>{format.amount(w.closingFils)}</bdi>
              </span>
            ),
          },
        ]}
      />
      <p className="text-sm text-ink-soft">{t('cash.how')}</p>
      <Renewals />
      {open && (
        <Dialog
          open
          onClose={() => setOpen(null)}
          title={t('cash.week_of', { date: format.date(open.from) })}
        >
          <ul className="divide-y divide-line">
            {open.items.map((item) => (
              <li key={item.kind} className="flex justify-between gap-3 py-2">
                <span>{t(`cash.kind_${item.kind}`)}</span>
                <bdi className="num">{format.amount(item.amountFils)}</bdi>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  )
}

function WhatIfForm({ trying, onApply }: { trying: boolean; onApply: (value: WhatIf) => void }) {
  const t = useT('ledger')
  const [direction, setDirection] = useState('out')
  const [amount, setAmount] = useState<Fils | null>(null)
  const [date, setDate] = useState(todayDate)
  const [monthly, setMonthly] = useState(false)
  const [sales, setSales] = useState('0')
  const apply = (event: FormEvent) => {
    event.preventDefault()
    const salesBp = Math.max(-10_000, Math.min(10_000, Math.round(Number(sales || 0) * 100)))
    onApply({
      ...(amount
        ? { amountFils: direction === 'out' ? -amount : amount, date, monthly: monthly ? 'true' : 'false' }
        : {}),
      ...(salesBp ? { salesBp } : {}),
    })
  }
  return (
    <Card title={t('cash.what_if')}>
      <form onSubmit={apply} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" data-no-print>
        <SelectField
          label={t('cash.change')}
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
          options={['out', 'in'].map((v) => ({ value: v, label: t(`cash.change_${v}`) }))}
        />
        <MoneyField label={t('amount')} value={amount} onChange={setAmount} />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField
          label={t('cash.sales_change')}
          type="number"
          dir="ltr"
          value={sales}
          onChange={(e) => setSales(e.target.value)}
        />
        <CheckboxField label={t('cash.monthly')} checked={monthly} onChange={setMonthly} />
        <div className="flex gap-2 sm:col-span-2 lg:col-span-3 lg:justify-end">
          <Button type="submit" variant="secondary">
            {t('cash.try')}
          </Button>
          {trying && (
            <Button
              variant="quiet"
              onClick={() => {
                setAmount(null)
                setSales('0')
                onApply({})
              }}
            >
              {t('cash.clear')}
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}

function Settings({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const query = useApi(ledgerApi.settings)
  return (
    <Dialog open onClose={onClose} title={t('cash.settings')}>
      <QueryView query={query}>{(data) => <SettingsForm data={data} onClose={onClose} />}</QueryView>
    </Dialog>
  )
}

function SettingsForm({ data, onClose }: { data: LedgerSettings; onClose: () => void }) {
  const t = useT('ledger')
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [form, setForm] = useState(data)
  const save = useAction(ledgerApi.saveSettings, {
    refreshes: [ledgerApi.settings, ledgerApi.cashForecast],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ body: form })
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <MoneyField
        label={t('cash.limit')}
        hint={t('cash.limit_hint')}
        value={form.minimumCashFils}
        onChange={(v) => setForm({ ...form, minimumCashFils: Math.max(v ?? 0, 0) })}
      />
      <SelectField
        label={t('cash.vat_period')}
        value={String(form.vatPeriodMonths)}
        onChange={(e) => setForm({ ...form, vatPeriodMonths: e.target.value === '1' ? 1 : 3 })}
        options={[
          { value: '3', label: t('cash.vat_quarterly') },
          { value: '1', label: t('cash.vat_monthly') },
        ]}
      />
      {form.vatPeriodMonths === 3 && (
        <SelectField
          label={t('cash.vat_first')}
          hint={t('cash.vat_first_hint')}
          value={String(form.vatFirstMonth)}
          onChange={(e) => setForm({ ...form, vatFirstMonth: Number(e.target.value) })}
          options={[1, 2, 3].map((n) => ({ value: String(n), label: t(`cash.vat_first_${n}`) }))}
        />
      )}
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <div>
        <Button type="submit" busy={save.isPending}>
          {t('common:save')}
        </Button>
      </div>
    </form>
  )
}
