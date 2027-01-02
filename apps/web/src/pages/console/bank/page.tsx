import { type Account, type Bank, type BankLine, ledgerApi } from '@mubinflow/contracts'
import { Upload } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { bankRows, guessColumns, type Mapping } from '@/features/ledger/bank-file'
import { useMemoText } from '@/features/ledger/common'
import { call, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  ShownOf,
  Stat,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** As many as the endpoint gives at once. */
const ALL = 100_000

const REFRESH = [ledgerApi.bank]

export default function BankPage() {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const toast = useToast()
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [limit, setLimit] = useState<number>()
  const query = useApi(ledgerApi.bank, {
    query: limit ? { limit } : {},
    live: ['ledger'],
    keepPrevious: true,
  })
  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const rows = await readSheetFile(file)
      if (rows.length < 2) return toast('error', t('bank.empty_file'))
      setSheet(rows)
    } catch (error) {
      toast('error', errorText(error))
    }
  }
  return (
    <>
      <PageHeader
        title={t('bank.title')}
        intro={t('bank.intro')}
        actions={
          <>
            <label
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-control bg-brand px-4 font-medium text-on-brand focus-within:outline-2 hover:bg-brand-strong"
              data-no-print
            >
              <Upload className="size-4" aria-hidden />
              {t('bank.import')}
              <input type="file" accept=".csv,.xlsx" className="sr-only" onChange={(e) => choose(e.target)} />
            </label>
            <PrintButton />
          </>
        }
      />
      <QueryView query={query}>{(bank) => <Statement bank={bank} onAll={() => setLimit(ALL)} />}</QueryView>
      {sheet && <ImportDialog sheet={sheet} onClose={() => setSheet(null)} />}
    </>
  )
}

