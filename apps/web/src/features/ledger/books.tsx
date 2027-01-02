import {
  ACCOUNT_GROUPS,
  ACCOUNT_TYPES,
  type AccountGroup,
  type AccountType,
  type CorporateTaxProfile,
  EXPORT_FORMATS,
  type ExportFormat,
  type JournalEntry,
  ledgerApi,
} from '@mubinflow/contracts'
import { addDays, type Fils, parseAed } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { call, callAll, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { Accruals } from './accruals.tsx'
import { todayDate, useMemoText } from './common.tsx'
import { downloadText } from './download.ts'
import { AskAboutEntry } from './questions.tsx'
import { FinancialYears } from './year-end.tsx'

export function Journal() {
  const t = useT('ledger')
  const format = useFormat()
  const name = useLocalName()
  const memo = useMemoText()
  const { can } = useSession()
  const [cursors, setCursors] = useState<string[]>([])
  const [open, setOpen] = useState<JournalEntry | null>(null)
  const [adding, setAdding] = useState(false)
  /** The day the reversal is dated, while it is being asked for. */
  const [backOn, setBackOn] = useState<string | null>(null)
  const cursor = cursors.at(-1)
  const query = useApi(ledgerApi.journal, {
    query: { limit: 50, ...(cursor ? { cursor } : {}) },
    live: ['ledger'],
    keepPrevious: true,
  })
  const errorText = useErrorText('ledger')
  const toast = useToast()
  const reverse = useAction(ledgerApi.reverseEntry, {
    refreshes: [ledgerApi.journal, ledgerApi.statements],
    onDone: () => setOpen(null),
  })
  const lines = (entries: JournalEntry[]) => entries.flatMap((e) => e.lines.map((l) => ({ e, l })))
  const total = (e: JournalEntry) => e.lines.reduce((s, l) => s + l.debitFils, 0)
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {can('ledger.manage') && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('journal.add')}
          </Button>
        )}
        <ExportButton
          fileName={t('books.journal')}
          rows={lines(query.data?.items ?? [])}
          all={async () => lines(await callAll(ledgerApi.journal, {}))}
          columns={[
            { header: t('date'), value: ({ e }) => e.date, kind: 'date' },
            { header: t('what'), value: ({ e }) => memo(e) },
            { header: t('books.code'), value: ({ l }) => l.code },
            { header: t('account'), value: ({ l }) => name(l) },
            { header: t('books.debit'), value: ({ l }) => l.debitFils, kind: 'money' },
            { header: t('books.credit'), value: ({ l }) => l.creditFils, kind: 'money' },
          ]}
        />
      </div>
      <QueryView query={query}>
        {({ items, nextCursor }) =>
          items.length === 0 ? (
            <EmptyState title={t('books.empty')} />
          ) : (
            <>
              <Table
                caption={t('books.journal')}
                rows={items}
                rowKey={(e) => e.id}
                onOpen={setOpen}
                columns={[
                  { key: 'what', header: t('what'), cell: (e) => memo(e) },
                  { key: 'date', header: t('date'), cell: (e) => format.date(e.date) },
                  {
                    key: 'state',
                    header: '',
                    optional: true,
                    cell: (e) => (e.reversed ? <Badge>{t('journal.reversed')}</Badge> : null),
                  },
                  { key: 'amount', header: t('amount'), align: 'end', cell: (e) => format.amount(total(e)) },
                ]}
              />
              <div className="flex justify-end gap-2">
                {cursors.length > 0 && (
                  <Button variant="secondary" onClick={() => setCursors(cursors.slice(0, -1))}>
                    {t('journal.newer')}
                  </Button>
                )}
                {nextCursor && (
                  <Button variant="secondary" onClick={() => setCursors([...cursors, nextCursor])}>
                    {t('journal.older')}
                  </Button>
                )}
              </div>
            </>
          )
        }
      </QueryView>
      {open && (
        <Dialog
          open
          onClose={() => setOpen(null)}
          title={memo(open)}
          description={format.date(open.date)}
          footer={
            can('ledger.manage') && !open.reversed && !open.reversesId ? (
              <Button variant="secondary" onClick={() => setBackOn(open.date)}>
                {t('journal.reverse')}
              </Button>
            ) : undefined
          }
        >
          <ul className="divide-y divide-line">
            {open.lines.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two lines can be equal
              <li key={i} className="flex justify-between gap-3 py-2">
                <span>
                  {l.code} {name(l)}
                </span>
                <span className="num">
                  {t(l.debitFils ? 'books.debit' : 'books.credit')}{' '}
                  {format.amount(l.debitFils || l.creditFils)}
                </span>
              </li>
            ))}
          </ul>
          {can('ledger.ask') && <AskAboutEntry entryId={open.id} />}
        </Dialog>
      )}
      {open && backOn !== null && (
        <Dialog
          open
          size="sm"
          onClose={() => setBackOn(null)}
          title={t('journal.reverse')}
          footer={
            <Button
              variant="danger"
              busy={reverse.isPending}
              disabled={!backOn}
              onClick={() =>
                reverse.mutate(
                  {
                    params: { id: open.id },
                    body: { date: backOn, ...(open.bankMatched ? { unmatch: true } : {}) },
                  },
                  { onSuccess: () => setBackOn(null), onError: (e) => toast('error', errorText(e)) },
                )
              }
            >
              {t('journal.reverse')}
            </Button>
          }
        >
          <div className="grid gap-3">
            <p>{t('journal.reverse_ask')}</p>
            {open.bankMatched && <p className="text-warn">{t('journal.reverse_matched')}</p>}
            <TextField
              type="date"
              label={t('journal.reverse_date')}
              value={backOn}
              onChange={(e) => setBackOn(e.target.value)}
            />
          </div>
        </Dialog>
      )}
      {adding && <ManualEntry onClose={() => setAdding(false)} />}
    </div>
  )
}

