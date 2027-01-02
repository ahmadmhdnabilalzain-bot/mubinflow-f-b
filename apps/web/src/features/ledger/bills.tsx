import { ledgerApi, type OpenBill, type SupplierPayInput, type SupplierPayment } from '@mubinflow/contracts'
import { AGE_GROUPS, addDays, ageGroup, type Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { CashLimitWarning } from '@/entities/cash-limit'
import { useSupplierName } from '@/entities/supplier'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  Stat,
  TextField,
  useErrorText,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

export function Bills() {
  const t = useT('ledger')
  const query = useApi(ledgerApi.openBills, { live: ['ledger'] })
  const [paid, setPaid] = useState<SupplierPayment | null>(null)
  return (
    <>
      <QueryView query={query}>
        {(bills) =>
          bills.length === 0 ? (
            <EmptyState title={t('pay.empty')} body={t('pay.empty_body')} />
          ) : (
            <BillList bills={bills} onPaid={setPaid} />
          )
        }
      </QueryView>
      {paid && (
        <Dialog
          open
          onClose={() => setPaid(null)}
          title={t('pay.done', { supplier: paid.supplierName })}
          footer={
            <a
              className="inline-flex h-11 items-center rounded-control bg-brand px-4 font-medium text-on-brand"
              href={`/print/voucher/${paid.id}`}
              target="_blank"
              rel="noreferrer"
            >
              {t('pay.print_voucher')}
            </a>
          }
        >
          <p>{t('pay.done_body')}</p>
        </Dialog>
      )}
    </>
  )
}

function BillList({ bills, onPaid }: { bills: OpenBill[]; onPaid: (payment: SupplierPayment) => void }) {
  const t = useT('ledger')
  const supplierName = useSupplierName()
  const format = useFormat()
  const [chosen, setChosen] = useState<string[]>([])
  const [paying, setPaying] = useState<OpenBill[] | null>(null)
  const today = todayDate()
  const due = (until: string) => bills.filter((b) => b.dueDate <= until).reduce((s, b) => s + b.openFils, 0)
  const suppliers = [...new Set(bills.map((b) => b.supplierId))]
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('pay.overdue')} value={format.money(due(addDays(today, -1)))} />
        <Stat label={t('pay.due_week')} value={format.money(due(addDays(today, 7)))} />
        <Stat label={t('pay.all_open')} value={format.money(bills.reduce((s, b) => s + b.openFils, 0))} />
      </div>
      {bills.some((b) => b.dueDate < today) && (
        <section aria-labelledby="ageing" className="grid gap-2">
          <h2 id="ageing" className="font-semibold">
            {t('pay.by_age')}
          </h2>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {AGE_GROUPS.map((group) => (
              <div key={group} className="rounded-card border border-line bg-surface p-3">
                <dt className="text-sm text-ink-soft">{t(`pay.age.${group}`)}</dt>
                <dd className="num font-semibold">
                  {format.money(
                    bills
                      .filter((b) => ageGroup(b.dueDate, today) === group)
                      .reduce((s, b) => s + b.openFils, 0),
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <ExportButton
          fileName={t('pay.title')}
          rows={bills}
          columns={[
            { header: t('pay.supplier'), value: supplierName },
            { header: t('pay.bill'), value: (b) => b.number },
            { header: t('date'), value: (b) => b.date, kind: 'date' },
            { header: t('pay.due'), value: (b) => b.dueDate, kind: 'date' },
            { header: t('pay.open'), value: (b) => b.openFils, kind: 'money' },
            { header: t('pay.age_of'), value: (b) => t(`pay.age.${ageGroup(b.dueDate, today)}`) },
          ]}
        />
        <PrintButton />
      </div>
      {suppliers.map((supplierId) => {
        const own = bills.filter((b) => b.supplierId === supplierId)
        const picked = own.filter((b) => chosen.includes(b.id))
        const supplier = own[0] ? supplierName(own[0]) : ''
        return (
          <section key={supplierId} className="rounded-card border border-line bg-surface">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 className="font-semibold">{supplier}</h2>
              <Button size="sm" disabled={picked.length === 0} onClick={() => setPaying(picked)}>
                {t('pay.pay_selected')}
              </Button>
            </header>
            <ul>
              {own.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-2.5 last:border-0"
                >
                  <CheckboxField
                    label={`${b.number} · ${t('pay.due_on', { date: format.date(b.dueDate) })}`}
                    checked={chosen.includes(b.id)}
                    onChange={(on) => setChosen(on ? [...chosen, b.id] : chosen.filter((c) => c !== b.id))}
                  />
                  <span className="flex items-center gap-2">
                    {b.dueDate < today && <Badge tone="warn">{t('pay.late')}</Badge>}
                    <span className="num font-medium">{format.money(b.openFils)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {paying && (
        <Pay
          bills={paying}
          onClose={() => setPaying(null)}
          onPaid={(payment) => {
            setPaying(null)
            setChosen([])
            onPaid(payment)
          }}
        />
      )}
    </div>
  )
}

function Pay({
  bills,
  onClose,
  onPaid,
}: {
  bills: OpenBill[]
  onClose: () => void
  onPaid: (payment: SupplierPayment) => void
}) {
  const t = useT('ledger')
  const supplierName = useSupplierName()
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const [amounts, setAmounts] = useState<Record<string, Fils | null>>(() =>
    Object.fromEntries(bills.map((b) => [b.id, b.openFils])),
  )
  const [method, setMethod] = useState<SupplierPayInput['method']>('bank')
  const [date, setDate] = useState(todayDate)
  const [reference, setReference] = useState('')
  const [chequeDate, setChequeDate] = useState(todayDate)
  const pay = useAction(ledgerApi.pay, {
    refreshes: [ledgerApi.openBills, ledgerApi.listCheques],
    onDone: onPaid,
  })
  const total = bills.reduce((s, b) => s + (amounts[b.id] ?? 0), 0)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    pay.mutate({
      body: {
        date,
        method,
        reference: reference || null,
        chequeDate: method === 'cheque' ? chequeDate : null,
        bills: bills.flatMap((b) => {
          const amountFils = amounts[b.id] ?? 0
          return amountFils > 0 ? [{ billId: b.id, amountFils }] : []
        }),
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('pay.pay_title', { supplier: bills[0] ? supplierName(bills[0]) : '' })}
      footer={
        <Button
          type="submit"
          form="pay"
          busy={pay.isPending}
          disabled={total <= 0 || (method === 'cheque' && !reference.trim())}
        >
          {t('pay.record', { amount: format.money(total) })}
        </Button>
      }
    >
      <form id="pay" onSubmit={submit} className="grid gap-4">
        {bills.map((b) => (
          <MoneyField
            key={b.id}
            label={t('pay.for_bill', { number: b.number })}
            value={amounts[b.id] ?? null}
            onChange={(v) => setAmounts((a) => ({ ...a, [b.id]: v }))}
          />
        ))}
        <ChipGroup
          label={t('pay.method')}
          value={[method]}
          onChange={(v) => setMethod((v.find((x) => x !== method) as SupplierPayInput['method']) ?? method)}
          options={(['bank', 'cheque', 'cash'] as const).map((m) => ({
            value: m,
            label: t(`pay.method_${m}`),
          }))}
        />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField
          label={t(method === 'cheque' ? 'pay.cheque_number' : 'pay.reference')}
          dir="ltr"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {method === 'cheque' && (
          <TextField
            label={t('pay.cheque_date')}
            type="date"
            value={chequeDate}
            onChange={(e) => setChequeDate(e.target.value)}
          />
        )}
        {method === 'cash' && (
          <CashLimitWarning
            date={date}
            supplies={bills.map((b) => ({ billId: b.id, amountFils: amounts[b.id] ?? 0 }))}
          />
        )}
        <p className="text-sm text-ink-soft">{t('pay.records_only')}</p>
        {pay.error && (
          <p role="alert" className="text-danger">
            {errorText(pay.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
