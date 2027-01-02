import {
  ADDON_CODES,
  type AddonCode,
  type CustomerDetail,
  customersApi,
  PLAN_CODES,
  type PlanCode,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useOperator } from '@/entities/operator'
import { rememberBranch, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  Dialog,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function CustomerPage() {
  const { id = '' } = useParams()
  const query = useApi(customersApi.customer, { params: { id }, every: 30_000 })
  return <QueryView query={query}>{(c) => <Customer customer={c} />}</QueryView>
}

type Open = 'plan' | 'trial' | 'suspend' | null

function Customer({ customer: c }: { customer: CustomerDetail }) {
  const t = useT('operator')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const { can } = useOperator()
  const [open, setOpen] = useState<Open>(null)
  const refreshes = [customersApi.customer]
  const fail = (e: unknown) => toast('error', errorText(e))
  const unsuspend = useAction(customersApi.unsuspendCustomer, { refreshes })
  const bill = useAction(customersApi.billCustomer, {
    refreshes,
    onDone: ({ invoiceNumber }) =>
      toast(
        'done',
        invoiceNumber ? t('customer.billed', { number: invoiceNumber }) : t('customer.nothing_due'),
      ),
  })
  const enter = useAction(customersApi.enterAccount, {
    onDone: () => {
      if (c.venues[0]) rememberBranch(c.venues[0].id)
      window.location.assign('/')
    },
  })
  const s = c.subscription
  const params = { id: c.id }
  return (
    <div className="grid gap-6">
      <div>
        <Link to="/operator" className="text-brand underline underline-offset-4">
          {t('nav.customers')}
        </Link>
        <PageHeader
          title={c.name}
          intro={[c.legalName, c.ownerName, c.ownerEmail, c.ownerPhone].filter(Boolean).join(' · ')}
        />
      </div>
      {(c.closingOn || c.closedOn) && (
        <p className="font-medium" role="status">
          {c.closedOn
            ? t('customer.closed_on', { date: format.date(c.closedOn) })
            : t('customer.leaving_on', { date: format.date(c.closingOn ?? '') })}
        </p>
      )}
      {c.problems.length > 0 && (
        <Card title={t('customers.problems')}>
          <ul className="grid gap-2">
            {c.problems.map((p) => (
              <li key={`${p.code}${p.branchName}`} className="flex flex-wrap items-center gap-2">
                <Badge tone="warn">{t(`problem.${p.code}`)}</Badge>
                {p.branchName && <bdi>{p.branchName}</bdi>}
                <span className="text-ink-soft">{t(`problem.${p.code}_do`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={t('customers.plan')}>
        <div className="grid gap-3">
          <p className="text-lg font-semibold">
            {s.plan ? t(`plan.${s.plan}`) : t(`subscription.status_${s.status ?? 'none'}`)}
            {s.addons.length > 0 && ` + ${s.addons.map((a) => t(`plan.${a}`)).join('، ')}`}
          </p>
          {s.trialEndsOn && <p>{t('subscription.trial_until', { date: format.date(s.trialEndsOn) })}</p>}
          {s.pausedFrom && s.pausedUntil && (
            <p>
              {t('pause.planned', { from: format.date(s.pausedFrom), until: format.date(s.pausedUntil) })}
            </p>
          )}
          {s.suspendFrom && (
            <p className="text-danger">{t('warning.suspension', { date: format.date(s.suspendFrom) })}</p>
          )}
          {c.level !== 'full' && <p className="text-danger">{t(`level.${c.level}_body`)}</p>}
          {can('subscriptions') && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setOpen('plan')}>{t('customer.set_plan')}</Button>
              {s.status !== 'active' && (
                <Button variant="secondary" onClick={() => setOpen('trial')}>
                  {t('customer.set_trial')}
                </Button>
              )}
              {s.status !== null &&
                (s.suspendFrom ? (
                  <Button
                    variant="secondary"
                    busy={unsuspend.isPending}
                    onClick={() => unsuspend.mutate({ params })}
                  >
                    {t('customer.unsuspend')}
                  </Button>
                ) : (
                  <Button variant="quiet" onClick={() => setOpen('suspend')}>
                    {t('customer.suspend')}
                  </Button>
                ))}
            </div>
          )}
        </div>
      </Card>

      <Card title={t('customer.venues')}>
        <ul className="grid gap-4">
          {c.venues.map((v) => (
            <li key={v.id} className="grid gap-1 border-b border-line pb-4 last:border-0 last:pb-0">
              <p className="font-medium">
                <bdi>{v.name}</bdi>{' '}
                {v.status !== 'active' && <Badge>{t(`customer.branch_${v.status}`)}</Badge>}
              </p>
              <p className="text-sm text-ink-soft">
                {v.lastSaleAt
                  ? t('customer.last_sale', { date: format.dateTime(v.lastSaleAt) })
                  : t('customer.no_sales')}
              </p>
              {v.server ? (
                <div className="grid gap-1 text-sm">
                  <p>
                    {t('customer.server', { name: v.server.name, version: v.server.version ?? '?' })}
                    {' · '}
                    {v.server.lastSeenAt
                      ? t('customer.seen', { date: format.dateTime(v.server.lastSeenAt) })
                      : t('customer.never_seen')}
                  </p>
                  <p className={v.server.lastBackupOk === false ? 'text-danger' : undefined}>
                    {v.server.lastBackupAt
                      ? t(v.server.lastBackupOk ? 'customer.backup_ok' : 'customer.backup_failed', {
                          date: format.dateTime(v.server.lastBackupAt),
                        })
                      : t('customer.no_backup')}
                  </p>
                  {v.server.waitingChanges > 0 && (
                    <p>{t('customer.waiting', { count: v.server.waitingChanges })}</p>
                  )}
                  {v.server.lastError && (
                    <p className="text-danger" dir="ltr">
                      {v.server.lastError}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm">{t('customer.in_cloud')}</p>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card
        title={t('nav.invoices')}
        actions={
          can('billing') && (
            <Button
              variant="secondary"
              size="sm"
              busy={bill.isPending}
              onClick={() => bill.mutate({ params }, { onError: fail })}
            >
              {t('customer.bill_now')}
            </Button>
          )
        }
      >
        {c.charges.length === 0 ? (
          <p className="text-ink-soft">{t('invoice.none')}</p>
        ) : (
          <Table
            caption={t('nav.invoices')}
            rows={c.charges}
            rowKey={(x) => x.id}
            columns={[
              {
                key: 'number',
                header: t('invoice.number'),
                cell: (x) => (
                  <bdi dir="ltr" className="whitespace-nowrap">
                    {x.invoiceNumber}
                  </bdi>
                ),
              },
              {
                key: 'period',
                header: t('invoice.period'),
                optional: true,
                cell: (x) => format.date(x.periodStart),
              },
              {
                key: 'total',
                header: t('invoice.total'),
                align: 'end',
                cell: (x) => format.money(x.totalFils),
              },
              {
                key: 'state',
                header: t('invoice.state'),
                cell: (x) =>
                  x.cancelled
                    ? t('invoice.cancelled')
                    : x.paidOn
                      ? t('invoice.paid')
                      : t('invoice.due', { date: format.date(x.dueOn) }),
              },
            ]}
          />
        )}
      </Card>

      {can('support') && (
        <Card title={t('support.title')}>
          <div className="grid justify-items-start gap-3">
            <p>
              {c.supportUntil
                ? t('customer.support_open', { date: format.dateTime(c.supportUntil) })
                : t('customer.support_closed')}
            </p>
            {c.supportReason && (
              <p dir="auto" className="text-start text-ink-soft">
                {t('customer.support_reason', { reason: c.supportReason })}
              </p>
            )}
            <Button
              disabled={!c.supportUntil}
              busy={enter.isPending}
              onClick={() => enter.mutate({ params }, { onError: fail })}
            >
              {t('customer.enter')}
            </Button>
          </div>
        </Card>
      )}
      {can('subscriptions') && <OfflineLicence customer={c} />}

      <Card title={t('customer.history')}>
        {c.history.length === 0 ? (
          <p className="text-ink-soft">{t('customer.no_history')}</p>
        ) : (
          <ul className="grid gap-2">
            {c.history.map((h) => (
              <li key={`${h.at}${h.action}`} className="flex flex-wrap gap-x-3">
                <span className="text-ink-soft num">{format.dateTime(h.at)}</span>
                <bdi>{h.staffName}</bdi>
                <span>{t(`action.${h.action}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {open === 'plan' && <SetPlan customer={c} onClose={() => setOpen(null)} />}
      {open === 'trial' && <SetDate customer={c} kind="trial" onClose={() => setOpen(null)} />}
      {open === 'suspend' && <SetDate customer={c} kind="suspend" onClose={() => setOpen(null)} />}
    </div>
  )
}

function SetPlan({ customer: c, onClose }: { customer: CustomerDetail; onClose: () => void }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const [plan, setPlan] = useState<PlanCode>(c.subscription.plan ?? 'restaurant')
  const [addons, setAddons] = useState<AddonCode[]>(c.subscription.addons)
  const [period, setPeriod] = useState(c.subscription.period)
  const save = useAction(customersApi.setCustomerPlan, {
    refreshes: [customersApi.customer],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('customer.set_plan')}
      footer={
        <Button
          busy={save.isPending}
          onClick={() => save.mutate({ params: { id: c.id }, body: { plan, addons, period } })}
        >
          {t('customer.set_plan')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('customers.plan')}
          value={plan}
          onChange={(e) => setPlan(e.target.value as PlanCode)}
          options={PLAN_CODES.map((p) => ({ value: p, label: t(`plan.${p}`) }))}
        />
        <SelectField
          label={t('subscription.period')}
          value={period}
          onChange={(e) => setPeriod(e.target.value as 'month' | 'year')}
          options={(['month', 'year'] as const).map((p) => ({ value: p, label: t(`subscription.pay_${p}`) }))}
        />
        {ADDON_CODES.map((a) => (
          <CheckboxField
            key={a}
            label={t(`plan.${a}`)}
            checked={addons.includes(a)}
            onChange={(on) => setAddons(on ? [...addons, a] : addons.filter((x) => x !== a))}
          />
        ))}
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function SetDate({
  customer: c,
  kind,
  onClose,
}: {
  customer: CustomerDetail
  kind: 'trial' | 'suspend'
  onClose: () => void
}) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const today = new Date().toISOString().slice(0, 10)
  const [date, setDate] = useState(addDays(today, kind === 'trial' ? 30 : 15))
  const [reason, setReason] = useState('')
  const options = { refreshes: [customersApi.customer], onDone: onClose }
  const trial = useAction(customersApi.setCustomerTrial, options)
  const suspend = useAction(customersApi.suspendCustomer, options)
  const error = trial.error ?? suspend.error
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(kind === 'trial' ? 'customer.set_trial' : 'customer.suspend')}
      description={kind === 'suspend' ? t('customer.suspend_body') : undefined}
      footer={
        <Button
          variant={kind === 'suspend' ? 'danger' : 'primary'}
          busy={trial.isPending || suspend.isPending}
          disabled={kind === 'suspend' && reason.trim().length < 3}
          onClick={() =>
            kind === 'trial'
              ? trial.mutate({ params: { id: c.id }, body: { endsOn: date } })
              : suspend.mutate({ params: { id: c.id }, body: { from: date, reason } })
          }
        >
          {t(kind === 'trial' ? 'customer.set_trial' : 'customer.suspend')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t(kind === 'trial' ? 'customer.trial_last' : 'customer.stop_from')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {kind === 'suspend' && (
          <TextField
            label={t('customer.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {error && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** A licence file for a computer in a venue that never talks to this cloud. */
function OfflineLicence({ customer: c }: { customer: CustomerDetail }) {
  const t = useT('operator')
  const errorText = useErrorText('operator')
  const today = new Date().toISOString().slice(0, 10)
  const [installationId, setInstallationId] = useState(c.id)
  const [branchId, setBranchId] = useState(c.venues[0]?.id ?? '')
  const [validUntil, setValidUntil] = useState(addDays(today, 365))
  const write = useAction(customersApi.issueLicence, {
    onDone: (file) => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }))
      link.download = `mubinflow-licence-${validUntil}.json`
      link.click()
      URL.revokeObjectURL(link.href)
    },
  })
  return (
    <Card title={t('licence.offline_title')}>
      <div className="grid gap-3 sm:max-w-lg">
        <p className="text-ink-soft">{t('licence.offline_body')}</p>
        <TextField
          label={t('licence.installation')}
          value={installationId}
          dir="ltr"
          onChange={(e) => setInstallationId(e.target.value)}
        />
        <TextField
          label={t('licence.branch_id')}
          value={branchId}
          dir="ltr"
          onChange={(e) => setBranchId(e.target.value)}
        />
        <TextField
          label={t('licence.last_day')}
          type="date"
          value={validUntil}
          onChange={(e) => setValidUntil(e.target.value)}
        />
        <Button
          variant="secondary"
          className="justify-self-start"
          busy={write.isPending}
          disabled={!c.subscription.plan}
          onClick={() =>
            c.subscription.plan &&
            write.mutate({
              body: {
                installationId,
                branchId,
                validUntil,
                plan: c.subscription.plan,
                addons: c.subscription.addons,
              },
            })
          }
        >
          {t('licence.write')}
        </Button>
        {write.error && (
          <p role="alert" className="text-danger">
            {errorText(write.error)}
          </p>
        )}
      </div>
    </Card>
  )
}
