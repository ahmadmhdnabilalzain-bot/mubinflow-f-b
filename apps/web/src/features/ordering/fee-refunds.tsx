import { type FeeRefund, FeeRefundInput, guestOrderingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

const STATES = ['open', 'refunded', 'declined'] as const
const today = () => new Date(Date.now() + 240 * 60_000).toISOString().slice(0, 10)

/** Fees a guest says they were not shown: each has a day by which it goes back to them. */
export function FeeRefunds() {
  const t = useT('ordering')
  const format = useFormat()
  const claims = useApi(guestOrderingApi.feeRefunds, { live: ['ordering'] })
  const [editing, setEditing] = useState<FeeRefund | 'new' | null>(null)
  return (
    <Card
      title={t('fees.title')}
      actions={
        <div className="flex flex-wrap gap-2 print:hidden">
          <ExportButton
            fileName={t('fees.title')}
            rows={claims.data ?? []}
            columns={[
              { header: t('fees.order'), value: (c) => c.orderRef },
              { header: t('fees.guest'), value: (c) => c.guestName },
              { header: t('fees.what'), value: (c) => c.what },
              { header: t('fees.amount'), value: (c) => c.amountFils / 100 },
              { header: t('fees.asked'), value: (c) => format.date(c.askedOn) },
              { header: t('fees.due'), value: (c) => format.date(c.dueOn) },
              { header: t('fees.state'), value: (c) => t(`fees.state.${c.state}`) },
              { header: t('fees.outcome'), value: (c) => c.outcome },
            ]}
          />
          <PrintButton />
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>
            {t('fees.add')}
          </Button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">{t('fees.hint')}</p>
      <QueryView query={claims}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-ink-soft">{t('fees.empty')}</p>
          ) : (
            <ul className="grid gap-3">
              {rows.map((claim) => (
                <li key={claim.id} className="border-b border-line pb-3">
                  <button type="button" className="w-full text-start" onClick={() => setEditing(claim)}>
                    <strong>
                      {claim.orderRef} · {claim.guestName} · {format.money(claim.amountFils)}
                    </strong>{' '}
                    <Badge>{t(claim.overdue ? 'fees.overdue' : `fees.state.${claim.state}`)}</Badge>
                    <span className="block text-sm">{claim.what}</span>
                    <span className="block text-sm text-ink-soft">
                      {t('fees.due')}: {format.date(claim.dueOn)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
      {editing && (
        <RefundDialog claim={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </Card>
  )
}

function RefundDialog({ claim, onClose }: { claim: FeeRefund | null; onClose: () => void }) {
  const t = useT('ordering')
  const errorText = useErrorText('ordering')
  const [id] = useState(() => claim?.id ?? newId())
  const [form, setForm] = useState({
    orderRef: claim?.orderRef ?? '',
    guestName: claim?.guestName ?? '',
    contact: claim?.contact ?? null,
    what: claim?.what ?? '',
    amountFils: claim?.amountFils ?? 0,
    askedOn: claim?.askedOn ?? today(),
    state: claim?.state ?? ('open' as const),
    settledOn: claim?.settledOn ?? null,
    outcome: claim?.outcome ?? null,
  })
  const save = useAction(guestOrderingApi.saveFeeRefund, {
    refreshes: [guestOrderingApi.feeRefunds],
    onDone: onClose,
  })
  const text = (key: 'orderRef' | 'guestName' | 'what', label: string) => (
    <TextField
      label={label}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('fees.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!FeeRefundInput.safeParse(form).success}
          onClick={() => save.mutate({ params: { id }, body: form })}
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {text('orderRef', t('fees.order'))}
        {text('guestName', t('fees.guest'))}
        <TextField
          label={t('fees.contact')}
          value={form.contact ?? ''}
          onChange={(e) => setForm({ ...form, contact: e.target.value || null })}
        />
        {text('what', t('fees.what'))}
        <MoneyField
          label={t('fees.amount')}
          value={form.amountFils || null}
          onChange={(amountFils) => setForm({ ...form, amountFils: amountFils ?? 0 })}
        />
        <TextField
          label={t('fees.asked')}
          type="date"
          max={today()}
          value={form.askedOn}
          onChange={(e) => setForm({ ...form, askedOn: e.target.value || form.askedOn })}
        />
        <SelectField
          label={t('fees.state')}
          value={form.state}
          onChange={(e) => setForm({ ...form, state: e.target.value as FeeRefund['state'] })}
          options={STATES.map((value) => ({ value, label: t(`fees.state.${value}`) }))}
        />
        {form.state !== 'open' && (
          <>
            <TextField
              label={t('fees.settled')}
              type="date"
              max={today()}
              value={form.settledOn ?? ''}
              onChange={(e) => setForm({ ...form, settledOn: e.target.value || null })}
            />
            <TextField
              label={t('fees.outcome')}
              value={form.outcome ?? ''}
              onChange={(e) => setForm({ ...form, outcome: e.target.value || null })}
            />
          </>
        )}
      </div>
    </Dialog>
  )
}