const fils = (text: string): number => {
  try {
    return text.trim() ? parseAed(text) : 0
  } catch {
    return 0
  }
}

function ManualEntry({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const accounts = useApi(ledgerApi.accounts)
  const [date, setDate] = useState(todayDate)
  const [note, setNote] = useState('')
  // A correction of a year that was closed has to be meant: it is asked for where the date falls in one.
  const { can } = useSession()
  const years = useApi(ledgerApi.years)
  const closed = years.data?.some((y) => y.state === 'closed' && date >= y.from && date <= y.to) ?? false
  const [intoClosed, setIntoClosed] = useState(false)
  const blank = { accountId: '', debit: '', credit: '' }
  const [lines, setLines] = useState([blank, blank])
  const save = useAction(ledgerApi.postJournal, {
    refreshes: [ledgerApi.journal, ledgerApi.statements],
    onDone: onClose,
  })
  const set = (i: number, change: Partial<typeof blank>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)))
  const parsed = lines.map((l) => ({
    accountId: l.accountId,
    debitFils: fils(l.debit),
    creditFils: fils(l.credit),
  }))
  const used = parsed.filter((l) => l.accountId && l.debitFils > 0 !== l.creditFils > 0)
  const difference = used.reduce((s, l) => s + l.debitFils - l.creditFils, 0)
  const ready = used.length >= 2 && difference === 0 && note.trim().length >= 2
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      body: {
        date,
        branchId: null,
        note,
        lines: used,
        ...(closed && intoClosed ? { intoClosedYear: true } : {}),
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('journal.add')}
      description={t('journal.add_body')}
      footer={
        <Button type="submit" form="manual" busy={save.isPending} disabled={!ready}>
          {t('journal.post')}
        </Button>
      }
    >
      <form id="manual" onSubmit={submit} className="grid gap-4">
        {closed && can('ledger.adjust_closed') && (
          <CheckboxField label={t('year.into_closed')} checked={intoClosed} onChange={setIntoClosed} />
        )}
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={t('journal.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines are only added at the end
          <fieldset key={i} className="grid grid-cols-2 gap-3 border-t border-line pt-3">
            <SelectField
              className="col-span-2"
              label={t('journal.line', { n: i + 1 })}
              placeholder={t('choose')}
              value={line.accountId}
              onChange={(e) => set(i, { accountId: e.target.value })}
              options={(accounts.data ?? []).map((a) => ({ value: a.id, label: `${a.code} ${name(a)}` }))}
            />
            <TextField
              label={t('books.debit')}
              inputMode="decimal"
              dir="ltr"
              value={line.debit}
              onChange={(e) => set(i, { debit: e.target.value })}
            />
            <TextField
              label={t('books.credit')}
              inputMode="decimal"
              dir="ltr"
              value={line.credit}
              onChange={(e) => set(i, { credit: e.target.value })}
            />
          </fieldset>
        ))}
        <Button variant="quiet" onClick={() => setLines([...lines, blank])}>
          {t('journal.add_line')}
        </Button>
        {difference !== 0 && (
          <p className="text-warn">
            {t('journal.difference', { amount: format.money(Math.abs(difference)) })}
          </p>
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

export function Chart() {
  const t = useT('ledger')
  const name = useLocalName()
  const { can } = useSession()
  const [adding, setAdding] = useState(false)
  const query = useApi(ledgerApi.accounts, { live: ['ledger'] })
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {can('ledger.manage') && (
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t('chart.add')}
          </Button>
        )}
        <ExportButton
          fileName={t('books.chart')}
          rows={query.data ?? []}
          columns={[
            { header: t('books.code'), value: (a) => a.code },
            { header: t('chart.name_en'), value: (a) => a.name },
            { header: t('chart.name_ar'), value: (a) => a.nameAr },
            { header: t('chart.type'), value: (a) => t(`books.type_${a.type}`) },
          ]}
        />
      </div>
      <QueryView query={query}>
        {(accounts) => (
          <Table
            caption={t('books.chart')}
            rows={accounts}
            rowKey={(a) => a.id}
            columns={[
              { key: 'name', header: t('account'), cell: (a) => name(a) },
              { key: 'code', header: t('books.code'), cell: (a) => a.code },
              {
                key: 'type',
                header: t('chart.type'),
                optional: true,
                cell: (a) => t(`books.type_${a.type}`),
              },
            ]}
          />
        )}
      </QueryView>
      {adding && <AddAccount onClose={() => setAdding(false)} />}
    </div>
  )
}

