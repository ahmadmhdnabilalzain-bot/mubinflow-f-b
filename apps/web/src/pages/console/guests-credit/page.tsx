import { guestsApi, type ValueAccount } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ItemChoice } from '@/features/guests/item-choice'
import { GuestSearch } from '@/features/guests/parts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

const KINDS = ['gift_card', 'pass', 'store_credit'] as const

export default function CreditPage() {
  const t = useT('guests')
  const format = useFormat()
  const list = useApi(guestsApi.listValue, { live: ['guests'] })
  const [dialog, setDialog] = useState<'issue' | 'check' | null>(null)
  const left = (a: ValueAccount) =>
    a.kind === 'pass' ? t('credit.uses_left', { count: a.balance }) : format.money(a.balance)
  const issue = (
    <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setDialog('issue')}>
      {t('credit.issue')}
    </Button>
  )
  return (
    <>
      <PageHeader
        title={t('credit.title')}
        intro={t('credit.intro')}
        actions={
          <>
            {issue}
            <Button variant="secondary" onClick={() => setDialog('check')}>
              {t('credit.check')}
            </Button>
            <ExportButton
              fileName={t('credit.title')}
              rows={list.data ?? []}
              columns={[
                { header: t('credit.kind'), value: (a) => t(`credit.kind.${a.kind}`) },
                { header: t('credit.ends'), value: (a) => a.codeEnd, width: 10 },
                { header: t('credit.guest'), value: (a) => a.guestName },
                { header: t('credit.label'), value: (a) => a.label },
                { header: t('credit.owed'), kind: 'money', value: (a) => a.owedFils },
                { header: t('credit.expires'), kind: 'date', value: (a) => a.expiresOn },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={list}>
        {(accounts) =>
          accounts.length === 0 ? (
            <EmptyState title={t('credit.none')} body={t('credit.none_body')} action={issue} />
          ) : (
            <Table
              caption={t('credit.title')}
              rows={accounts}
              rowKey={(a) => a.id}
              columns={[
                {
                  key: 'kind',
                  header: t('credit.kind'),
                  cell: (a) => (
                    <>
                      {t(`credit.kind.${a.kind}`)}
                      <span className="block text-sm text-ink-soft">
                        <bdi dir="ltr">…{a.codeEnd}</bdi> {a.label}
                      </span>
                    </>
                  ),
                },
                {
                  key: 'guest',
                  header: t('credit.guest'),
                  optional: true,
                  cell: (a) =>
                    a.guestId ? (
                      <Link to={`/guests/${a.guestId}`} className="underline">
                        {a.guestName}
                      </Link>
                    ) : (
                      '—'
                    ),
                },
                { key: 'balance', header: t('credit.balance'), align: 'end', cell: left },
                {
                  key: 'owed',
                  header: t('credit.owed'),
                  align: 'end',
                  optional: true,
                  cell: (a) => format.money(a.owedFils),
                },
                {
                  key: 'expires',
                  header: t('credit.expires'),
                  optional: true,
                  cell: (a) => (a.expiresOn ? format.date(a.expiresOn) : '—'),
                },
              ]}
            />
          )
        }
      </QueryView>
      {dialog === 'issue' && <Issue onClose={() => setDialog(null)} />}
      {dialog === 'check' && <Check onClose={() => setDialog(null)} />}
    </>
  )
}

function Issue({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [kind, setKind] = useState<(typeof KINDS)[number]>('gift_card')
  const [fils, setFils] = useState<number | null>(null)
  const [uses, setUses] = useState('10')
  const [paid, setPaid] = useState<number | null>(null)
  const [items, setItems] = useState<string[]>([])
  const [guest, setGuest] = useState<{ id: string; name: string } | null>(null)
  const [label, setLabel] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const issue = useAction(guestsApi.issueValue, { refreshes: [guestsApi.listValue] })
  const amount = kind === 'pass' ? Number(uses) : (fils ?? 0)
  if (issue.data) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('credit.show_code')}
        description={t('credit.once')}
        footer={<Button onClick={onClose}>{t('credit.done')}</Button>}
      >
        <p className="text-center text-3xl font-semibold tracking-wider num" data-testid="code">
          <bdi dir="ltr">{issue.data.code}</bdi>
        </p>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={t('credit.issue')}
      description={t('credit.payment_note')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={issue.isPending}
            disabled={amount < 1}
            onClick={() =>
              issue.mutate({
                body: {
                  kind,
                  amount,
                  paidFils: kind === 'pass' ? paid : null,
                  menuItemIds: kind === 'pass' ? items : [],
                  guestId: guest?.id ?? null,
                  label: label || null,
                  expiresOn: expiresOn || null,
                },
              })
            }
          >
            {t('credit.issue')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('credit.kind')}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          options={KINDS.map((k) => ({ value: k, label: t(`credit.kind.${k}`) }))}
        />
        {kind === 'pass' ? (
          <>
            <TextField
              label={t('credit.uses')}
              inputMode="numeric"
              dir="ltr"
              value={uses}
              onChange={(e) => setUses(e.target.value.replace(/\D/g, ''))}
            />
            <MoneyField label={t('credit.paid')} value={paid} onChange={setPaid} />
            <ItemChoice label={t('credit.items')} value={items} onChange={setItems} />
          </>
        ) : (
          <MoneyField label={t('credit.amount')} value={fils} onChange={setFils} />
        )}
        {guest ? (
          <p>
            <span className="font-medium">{guest.name}</span>{' '}
            <Button variant="quiet" size="sm" onClick={() => setGuest(null)}>
              {t('common:delete')}
            </Button>
          </p>
        ) : (
          <GuestSearch label={t('credit.guest_search')} onPick={setGuest} />
        )}
        <TextField
          label={t('credit.label')}
          hint={t('credit.label_hint')}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField
          label={t('credit.expires')}
          type="date"
          value={expiresOn}
          onChange={(e) => setExpiresOn(e.target.value)}
        />
        {issue.error && (
          <p className="text-danger" role="alert">
            {errorText(issue.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Check({ onClose }: { onClose: () => void }) {
  const t = useT('guests')
  const format = useFormat()
  const errorText = useErrorText('guests')
  const [code, setCode] = useState('')
  const check = useAction(guestsApi.checkValue)
  const found = check.data
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('credit.check')}
      footer={
        <Button
          busy={check.isPending}
          disabled={code.trim().length < 4}
          onClick={() => check.mutate({ body: { code } })}
        >
          {t('credit.check')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('credit.code')}
          dir="ltr"
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        {found && (
          <p role="status" className="flex flex-wrap items-center gap-2 text-lg font-semibold">
            {t(`credit.kind.${found.kind}`)}:{' '}
            {found.kind === 'pass'
              ? t('credit.uses_left', { count: found.balance })
              : format.money(found.balance)}
            {found.expired && <Badge tone="warn">{t('credit.expired')}</Badge>}
          </p>
        )}
        {check.error && (
          <p className="text-danger" role="alert">
            {errorText(check.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
