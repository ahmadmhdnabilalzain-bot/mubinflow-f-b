import { complianceApi, ledgerApi, type RenewalRow } from '@mubinflow/contracts'
import type { Fils } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, LinkButton, MoneyField, QueryView, useErrorText, useToast } from '@/shared/ui'

/** What runs out in the forecast weeks, with the cost of each typed where it is missing. */
export function Renewals() {
  const t = useT('ledger')
  const rows = useApi(ledgerApi.renewals, { live: ['compliance', 'people'] })
  return (
    <Card title={t('cash.renewals')}>
      <QueryView query={rows}>
        {(items) =>
          items.length === 0 ? (
            <p>{t('cash.renewals_none')}</p>
          ) : (
            <div className="grid gap-3">
              <p className="text-sm text-ink-soft">{t('cash.renewals_intro')}</p>
              <ul className="grid gap-3">
                {items.map((row) => (
                  <Row key={`${row.source}:${row.itemId ?? row.staffKind}:${row.date}`} row={row} />
                ))}
              </ul>
            </div>
          )
        }
      </QueryView>
    </Card>
  )
}

function Row({ row }: { row: RenewalRow }) {
  const t = useT('ledger')
  const format = useFormat()
  const localName = useLocalName()
  const { can } = useSession()
  const name = row.title
    ? [localName({ name: row.title.en, nameAr: row.title.ar }), row.holderName].filter(Boolean).join(' · ')
    : t('cash.renewal_staff', { name: t(`cash.renewal_kind.${row.staffKind}`), count: row.count })
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-2 border-line border-t pt-2"
      data-testid="renewal"
    >
      <div className="min-w-0">
        <span className="block font-medium">{name}</span>
        <span className="text-sm text-ink-soft">{format.date(row.date)}</span>
      </div>
      {row.source === 'licence' && row.itemId && can('compliance.manage') ? (
        <CostForm key={row.costFils ?? 'none'} itemId={row.itemId} name={name} initial={row.costFils} />
      ) : row.costFils === null ? (
        <span className="flex flex-wrap items-center gap-2">
          <span>{t('cash.renewal_missing')}</span>
          {row.source === 'staff' && can('people.view_pay') && (
            <LinkButton to="/team/costs" variant="secondary">
              {t('cash.renewal_prices')}
            </LinkButton>
          )}
        </span>
      ) : (
        <bdi className="num font-medium">{format.money(row.costFils)}</bdi>
      )}
    </li>
  )
}

function CostForm({ itemId, name, initial }: { itemId: string; name: string; initial: number | null }) {
  const t = useT('ledger')
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [cost, setCost] = useState<Fils | null>(initial)
  const save = useAction(complianceApi.saveRenewalCost, {
    refreshes: [ledgerApi.renewals, ledgerApi.cashForecast],
    onDone: () => toast('done', t('common:saved')),
  })
  return (
    <form
      className="flex items-end gap-2"
      data-no-print
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(
          { params: { id: itemId }, body: { costFils: cost } },
          { onError: (x) => toast('error', errorText(x)) },
        )
      }}
    >
      <MoneyField label={t('cash.renewal_cost', { name })} value={cost} onChange={setCost} />
      <Button type="submit" variant="secondary" busy={save.isPending} disabled={cost === initial}>
        {t('cash.renewal_save')}
      </Button>
    </form>
  )
}
