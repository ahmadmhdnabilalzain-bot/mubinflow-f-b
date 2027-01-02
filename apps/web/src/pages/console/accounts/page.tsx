import { useState } from 'react'
import { useSession } from '@/entities/session'
import { Chart, CloseBooks, CorporateTaxPaper, ExportBooks, Journal } from '@/features/ledger/books'
import { BranchFilter, todayDate, useStartBranch } from '@/features/ledger/common'
import { Questions } from '@/features/ledger/questions'
import { Statement } from '@/features/ledger/statements'
import { useT } from '@/shared/i18n'
import { PageHeader, PrintButton, Tabs, TextField } from '@/shared/ui'
import { PaperHead } from '@/widgets/paper-head'

export default function AccountsPage() {
  const t = useT('ledger')
  const { can } = useSession()
  const [tab, setTab] = useState('pl')
  const [from, setFrom] = useState(() => `${todayDate().slice(0, 4)}-01-01`)
  const [to, setTo] = useState(todayDate)
  const [branchId, setBranchId] = useState(useStartBranch())
  const dated = ['pl', 'balance', 'trial', 'flow'].includes(tab)
  const statement = (kind: 'pl' | 'balance' | 'trial' | 'flow') => (
    <Statement kind={kind} from={from} to={to} branchId={branchId} drill />
  )
  return (
    <>
      <PageHeader title={t('books.title')} intro={t('books.intro')} actions={<PrintButton />} />
      {/* On paper the statements say whose they are and for which days. */}
      {dated && <PaperHead period={{ from, to }} />}
      {dated && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:w-3/4">
          <TextField
            label={t('common_from')}
            type="date"
            value={from}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
          />
          <TextField
            label={t('common_to')}
            type="date"
            value={to}
            onChange={(e) => e.target.value && setTo(e.target.value)}
          />
          <BranchFilter value={branchId} onChange={setBranchId} />
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'pl', label: t('books.pl'), content: statement('pl') },
          { key: 'balance', label: t('books.balance'), content: statement('balance') },
          { key: 'trial', label: t('books.trial'), content: statement('trial') },
          { key: 'flow', label: t('books.flow'), content: statement('flow') },
          { key: 'journal', label: t('books.journal'), content: <Journal /> },
          { key: 'chart', label: t('books.chart'), content: <Chart /> },
          { key: 'tax', label: t('books.tax'), content: <CorporateTaxPaper /> },
          { key: 'close', label: t('books.close'), content: <CloseBooks /> },
          { key: 'questions', label: t('books.questions'), content: <Questions /> },
          ...(can('ledger.view')
            ? [{ key: 'export', label: t('books.export'), content: <ExportBooks /> }]
            : []),
        ]}
      />
    </>
  )
}
