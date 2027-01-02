import {
  ADDON_CODES,
  type AddonCode,
  type BillingPeriod,
  INCLUDED,
  PLAN_CODES,
  type PlanCode,
  type Subscription,
  subscriptionApi,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAccount } from '@/entities/account'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  QueryView,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [subscriptionApi.subscription, subscriptionApi.accountState]

export function Plan() {
  const query = useApi(subscriptionApi.subscription, { live: ['operator'] })
  return <QueryView query={query}>{(data) => <PlanOf data={data} />}</QueryView>
}

function PlanOf({ data }: { data: Subscription }) {
  const t = useT('operator')
  const format = useFormat()
  const account = useAccount()
  const [changing, setChanging] = useState(false)
  const total = data.price.reduce((s, p) => s + p.fils, 0)
  const { support } = data
  return (
    <div className="grid gap-6">
      <Card
        title={data.plan ? t(`plan.${data.plan}`) : t(`subscription.status_${data.status ?? 'none'}`)}
        actions={
          data.status && (
            <Button onClick={() => setChanging(true)}>
              {data.plan ? t('subscription.change_plan') : t('subscription.choose_plan')}
            </Button>
          )
        }
      >
        <div className="grid gap-2">
          {account && account.level !== 'full' && (
            <p className="font-medium text-danger">{t(`level.${account.level}_body`)}</p>
          )}
          {data.status === 'trial' && data.trialEndsOn && (
            <p>{t('subscription.trial_until', { date: format.date(data.trialEndsOn) })}</p>
          )}
          {data.plan && (
            <>
              <p className="text-2xl font-semibold num">
                {format.money(total)}{' '}
                <span className="text-base font-normal text-ink-soft">
                  {t(
                    data.period === 'year' ? 'subscription.per_branch_year' : 'subscription.per_branch_month',
                  )}
                </span>
              </p>
              {data.addons.length > 0 && <p>{data.addons.map((a) => t(`plan.${a}`)).join('، ')}</p>}
              <p className="text-sm text-ink-soft">{t('subscription.before_vat')}</p>
            </>
          )}
          {data.status === null && <p>{t('subscription.not_billed')}</p>}
        </div>
      </Card>

      {data.status === 'active' && <Pause data={data} />}

      <Card
        title={support.name ? t('subscription.help_from', { name: support.name }) : t('subscription.help')}
      >
        {support.phone || support.email ? (
          <div className="grid gap-1">
            {support.phone && (
              <p>
                <a
                  className="font-medium text-brand underline underline-offset-4"
                  href={`tel:${support.phone}`}
                >
                  <bdi dir="ltr">{support.phone}</bdi>
                </a>
              </p>
            )}
            {support.email && (
              <p>
                <a
                  className="font-medium text-brand underline underline-offset-4"
                  href={`mailto:${support.email}`}
                >
                  {support.email}
                </a>
              </p>
            )}
            {support.hours && <p className="text-ink-soft">{support.hours}</p>}
          </div>
        ) : (
          <p className="text-ink-soft">{t('subscription.no_contact')}</p>
        )}
        {support.urgentHours !== null && (
          <p className="mt-2">{t('subscription.urgent_within', { hours: support.urgentHours })}</p>
        )}
        {support.normalHours !== null && (
          <p>{t('subscription.normal_within', { hours: support.normalHours })}</p>
        )}
        <p className="mt-3">
          <a className="font-medium text-brand underline underline-offset-4" href="/status">
            {t('status.title')}
          </a>
        </p>
      </Card>
      {changing && <ChoosePlan data={data} onClose={() => setChanging(false)} />}
    </div>
  )
}

