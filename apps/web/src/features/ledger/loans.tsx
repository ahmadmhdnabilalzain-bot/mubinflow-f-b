import { type Instalment, LOAN_METHODS, type Loan, ledgerApi } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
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
  useToast,
} from '@/shared/ui'
import { todayDate } from './common.tsx'

const REFRESH = [ledgerApi.listLoans]

export function Loans() {
  const t = useT('ledger')
  const { can } = useSession()
  const [adding, setAdding] = useState(false)
  const query = useApi(ledgerApi.listLoans, { live: ['ledger'] })
  const may = can('ledger.pay_suppliers')
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {may && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('loans.add')}
          </Button>
        )}
        <ExportButton
          fileName={t('loans.tab')}
          rows={(query.data ?? []).flatMap((l) => l.instalments.map((i) => ({ ...i, lender: l.lender })))}
          columns={[
            { header: t('loans.lender'), value: (i) => i.lender },
            { header: t('loans.due'), value: (i) => i.dueDate, kind: 'date' },
            { header: t('loans.principal'), value: (i) => i.principalFils, kind: 'money' },
            { header: t('loans.interest'), value: (i) => i.interestFils, kind: 'money' },
            { header: t('loans.paid_on'), value: (i) => i.paidOn, kind: 'date' },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('loans.empty')} body={t('loans.empty_body')} />
          ) : (
            <div className="grid gap-4">
              {items.map((loan) => (
                <LoanCard key={loan.id} loan={loan} may={may} />
              ))}
            </div>
          )
        }
      </QueryView>
      {adding && <AddLoan onClose={() => setAdding(false)} />}
    </div>
  )
}

function LoanCard({ loan, may }: { loan: Loan; may: boolean }) {
  const t = useT('ledger')
  const format = useFormat()
  const [all, setAll] = useState(false)
  const [paying, setPaying] = useState<Instalment | null>(null)
  const [settling, setSettling] = useState(false)
  const open = loan.instalments.filter((i) => !i.paidOn)
  const next = open[0]
  const shown = all ? loan.instalments : open.slice(0, 3)
  return (
    <Card
      title={loan.lender}
      actions={
        may && next ? (
          <div className="flex flex-wrap gap-2" data-no-print>
            <Button size="sm" onClick={() => setPaying(next)}>
              {t('loans.pay_next')}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setSettling(true)}>
              {t('loans.settle')}
            </Button>
          </div>
        ) : undefined
      }
    >
      <p className="mb-3">
        {open.length
          ? t('loans.left', {
              owed: format.money(loan.owedFils),
              of: format.money(loan.principalFils),
              count: open.length,
            })
          : t('loans.paid_off', { of: format.money(loan.principalFils) })}
      </p>
      {shown.length > 0 && (
        <Table
          caption={t('loans.instalments', { lender: loan.lender })}
          rows={shown}
          rowKey={(i) => i.id}
          columns={[
            { key: 'due', header: t('loans.due'), cell: (i) => format.date(i.dueDate) },
            {
              key: 'amount',
              header: t('amount'),
              align: 'end',
              cell: (i) => <bdi>{format.money(i.principalFils + i.interestFils)}</bdi>,
            },
            {
              key: 'interest',
              header: t('loans.interest'),
              align: 'end',
              optional: true,
              cell: (i) => <bdi>{format.money(i.interestFils)}</bdi>,
            },
            {
              key: 'state',
              header: t('loans.paid_on'),
              align: 'end',
              cell: (i) => (i.paidOn ? <Badge tone="good">{format.date(i.paidOn)}</Badge> : ''),
            },
          ]}
        />
      )}
      <Button variant="quiet" size="sm" onClick={() => setAll(!all)}>
        {t(all ? 'loans.fewer' : 'loans.all')}
      </Button>
      {paying && <Pay instalment={paying} onClose={() => setPaying(null)} />}
      {settling && <Settle loan={loan} onClose={() => setSettling(false)} />}
    </Card>
  )
}

