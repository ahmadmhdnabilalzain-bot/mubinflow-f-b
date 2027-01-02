import { peopleApi } from '@mubinflow/contracts'
import { HandoverText } from '@/features/people/handover'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Card, EmptyState, LinkButton, PageHeader, QueryView } from '@/shared/ui'

export default function HandoverPage() {
  const t = useT('people')
  const book = useApi(peopleApi.handoverBook, { live: ['people.handover'] })
  return (
    <>
      <PageHeader title={t('handover.title')} intro={t('handover.intro')} />
      <QueryView query={book}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              title={t('handover.empty')}
              body={t('handover.emptyBody')}
              action={<LinkButton to="/my">{t('handover.toMine')}</LinkButton>}
            />
          ) : (
            <ul className="grid max-w-2xl gap-3">
              {items.map((item) => (
                <li key={item.id} data-testid="handover">
                  <Card>
                    <HandoverText item={item} />
                  </Card>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}
