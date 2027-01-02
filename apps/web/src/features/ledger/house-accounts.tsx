import { type HouseAccount, ledgerApi, type OpenItem } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { PayLinkButton } from '@/features/payments/pay-link.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  MoneyField,
  QueryView,
  SelectField,
  Stat,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { AccountPeople } from './account-people.tsx'
import { todayDate } from './common.tsx'

const REFRESH = [ledgerApi.houseAccounts, ledgerApi.accountStatement]
const BUCKETS = ['notDueFils', 'days30Fils', 'days60Fils', 'days90Fils', 'olderFils'] as const

export function HouseAccounts() {
  const t = useT('ledger')
  const format = useFormat()
  const localName = useLocalName()
  const [editing, setEditing] = useState<HouseAccount | 'new' | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const query = useApi(ledgerApi.houseAccounts, { live: ['ledger'] })
  const rows = query.data ?? []
  const sum = (pick: (a: HouseAccount) => number) => rows.reduce((s, a) => s + pick(a), 0)
  const add = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
      {t('accounts.add')}
    </Button>
  )
  const chosen = rows.find((a) => a.id === openId)
  return (
    <div className="grid gap-4">
      <QueryView query={query}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState title={t('accounts.empty')} body={t('accounts.empty_body')} action={add} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Stat
                  label={t('accounts.owed_to_you')}
                  value={<bdi>{format.money(sum((a) => a.owedFils))}</bdi>}
                />
                <Stat
                  label={t('accounts.overdue')}
                  value={<bdi>{format.money(sum((a) => a.overdueFils))}</bdi>}
                />
              </div>
              <div className="flex flex-wrap gap-2" data-no-print>
                {add}
                <ExportButton
                  fileName={t('accounts.title')}
                  rows={items}
                  columns={[
                    { header: t('accounts.name'), value: (a) => localName(a) },
                    { header: t('accounts.owed'), value: (a) => a.owedFils, kind: 'money' as const },
                    ...BUCKETS.map((b) => ({
                      header: t(`accounts.age_${b}`),
                      value: (a: HouseAccount) => a.ages[b],
                      kind: 'money' as const,
                    })),
                  ]}
                />
              </div>
              <Table
                caption={t('accounts.title')}
                rows={items}
                rowKey={(a) => a.id}
                onOpen={(a) => setOpenId(a.id)}
                columns={[
                  {
                    key: 'name',
                    header: t('accounts.name'),
                    cell: (a) => (
                      <span>
                        <span className="block font-medium">{localName(a)}</span>
                        {a.blocked && <Badge tone="warn">{t('accounts.blocked')}</Badge>}
                      </span>
                    ),
                  },
                  {
                    key: 'owed',
                    header: t('accounts.owed'),
                    align: 'end',
                    cell: (a) => <bdi>{format.money(a.owedFils)}</bdi>,
                  },
                  {
                    key: 'overdue',
                    header: t('accounts.overdue'),
                    align: 'end',
                    cell: (a) =>
                      a.overdueFils > 0 ? (
                        <bdi className="font-semibold text-warn">{format.money(a.overdueFils)}</bdi>
                      ) : (
                        ''
                      ),
                  },
                  ...BUCKETS.map((b) => ({
                    key: b,
                    header: t(`accounts.age_${b}`),
                    align: 'end' as const,
                    optional: true,
                    cell: (a: HouseAccount) => (a.ages[b] ? <bdi>{format.money(a.ages[b])}</bdi> : ''),
                  })),
                ]}
              />
            </>
          )
        }
      </QueryView>
      {editing && (
        <EditAccount account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {chosen && (
        <Account account={chosen} onClose={() => setOpenId(null)} onEdit={() => setEditing(chosen)} />
      )}
    </div>
  )
}

