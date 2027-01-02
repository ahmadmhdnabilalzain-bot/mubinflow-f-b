import { PARTNER_MONEY, type Partner, PartnerInput, type Partners, partnersApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Statement } from '@/features/ledger/partner-statement'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  Dialog,
  EmptyState,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

const dubaiDay = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)
/** "25" or "33.33" to basis points. */
const toBp = (percent: string) => Math.round(Number(percent || '0') * 100)
const changes = [partnersApi.list, partnersApi.statement]

export default function PartnersPage() {
  const t = useT('ledger')
  const format = useFormat()
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const query = useApi(partnersApi.list, { live: ['ledger'] })
  const add = (
    <Button size="lg" icon={<Plus className="size-5" aria-hidden />} onClick={() => setAdding(true)}>
      {t('partners.add')}
    </Button>
  )
  return (
    <>
      <PageHeader title={t('partners.title')} intro={t('partners.intro')} actions={add} />
      <QueryView query={query}>
        {(data) => {
          if (data.partners.length === 0) {
            return <EmptyState title={t('partners.empty')} body={t('partners.empty_body')} action={add} />
          }
          const open = data.partners.find((p) => p.id === openId)
          return (
            <div className="grid gap-6">
              <p className="print:hidden">
                {t('partners.shared', { share: format.percent(data.sharedBp) })}
                {data.unassignedOutFils !== 0 && (
                  <span className="block text-warn">
                    {t('partners.unassigned', { amount: format.money(data.unassignedOutFils) })}
                  </span>
                )}
              </p>
              <div className="print:hidden">
                <Table
                  caption={t('partners.title')}
                  rows={data.partners}
                  rowKey={(p) => p.id}
                  onOpen={(p) => setOpenId(p.id)}
                  openLabel={(p) => p.name}
                  columns={[
                    { key: 'name', header: t('partners.name'), cell: (p) => <bdi>{p.name}</bdi> },
                    {
                      key: 'share',
                      header: t('partners.share'),
                      align: 'end',
                      cell: (p) => format.percent(p.shareBp),
                    },
                    {
                      key: 'owed',
                      header: t('partners.still_owed'),
                      align: 'end',
                      cell: (p) => format.money(p.balanceFils),
                    },
                  ]}
                />
              </div>
              {open && <PartnerPanel key={open.id} partner={open} users={data.users} />}
            </div>
          )
        }}
      </QueryView>
      {adding && <AddDialog users={query.data?.users ?? []} onClose={() => setAdding(false)} />}
    </>
  )
}

function PartnerPanel({ partner, users }: { partner: Partner; users: Partners['users'] }) {
  const t = useT('ledger')
  const errorText = useErrorText('ledger')
  const [month, setMonth] = useState('')
  const [dialog, setDialog] = useState<'pay' | 'share' | 'edit' | null>(null)
  const query = useApi(partnersApi.statement, {
    params: { id: partner.id },
    query: month ? { month } : {},
    keepPrevious: true,
    live: ['ledger'],
  })
  const cancel = useAction(partnersApi.cancelPayment, { refreshes: changes })
  return (
    <div className="grid gap-4 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-end gap-2 print:hidden">
        <TextField
          type="month"
          className="max-w-60"
          label={t('partners.month')}
          value={month || (query.data?.month ?? '')}
          onChange={(e) => setMonth(e.target.value)}
        />
        <Button onClick={() => setDialog('pay')}>{t('partners.pay')}</Button>
        <Button variant="secondary" onClick={() => setDialog('share')}>
          {t('partners.new_share')}
        </Button>
        <Button variant="secondary" onClick={() => setDialog('edit')}>
          {t('partners.edit')}
        </Button>
      </div>
      {cancel.error && (
        <p role="alert" className="text-danger">
          {errorText(cancel.error)}
        </p>
      )}
      <QueryView query={query}>
        {(statement) => (
          <Statement
            statement={statement}
            paymentAction={(p) => (
              <Button
                variant="quiet"
                size="sm"
                className="print:hidden"
                busy={cancel.isPending && cancel.variables?.params?.id === p.id}
                onClick={() => cancel.mutate({ params: { id: p.id } })}
              >
                {t('partners.take_back')}
              </Button>
            )}
          />
        )}
      </QueryView>
      {dialog === 'pay' && <PayDialog partner={partner} onClose={() => setDialog(null)} />}
      {dialog === 'share' && <ShareDialog partner={partner} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <EditDialog partner={partner} users={users} onClose={() => setDialog(null)} />}
    </div>
  )
}

function Problem({ error }: { error: unknown }) {
  const errorText = useErrorText('ledger')
  return error ? (
    <p role="alert" className="text-danger">
      {errorText(error)}
    </p>
  ) : null
}

function userOptions(users: Partners['users']) {
  return users.map((u) => ({ value: u.id, label: u.name }))
}

