import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'
import { Advances } from './advances.tsx'
import { Extras } from './extras.tsx'
import { Month } from './month.tsx'
import { Months } from './months.tsx'
import { Rules } from './rules.tsx'

export default function PayrollPage() {
  const t = useT('people')
  const { can } = useSession()
  const [tab, setTab] = useState('months')
  const [search, setSearch] = useSearchParams()
  const id = search.get('id')
  if (id) return <Month id={id} onBack={() => setSearch({})} />
  return (
    <>
      <PageHeader title={t('payroll.title')} intro={t('payroll.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'months',
            label: t('payroll.months'),
            content: <Months onOpen={(next) => setSearch({ id: next })} />,
          },
          { key: 'extras', label: t('payroll.extras'), content: <Extras /> },
          ...(can('people.view_pay')
            ? [{ key: 'advances', label: t('payroll.advances'), content: <Advances /> }]
            : []),
          { key: 'rules', label: t('payroll.rules'), content: <Rules /> },
        ]}
      />
    </>
  )
}