function EditAccount({ account, onClose }: { account: HouseAccount | null; onClose: () => void }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const [id] = useState(() => account?.id ?? newId())
  const [name, setName] = useState(account?.name ?? '')
  const [nameAr, setNameAr] = useState(account?.nameAr ?? '')
  const [trn, setTrn] = useState(account?.trn ?? '')
  const [address, setAddress] = useState(account?.address ?? '')
  const [contactName, setContactName] = useState(account?.contactName ?? '')
  const [phone, setPhone] = useState(account?.phone ?? '')
  const [email, setEmail] = useState(account?.email ?? '')
  const [limit, setLimit] = useState<Fils | null>(account?.limitFils ?? null)
  const [days, setDays] = useState(String(account?.termsDays ?? 30))
  const [blocked, setBlocked] = useState(account?.blocked ?? false)
  const save = useAction(ledgerApi.saveHouseAccount, { refreshes: REFRESH, onDone: onClose })
  const text = (v: string) => v.trim() || null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate({
      params: { id },
      body: {
        name,
        nameAr: text(nameAr),
        trn: text(trn),
        address: text(address),
        contactName: text(contactName),
        phone: text(phone),
        email: text(email),
        limitFils: limit,
        termsDays: Number(days) || 0,
        blocked,
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t(account ? 'accounts.edit' : 'accounts.add')}
      footer={
        <Button type="submit" form="house-account" busy={save.isPending} disabled={!name.trim()}>
          {t('common:save')}
        </Button>
      }
    >
      <form id="house-account" onSubmit={submit} className="grid gap-4">
        <TextField label={t('accounts.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('accounts.name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <MoneyField
          label={t('accounts.limit')}
          hint={t('accounts.limit_hint')}
          value={limit}
          onChange={setLimit}
        />
        <TextField
          label={t('accounts.terms')}
          type="number"
          min={0}
          max={365}
          dir="ltr"
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
        <TextField label={t('accounts.trn')} dir="ltr" value={trn} onChange={(e) => setTrn(e.target.value)} />
        <TextField
          label={t('accounts.address')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <TextField
          label={t('accounts.contact')}
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
        />
        <TextField
          label={t('accounts.phone')}
          dir="ltr"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <TextField
          label={t('accounts.email')}
          type="email"
          dir="ltr"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <CheckboxField label={t('accounts.block')} checked={blocked} onChange={setBlocked} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}

/** Everything done with one account: what is open, money received, older invoices, reminders and the statement. */
function Account({
  account,
  onClose,
  onEdit,
}: {
  account: HouseAccount
  onClose: () => void
  onEdit: () => void
}) {
  const { can } = useSession()
  const t = useT('ledger')
  const format = useFormat()
  const localName = useLocalName()
  const [step, setStep] = useState<'receive' | 'old' | null>(null)
  const statement = useApi(ledgerApi.accountStatement, { params: { id: account.id }, live: ['ledger'] })
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={localName(account)}
      description={t('accounts.owes', { amount: format.money(account.owedFils) })}
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <Button disabled={account.owedFils <= 0} onClick={() => setStep('receive')}>
            {t('accounts.receive')}
          </Button>
          {account.owedFils > 0 && can('payments.take') && (
            <PayLinkButton
              target={{ purpose: 'house_account', referenceId: account.id, amountFils: account.owedFils }}
            />
          )}
          <LinkButton variant="secondary" to={`/print/statement/${account.id}`}>
            {t('accounts.statement')}
          </LinkButton>
          <LinkButton variant="secondary" to={`/print/company-month/${account.id}`}>
            {t('people.month_report')}
          </LinkButton>
          <Button variant="quiet" onClick={() => setStep('old')}>
            {t('accounts.add_old')}
          </Button>
          <Button variant="quiet" onClick={onEdit}>
            {t('accounts.edit')}
          </Button>
        </div>
        {account.overdueFils > 0 && <Remind account={account} />}
        <QueryView query={statement}>
          {(data) =>
            data.open.length === 0 ? (
              <EmptyState title={t('accounts.nothing_open')} body={t('accounts.nothing_open_body')} />
            ) : (
              <Table
                caption={t('accounts.open_invoices')}
                rows={data.open}
                rowKey={(o) => o.chargeId}
                columns={[
                  {
                    key: 'number',
                    header: t('accounts.invoice'),
                    cell: (o) => <bdi>{o.invoiceNumber ?? `#${o.number}`}</bdi>,
                  },
                  { key: 'due', header: t('accounts.due'), cell: (o) => format.date(o.dueDate) },
                  {
                    key: 'open',
                    header: t('accounts.to_pay'),
                    align: 'end',
                    cell: (o) => <bdi>{format.money(o.openFils)}</bdi>,
                  },
                ]}
              />
            )
          }
        </QueryView>
        <AccountPeople accountId={account.id} />
      </div>
      {step === 'receive' && statement.data && (
        <Receive account={account} open={statement.data.open} onClose={() => setStep(null)} />
      )}
      {step === 'old' && <OldInvoice account={account} onClose={() => setStep(null)} />}
    </Dialog>
  )
}

/** A polite message in both languages, sent from the person's own mail or WhatsApp, and noted. */
function Remind({ account }: { account: HouseAccount }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const record = useAction(ledgerApi.recordReminder, {
    refreshes: REFRESH,
    onDone: () => toast('done', t('accounts.reminder_noted')),
  })
  const amount = format.money(account.overdueFils)
  const message = `${t('accounts.message_en', { amount })}\n\n${t('accounts.message_ar', { amount })}`
  const note = () =>
    record.mutate({ params: { id: account.id } }, { onError: (e) => toast('error', errorText(e)) })
  const number = account.phone?.replace(/\D/g, '')
  return (
    <div className="grid gap-2 rounded-card border border-line bg-warn-soft p-3">
      <p>
        {t('accounts.late_note', { amount })}{' '}
        {account.remindedAt && t('accounts.reminded', { date: format.date(account.remindedAt.slice(0, 10)) })}
      </p>
      <div className="flex flex-wrap gap-2">
        {number && (
          <a
            className="inline-flex h-11 items-center rounded-control border border-line bg-surface px-4 font-medium"
            href={`https://wa.me/${number}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
            onClick={note}
          >
            {t('accounts.remind_whatsapp')}
          </a>
        )}
        {account.email && (
          <a
            className="inline-flex h-11 items-center rounded-control border border-line bg-surface px-4 font-medium"
            href={`mailto:${account.email}?subject=${encodeURIComponent(t('accounts.mail_subject'))}&body=${encodeURIComponent(message)}`}
            onClick={note}
          >
            {t('accounts.remind_email')}
          </a>
        )}
        <Button
          variant="secondary"
          busy={record.isPending}
          onClick={() =>
            // Noted only when the text really is on the clipboard.
            navigator.clipboard.writeText(message).then(note, () => toast('error', t('accounts.copy_failed')))
          }
        >
          {t('accounts.remind_copy')}
        </Button>
      </div>
    </div>
  )
}

function Receive({
  account,
  open,
  onClose,
}: {
  account: HouseAccount
  open: OpenItem[]
  onClose: () => void
}) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [date, setDate] = useState(todayDate)
  const [method, setMethod] = useState<'bank' | 'cash' | 'cheque'>('bank')
  const [amount, setAmount] = useState<Fils | null>(account.owedFils)
  const [reference, setReference] = useState('')
  const [chequeDate, setChequeDate] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  // With several companies the money goes to one of them, and only its invoices are offered.
  const [entityId, setEntityId] = useState('')
  const theirs = useApi(ledgerApi.accountStatement, {
    params: { id: account.id },
    query: entityId ? { entityId } : {},
    keepPrevious: true,
  })
  const companies = theirs.data?.companies ?? []
  const split = companies.length > 0
  const invoices = split ? (theirs.data?.open ?? []) : open
  const owed = split ? (theirs.data?.account.owedFils ?? 0) : account.owedFils
  const save = useAction(ledgerApi.receiveFromAccount, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('accounts.received'))
      onClose()
    },
  })
  const chosen = invoices.filter((o) => picked.includes(o.chargeId))
  const chosenFils = chosen.reduce((s, o) => s + o.openFils, 0)
  const pick = (id: string, on: boolean) => {
    const next = on ? [...picked, id] : picked.filter((p) => p !== id)
    setPicked(next)
    const sum = invoices.filter((o) => next.includes(o.chargeId)).reduce((s, o) => s + o.openFils, 0)
    setAmount((next.length ? sum : owed) as Fils)
  }
  const cheque = method === 'cheque'
  const ready = date && amount && amount > 0 && (!cheque || (reference.trim() && chequeDate))
  const submit = () => {
    // Money for the invoices ticked, filled from the oldest of them when it is less than they ask.
    let left = amount ?? 0
    const allocations = chosen.flatMap((o) => {
      const fils = Math.min(left, o.openFils)
      left -= fils
      return fils > 0 ? [{ chargeId: o.chargeId, amountFils: fils }] : []
    })
    save.mutate({
      params: { id: account.id },
      body: {
        date,
        method,
        amountFils: amount ?? 0,
        reference: reference.trim() || null,
        chequeDate: cheque ? chequeDate : null,
        ...(chosen.length ? { allocations } : {}),
        ...(entityId ? { entityId } : {}),
      },
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('accounts.receive')}
      footer={
        <Button busy={save.isPending} disabled={!ready} onClick={submit}>
          {t('accounts.record_receipt', { amount: format.money(amount ?? 0) })}
        </Button>
      }
    >
      <div className="grid gap-4">
        {split && (
          <SelectField
            label={t('accounts.paid_to')}
            value={entityId || (companies[0]?.id ?? '')}
            onChange={(e) => {
              setEntityId(e.target.value)
              setPicked([])
              setAmount(null)
            }}
            options={companies.map((c) => ({ value: c.id, label: c.name }))}
          />
        )}
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t('accounts.which')}</legend>
          {invoices.map((o) => (
            <CheckboxField
              key={o.chargeId}
              label={`${o.invoiceNumber ?? `#${o.number}`} · ${format.date(o.date)} · ${format.money(o.openFils)}`}
              checked={picked.includes(o.chargeId)}
              onChange={(on) => pick(o.chargeId, on)}
            />
          ))}
          <p className="text-sm text-ink-soft">
            {picked.length
              ? t('accounts.picked', { amount: format.money(chosenFils) })
              : t('accounts.oldest_first')}
          </p>
        </fieldset>
        <MoneyField label={t('amount')} value={amount} onChange={setAmount} />
        <SelectField
          label={t('accounts.how')}
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
          options={(['bank', 'cash', 'cheque'] as const).map((v) => ({
            value: v,
            label: t(`pay.method_${v}`),
          }))}
        />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField
          label={t(cheque ? 'pay.cheque_number' : 'pay.reference')}
          dir="ltr"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {cheque && (
          <TextField
            label={t('pay.cheque_date')}
            type="date"
            value={chequeDate}
            onChange={(e) => setChequeDate(e.target.value)}
          />
        )}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function OldInvoice({ account, onClose }: { account: HouseAccount; onClose: () => void }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(todayDate)
  const [amount, setAmount] = useState<Fils | null>(null)
  const save = useAction(ledgerApi.addOpeningCharge, { refreshes: REFRESH, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('accounts.add_old')}
      description={t('accounts.add_old_body')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!number.trim() || !amount || !date}
          onClick={() =>
            save.mutate({ params: { id: account.id }, body: { number, date, amountFils: amount ?? 0 } })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('accounts.invoice')}
          dir="ltr"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <TextField label={t('date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <MoneyField label={t('accounts.to_pay')} value={amount} onChange={setAmount} />
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