function AddAccount({ onClose }: { onClose: () => void }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const [code, setCode] = useState('')
  const [en, setEn] = useState('')
  const [ar, setAr] = useState('')
  const [type, setType] = useState<AccountType>('expense')
  const [group, setGroup] = useState<AccountGroup>('other')
  const save = useAction(ledgerApi.addAccount, { refreshes: [ledgerApi.accounts], onDone: onClose })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({ body: { code, name: en, nameAr: ar, type, group } })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('chart.add')}
      footer={
        <Button
          type="submit"
          form="account"
          busy={save.isPending}
          disabled={!/^\d{4,6}$/.test(code) || !en.trim() || !ar.trim()}
        >
          {t('common:save')}
        </Button>
      }
    >
      <form id="account" onSubmit={submit} className="grid gap-4">
        <TextField
          label={t('books.code')}
          hint={t('chart.code_hint')}
          dir="ltr"
          inputMode="numeric"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <TextField label={t('chart.name_en')} dir="ltr" value={en} onChange={(e) => setEn(e.target.value)} />
        <TextField label={t('chart.name_ar')} dir="rtl" value={ar} onChange={(e) => setAr(e.target.value)} />
        <SelectField
          label={t('chart.type')}
          value={type}
          onChange={(e) => setType(e.target.value as AccountType)}
          options={ACCOUNT_TYPES.map((v) => ({ value: v, label: t(`books.type_${v}`) }))}
        />
        {(type === 'expense' || type === 'income') && (
          <SelectField
            label={t('chart.group')}
            value={group}
            onChange={(e) => setGroup(e.target.value as AccountGroup)}
            options={ACCOUNT_GROUPS.filter((g) => g !== 'balance').map((v) => ({
              value: v,
              label: t(`profit.group_${v}`),
            }))}
          />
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

export function CorporateTaxPaper() {
  const t = useT('ledger')
  const format = useFormat()
  const [year, setYear] = useState(() => Number(todayDate().slice(0, 4)))
  const [addBack, setAddBack] = useState<Fils | null>(null)
  const query = useApi(ledgerApi.corporateTax, {
    query: { year, addBackFils: Math.max(addBack ?? 0, 0) },
    keepPrevious: true,
  })
  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <p className="rounded-control bg-info-soft p-3 text-info">{t('tax.not_advice')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t('tax.year')}
          type="number"
          min={2023}
          max={2100}
          dir="ltr"
          value={year}
          onChange={(e) => {
            const next = Number(e.target.value)
            if (next >= 2023 && next <= 2100) setYear(next)
          }}
        />
        <MoneyField
          label={t('tax.add_back')}
          hint={t('tax.add_back_hint')}
          value={addBack}
          onChange={setAddBack}
        />
      </div>
      <QueryView query={query}>
        {(data) => (
          <>
            <Stat
              label={t('tax.estimate')}
              value={format.money(data.taxFils)}
              note={
                data.smallBusinessRelief
                  ? t('tax.relief')
                  : data.profile?.freeZonePerson === 'yes'
                    ? t('tax.rate_free_zone', { rate: format.percent(data.rateBp) })
                    : t('tax.rate', {
                        threshold: format.money(data.thresholdFils),
                        rate: format.percent(data.rateBp),
                      })
              }
            />
            <dl className="grid gap-1 rounded-card border border-line bg-surface p-5">
              {[
                [t('tax.revenue'), data.revenueFils],
                [t('tax.profit'), data.profitFils],
                [t('tax.add_back'), data.addBackFils],
                [t('tax.taxable'), data.taxableFils],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt>{label}</dt>
                  <dd>
                    <bdi className="num">{format.money(value as number)}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            {data.needsAudit && <p className="text-warn">{t('tax.audit')}</p>}
            {data.profile && <CorporateTaxAnswers year={year} profile={data.profile} />}
          </>
        )}
      </QueryView>
    </div>
  )
}

const ASKED = ['unasked', 'yes', 'no'] as const

/** What only the business knows about itself, and whether this year's return has been filed. */
function CorporateTaxAnswers({ year, profile }: { year: number; profile: CorporateTaxProfile }) {
  const t = useT('ledger')
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { can } = useSession()
  const save = useAction(ledgerApi.saveCorporateTaxProfile, {
    refreshes: [ledgerApi.corporateTax],
    onDone: () => toast('done', t('common:saved')),
  })
  const put = (change: Partial<CorporateTaxProfile>) =>
    save.mutate({ body: { ...profile, ...change } }, { onError: (err) => toast('error', errorText(err)) })
  const may = can('ledger.manage')
  const filed = profile.filedYears.includes(year)
  const over = year < Number(todayDate().slice(0, 4))
  return (
    <div className="grid gap-3">
      {(['freeZonePerson', 'taxGroup'] as const).map((key) => (
        <SelectField
          key={key}
          label={t(`tax.ask_${key}`)}
          hint={t(`tax.ask_${key}_why`)}
          value={profile[key]}
          disabled={!may}
          onChange={(e) => put({ [key]: e.target.value as (typeof ASKED)[number] })}
          options={ASKED.map((a) => ({ value: a, label: t(`tax.answer_${a}`) }))}
        />
      ))}
      {profile.freeZonePerson === 'yes' && (
        <QualifyingIncome key={year} year={year} profile={profile} disabled={!may} put={put} />
      )}
      {filed && <p role="status">{t('tax.filed', { year })}</p>}
      {may && over && !filed && (
        <div>
          <Button variant="secondary" onClick={() => put({ filedYears: [...profile.filedYears, year] })}>
            {t('tax.mark_filed', { year })}
          </Button>
        </div>
      )}
    </div>
  )
}

export function CloseBooks() {
  const t = useT('ledger')
  const format = useFormat()
  const errorText = useErrorText('ledger')
  const toast = useToast()
  const { can } = useSession()
  const [through, setThrough] = useState(() => addDays(`${todayDate().slice(0, 7)}-01`, -1))
  const [asking, setAsking] = useState(false)
  const query = useApi(ledgerApi.lock, { live: ['ledger'] })
  // The month the range ends in: its costs not billed yet are asked about here as at the month end.
  const month = useApi(ledgerApi.monthEnd, {
    query: { month: (through || todayDate()).slice(0, 7) },
    live: ['ledger'],
  })
  const asked = month.data?.steps.find((s) => s.key === 'accruals')?.done === true
  const close = useAction(ledgerApi.closePeriod, {
    refreshes: [ledgerApi.lock],
    onDone: () => {
      setAsking(false)
      toast('done', t('close.done'))
    },
  })
  return (
    <div className="grid gap-4 lg:max-w-xl">
      <QueryView query={query}>
        {(lock) => (
          <p className="font-medium">
            {lock.through ? t('close.closed_through', { date: format.date(lock.through) }) : t('close.open')}
          </p>
        )}
      </QueryView>
      {can('ledger.manage') && (
        <Card title={t('books.close')}>
          <div className="grid gap-3">
            <p className="text-ink-soft">{t('close.body')}</p>
            <TextField
              label={t('close.through')}
              type="date"
              value={through}
              onChange={(e) => setThrough(e.target.value)}
            />
            {through && month.data && !month.data.closed && (
              <Accruals
                key={month.data.month}
                month={month.data.month}
                to={month.data.to}
                done={asked}
                answeredBranches={month.data.answeredBranches}
              />
            )}
            <div>
              <Button disabled={!through || !asked} onClick={() => setAsking(true)}>
                {t('close.action')}
              </Button>
            </div>
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={() =>
          close.mutate(
            { body: { through } },
            {
              onError: (e) => {
                setAsking(false)
                toast('error', errorText(e))
              },
            },
          )
        }
        title={t('close.confirm', { date: through ? format.date(through) : '' })}
        body={t('close.confirm_body')}
        action={t('close.action')}
        busy={close.isPending}
      />
      <FinancialYears />
    </div>
  )
}

export function ExportBooks() {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const toast = useToast()
  const [format, setFormat] = useState<ExportFormat>('general')
  const [from, setFrom] = useState(() => `${todayDate().slice(0, 7)}-01`)
  const [to, setTo] = useState(todayDate)
  const [busy, setBusy] = useState(false)
  const download = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      const result = await call(ledgerApi.exportJournal, { query: { from, to, format } })
      downloadText(result.fileName, result.content)
      toast('done', t('export.done', { count: result.entries }))
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={download} className="grid gap-4 lg:max-w-xl">
      <p className="text-ink-soft">{t('export.body')}</p>
      <p className="text-ink-soft">{t('export.no_closing')}</p>
      <SelectField
        label={t('export.program')}
        value={format}
        onChange={(e) => setFormat(e.target.value as ExportFormat)}
        options={EXPORT_FORMATS.map((f) => ({ value: f, label: t(`export.${f}`) }))}
      />
      <TextField
        label={t('common_from')}
        type="date"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <TextField label={t('common_to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      <div>
        <Button type="submit" busy={busy}>
          {t('export.download')}
        </Button>
      </div>
    </form>
  )
}

/** The part of a free zone person's profit that their adviser says qualifies for 0%. */
function QualifyingIncome({
  year,
  profile,
  disabled,
  put,
}: {
  year: number
  profile: CorporateTaxProfile
  disabled: boolean
  put: (change: Partial<CorporateTaxProfile>) => void
}) {
  const t = useT('ledger')
  const saved = profile.qualifying?.find((q) => q.year === year)?.profitFils ?? null
  const [value, setValue] = useState<Fils | null>(saved as Fils | null)
  return (
    <div className="grid gap-2">
      <MoneyField
        label={t('tax.qualifying', { year })}
        hint={t('tax.qualifying_why')}
        value={value}
        onChange={setValue}
        disabled={disabled}
      />
      <div>
        <Button
          variant="secondary"
          disabled={disabled || (value ?? 0) === (saved ?? 0) || (value ?? 0) < 0}
          onClick={() =>
            put({
              qualifying: [
                ...(profile.qualifying ?? []).filter((q) => q.year !== year),
                { year, profitFils: value ?? 0 },
              ],
            })
          }
        >
          {t('tax.qualifying_save')}
        </Button>
      </div>
    </div>
  )
}
