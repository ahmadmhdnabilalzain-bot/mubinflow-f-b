import { catalogApi, stockApi, type UseToday } from '@mubinflow/contracts'
import { localDate, newId } from '@mubinflow/core'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, EmptyState, PageHeader, PrintButton, QueryView, useErrorText } from '@/shared/ui'

type Dish = UseToday[number]['dishes'][number]

/** What is running out of time, the dishes that use it, and one tap to offer one today. */
export default function CookTodayPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const list = useApi(stockApi.useToday, { live: ['stock'] })
  return (
    <>
      <PageHeader title={t('today.title')} intro={t('today.intro')} actions={<PrintButton />} />
      <QueryView query={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('today.empty')} body={t('today.empty_body')} />
          ) : (
            <div className="grid gap-4">
              {rows.map((row) => (
                <Card key={row.ingredientId} title={name(row)}>
                  <div className="grid gap-3">
                    <p className="text-ink-soft">
                      {t('today.spoils', {
                        qty: format.qty(row.qty, row.baseUnit),
                        date: format.date(row.expiresOn),
                        value: format.money(row.valueFils),
                      })}
                    </p>
                    {row.dishes.length === 0 ? (
                      <p>{t('today.no_dishes')}</p>
                    ) : (
                      <ul className="grid gap-3">
                        {row.dishes.map((dish) => (
                          <li key={dish.menuItemId} aria-label={name(dish)} className="grid gap-1">
                            <Offer dish={dish} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>
    </>
  )
}

function Offer({ dish }: { dish: Dish }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('stock')
  const { branch, can } = useSession()
  const [id] = useState(newId)
  const publish = useAction(catalogApi.savePriceRule, { refreshes: [] })
  const lower = dish.specialFils < dish.priceFils
  const offer = () => {
    const today = localDate(new Date())
    publish.mutate({
      params: { id },
      body: {
        name: t('today.rule', { item: dish.name }).slice(0, 80),
        itemIds: [dish.menuItemId],
        sectionIds: [],
        itemTypes: [],
        branchIds: [branch.id],
        channels: [],
        schedule: { days: [], startsOn: today, endsOn: today },
        kind: 'fixed',
        value: dish.specialFils,
        priority: 50,
      },
    })
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{name(dish)}</span>
        <span className="text-sm text-ink-soft">{t('today.portions', { count: dish.portions })}</span>
      </div>
      <p>
        {t(lower ? 'today.special' : 'today.as_usual', {
          price: format.money(dish.specialFils),
          usual: format.money(dish.priceFils),
          margin: format.money(dish.marginFils),
        })}
      </p>
      {publish.error && (
        <p role="alert" className="text-danger">
          {errorText(publish.error)}
        </p>
      )}
      {publish.isSuccess ? (
        <p role="status" className="font-medium">
          {t('today.published')}
        </p>
      ) : (
        lower &&
        can('catalog.manage_prices') && (
          <Button variant="secondary" className="justify-self-start" busy={publish.isPending} onClick={offer}>
            {t('today.publish')}
          </Button>
        )
      )}
    </>
  )
}
