import { type Expense, ExpenseInput, ledgerApi, PAID_FROM, type PaidFrom } from '@mubinflow/contracts'
import { businessDay, extractVat, type Fils } from '@mubinflow/core'
import { Camera, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { CashLimitWarning } from '@/entities/cash-limit'
import { useSession } from '@/entities/session'
import { call, useAction, useApi } from '@/shared/api'
import { fileUrl, uploadFile } from '@/shared/api/client'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  ChipGroup,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  ShownOf,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** As many as the endpoint gives at once. */
const ALL = 100_000

const REFRESH = [ledgerApi.listExpenses, ledgerApi.money]

export function Expenses() {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { me, branch } = useSession()
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<Expense | null>(null)
  const [limit, setLimit] = useState<number>()
  const wanted = me.permissions.includes('ledger.record_expenses') ? {} : { branchId: branch.id }
  const query = useApi(ledgerApi.listExpenses, {
    query: { ...wanted, ...(limit ? { limit } : {}) },
    live: ['ledger'],
    keepPrevious: true,
  })
  const cancel = useAction(ledgerApi.cancelExpense, {
    refreshes: REFRESH,
    onDone: () => setCancelling(null),
  })
  const category = (e: Expense) => name({ name: e.accountName, nameAr: e.accountNameAr })
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
      {t('expenses.add')}
    </Button>
  )
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {add}
        <ExportButton
          fileName={t('expenses.title')}
          rows={query.data?.items ?? []}
          all={async () => (await call(ledgerApi.listExpenses, { query: { ...wanted, limit: ALL } })).items}
          columns={[
            { header: t('date'), value: (e) => e.date, kind: 'date' },
            { header: t('expenses.category'), value: category },
            { header: t('expenses.supplier'), value: (e) => e.supplierName },
            { header: t('amount'), value: (e) => e.grossFils, kind: 'money' },
            { header: t('expenses.vat'), value: (e) => e.vatFils, kind: 'money' },
            { header: t('expenses.paid_from'), value: (e) => t(`from.${e.paidFrom}`) },
            { header: t('expenses.note'), value: (e) => e.note },
          ]}
        />
        <PrintButton />
      </div>
      <ShownOf
        shown={query.data?.items.length ?? 0}
        total={query.data?.total ?? 0}
        onAll={() => setLimit(ALL)}
      />
      <QueryView query={query}>
        {({ items }) =>
          items.length === 0 ? (
            <EmptyState title={t('expenses.empty')} body={t('expenses.empty_body')} />
          ) : (
            <Table
              caption={t('expenses.title')}
              rows={items}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'what',
                  header: t('expenses.category'),
                  cell: (e) => (
                    <span>
                      <span className="block font-medium">{category(e)}</span>
                      <span className="block text-sm text-ink-soft">
                        {[format.date(e.date), e.supplierName, e.note].filter(Boolean).join(' · ')}
                      </span>
                      {e.fileId && (
                        <a
                          className="text-sm underline"
                          href={fileUrl(e.fileId)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t('expenses.photo')}
                        </a>
                      )}
                    </span>
                  ),
                },
                {
                  key: 'from',
                  header: t('expenses.paid_from'),
                  optional: true,
                  cell: (e) => t(`from.${e.paidFrom}`),
                },
                { key: 'amount', header: t('amount'), align: 'end', cell: (e) => format.money(e.grossFils) },
                {
                  key: 'cancel',
                  header: '',
                  align: 'end',
                  cell: (e) =>
                    e.cancelled ? (
                      <Badge>{t('expenses.cancelled')}</Badge>
                    ) : (
                      <Button variant="quiet" size="sm" onClick={() => setCancelling(e)}>
                        {t('expenses.cancel')}
                      </Button>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {adding && <AddExpense onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          if (!cancelling) return
          cancel.mutate(
            { params: { id: cancelling.id }, ...(cancelling.bankMatched ? { body: { unmatch: true } } : {}) },
            { onError: (e) => toast('error', errorText(e)) },
          )
        }}
        title={t('expenses.cancel_title')}
        body={t(cancelling?.bankMatched ? 'expenses.cancel_matched' : 'expenses.cancel_body')}
        action={t('expenses.cancel_action')}
        busy={cancel.isPending}
      />
    </div>
  )
}

function AddExpense({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const accounts = useApi(ledgerApi.accounts)
  const [amount, setAmount] = useState<Fils | null>(null)
  const [accountId, setAccountId] = useState('')
  const [paidFrom, setPaidFrom] = useState<PaidFrom>('petty_cash')
  const [invoice, setInvoice] = useState(false)
  const [vat, setVat] = useState<Fils | null>(null)
  const [supplier, setSupplier] = useState('')
  const [note, setNote] = useState('')
  // After midnight the evening's business day is still open.
  const [date, setDate] = useState(() => businessDay(new Date(), branch.closingHour))
  const [fileId, setFileId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const save = useAction(ledgerApi.addExpense, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('expenses.saved'))
      onClose()
    },
  })
  const categories = (accounts.data ?? []).filter((a) => a.type === 'expense' || a.key === 'equipment')
  const vatFils = invoice ? (vat ?? extractVat(amount ?? 0).vatFils) : 0
  const input = {
    date,
    accountId,
    grossFils: amount ?? 0,
    vatFils,
    paidFrom,
    supplierName: supplier || null,
    note: note || null,
    fileId,
    branchId: branch.id,
  }
  const ready = ExpenseInput.safeParse(input).success
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ body: input })
  }
  const attach = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      setFileId((await uploadFile(file, { origin: 'document' })).id)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setUploading(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('expenses.add')}
      footer={
        <Button type="submit" form="expense" busy={save.isPending} disabled={!ready || uploading}>
          {t('expenses.record')}
        </Button>
      }
    >
      <form id="expense" onSubmit={submit} className="grid gap-4">
        <MoneyField label={t('expenses.amount_paid')} value={amount} onChange={setAmount} autoFocus />
        <SelectField
          label={t('expenses.category')}
          placeholder={t('choose')}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          options={categories.map((a) => ({ value: a.id, label: name(a) }))}
        />
        <ChipGroup
          label={t('expenses.paid_from')}
          value={[paidFrom]}
          onChange={(v) => setPaidFrom((v.find((x) => x !== paidFrom) as PaidFrom) ?? paidFrom)}
          options={PAID_FROM.map((p) => ({ value: p, label: t(`from.${p}`) }))}
        />
        <CheckboxField label={t('expenses.tax_invoice')} checked={invoice} onChange={setInvoice} />
        {invoice && <MoneyField label={t('expenses.vat')} value={vatFils} onChange={setVat} />}
        <TextField
          label={t('expenses.supplier')}
          value={supplier}
          onChange={(e) => setSupplier(e.target.value)}
        />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={t('expenses.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-dashed border-line px-4 py-3 focus-within:outline-2">
          <Camera className="size-5 shrink-0" aria-hidden />
          <span>
            {t(fileId ? 'expenses.photo_added' : uploading ? 'common:loading' : 'expenses.add_photo')}
          </span>
          <input
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            className="sr-only"
            onChange={(e) => attach(e.target.files?.[0])}
          />
        </label>
        {paidFrom !== 'bank' && paidFrom !== 'owner_capital' && (
          <CashLimitWarning date={date} branchId={branch.id} supplies={[{ amountFils: amount ?? 0 }]} />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