function Pay({ instalment, onClose }: { instalment: Instalment; onClose: () => void }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [date, setDate] = useState(todayDate)
  const [interest, setInterest] = useState<Fils | null>(instalment.interestFils)
  const save = useAction(ledgerApi.payInstalment, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('loans.paid'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('loans.pay_next')}
      description={t('loans.pay_body', { principal: format.money(instalment.principalFils) })}
      footer={
        <Button
          busy={save.isPending}
          disabled={!date}
          onClick={() =>
            save.mutate({ params: { id: instalment.id }, body: { date, interestFils: interest ?? 0 } })
          }
        >
          {t('loans.record_payment', {
            amount: format.money(instalment.principalFils + (interest ?? 0)),
          })}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <MoneyField
          label={t('loans.interest')}
          hint={t('loans.interest_hint')}
          value={interest}
          onChange={setInterest}
        />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Settle({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const t = useT('ledger')
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const [date, setDate] = useState(todayDate)
  const [fee, setFee] = useState<Fils | null>(null)
  const save = useAction(ledgerApi.settleLoan, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('loans.settle')}
      description={t('loans.settle_body', { owed: format.money(loan.owedFils) })}
      footer={
        <Button
          busy={save.isPending}
          disabled={!date}
          onClick={() => save.mutate({ params: { id: loan.id }, body: { date, feeFils: fee ?? 0 } })}
        >
          {t('loans.record_payment', { amount: format.money(loan.owedFils + (fee ?? 0)) })}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <MoneyField label={t('loans.fee')} value={fee} onChange={setFee} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function AddLoan({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const [lender, setLender] = useState('')
  const [running, setRunning] = useState(false)
  const [takenOn, setTakenOn] = useState(todayDate)
  const [firstDue, setFirstDue] = useState('')
  const [principal, setPrincipal] = useState<Fils | null>(null)
  const [rate, setRate] = useState('')
  const [months, setMonths] = useState('12')
  const [method, setMethod] = useState<(typeof LOAN_METHODS)[number]>('equal_payments')
  const save = useAction(ledgerApi.addLoan, { refreshes: REFRESH, onDone: onClose })
  const term = Number(months)
  const ready = lender.trim() && principal && takenOn && firstDue && term >= 1 && term <= 360
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      body: {
        lender,
        takenOn,
        principalFils: principal ?? 0,
        rateBp: Math.round((Number(rate) || 0) * 100),
        months: term,
        firstDue,
        method,
        receivedInBank: !running,
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('loans.add')}
      footer={
        <Button type="submit" form="loan" busy={save.isPending} disabled={!ready}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="loan" onSubmit={submit} className="grid gap-4">
        <TextField label={t('loans.lender')} value={lender} onChange={(e) => setLender(e.target.value)} />
        <CheckboxField label={t('loans.running')} checked={running} onChange={setRunning} />
        <MoneyField
          label={t(running ? 'loans.still_owed' : 'loans.received')}
          value={principal}
          onChange={setPrincipal}
        />
        <TextField
          label={t('loans.taken_on')}
          type="date"
          value={takenOn}
          onChange={(e) => setTakenOn(e.target.value)}
        />
        <TextField
          label={t('loans.first_due')}
          type="date"
          value={firstDue}
          onChange={(e) => setFirstDue(e.target.value)}
        />
        <TextField
          label={t(running ? 'loans.months_left' : 'loans.months')}
          type="number"
          min={1}
          max={360}
          dir="ltr"
          value={months}
          onChange={(e) => setMonths(e.target.value)}
        />
        <TextField
          label={t('loans.rate')}
          type="number"
          min={0}
          max={100}
          step="0.01"
          dir="ltr"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
        <SelectField
          label={t('loans.method')}
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
          options={LOAN_METHODS.map((m) => ({ value: m, label: t(`loans.method_${m}`) }))}
        />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
