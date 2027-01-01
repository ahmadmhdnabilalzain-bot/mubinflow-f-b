import { useState } from 'react'
import { Bills } from '@/features/ledger/bills'
import { Cheques } from '@/features/ledger/cheques'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'

export default function PaySuppliersPage() {
  const t = useT('ledger')
  const [tab, setTab] = useState('bills')
  return (
    <>
      <PageHeader title={t('pay.title')} intro={t('pay.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'bills', label: t('pay.tab_bills'), content: <Bills /> },
          { key: 'cheques', label: t('cheques.tab'), content: <Cheques /> },
        ]}
      />
    </>
  )
}
