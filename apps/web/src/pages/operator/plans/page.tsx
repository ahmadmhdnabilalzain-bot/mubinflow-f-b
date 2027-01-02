import { customersApi, INCLUDED, type PlanPrice } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useOperator } from '@/entities/operator'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, MoneyField, PageHeader, QueryView, useErrorText, useToast } from '@/shared/ui'

export default function PlansPage() {
  const t = useT('operator')
  const query = useApi(customersApi.operatorPlans)
  return (
    <>
      <PageHeader title={t('nav.plans')} intro={t('plans.intro')} />
      <QueryView query={query}>
        {(plans) => (
          <div className="grid gap-4 md:grid-cols-2">
            {plans.map((p) => (
              <Price key={p.code} plan={p} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  )
}

function Price({ plan }: { plan: PlanPrice }) {
  const t = useT('operator')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const { can } = useOperator()
  const [monthly, setMonthly] = useState<Fils | null>(plan.monthlyFils)
  const [yearly, setYearly] = useState<Fils | null>(plan.yearlyFils)
  const save = useAction(customersApi.savePlanPrice, {
    refreshes: [customersApi.operatorPlans],
    onDone: () => toast('done', t('subscription.saved')),
  })
  const code = plan.code as keyof typeof INCLUDED
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (monthly !== null && yearly !== null) {
      save.mutate({ params: { code: plan.code }, body: { monthlyFils: monthly, yearlyFils: yearly } })
    }
  }
  return (
    <Card title={t(`plan.${plan.code}`)}>
      <p className="mb-3 text-sm text-ink-soft">{INCLUDED[code].map((f) => t(`feature.${f}`)).join('، ')}</p>
      {can('plans') ? (
        <form onSubmit={submit} className="grid gap-3">
          <MoneyField label={t('plans.monthly')} value={monthly} onChange={setMonthly} />
          <MoneyField label={t('plans.yearly')} value={yearly} onChange={setYearly} />
          <Button type="submit" variant="secondary" busy={save.isPending} className="justify-self-start">
            {t('plans.save')}
          </Button>
          {save.error && (
            <p role="alert" className="text-danger">
              {errorText(save.error)}
            </p>
          )}
        </form>
      ) : (
        <p className="num">
          {format.money(plan.monthlyFils)} · {format.money(plan.yearlyFils)}
        </p>
      )}
    </Card>
  )
}
