import { ledgerApi, type Recurring, type RecurringInput } from '@mubinflow/contracts'
import { allocate, extractVat, type Fils } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

const REFRESH = [ledgerApi.listRecurring]

export function Repeating() {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const { can } = useSession()
  const [adding, setAdding] = useState(false)
  const [stopping, setStopping] = useState<Recurring | null>(null)
  const query = useApi(ledgerApi.listRecurring, { live: ['ledger'] })
  const stop = useAction(ledgerApi.stopRecurring, { refreshes: REFRESH, onDone: () => setStopping(null) })
  const may = can('ledger.pay_suppliers')
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {may && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('repeat.add')}
          </Button>
        )}
        <ExportButton
          fileName={t('repeat.tab')}
          rows={query.data ?? []}
          columns={[
            { header: t('repeat.name'), value: (r) => r.name },
            { header: t('repeat.total'), value: (r) => r.totalFils, kind: 'money' },
            { header: t('repeat.monthly'), value: (r) => r.monthlyFils, kind: 'money' },
            { header: t('repeat.ends'), value: (r) => r.endsOn, kind: 'date' },
            { header: t('repeat.left'), value: (r) => r.leftFils, kind: 'money' },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('repeat.empty')} body={t('repeat.empty_body')} />
          ) : (
            <Table
              caption={t('repeat.tab')}
              rows={items}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'name',
                  header: t('repeat.name'),
                  cell: (r) => (
                    <span>
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-sm text-ink-soft">
                        {name({ name: r.accountName, nameAr: r.accountNameAr })} ·{' '}
                        {t('repeat.until', { date: format.date(r.endsOn) })}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'monthly',
                  header: t('repeat.monthly'),
                  align: 'end',
                  cell: (r) => format.money(r.monthlyFils),
                },
                {
                  key: 'left',
                  header: t('repeat.left'),
                  align: 'end',
                  optional: true,
                  cell: (r) => <bdi>{format.money(r.leftFils)}</bdi>,
                },
                {
                  key: 'next',
                  header: t('repeat.next'),
                  optional: true,
                  cell: (r) =>
                    r.nextPayment
                      ? `${format.date(r.nextPayment.date)} · ${format.money(r.nextPayment.amountFils)}`
                      : '',
                },
                {
                  key: 'stop',
                  header: '',
                  align: 'end',
                  cell: (r) =>
                    r.stopped ? (
                      <Badge>{t('repeat.stopped')}</Badge>
                    ) : may ? (
                      <Button variant="quiet" size="sm" onClick={() => setStopping(r)}>
                        {t('repeat.stop')}
                      </Button>
                    ) : null,
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && <AddRecurring onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={stopping !== null}
        onClose={() => setStopping(null)}
        onConfirm={() => stopping && stop.mutate({ params: { id: stopping.id } })}
        title={t('repeat.stop_title', { name: stopping?.name ?? '' })}
        body={t('repeat.stop_body')}
        action={t('repeat.stop')}
        busy={stop.isPending}
      />
    </div>
  )
}

/** Cheques spread evenly over the term, the first on the start date. */
function schedule(total: Fils, count: number, startsOn: string, months: number) {
  const step = months / count
  const [y, m, d] = startsOn.split('-').map(Number) as [number, number, number]
  return allocate(
    total,
    Array.from({ length: count }, () => 1),
  ).map((amountFils, i) => ({
    date: new Date(Date.UTC(y, m - 1 + Math.round(i * step), Math.min(d, 28))).toISOString().slice(0, 10),
    amountFils,
    number: '',
  }))
}

function AddRecurring({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const accounts = useApi(ledgerApi.accounts)
  const [title, setTitle] = useState('')
  const [accountId, setAccountId] = useState('')
  const [total, setTotal] = useState<Fils | null>(null)
  const [hasVat, setHasVat] = useState(false)
  const [startsOn, setStartsOn] = useState(todayDate)
  const [months, setMonths] = useState('12')
  const [cheques, setCheques] = useState('0')
  const [numbers, setNumbers] = useState<Record<number, string>>({})
  const [dates, setDates] = useState<Record<number, string>>({})
  const save = useAction(ledgerApi.addRecurring, { refreshes: REFRESH, onDone: onClose })
  const term = Math.min(Math.max(Number(months) || 1, 1), 120)
  const count = cheques === 'now' ? 0 : Number(cheques)
  const plan =
    total && count > 0 && startsOn
      ? schedule(total, count, startsOn, term).map((p, i) => ({
          ...p,
          date: dates[i] ?? p.date,
          number: numbers[i] ?? '',
        }))
      : []
  const ready = title.trim() && accountId && total && startsOn
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const body: RecurringInput = {
      name: title,
      accountId,
      paidNow: cheques === 'now',
      branchId: branch.id,
      totalFils: total ?? 0,
      vatFils: hasVat ? extractVat(total ?? 0).vatFils : 0,
      startsOn,
      months: term,
      payments: plan.map((p) => ({ date: p.date, amountFils: p.amountFils, number: p.number || null })),
    }
    save.mutate({ body })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('repeat.add')}
      description={t('repeat.add_body')}
      footer={
        <Button type="submit" form="recurring" busy={save.isPending} disabled={!ready}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="recurring" onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('repeat.name')}
          hint={t('repeat.name_hint')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <SelectField
          label={t('expenses.category')}
          placeholder={t('choose')}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          options={(accounts.data ?? [])
            .filter((a) => a.type === 'expense')
            .map((a) => ({ value: a.id, label: name(a) }))}
        />
        <MoneyField label={t('repeat.total')} value={total} onChange={setTotal} />
        <CheckboxField label={t('repeat.has_vat')} checked={hasVat} onChange={setHasVat} />
        <TextField
          label={t('repeat.starts')}
          type="date"
          value={startsOn}
          onChange={(e) => setStartsOn(e.target.value)}
        />
        <TextField
          label={t('repeat.months')}
          type="number"
          min={1}
          max={120}
          dir="ltr"
          value={months}
          onChange={(e) => setMonths(e.target.value)}
        />
        <SelectField
          label={t('repeat.paid_by')}
          value={cheques}
          onChange={(e) => setCheques(e.target.value)}
          options={['0', 'now', '1', '2', '3', '4', '6', '12'].map((n) => ({
            value: n,
            label:
              n === '0'
                ? t('repeat.each_month')
                : n === 'now'
                  ? t('repeat.paid_now')
                  : t('repeat.cheques', { count: Number(n) }),
          }))}
        />
        {plan.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the cheque's position is its identity
          <fieldset key={i} className="grid grid-cols-2 gap-3">
            <legend className="mb-1 text-sm font-medium">
              {t('repeat.cheque_n', { n: i + 1, amount: format.money(p.amountFils) })}
            </legend>
            <TextField
              label={t('date')}
              type="date"
              value={p.date}
              onChange={(e) => setDates({ ...dates, [i]: e.target.value })}
            />
            <TextField
              label={t('pay.cheque_number')}
              dir="ltr"
              value={p.number}
              onChange={(e) => setNumbers({ ...numbers, [i]: e.target.value })}
            />
          </fieldset>
        ))}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
