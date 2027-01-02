import { type FreeSupplyReport, taxApi } from '@mubinflow/contracts'
import { type Fils, localDate } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ExportButton,
  MoneyField,
  QueryView,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** What was given away for nothing, and whether it has passed the point where VAT is due on it. */
export function FreeGoods({ entityId }: { entityId?: string | undefined }) {
  const t = useT('tax')
  const query = useApi(taxApi.freeSupplies, { query: entityId ? { entityId } : {}, live: ['tax'] })
  return (
    <Card title={t('free.title')}>
      <p className="mb-3 text-sm text-ink-soft">{t('free.why')}</p>
      <QueryView query={query}>{(data) => <Report data={data} entityId={entityId} />}</QueryView>
    </Card>
  )
}

function Report({ data, entityId }: { data: FreeSupplyReport; entityId: string | undefined }) {
  const t = useT('tax')
  const format = useFormat()
  const { can } = useSession()
  const columns = [
    {
      header: t('invoices.date'),
      value: (e: FreeSupplyReport['entries'][number]) => e.date,
      kind: 'date' as const,
    },
    { header: t('free.recipient'), value: (e: FreeSupplyReport['entries'][number]) => e.recipient },
    { header: t('free.what'), value: (e: FreeSupplyReport['entries'][number]) => e.description },
    {
      header: t('free.value'),
      value: (e: FreeSupplyReport['entries'][number]) => e.valueFils,
      kind: 'money' as const,
    },
  ]
  return (
    <div className="grid gap-4">
      <p role="status">
        {t('free.total', { total: format.money(data.totalFils), vat: format.money(data.vatFils) })}
      </p>
      {data.overTaxLimit && (
        <p role="alert" className="rounded-card border border-line bg-warn-soft p-3">
          {t('free.over', { limit: format.money(data.perYearVatFils) })}
        </p>
      )}
      {data.recipients.some((r) => r.over) && (
        <ul className="grid gap-1">
          {data.recipients
            .filter((r) => r.over)
            .map((r) => (
              <li key={r.name} className="flex flex-wrap items-center gap-2">
                <span>{r.name}</span>
                <bdi className="num">{format.money(r.valueFils)}</bdi>
                <Badge tone="warn">{t('free.above', { limit: format.money(data.perRecipientFils) })}</Badge>
              </li>
            ))}
        </ul>
      )}
      {can('tax.file_returns') && <Add entityId={entityId} />}
      {data.entries.length === 0 ? (
        <p className="text-ink-soft">{t('free.empty')}</p>
      ) : (
        <>
          <div>
            <ExportButton fileName={t('free.title')} rows={data.entries} columns={columns} />
          </div>
          <Table
            caption={t('free.title')}
            rows={data.entries}
            rowKey={(e) => e.id}
            columns={[
              { key: 'date', header: t('invoices.date'), cell: (e) => format.date(e.date) },
              { key: 'recipient', header: t('free.recipient'), cell: (e) => e.recipient ?? '—' },
              { key: 'what', header: t('free.what'), cell: (e) => e.description },
              {
                key: 'value',
                header: t('free.value'),
                align: 'end',
                cell: (e) => format.amount(e.valueFils),
              },
            ]}
          />
        </>
      )}
    </div>
  )
}

function Add({ entityId }: { entityId: string | undefined }) {
  const t = useT('tax')
  const errorText = useErrorText('tax')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [recipient, setRecipient] = useState('')
  const [what, setWhat] = useState('')
  const [value, setValue] = useState<Fils | null>(null)
  const add = useAction(taxApi.addFreeSupply, {
    refreshes: [taxApi.freeSupplies],
    onDone: () => {
      setRecipient('')
      setWhat('')
      setValue(null)
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    add.mutate({
      body: {
        date,
        recipient: recipient.trim() || null,
        description: what,
        valueFils: value ?? 0,
        entityId: entityId ?? null,
      },
    })
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-no-print>
      <TextField
        label={t('invoices.date')}
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <TextField
        label={t('free.recipient_hint')}
        value={recipient}
        onChange={(e) => setRecipient(e.target.value)}
      />
      <TextField label={t('free.what')} value={what} onChange={(e) => setWhat(e.target.value)} />
      <MoneyField label={t('free.value')} value={value} onChange={setValue} />
      <div className="sm:col-span-2">
        <Button type="submit" busy={add.isPending} disabled={!what.trim() || !value}>
          {t('free.add')}
        </Button>
        {add.error && (
          <p role="alert" className="text-danger">
            {errorText(add.error)}
          </p>
        )}
      </div>
    </form>
  )
}