function AddDialog({ users, onClose }: { users: Partners['users']; onClose: () => void }) {
  const t = useT('ledger')
  const [percent, setPercent] = useState('')
  const form = useZodForm(PartnerInput, 'ledger', {
    name: '',
    userId: null,
    fromMonth: `${dubaiDay().slice(0, 4)}-01`,
    shareBp: 0,
  })
  const save = useAction(partnersApi.add, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('partners.add')}
      footer={
        <Button type="submit" form="partner" busy={save.isPending}>
          {t('partners.save')}
        </Button>
      }
    >
      <form id="partner" className="grid gap-3" onSubmit={form.handleSubmit((body) => save.mutate({ body }))}>
        <TextField
          label={t('partners.name')}
          error={form.formState.errors.name?.message}
          {...form.register('name')}
        />
        <TextField
          label={t('partners.percent')}
          inputMode="decimal"
          error={form.formState.errors.shareBp?.message}
          value={percent}
          onChange={(e) => {
            setPercent(e.target.value.replace(',', '.'))
            form.setValue('shareBp', toBp(e.target.value.replace(',', '.')))
          }}
        />
        <TextField type="month" label={t('partners.since')} {...form.register('fromMonth')} />
        <SelectField
          label={t('partners.login')}
          hint={t('partners.login_hint')}
          placeholder={t('partners.no_login')}
          options={userOptions(users)}
          {...form.register('userId', { setValueAs: (v) => v || null })}
        />
        <Problem error={save.error} />
      </form>
    </Dialog>
  )
}

function PayDialog({ partner, onClose }: { partner: Partner; onClose: () => void }) {
  const t = useT('ledger')
  const [date, setDate] = useState(dubaiDay)
  const [kind, setKind] = useState<'paid_out' | 'put_in'>('paid_out')
  const [amount, setAmount] = useState<number | null>(null)
  const [money, setMoney] = useState<(typeof PARTNER_MONEY)[number]>('bank')
  const [note, setNote] = useState('')
  const save = useAction(partnersApi.pay, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('partners.pay')}
      description={partner.name}
      footer={
        <Button
          busy={save.isPending}
          disabled={!amount}
          onClick={() =>
            save.mutate({
              params: { id: partner.id },
              body: { date, kind, amountFils: amount ?? 0, money, note },
            })
          }
        >
          {t('partners.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('partners.what')}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          options={(['paid_out', 'put_in'] as const).map((k) => ({
            value: k,
            label: t(`partners.kind.${k}`),
          }))}
        />
        <MoneyField label={t('partners.amount')} value={amount} onChange={setAmount} />
        <SelectField
          label={t('partners.money_label')}
          value={money}
          onChange={(e) => setMoney(e.target.value as typeof money)}
          options={PARTNER_MONEY.map((m) => ({ value: m, label: t(`partners.money.${m}`) }))}
        />
        <TextField
          type="date"
          label={t('partners.date')}
          value={date}
          max={dubaiDay()}
          onChange={(e) => setDate(e.target.value)}
        />
        <TextField label={t('partners.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <Problem error={save.error} />
      </div>
    </Dialog>
  )
}

function ShareDialog({ partner, onClose }: { partner: Partner; onClose: () => void }) {
  const t = useT('ledger')
  const [percent, setPercent] = useState(String(partner.shareBp / 100))
  const [month, setMonth] = useState(() => dubaiDay().slice(0, 7))
  const save = useAction(partnersApi.share, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('partners.new_share')}
      description={partner.name}
      footer={
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate({ params: { id: partner.id }, body: { fromMonth: month, shareBp: toBp(percent) } })
          }
        >
          {t('partners.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('partners.percent')}
          inputMode="decimal"
          value={percent}
          onChange={(e) => setPercent(e.target.value.replace(',', '.'))}
        />
        <TextField
          type="month"
          label={t('partners.from_month')}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
        <Problem error={save.error} />
      </div>
    </Dialog>
  )
}

function EditDialog({
  partner,
  users,
  onClose,
}: {
  partner: Partner
  users: Partners['users']
  onClose: () => void
}) {
  const t = useT('ledger')
  const [name, setName] = useState(partner.name)
  const [userId, setUserId] = useState(partner.userId ?? '')
  const [ended, setEnded] = useState(partner.endedMonth ?? '')
  const save = useAction(partnersApi.change, { refreshes: changes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('partners.edit')}
      description={partner.name}
      footer={
        <Button
          busy={save.isPending}
          disabled={!name.trim()}
          onClick={() =>
            save.mutate({
              params: { id: partner.id },
              body: { name, userId: userId || null, endedMonth: ended || null },
            })
          }
        >
          {t('partners.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('partners.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <SelectField
          label={t('partners.login')}
          hint={t('partners.login_hint')}
          placeholder={t('partners.no_login')}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          options={userOptions(users)}
        />
        <TextField
          type="month"
          label={t('partners.ended')}
          value={ended}
          onChange={(e) => setEnded(e.target.value)}
        />
        <Problem error={save.error} />
      </div>
    </Dialog>
  )
}
