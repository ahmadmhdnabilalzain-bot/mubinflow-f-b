import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { useSession } from '@/entities/session'
import { Assets } from '@/features/ledger/assets'
import { Expenses } from '@/features/ledger/expenses'
import { Loans } from '@/features/ledger/loans'
import { MoneyPlaces } from '@/features/ledger/money-places'
import { Repeating } from '@/features/ledger/recurring'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'

export default function ExpensesPage() {
  const t = useT('ledger')
  const { can, me } = useSession()
  const [tab, setTab] = useState('expenses')
  // Rent, loans and bank accounts are kept in the cloud. A venue only writes down what it spends.
  const atVenue = useVenueLink() !== null
  return (
    <>
      <PageHeader title={t('expenses.title')} intro={t('expenses.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'expenses', label: t('expenses.tab'), content: <Expenses /> },
          ...(can('ledger.view') && !atVenue
            ? [
                { key: 'repeating', label: t('repeat.tab'), content: <Repeating /> },
                { key: 'assets', label: t('assets.tab'), content: <Assets /> },
                { key: 'loans', label: t('loans.tab'), content: <Loans /> },
              ]
            : []),
          // Cash and bank belong to the whole company.
          ...(me.permissions.includes('ledger.record_expenses') && !atVenue
            ? [{ key: 'money', label: t('places.tab'), content: <MoneyPlaces /> }]
            : []),
        ]}
      />
    </>
  )
}
