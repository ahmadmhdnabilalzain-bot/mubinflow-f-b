import { useState } from 'react'
import { useSession } from '@/entities/session'
import { Expenses } from '@/features/ledger/expenses'
import { MoneyPlaces } from '@/features/ledger/money-places'
import { Repeating } from '@/features/ledger/recurring'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'

export default function ExpensesPage() {
  const t = useT('ledger')
  const { can } = useSession()
  const [tab, setTab] = useState('expenses')
  return (
    <>
      <PageHeader title={t('expenses.title')} intro={t('expenses.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'expenses', label: t('expenses.tab'), content: <Expenses /> },
          ...(can('ledger.view')
            ? [{ key: 'repeating', label: t('repeat.tab'), content: <Repeating /> }]
            : []),
          { key: 'money', label: t('places.tab'), content: <MoneyPlaces /> },
        ]}
      />
    </>
  )
}