function ChoosePlan({ data, onClose }: { data: Subscription; onClose: () => void }) {
  const t = useT('operator')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const [plan, setPlan] = useState<PlanCode>(data.plan ?? 'restaurant')
  const [addons, setAddons] = useState<AddonCode[]>(data.addons)
  const [period, setPeriod] = useState<BillingPeriod>(data.period)
  const save = useAction(subscriptionApi.choosePlan, {
    refreshes: REFRESH,
    onDone: () => {
      toast('done', t('subscription.plan_saved'))
      onClose()
    },
  })
  const priceOf = (code: string) => {
    const found = data.plans.find((p) => p.code === code)
    return (period === 'year' ? found?.yearlyFils : found?.monthlyFils) ?? 0
  }
  const inPlan = (addon: AddonCode) => INCLUDED[addon].every((f) => INCLUDED[plan].includes(f))
  const chosen = addons.filter((a) => !inPlan(a))
  const total = [plan, ...chosen].reduce((s, code) => s + priceOf(code), 0)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('subscription.choose_plan')}
      size="lg"
      footer={
        <Button busy={save.isPending} onClick={() => save.mutate({ body: { plan, addons: chosen, period } })}>
          {t('subscription.take_plan', { price: format.money(total) })}
        </Button>
      }
    >
      <div className="grid gap-5">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t('subscription.period')}</legend>
          {(['month', 'year'] as const).map((p) => (
            <Button
              key={p}
              aria-pressed={period === p}
              variant={period === p ? 'primary' : 'secondary'}
              onClick={() => setPeriod(p)}
            >
              {t(`subscription.pay_${p}`)}
            </Button>
          ))}
        </fieldset>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="sr-only">{t('subscription.choose_plan')}</legend>
          {PLAN_CODES.map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={plan === code}
              onClick={() => setPlan(code)}
              className={cx(
                'grid content-start gap-2 rounded-card border p-4 text-start',
                plan === code ? 'border-brand bg-brand-soft/50' : 'border-line hover:bg-sunken',
              )}
            >
              <span className="font-semibold">{t(`plan.${code}`)}</span>
              <span className="text-lg font-semibold num">{format.money(priceOf(code))}</span>
              <span className="text-sm text-ink-soft">{t(`plan.${code}_body`)}</span>
            </button>
          ))}
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t('subscription.addons')}</legend>
          {ADDON_CODES.map((code) =>
            inPlan(code) ? (
              <p key={code}>
                {t(`plan.${code}`)} <Badge tone="good">{t('subscription.included')}</Badge>
              </p>
            ) : (
              <CheckboxField
                key={code}
                label={`${t(`plan.${code}`)} · ${format.money(priceOf(code))}`}
                checked={addons.includes(code)}
                onChange={(on) => setAddons(on ? [...addons, code] : addons.filter((a) => a !== code))}
              />
            ),
          )}
        </fieldset>
        <p className="text-sm text-ink-soft">{t('subscription.plan_note')}</p>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function Pause({ data }: { data: Subscription }) {
  const t = useT('operator')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const tomorrow = addDays(new Date().toISOString().slice(0, 10), 1)
  const [from, setFrom] = useState(tomorrow)
  const [until, setUntil] = useState(addDays(tomorrow, 29))
  const [ending, setEnding] = useState(false)
  const done = () => toast('done', t('subscription.saved'))
  const pause = useAction(subscriptionApi.pauseSubscription, { refreshes: REFRESH, onDone: done })
  const resume = useAction(subscriptionApi.resumeSubscription, {
    refreshes: REFRESH,
    onDone: () => {
      setEnding(false)
      done()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    pause.mutate({ body: { from, until } })
  }
  return (
    <Card title={t('pause.title')}>
      {data.pausedFrom && data.pausedUntil ? (
        <div className="grid justify-items-start gap-3">
          <p>
            {t('pause.planned', { from: format.date(data.pausedFrom), until: format.date(data.pausedUntil) })}
          </p>
          <Button onClick={() => setEnding(true)}>{t('pause.end')}</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4">
          <p className="text-ink-soft">
            {t('pause.body', { percent: data.pausePercent, days: data.pauseDaysLeft })}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t('pause.from')}
              type="date"
              min={tomorrow}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <TextField
              label={t('pause.until')}
              type="date"
              min={from}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </div>
          {pause.error && (
            <p role="alert" className="text-danger">
              {errorText(pause.error)}
            </p>
          )}
          <Button type="submit" variant="secondary" busy={pause.isPending} className="justify-self-start">
            {t('pause.start')}
          </Button>
        </form>
      )}
      <ConfirmDialog
        open={ending}
        onClose={() => setEnding(false)}
        onConfirm={() => resume.mutate({})}
        title={t('pause.end')}
        body={t('pause.end_body')}
        action={t('pause.end')}
        busy={resume.isPending}
      />
    </Card>
  )
}
