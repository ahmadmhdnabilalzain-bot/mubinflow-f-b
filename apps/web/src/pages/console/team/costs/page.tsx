import { peopleApi, STAFF_COST_KINDS, type StaffCostPrices, type StaffCosts } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useMonthName } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  Table,
  useErrorText,
} from '@/shared/ui'

type Item = StaffCosts['people'][number]['items'][number]

const total = (items: Item[], gratuity: boolean) =>
  items
    .filter((i) => (i.kind === 'end_of_service') === gratuity)
    .reduce((sum, i) => sum + (i.amountFils ?? 0), 0)

export default function StaffCostsPage() {
  const t = useT('people')
  const costs = useApi(peopleApi.staffCosts, { live: ['people'] })
  return <QueryView query={costs}>{(data) => <Costs data={data} title={t('costs.title')} />}</QueryView>
}

function Costs({ data, title }: { data: StaffCosts; title: string }) {
  const t = useT('people')
  const format = useFormat()
  const localName = useLocalName()
  const monthName = useMonthName()
  const { can } = useSession()
  const all = data.people.flatMap((p) => p.items)
  const unpriced = [...new Set(all.filter((i) => i.amountFils === null).map((i) => i.kind))]
  const months = data.months.map((month) => ({
    month,
    items: all.filter((i) => i.month === month),
  }))
  const describe = (items: Item[]) =>
    items
      .filter((i) => i.kind !== 'end_of_service')
      .map((i) =>
        [
          t(`costs.price.${i.kind}`),
          i.overdue ? t('costs.overdue') : format.date(i.date),
          i.amountFils === null ? t('costs.noPrice') : format.money(i.amountFils),
        ].join(' · '),
      )
  return (
    <>
      <PageHeader
        title={title}
        intro={t('costs.intro')}
        actions={
          <>
            <ExportButton
              fileName="staff-costs"
              columns={[
                { header: t('costs.person'), value: (r) => r.name },
                { header: t('costs.month'), value: (r) => r.month },
                { header: t('costs.papers'), value: (r) => r.what },
                { header: t('payroll.amount'), value: (r) => r.amount },
              ]}
              rows={data.people.flatMap((p) =>
                p.items.map((i) => ({
                  name: localName(p.staff),
                  month: i.month,
                  what: i.kind === 'end_of_service' ? t('costs.gratuity') : t(`costs.price.${i.kind}`),
                  amount: i.amountFils === null ? '' : i.amountFils / 100,
                })),
              )}
            />
            <PrintButton />
          </>
        }
      />
      {data.people.length === 0 ? (
        <EmptyState title={t('costs.empty')} />
      ) : (
        <div className="grid grid-cols-1 gap-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <p className="text-sm text-ink-soft">{t('costs.toPay')}</p>
              <p className="num text-2xl font-semibold" data-testid="costs-to-pay">
                {format.money(total(all, false))}
              </p>
            </Card>
            <Card>
              <p className="text-sm text-ink-soft">{t('costs.setAside')}</p>
              <p className="num text-2xl font-semibold">{format.money(total(all, true))}</p>
            </Card>
          </div>
          {unpriced.length > 0 && (
            <p role="status">
              {t('costs.unpriced', { list: unpriced.map((k) => t(`costs.price.${k}`)).join(', ') })}
            </p>
          )}
          {data.noPay.length > 0 && (
            <p role="status">{t('costs.noPay', { names: data.noPay.map(localName).join(', ') })}</p>
          )}
          <Card title={t('costs.byMonth')}>
            <Table
              caption={t('costs.byMonth')}
              rows={months}
              rowKey={(m) => m.month}
              columns={[
                { key: 'month', header: t('costs.month'), cell: (m) => monthName(m.month) },
                {
                  key: 'papers',
                  header: t('costs.papers'),
                  align: 'end',
                  cell: (m) => format.amount(total(m.items, false)),
                },
                {
                  key: 'gratuity',
                  header: t('costs.gratuity'),
                  align: 'end',
                  cell: (m) => format.amount(total(m.items, true)),
                },
              ]}
            />
          </Card>
          <Card title={t('costs.byPerson')}>
            <ul className="grid gap-3">
              {data.people.map((p) => (
                <li key={p.staff.id} className="border-line border-t pt-3" data-testid="cost-person">
                  <h3 className="font-semibold">
                    {localName(p.staff)} · {t(`job.${p.staff.job}`)}
                  </h3>
                  {describe(p.items).length === 0 ? (
                    <p className="text-ink-soft">{t('costs.nothing')}</p>
                  ) : (
                    <ul>
                      {describe(p.items).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                  {!data.noPay.some((n) => n.id === p.staff.id) && (
                    <p className="text-sm text-ink-soft">
                      {t('costs.gratuity')}: {format.money(total(p.items, true))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {can('people.manage_pay') && <Prices initial={data.prices} />}
    </>
  )
}

function Prices({ initial }: { initial: StaffCostPrices }) {
  const t = useT('people')
  const errorText = useErrorText('people')
  const [prices, setPrices] = useState(initial)
  const save = useAction(peopleApi.saveStaffCostPrices, { refreshes: [peopleApi.staffCosts] })
  return (
    <div className="mt-5 print:hidden">
      <Card title={t('costs.prices')}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate({ body: prices })
          }}
        >
          <p className="text-sm text-ink-soft">{t('costs.pricesHint')}</p>
          {save.error && (
            <p role="alert" className="text-danger">
              {errorText(save.error)}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STAFF_COST_KINDS.map((kind) => (
              <MoneyField
                key={kind}
                label={t(`costs.price.${kind}`)}
                value={prices[kind]}
                onChange={(value) => setPrices({ ...prices, [kind]: value })}
              />
            ))}
          </div>
          <Button type="submit" className="justify-self-start" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </form>
      </Card>
    </div>
  )
}
