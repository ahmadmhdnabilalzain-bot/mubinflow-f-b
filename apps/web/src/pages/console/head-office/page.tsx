import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'
import { Audits } from './audits.tsx'
import { Groups } from './groups.tsx'
import { Rollouts } from './rollouts.tsx'
import { StockAcross } from './stock.tsx'

const TABS = ['groups', 'prices', 'visits', 'stock'] as const

export default function HeadOfficePage() {
  const t = useT('segments')
  const { can } = useSession()
  const [search, setSearch] = useSearchParams()
  const tab = TABS.find((x) => x === search.get('tab')) ?? 'groups'
  return (
    <>
      <PageHeader title={t('head.title')} intro={t('head.intro')} />
      <Tabs
        value={tab}
        onChange={(next) => setSearch({ tab: next }, { replace: true })}
        tabs={[
          { key: 'groups', label: t('head.tab.groups'), content: <Groups /> },
          { key: 'prices', label: t('head.tab.prices'), content: <Rollouts /> },
          { key: 'visits', label: t('head.tab.visits'), content: <Audits /> },
          ...(can('stock.view')
            ? [{ key: 'stock', label: t('head.tab.stock'), content: <StockAcross /> }]
            : []),
        ]}
      />
    </>
  )
}
