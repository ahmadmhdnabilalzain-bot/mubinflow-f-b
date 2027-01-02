import { CardScheme, channelsApi, type FeeCheckReport, type FeeRule, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { DecimalField } from '@/features/payments/foreign.tsx'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  LinkButton,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Every dirham from the payment companies and delivery apps, against what was agreed and what was sold. */
export default function FeeCheckPage() {
  const t = useT('payments')
  const { can } = useSession()
  const rules = useApi(paymentsApi.feeRules)
  const check = useApi(paymentsApi.feeCheck, { live: ['payments'] })
  return (
    <>
      <PageHeader title={t('nav.fee_check')} intro={t('fee.intro')} />
      <div className="grid gap-5">
        <QueryView query={check}>
          {(report) => (
            <>
              <QueryView query={rules}>
                {(list) => <Rules rules={list} providers={report.providers} />}
              </QueryView>
              <Payouts report={report} />
              <Late report={report} />
            </>
          )}
        </QueryView>
        {can('channels.money') && <Apps />}
      </div>
    </>
  )
}

const empty = {
  method: 'card' as const,
  provider: '',
  scheme: null,
  area: null,
  rateBp: 0,
  fixedFils: 0,
  payoutDays: 2,
}

function Rules({ rules, providers }: { rules: FeeRule[]; providers: string[] }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const [form, setForm] = useState<Omit<FeeRule, 'id'>>(empty)
  const refreshes = [paymentsApi.feeRules, paymentsApi.feeCheck]
  const save = useAction(paymentsApi.saveFeeRule, { refreshes, onDone: () => setForm(empty) })
  const remove = useAction(paymentsApi.removeFeeRule, { refreshes })
  const failed = { onError: (e: Error) => toast('error', errorText(e)) }
  const named = (rule: FeeRule) =>
    [
      t(`method.${rule.method}`),
      rule.provider || t('fee.every_company'),
      rule.scheme ? t(`fee.scheme.${rule.scheme}`) : t('fee.every_card'),
      rule.area ? t(`fee.area.${rule.area}`) : null,
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <Card title={t('fee.rules')}>
      {rules.length === 0 && <p className="mb-3 text-ink-soft">{t('fee.no_rules')}</p>}
      <ul className="mb-4 grid gap-2">
        {rules.map((rule) => (
          <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {named(rule)}:{' '}
              <bdi>
                {t('fee.terms', {
                  rate: format.number(rule.rateBp / 100),
                  fixed: format.money(rule.fixedFils),
                  days: rule.payoutDays,
                })}
              </bdi>
            </span>
            <Button
              variant="quiet"
              aria-label={t('fee.remove', { what: named(rule) })}
              onClick={() => remove.mutate({ params: { id: rule.id } }, failed)}
            >
              {t('settings.remove')}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="grid gap-3 sm:grid-cols-3"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate({ params: { id: newId() }, body: form }, failed)
        }}
      >
        <SelectField
          label={t('list.how')}
          value={form.method}
          onChange={(e) => setForm({ ...form, method: e.target.value as FeeRule['method'] })}
          options={[
            { value: 'card', label: t('method.card') },
            { value: 'online', label: t('method.online') },
          ]}
        />
        <SelectField
          label={t('payout.provider')}
          value={form.provider}
          onChange={(e) => setForm({ ...form, provider: e.target.value })}
          placeholder={t('fee.every_company')}
          options={providers.map((name) => ({ value: name, label: name }))}
        />
        <SelectField
          label={t('fee.card')}
          value={form.scheme ?? ''}
          onChange={(e) => setForm({ ...form, scheme: (e.target.value || null) as FeeRule['scheme'] })}
          placeholder={t('fee.every_card')}
          options={CardScheme.options.map((value) => ({ value, label: t(`fee.scheme.${value}`) }))}
        />
        <SelectField
          label={t('fee.where')}
          value={form.area ?? ''}
          onChange={(e) => setForm({ ...form, area: (e.target.value || null) as FeeRule['area'] })}
          placeholder={t('fee.area.any')}
          options={[
            { value: 'domestic', label: t('fee.area.domestic') },
            { value: 'international', label: t('fee.area.international') },
          ]}
        />
        <DecimalField
          label={t('fee.rate')}
          places={2}
          value={form.rateBp}
          onChange={(rate) => setForm({ ...form, rateBp: rate ?? 0 })}
        />
        <MoneyField
          label={t('fee.fixed')}
          value={form.fixedFils}
          onChange={(value) => setForm({ ...form, fixedFils: value ?? 0 })}
        />
        <TextField
          label={t('fee.days')}
          type="number"
          min={0}
          max={60}
          value={String(form.payoutDays)}
          onChange={(e) => setForm({ ...form, payoutDays: Number(e.target.value) })}
        />
        <Button type="submit" className="self-end justify-self-start" busy={save.isPending}>
          {t('fee.add')}
        </Button>
      </form>
    </Card>
  )
}

function Payouts({ report }: { report: FeeCheckReport }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const claim = useAction(paymentsApi.saveFeeClaim, { refreshes: [paymentsApi.feeCheck] })
  const over = report.payouts.filter((p) => p.overFils > 0)
  const unknown = report.payouts.filter((p) => p.notCovered > 0).length
  return (
    <Card title={t('fee.over_title')}>
      {unknown > 0 && (
        <p className="mb-3 rounded-control bg-warn-soft p-2 text-warn">
          {t('fee.unknown', { payouts: unknown })}
        </p>
      )}
      {over.length === 0 ? (
        <p className="text-ink-soft">{t('fee.nothing_over')}</p>
      ) : (
        <Table
          caption={t('fee.over_title')}
          rows={over}
          rowKey={(p) => p.id}
          columns={[
            { key: 'date', header: t('payout.date'), cell: (p) => format.date(p.date) },
            { key: 'provider', header: t('payout.provider'), cell: (p) => p.provider },
            { key: 'over', header: t('fee.over'), align: 'end', cell: (p) => format.money(p.overFils) },
            {
              key: 'state',
              header: t('fee.outcome'),
              cell: (p) => (
                <SelectField
                  label={t('fee.outcome_of', { date: format.date(p.date) })}
                  hideLabel
                  value={p.state ?? ''}
                  placeholder={t('fee.state.open')}
                  onChange={(e) =>
                    claim.mutate(
                      {
                        params: { id: p.id },
                        body: { state: e.target.value as NonNullable<typeof p.state> },
                      },
                      { onError: (error) => toast('error', errorText(error)) },
                    )
                  }
                  options={(['claimed', 'recovered', 'accepted'] as const).map((value) => ({
                    value,
                    label: t(`fee.state.${value}`),
                  }))}
                />
              ),
            },
            {
              key: 'letter',
              header: t('fee.letter'),
              cell: (p) => (
                <LinkButton to={`/print/fee-claim/${p.id}`} variant="secondary">
                  {t('fee.write')}
                </LinkButton>
              ),
            },
          ]}
        />
      )}
    </Card>
  )
}

function Late({ report }: { report: FeeCheckReport }) {
  const t = useT('payments')
  const format = useFormat()
  const total = report.late.reduce((sum, row) => sum + row.amountFils, 0)
  return (
    <Card title={t('fee.late_title')}>
      {report.late.length === 0 ? (
        <EmptyState title={t('fee.nothing_late')} body={t('fee.nothing_late_hint')} />
      ) : (
        <>
          <p className="mb-3">{t('fee.late_total', { amount: format.money(total) })}</p>
          <div className="mb-3 flex gap-2">
            <LinkButton to="/print/fee-claim/late">{t('fee.write')}</LinkButton>
            <ExportButton
              fileName="late-payouts"
              rows={report.late}
              columns={[
                { header: t('payout.date'), value: (p) => p.businessDay },
                { header: t('fee.due'), value: (p) => p.dueOn },
                { header: t('payout.provider'), value: (p) => p.provider },
                { header: t('fee.reference'), value: (p) => p.reference ?? p.invoiceNumber ?? '' },
                { header: t('fee.amount'), kind: 'money', value: (p) => p.amountFils },
              ]}
            />
          </div>
          <Table
            caption={t('fee.late_title')}
            rows={report.late.slice(0, 50)}
            rowKey={(p) => p.id}
            columns={[
              { key: 'day', header: t('payout.date'), cell: (p) => format.date(p.businessDay) },
              { key: 'due', header: t('fee.due'), cell: (p) => format.date(p.dueOn) },
              {
                key: 'how',
                header: t('list.how'),
                cell: (p) => [t(`method.${p.method}`), p.provider].filter(Boolean).join(' · '),
              },
              { key: 'sum', header: t('fee.amount'), align: 'end', cell: (p) => format.money(p.amountFils) },
            ]}
          />
        </>
      )}
    </Card>
  )
}

/** The delivery apps' statements are compared with our orders where they are read. Here: what to claim. */
function Apps() {
  const t = useT('payments')
  const format = useFormat()
  const statements = useApi(channelsApi.statements)
  return (
    <Card title={t('fee.apps_title')}>
      <QueryView query={statements}>
        {(list) => {
          const claims = list.filter((s) => s.claimFils > 0)
          return claims.length === 0 ? (
            <p className="text-ink-soft">{t('fee.nothing_apps')}</p>
          ) : (
            <ul className="grid gap-2">
              {claims.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {s.appName} · {format.date(s.paidOn)} · {format.money(s.claimFils)}
                  </span>
                  <LinkButton to={`/print/app-claim/${s.id}`} variant="secondary">
                    {t('fee.write')}
                  </LinkButton>
                </li>
              ))}
            </ul>
          )
        }}
      </QueryView>
    </Card>
  )
}
