import { useSearchParams } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { OrdersBoard } from '@/features/channels/orders-board'
import { useT } from '@/shared/i18n'
import { LinkButton, PageHeader, Tabs } from '@/shared/ui'
import { ComplaintsTab } from './complaints-tab.tsx'
import { MenuTab } from './menu-tab.tsx'
import { PayoutsTab } from './payouts-tab.tsx'
import { ProfitTab } from './profit-tab.tsx'
import { SetupTab } from './setup-tab.tsx'

export default function DeliveryAppsPage() {
  const t = useT('channels')
  const { can } = useSession()
  // Payouts belong to the whole company, which a venue's own server does not hold.
  const inVenue = useVenueLink() !== null
  const [search, setSearch] = useSearchParams()
  const tabs = [
    { key: 'orders', show: true, content: <OrdersBoard /> },
    { key: 'menu', show: true, content: <MenuTab /> },
    { key: 'complaints', show: can('channels.work_orders'), content: <ComplaintsTab /> },
    { key: 'payouts', show: can('channels.money') && !inVenue, content: <PayoutsTab /> },
    { key: 'profit', show: can('channels.money') && !inVenue, content: <ProfitTab /> },
    { key: 'setup', show: can('channels.manage'), content: <SetupTab /> },
  ].filter((tab) => tab.show)
  const chosen = tabs.find((tab) => tab.key === search.get('tab'))?.key ?? 'orders'
  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          can('channels.work_orders') ? (
            <LinkButton to="/pos/apps" variant="secondary">
              {t('full_screen')}
            </LinkButton>
          ) : undefined
        }
      />
      <Tabs
        value={chosen}
        onChange={(tab) => setSearch({ tab }, { replace: true })}
        tabs={tabs.map((tab) => ({ key: tab.key, label: t(`tab.${tab.key}`), content: tab.content }))}
      />
    </>
  )
}
