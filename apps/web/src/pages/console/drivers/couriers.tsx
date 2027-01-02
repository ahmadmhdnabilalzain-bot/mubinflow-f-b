import {
  type CourierAccount,
  type CourierInvoiceResult,
  type CourierRule,
  channelsApi,
} from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { ConnectorFields } from '@/features/connectors/connector-fields'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  CheckboxField,
  Dialog,
  EmptyState,
  ExportButton,
  ImportDialog,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** The companies that can be called, what their deliveries earned, and checking their invoices. */
export function Couriers() {
  const t = useT('channels')
  const { can } = useSession()
  const couriers = useApi(channelsApi.couriers)
  const [editing, setEditing] = useState<CourierAccount | 'new' | null>(null)
  const rule = useApi(channelsApi.courierRule)
  const saveRule = useAction(channelsApi.saveCourierRule, { refreshes: [channelsApi.courierRule] })
  const add = can('channels.manage') && (
    <Button size="lg" onClick={() => setEditing('new')}>
      {t('courier.add')}
    </Button>
  )
  return (
    <div className="grid gap-4">
      <QueryView query={couriers}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('courier.none')} body={t('courier.none_hint')} action={add} />
          ) : (
            <>
              <div>{add}</div>
              <div className="grid gap-3 md:grid-cols-2">
                {list.map((courier) => (
                  <CourierCard key={courier.id} courier={courier} onEdit={() => setEditing(courier)} />
                ))}
              </div>
            </>
          )
        }
      </QueryView>
      {can('channels.manage') && (couriers.data?.length ?? 0) > 1 && (
        <SelectField
          className="max-w-sm"
          label={t('courier.rule')}
          value={rule.data?.rule ?? 'cheapest'}
          onChange={(e) => saveRule.mutate({ body: { rule: e.target.value as CourierRule } })}
          options={(['cheapest', 'fastest', 'preferred'] as const).map((v) => ({
            value: v,
            label: t(`courier.rule.${v}`),
          }))}
        />
      )}
      {can('channels.money') && <Costs />}
      {editing && (
        <CourierDialog courier={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

function CourierCard({ courier, onEdit }: { courier: CourierAccount; onEdit: () => void }) {
  const t = useT('channels')
  const format = useFormat()
  const { can } = useSession()
  const errorText = useErrorText('channels')
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<CourierInvoiceResult | null>(null)
  const [number, setNumber] = useState('')
  const check = useAction(channelsApi.checkCourierInvoice, { refreshes: [channelsApi.courierCosts] })
  return (
    <Card>
      <div className="grid gap-2">
        <h2 className="text-lg font-semibold">{courier.name}</h2>
        <p className="text-sm text-ink-soft">
          {courier.provider === 'practice'
            ? t(courier.usable ? 'courier.practice' : 'courier.practice_off')
            : t(courier.usable ? 'courier.connected' : 'courier.not_here')}
          {courier.auto && ` · ${t('courier.auto_on')}`}
          {!courier.active && ` · ${t('courier.stopped')}`}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          {can('channels.manage') && (
            <Button variant="secondary" onClick={onEdit}>
              {t('courier.change')}
            </Button>
          )}
          {can('channels.money') && (
            <>
              <TextField
                label={t('courier.invoice_number')}
                dir="ltr"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
              <Button variant="secondary" disabled={!number.trim()} onClick={() => setChecking(true)}>
                {t('courier.check_invoice')}
              </Button>
            </>
          )}
        </div>
        {result && (
          <div role="status" className="grid gap-1">
            <p className="font-semibold">{t('courier.matched', { count: result.matched })}</p>
            {result.differences.map((d) => (
              <p key={`${d.reference}:${d.problem}`} className="text-sm text-warn">
                <bdi dir="ltr">{d.reference}</bdi> · {t(`courier.problem.${d.problem}`)} ·{' '}
                {format.money(d.billedFils)}
                {d.expectedFils !== null && ` / ${format.money(d.expectedFils)}`}
              </p>
            ))}
          </div>
        )}
      </div>
      {checking && (
        <ImportDialog
          title={`${t('courier.check_invoice')} · ${courier.name}`}
          hint={t('courier.invoice_hint')}
          fields={[
            {
              key: 'reference',
              label: t('courier.reference'),
              required: true,
              guesses: ['reference', 'booking', 'job id', 'order id', 'tracking number'],
            },
            {
              key: 'amount',
              label: t('courier.amount'),
              required: true,
              guesses: ['amount', 'fee', 'total', 'charge'],
            },
          ]}
          onClose={() => setChecking(false)}
          onImport={async (rows) => {
            try {
              setResult(
                await check.mutateAsync({
                  params: { id: courier.id },
                  body: {
                    invoiceId: newId(),
                    number: number.trim(),
                    lines: rows
                      .filter((r) => r.reference && r.amount)
                      .map((r) => ({ reference: r.reference ?? '', amount: r.amount ?? '' })),
                  },
                }),
              )
              setNumber('')
            } catch (error) {
              throw new Error(errorText(error))
            }
          }}
        />
      )}
    </Card>
  )
}

function CourierDialog({ courier, onClose }: { courier: CourierAccount | null; onClose: () => void }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const { lang } = useI18n()
  const companies = useApi(channelsApi.courierCompanies)
  const [id] = useState(() => courier?.id ?? newId())
  const [provider, setProvider] = useState(courier?.provider ?? 'quiqup')
  const [fields, setFields] = useState(courier?.values ?? {})
  const company = companies.data?.find((c) => c.id === provider)
  const [name, setName] = useState(courier?.name ?? '')
  const [auto, setAuto] = useState(courier?.auto ?? false)
  const [active, setActive] = useState(courier?.active ?? true)
  const [areas, setAreas] = useState(courier?.areas.join(', ') ?? '')
  const [minutes, setMinutes] = useState(courier?.etaMinutes ? String(courier.etaMinutes) : '')
  const [priority, setPriority] = useState(String(courier?.priority ?? 1))
  const save = useAction(channelsApi.saveCourier, { refreshes: [channelsApi.couriers], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t(courier ? 'courier.change' : 'courier.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!name.trim() || Boolean(company?.partnerOnly)}
          onClick={() =>
            save.mutate(
              {
                params: { id },
                body: {
                  name: name.trim(),
                  provider,
                  fields,
                  auto,
                  active,
                  areas: areas
                    .split(/[,،]/)
                    .map((a) => a.trim())
                    .filter((a) => a.length > 1),
                  etaMinutes: minutes ? Number(minutes) : null,
                  priority: Number(priority) || 1,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('courier.through')}
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value)
            setFields(e.target.value === courier?.provider ? courier.values : {})
          }}
          options={[
            ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name[lang] })),
            { value: 'practice', label: t('courier.practice_company') },
          ]}
        />
        <TextField label={t('courier.name')} value={name} onChange={(e) => setName(e.target.value)} />
        {company?.partnerOnly ? (
          <p className="text-sm text-ink-soft">{company.note?.[lang]}</p>
        ) : (
          company && (
            <ConnectorFields
              company={company}
              values={fields}
              saved={provider === courier?.provider ? courier.saved : []}
              onChange={setFields}
            />
          )
        )}
        <TextField
          label={t('courier.areas')}
          hint={t('courier.areas_hint')}
          value={areas}
          onChange={(e) => setAreas(e.target.value)}
        />
        <TextField
          label={t('courier.minutes')}
          type="number"
          min={5}
          max={240}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
        <TextField
          label={t('courier.priority')}
          type="number"
          min={1}
          max={99}
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        />
        <CheckboxField label={t('courier.auto')} checked={auto} onChange={setAuto} />
        <CheckboxField label={t('courier.active')} checked={active} onChange={setActive} />
      </div>
    </Dialog>
  )
}

function Costs() {
  const t = useT('channels')
  const format = useFormat()
  const today = localDate(new Date())
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`)
  const [to, setTo] = useState(today)
  const costs = useApi(channelsApi.courierCosts, { query: { from, to }, live: ['channels'] })
  return (
    <section className="grid gap-3" aria-labelledby="courier-costs">
      <h2 id="courier-costs" className="text-lg font-semibold">
        {t('courier.costs')}
      </h2>
      <div className="flex flex-wrap items-end gap-2">
        <TextField
          label={t('courier.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField label={t('courier.to')} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <QueryView query={costs}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('courier.no_costs')} />
          ) : (
            <>
              <div className="flex gap-2">
                <ExportButton
                  fileName={t('courier.costs')}
                  rows={rows}
                  columns={[
                    { header: t('courier.order'), value: (r) => r.orderNumber },
                    { header: t('courier.company'), value: (r) => r.courierName },
                    { header: t('courier.reference'), value: (r) => r.reference },
                    { header: t('courier.sales'), kind: 'money', value: (r) => r.salesFils },
                    { header: t('courier.food'), kind: 'money', value: (r) => r.foodFils },
                    { header: t('courier.rider'), kind: 'money', value: (r) => r.courierFils },
                    { header: t('courier.profit'), kind: 'money', value: (r) => r.profitFils },
                    { header: t('courier.invoice_number'), value: (r) => r.invoiceNumber ?? '' },
                  ]}
                />
                <PrintButton />
              </div>
              <Table
                caption={t('courier.costs')}
                rows={rows}
                rowKey={(r) => r.reference}
                columns={[
                  { key: 'order', header: t('courier.order'), cell: (r) => `#${r.orderNumber}` },
                  { key: 'company', header: t('courier.company'), cell: (r) => r.courierName },
                  { key: 'rider', header: t('courier.rider'), cell: (r) => format.money(r.courierFils) },
                  {
                    key: 'profit',
                    header: t('courier.profit'),
                    cell: (r) =>
                      `${format.money(r.profitFils)}${r.costIncomplete ? ` · ${t('courier.incomplete')}` : ''}`,
                  },
                  {
                    key: 'invoice',
                    header: t('courier.invoice_number'),
                    cell: (r) => r.invoiceNumber ?? t('courier.not_billed'),
                  },
                ]}
              />
            </>
          )
        }
      </QueryView>
    </section>
  )
}
