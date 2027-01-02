import { canteenApi, type MealAccount } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { todayDate } from '@/features/segments/common.tsx'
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
  ImportDialog,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [canteenApi.accounts, canteenApi.statements]
const METHODS = ['cash', 'card', 'bank_transfer'] as const

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('segments')
  return (e: unknown) => toast('error', errorText(e))
}

type Open =
  | { edit: MealAccount | null }
  | { topUp: MealAccount }
  | { payer: string; due: number }
  | { back: MealAccount }
  | 'import'

export default function CanteenPage() {
  const t = useT('segments')
  const may = useSession().can('segments.canteen_accounts')
  const [tab, setTab] = useState('accounts')
  const [open, setOpen] = useState<Open | null>(null)
  return (
    <>
      <PageHeader
        title={t('canteen.title')}
        intro={t('canteen.intro')}
        actions={
          may && (
            <>
              <Button onClick={() => setOpen({ edit: null })}>{t('canteen.add')}</Button>
              <Button variant="secondary" onClick={() => setOpen('import')}>
                {t('canteen.import')}
              </Button>
            </>
          )
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'accounts', label: t('canteen.accounts'), content: <Accounts may={may} onOpen={setOpen} /> },
          ...(may ? [{ key: 'bills', label: t('canteen.bills'), content: <Bills onOpen={setOpen} /> }] : []),
        ]}
      />
      {open === 'import' ? (
        <ImportAccounts onClose={() => setOpen(null)} />
      ) : open && 'edit' in open ? (
        <AccountForm start={open.edit} onClose={() => setOpen(null)} />
      ) : open && 'back' in open ? (
        <GiveBackForm account={open.back} onClose={() => setOpen(null)} />
      ) : (
        open && <MoneyForm target={open} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

function Accounts({ may, onOpen }: { may: boolean; onOpen: (o: Open) => void }) {
  const t = useT('segments')
  const format = useFormat()
  const [search, setSearch] = useState('')
  const accounts = useApi(canteenApi.accounts, { query: { search }, live: ['segments'], keepPrevious: true })
  return (
    <div className="grid gap-3">
      <div className="max-w-sm">
        <TextField label={t('meal.find')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <QueryView query={accounts}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title={t('canteen.none')}
              body={t('canteen.none_body')}
              action={may && <Button onClick={() => onOpen({ edit: null })}>{t('canteen.add')}</Button>}
            />
          ) : (
            <Table
              caption={t('canteen.accounts')}
              rows={rows}
              rowKey={(a) => a.id}
              columns={[
                {
                  key: 'name',
                  header: t('name'),
                  cell: (a) => (
                    <>
                      {a.name} <span className="text-ink-soft">{a.code}</span>{' '}
                      {!a.active && <Badge>{t('off')}</Badge>}
                    </>
                  ),
                },
                {
                  key: 'payer',
                  header: t('canteen.payer'),
                  cell: (a) => a.payer ?? t('canteen.pays_self'),
                  optional: true,
                },
                {
                  key: 'balance',
                  header: t('canteen.balance'),
                  align: 'end',
                  cell: (a) =>
                    t(a.kind === 'prepaid' ? 'canteen.has' : 'canteen.owes', {
                      amount: format.money(a.balanceFils),
                    }),
                },
                {
                  key: 'act',
                  header: t('canteen.act'),
                  cell: (a) =>
                    may && (
                      <div className="flex flex-wrap gap-2">
                        {a.kind === 'prepaid' && (
                          <Button size="sm" onClick={() => onOpen({ topUp: a })}>
                            {t('canteen.top_up')}
                          </Button>
                        )}
                        {a.kind === 'prepaid' && a.balanceFils > 0 && (
                          <Button size="sm" variant="quiet" onClick={() => onOpen({ back: a })}>
                            {t('canteen.give_back')}
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => onOpen({ edit: a })}>
                          {t('edit')}
                        </Button>
                      </div>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {accounts.data && accounts.data.length > 0 && (
        <div>
          <ExportButton
            fileName="meal-accounts"
            rows={accounts.data}
            columns={[
              { header: t('name'), value: (a) => a.name },
              { header: t('canteen.code'), value: (a) => a.code },
              { header: t('canteen.payer'), value: (a) => a.payer },
              { header: t('canteen.limit'), value: (a) => a.dailyLimitFils, kind: 'money' },
              { header: t('canteen.balance'), value: (a) => a.balanceFils, kind: 'money' },
            ]}
          />
        </div>
      )}
    </div>
  )
}

function Bills({ onOpen }: { onOpen: (o: Open) => void }) {
  const t = useT('segments')
  const format = useFormat()
  const [month, setMonth] = useState(() => todayDate().slice(0, 7))
  const statements = useApi(canteenApi.statements, { query: { month }, live: ['segments'] })
  return (
    <div className="grid gap-4 lg:max-w-3xl">
      <div className="flex flex-wrap items-end gap-3" data-no-print>
        <div className="w-52">
          <TextField
            label={t('franchise.month')}
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </div>
        <PrintButton />
      </div>
      <QueryView query={statements}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('canteen.no_bills')} />
          ) : (
            rows.map((s) => (
              <Card
                key={s.payer}
                title={`${s.payer} · ${format.money(s.totalFils)}`}
                actions={
                  <Button size="sm" onClick={() => onOpen({ payer: s.payer, due: s.totalFils })}>
                    {t('canteen.record_payment')}
                  </Button>
                }
              >
                <ul>
                  {s.people.map((p) => (
                    <li key={p.accountId} className="flex justify-between gap-3">
                      <span>
                        {p.name} <span className="text-ink-soft">{p.code}</span> ·{' '}
                        {t('canteen.meals', { count: p.meals })}
                      </span>
                      <span className="num">{format.money(p.fils)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3">
                  <ExportButton
                    fileName={`meals-${month}`}
                    rows={s.people}
                    columns={[
                      { header: t('name'), value: (p) => p.name },
                      { header: t('canteen.code'), value: (p) => p.code },
                      { header: t('canteen.meals_header'), value: (p) => p.meals },
                      { header: t('amount'), value: (p) => p.fils, kind: 'money' },
                    ]}
                  />
                </div>
              </Card>
            ))
          )
        }
      </QueryView>
    </div>
  )
}

function AccountForm({ start, onClose }: { start: MealAccount | null; onClose: () => void }) {
  const t = useT('segments')
  const fail = useFail()
  const [id] = useState(() => start?.id ?? newId())
  const [name, setName] = useState(start?.name ?? '')
  const [code, setCode] = useState(start?.code ?? '')
  const [kind, setKind] = useState(start?.kind ?? 'prepaid')
  const [payer, setPayer] = useState(start?.payer ?? '')
  const [limit, setLimit] = useState<Fils | null>(start?.dailyLimitFils ?? null)
  const [active, setActive] = useState(start?.active ?? true)
  const save = useAction(canteenApi.saveAccount, { refreshes: REFRESH, onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { params: { id }, body: { name, code, kind, payer, dailyLimitFils: limit || null, active } },
      { onError: fail },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t(start ? 'edit' : 'canteen.add')}>
      <form onSubmit={submit} className="grid gap-3">
        <TextField label={t('name')} required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('canteen.code')}
          required
          dir="ltr"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <SelectField
          label={t('canteen.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'prepaid')}
          options={(['prepaid', 'company'] as const).map((k) => ({
            value: k,
            label: t(`canteen.kind.${k}`),
          }))}
        />
        {kind === 'company' && (
          <TextField
            label={t('canteen.payer')}
            required
            value={payer}
            onChange={(e) => setPayer(e.target.value)}
          />
        )}
        <MoneyField label={t('canteen.limit')} value={limit} onChange={setLimit} />
        <CheckboxField label={t('in_use')} checked={active} onChange={setActive} />
        <Button
          type="submit"
          busy={save.isPending}
          disabled={!name.trim() || !code.trim() || (kind === 'company' && !payer.trim())}
        >
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}

function MoneyForm({
  target,
  onClose,
}: {
  target: { topUp: MealAccount } | { payer: string; due: number }
  onClose: () => void
}) {
  const t = useT('segments')
  const fail = useFail()
  const [paymentId] = useState(newId)
  const [amount, setAmount] = useState<Fils | null>('due' in target ? target.due : null)
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash')
  const topUp = useAction(canteenApi.topUp, { refreshes: REFRESH, onDone: onClose })
  const paid = useAction(canteenApi.billPaid, { refreshes: REFRESH, onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const money = { paymentId, method, amountFils: amount ?? 0 }
    if ('topUp' in target) topUp.mutate({ params: { id: target.topUp.id }, body: money }, { onError: fail })
    else paid.mutate({ body: { ...money, payer: target.payer } }, { onError: fail })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={'topUp' in target ? `${t('canteen.top_up')} · ${target.topUp.name}` : target.payer}
    >
      <form onSubmit={submit} className="grid gap-3">
        <MoneyField label={t('amount')} value={amount} onChange={setAmount} />
        <SelectField
          label={t('catering.how_paid')}
          value={method}
          onChange={(e) => setMethod(e.target.value as 'cash')}
          options={METHODS.map((m) => ({ value: m, label: t(`catering.method.${m}`) }))}
        />
        <Button type="submit" busy={topUp.isPending || paid.isPending} disabled={!amount}>
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}

function ImportAccounts({ onClose }: { onClose: () => void }) {
  const t = useT('segments')
  const save = useAction(canteenApi.importAccounts, { refreshes: REFRESH })
  const toast = useToast()
  return (
    <ImportDialog
      title={t('canteen.import')}
      hint={t('canteen.import_hint')}
      onClose={onClose}
      fields={[
        { key: 'name', label: t('name'), required: true, guesses: ['name', 'الاسم'] },
        {
          key: 'code',
          label: t('canteen.code'),
          required: true,
          guesses: ['code', 'number', 'staff number', 'الرقم'],
        },
        { key: 'payer', label: t('canteen.payer'), guesses: ['payer', 'company', 'paid by', 'يدفع عنه'] },
        { key: 'dailyLimit', label: t('canteen.limit'), guesses: ['limit', 'daily limit', 'الحد اليومي'] },
      ]}
      onImport={async (rows) => {
        const result = await save.mutateAsync({
          body: {
            rows: rows.map((r) => ({
              name: r.name ?? '',
              code: r.code ?? '',
              payer: r.payer ?? '',
              dailyLimit: r.dailyLimit ?? '',
            })),
          },
        })
        if (result.problems.length > 0) {
          throw new Error(
            result.problems
              .slice(0, 5)
              .map((p) => t(`canteen.problem.${p.code}`, { row: p.row }))
              .join(' '),
          )
        }
        toast('done', t('canteen.imported', { added: result.added, changed: result.changed }))
      }}
    />
  )
}

function GiveBackForm({ account, onClose }: { account: MealAccount; onClose: () => void }) {
  const t = useT('segments')
  const format = useFormat()
  const fail = useFail()
  const [refundId] = useState(newId)
  const [amount, setAmount] = useState<Fils | null>(account.balanceFils)
  const [reason, setReason] = useState('')
  const [cardDone, setCardDone] = useState(false)
  const back = useAction(canteenApi.giveBack, { refreshes: REFRESH, onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    back.mutate(
      { params: { id: account.id }, body: { refundId, amountFils: amount ?? 0, reason, cardDone } },
      { onError: fail },
    )
  }
  return (
    <Dialog open onClose={onClose} title={`${t('canteen.give_back')} · ${account.name}`}>
      <form onSubmit={submit} className="grid gap-3">
        <MoneyField
          label={t('amount')}
          hint={t('canteen.has', { amount: format.money(account.balanceFils) })}
          value={amount}
          onChange={setAmount}
        />
        <TextField
          label={t('canteen.reason')}
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <CheckboxField label={t('canteen.card_done')} checked={cardDone} onChange={setCardDone} />
        <p className="text-sm text-ink-soft">{t('canteen.give_back_hint')}</p>
        <Button
          type="submit"
          busy={back.isPending}
          disabled={!amount || amount > account.balanceFils || reason.trim().length < 2}
        >
          {t('canteen.give_back')}
        </Button>
      </form>
    </Dialog>
  )
}