function ImportDialog({ sheet, onClose }: { sheet: string[][]; onClose: () => void }) {
  const t = useT('ledger')
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const headings = sheet[0] ?? []
  const [map, setMap] = useState<Mapping>(() => guessColumns(headings))
  const { rows, skipped } = bankRows(sheet.slice(1), map)
  const save = useAction(ledgerApi.importBank, {
    refreshes: REFRESH,
    onDone: (r) => {
      toast('done', t('bank.imported', { added: r.added, known: r.known }))
      onClose()
    },
  })
  const options = [
    { value: '-1', label: t('bank.no_column') },
    ...headings.map((h, i) => ({ value: String(i), label: h || String(i + 1) })),
  ]
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bank.import')}
      description={t('bank.match_columns')}
      footer={
        <Button
          busy={save.isPending}
          disabled={rows.length === 0 || rows.length > 5_000}
          onClick={() => save.mutate({ body: { rows } })}
        >
          {t('bank.add_lines', { count: rows.length })}
        </Button>
      }
    >
      <div className="grid gap-3">
        {(['date', 'description', 'reference', 'amount', 'in', 'out'] as const).map((key) => (
          <SelectField
            key={key}
            label={t(`bank.column_${key}`)}
            value={String(map[key])}
            onChange={(e) => setMap({ ...map, [key]: Number(e.target.value) })}
            options={options}
          />
        ))}
        <p className="text-sm text-ink-soft">{t('bank.preview', { count: rows.length, skipped })}</p>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Statement({ bank, onAll }: { bank: Bank; onAll: () => void }) {
  const t = useT('ledger')
  const format = useFormat()
  const memo = useMemoText()
  if (bank.lines.length === 0) return <EmptyState title={t('bank.empty')} body={t('bank.empty_body')} />
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('bank.books')} value={<bdi>{format.money(bank.booksFils)}</bdi>} />
        <Stat
          label={t('bank.not_in_books')}
          value={<bdi>{format.money(bank.notInBooksFils)}</bdi>}
          note={t('bank.not_in_books_note')}
        />
        <Stat
          label={t('bank.not_on_statement')}
          value={<bdi>{format.money(bank.notOnStatementFils)}</bdi>}
          note={t('bank.not_on_statement_note')}
        />
      </div>
      <div>
        <ExportButton
          fileName={t('bank.title')}
          rows={bank.lines}
          all={async () => (await call(ledgerApi.bank, { query: { limit: ALL } })).lines}
          columns={[
            { header: t('date'), value: (l) => l.date, kind: 'date' },
            { header: t('what'), value: (l) => l.description },
            { header: t('pay.reference'), value: (l) => l.reference },
            { header: t('amount'), value: (l) => l.amountFils, kind: 'money' },
            { header: t('bank.matched'), value: (l) => t(l.matched ? 'common:yes' : 'common:no') },
          ]}
        />
      </div>
      <ul className="rounded-card border border-line bg-surface">
        {bank.lines.map((line) => (
          <Line key={line.id} line={line} memo={memo} />
        ))}
      </ul>
      <ShownOf shown={bank.lines.length} total={bank.totalLines} onAll={onAll} />
      {bank.notOnStatement.length > 0 && (
        <section className="grid gap-2">
          <h2 className="font-medium text-lg">{t('bank.only_books')}</h2>
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {bank.notOnStatement.map((m) => (
              <li key={m.id} className="flex justify-between gap-3 p-3">
                <span>
                  {format.date(m.date)} {memo(m)}
                </span>
                <bdi className="num">{format.money(m.amountFils)}</bdi>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Line({ line, memo }: { line: BankLine; memo: ReturnType<typeof useMemoText> }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [recording, setRecording] = useState(false)
  const match = useAction(ledgerApi.matchBankLine, { refreshes: REFRESH })
  const unmatch = useAction(ledgerApi.unmatchBankLine, { refreshes: REFRESH })
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  return (
    <li className="grid gap-2 border-b border-line px-4 py-3 last:border-0">
      <div className="flex justify-between gap-3">
        <span>
          <span className="block font-medium">{line.description || line.reference}</span>
          <span className="block text-sm text-ink-soft">{format.date(line.date)}</span>
        </span>
        <bdi className="num font-semibold">{format.money(line.amountFils)}</bdi>
      </div>
      <div className="flex flex-wrap items-center gap-2" data-no-print>
        {line.matched ? (
          <>
            <Badge tone="good">{t('bank.matched')}</Badge>
            <Button
              variant="quiet"
              size="sm"
              onClick={() => unmatch.mutate({ params: { id: line.id } }, failed)}
            >
              {t('bank.unmatch')}
            </Button>
          </>
        ) : (
          <>
            {line.suggestions.map((s) => (
              <Button
                key={s.id}
                variant="secondary"
                size="sm"
                onClick={() =>
                  match.mutate({ params: { id: line.id }, body: { kind: s.kind, targetId: s.id } }, failed)
                }
              >
                {t('bank.its', { what: memo(s), date: format.date(s.date) })}
              </Button>
            ))}
            <Button variant="quiet" size="sm" onClick={() => setRecording(true)}>
              {t('bank.record')}
            </Button>
          </>
        )}
      </div>
      {line.maybePayout && (
        <p className="text-sm text-ink-soft" data-no-print>
          {t('bank.maybe_payout')}{' '}
          <Link className="underline" to="/money/payouts">
            {t('bank.payout_card')}
          </Link>
          {' · '}
          <Link className="underline" to="/delivery-apps">
            {t('bank.payout_app')}
          </Link>
        </p>
      )}
      {recording && <Record line={line} onClose={() => setRecording(false)} />}
    </li>
  )
}

function Record({ line, onClose }: { line: BankLine; onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const errorText = useErrorText('ledger')
  const { branch } = useSession()
  const accounts = useApi(ledgerApi.accounts)
  const [accountId, setAccountId] = useState('')
  const save = useAction(ledgerApi.matchBankLine, { refreshes: REFRESH, onDone: onClose })
  const usable = (a: Account) =>
    a.key !== 'bank' && (line.amountFils < 0 ? a.type !== 'income' : a.type !== 'expense')
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('bank.record')}
      description={t('bank.record_body')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!accountId}
          onClick={() =>
            save.mutate({ params: { id: line.id }, body: { kind: 'new', accountId, branchId: branch.id } })
          }
        >
          {t('bank.record_action')}
        </Button>
      }
    >
      <SelectField
        label={t(line.amountFils < 0 ? 'bank.paid_for' : 'bank.came_from')}
        placeholder={t('choose')}
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
        options={(accounts.data ?? []).filter(usable).map((a) => ({ value: a.id, label: name(a) }))}
        error={save.error ? errorText(save.error) : undefined}
      />
    </Dialog>
  )
}
