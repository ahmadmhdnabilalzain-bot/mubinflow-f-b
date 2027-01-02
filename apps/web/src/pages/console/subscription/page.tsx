import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { EmptyState, LinkButton, PageHeader, Tabs } from '@/shared/ui'
import { DataAndLeaving, LicenceCard } from './data.tsx'
import { Invoices } from './invoices.tsx'
import { Plan } from './plan.tsx'
import { SupportAccessPanel } from './support.tsx'

export default function SubscriptionPage() {
  const t = useT('operator')
  const { can } = useSession()
  const venue = useVenueLink()
  const [tab, setTab] = useState('plan')
  const owner = can('operator.manage_subscription')
  if (venue) {
    // The account lives in the cloud; a venue's own server only knows its licence.
    return (
      <>
        <PageHeader title={t('subscription.title')} />
        <div className="grid gap-6">
          <EmptyState
            title={t('subscription.in_cloud')}
            action={
              venue.cloudUrl && (
                <LinkButton to={`${venue.cloudUrl}/settings/subscription`}>
                  {t('subscription.open_cloud')}
                </LinkButton>
              )
            }
          />
          {owner && <LicenceCard />}
        </div>
      </>
    )
  }
  return (
    <>
      <PageHeader title={t('subscription.title')} intro={t('subscription.intro')} />
      {owner ? (
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'plan', label: t('subscription.tab_plan'), content: <Plan /> },
            { key: 'invoices', label: t('subscription.tab_invoices'), content: <Invoices /> },
            { key: 'support', label: t('subscription.tab_support'), content: <SupportAccessPanel /> },
            { key: 'data', label: t('subscription.tab_data'), content: <DataAndLeaving /> },
          ]}
        />
      ) : (
        <SupportAccessPanel />
      )}
    </>
  )
}
